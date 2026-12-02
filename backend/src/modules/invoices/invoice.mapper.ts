import type { Invoice } from '@prisma/client';
import type {
  CustomInvoiceShipmentDto,
  InvoiceBreakdownSource,
  InvoiceDto,
} from '@nationwide/shared-types';

type InvoiceWithCustomer = Invoice & {
  customer?: { name: string; phone: string } | null;
  // Present only where the caller included them; a list view counts lines without loading them.
  lines?: unknown[] | null;
  _count?: { lines: number } | null;
};

/**
 * Deliberately omits the supplier snapshot columns. They are identical on every invoice a given
 * company issues and are already visible in Settings — shipping them on each row of a 200-row
 * list is pure weight. They are on the PDF, which is the document that matters.
 */
export function toInvoiceDto(invoice: InvoiceWithCustomer): InvoiceDto {
  return {
    id: invoice.id,
    invoiceNumber: invoice.invoiceNumber,
    financialYear: invoice.financialYear,
    orderId: invoice.orderId,
    customLineDescription: invoice.customLineDescription,
    customerId: invoice.customerId,
    customer: invoice.customer
      ? { name: invoice.customer.name, phone: invoice.customer.phone }
      : null,
    ...builderFields(invoice.customShipment),
    kind: invoice.kind,
    status: invoice.status,
    invoiceDate: invoice.invoiceDate.toISOString(),

    periodFrom: invoice.periodFrom?.toISOString() ?? null,
    periodTo: invoice.periodTo?.toISOString() ?? null,
    lineCount: invoice._count?.lines ?? invoice.lines?.length ?? 0,

    recipientName: invoice.recipientName,
    recipientPhone: invoice.recipientPhone,
    recipientGstin: invoice.recipientGstin,
    recipientAddress: invoice.recipientAddress,
    placeOfSupplyState: invoice.placeOfSupplyState,
    placeOfSupplyCode: invoice.placeOfSupplyCode,

    currency: invoice.currency,
    taxableValue: invoice.taxableValue,
    cgstRate: invoice.cgstRate,
    cgstAmount: invoice.cgstAmount,
    sgstRate: invoice.sgstRate,
    sgstAmount: invoice.sgstAmount,
    igstRate: invoice.igstRate,
    igstAmount: invoice.igstAmount,
    totalTax: invoice.totalTax,
    nonTaxableCharges: invoice.nonTaxableCharges,
    discountAmount: invoice.discountAmount,
    totalAmount: invoice.totalAmount,
    breakdownSource: invoice.breakdownSource as InvoiceBreakdownSource,

    sentAt: invoice.sentAt?.toISOString() ?? null,
    cancelledAt: invoice.cancelledAt?.toISOString() ?? null,
    cancellationReason: invoice.cancellationReason,
  };
}

/** What the GST invoice builder stored with an invoice: the shipment, and whether no account was billed. */
function builderFields(raw: unknown): {
  billedWithoutAccount: boolean;
  billedToEmail: string | null;
  shipmentDetails: CustomInvoiceShipmentDto | null;
} {
  if (!raw || typeof raw !== 'object') {
    return {
      billedWithoutAccount: false,
      billedToEmail: null,
      shipmentDetails: null,
    };
  }
  const { billedWithoutAccount, billedToEmail, ...details } =
    raw as CustomInvoiceShipmentDto & {
      billedWithoutAccount?: boolean;
      billedToEmail?: string | null;
    };
  const hasDetails = Object.values(details).some(
    (v) => v !== null && v !== undefined,
  );
  return {
    billedWithoutAccount: billedWithoutAccount === true,
    billedToEmail: billedToEmail?.trim() || null,
    shipmentDetails: hasDetails ? details : null,
  };
}
