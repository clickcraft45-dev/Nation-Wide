import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import type { CancellationReceipt } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { StorageService } from '../../database/storage.service';
import { CompanySettingsService } from '../rate-cards/company-settings.service';
import { nextSequenceNumber } from '../shipments/sequence';
import {
  formatInvoiceNumber,
  indianFinancialYear,
  round2,
} from '../invoices/gst';
import { dialablePhone } from '../../common/utils/phone.util';
import { renderCancellationReceipt } from './templates/cancellation-receipt-template';

/** The description OrdersService.cancel gives the custom invoice that bills the fee. */
export function cancellationFeeInvoiceDescription(orderId: string): string {
  return `Cancellation charge for order ${orderId.slice(0, 8)}`;
}

/**
 * What was paid, what the fee was, and which way the difference runs. Pure, so the arithmetic is
 * tested on its own. Money already refunded before the cancellation is not counted as paid.
 */
export function cancellationSettlement(input: {
  paidAmount: number | null;
  paidAt: Date | null;
  refundedAmount: number | null;
  cancellationFee: number | null;
}): { paid: number; fee: number; refundDue: number; balanceDue: number } {
  const paid = input.paidAt
    ? round2(Math.max(0, (input.paidAmount ?? 0) - (input.refundedAmount ?? 0)))
    : 0;
  const fee = round2(input.cancellationFee ?? 0);
  return {
    paid,
    fee,
    refundDue: round2(Math.max(0, paid - fee)),
    balanceDue: round2(Math.max(0, fee - paid)),
  };
}

const WITH_CUSTOMER = {
  include: { customer: { select: { name: true, phone: true } } },
} as const;

/**
 * Cancellation receipts: the customer's record that an order was called off, and of what it
 * leaves to settle. Issued when an order is cancelled; numbered in their own "CXL/" series.
 *
 * Like payment receipts, issuing never blocks the thing being recorded: a cancellation must not
 * roll back because a PDF would not render. issueQuietly swallows and logs; the admin invoices
 * screen issues any that are missing.
 */
@Injectable()
export class CancellationReceiptsService {
  private readonly logger = new Logger(CancellationReceiptsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly companySettings: CompanySettingsService,
    private readonly storage: StorageService,
  ) {}

  /** The receipt for a cancelled order. Idempotent: an order already holding one returns it. */
  async issueForOrder(
    orderId: string,
    actorId: string | null,
    /**
     * What was paid and what was kept, when an admin set the refund themselves (a cancellation
     * after the AWB): the receipt then shows exactly that, not a figure worked out again.
     */
    settlement?: { paid: number; kept: number },
  ): Promise<CancellationReceipt> {
    const existing = await this.prisma.cancellationReceipt.findUnique({
      where: { orderId },
    });
    if (existing) return existing;

    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: {
        customer: true,
        shipments: { select: { internalTrackingNumber: true } },
        quote: { select: { destCity: true, destCountry: true } },
      },
    });
    if (!order) throw new NotFoundException(`Order ${orderId} not found`);
    if (order.status !== 'CANCELLED' || !order.cancelledAt) {
      throw new NotFoundException(`Order ${orderId} is not cancelled`);
    }

    // The fee's tax invoice, found by the description OrdersService.cancel gives it.
    const feeInvoice = await this.prisma.invoice.findFirst({
      where: {
        customerId: order.customerId,
        orderId: null,
        customLineDescription: cancellationFeeInvoiceDescription(order.id),
      },
      select: { id: true, invoiceNumber: true },
    });

    const worked = settlement
      ? {
          paid: round2(settlement.paid),
          fee: round2(settlement.kept),
          refundDue: round2(Math.max(0, settlement.paid - settlement.kept)),
          balanceDue: 0,
        }
      : cancellationSettlement(order);
    const settings = await this.companySettings.get();
    const financialYear = indianFinancialYear(order.cancelledAt);
    const sequence = await nextSequenceNumber(
      this.prisma,
      `cancellation-receipt:${financialYear}`,
    );

    const receipt = await this.prisma.cancellationReceipt.create({
      data: {
        receiptNumber: formatInvoiceNumber(sequence, financialYear, 'CXL'),
        sequenceNumber: sequence,
        financialYear,
        orderId: order.id,
        customerId: order.customerId,
        feeInvoiceId: feeInvoice?.id ?? null,
        supplierName:
          settings.legalName ?? settings.companyName ?? 'NationWide Logistics',
        supplierGstin: settings.gstin,
        supplierAddress: settings.address ?? '—',
        recipientName: order.customer.name,
        recipientPhone: dialablePhone(order.customer.phone) ?? '',
        orderReference:
          order.shipments[0]?.internalTrackingNumber ??
          `Order ${order.id.slice(0, 8)}`,
        destination: order.quote
          ? [order.quote.destCity, order.quote.destCountry]
              .filter(Boolean)
              .join(', ')
          : null,
        paidAmount: worked.paid,
        cancellationFee: worked.fee,
        refundDue: worked.refundDue,
        balanceDue: worked.balanceDue,
        cancelledAt: order.cancelledAt,
        cancellationReason: order.cancellationReason,
        issuedByAdminId: actorId,
      },
    });

    const buffer = await this.render(
      receipt,
      feeInvoice?.invoiceNumber ?? null,
    );
    const date = receipt.cancelledAt;
    const key = `cancellation-receipts/${date.getUTCFullYear()}/${String(
      date.getUTCMonth() + 1,
    ).padStart(2, '0')}/${this.filenameFor(receipt)}`;
    await this.storage.put(key, buffer, 'application/pdf');

    // Audit rows name an AdminUser; a customer's own cancellation has none to name.
    if (actorId)
      await this.prisma.auditLog.create({
        data: {
          actorId,
          action: 'CANCELLATION_RECEIPT_ISSUED',
          entity: 'CancellationReceipt',
          entityId: receipt.id,
          before: {},
          after: {
            receiptNumber: receipt.receiptNumber,
            orderId,
            refundDue: receipt.refundDue,
            balanceDue: receipt.balanceDue,
          },
        },
      });

    return this.prisma.cancellationReceipt.update({
      where: { id: receipt.id },
      data: { pdfPath: key },
    });
  }

  /** For the cancel path: the cancellation stands even if its receipt fails to issue. */
  async issueQuietly(
    orderId: string,
    actorId: string | null,
    settlement?: { paid: number; kept: number },
  ): Promise<void> {
    try {
      await this.issueForOrder(orderId, actorId, settlement);
    } catch (error) {
      this.logger.warn(
        `Order ${orderId} was cancelled but its cancellation receipt could not be issued: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  /** Cancelled orders with no receipt yet: those cancelled before receipts existed, or failed. */
  countMissing(): Promise<number> {
    return this.prisma.order.count({
      where: {
        status: 'CANCELLED',
        cancelledAt: { not: null },
        cancellationReceipt: null,
      },
    });
  }

  /** Issues every missing receipt, oldest first. Reports how many were issued and failed. */
  async issueMissing(
    actorId: string,
  ): Promise<{ issued: number; failed: number }> {
    const orders = await this.prisma.order.findMany({
      where: {
        status: 'CANCELLED',
        cancelledAt: { not: null },
        cancellationReceipt: null,
      },
      orderBy: { cancelledAt: 'asc' },
      select: { id: true },
      take: 500,
    });
    let issued = 0;
    let failed = 0;
    for (const order of orders) {
      try {
        await this.issueForOrder(order.id, actorId);
        issued += 1;
      } catch (error) {
        failed += 1;
        this.logger.warn(
          `Cancellation receipt for order ${order.id} failed: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      }
    }
    return { issued, failed };
  }

  async list(filters: { customerId?: string; take?: number }) {
    const items = await this.prisma.cancellationReceipt.findMany({
      where: filters.customerId ? { customerId: filters.customerId } : {},
      orderBy: { cancelledAt: 'desc' },
      take: filters.take ?? 100,
      ...WITH_CUSTOMER,
    });
    return this.withFeeInvoiceNumbers(items);
  }

  listForCustomer(customerId: string) {
    return this.list({ customerId, take: 200 });
  }

  async readPdf(
    id: string,
    customerId?: string,
  ): Promise<{ buffer: Buffer; filename: string }> {
    const receipt = await this.prisma.cancellationReceipt.findFirst({
      where: { id, ...(customerId ? { customerId } : {}) },
    });
    // 404 for someone else's, never 403: a distinguishable answer confirms the id is real.
    if (!receipt) throw new NotFoundException(`Receipt ${id} not found`);

    if (!receipt.pdfPath) {
      // Same repair as invoices: a stored row whose upload failed is rendered on demand.
      const feeInvoice = receipt.feeInvoiceId
        ? await this.prisma.invoice.findUnique({
            where: { id: receipt.feeInvoiceId },
            select: { invoiceNumber: true },
          })
        : null;
      const buffer = await this.render(
        receipt,
        feeInvoice?.invoiceNumber ?? null,
      );
      return { buffer, filename: this.filenameFor(receipt) };
    }
    return {
      buffer: await this.storage.get(receipt.pdfPath),
      filename: this.filenameFor(receipt),
    };
  }

  private async withFeeInvoiceNumbers<
    T extends { feeInvoiceId: string | null },
  >(items: T[]): Promise<(T & { feeInvoiceNumber: string | null })[]> {
    const ids = items
      .map((item) => item.feeInvoiceId)
      .filter((id): id is string => Boolean(id));
    const invoices = ids.length
      ? await this.prisma.invoice.findMany({
          where: { id: { in: ids } },
          select: { id: true, invoiceNumber: true },
        })
      : [];
    const numberById = new Map(
      invoices.map((inv) => [inv.id, inv.invoiceNumber]),
    );
    return items.map((item) => ({
      ...item,
      feeInvoiceNumber: item.feeInvoiceId
        ? (numberById.get(item.feeInvoiceId) ?? null)
        : null,
    }));
  }

  private async render(
    receipt: CancellationReceipt,
    feeInvoiceNumber: string | null,
  ): Promise<Buffer> {
    const settings = await this.companySettings.get();
    const logoBuffer = settings.logoPath
      ? await this.storage.get(settings.logoPath).catch(() => undefined)
      : undefined;
    const { renderToBuffer } = await import('@react-pdf/renderer');
    const document = await renderCancellationReceipt(
      receipt,
      { feeInvoiceNumber },
      logoBuffer,
      settings,
    );
    return renderToBuffer(document as Parameters<typeof renderToBuffer>[0]);
  }

  filenameFor(receipt: CancellationReceipt): string {
    return `${receipt.receiptNumber.replace(/\//g, '-')}.pdf`;
  }
}
