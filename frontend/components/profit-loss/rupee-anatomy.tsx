import type { ProfitLossTotalsDto } from "@nationwide/shared-types";
import { inr } from "@/components/analytics/date-range-control";
import { cn } from "@/lib/utils/cn";

/**
 * "Where every ₹100 goes": what a customer pays, cut into what is the carrier's, what is the
 * government's and what is NationWide's; then the margin cut again into what the running costs
 * took and what was kept. Two bars, read top to bottom, so the owner sees the whole business in
 * one breath.
 *
 * Neutral shades only, darkest for what is ours: the parts are told apart by their labels and
 * order, never by colour alone. The only colour is green or red on the final "kept" figure.
 */
export function RupeeAnatomy({ totals }: { totals: ProfitLossTotalsDto }) {
  const { billed, carrierCost, gst } = totals;
  if (billed <= 0) {
    return <p className="text-sm text-muted-foreground">No priced orders were paid in this range.</p>;
  }

  const givenBack = totals.discounts + totals.shortPaid + totals.refunds;
  // Discounts can, in a bad month, exceed the cut. The bar cannot draw a negative slice, so the
  // giving-back is capped at the margin it ate and the shortfall is said in words below.
  const pricedMargin = Math.max(0, totals.grossMargin - givenBack);
  const shownGivenBack = Math.min(givenBack, totals.grossMargin);
  const per100 = (amount: number) => (amount / billed) * 100;

  const first: Segment[] = [
    { key: "carrier", label: "Carrier (rate sheet)", amount: carrierCost, tone: "bg-zinc-500" },
    { key: "gst", label: "GST, owed to the government", amount: gst, tone: "bg-zinc-300" },
    { key: "back", label: "Discounts, short payments, refunds", amount: shownGivenBack, tone: "bg-zinc-200", striped: true },
    { key: "ours", label: "NationWide's margin", amount: pricedMargin, tone: "bg-foreground" },
  ];

  // The margin the business lives on includes what it kept from cancelled orders.
  const margin = totals.netMargin;
  const expenses = totals.expenses;
  const covered = margin > 0 ? Math.min(expenses, margin) : 0;
  const kept = margin - expenses;

  return (
    <div className="space-y-6">
      <div>
        <div className="flex items-baseline justify-between gap-3">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Of every ₹100 a customer pays</p>
          <p className="text-xs tabular-nums text-muted-foreground">{inr(billed)} billed</p>
        </div>
        <StackedBar segments={first} total={billed} />
        <Legend segments={first} per100={per100} />
      </div>

      <div className="border-t border-border pt-5">
        <div className="flex items-baseline justify-between gap-3">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Of the margin we earned</p>
          <p className="text-xs tabular-nums text-muted-foreground">
            {inr(Math.max(margin, 0))}
            {totals.cancellationKept > 0 ? `, with ${inr(totals.cancellationKept)} of cancellation fees` : ""}
          </p>
        </div>
        {margin <= 0 ? (
          <p className="mt-3 text-sm text-muted-foreground">
            No margin was earned in this range, so running costs of {inr(expenses)} came straight out of the business.
          </p>
        ) : (
          <>
            <StackedBar
              total={Math.max(margin, expenses)}
              segments={[
                { key: "costs", label: "Running costs", amount: covered, tone: "bg-zinc-400" },
                { key: "kept", label: "Kept as profit", amount: Math.max(kept, 0), tone: "bg-foreground" },
              ]}
            />
            <dl className="mt-3 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
              <div className="flex items-baseline justify-between gap-3">
                <dt className="text-muted-foreground">Running costs took</dt>
                <dd className="tabular-nums text-foreground">
                  ₹{Math.round((covered / margin) * 100)} of every ₹100 earned
                </dd>
              </div>
              <div className="flex items-baseline justify-between gap-3">
                <dt className="text-muted-foreground">{kept >= 0 ? "Kept" : "Short by"}</dt>
                <dd className={cn("font-semibold tabular-nums", kept >= 0 ? "text-success" : "text-danger")}>
                  {kept >= 0 ? inr(kept) : `−${inr(-kept)}`}
                </dd>
              </div>
            </dl>
          </>
        )}
      </div>
    </div>
  );
}

interface Segment {
  key: string;
  label: string;
  amount: number;
  tone: string;
  striped?: boolean;
}

function StackedBar({ segments, total }: { segments: Segment[]; total: number }) {
  return (
    <div aria-hidden className="mt-2 flex h-4 w-full overflow-hidden rounded-md bg-muted">
      {segments
        .filter((s) => s.amount > 0)
        .map((s) => (
          <div
            key={s.key}
            className={cn("h-full border-r-2 border-background last:border-r-0", s.tone)}
            style={{
              width: `${(s.amount / total) * 100}%`,
              backgroundImage: s.striped
                ? "repeating-linear-gradient(135deg, transparent 0 4px, rgba(0,0,0,0.12) 4px 6px)"
                : undefined,
            }}
          />
        ))}
    </div>
  );
}

function Legend({ segments, per100 }: { segments: Segment[]; per100: (amount: number) => number }) {
  return (
    <ul className="mt-3 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
      {segments.map((s) => (
        <li key={s.key} className="flex items-baseline gap-2">
          <span
            aria-hidden
            className={cn("h-2.5 w-2.5 shrink-0 translate-y-px rounded-[3px]", s.tone)}
            style={{
              backgroundImage: s.striped
                ? "repeating-linear-gradient(135deg, transparent 0 2px, rgba(0,0,0,0.2) 2px 3px)"
                : undefined,
            }}
          />
          <span className="min-w-0 flex-1 truncate text-muted-foreground">{s.label}</span>
          <span className="shrink-0 tabular-nums">
            <span className="font-semibold text-foreground">₹{per100(s.amount).toFixed(1)}</span>
            <span className="text-muted-foreground"> · {inr(s.amount)}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}
