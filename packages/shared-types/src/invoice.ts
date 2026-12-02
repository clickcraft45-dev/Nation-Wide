/** Statuses a tax invoice can hold. Never deleted — a cancelled invoice keeps its number. */
export type InvoiceStatus = "ISSUED" | "CANCELLED";

/**
 * Where the invoice's tax figures came from. Not equally precise, which is why it is shown to
 * staff rather than kept internal: MANUAL_QUOTE_INCLUSIVE means the taxable value was
 * back-derived from a staff-typed gross amount, not computed by the pricing engine.
 */
/**
 * What kind of document an invoice is.
 *
 * ORDER is the default: one order, one invoice, raised automatically when the order is paid.
 * CUSTOM is a one-off with nothing behind it. CONSOLIDATED bills many orders over a window on a
 * single document and carries a `lines` array instead of a single derived description.
 */
export type InvoiceKind = "ORDER" | "CUSTOM" | "CONSOLIDATED";

export type InvoiceBreakdownSource =
  | "PICKUP_VERIFICATION"
  | "RATE_OPTION"
  | "MANUAL_QUOTE_INCLUSIVE"
  /** A one-off invoice an admin raised by hand, with no order behind it. */
  | "CUSTOM"
  /** A consolidated invoice, whose lines can each come from a different source. */
  | "CONSOLIDATED";

export interface InvoiceDto {
  id: string;
  invoiceNumber: string;
  financialYear: string;
  /** Null on a one-off invoice raised without an order — see customLineDescription. */
  orderId: string | null;
  /** What is being billed, when there is no order to describe it. */
  customLineDescription: string | null;
  /**
   * Null once the customer was force-deleted (the invoice keeps its recipient snapshot), or on a
   * builder invoice billed to typed details with no account (then `billedWithoutAccount`).
   */
  customerId: string | null;
  customer: { name: string; phone: string } | null;
  /** Billed to a name and address typed on the GST invoice builder, not to a customer account. */
  billedWithoutAccount: boolean;
  /** The email typed for a buyer billed without an account; null when none was given. */
  billedToEmail: string | null;
  /** Consignor, consignee and shipment details typed on the GST invoice builder; null otherwise. */
  shipmentDetails: CustomInvoiceShipmentDto | null;
  kind: InvoiceKind;
  status: InvoiceStatus;
  invoiceDate: string; // ISO 8601

  /** The window a CONSOLIDATED invoice covers. Null on every other kind. */
  periodFrom: string | null; // ISO 8601
  periodTo: string | null; // ISO 8601
  /** How many orders a CONSOLIDATED invoice bills. 0 on every other kind. */
  lineCount: number;

  recipientName: string;
  recipientPhone: string;
  recipientGstin: string | null;
  recipientAddress: string | null;
  placeOfSupplyState: string;
  placeOfSupplyCode: string;

  currency: string;
  taxableValue: number;
  cgstRate: number;
  cgstAmount: number;
  sgstRate: number;
  sgstAmount: number;
  igstRate: number;
  igstAmount: number;
  totalTax: number;
  nonTaxableCharges: number;
  /** A coupon taken off after tax. */
  discountAmount: number;
  totalAmount: number;
  breakdownSource: InvoiceBreakdownSource;

  sentAt: string | null; // when the WhatsApp send was ACCEPTED, not when delivered
  cancelledAt: string | null;
  cancellationReason: string | null;
}

/** Corrections staff make while reviewing an order's invoice, before it is sent. */
export interface UpdateInvoiceInput {
  recipientName?: string;
  recipientPhone?: string;
  /** Empty string clears it. */
  recipientGstin?: string;
  recipientAddress?: string;
  placeOfSupplyState?: string;
  taxableValue?: number;
  nonTaxableCharges?: number;
  discountAmount?: number;
}

export interface InvoiceListDto {
  items: InvoiceDto[];
  total: number;
}

/**
 * Result of a bulk generate or send. Partial success is normal — one unpriced order must not
 * stop the rest — so every outcome is reported rather than collapsed into an error.
 */
export interface InvoiceBatchResultDto {
  created: string[];
  skipped: { orderId: string; invoiceId: string }[];
  failed: { orderId: string; reason: string }[];
}

export interface GenerateInvoicesRequest {
  customerIds: string[];
  from: string; // ISO 8601
  to: string; // ISO 8601
}

/**
 * One order a consolidated invoice could cover, shown before anything is issued so the office
 * can tick what belongs on the bill. Rows that cannot be billed are listed too, with the reason,
 * rather than quietly dropped.
 */
export interface ConsolidatedOrderCandidateDto {
  orderId: string;
  /** The AWB the customer knows it by; null before a shipment exists. */
  trackingNumber: string | null;
  destination: string | null;
  /** What is inside, as one line — so the office sees what it is billing for. */
  contents: string | null;
  placeOfSupply: string;
  createdAt: string; // ISO 8601
  /** What this order adds to the bill. Null when it cannot be billed — see blockedReason. */
  amount: number | null;
  /** Null when it can go on the invoice; otherwise why it cannot. */
  blockedReason: string | null;
}

/**
 * One shipment on a custom invoice's annexure — the shape of the freight schedule the office
 * already bills from: one row per AWB, with the charges that make up its total spelled out
 * separately because the customer reconciles them separately.
 *
 * Everything except the amount is optional: a row for a correction or a re-delivery fee has no
 * AWB and no weight, and forcing a placeholder into those columns would put fiction on a tax
 * document.
 */
/**
 * The columns of the shipment table an admin can switch on or off. The serial number and the
 * row total are always shown, so they are not in this list. Order here is the order printed.
 */
export const INVOICE_SCHEDULE_COLUMNS = [
  { key: "awb", label: "AWB No." },
  { key: "date", label: "Date" },
  { key: "destination", label: "Destination" },
  { key: "pieces", label: "Pcs" },
  { key: "network", label: "Network" },
  { key: "service", label: "D/S" },
  { key: "weight", label: "Weight" },
  { key: "amount", label: "Amount" },
  { key: "customsDuty", label: "Customs Duty" },
  { key: "pss", label: "PSS" },
  { key: "fsc", label: "FSC" },
] as const;

export type InvoiceScheduleColumnKey = (typeof INVOICE_SCHEDULE_COLUMNS)[number]["key"];

export interface CustomInvoiceLineDto {
  awbNumber?: string | null;
  /** Date of supply for this shipment, ISO 8601. */
  supplyDate?: string | null;
  destination?: string | null;
  /** Carrier network the shipment moved on, e.g. "FDX". */
  network?: string | null;
  /** Document or sample/parcel service code, e.g. "SPX" / "FE". */
  service?: string | null;
  weightKg?: number | null;
  /** Number of pieces (boxes) in the shipment. */
  pieces?: number | null;
  /** Base freight. */
  amount: number;
  /** GMR / commercial charge. */
  otherCharges?: number | null;
  /** Peak season surcharge. */
  pss?: number | null;
  /** Fuel surcharge. */
  fsc?: number | null;
  /**
   * Amounts for the invoice's own named charge columns ("US Inbound Fee"), in the order the
   * labels are listed in the shipment's `extraColumns`.
   */
  extras?: number[] | null;
}

/**
 * What a row adds up to. Lives in shared-types and is used by BOTH the admin form's running
 * total and the server that issues the invoice, so the figure on screen and the figure on the
 * document cannot drift — the server still recomputes it rather than trusting the client.
 */
export function customInvoiceLineTotal(line: CustomInvoiceLineDto): number {
  const sum =
    (line.amount ?? 0) +
    (line.otherCharges ?? 0) +
    (line.pss ?? 0) +
    (line.fsc ?? 0) +
    (line.extras ?? []).reduce((acc, n) => acc + (Number.isFinite(n) ? n : 0), 0);
  return Math.round(sum * 100) / 100;
}

export function customInvoiceTotal(lines: CustomInvoiceLineDto[]): number {
  const sum = lines.reduce((acc, line) => acc + customInvoiceLineTotal(line), 0);
  return Math.round(sum * 100) / 100;
}

/**
 * Every GST invoice one customer was issued over a period, added up: the monthly, quarterly,
 * yearly or custom-window statement the office sends an account that wants one figure for the
 * period. A summary of invoices already issued, NOT a new tax invoice: those invoices are the tax
 * documents, and billing their orders again on a fresh number would charge the tax twice.
 */
export interface InvoiceStatementDto {
  customer: { id: string; name: string; phone: string; gstin: string | null; address: string | null };
  /** YYYY-MM-DD, both inclusive. */
  from: string;
  to: string;
  /** What the window is, e.g. { kind: "Monthly", label: "November 2026" }. */
  period: { kind: "Monthly" | "Quarterly" | "Yearly" | "Custom"; label: string };
  /** Issued invoices in the window, oldest first, each with a line saying what it billed. */
  invoices: (InvoiceDto & { description: string })[];
  /** How many invoices in the window were cancelled, and so not counted. */
  cancelledCount: number;
  totals: {
    taxableValue: number;
    cgstAmount: number;
    sgstAmount: number;
    igstAmount: number;
    totalTax: number;
    nonTaxableCharges: number;
    discountAmount: number;
    totalAmount: number;
  };
}

/**
 * What the office records when an order is called off: what had been paid, the fee charged for
 * cancelling, and the settlement that leaves (money back, or still owed). Its own "CXL/" series.
 * Not a tax document; the fee is billed on its own GST invoice, named here as feeInvoiceNumber.
 */
export interface CancellationReceiptDto {
  id: string;
  receiptNumber: string;
  orderId: string;
  customerId: string;
  customer: { name: string; phone: string } | null;
  /** The tracking number the customer knows the shipment by. */
  orderReference: string;
  destination: string | null;
  feeInvoiceId: string | null;
  feeInvoiceNumber: string | null;
  currency: string;
  paidAmount: number;
  cancellationFee: number;
  /** What goes back to the customer. */
  refundDue: number;
  /** What the customer still owes, when the fee is more than they paid. */
  balanceDue: number;
  cancelledAt: string; // ISO 8601
  cancellationReason: string | null;
  createdAt: string; // ISO 8601
}

export interface CancellationReceiptListDto {
  items: CancellationReceiptDto[];
  /** Cancelled orders from before receipts existed, which have none yet. */
  missingCount: number;
}

/**
 * The shipment a GST invoice from the builder is for, typed by staff: who sends it, who receives
 * it and how it travels. Printed on the invoice beside the parties, and stored with it so a
 * redrawn PDF says the same.
 */
export interface CustomInvoiceShipmentDto {
  consignor?: {
    name: string;
    /** The registered name, when it differs from the name used day to day. */
    legalName?: string | null;
    /** One line per row. */
    address?: string | null;
    phone?: string | null;
    email?: string | null;
    /** E.g. "AADHAAR NO." or "PAN NO.". */
    idLabel?: string | null;
    idNumber?: string | null;
  } | null;
  consignee?: {
    name: string;
    address?: string | null;
    country: string;
    phone?: string | null;
    email?: string | null;
    /** Which document idNumber is, as printed: "GSTIN", "PAN NO.", "VAT NO."... */
    idLabel?: string | null;
    idNumber?: string | null;
  } | null;
  countryOfOrigin?: string | null;
  awbNumber?: string | null;
  carrier?: string | null;
  service?: string | null;
  /** E.g. "FOR PERSONAL USE" or "COMMERCIAL". */
  terms?: string | null;
  /** The weight charged on; blank, the invoice prints only the boxes' actual weight. */
  chargeableWeightKg?: number | null;
  /**
   * Which columns of the shipment table are printed. Missing or empty means all of them. The
   * serial number and the row total are always printed.
   */
  scheduleColumns?: InvoiceScheduleColumnKey[] | null;
  /** The page layout: the standard tax invoice, or the freight bill (a landscape shipment list). */
  layout?: "STANDARD" | "FREIGHT_BILL" | null;
  /** HSN code printed beside the SAC code on a freight bill. */
  hsnCode?: string | null;
  /** The period a freight bill covers, YYYY-MM-DD ("Invoice From" / "Invoice To"). */
  billingPeriod?: { from?: string | null; to?: string | null } | null;
  /** Where to pay, printed on a freight bill. */
  bank?: { name?: string | null; ifsc?: string | null; accountNo?: string | null } | null;
  /** Names of extra charge columns the office added to the table, e.g. "US Inbound Fee". */
  extraColumns?: string[] | null;
}

/** Who a builder invoice is billed to when there is no customer account for them. */
export interface CustomInvoiceBillToDto {
  name: string;
  /** The name as registered (on the GST certificate). Printed on the invoice in place of `name`. */
  legalName?: string | null;
  /** Optional: an invoice billed to the sender may have no number on file. */
  phone?: string;
  /** Optional. Printed under the phone on the invoice. */
  email?: string | null;
  address?: string | null;
  gstin?: string | null;
}
