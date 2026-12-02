"use client";

import { Bar, BarChart, CartesianGrid, Cell, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { ProfitLossTotalsDto } from "@nationwide/shared-types";
import { inr } from "@/components/analytics/date-range-control";
import { cn } from "@/lib/utils/cn";

type StepKind = "total" | "less" | "add" | "result";

interface Step {
  label: string;
  /** Signed: negative takes money away. */
  amount: number;
  kind: StepKind;
  note?: string;
}

/** The statement, in the order money actually moves: what customers paid, down to what was kept. */
export function statementSteps(t: ProfitLossTotalsDto): Step[] {
  return [
    { label: "Billed to customers", amount: t.billed, kind: "total", note: `${t.orders} paid order${t.orders === 1 ? "" : "s"}` },
    { label: "GST", amount: -t.gst, kind: "less", note: "Collected for the government" },
    { label: "Carrier cost", amount: -t.carrierCost, kind: "less", note: "The rate sheet price" },
    { label: "Discounts", amount: -t.discounts, kind: "less", note: "Coupons and door discounts" },
    {
      label: "Paid short",
      amount: -t.shortPaid,
      kind: "less",
      note: "Marked paid, but less money came in than the price",
    },
    { label: "Refunds", amount: -t.refunds, kind: "less", note: "On orders that still went ahead" },
    {
      label: "Cancellation fees",
      amount: t.cancellationKept,
      kind: "add",
      note: `Kept from ${t.cancelledOrders} cancelled order${t.cancelledOrders === 1 ? "" : "s"}`,
    },
    { label: "Net margin", amount: t.netMargin, kind: "result" },
    { label: "Running costs", amount: -t.expenses, kind: "less", note: "Expenses recorded in this range" },
    { label: t.netProfit >= 0 ? "Net profit" : "Net loss", amount: t.netProfit, kind: "result" },
  ];
}

// Steps down in mid zinc, steps up in a darker one, totals in ink. The final result alone is
// green or red, because it alone is a verdict.
const TONE: Record<Exclude<StepKind, "result">, string> = {
  total: "#27272a",
  less: "#a1a1aa",
  add: "#52525b",
};

/**
 * A P&L waterfall: each bar floats from where the running total was to where the step leaves it,
 * so the eye walks from "billed" to "kept" and sees which step took the most. The statement table
 * beside it carries the same figures as text, so nothing here depends on reading the chart.
 */
/** Each step as a floating bar from where the running total was to where the step leaves it. */
function waterfallBars(steps: Step[]) {
  const bars: { label: string; range: [number, number]; amount: number; color: string }[] = [];
  let running = 0;
  for (const s of steps) {
    const isTotal = s.kind === "total" || s.kind === "result";
    // A zero step is noise in a chart; the statement still lists it.
    if (!isTotal && s.amount === 0) continue;
    const start = isTotal ? 0 : running;
    const end = isTotal ? s.amount : running + s.amount;
    running = end;
    const color =
      s.kind === "result" ? (s.amount >= 0 ? "var(--color-success)" : "var(--color-danger)") : TONE[s.kind];
    bars.push({ label: s.label, range: [Math.min(start, end), Math.max(start, end)], amount: s.amount, color });
  }
  return bars;
}

export function PnlWaterfall({ totals }: { totals: ProfitLossTotalsDto }) {
  const steps = statementSteps(totals);
  const bars = waterfallBars(steps);

  const compact = (value: number) => {
    const abs = Math.abs(value);
    const sign = value < 0 ? "−" : "";
    if (abs >= 100000) return `${sign}${Number((abs / 100000).toFixed(1))}L`;
    if (abs >= 1000) return `${sign}${Number((abs / 1000).toFixed(1))}k`;
    return `${sign}${abs}`;
  };

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
      <div className="h-80" aria-hidden>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={bars} margin={{ top: 8, right: 8, bottom: 0, left: 0 }} barCategoryGap="18%">
            <CartesianGrid vertical={false} stroke="var(--color-border)" />
            <XAxis
              dataKey="label"
              tickLine={false}
              axisLine={false}
              interval={0}
              height={44}
              tick={<WrappedTick />}
            />
            <YAxis
              width={48}
              tickLine={false}
              axisLine={false}
              tickFormatter={compact}
              tick={{ fill: "var(--color-muted-foreground)", fontSize: 11 }}
            />
            <ReferenceLine y={0} stroke="var(--color-foreground)" strokeOpacity={0.4} />
            <Tooltip
              cursor={{ fill: "var(--color-muted)", opacity: 0.6 }}
              content={({ active, payload }) => {
                const row = active ? payload?.[0]?.payload : null;
                return row ? (
                  <div className="glass-raised rounded-xl px-3 py-2 text-xs">
                    <p className="font-medium text-foreground">{row.label}</p>
                    <p className="mt-0.5 tabular-nums text-muted-foreground">
                      {row.amount < 0 ? "−" : ""}
                      {inr(Math.abs(row.amount))}
                    </p>
                  </div>
                ) : null;
              }}
            />
            <Bar dataKey="range" radius={[3, 3, 3, 3]} maxBarSize={48} isAnimationActive={false}>
              {bars.map((b) => (
                <Cell key={b.label} fill={b.color} />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>

      <Statement steps={steps} />
    </div>
  );
}

function Statement({ steps }: { steps: Step[] }) {
  return (
    <table className="w-full text-sm">
      <caption className="sr-only">Profit and loss statement for the range</caption>
      <tbody>
        {steps.map((s) => {
          const isResult = s.kind === "result";
          const isFinal = s === steps.at(-1);
          return (
            <tr
              key={s.label}
              className={cn(isResult ? "border-t border-foreground/20" : "", isFinal && "border-t-2 border-foreground/60")}
            >
              <th scope="row" className={cn("py-2 pr-3 text-left align-top", isResult ? "font-semibold" : "font-normal")}>
                <span className={isResult ? "text-foreground" : s.kind === "total" ? "font-medium text-foreground" : "text-muted-foreground"}>
                  {s.kind === "less" ? "Less " : s.kind === "add" ? "Add " : ""}
                  {s.kind === "less" || s.kind === "add" ? s.label.toLowerCase() : s.label}
                </span>
                {s.note && <span className="block text-xs font-normal text-muted-foreground">{s.note}</span>}
              </th>
              <td
                className={cn(
                  "py-2 text-right align-top tabular-nums",
                  isFinal
                    ? cn("text-base font-semibold", s.amount >= 0 ? "text-success" : "text-danger")
                    : isResult || s.kind === "total"
                      ? "font-semibold text-foreground"
                      : "text-muted-foreground",
                )}
              >
                {s.amount < 0 ? "−" : s.kind === "add" ? "+" : ""}
                {inr(Math.abs(s.amount))}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/** Axis labels on two lines, so "Cancellation fees" doesn't collide with its neighbours. */
function WrappedTick(props: { x?: number; y?: number; payload?: { value: string } }) {
  const { x = 0, y = 0, payload } = props;
  const words = (payload?.value ?? "").split(" ");
  const mid = Math.ceil(words.length / 2);
  const lines = words.length > 1 ? [words.slice(0, mid).join(" "), words.slice(mid).join(" ")] : words;
  return (
    <text x={x} y={y + 10} textAnchor="middle" fill="var(--color-muted-foreground)" fontSize={11}>
      {lines.map((line, i) => (
        <tspan key={line} x={x} dy={i === 0 ? 0 : 13}>
          {line}
        </tspan>
      ))}
    </text>
  );
}
