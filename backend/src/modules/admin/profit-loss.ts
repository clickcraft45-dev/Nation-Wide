import type {
  ProfitLossLeakReason,
  ProfitLossTotalsDto,
} from '@nationwide/shared-types';
import {
  addInclusiveCharge,
  BREAKDOWN_SOURCES,
  DEFAULT_GST_PERCENT,
  resolveChargedBreakdown,
  round2,
} from '../invoices/gst';

/** What the statement needs to know about one order; every field may legitimately be missing. */
export interface OrderForProfit {
  status: string;
  paymentStatus: string;
  paidAmount: number | null;
  refundedAmount: number | null;
  /** The coupon and any door discount together (see Invoice.discountCode). */
  discountAmount: number | null;
  cancellationFee: number | null;
  pickupRequest: {
    verifiedTaxableSubtotal: number | null;
    verifiedGstAmount: number | null;
    verifiedNationwideCut: number | null;
    verifiedPrice: number | null;
    verifiedWeightKg: number | null;
    doorSurchargeAmount: number | null;
    rateProviderName: string | null;
  } | null;
  quote: {
    quotedAmount: number | null;
    weightKg: number;
    destCountry: string;
    selectedOption: {
      taxableSubtotal: number;
      gstAmount: number;
      nationwideCut: number;
      finalPrice: number;
      rateProvider: { name: string };
    } | null;
  } | null;
}

export type OrderProfit =
  /**
   * Paid, then called off: nothing was shipped, so only the money kept counts. `owedBack` is what
   * was paid beyond the fee when no refund has been recorded: most likely still to be handed back.
   */
  | { kind: 'cancelled'; kept: number; owedBack: number }
  /** Priced by hand: there is no rate-sheet cost, so the margin is unknown and not guessed. */
  | { kind: 'unpriced'; billed: number }
  | {
      kind: 'priced';
      billed: number;
      gst: number;
      carrierCost: number;
      grossMargin: number;
      discount: number;
      /** Less money in than price less discount, on an order marked paid. */
      shortPaid: number;
      refund: number;
      netMargin: number;
      /** What came in; null when the payment amount was never recorded. */
      collected: number | null;
      /** The rate carried no NationWide cut. */
      zeroCut: boolean;
      weightKg: number;
      carrier: string;
      country: string | null;
    };

const PAID = new Set(['PAID', 'REFUNDED']);

/**
 * Splits one order into carrier cost, GST and NationWide's margin, and takes off what did not
 * actually come in.
 *
 * The split comes from the same resolver the invoices use (verified at the door, else the quoted
 * option), so the statement and the tax invoices never disagree about an order. The price is
 * rate-sheet cost + GST + the cut, so the carrier cost is the taxable subtotal and the margin is
 * the cut. A door surcharge (extra packing, a box re-done) is NationWide's own work, so its taxable
 * part is margin too.
 *
 * Then the money: the recorded discount comes off, and so does any gap between what the order was
 * worth after its discount and what was actually received. On live data orders are marked paid
 * with less money than that and no discount written down, and a statement that trusted the price
 * would report profit that never reached the bank.
 */
export function orderProfit(order: OrderForProfit): OrderProfit {
  const paid = order.paidAmount;
  const refunded = order.refundedAmount;

  if (order.status === 'CANCELLED') {
    const fee = order.cancellationFee;
    // A recorded refund settles it: what stayed is what was paid less what went back.
    if (paid !== null && refunded !== null) {
      return {
        kind: 'cancelled',
        kept: round2(Math.max(0, paid - refunded)),
        owedBack: 0,
      };
    }
    // No refund on record but a fee was charged: the fee is what the business keeps; the rest of
    // what was paid is the customer's, and is flagged rather than counted as income.
    if (fee !== null) {
      const kept = paid !== null ? Math.min(fee, paid) : fee;
      return {
        kind: 'cancelled',
        kept: round2(kept),
        owedBack:
          paid !== null && refunded === null
            ? round2(Math.max(0, paid - fee))
            : 0,
      };
    }
    return {
      kind: 'cancelled',
      kept: round2(Math.max(0, (paid ?? 0) - (refunded ?? 0))),
      owedBack: 0,
    };
  }

  const pickup = order.pickupRequest;
  const base = resolveChargedBreakdown({
    verified: pickup
      ? {
          taxableSubtotal: pickup.verifiedTaxableSubtotal,
          gstAmount: pickup.verifiedGstAmount,
          nationwideCut: pickup.verifiedNationwideCut,
          price: pickup.verifiedPrice,
        }
      : null,
    rateOption: order.quote?.selectedOption ?? null,
    // Deliberately not given the manual gross: a back-derived figure has no cost behind it.
    manualGrossAmount: null,
    fallbackGstPercent: DEFAULT_GST_PERCENT,
  });
  if (!base || base.source === BREAKDOWN_SOURCES.MANUAL_QUOTE_INCLUSIVE) {
    return {
      kind: 'unpriced',
      billed: round2(order.paidAmount ?? order.quote?.quotedAmount ?? 0),
    };
  }

  const charged = addInclusiveCharge(
    base,
    pickup?.doorSurchargeAmount,
    DEFAULT_GST_PERCENT,
  );
  const surchargeTaxable = charged.taxableValue - base.taxableValue;
  const grossMargin = round2(base.nonTaxableCharges + surchargeTaxable);
  // Capped at the price: a coupon worth more than the shipment takes the price to zero, not below.
  const discount = round2(
    Math.min(order.discountAmount ?? 0, charged.totalAmount),
  );
  // Only on an order marked paid: an unpaid one may be part-paid on purpose, which is not a loss.
  const shortPaid =
    PAID.has(order.paymentStatus) && paid !== null
      ? round2(Math.max(0, charged.totalAmount - discount - paid))
      : 0;
  const refund = round2(refunded ?? 0);

  return {
    kind: 'priced',
    billed: charged.totalAmount,
    gst: charged.gstAmount,
    carrierCost: base.taxableValue,
    grossMargin,
    discount,
    shortPaid,
    refund,
    netMargin: round2(grossMargin - discount - shortPaid - refund),
    collected: paid,
    zeroCut: base.nonTaxableCharges <= 0,
    weightKg: pickup?.verifiedWeightKg ?? order.quote?.weightKg ?? 0,
    carrier:
      pickup?.rateProviderName ??
      order.quote?.selectedOption?.rateProvider.name ??
      'Not recorded',
    country: order.quote?.destCountry ?? null,
  };
}

/** Why a priced order earned nothing: the biggest single thing that took its margin. */
export function leakReason(
  p: Extract<OrderProfit, { kind: 'priced' }>,
): ProfitLossLeakReason {
  if (p.zeroCut) return 'NO_MARGIN';
  const takers: [ProfitLossLeakReason, number][] = [
    ['DISCOUNT', p.discount],
    ['PAID_SHORT', p.shortPaid],
    ['REFUND', p.refund],
  ];
  return takers.sort((a, b) => b[1] - a[1])[0][0];
}

export function emptyTotals(): ProfitLossTotalsDto {
  return {
    orders: 0,
    billed: 0,
    gst: 0,
    carrierCost: 0,
    grossMargin: 0,
    discounts: 0,
    shortPaid: 0,
    collected: 0,
    refunds: 0,
    cancellationKept: 0,
    cancelledOrders: 0,
    netMargin: 0,
    expenses: 0,
    zeroMarginOrders: 0,
    netProfit: 0,
    weightKg: 0,
  };
}

/** Adds one order to a running total. Unpriced orders are counted elsewhere, never here. */
export function addOrder(totals: ProfitLossTotalsDto, p: OrderProfit): void {
  if (p.kind === 'cancelled') {
    totals.cancelledOrders += 1;
    totals.cancellationKept += p.kept;
    totals.netMargin += p.kept;
  } else if (p.kind === 'priced') {
    totals.orders += 1;
    totals.billed += p.billed;
    totals.gst += p.gst;
    totals.carrierCost += p.carrierCost;
    totals.grossMargin += p.grossMargin;
    totals.discounts += p.discount;
    totals.shortPaid += p.shortPaid;
    totals.collected += p.collected ?? 0;
    totals.refunds += p.refund;
    totals.netMargin += p.netMargin;
    totals.weightKg += p.weightKg;
    if (p.zeroCut) totals.zeroMarginOrders += 1;
  }
}

/** Closes a total: takes off the running costs and rounds every figure once, at the end. */
export function finishTotals(
  totals: ProfitLossTotalsDto,
  expenses: number,
): ProfitLossTotalsDto {
  const rounded = { ...totals };
  for (const key of Object.keys(rounded) as (keyof ProfitLossTotalsDto)[]) {
    rounded[key] = round2(rounded[key]);
  }
  rounded.expenses = round2(expenses);
  rounded.netProfit = round2(rounded.netMargin - rounded.expenses);
  return rounded;
}

/** The margin an order contributes to a period, cancelled ones included. */
export function marginOf(p: OrderProfit): number {
  if (p.kind === 'cancelled') return p.kept;
  if (p.kind === 'priced') return p.netMargin;
  return 0;
}
