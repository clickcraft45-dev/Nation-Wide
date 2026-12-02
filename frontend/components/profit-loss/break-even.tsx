import { CheckCircle2 } from "lucide-react";
import type { ProfitLossTotalsDto } from "@nationwide/shared-types";
import { inr } from "@/components/analytics/date-range-control";

/**
 * Break-even in orders, not rupees: "running costs needed 41 orders at our average margin, and
 * we shipped 63". An owner plans in parcels, so the meter speaks in parcels.
 */
export function BreakEven({ totals }: { totals: ProfitLossTotalsDto }) {
  const { orders, expenses } = totals;
  // Cancellation fees are kept out of the average: they are not what an order earns.
  const orderMargin = totals.netMargin - totals.cancellationKept;
  const average = orders > 0 ? orderMargin / orders : 0;
  const perKg = totals.weightKg > 0 ? orderMargin / totals.weightKg : null;

  if (orders === 0) {
    return <p className="text-sm text-muted-foreground">No priced orders were paid in this range, so there is no average margin to work from.</p>;
  }
  if (average <= 0) {
    return (
      <p className="text-sm text-muted-foreground">
        The average order earned {inr(average)} after discounts, so no number of orders covers the running costs.
        Check the carriers below for rates that carry no margin.
      </p>
    );
  }

  const needed = Math.ceil(Math.max(0, expenses - totals.cancellationKept) / average);
  const reached = orders >= needed;
  const scale = Math.max(orders, needed, 1) * 1.08;
  const pct = (n: number) => `${Math.min(100, (n / scale) * 100)}%`;

  return (
    <div className="space-y-5">
      <dl className="grid grid-cols-3 gap-3">
        <Figure label="Average margin" value={inr(average)} caption="per order" />
        <Figure label="Margin per kg" value={perKg === null ? "–" : inr(perKg)} caption="chargeable" />
        <Figure label="Orders to cover costs" value={needed.toLocaleString("en-IN")} caption={`for ${inr(expenses)}`} />
      </dl>

      <div>
        <div className="relative h-3 w-full rounded-full bg-muted">
          <div aria-hidden className="h-full rounded-full bg-foreground" style={{ width: pct(orders) }} />
          {needed > 0 && (
            <div aria-hidden className="absolute -top-1.5 h-6 w-0.5 bg-foreground/70" style={{ left: pct(needed) }}>
              <span className="absolute -top-5 left-1/2 -translate-x-1/2 whitespace-nowrap text-[11px] font-medium text-muted-foreground">
                Break-even
              </span>
            </div>
          )}
        </div>
        <p className="mt-3 flex items-start gap-2 text-sm text-foreground">
          {reached && <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" aria-hidden />}
          <span>
            {needed === 0
              ? `Nothing to cover in this range, so all ${orders} orders were profit.`
              : reached
                ? `${orders.toLocaleString("en-IN")} orders paid; costs were covered by order ${needed.toLocaleString("en-IN")}. The ${(orders - needed).toLocaleString("en-IN")} after it are what made the profit.`
                : `${orders.toLocaleString("en-IN")} of ${needed.toLocaleString("en-IN")} orders paid. ${(needed - orders).toLocaleString("en-IN")} more at this margin would have covered the costs.`}
          </span>
        </p>
      </div>
    </div>
  );
}

function Figure({ label, value, caption }: { label: string; value: string; caption: string }) {
  return (
    <div className="min-w-0">
      <dt className="truncate text-xs text-muted-foreground">{label}</dt>
      <dd className="text-lg font-semibold tabular-nums text-foreground">{value}</dd>
      <dd className="truncate text-xs text-muted-foreground">{caption}</dd>
    </div>
  );
}
