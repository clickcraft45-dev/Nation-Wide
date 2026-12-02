"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Banknote,
  FileSpreadsheet,
  Hourglass,
  PenLine,
  Receipt,
  Truck,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import type { ProfitLossDto, ProfitLossLeakReason, ProfitLossTotalsDto } from "@nationwide/shared-types";
import { apiClient, errorMessage } from "@/lib/api-client";
import { useAuth } from "@/state/auth-context";
import { downloadBlob } from "@/lib/utils/download-blob";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/ui/page-state";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { addDaysIso, formatIsoLong, todayIso } from "@/components/ui/calendar";
import { KpiCard } from "@/components/dashboard/kpi-card";
import { PeriodBarChart } from "@/components/analytics/period-bar-chart";
import { RankedBars } from "@/components/analytics/ranked-bars";
import {
  DateRangeControl,
  inr,
  lastDays,
  percentChange,
  periodLabel,
  thisFinancialYear,
} from "@/components/analytics/date-range-control";
import { RupeeAnatomy } from "@/components/profit-loss/rupee-anatomy";
import { PnlWaterfall, statementSteps } from "@/components/profit-loss/pnl-waterfall";
import { BreakEven } from "@/components/profit-loss/break-even";
import { cn } from "@/lib/utils/cn";

const PRESETS = [
  lastDays(30),
  { label: "3 months", from: () => addDaysIso(todayIso(), -89) },
  { label: "6 months", from: () => addDaysIso(todayIso(), -179) },
  { ...lastDays(365), label: "12 months" },
  thisFinancialYear,
];

/** Sales before tax: the base every margin percentage on this page is a share of. */
const sales = (t: ProfitLossTotalsDto) => t.billed - t.gst;
const share = (part: number, whole: number) => (whole > 0 ? (part / whole) * 100 : null);
const signed = (n: number) => (n < 0 ? `−${inr(-n)}` : inr(n));
const plural = (n: number, word: string) => `${n.toLocaleString("en-IN")} ${word}${n === 1 ? "" : "s"}`;

const LEAK_REASON: Record<ProfitLossLeakReason, string> = {
  NO_MARGIN: "Rate has no margin",
  DISCOUNT: "Discount ate the margin",
  PAID_SHORT: "Paid short",
  REFUND: "Refunded",
};

/**
 * Profit & loss, for SUPER_ADMIN. Every paid order is split into what the carrier is owed (the
 * rate sheet price), the GST and the margin NationWide put on top; the running costs come off the
 * margin, and what is left is the profit. Cash basis: orders count when they were paid.
 *
 * One endpoint (ProfitLossService) feeds the whole page.
 */
export default function ProfitLossPage() {
  const { user, isLoading: authLoading } = useAuth();
  const [from, setFrom] = useState(() => addDaysIso(todayIso(), -89));
  const [to, setTo] = useState(todayIso);
  const [data, setData] = useState<ProfitLossDto | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    // A fetch keyed on the range, not a subscription to external state.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setIsLoading(true);
    setError(null);
    apiClient
      .get<ProfitLossDto>(`/admin/profit-loss?from=${from}&to=${to}`)
      .then((res) => !cancelled && setData(res))
      .catch((err) => !cancelled && setError(errorMessage(err, "Couldn't load the profit and loss right now.")))
      .finally(() => !cancelled && setIsLoading(false));
    return () => {
      cancelled = true;
    };
  }, [from, to, attempt]);

  // The server is the authority: it refuses anyone but a SUPER_ADMIN. This only makes the page
  // say something useful instead of a bare error.
  if (!authLoading && user && user.role !== "SUPER_ADMIN") {
    return <ErrorState message="Profit and loss is for super admins. Your dashboard is under Overview." />;
  }

  const t = data?.current;
  const p = data?.previous;
  const word = data?.bucket ?? "week";

  function downloadCsv() {
    if (!data) return;
    const cell = (v: string | number) => {
      const text = String(v);
      return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
    };
    const rows: (string | number)[][] = [
      [`Profit and loss, ${data.from} to ${data.to} (cash basis: orders by the day they were paid)`],
      [],
      ["Line", "Amount (INR)", "Note"],
      ...statementSteps(data.current).map((s) => [s.label, s.amount.toFixed(2), s.note ?? ""]),
      [],
      ["Carrier", "Orders", "Billed", "Rate-sheet cost", "Margin", "Margin % of sales", "Weight (kg)", "Orders on a no-margin rate"],
      ...data.carriers.map((c) => [
        c.carrier,
        c.orders,
        c.billed.toFixed(2),
        c.carrierCost.toFixed(2),
        c.margin.toFixed(2),
        share(c.margin, c.carrierCost + c.margin)?.toFixed(1) ?? "",
        c.weightKg.toFixed(2),
        c.zeroMarginOrders,
      ]),
      [],
      ["Expense category", "Amount (INR)"],
      ...data.expensesByCategory.map((e) => [e.category, e.amount.toFixed(2)]),
      [],
      ["Priced by hand (margin not known)", data.unpriced.orders, data.unpriced.billed.toFixed(2)],
      ["Paid short", data.checks.shortPaid.orders, data.checks.shortPaid.amount.toFixed(2)],
      ["Cancelled, refund not recorded", data.checks.refundsNotRecorded.orders, data.checks.refundsNotRecorded.amount.toFixed(2)],
      [],
      ["Order", "Reason", "Carrier", "Destination", "Paid on", "Billed", "Margin"],
      ...data.leaks.map((l) => [
        l.reference,
        LEAK_REASON[l.reason],
        l.carrier,
        l.country ?? "",
        l.paidAt.slice(0, 10),
        l.billed.toFixed(2),
        l.margin.toFixed(2),
      ]),
    ];
    const blob = new Blob([rows.map((r) => r.map(cell).join(",")).join("\n")], { type: "text/csv" });
    downloadBlob(blob, `profit-and-loss-${data.from}-to-${data.to}.csv`);
  }

  return (
    <div className="space-y-6 pb-10">
      <div className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold text-balance text-foreground">Profit &amp; loss</h1>
            <p className="text-sm text-pretty text-muted-foreground">
              Rate-sheet cost, margin and running costs on orders paid {formatIsoLong(from)} to {formatIsoLong(to)}.
            </p>
          </div>
          <Button
            variant="secondary"
            size="sm"
            className="min-h-11"
            onClick={downloadCsv}
            disabled={!data || isLoading}
          >
            <FileSpreadsheet className="h-4 w-4" aria-hidden />
            Download statement
          </Button>
        </div>
        <DateRangeControl
          from={from}
          to={to}
          presets={PRESETS}
          onChange={(f, nextTo) => {
            setFrom(f);
            setTo(nextTo);
          }}
        />
      </div>

      {error && <ErrorState message={error} onRetry={() => setAttempt((n) => n + 1)} />}

      {/* The verdict and the anatomy of a rupee, side by side: the answer, then why. */}
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]">
        <Card>
          <CardContent className="flex h-full flex-col gap-5 pt-6">
            {isLoading || !t || !p || !data ? (
              <BottomLineSkeleton />
            ) : (
              <BottomLine data={data} t={t} p={p} />
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Where every ₹100 goes</CardTitle>
            <p className="text-xs text-muted-foreground">How a customer&apos;s payment splits, and how much of our share the running costs take</p>
          </CardHeader>
          <CardContent>{isLoading || !t ? <Skeleton className="h-56 w-full" /> : <RupeeAnatomy totals={t} />}</CardContent>
        </Card>
      </div>

      {data && <NeedsAttention data={data} />}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          title="Billed to customers"
          value={inr(t?.billed ?? 0)}
          icon={Banknote}
          href="/admin/payments"
          isLoading={isLoading}
          deltaPercent={t && p ? percentChange(t.billed, p.billed) : null}
          deltaLabel="versus the previous period"
          hint={t ? `${inr(t.collected)} actually received, from ${plural(t.orders, "paid order")}` : undefined}
        />
        <KpiCard
          title="Carrier cost (rate sheet)"
          value={inr(t?.carrierCost ?? 0)}
          icon={Truck}
          href="/admin/pricing"
          isLoading={isLoading}
          deltaPercent={t && p ? percentChange(t.carrierCost, p.carrierCost) : null}
          deltaLabel="versus the previous period"
          hint={t ? `${Math.round(share(t.carrierCost, sales(t)) ?? 0)}% of sales before tax` : undefined}
        />
        <KpiCard
          title="Net margin"
          value={inr(t?.netMargin ?? 0)}
          icon={TrendingUp}
          href="/admin/orders"
          isLoading={isLoading}
          deltaPercent={t && p ? percentChange(t.netMargin, p.netMargin) : null}
          deltaLabel="versus the previous period"
          hint={t ? marginHint(t) : undefined}
        />
        <KpiCard
          title="Running costs"
          value={inr(t?.expenses ?? 0)}
          icon={Receipt}
          href="/admin/expenses"
          isLoading={isLoading}
          deltaPercent={t && p ? percentChange(t.expenses, p.expenses) : null}
          deltaLabel="versus the previous period"
          hint={t && t.netMargin > 0 ? `${Math.round((t.expenses / t.netMargin) * 100)}% of the margin` : undefined}
        />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>The statement</CardTitle>
          <p className="text-xs text-muted-foreground">From what customers paid to what the business kept, step by step</p>
        </CardHeader>
        <CardContent>{isLoading || !t ? <Skeleton className="h-80 w-full" /> : <PnlWaterfall totals={t} />}</CardContent>
      </Card>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
        <Card>
          <CardHeader>
            <CardTitle>Break-even</CardTitle>
            <p className="text-xs text-muted-foreground">How many orders the running costs needed, at this range&apos;s average margin</p>
          </CardHeader>
          <CardContent className="pt-4">{isLoading || !t ? <Skeleton className="h-40 w-full" /> : <BreakEven totals={t} />}</CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Margin against running costs</CardTitle>
            <p className="text-xs text-muted-foreground">Per {word}, with the profit or loss of each underneath</p>
          </CardHeader>
          <CardContent>
            {isLoading || !data ? (
              <Skeleton className="h-64 w-full" />
            ) : data.series.every((r) => r.margin === 0 && r.expenses === 0) ? (
              <p className="flex h-64 items-center justify-center text-sm text-muted-foreground">
                No margin earned or money spent in this range.
              </p>
            ) : (
              <>
                <PeriodBarChart
                  data={data.series.map((row) => ({
                    label: periodLabel(row.start, data.bucket),
                    margin: row.margin,
                    costs: row.expenses,
                  }))}
                  series={[
                    { key: "margin", label: "Margin" },
                    { key: "costs", label: "Running costs" },
                  ]}
                  valueFormatter={inr}
                  caption={`Margin against running costs, per ${word}`}
                  height={240}
                />
                {/* Net per period as text: a third bar would be read as a third flow of money. */}
                {data.series.length <= 13 && (
                  <div className="mt-4 flex gap-2 overflow-x-auto border-t border-border pt-4">
                    {data.series.map((row) => (
                      <div key={row.start} className="min-w-20 flex-1 text-center">
                        <p className="text-[11px] text-muted-foreground">{periodLabel(row.start, data.bucket)}</p>
                        <p className={cn("text-sm font-semibold tabular-nums", row.net >= 0 ? "text-success" : "text-danger")}>
                          {row.net >= 0 ? "+" : "−"}
                          {inr(Math.abs(row.net))}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </CardContent>
        </Card>
      </div>

      <section aria-labelledby="carriers-heading" className="space-y-3">
        <div>
          <h2 id="carriers-heading" className="text-base font-semibold text-foreground">
            Carrier scoreboard
          </h2>
          <p className="text-xs text-muted-foreground">What each carrier costs at its rate sheet, and what we keep on top of it</p>
        </div>
        {isLoading || !data ? (
          <Skeleton className="h-40 w-full rounded-2xl" />
        ) : data.carriers.length === 0 ? (
          <p className="text-sm text-muted-foreground">No priced orders were paid in this range.</p>
        ) : (
          <CarrierTable rows={data.carriers} />
        )}
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Most profitable destinations</CardTitle>
            <p className="text-xs text-muted-foreground">Margin earned, by destination country</p>
          </CardHeader>
          <CardContent>
            {isLoading || !data ? (
              <Skeleton className="h-56 w-full" />
            ) : (
              <RankedBars
                rows={data.destinations
                  .filter((d) => d.margin > 0)
                  .map((d) => ({ label: `${d.country} · ${d.orders} order${d.orders === 1 ? "" : "s"}`, value: d.margin }))}
                format={inr}
                empty="No destination earned a margin in this range."
              />
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Where the running costs went</CardTitle>
            <p className="text-xs text-muted-foreground">Expenses by category in this range</p>
          </CardHeader>
          <CardContent>
            {isLoading || !data ? (
              <Skeleton className="h-56 w-full" />
            ) : (
              <RankedBars
                rows={data.expensesByCategory.map((r) => ({ label: r.category, value: r.amount }))}
                format={inr}
                empty="No expenses recorded in this range."
              />
            )}
          </CardContent>
        </Card>
      </div>

      <section aria-labelledby="leaks-heading" className="space-y-3">
        <div>
          <h2 id="leaks-heading" className="text-base font-semibold text-foreground">
            Orders that earned nothing
          </h2>
          <p className="text-xs text-pretty text-muted-foreground">
            Paid orders where a discount, a short payment or a refund ate the margin, or the rate carried none. Worst first.
          </p>
        </div>
        {isLoading || !data ? (
          <Skeleton className="h-24 w-full rounded-2xl" />
        ) : data.leaks.length === 0 ? (
          <p className="text-sm text-muted-foreground">Every priced order in this range made money.</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Order</TableHead>
                <TableHead>Why</TableHead>
                <TableHead>Carrier</TableHead>
                <TableHead>Destination</TableHead>
                <TableHead>Paid</TableHead>
                <TableHead className="text-right">Billed</TableHead>
                <TableHead className="text-right">Margin</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.leaks.map((leak) => (
                <TableRow key={leak.orderId} href={`/admin/orders/${leak.orderId}`}>
                  <TableCell>
                    <Link
                      href={`/admin/orders/${leak.orderId}`}
                      className="font-mono text-xs underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {leak.reference}
                    </Link>
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-xs">
                    <span className="inline-flex items-center rounded-full border border-warning-border bg-warning-bg px-2 py-0.5 font-medium text-warning">
                      {LEAK_REASON[leak.reason]}
                    </span>
                  </TableCell>
                  <TableCell>{leak.carrier}</TableCell>
                  <TableCell className="text-muted-foreground">{leak.country ?? "Not recorded"}</TableCell>
                  <TableCell className="whitespace-nowrap text-muted-foreground">{formatIsoLong(leak.paidAt.slice(0, 10))}</TableCell>
                  <TableCell className="text-right tabular-nums">{inr(leak.billed)}</TableCell>
                  <TableCell className={cn("text-right font-medium tabular-nums", leak.margin < 0 ? "text-danger" : "text-muted-foreground")}>
                    {signed(leak.margin)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </section>
    </div>
  );
}

function marginHint(t: ProfitLossTotalsDto) {
  const pct = share(t.netMargin, sales(t));
  return pct === null ? "Nothing paid to take a margin of" : `${pct.toFixed(1)}% of sales before tax`;
}

function BottomLine({ data, t, p }: { data: ProfitLossDto; t: ProfitLossTotalsDto; p: ProfitLossTotalsDto }) {
  const profitable = t.netProfit >= 0;
  // Off a loss the percentage means nothing a reader can use, so there is none.
  const delta = p.netProfit > 0 ? percentChange(t.netProfit, p.netProfit) : null;
  const pct = share(t.netProfit, sales(t));
  const Trend = profitable ? TrendingUp : TrendingDown;

  return (
    <>
      <div>
        <p className="text-[11px] font-medium uppercase tracking-[0.08em] text-muted-foreground">
          {profitable ? "Net profit" : "Net loss"}
        </p>
        <p
          className={cn(
            "mt-1 text-[2.75rem] leading-none font-semibold tracking-tight tabular-nums",
            profitable ? "text-success" : "text-danger",
          )}
        >
          {profitable ? "" : "−"}
          {inr(Math.abs(t.netProfit))}
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1 rounded-full border border-border px-2 py-0.5 font-medium">
            <Trend className="h-3 w-3" aria-hidden />
            {pct === null ? "No sales" : `${pct.toFixed(1)}% of sales before tax`}
          </span>
          {delta !== null && (
            <span className="inline-flex items-center gap-1 rounded-full border border-border px-2 py-0.5 font-medium tabular-nums">
              {delta >= 0 ? "+" : ""}
              {delta.toFixed(1)}% on the previous period
            </span>
          )}
        </div>
      </div>

      <p className="text-sm text-pretty text-foreground">
        {t.billed === 0 && t.expenses === 0
          ? "Nothing was paid or spent in this range."
          : profitable
            ? `Customers paid ${inr(t.billed)}. After the carriers, GST and ${inr(t.expenses)} of running costs, the business kept ${inr(t.netProfit)}.`
            : `Customers paid ${inr(t.billed)}, earning a margin of ${signed(t.netMargin)}. Running costs of ${inr(t.expenses)} were more than that, by ${inr(-t.netProfit)}.`}
      </p>

      <ul className="mt-auto space-y-2 border-t border-border pt-4 text-sm">
        <li className="flex items-start gap-2">
          <Hourglass className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
          <span className="text-muted-foreground">
            {data.awaitingPayment.orders === 0 ? (
              "No priced orders are waiting on payment."
            ) : (
              <>
                <span className="font-medium text-foreground tabular-nums">{inr(data.awaitingPayment.margin)}</span> of margin is
                waiting on payment across{" "}
                <Link href="/admin/payments" className="underline underline-offset-4 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  {plural(data.awaitingPayment.orders, "unpaid order")}
                </Link>
                {data.awaitingPayment.collected > 0
                  ? `, which already have ${inr(data.awaitingPayment.collected)} in part-payments.`
                  : "."}
              </>
            )}
          </span>
        </li>
        {data.unpriced.orders > 0 && (
          <li className="flex items-start gap-2">
            <PenLine className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
            <span className="text-pretty text-muted-foreground">
              {data.unpriced.orders} order{data.unpriced.orders === 1 ? " was" : "s were"} priced by hand ({inr(data.unpriced.billed)}).
              With no rate-sheet cost behind them their margin is unknown, so they are left out above.
            </span>
          </li>
        )}
      </ul>
    </>
  );
}

function BottomLineSkeleton() {
  return (
    <div className="space-y-4">
      <Skeleton className="h-3 w-20" />
      <Skeleton className="h-11 w-48" />
      <Skeleton className="h-5 w-64" />
      <Skeleton className="h-12 w-full" />
    </div>
  );
}

/**
 * The records that make the statement less certain than it looks, each with where to fix it.
 * Shown only when there is something to say: an empty "all clear" box is noise on a busy page.
 */
function NeedsAttention({ data }: { data: ProfitLossDto }) {
  const { zeroMargin, shortPaid, refundsNotRecorded } = data.checks;
  const items: { key: string; text: string; href: string; action: string }[] = [];
  if (zeroMargin.orders > 0)
    items.push({
      key: "zero",
      text: `${plural(zeroMargin.orders, "order")} went out on a rate with no NationWide cut, so ${zeroMargin.orders === 1 ? "it" : "they"} earned nothing even before any discount.`,
      href: "/admin/pricing",
      action: "Check the rate cards",
    });
  if (shortPaid.orders > 0)
    items.push({
      key: "short",
      text: `${plural(shortPaid.orders, "order")} marked paid came in ${inr(shortPaid.amount)} short of the price, with no discount recorded for the gap.`,
      href: "/admin/payments",
      action: "Review payments",
    });
  if (refundsNotRecorded.orders > 0)
    items.push({
      key: "refund",
      text: `${plural(refundsNotRecorded.orders, "cancelled order")} kept ${inr(refundsNotRecorded.amount)} beyond the cancellation fee with no refund recorded. It is counted as owed back, not as income.`,
      href: "/admin/orders",
      action: "Record the refunds",
    });
  if (items.length === 0) return null;

  return (
    <section
      aria-labelledby="attention-heading"
      className="rounded-2xl border border-warning-border bg-warning-bg/60 px-5 py-4"
    >
      <h2 id="attention-heading" className="flex items-center gap-2 text-sm font-semibold text-warning">
        <AlertTriangle className="h-4 w-4" aria-hidden />
        Needs attention
      </h2>
      <ul className="mt-2 space-y-2 text-sm">
        {items.map((item) => (
          <li key={item.key} className="flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between sm:gap-6">
            <span className="text-pretty text-foreground">{item.text}</span>
            <Link
              href={item.href}
              className="inline-flex min-h-11 shrink-0 items-center font-medium text-foreground underline underline-offset-4 hover:text-warning focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-0"
            >
              {item.action}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

function CarrierTable({ rows }: { rows: ProfitLossDto["carriers"] }) {
  const best = Math.max(...rows.map((r) => share(r.margin, r.carrierCost + r.margin) ?? 0));
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Carrier</TableHead>
          <TableHead className="text-right">Orders</TableHead>
          <TableHead className="text-right">Billed</TableHead>
          <TableHead className="text-right">Rate-sheet cost</TableHead>
          <TableHead className="text-right">Margin</TableHead>
          <TableHead className="min-w-40">Margin on sales</TableHead>
          <TableHead className="text-right">Per kg</TableHead>
          <TableHead className="text-right">No-margin orders</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((r) => {
          // Margin as a share of sales before tax (rate-sheet cost + margin), so carriers with
          // different GST treatment compare on the same footing.
          const pct = share(r.margin, r.carrierCost + r.margin);
          return (
            <TableRow key={r.carrier}>
              <TableCell className="font-medium">{r.carrier}</TableCell>
              <TableCell className="text-right tabular-nums">{r.orders}</TableCell>
              <TableCell className="text-right tabular-nums text-muted-foreground">{inr(r.billed)}</TableCell>
              <TableCell className="text-right tabular-nums text-muted-foreground">{inr(r.carrierCost)}</TableCell>
              <TableCell className={cn("text-right font-semibold tabular-nums", r.margin < 0 && "text-danger")}>
                {signed(r.margin)}
              </TableCell>
              <TableCell>
                <div className="flex items-center gap-3">
                  <div aria-hidden className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                    <div
                      className="h-full rounded-full bg-foreground/80"
                      style={{ width: `${best > 0 && pct !== null ? Math.max(0, (pct / best) * 100) : 0}%` }}
                    />
                  </div>
                  <span className="w-12 shrink-0 text-right text-xs tabular-nums text-muted-foreground">
                    {pct === null ? "–" : `${pct.toFixed(1)}%`}
                  </span>
                </div>
              </TableCell>
              <TableCell className="text-right tabular-nums text-muted-foreground">
                {r.weightKg > 0 ? signed(r.margin / r.weightKg) : "–"}
              </TableCell>
              <TableCell
                className={cn("text-right tabular-nums", r.zeroMarginOrders > 0 ? "font-medium text-warning" : "text-muted-foreground")}
              >
                {r.zeroMarginOrders > 0 ? `${r.zeroMarginOrders} of ${r.orders}` : "None"}
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
