"use client";

import { useEffect, useMemo, useState } from "react";
import { Download, FileSpreadsheet, FileText, IndianRupee, Percent, ReceiptIndianRupee } from "lucide-react";
import type { CustomerDto, InvoiceStatementDto } from "@nationwide/shared-types";
import { apiClient, ApiError, errorMessage } from "@/lib/api-client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/select";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { DateField } from "@/components/ui/date-field";
import { addDaysIso, todayIso } from "@/components/ui/calendar";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState, ErrorState } from "@/components/ui/page-state";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { KpiCard } from "@/components/dashboard/kpi-card";
import { CustomerPicker } from "@/components/customers/customer-picker";
import { useToast } from "@/components/ui/toast";
import { downloadBlob } from "@/lib/utils/download-blob";
import {
  monthOptions,
  quarterOptions,
  splitPeriod,
  yearOptions,
  type StatementPeriodKind,
} from "@/components/analytics/statement-periods";

const money = (n: number) => `₹${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const KINDS: { value: StatementPeriodKind; label: string }[] = [
  { value: "month", label: "Monthly" },
  { value: "quarter", label: "Quarterly" },
  { value: "year", label: "Yearly" },
  { value: "custom", label: "Custom dates" },
];

/**
 * Every GST invoice one customer was issued over a month, a financial quarter, a financial year
 * or any dates, added up, with a PDF statement to send them. Reads invoices already issued: it
 * does not issue a new tax invoice, so nothing here can bill an order twice.
 */
export function InvoiceStatementPanel() {
  const { showToast } = useToast();
  const today = todayIso();
  const months = useMemo(() => monthOptions(today), [today]);
  const quarters = useMemo(() => quarterOptions(today), [today]);
  const years = useMemo(() => yearOptions(today), [today]);

  const [customers, setCustomers] = useState<CustomerDto[]>([]);
  const [customersError, setCustomersError] = useState<string | null>(null);
  const [customerId, setCustomerId] = useState("");
  const [kind, setKind] = useState<StatementPeriodKind>("month");
  const [monthValue, setMonthValue] = useState(months[0].value);
  const [quarterValue, setQuarterValue] = useState(quarters[0].value);
  const [yearValue, setYearValue] = useState(years[0].value);
  const [customFrom, setCustomFrom] = useState(() => addDaysIso(today, -29));
  const [customTo, setCustomTo] = useState(today);

  const [statement, setStatement] = useState<InvoiceStatementDto | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [isDownloading, setIsDownloading] = useState(false);

  const { from, to } =
    kind === "month"
      ? splitPeriod(monthValue)
      : kind === "quarter"
        ? splitPeriod(quarterValue)
        : kind === "year"
          ? splitPeriod(yearValue)
          : { from: customFrom, to: customTo };
  const rangeProblem = kind === "custom" && from > to ? "The start date is after the end date." : null;

  useEffect(() => {
    apiClient
      .get<CustomerDto[]>("/customers")
      .then(setCustomers)
      .catch((err) => setCustomersError(errorMessage(err, "Failed to load customers.")));
  }, []);

  useEffect(() => {
    if (!customerId || !from || !to || rangeProblem) {
      // Clearing a stale statement when the question changes, not syncing external state.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setStatement(null);
      return;
    }
    let cancelled = false;
    setIsLoading(true);
    setError(null);
    apiClient
      .get<InvoiceStatementDto>(`/admin/invoices/statement?customerId=${customerId}&from=${from}&to=${to}`)
      .then((res) => !cancelled && setStatement(res))
      .catch((err) => !cancelled && setError(errorMessage(err, "Failed to load the statement.")))
      .finally(() => !cancelled && setIsLoading(false));
    return () => {
      cancelled = true;
    };
  }, [customerId, from, to, rangeProblem, attempt]);

  async function downloadPdf() {
    if (!statement) return;
    setIsDownloading(true);
    try {
      const { blob } = await apiClient.getBlob(
        `/admin/invoices/statement/pdf?customerId=${customerId}&from=${from}&to=${to}`,
      );
      if (blob.size === 0) throw new ApiError(500, "Empty PDF body");
      const name = statement.customer.name.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "");
      downloadBlob(blob, `statement-${name || "customer"}-${from}-to-${to}.pdf`);
    } catch (err) {
      showToast({
        variant: "error",
        title: errorMessage(err, "Couldn't create the statement PDF."),
      });
    } finally {
      setIsDownloading(false);
    }
  }

  function downloadCsv() {
    if (!statement) return;
    const cell = (v: string | number) => {
      const text = String(v);
      return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
    };
    const rows = [
      ["Invoice no.", "Date", "Description", "Taxable", "CGST", "SGST", "IGST", "Total"],
      ...statement.invoices.map((inv) => [
        inv.invoiceNumber,
        inv.invoiceDate.slice(0, 10),
        inv.description,
        inv.taxableValue.toFixed(2),
        inv.cgstAmount.toFixed(2),
        inv.sgstAmount.toFixed(2),
        inv.igstAmount.toFixed(2),
        inv.totalAmount.toFixed(2),
      ]),
      [
        "Total",
        "",
        "",
        statement.totals.taxableValue.toFixed(2),
        statement.totals.cgstAmount.toFixed(2),
        statement.totals.sgstAmount.toFixed(2),
        statement.totals.igstAmount.toFixed(2),
        statement.totals.totalAmount.toFixed(2),
      ],
    ];
    const blob = new Blob([rows.map((r) => r.map(cell).join(",")).join("\n")], {
      type: "text/csv",
    });
    const name = statement.customer.name.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "");
    downloadBlob(blob, `statement-${name || "customer"}-${from}-to-${to}.csv`);
  }

  const t = statement?.totals;
  const showIgst = (t?.igstAmount ?? 0) > 0;
  const showCgst = !t || t.cgstAmount > 0 || !showIgst;

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>Invoice statement</CardTitle>
          <p className="text-xs text-muted-foreground">
            All of one customer&apos;s GST invoices for a month, quarter, financial year or any dates, added up into one
            statement. Cancelled invoices are left out.
          </p>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
            <div className="space-y-1">
              <Label htmlFor="statement-customer">Customer</Label>
              {customersError ? (
                <p className="text-sm text-danger">{customersError}</p>
              ) : (
                <CustomerPicker
                  id="statement-customer"
                  customers={customers}
                  value={customerId}
                  onChange={setCustomerId}
                />
              )}
            </div>
            <div className="space-y-1">
              <span className="text-sm font-medium text-foreground">Period</span>
              <SegmentedControl options={KINDS} value={kind} onChange={setKind} ariaLabel="Statement period" />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            {kind === "month" && (
              <div className="space-y-1">
                <Label htmlFor="statement-month">Month</Label>
                <NativeSelect id="statement-month" value={monthValue} onChange={(e) => setMonthValue(e.target.value)}>
                  {months.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </NativeSelect>
              </div>
            )}
            {kind === "quarter" && (
              <div className="space-y-1">
                <Label htmlFor="statement-quarter">Quarter</Label>
                <NativeSelect
                  id="statement-quarter"
                  value={quarterValue}
                  onChange={(e) => setQuarterValue(e.target.value)}
                >
                  {quarters.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </NativeSelect>
              </div>
            )}
            {kind === "year" && (
              <div className="space-y-1">
                <Label htmlFor="statement-year">Financial year</Label>
                <NativeSelect id="statement-year" value={yearValue} onChange={(e) => setYearValue(e.target.value)}>
                  {years.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </NativeSelect>
              </div>
            )}
            {kind === "custom" && (
              <>
                <div className="space-y-1">
                  <Label htmlFor="statement-from">From</Label>
                  <DateField id="statement-from" title="Statement starts" value={customFrom} onChange={setCustomFrom} />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="statement-to">To</Label>
                  <DateField
                    id="statement-to"
                    title="Statement ends"
                    value={customTo}
                    onChange={setCustomTo}
                    error={Boolean(rangeProblem)}
                  />
                  {rangeProblem && <p className="text-xs text-danger">{rangeProblem}</p>}
                </div>
              </>
            )}
          </div>
        </CardContent>
      </Card>

      {!customerId ? (
        <EmptyState
          title="Pick a customer"
          description="Their invoices for the period you choose are listed here, with the totals and a PDF statement."
        />
      ) : error ? (
        <ErrorState message={error} onRetry={() => setAttempt((n) => n + 1)} />
      ) : (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <KpiCard title="Invoices" value={statement?.invoices.length ?? 0} icon={FileText} isLoading={isLoading} />
            <KpiCard
              title="Taxable value"
              value={money(t?.taxableValue ?? 0)}
              icon={ReceiptIndianRupee}
              isLoading={isLoading}
            />
            <KpiCard title="GST" value={money(t?.totalTax ?? 0)} icon={Percent} isLoading={isLoading} />
            <KpiCard
              title="Total billed"
              value={money(t?.totalAmount ?? 0)}
              icon={IndianRupee}
              isLoading={isLoading}
              hint={statement?.cancelledCount ? `${statement.cancelledCount} cancelled not counted` : undefined}
            />
          </div>

          <Card className="overflow-hidden">
            <CardHeader className="flex-row flex-wrap items-center justify-between gap-3 space-y-0">
              <div>
                <CardTitle>
                  {statement ? `${statement.period.kind} statement, ${statement.period.label}` : "Statement"}
                </CardTitle>
                {statement && <p className="mt-0.5 text-xs text-muted-foreground">{statement.customer.name}</p>}
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  className="min-h-9"
                  onClick={downloadCsv}
                  disabled={!statement || statement.invoices.length === 0 || isLoading}
                >
                  <FileSpreadsheet className="h-4 w-4" aria-hidden />
                  Export CSV
                </Button>
                <Button
                  size="sm"
                  className="min-h-9"
                  onClick={downloadPdf}
                  isLoading={isDownloading}
                  disabled={!statement || statement.invoices.length === 0 || isLoading || isDownloading}
                >
                  <Download className="h-4 w-4" aria-hidden />
                  Download PDF
                </Button>
              </div>
            </CardHeader>
            <CardContent className="max-h-[36rem] overflow-auto">
              {isLoading || !statement ? (
                <Skeleton className="h-48 w-full" />
              ) : statement.invoices.length === 0 ? (
                <p className="py-10 text-center text-sm text-muted-foreground">
                  No invoices for {statement.customer.name} in {statement.period.label}.
                </p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Invoice</TableHead>
                      <TableHead>Date</TableHead>
                      <TableHead>Description</TableHead>
                      <TableHead className="text-right">Taxable</TableHead>
                      {showCgst && <TableHead className="text-right">CGST</TableHead>}
                      {showCgst && <TableHead className="text-right">SGST</TableHead>}
                      {showIgst && <TableHead className="text-right">IGST</TableHead>}
                      <TableHead className="text-right">Total</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {statement.invoices.map((inv) => (
                      <TableRow key={inv.id}>
                        <TableCell className="whitespace-nowrap font-mono text-xs font-semibold">
                          {inv.invoiceNumber}
                        </TableCell>
                        <TableCell className="whitespace-nowrap">
                          {new Date(inv.invoiceDate).toLocaleDateString("en-IN", {
                            day: "2-digit",
                            month: "short",
                            year: "numeric",
                          })}
                        </TableCell>
                        <TableCell className="max-w-72 truncate" title={inv.description}>
                          {inv.description}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">{money(inv.taxableValue)}</TableCell>
                        {showCgst && <TableCell className="text-right tabular-nums">{money(inv.cgstAmount)}</TableCell>}
                        {showCgst && <TableCell className="text-right tabular-nums">{money(inv.sgstAmount)}</TableCell>}
                        {showIgst && <TableCell className="text-right tabular-nums">{money(inv.igstAmount)}</TableCell>}
                        <TableCell className="text-right font-semibold tabular-nums">
                          {money(inv.totalAmount)}
                        </TableCell>
                      </TableRow>
                    ))}
                    {t && (
                      <TableRow className="font-semibold">
                        <TableCell colSpan={3}>Total for the period</TableCell>
                        <TableCell className="text-right tabular-nums">{money(t.taxableValue)}</TableCell>
                        {showCgst && <TableCell className="text-right tabular-nums">{money(t.cgstAmount)}</TableCell>}
                        {showCgst && <TableCell className="text-right tabular-nums">{money(t.sgstAmount)}</TableCell>}
                        {showIgst && <TableCell className="text-right tabular-nums">{money(t.igstAmount)}</TableCell>}
                        <TableCell className="text-right tabular-nums">{money(t.totalAmount)}</TableCell>
                      </TableRow>
                    )}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
