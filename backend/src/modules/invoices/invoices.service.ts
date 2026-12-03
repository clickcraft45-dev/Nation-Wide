import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { Invoice } from '@prisma/client';
// A value import, not a type-only one: Prisma.DbNull is the SQL NULL a nullable Json column needs.
import { Prisma } from '@prisma/client';
import {
  customInvoiceTotal,
  type AwbInvoiceDeliveryDto,
  type ConsolidatedOrderCandidateDto,
  type CustomInvoiceBillToDto,
  type CustomInvoiceLineDto,
  type CustomInvoiceShipmentDto,
  type CustomsInvoiceBoxDto,
  type InvoiceStatementDto,
} from '@nationwide/shared-types';
import { toInvoiceDto } from './invoice.mapper';
import { statementBounds, statementPeriodLabel } from './statement-period';
import {
  cleanCustomBoxes,
  cleanShipment,
  invoiceConsignee,
  shipmentExtras,
  orderContentsBoxes,
} from './invoice-contents';
import { PrismaService } from '../../database/prisma.service';
import { StorageService } from '../../database/storage.service';
import { NotificationsService } from '../notifications/notifications.service';
import { NOTIFICATION_TEMPLATES } from '../notifications/templates';
import { CompanySettingsService } from '../rate-cards/company-settings.service';
import { nextSequenceNumber } from '../shipments/sequence';
import {
  addInclusiveCharge,
  DEFAULT_GST_PERCENT,
  formatInvoiceNumber,
  indianFinancialYear,
  resolveChargedBreakdown,
  round2,
  splitGst,
} from './gst';
import { gstStateCode, isIntraStateSupply } from './indian-states';
import { InvoicePdfService } from './invoice-pdf.service';
import type { CustomsSignature } from './templates/customs-invoice-template';
import { dialablePhone } from '../../common/utils/phone.util';
import type { InvoiceBranding } from './templates/tax-invoice-template';
import type { UpdateInvoiceDto } from './dto/update-invoice.dto';

/**
 * Who the invoice is from and to, frozen onto the row at issue. One place, so every kind of
 * invoice (per order, consolidated, custom) prints the same header, and a Google sign-up's
 * "google:<id>" phone placeholder is never printed as a number.
 */
function invoiceParties(
  settings: {
    legalName: string | null;
    gstin: string | null;
    address: string | null;
    stateName: string | null;
    stateCode: string | null;
    supportEmail: string | null;
    supportPhone: string | null;
  },
  customer: {
    name: string;
    phone: string;
    gstin: string | null;
    address: string | null;
  },
) {
  return {
    supplierName: settings.legalName!,
    supplierGstin: settings.gstin!,
    supplierAddress: settings.address!,
    supplierStateName: settings.stateName!,
    supplierStateCode: settings.stateCode!,
    supplierEmail: settings.supportEmail,
    supplierPhone: settings.supportPhone,
    recipientName: customer.name,
    recipientPhone: dialablePhone(customer.phone) ?? '',
    recipientGstin: customer.gstin,
    recipientAddress: customer.address,
  };
}

/**
 * An order carrying everything an invoice could need. Deliberately one query with includes: a
 * bulk generate over a date range would otherwise fan out into several round trips per order.
 */
const ORDER_FOR_INVOICE = {
  include: {
    customer: true,
    quote: { include: { selectedOption: true } },
    pickupRequest: true,
    // The carrier AWB is printed in place of our own number once staff have mapped one.
    shipments: { include: { provider: true, externalTrackingNumbers: true } },
    // The code printed on the invoice beside the deduction it caused.
    coupon: { select: { code: true } },
  },
} satisfies Prisma.OrderDefaultArgs;

type OrderForInvoice = Prisma.OrderGetPayload<typeof ORDER_FOR_INVOICE>;

interface GenerateSummary {
  created: string[];
  /** Orders that already had an invoice — generation is idempotent, not an error. */
  skipped: { orderId: string; invoiceId: string }[];
  failed: { orderId: string; reason: string }[];
}

@Injectable()
export class InvoicesService {
  private readonly logger = new Logger(InvoicesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly companySettings: CompanySettingsService,
    private readonly invoicePdf: InvoicePdfService,
    private readonly notifications: NotificationsService,
    private readonly storage: StorageService,
  ) {}

  // -------------------------------------------------------------------------
  // Generating
  // -------------------------------------------------------------------------

  /**
   * ONE invoice for every order a customer paid for in a window.
   *
   * Replaces the old "generate one invoice per order over a range" screen. That screen existed
   * because nothing issued invoices automatically; now the order path does (OrdersService marks
   * a payment, this service bills it), so bulk per-order generation was a second way to produce
   * documents that already exist. What it could not do, and what customers with forty parcels a
   * month actually ask for, is a single consolidated bill for the period — that is this.
   *
   * WHAT IT PICKS UP. Paid, non-cancelled orders in the window that are not already billed:
   * neither their own invoice (Invoice.orderId) nor a line on an earlier consolidated one
   * (InvoiceLine.orderId, which is @unique for exactly this reason). Anything already invoiced is
   * reported as skipped rather than silently re-billed — the same order must never appear on two
   * tax documents.
   *
   * Unpaid orders are deliberately excluded. A consolidated invoice is raised against a period
   * that has settled; sweeping in an unpaid order would bill for a supply whose price can still
   * change.
   *
   * TAX. Charged once on the summed taxable value, not per line — see InvoiceLine's own note.
   * Place of supply is taken from the first order in the window and must be the same for all of
   * them: two different places of supply are two different tax treatments (CGST+SGST vs IGST)
   * and cannot share a document, so a mixed window is refused rather than quietly billed at
   * whichever rate came first.
   */
  async issueConsolidated(
    customerId: string,
    from: Date,
    to: Date,
    actorId: string,
    orderIds?: string[],
  ): Promise<{ invoice: Invoice; skipped: { orderId: string }[] }> {
    const {
      customer,
      billable: candidates,
      skipped,
    } = await this.collectConsolidatable(customerId, from, to);
    const settings = await this.requireCompleteSettings();

    // An explicit selection bills only the rows the admin ticked in the preview. Without one the
    // whole window is billed, which is what this did before the preview existed.
    const billable = orderIds
      ? candidates.filter(({ order }) => orderIds.includes(order.id))
      : candidates;

    if (billable.length === 0) {
      throw new BadRequestException(
        orderIds
          ? 'None of the selected orders can be billed'
          : 'No unbilled paid orders in that period for this customer',
      );
    }

    const placesOfSupply = new Set(
      billable.map(({ order }) => this.placeOfSupplyFor(order, settings)),
    );
    if (placesOfSupply.size > 1) {
      throw new BadRequestException(
        `Orders in this period ship from more than one state (${[...placesOfSupply].join(', ')}). ` +
          'A single invoice cannot carry two places of supply — bill them separately.',
      );
    }
    const placeOfSupplyState = [...placesOfSupply][0];
    const placeOfSupplyCode =
      gstStateCode(placeOfSupplyState) ?? settings.stateCode!;

    const taxableValue = round2(
      billable.reduce((sum, { breakdown }) => sum + breakdown.taxableValue, 0),
    );
    const gstAmount = round2(
      billable.reduce((sum, { breakdown }) => sum + breakdown.gstAmount, 0),
    );
    const nonTaxableCharges = round2(
      billable.reduce(
        (sum, { breakdown }) => sum + breakdown.nonTaxableCharges,
        0,
      ),
    );
    const split = splitGst(
      taxableValue,
      gstAmount,
      isIntraStateSupply(settings.stateCode, placeOfSupplyCode),
    );
    const totalAmount = round2(
      taxableValue + split.totalTax + nonTaxableCharges,
    );

    const invoiceDate = new Date();
    const financialYear = indianFinancialYear(invoiceDate);
    const sequence = await nextSequenceNumber(
      this.prisma,
      `invoice:${financialYear}`,
    );

    const invoice = await this.prisma.invoice.create({
      data: {
        invoiceNumber: formatInvoiceNumber(sequence, financialYear),
        sequenceNumber: sequence,
        financialYear,
        kind: 'CONSOLIDATED',
        // No orderId: the orders are the lines. Leaving it null is what keeps the @unique
        // "one invoice per order" guarantee meaningful for the single-order path.
        customerId,
        invoiceDate,
        periodFrom: from,
        periodTo: to,

        ...invoiceParties(settings, customer),

        placeOfSupplyState,
        placeOfSupplyCode,
        sacCode: settings.sacCode!,

        taxableValue,
        ...split,
        nonTaxableCharges,
        totalAmount,
        // Mixed sources are the norm over a month, so the invoice records that rather than
        // claiming a precision it does not have. Each line's own source is on its order.
        breakdownSource: 'CONSOLIDATED',
        issuedByAdminId: actorId,

        lines: {
          create: billable.map(({ order, breakdown }) => ({
            orderId: order.id,
            description: this.lineDescriptionFor(order),
            supplyDate: order.createdAt,
            taxableValue: round2(breakdown.taxableValue),
            nonTaxableCharges: round2(breakdown.nonTaxableCharges),
          })),
        },
      },
    });

    const pdfPath = await this.storePdf(
      invoice,
      {
        shipments: billable.flatMap(({ order }) =>
          order.shipments.map((shipment) => ({
            trackingNumber: shipment.internalTrackingNumber,
            providerName: shipment.provider.name,
          })),
        ),
        destination: null,
        weightKg: null,
        lines: billable.map(({ order, breakdown }) => ({
          description: this.lineDescriptionFor(order),
          supplyDate: order.createdAt,
          amount: round2(breakdown.taxableValue + breakdown.nonTaxableCharges),
        })),
        periodFrom: from,
        periodTo: to,
      },
      settings,
    );

    await this.prisma.auditLog.create({
      data: {
        actorId,
        action: 'INVOICE_ISSUED',
        entity: 'Invoice',
        entityId: invoice.id,
        before: {},
        after: {
          invoiceNumber: invoice.invoiceNumber,
          kind: 'CONSOLIDATED',
          orderCount: billable.length,
          totalAmount: invoice.totalAmount,
        },
      },
    });

    return {
      invoice: await this.prisma.invoice.update({
        where: { id: invoice.id },
        data: { pdfPath },
      }),
      skipped,
    };
  }

  /**
   * Everything a consolidated bill for this window COULD cover, so the admin can see the orders
   * and tick the ones to bill before a numbered document exists. Issuing blind — the only option
   * before this — meant finding out what was on the invoice by reading the PDF afterwards, and a
   * tax invoice cannot simply be redone.
   *
   * Rows that cannot be billed are returned too, with the reason, rather than omitted: "that
   * parcel is missing" is a question the office will otherwise ask every time.
   */
  async previewConsolidated(
    customerId: string,
    from: Date,
    to: Date,
  ): Promise<ConsolidatedOrderCandidateDto[]> {
    const { billable, skipped } = await this.collectConsolidatable(
      customerId,
      from,
      to,
    );
    const settings = await this.requireCompleteSettings();

    const rows = [
      ...billable.map(({ order, breakdown }) => ({
        order,
        amount: round2(breakdown.taxableValue + breakdown.nonTaxableCharges),
        blockedReason: null as string | null,
      })),
      ...skipped.map(({ order, reason }) => ({
        order,
        amount: null,
        blockedReason: reason,
      })),
    ].sort((a, b) => a.order.createdAt.getTime() - b.order.createdAt.getTime());

    return rows.map(({ order, amount, blockedReason }) => ({
      orderId: order.id,
      trackingNumber: order.shipments[0]?.internalTrackingNumber ?? null,
      destination: order.quote
        ? `${order.quote.destCity}, ${order.quote.destCountry}`
        : null,
      contents: this.contentsFor(order),
      placeOfSupply: this.placeOfSupplyFor(order, settings),
      createdAt: order.createdAt.toISOString(),
      amount,
      blockedReason,
    }));
  }

  /**
   * The paid, uncancelled orders in a window, split into what can go on a consolidated invoice
   * and what cannot. Shared by the preview and the issue itself so the list the admin ticks is
   * built by the same code that bills it — two separate queries would eventually disagree.
   */
  private async collectConsolidatable(
    customerId: string,
    from: Date,
    to: Date,
  ): Promise<{
    customer: {
      id: string;
      name: string;
      phone: string;
      gstin: string | null;
      address: string | null;
    };
    billable: {
      order: OrderForInvoice;
      breakdown: NonNullable<ReturnType<typeof resolveChargedBreakdown>>;
    }[];
    skipped: { orderId: string; order: OrderForInvoice; reason: string }[];
  }> {
    if (from > to) {
      throw new BadRequestException('"from" must not be after "to"');
    }

    const customer = await this.prisma.customer.findUnique({
      where: { id: customerId },
    });
    if (!customer) {
      throw new NotFoundException(`Customer ${customerId} not found`);
    }

    const orders = await this.prisma.order.findMany({
      where: {
        customerId,
        createdAt: { gte: from, lte: to },
        status: { not: 'CANCELLED' },
        paymentStatus: 'PAID',
      },
      orderBy: { createdAt: 'asc' },
      ...ORDER_FOR_INVOICE,
    });

    const skipped: {
      orderId: string;
      order: OrderForInvoice;
      reason: string;
    }[] = [];
    const billable: {
      order: OrderForInvoice;
      breakdown: NonNullable<ReturnType<typeof resolveChargedBreakdown>>;
    }[] = [];

    for (const order of orders) {
      const alreadyBilled = await this.prisma.invoice.findUnique({
        where: { orderId: order.id },
        select: { id: true },
      });
      const alreadyOnAnInvoice = alreadyBilled
        ? true
        : (await this.prisma.invoiceLine.findUnique({
            where: { orderId: order.id },
            select: { id: true },
          })) !== null;
      if (alreadyOnAnInvoice) {
        skipped.push({
          orderId: order.id,
          order,
          reason: 'Already on an invoice',
        });
        continue;
      }

      const breakdown = this.breakdownFor(order);
      // An order with no priced amount cannot contribute a line. Skipped rather than fatal: one
      // unpriced order must not block a bill covering the other thirty-nine.
      if (!breakdown) {
        skipped.push({ orderId: order.id, order, reason: 'No priced amount' });
        continue;
      }
      billable.push({ order, breakdown });
    }

    return { customer, billable, skipped };
  }

  /**
   * The tax breakdown an order is billed on, plus any amount the pickup partner added at the door
   * (more of the same supply, so taxed alongside it). Null when the order has no price at all.
   */
  private breakdownFor(order: OrderForInvoice) {
    const breakdown = resolveChargedBreakdown({
      verified: order.pickupRequest
        ? {
            taxableSubtotal: order.pickupRequest.verifiedTaxableSubtotal,
            gstAmount: order.pickupRequest.verifiedGstAmount,
            nationwideCut: order.pickupRequest.verifiedNationwideCut,
            price: order.pickupRequest.verifiedPrice,
          }
        : null,
      rateOption: order.quote?.selectedOption ?? null,
      manualGrossAmount: order.quote?.quotedAmount ?? order.paidAmount ?? null,
      fallbackGstPercent: DEFAULT_GST_PERCENT,
    });
    return breakdown
      ? addInclusiveCharge(
          breakdown,
          order.pickupRequest?.doorSurchargeAmount,
          DEFAULT_GST_PERCENT,
        )
      : null;
  }

  /** What is inside, as one short line — so the office sees what it is billing for. */
  private contentsFor(order: OrderForInvoice): string | null {
    const items = order.quote?.items;
    if (!Array.isArray(items)) return null;
    const parts = items.flatMap((item) => {
      if (!item || typeof item !== 'object') return [];
      const { description, quantity } = item as {
        description?: unknown;
        quantity?: unknown;
      };
      if (typeof description !== 'string' || !description.trim()) return [];
      const qty =
        typeof quantity === 'number' && quantity > 1 ? `${quantity} × ` : '';
      return [`${qty}${description.trim()}`];
    });
    return parts.length > 0 ? parts.join(', ') : null;
  }

  /**
   * Place of supply for a courier is where the goods are handed over — the pickup address.
   * Falls back to the quote's origin (admin manual flow), then to the supplier's own state, the
   * last of which makes it intra-state: the conservative default when the origin genuinely is
   * not recorded anywhere.
   */
  private placeOfSupplyFor(
    order: OrderForInvoice,
    settings: { stateName: string | null },
  ): string {
    return (
      order.pickupRequest?.pickupState ??
      order.quote?.originState ??
      settings.stateName!
    );
  }

  /** How one order reads as a printed line: the number the customer knows it by, and where. */
  private lineDescriptionFor(order: OrderForInvoice): string {
    const awb = order.shipments[0]?.internalTrackingNumber;
    const destination = order.quote
      ? `${order.quote.destCity}, ${order.quote.destCountry}`
      : null;
    if (awb && destination) return `${awb} — ${destination}`;
    if (awb) return awb;
    return `Order ${order.id.slice(0, 8)}`;
  }

  /** Single-order entry point; same idempotency guarantee as the bulk path. */
  async generateForOrder(orderId: string, actorId: string): Promise<Invoice> {
    const existing = await this.prisma.invoice.findUnique({
      where: { orderId },
    });
    if (existing) return existing;

    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      ...ORDER_FOR_INVOICE,
    });
    if (!order) throw new NotFoundException(`Order ${orderId} not found`);
    if (order.status === 'CANCELLED') {
      throw new BadRequestException('A cancelled order cannot be invoiced');
    }
    return this.issueForOrder(order, actorId);
  }

  /**
   * The supplier fields a tax invoice is not a tax invoice without.
   *
   * Refuse rather than emit a document with blanks where statutory fields belong. This is the one
   * check that must never be softened into a warning: an invoice missing the supplier's GSTIN is
   * not a tax invoice, and issuing it consumes a number in the series regardless. Shared by both
   * issue paths so a one-off invoice cannot slip past the bar the order path enforces.
   */
  private async requireCompleteSettings() {
    const settings = await this.companySettings.get();
    const missing = (
      [
        ['GSTIN', settings.gstin],
        ['legal name', settings.legalName],
        ['address', settings.address],
        ['state', settings.stateName],
        ['state code', settings.stateCode],
        ['SAC code', settings.sacCode],
      ] as const
    )
      .filter(([, value]) => !value)
      .map(([label]) => label);
    if (missing.length > 0) {
      throw new BadRequestException(
        `Company ${missing.join(', ')} must be set in Settings before invoices can be issued`,
      );
    }
    return settings;
  }

  /**
   * A one-off invoice with no order behind it — a re-delivery fee, a packaging charge, a
   * correction billed separately. The admin names the customer, the gross amount and what it is
   * for; everything statutory (series, supplier snapshot, CGST/SGST vs IGST) is derived exactly
   * as it is for an order-backed invoice, because an auditor cannot tell the two apart and the
   * document must not either.
   *
   * The amount is TAX-INCLUSIVE, matching the manual-quote path: staff type the number the
   * customer actually pays, and the taxable value is back-derived from it. Typing a pre-tax
   * figure and having the total come out higher than the number quoted is the mistake this
   * avoids.
   */
  async issueCustom(
    input: {
      /** The account billed; omit to bill `billTo` (the GST invoice builder). */
      customerId?: string;
      billTo?: CustomInvoiceBillToDto;
      shipment?: CustomInvoiceShipmentDto;
      grossAmount?: number;
      description?: string;
      lines?: CustomInvoiceLineDto[];
      boxes?: CustomsInvoiceBoxDto[];
      placeOfSupplyState?: string;
      /** YYYY-MM-DD; today when omitted. */
      invoiceDate?: string;
    },
    // Null when nobody on staff did this: a customer cancelling their own order is billed
    // the fee too, and a customer is not an AdminUser the invoice or audit row could name.
    actorId: string | null,
  ): Promise<Invoice> {
    const settings = await this.requireCompleteSettings();
    const boxes = cleanCustomBoxes(input.boxes);

    const shipment = cleanShipment(input.shipment);
    // With no account and nothing typed under "billed to", the consignor is billed: the sender
    // is who pays for a parcel in nearly every case, so the office types them once.
    const customer = await this.billedParty(
      input.customerId,
      input.billTo,
      shipment?.consignor ?? null,
    );
    const billedWithoutAccount = customer.id === null;
    const stored =
      shipment || billedWithoutAccount
        ? {
            ...(shipment ?? {}),
            billedWithoutAccount,
            ...(customer.email ? { billedToEmail: customer.email } : {}),
          }
        : null;
    const printed = shipmentExtras(stored);

    const lines = input.lines ?? [];
    // The total is RECOMPUTED from the rows rather than taken from the request. The form shows a
    // running total from the same shared helper, so the two agree — but what goes on the tax
    // document is what its own rows add up to, never a number the client asserted.
    const grossAmount =
      lines.length > 0 ? customInvoiceTotal(lines) : (input.grossAmount ?? 0);
    if (grossAmount <= 0) {
      throw new BadRequestException(
        lines.length > 0
          ? 'The shipment rows add up to zero — there is nothing to invoice'
          : 'An amount is required',
      );
    }
    const description =
      input.description?.trim() ||
      (lines.length > 0
        ? `Freight charges — ${lines.length} shipment${lines.length === 1 ? '' : 's'} as per the schedule below`
        : shipment
          ? [
              'International courier charges',
              shipment.awbNumber ? `AWB ${shipment.awbNumber}` : null,
              printed.destination ? `to ${printed.destination}` : null,
            ]
              .filter(Boolean)
              .join(', ')
          : null);
    if (!description) {
      throw new BadRequestException('A description is required');
    }

    const gstPercent =
      this.config.get<number>('INVOICE_GST_PERCENT') ?? DEFAULT_GST_PERCENT;
    const taxableValue = round2(grossAmount / (1 + gstPercent / 100));

    // Customer carries only a free-text address, no structured state, so there is nothing
    // reliable to infer from. Falls back to the supplier's own state, which makes the supply
    // intra-state — the same conservative default the order path uses when no origin is
    // recorded. The admin form exposes this field precisely so an inter-state supply can be
    // stated rather than guessed.
    const placeOfSupplyState = input.placeOfSupplyState ?? settings.stateName!;
    const placeOfSupplyCode =
      gstStateCode(placeOfSupplyState) ?? settings.stateCode!;

    const split = splitGst(
      taxableValue,
      // Subtracted rather than computed, so taxable + tax lands exactly on the gross the
      // customer was told.
      round2(grossAmount - taxableValue),
      isIntraStateSupply(settings.stateCode, placeOfSupplyCode),
    );

    const invoiceDate = this.resolveInvoiceDate(input.invoiceDate);
    const financialYear = indianFinancialYear(invoiceDate);
    const sequence = await nextSequenceNumber(
      this.prisma,
      `invoice:${financialYear}`,
    );

    const invoice = await this.prisma.invoice.create({
      data: {
        invoiceNumber: formatInvoiceNumber(sequence, financialYear),
        sequenceNumber: sequence,
        financialYear,
        orderId: null,
        customerId: customer.id,
        customLineDescription: description,
        customLines:
          lines.length > 0
            ? (lines as unknown as Prisma.InputJsonValue)
            : Prisma.DbNull,
        customBoxes:
          boxes.length > 0
            ? (boxes as unknown as Prisma.InputJsonValue)
            : Prisma.DbNull,
        customShipment: stored
          ? (stored as unknown as Prisma.InputJsonValue)
          : Prisma.DbNull,
        invoiceDate,

        ...invoiceParties(settings, customer),

        placeOfSupplyState,
        placeOfSupplyCode,
        sacCode: settings.sacCode!,

        taxableValue,
        ...split,
        nonTaxableCharges: 0,
        totalAmount: round2(grossAmount),
        breakdownSource: 'CUSTOM',
        issuedByAdminId: actorId,
      },
    });

    const pdfPath = await this.storePdf(
      invoice,
      {
        ...this.builderExtras(printed),
        // The schedule prints as its own table; the single derived line is replaced by it.
        customLines: lines.length > 0 ? lines : undefined,
        boxes,
      },
      settings,
    );

    if (actorId)
      await this.prisma.auditLog.create({
        data: {
          actorId,
          action: 'INVOICE_ISSUED',
          entity: 'Invoice',
          entityId: invoice.id,
          before: {},
          after: {
            invoiceNumber: invoice.invoiceNumber,
            customerId: customer.id,
            billedWithoutAccount,
            totalAmount: invoice.totalAmount,
            breakdownSource: 'CUSTOM',
          },
        },
      });

    return this.prisma.invoice.update({
      where: { id: invoice.id },
      data: { pdfPath },
    });
  }

  /**
   * Who a custom invoice bills: the customer account named, or the details typed on the GST
   * invoice builder when there is no account for them (id null).
   */
  /** The date typed on the builder, or now. Never in the future: that would back-date a tax document forwards. */
  private resolveInvoiceDate(day: string | undefined): Date {
    if (!day) return new Date();
    const picked = new Date(`${day.slice(0, 10)}T05:30:00.000Z`);
    if (Number.isNaN(picked.getTime())) {
      throw new BadRequestException('The invoice date is not a valid date');
    }
    if (picked.getTime() > Date.now()) {
      throw new BadRequestException('The invoice date cannot be in the future');
    }
    return picked;
  }

  private async billedParty(
    customerId: string | undefined,
    billTo: CustomInvoiceBillToDto | undefined,
    consignor: {
      name: string;
      legalName?: string | null;
      phone?: string | null;
      address?: string | null;
    } | null = null,
  ): Promise<{
    id: string | null;
    name: string;
    phone: string;
    gstin: string | null;
    address: string | null;
    /** Only for a buyer typed on the builder; an account's email lives on the account. */
    email: string | null;
  }> {
    if (customerId) {
      const customer = await this.prisma.customer.findUnique({
        where: { id: customerId },
      });
      if (!customer) {
        throw new NotFoundException(`Customer ${customerId} not found`);
      }
      return { ...customer, email: null };
    }
    const typedName = billTo?.name?.trim();
    const baseName = typedName || consignor?.name?.trim();
    if (!baseName) {
      throw new BadRequestException(
        'Pick a customer, or enter the consignor or the name the invoice is billed to.',
      );
    }
    const typed = Boolean(typedName);
    // The registered (legal) name is what a tax invoice should carry, so it wins over the name
    // the office uses day to day when one is given.
    const legalName = (
      typed ? billTo?.legalName : consignor?.legalName
    )?.trim();
    return {
      id: null,
      name: legalName || baseName,
      phone: (typed ? billTo?.phone : consignor?.phone)?.trim() ?? '',
      gstin: billTo?.gstin?.trim().toUpperCase() || null,
      address: (typed ? billTo?.address : consignor?.address)?.trim() || null,
      email: (typed ? billTo?.email : null)?.trim() || null,
    };
  }

  /** The PDF extras for a custom invoice's stored shipment details (none on most). */
  private builderExtras(printed: ReturnType<typeof shipmentExtras>) {
    return {
      shipments: printed.shipments,
      destination: printed.destination,
      weightKg: printed.weightKg,
      consignee: printed.consignee,
      consignor: printed.consignor,
      shipmentDetails: printed.details,
      scheduleColumns: printed.scheduleColumns,
      layout: printed.layout,
      hsnCode: printed.hsnCode,
      billingPeriod: printed.billingPeriod,
      bank: printed.bank,
      extraColumns: printed.extraColumns,
      recipientEmail: printed.recipientEmail,
    };
  }

  /** A customer's own bills. Scoped by customerId, never by a client-supplied filter. */
  listForCustomer(customerId: string): Promise<Invoice[]> {
    return this.prisma.invoice.findMany({
      where: { customerId },
      orderBy: { invoiceDate: 'desc' },
    });
  }

  /**
   * Same as readPdf, but proves the invoice belongs to the caller first. A customer route must
   * never reach readPdf directly — invoice ids are uuids, but "hard to guess" is not access
   * control, and this is somebody's tax document.
   */
  async readPdfForCustomer(
    id: string,
    customerId: string,
  ): Promise<{ buffer: Buffer; filename: string }> {
    const invoice = await this.findOne(id);
    if (invoice.customerId !== customerId) {
      // 404, not 403: a 403 would confirm the invoice exists.
      throw new NotFoundException(`Invoice ${id} not found`);
    }
    return this.readPdf(id);
  }

  private async issueForOrder(
    order: OrderForInvoice,
    actorId: string,
  ): Promise<Invoice> {
    const settings = await this.requireCompleteSettings();

    const breakdown = this.breakdownFor(order);
    if (!breakdown) {
      throw new BadRequestException(
        'Order has no priced amount to invoice — quote it or record a payment first',
      );
    }

    // Place of supply for a courier is where the goods are handed over, which is the pickup
    // address. Falls back to the quote's origin (admin manual flow), then to the supplier's own
    // state — the last of which makes it intra-state, the conservative default when the origin
    // genuinely isn't recorded anywhere.
    const placeOfSupplyState =
      order.pickupRequest?.pickupState ??
      order.quote?.originState ??
      settings.stateName!;
    const placeOfSupplyCode =
      gstStateCode(placeOfSupplyState) ?? settings.stateCode!;

    const split = splitGst(
      breakdown.taxableValue,
      breakdown.gstAmount,
      isIntraStateSupply(settings.stateCode, placeOfSupplyCode),
    );

    // Never more than the bill itself — a generous coupon reduces the total to zero, never below.
    const discount = Math.min(order.discountAmount ?? 0, breakdown.totalAmount);

    const invoiceDate = new Date();
    const financialYear = indianFinancialYear(invoiceDate);
    // Counter is per financial year, because the series restarts each year.
    const sequence = await nextSequenceNumber(
      this.prisma,
      `invoice:${financialYear}`,
    );

    const invoice = await this.prisma.invoice.create({
      data: {
        invoiceNumber: formatInvoiceNumber(sequence, financialYear),
        sequenceNumber: sequence,
        financialYear,
        orderId: order.id,
        customerId: order.customerId,
        invoiceDate,

        ...invoiceParties(settings, order.customer),

        placeOfSupplyState,
        placeOfSupplyCode,
        sacCode: settings.sacCode!,

        taxableValue: breakdown.taxableValue,
        ...split,
        nonTaxableCharges: breakdown.nonTaxableCharges,
        // Taken off AFTER tax: the taxable value and the tax on it stay what the supply was
        // worth, and the coupon comes off the payable total underneath. Capped at the total so
        // a coupon worth more than the shipment cannot produce a negative invoice.
        discountAmount: discount,
        // Says where the deduction came from: the customer's coupon, a discount the partner gave
        // at pickup, or both (order.discountAmount is their sum).
        discountCode:
          [
            order.coupon?.code,
            order.pickupRequest?.doorDiscountAmount ? 'pickup discount' : null,
          ]
            .filter(Boolean)
            .join(' + ') || null,
        totalAmount: round2(breakdown.totalAmount - discount),
        breakdownSource: breakdown.source,
        issuedByAdminId: actorId,
      },
    });

    // Rendered once, at issue time, and served from disk forever after. Re-rendering on each
    // download would let a template change silently alter a document already sent to a customer
    // and filed with their accountant.
    const pdfPath = await this.renderAndStorePdf(invoice, order, settings);

    await this.prisma.auditLog.create({
      data: {
        actorId,
        action: 'INVOICE_ISSUED',
        entity: 'Invoice',
        entityId: invoice.id,
        before: {},
        after: {
          invoiceNumber: invoice.invoiceNumber,
          orderId: order.id,
          totalAmount: invoice.totalAmount,
          breakdownSource: invoice.breakdownSource,
        },
      },
    });

    return this.prisma.invoice.update({
      where: { id: invoice.id },
      data: { pdfPath },
    });
  }

  private renderAndStorePdf(
    invoice: Invoice,
    order: OrderForInvoice,
    branding: InvoiceBranding,
  ): Promise<string> {
    return this.storePdf(
      invoice,
      {
        shipments: order.shipments.map((shipment) => ({
          // The carrier's AWB once mapped (the number the customer can track with at the
          // carrier), our own reference until then.
          trackingNumber:
            shipment.externalTrackingNumbers.find(
              (etn) => etn.providerId === shipment.providerId,
            )?.externalTrackingNumber ?? shipment.internalTrackingNumber,
          providerName: shipment.provider.name,
        })),
        destination: order.quote
          ? `${order.quote.destCity}, ${order.quote.destCountry}`
          : null,
        weightKg:
          order.pickupRequest?.verifiedWeightKg ??
          order.pickupRequest?.estimatedWeightKg ??
          order.quote?.weightKg ??
          null,
        // What was sent, box by box: the items as booked (or corrected at the door) and the
        // boxes as measured there.
        boxes: orderContentsBoxes(
          order.quote?.items,
          order.pickupRequest?.verifiedPackages ?? order.quote?.packages,
        ),
        // Who it goes to: the delivery address from the quote, as confirmed at the door.
        consignee: invoiceConsignee(order.quote),
        addedAtDoor: order.pickupRequest?.doorSurchargeAmount
          ? {
              amount: order.pickupRequest.doorSurchargeAmount,
              reason: order.pickupRequest.doorSurchargeReason,
            }
          : null,
      },
      branding,
    );
  }

  /**
   * Renders and uploads the PDF once, at issue time. Shared by both issue paths.
   *
   * Returns the S3 object key, which is what Invoice.pdfPath stores. Partitioned by the
   * invoice's own date rather than upload time so a back-dated re-issue lands in the period it
   * belongs to, and so a year's invoices can be listed under one prefix.
   */
  private async storePdf(
    invoice: Invoice,
    extras: Parameters<InvoicePdfService['render']>[1],
    branding: InvoiceBranding,
  ): Promise<string> {
    const buffer = await this.invoicePdf.render(invoice, extras, branding);
    const key = this.storageKeyFor(invoice);
    await this.storage.put(key, buffer, 'application/pdf');
    return key;
  }

  /** e.g. "invoices/2026/09/NW-2026-27-00042.pdf" — slashes are illegal inside a key segment. */
  private storageKeyFor(invoice: Invoice): string {
    const date = invoice.invoiceDate ?? new Date();
    const year = date.getUTCFullYear();
    const month = String(date.getUTCMonth() + 1).padStart(2, '0');
    return `invoices/${year}/${month}/${this.filenameFor(invoice)}`;
  }

  // -------------------------------------------------------------------------
  // Reading
  // -------------------------------------------------------------------------

  async list(filters: {
    customerIds?: string[];
    q?: string;
    from?: Date;
    to?: Date;
    skip?: number;
    take?: number;
  }) {
    const where: Prisma.InvoiceWhereInput = {};
    if (filters.customerIds?.length) {
      where.customerId = { in: filters.customerIds };
    }
    const q = filters.q?.trim();
    if (q) {
      const has = { contains: q, mode: 'insensitive' as const };
      where.OR = [
        { invoiceNumber: has },
        { recipientName: has },
        { recipientPhone: has },
        { recipientGstin: has },
        { customLineDescription: has },
        { order: { shipments: { some: { internalTrackingNumber: has } } } },
      ];
    }
    if (filters.from || filters.to) {
      where.invoiceDate = {
        ...(filters.from ? { gte: filters.from } : {}),
        ...(filters.to ? { lte: filters.to } : {}),
      };
    }

    const [items, total] = await Promise.all([
      this.prisma.invoice.findMany({
        where,
        orderBy: { invoiceDate: 'desc' },
        skip: filters.skip ?? 0,
        take: filters.take ?? 50,
        include: { customer: { select: { name: true, phone: true } } },
      }),
      this.prisma.invoice.count({ where }),
    ]);
    return { items, total };
  }

  /**
   * Every invoice one customer was issued between two dates (YYYY-MM-DD, inclusive, India time),
   * added up: the monthly, quarterly, yearly or custom statement. Cancelled invoices are counted
   * but left out, since they bill nothing.
   */
  async statement(
    customerId: string,
    from: string,
    to: string,
  ): Promise<InvoiceStatementDto> {
    if (from > to) {
      throw new BadRequestException(
        'The start date must be on or before the end date',
      );
    }
    let bounds: { start: Date; end: Date };
    try {
      bounds = statementBounds(from, to);
    } catch {
      throw new BadRequestException('Dates must be YYYY-MM-DD');
    }
    const customer = await this.prisma.customer.findUnique({
      where: { id: customerId },
    });
    if (!customer) {
      throw new NotFoundException(`Customer ${customerId} not found`);
    }

    const rows = await this.prisma.invoice.findMany({
      where: {
        customerId,
        invoiceDate: { gte: bounds.start, lt: bounds.end },
      },
      orderBy: [{ invoiceDate: 'asc' }, { sequenceNumber: 'asc' }],
      include: {
        customer: { select: { name: true, phone: true } },
        _count: { select: { lines: true } },
        order: {
          select: {
            shipments: { select: { internalTrackingNumber: true }, take: 1 },
            quote: { select: { destCity: true, destCountry: true } },
          },
        },
      },
    });

    const issued = rows.filter((row) => row.status !== 'CANCELLED');
    const describe = (row: (typeof rows)[number]): string => {
      if (row.kind === 'CONSOLIDATED') {
        const n = row._count.lines;
        return `Consolidated invoice, ${n} shipment${n === 1 ? '' : 's'}`;
      }
      if (row.customLineDescription) return row.customLineDescription;
      const awb = row.order?.shipments[0]?.internalTrackingNumber;
      const where = row.order?.quote
        ? [row.order.quote.destCity, row.order.quote.destCountry]
            .filter(Boolean)
            .join(', ')
        : '';
      return [awb ? `Shipment ${awb}` : 'Courier services', where]
        .filter(Boolean)
        .join(' to ');
    };
    const sum = (pick: (row: (typeof rows)[number]) => number) =>
      round2(issued.reduce((acc, row) => acc + pick(row), 0));

    return {
      customer: {
        id: customer.id,
        name: customer.name,
        phone: dialablePhone(customer.phone) ?? '',
        gstin: customer.gstin,
        address: customer.address,
      },
      from,
      to,
      period: statementPeriodLabel(from, to),
      invoices: issued.map((row) => ({
        ...toInvoiceDto(row),
        description: describe(row),
      })),
      cancelledCount: rows.length - issued.length,
      totals: {
        taxableValue: sum((r) => r.taxableValue),
        cgstAmount: sum((r) => r.cgstAmount),
        sgstAmount: sum((r) => r.sgstAmount),
        igstAmount: sum((r) => r.igstAmount),
        totalTax: sum((r) => r.totalTax),
        nonTaxableCharges: sum((r) => r.nonTaxableCharges),
        discountAmount: sum((r) => r.discountAmount),
        totalAmount: sum((r) => r.totalAmount),
      },
    };
  }

  /** The statement as a PDF. Rendered on demand and not stored: it is a summary, not a record. */
  async statementPdf(
    customerId: string,
    from: string,
    to: string,
  ): Promise<{ buffer: Buffer; filename: string }> {
    const statement = await this.statement(customerId, from, to);
    const settings = await this.companySettings.get();
    const buffer = await this.invoicePdf.renderStatement(
      statement,
      {
        name:
          settings.legalName ?? settings.companyName ?? 'NationWide Logistics',
        gstin: settings.gstin,
        address: settings.address,
      },
      settings,
    );
    const name = statement.customer.name
      .replace(/[^A-Za-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    return {
      buffer,
      filename: `statement-${name || 'customer'}-${from}-to-${to}.pdf`,
    };
  }

  async findOne(id: string): Promise<Invoice> {
    const invoice = await this.prisma.invoice.findUnique({ where: { id } });
    if (!invoice) throw new NotFoundException(`Invoice ${id} not found`);
    return invoice;
  }

  /**
   * The signature the customer gave at a pickup, for the customs invoice's signature box. Null
   * when they have not signed. A signature that is on record but cannot be read fails the
   * request rather than printing a blank box the office would take for a signed one.
   */
  async customsSignature(pickupId: string): Promise<CustomsSignature | null> {
    const pickup = await this.prisma.pickupRequest.findUnique({
      where: { id: pickupId },
      select: { signatureKey: true, signedByName: true, signedAt: true },
    });
    if (!pickup) throw new NotFoundException('Pickup not found');
    if (!pickup.signatureKey || !pickup.signedAt) return null;
    try {
      const image = await this.storage.get(pickup.signatureKey);
      return {
        image,
        signedByName: pickup.signedByName ?? '',
        signedAt: pickup.signedAt,
      };
    } catch (err) {
      this.logger.error(
        `Customer signature ${pickup.signatureKey} could not be read: ${String(err)}`,
      );
      throw new ServiceUnavailableException(
        "Couldn't load the customer's signature. Try again.",
      );
    }
  }

  async readPdf(id: string): Promise<{ buffer: Buffer; filename: string }> {
    const invoice = await this.findOne(id);
    // A numbered invoice with no PDF used to be a dead end: the row is created first and the
    // document rendered and uploaded after, so a storage outage at that moment burned a number
    // from the statutory series and left a bill nobody could ever download. Rendering it now
    // closes that hole — and only when the file is MISSING. An invoice that already has one is
    // never re-rendered: the stored PDF is the tax record, and reprinting it from today's
    // company settings would quietly rewrite history.
    if (!invoice.pdfPath) {
      const repaired = await this.repairMissingPdf(invoice);
      return { buffer: repaired, filename: this.filenameFor(invoice) };
    }
    // Not yet with the customer: it still follows the current template (see refreshFromTemplate).
    const current = await this.refreshFromTemplate(invoice);
    const buffer = await this.storage.get(current.pdfPath ?? invoice.pdfPath);
    return { buffer, filename: this.filenameFor(invoice) };
  }

  /**
   * An invoice that has not been sent yet follows the active brand template.
   *
   * The PDF is drawn once, when the invoice is issued, and the supplier's name, GSTIN, address
   * and contact details are copied onto the invoice at that moment. Without this, editing the
   * template (a new legal name, a corrected address, new terms, a new logo, a new layout) never
   * reached the invoices generated automatically after a payment: they kept showing the old
   * details until someone cancelled and reissued them.
   *
   * Once the customer has the invoice, it is theirs and a filed tax document: it never changes
   * (see readPdf). Supplier state and the tax split also stay as issued, because changing the
   * state would change which tax applies. Only ORDER and CUSTOM invoices can be redrawn from
   * their own stored data; a consolidated one is left alone. Never throws: a template that is
   * incomplete simply leaves the invoice as it was.
   */
  private async refreshFromTemplate(invoice: Invoice): Promise<Invoice> {
    if (
      invoice.sentAt ||
      invoice.status === 'CANCELLED' ||
      (invoice.kind !== 'ORDER' && invoice.kind !== 'CUSTOM')
    ) {
      return invoice;
    }
    try {
      const settings = await this.requireCompleteSettings();
      const supplier = {
        supplierName: settings.legalName!,
        supplierGstin: settings.gstin!,
        supplierAddress: settings.address!,
        supplierEmail: settings.supportEmail,
        supplierPhone: settings.supportPhone,
      };
      const refreshed =
        invoice.supplierName === supplier.supplierName &&
        invoice.supplierGstin === supplier.supplierGstin &&
        invoice.supplierAddress === supplier.supplierAddress &&
        invoice.supplierEmail === supplier.supplierEmail &&
        invoice.supplierPhone === supplier.supplierPhone
          ? invoice
          : await this.prisma.invoice.update({
              where: { id: invoice.id },
              data: supplier,
            });
      const pdfPath = await this.renderStoredInvoice(refreshed, settings);
      return pdfPath === refreshed.pdfPath
        ? refreshed
        : await this.prisma.invoice.update({
            where: { id: refreshed.id },
            data: { pdfPath },
          });
    } catch (error) {
      this.logger.warn(
        `Invoice ${invoice.invoiceNumber} was not refreshed from the template: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return invoice;
    }
  }

  /** Draws an invoice from its own stored data and the given template; returns the storage key. */
  private async renderStoredInvoice(
    invoice: Invoice,
    settings: InvoiceBranding,
  ): Promise<string> {
    const order = invoice.orderId
      ? await this.prisma.order.findUnique({
          where: { id: invoice.orderId },
          ...ORDER_FOR_INVOICE,
        })
      : null;
    return order
      ? this.renderAndStorePdf(invoice, order, settings)
      : this.storePdf(
          invoice,
          {
            ...this.builderExtras(shipmentExtras(invoice.customShipment)),
            customLines:
              (invoice.customLines as CustomInvoiceLineDto[] | null) ??
              undefined,
            boxes:
              (invoice.customBoxes as CustomsInvoiceBoxDto[] | null) ??
              undefined,
          },
          settings,
        );
  }

  /**
   * Render and store the document for an invoice that has none, and remember where it went.
   *
   * Uses the invoice's OWN frozen columns for everything statutory — the parties, the place of
   * supply, the tax split — so what comes out is the bill that was issued, not a fresh one priced
   * at today's rates. Only the presentation (logo, terms) comes from current settings, which is
   * the same thing that would have happened had the upload succeeded first time.
   */
  private async repairMissingPdf(invoice: Invoice): Promise<Buffer> {
    const settings = await this.companySettings.get();
    const pdfPath = await this.renderStoredInvoice(invoice, settings);

    await this.prisma.invoice.update({
      where: { id: invoice.id },
      data: { pdfPath },
    });
    this.logger.warn(
      `Invoice ${invoice.invoiceNumber} had no stored PDF; rendered one on demand`,
    );
    return this.storage.get(pdfPath);
  }

  /** Slashes are illegal in filenames and the invoice number is full of them. */
  filenameFor(invoice: Invoice): string {
    return `${invoice.invoiceNumber.replace(/\//g, '-')}.pdf`;
  }

  // -------------------------------------------------------------------------
  // Public signed links
  // -------------------------------------------------------------------------

  /**
   * WhatsApp cannot use the authenticated admin download route: Meta's servers fetch the media
   * themselves and carry no session. So the link handed to them is unguessable instead of
   * authenticated — an HMAC of the invoice id under the app's signing secret.
   *
   * Deliberately NOT time-limited. The customer keeps this message as their copy of a tax
   * document, and a link that dies in an hour makes the attachment worthless a week later. The
   * security property being relied on is that the token cannot be forged or enumerated.
   */
  signatureFor(invoiceId: string): string {
    return createHmac(
      'sha256',
      this.config.getOrThrow<string>('JWT_ACCESS_SECRET'),
    )
      .update(`invoice:${invoiceId}`)
      .digest('hex');
  }

  verifySignature(invoiceId: string, token: string): boolean {
    const expected = Buffer.from(this.signatureFor(invoiceId));
    const provided = Buffer.from(token);
    // Length check first: timingSafeEqual throws rather than returning false on a length
    // mismatch, which would turn a malformed token into a 500.
    return (
      expected.length === provided.length && timingSafeEqual(expected, provided)
    );
  }

  publicUrlFor(invoice: Invoice): string {
    const base = this.config
      .getOrThrow<string>('PUBLIC_BASE_URL')
      .replace(/\/+$/, '');
    return `${base}/api/v1/public/invoices/${invoice.id}/${this.signatureFor(invoice.id)}`;
  }

  // -------------------------------------------------------------------------
  // Sending
  // -------------------------------------------------------------------------

  /**
   * Queues the invoice to the customer over WhatsApp as a document attachment.
   *
   * sentAt is set when the job is ACCEPTED, not when it is delivered — actual delivery arrives
   * later on the status webhook and lands on the Notification row, which is where per-message
   * delivery state belongs. Storing "delivered" here too would give two sources of truth.
   */
  async sendToWhatsApp(id: string): Promise<Invoice> {
    const invoice = await this.findOne(id);
    if (invoice.status === 'CANCELLED') {
      throw new BadRequestException('A cancelled invoice cannot be sent');
    }
    if (!invoice.pdfPath) {
      throw new BadRequestException(
        'Invoice has no rendered PDF to send — re-generate it first',
      );
    }
    if (!invoice.customerId) {
      throw new BadRequestException(
        "This customer's account was deleted, so there is no one to send it to. Download the PDF instead.",
      );
    }
    // What the customer receives is the invoice as the template reads today. After this send it
    // is theirs and stops changing.
    await this.refreshFromTemplate(invoice);

    await this.notifications.enqueue(
      invoice.customerId,
      'WHATSAPP',
      NOTIFICATION_TEMPLATES.INVOICE_READY,
      {
        invoiceNumber: invoice.invoiceNumber,
        amount: invoice.totalAmount.toFixed(2),
        customerName: invoice.recipientName,
      },
      { url: this.publicUrlFor(invoice), filename: this.filenameFor(invoice) },
    );

    return this.prisma.invoice.update({
      where: { id: invoice.id },
      data: { sentAt: new Date() },
    });
  }

  /** Bulk send; same partial-success reporting as generation. */
  async sendMany(ids: string[]): Promise<GenerateSummary> {
    const summary: GenerateSummary = { created: [], skipped: [], failed: [] };
    for (const id of ids) {
      try {
        await this.sendToWhatsApp(id);
        summary.created.push(id);
      } catch (error) {
        summary.failed.push({
          orderId: id,
          reason: error instanceof Error ? error.message : String(error),
        });
      }
    }
    return summary;
  }

  // -------------------------------------------------------------------------
  // Review before sending
  // -------------------------------------------------------------------------

  /**
   * An order's invoice, made ready for staff to check after they map (or change) the carrier
   * AWB. Nothing is sent from here: the customer receives it only when staff press Send.
   *
   * Issued now if the order is paid and has none yet; otherwise the existing PDF is redrawn so it
   * prints the AWB just mapped. Null when the order is not paid yet: there is nothing to bill.
   */
  async prepareForReview(
    internalTrackingNumber: string,
    actorId: string,
  ): Promise<Invoice | null> {
    const shipment = await this.prisma.shipment.findUnique({
      where: { internalTrackingNumber },
      select: {
        orderId: true,
        order: { select: { paymentStatus: true, status: true } },
      },
    });
    if (!shipment) {
      throw new NotFoundException(
        `Tracking number ${internalTrackingNumber} not found`,
      );
    }
    const existing = await this.prisma.invoice.findUnique({
      where: { orderId: shipment.orderId },
    });
    if (!existing) {
      if (
        shipment.order.paymentStatus !== 'PAID' ||
        shipment.order.status === 'CANCELLED'
      ) {
        return null;
      }
      // Rendered with the mapped AWB already.
      return this.generateForOrder(shipment.orderId, actorId);
    }
    if (existing.status === 'CANCELLED') return existing;
    return this.redraw(existing);
  }

  /**
   * The moment an AWB is mapped, the customer gets their GST invoice on WhatsApp with that AWB
   * printed on it: issued now if the order is paid and has none, otherwise redrawn. Mapping a
   * corrected AWB sends the corrected copy.
   *
   * Never throws: the AWB is already saved, and a missing GSTIN in Settings or a WhatsApp outage
   * must not undo that. The result says what happened so staff can act on a failure.
   */
  async sendAfterAwbMapped(
    internalTrackingNumber: string,
    actorId: string,
  ): Promise<AwbInvoiceDeliveryDto> {
    try {
      const invoice = await this.prepareForReview(
        internalTrackingNumber,
        actorId,
      );
      if (!invoice || invoice.status === 'CANCELLED') {
        return { status: 'NOT_BILLABLE', invoiceNumber: null, reason: null };
      }
      const sent = await this.sendToWhatsApp(invoice.id);
      return {
        status: 'SENT',
        invoiceNumber: sent.invoiceNumber,
        reason: null,
      };
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      this.logger.warn(
        `AWB mapped on ${internalTrackingNumber} but the invoice was not sent: ${reason}`,
      );
      return { status: 'FAILED', invoiceNumber: null, reason };
    }
  }

  /**
   * Corrections while reviewing. Only before the invoice is sent: once the customer has it, the
   * document they filed must not change under them, so a correction then is Cancel and reissue.
   * Same number, tax recalculated, PDF redrawn.
   */
  async updateBeforeSend(
    id: string,
    dto: UpdateInvoiceDto,
    actorId: string,
  ): Promise<Invoice> {
    const invoice = await this.findOne(id);
    if (invoice.status === 'CANCELLED') {
      throw new BadRequestException('A cancelled invoice cannot be edited');
    }
    if (invoice.kind !== 'ORDER') {
      throw new BadRequestException(
        'Only an order invoice can be edited here. Cancel and reissue this one instead.',
      );
    }
    if (invoice.sentAt) {
      throw new BadRequestException(
        'This invoice was already sent to the customer. Cancel it and issue a new one to correct it.',
      );
    }

    const placeOfSupplyState =
      dto.placeOfSupplyState?.trim() || invoice.placeOfSupplyState;
    const placeOfSupplyCode = gstStateCode(placeOfSupplyState);
    if (!placeOfSupplyCode) {
      throw new BadRequestException(
        `"${placeOfSupplyState}" is not an Indian state or union territory`,
      );
    }

    // The rate the invoice was issued at, kept: staff correct the amount, not the GST rate.
    const ratePercent =
      invoice.taxableValue > 0
        ? (invoice.totalTax / invoice.taxableValue) * 100
        : DEFAULT_GST_PERCENT;
    const taxableValue = round2(dto.taxableValue ?? invoice.taxableValue);
    const split = splitGst(
      taxableValue,
      round2((taxableValue * ratePercent) / 100),
      isIntraStateSupply(invoice.supplierStateCode, placeOfSupplyCode),
    );
    const nonTaxableCharges = round2(
      dto.nonTaxableCharges ?? invoice.nonTaxableCharges,
    );
    const gross = taxableValue + split.totalTax + nonTaxableCharges;
    const discountAmount = round2(
      Math.min(dto.discountAmount ?? invoice.discountAmount, gross),
    );

    const data = {
      recipientName: dto.recipientName?.trim() ?? invoice.recipientName,
      recipientPhone: dto.recipientPhone?.trim() ?? invoice.recipientPhone,
      recipientGstin:
        dto.recipientGstin === undefined
          ? invoice.recipientGstin
          : dto.recipientGstin.trim().toUpperCase() || null,
      recipientAddress:
        dto.recipientAddress === undefined
          ? invoice.recipientAddress
          : dto.recipientAddress.trim() || null,
      placeOfSupplyState,
      placeOfSupplyCode,
      taxableValue,
      ...split,
      nonTaxableCharges,
      discountAmount,
      totalAmount: round2(gross - discountAmount),
    };

    const updated = await this.prisma.invoice.update({
      where: { id },
      data,
    });
    await this.prisma.auditLog.create({
      data: {
        actorId,
        action: 'INVOICE_EDITED',
        entity: 'Invoice',
        entityId: id,
        before: {
          recipientName: invoice.recipientName,
          recipientPhone: invoice.recipientPhone,
          recipientGstin: invoice.recipientGstin,
          recipientAddress: invoice.recipientAddress,
          placeOfSupplyState: invoice.placeOfSupplyState,
          taxableValue: invoice.taxableValue,
          totalTax: invoice.totalTax,
          nonTaxableCharges: invoice.nonTaxableCharges,
          discountAmount: invoice.discountAmount,
          totalAmount: invoice.totalAmount,
        },
        after: {
          recipientName: data.recipientName,
          recipientPhone: data.recipientPhone,
          recipientGstin: data.recipientGstin,
          recipientAddress: data.recipientAddress,
          placeOfSupplyState: data.placeOfSupplyState,
          taxableValue: data.taxableValue,
          totalTax: data.totalTax,
          nonTaxableCharges: data.nonTaxableCharges,
          discountAmount: data.discountAmount,
          totalAmount: data.totalAmount,
        },
      },
    });
    return this.redraw(updated);
  }

  /** Re-render an order invoice's PDF from its current fields and the order's current AWB. */
  private async redraw(invoice: Invoice): Promise<Invoice> {
    if (!invoice.orderId) return invoice;
    const order = await this.prisma.order.findUnique({
      where: { id: invoice.orderId },
      ...ORDER_FOR_INVOICE,
    });
    if (!order) return invoice;
    const settings = await this.companySettings.get();
    const pdfPath = await this.renderAndStorePdf(invoice, order, settings);
    return this.prisma.invoice.update({
      where: { id: invoice.id },
      data: { pdfPath },
    });
  }

  // -------------------------------------------------------------------------
  // Cancelling
  // -------------------------------------------------------------------------

  /**
   * Invoices are never deleted. GST requires the series to be unbroken, so a mistake is
   * CANCELLED in place — the number stays consumed and the document stays on file. A missing
   * number is the thing an auditor asks about.
   */
  async cancel(id: string, reason: string, actorId: string): Promise<Invoice> {
    const invoice = await this.findOne(id);
    if (invoice.status === 'CANCELLED') return invoice;

    const cancelled = await this.prisma.invoice.update({
      where: { id },
      data: {
        status: 'CANCELLED',
        cancelledAt: new Date(),
        cancellationReason: reason,
      },
    });

    await this.prisma.auditLog.create({
      data: {
        actorId,
        action: 'INVOICE_CANCELLED',
        entity: 'Invoice',
        entityId: id,
        before: { status: invoice.status },
        after: { status: 'CANCELLED', reason },
      },
    });

    return cancelled;
  }
}
