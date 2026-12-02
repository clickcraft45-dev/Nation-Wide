/**
 * Profit and loss over a window, for SUPER_ADMIN.
 *
 * Every order's price is built as: carrier cost from the rate sheet (the taxable subtotal) + GST
 * + NationWide's cut on top. The carrier cost is what the carrier is owed, GST is the government's,
 * and the cut is the company's margin. This statement is built from that split, frozen on each
 * order, so it never re-prices history against today's rate cards.
 *
 * Cash basis: an order counts in the window it was PAID. Orders priced by hand (a staff-typed gross
 * with no rate-sheet cost behind it) have no known cost, so they are kept out of the margin and
 * counted separately in `unpriced` rather than guessed.
 */
export interface ProfitLossTotalsDto {
  /** Paid orders with a known rate-sheet cost (cancelled ones excluded). */
  orders: number;
  /** What those orders were priced at, GST and any door surcharge included, before discounts. */
  billed: number;
  /** GST inside `billed`. Owed to the government, so never margin. */
  gst: number;
  /** The rate-sheet cost of those orders: what the carriers are owed. */
  carrierCost: number;
  /** NationWide's cut plus the taxable part of any door surcharge, before discounts. */
  grossMargin: number;
  /** Coupons and door discounts. */
  discounts: number;
  /**
   * Paid in full on the record, but less money came in than the price less its discount: the
   * gap nobody wrote down as a discount. Taken off the margin, because the money never arrived.
   */
  shortPaid: number;
  /** What was actually received on those orders. */
  collected: number;
  /** Money handed back on orders that still went ahead. */
  refunds: number;
  /**
   * Paid orders later cancelled: what was kept. The cancellation fee when no refund is recorded
   * (the rest is owed back, see `checks.refundsNotRecorded`), else what was paid less the refund.
   */
  cancellationKept: number;
  cancelledOrders: number;
  /** grossMargin − discounts − shortPaid − refunds + cancellationKept. */
  netMargin: number;
  /** Operating expenses, by the day they were spent. */
  expenses: number;
  /** Orders whose rate carried no NationWide cut at all. */
  zeroMarginOrders: number;
  /** netMargin − expenses. Negative is a loss. */
  netProfit: number;
  /** Chargeable weight of the counted orders, for margin per kg. */
  weightKg: number;
}

export interface ProfitLossPeriodDto {
  /** First day of the bucket, YYYY-MM-DD (IST). */
  start: string;
  margin: number;
  expenses: number;
  net: number;
}

export interface ProfitLossCarrierDto {
  carrier: string;
  orders: number;
  billed: number;
  carrierCost: number;
  /** After discounts, short payments and refunds. */
  margin: number;
  weightKg: number;
  /** Orders priced at a rate with no cut: they earn nothing even before any discount. */
  zeroMarginOrders: number;
}

export interface ProfitLossDestinationDto {
  country: string;
  orders: number;
  margin: number;
}

/** A paid order that earned nothing or lost money: a discount ate the cut, or the rate had no margin. */
export type ProfitLossLeakReason = "NO_MARGIN" | "DISCOUNT" | "PAID_SHORT" | "REFUND";

export interface ProfitLossLeakDto {
  orderId: string;
  /** The biggest single reason it earned nothing. */
  reason: ProfitLossLeakReason;
  /** Internal tracking number, else the start of the order id. */
  reference: string;
  carrier: string;
  country: string | null;
  paidAt: string;
  billed: number;
  margin: number;
}

export interface ProfitLossDto {
  from: string;
  to: string;
  bucket: "day" | "week" | "month";
  current: ProfitLossTotalsDto;
  /** The equal-length window just before, for the change badges. */
  previous: ProfitLossTotalsDto;
  /** Oldest first, gaps included as zeroes. */
  series: ProfitLossPeriodDto[];
  /** Biggest margin first. */
  carriers: ProfitLossCarrierDto[];
  /** Top ten by margin. */
  destinations: ProfitLossDestinationDto[];
  expensesByCategory: { category: string; amount: number }[];
  /** Worst first, at most twenty. */
  leaks: ProfitLossLeakDto[];
  /** Paid in the window but priced by hand, so their cost and margin are not known. */
  unpriced: { orders: number; billed: number };
  /**
   * Booked, not cancelled and still unpaid (all time): margin that is coming but not banked, and
   * what has already come in on them as part-payments.
   */
  awaitingPayment: { orders: number; margin: number; collected: number };
  /** Records that make the statement less certain than it looks, for someone to put right. */
  checks: {
    /** Cancelled and paid, with a fee but no refund recorded: probably owed back. */
    refundsNotRecorded: { orders: number; amount: number };
    shortPaid: { orders: number; amount: number };
    zeroMargin: { orders: number };
  };
}
