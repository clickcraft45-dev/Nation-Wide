import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type {
  CustomerErasurePreviewDto,
  StaffErasurePreviewDto,
} from '@nationwide/shared-types';
import { PrismaService } from '../../database/prisma.service';
import { StorageService } from '../../database/storage.service';

type Tx = Prisma.TransactionClient;

/** Pickups a partner was still on: they go back to the queue rather than vanish with the partner. */
const IN_PROGRESS = ['ASSIGNED', 'SCHEDULED', 'OUT_FOR_PICKUP'] as const;

/** The typed confirmation must match the account's name (or email), ignoring case and spacing. */
function confirms(
  typed: string,
  ...names: (string | null | undefined)[]
): boolean {
  const norm = (v: string) => v.trim().replace(/\s+/g, ' ').toLowerCase();
  const t = norm(typed ?? '');
  return t.length > 0 && names.some((n) => n && norm(n) === t);
}

/**
 * Force delete: an account erased together with everything recorded against it, except GST tax
 * invoices.
 *
 * WHAT GOES. For a customer: their quotes, pickups and photos, orders, shipments and tracking,
 * AWB booking records, online payments, payment and cancellation receipts, reviews,
 * notifications, saved items, B2B links, and the audit entries about them. For a staff user or
 * pickup partner: the account and their own audit entries; their name comes off every customer
 * record they touched (an order they marked paid, a pickup they ran), which stays.
 *
 * WHAT STAYS. Every GST invoice. It is a statutory record with a number in an unbroken series,
 * so it is unlinked rather than deleted: the customer and order links go null and the invoice
 * keeps the recipient snapshot it was issued with. It stays listed on the GST Invoices page.
 * Rate cards, their PDFs, expenses and B2B links a staff member created are business records
 * whose author column cannot be empty; they are re-attributed to the admin doing the delete.
 *
 * One transaction: either the whole account goes, or nothing does. Stored files (photos,
 * receipt PDFs) are removed after it commits, best effort.
 */
@Injectable()
export class AccountErasureService {
  private readonly logger = new Logger(AccountErasureService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
  ) {}

  // -------------------------------------------------------------------------
  // Customers
  // -------------------------------------------------------------------------

  private async customerScope(db: Tx | PrismaService, customerId: string) {
    const orderIds = (
      await db.order.findMany({ where: { customerId }, select: { id: true } })
    ).map((o) => o.id);
    const quoteIds = (
      await db.quote.findMany({
        where: { OR: [{ customerId }, { orderId: { in: orderIds } }] },
        select: { id: true },
      })
    ).map((q) => q.id);
    const pickupRequestIds = (
      await db.pickupRequest.findMany({
        where: {
          OR: [
            { customerId },
            { quoteId: { in: quoteIds } },
            { orderId: { in: orderIds } },
          ],
        },
        select: { id: true },
      })
    ).map((p) => p.id);
    const shipmentIds = (
      await db.shipment.findMany({
        where: { orderId: { in: orderIds } },
        select: { id: true },
      })
    ).map((s) => s.id);
    return { orderIds, quoteIds, pickupRequestIds, shipmentIds };
  }

  async previewCustomer(id: string): Promise<CustomerErasurePreviewDto> {
    const customer = await this.prisma.customer.findUnique({
      where: { id },
      select: { id: true, name: true, email: true, phone: true },
    });
    if (!customer) throw new NotFoundException(`Customer ${id} not found`);
    const scope = await this.customerScope(this.prisma, id);
    const [
      receipts,
      cancellationReceipts,
      onlinePayments,
      reviews,
      photos,
      invoicesKept,
    ] = await Promise.all([
      this.prisma.receipt.count({
        where: {
          OR: [
            { customerId: id },
            { orderId: { in: scope.orderIds } },
            { pickupRequestId: { in: scope.pickupRequestIds } },
          ],
        },
      }),
      this.prisma.cancellationReceipt.count({ where: { customerId: id } }),
      this.prisma.onlinePayment.count({
        where: {
          OR: [{ customerId: id }, { orderId: { in: scope.orderIds } }],
        },
      }),
      this.prisma.review.count({ where: { customerId: id } }),
      this.prisma.pickupPhoto.count({ where: { customerId: id } }),
      this.prisma.invoice.count({ where: { customerId: id } }),
    ]);
    return {
      id: customer.id,
      name: customer.name,
      confirmWith: customer.name,
      erased: {
        orders: scope.orderIds.length,
        quotes: scope.quoteIds.length,
        pickups: scope.pickupRequestIds.length,
        shipments: scope.shipmentIds.length,
        receipts: receipts + cancellationReceipts,
        onlinePayments,
        reviews,
        photos,
      },
      invoicesKept,
    };
  }

  async forceDeleteCustomer(
    id: string,
    confirm: string,
    actorId: string,
  ): Promise<{
    erased: CustomerErasurePreviewDto['erased'];
    invoicesKept: number;
  }> {
    const preview = await this.previewCustomer(id);
    const customer = await this.prisma.customer.findUniqueOrThrow({
      where: { id },
      select: { name: true, email: true, phone: true },
    });
    if (!confirms(confirm, customer.name, customer.email, customer.phone)) {
      throw new BadRequestException(
        `Type the customer's name (${customer.name}) to confirm`,
      );
    }

    const files = await this.prisma.$transaction(
      async (tx) => {
        const s = await this.customerScope(tx, id);
        const inOrders = { in: s.orderIds };
        const inShipments = { in: s.shipmentIds };
        const inPickups = { in: s.pickupRequestIds };
        const inQuotes = { in: s.quoteIds };

        const photoKeys = (
          await tx.pickupPhoto.findMany({
            where: { OR: [{ customerId: id }, { pickupRequestId: inPickups }] },
            select: { key: true },
          })
        ).map((p) => p.key);
        const receiptWhere = {
          OR: [
            { customerId: id },
            { orderId: inOrders },
            { pickupRequestId: inPickups },
          ],
        };
        const receiptPdfs = (
          await tx.receipt.findMany({
            where: receiptWhere,
            select: { pdfPath: true },
          })
        ).map((r) => r.pdfPath);
        const cxlWhere = { OR: [{ customerId: id }, { orderId: inOrders }] };
        const cxlPdfs = (
          await tx.cancellationReceipt.findMany({
            where: cxlWhere,
            select: { pdfPath: true },
          })
        ).map((r) => r.pdfPath);

        // The tax invoices stay, unlinked. Their own snapshot names who they were issued to.
        await tx.invoice.updateMany({
          where: { customerId: id },
          data: { customerId: null },
        });
        await tx.invoice.updateMany({
          where: { orderId: inOrders },
          data: { orderId: null },
        });
        await tx.invoiceLine.updateMany({
          where: { orderId: inOrders },
          data: { orderId: null },
        });

        await tx.receipt.deleteMany({ where: receiptWhere });
        await tx.cancellationReceipt.deleteMany({ where: cxlWhere });
        await tx.review.deleteMany({
          where: { OR: [{ customerId: id }, { shipmentId: inShipments }] },
        });
        // Their events go with them (cascade).
        await tx.onlinePayment.deleteMany({
          where: { OR: [{ customerId: id }, { orderId: inOrders }] },
        });

        await tx.trackingEvent.deleteMany({
          where: { shipmentId: inShipments },
        });
        await tx.apiRequestLog.deleteMany({
          where: { shipmentId: inShipments },
        });
        await tx.externalTrackingNumber.deleteMany({
          where: { shipmentId: inShipments },
        });
        await tx.shipment.deleteMany({ where: { id: inShipments } });
        await tx.awbBooking.deleteMany({ where: { orderId: inOrders } });

        await tx.pickupPhoto.deleteMany({
          where: { OR: [{ customerId: id }, { pickupRequestId: inPickups }] },
        });
        await tx.pickupRequest.deleteMany({ where: { id: inPickups } });
        await tx.pickup.deleteMany({
          where: { OR: [{ quoteId: inQuotes }, { orderId: inOrders }] },
        });

        // A quote and its rate options point at each other: break the link, then both can go.
        await tx.quote.updateMany({
          where: { id: inQuotes },
          data: { selectedOptionId: null },
        });
        await tx.rateQuoteOption.deleteMany({ where: { quoteId: inQuotes } });
        await tx.quote.deleteMany({ where: { id: inQuotes } });
        await tx.order.deleteMany({ where: { id: inOrders } });

        await tx.notification.deleteMany({ where: { customerId: id } });
        if (customer.email) {
          await tx.passwordResetToken.deleteMany({
            where: { email: customer.email },
          });
        }
        await tx.auditLog.deleteMany({
          where: {
            entityId: {
              in: [id, ...s.orderIds, ...s.quoteIds, ...s.pickupRequestIds],
            },
          },
        });
        // Saved items, B2B links and push subscriptions cascade with the row.
        await tx.customer.delete({ where: { id } });

        // What happened, without the personal data that was just erased.
        await tx.auditLog.create({
          data: {
            actorId,
            action: 'CUSTOMER_FORCE_DELETED',
            entity: 'Customer',
            entityId: id,
            before: { ...preview.erased, invoicesKept: preview.invoicesKept },
            after: {},
          },
        });

        return [...photoKeys, ...receiptPdfs, ...cxlPdfs];
      },
      { timeout: 60_000, maxWait: 10_000 },
    );

    await this.removeFiles(files);
    return { erased: preview.erased, invoicesKept: preview.invoicesKept };
  }

  // -------------------------------------------------------------------------
  // Staff users and pickup partners
  // -------------------------------------------------------------------------

  private async requireStaff(id: string) {
    const user = await this.prisma.adminUser.findUnique({
      where: { id },
      select: { id: true, name: true, email: true, role: true, isActive: true },
    });
    if (!user) throw new NotFoundException(`User ${id} not found`);
    return user;
  }

  /** The same lockout guards as an ordinary delete: never yourself, never the last admin. */
  private async guardStaffDelete(
    user: { id: string; role: string; isActive: boolean },
    actorId: string,
    actorRole: string,
  ) {
    if (user.id === actorId) {
      throw new ForbiddenException('You cannot delete your own account');
    }
    if (user.role === 'SUPER_ADMIN' && actorRole !== 'SUPER_ADMIN') {
      throw new ForbiddenException(
        'Only a super admin can remove a super admin.',
      );
    }
    const privileged = user.role === 'ADMIN' || user.role === 'SUPER_ADMIN';
    if (privileged && user.isActive) {
      const admins = await this.prisma.adminUser.count({
        where: { isActive: true, role: { in: ['ADMIN', 'SUPER_ADMIN'] } },
      });
      if (admins <= 1) {
        throw new BadRequestException(
          'This is the last active admin — promote another admin first',
        );
      }
    }
  }

  async previewStaff(id: string): Promise<StaffErasurePreviewDto> {
    const user = await this.requireStaff(id);
    const [auditEntries, activePickups, reattributed] = await Promise.all([
      this.prisma.auditLog.count({
        where: { OR: [{ actorId: id }, { entityId: id }] },
      }),
      this.prisma.pickupRequest.count({
        where: { assignedPartnerId: id, status: { in: [...IN_PROGRESS] } },
      }),
      Promise.all([
        this.prisma.rateCard.count({ where: { createdByAdminId: id } }),
        this.prisma.rateCardDocument.count({
          where: { generatedByAdminId: id },
        }),
        this.prisma.expense.count({ where: { recordedByAdminId: id } }),
        this.prisma.b2bLink.count({ where: { createdByAdminId: id } }),
      ]).then((n) => n.reduce((a, b) => a + b, 0)),
    ]);
    return {
      id: user.id,
      name: user.name ?? user.email,
      role: user.role,
      confirmWith: user.name || user.email,
      auditEntries,
      activePickupsReturned: activePickups,
      recordsReattributed: reattributed,
    };
  }

  async forceDeleteStaff(
    id: string,
    confirm: string,
    actorId: string,
    actorRole: string,
  ): Promise<StaffErasurePreviewDto> {
    const user = await this.requireStaff(id);
    await this.guardStaffDelete(user, actorId, actorRole);
    if (!confirms(confirm, user.name, user.email)) {
      throw new BadRequestException(
        `Type ${user.name ? 'their name' : 'their email'} (${user.name || user.email}) to confirm`,
      );
    }
    const preview = await this.previewStaff(id);

    await this.prisma.$transaction(
      async (tx) => {
        // Their name comes off the customer records they touched; the records stay.
        await tx.order.updateMany({
          where: { dueApprovedByAdminId: id },
          data: { dueApprovedByAdminId: null },
        });
        await tx.order.updateMany({
          where: { paymentMarkedByAdminId: id },
          data: { paymentMarkedByAdminId: null },
        });
        await tx.onlinePayment.updateMany({
          where: { reviewedByAdminId: id },
          data: { reviewedByAdminId: null },
        });
        await tx.quote.updateMany({
          where: { quotedByAdminId: id },
          data: { quotedByAdminId: null },
        });
        await tx.pickup.updateMany({
          where: { assignedStaffId: id },
          data: { assignedStaffId: null },
        });
        await tx.pickup.updateMany({
          where: { confirmedByAdminId: id },
          data: { confirmedByAdminId: null },
        });
        // Pickups they were still on go back to the queue for someone else.
        await tx.pickupRequest.updateMany({
          where: { assignedPartnerId: id, status: { in: [...IN_PROGRESS] } },
          data: {
            assignedPartnerId: null,
            assignedAt: null,
            acceptedAt: null,
            status: 'PENDING_ASSIGNMENT',
          },
        });
        await tx.pickupRequest.updateMany({
          where: { assignedPartnerId: id },
          data: { assignedPartnerId: null },
        });
        await tx.pickupRequest.updateMany({
          where: { paymentDueApprovedByAdminId: id },
          data: { paymentDueApprovedByAdminId: null },
        });
        await tx.pickupRequest.updateMany({
          where: { doorDiscountApprovedByAdminId: id },
          data: { doorDiscountApprovedByAdminId: null },
        });
        await tx.pickupRequest.updateMany({
          where: { doorSurchargeApprovedByAdminId: id },
          data: { doorSurchargeApprovedByAdminId: null },
        });
        await tx.pickupPhoto.updateMany({
          where: { uploadedById: id },
          data: { uploadedById: null },
        });
        await tx.awbBooking.updateMany({
          where: { createdById: id },
          data: { createdById: null },
        });
        await tx.weightSlab.updateMany({
          where: { createdByAdminId: id },
          data: { createdByAdminId: null },
        });
        await tx.weightSlab.updateMany({
          where: { updatedByAdminId: id },
          data: { updatedByAdminId: null },
        });
        await tx.coupon.updateMany({
          where: { createdByAdminId: id },
          data: { createdByAdminId: null },
        });
        await tx.companySettings.updateMany({
          where: { updatedByAdminId: id },
          data: { updatedByAdminId: null },
        });
        await tx.invoice.updateMany({
          where: { issuedByAdminId: id },
          data: { issuedByAdminId: null },
        });
        await tx.receipt.updateMany({
          where: { recordedByAdminId: id },
          data: { recordedByAdminId: null },
        });
        await tx.cancellationReceipt.updateMany({
          where: { issuedByAdminId: id },
          data: { issuedByAdminId: null },
        });
        await tx.review.updateMany({
          where: { approvedByAdminId: id },
          data: { approvedByAdminId: null },
        });
        await tx.fuelSurchargeUpdate.updateMany({
          where: { appliedByAdminId: id },
          data: { appliedByAdminId: null },
        });

        // Business records that must name an author: now the admin doing the delete.
        await tx.rateCard.updateMany({
          where: { createdByAdminId: id },
          data: { createdByAdminId: actorId },
        });
        await tx.rateCardDocument.updateMany({
          where: { generatedByAdminId: id },
          data: { generatedByAdminId: actorId },
        });
        await tx.expense.updateMany({
          where: { recordedByAdminId: id },
          data: { recordedByAdminId: actorId },
        });
        await tx.b2bLink.updateMany({
          where: { createdByAdminId: id },
          data: { createdByAdminId: actorId },
        });

        await tx.auditLog.deleteMany({
          where: { OR: [{ actorId: id }, { entityId: id }] },
        });
        await tx.passwordResetToken.deleteMany({
          where: { email: user.email },
        });
        // Push subscriptions cascade with the row.
        await tx.adminUser.delete({ where: { id } });

        await tx.auditLog.create({
          data: {
            actorId,
            action:
              user.role === 'PICKUP_PARTNER'
                ? 'PICKUP_PARTNER_FORCE_DELETED'
                : 'ADMIN_USER_FORCE_DELETED',
            entity: 'AdminUser',
            entityId: id,
            before: {
              role: user.role,
              auditEntries: preview.auditEntries,
              activePickupsReturned: preview.activePickupsReturned,
              recordsReattributed: preview.recordsReattributed,
            },
            after: {},
          },
        });
      },
      { timeout: 60_000, maxWait: 10_000 },
    );

    return preview;
  }

  private async removeFiles(keys: (string | null)[]) {
    for (const key of keys) {
      if (!key) continue;
      try {
        await this.storage.delete(key);
      } catch (error) {
        this.logger.warn(
          `Could not remove ${key} after an account erasure: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      }
    }
  }
}
