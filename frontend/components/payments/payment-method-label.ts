import type { OrderDto, PaymentMethodCode } from "@nationwide/shared-types";

export const PAYMENT_METHOD_LABELS: Record<PaymentMethodCode, string> = {
  CASH: "Cash",
  UPI: "UPI",
  BANK_TRANSFER: "Bank transfer",
  RAZORPAY: "Online",
};

const rupees = (n: number) => `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

/** "Cash ₹2,000 + UPI ₹2,400" for a split payment, "UPI" for one method, "—" when none. */
export function describeOrderPayment(order: Pick<OrderDto, "paymentMethod" | "paymentSplits">): string {
  if (order.paymentSplits && order.paymentSplits.length > 1) {
    return order.paymentSplits.map((p) => `${PAYMENT_METHOD_LABELS[p.method] ?? p.method} ${rupees(p.amount)}`).join(" + ");
  }
  return order.paymentMethod ? (PAYMENT_METHOD_LABELS[order.paymentMethod] ?? order.paymentMethod) : "—";
}

export type MethodFilter = "" | PaymentMethodCode | "SPLIT";

/**
 * Whether an order's payment matches a method filter. A split payment counts for every method in
 * it, so "Cash" lists all the cash that came in, split or not; "Split" lists only split payments.
 */
export function matchesMethod(order: Pick<OrderDto, "paymentMethod" | "paymentSplits">, filter: MethodFilter): boolean {
  if (!filter) return true;
  const split = Boolean(order.paymentSplits && order.paymentSplits.length > 1);
  if (filter === "SPLIT") return split;
  return split ? order.paymentSplits!.some((p) => p.method === filter) : order.paymentMethod === filter;
}
