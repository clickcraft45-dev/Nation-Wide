"use client";

import { useEffect, useMemo, useState } from "react";
import { Download, FileText, FileX2, MessageCircle, Plus, ReceiptIndianRupee } from "lucide-react";
import type {
  CancellationReceiptDto,
  CancellationReceiptListDto,
  ConsolidatedOrderCandidateDto,
  CustomerDto,
  InvoiceBatchResultDto,
  InvoiceDto,
  InvoiceListDto,
  InvoiceScheduleColumnKey,
} from "@nationwide/shared-types";
import { apiClient, ApiError, errorMessage, fieldErrors } from "@/lib/api-client";
import { CustomerPicker } from "@/components/customers/customer-picker";
import {
  ALL_SCHEDULE_COLUMNS,
  CustomInvoiceLines,
  customInvoiceLinesTotal,
  toCustomInvoiceLine,
  rupees,
  type CustomInvoiceLineForm,
} from "@/components/invoices/custom-invoice-lines";
import { Spinner } from "@/components/ui/spinner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from "@/components/ui/table";
import { TableSkeleton } from "@/components/ui/skeleton";
import { EmptyState, ErrorState } from "@/components/ui/page-state";
import { useToast } from "@/components/ui/toast";
import { downloadBlob } from "@/lib/utils/download-blob";
import { CustomsInvoiceBuilder } from "@/components/invoices/customs-invoice-builder";
import { GstInvoiceBuilder } from "@/components/invoices/gst-invoice-builder";
import { PanelControls, type PanelState } from "@/components/invoices/panel-controls";
import { SearchInput } from "@/components/ui/search-input";
import { useDebouncedValue } from "@/lib/utils/use-debounced-value";
import { cn } from "@/lib/utils/cn";
import { CompanySettingsDialog } from "@/components/pricing/company-settings-dialog";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { NativeSelect } from "@/components/ui/select";
import { DateField } from "@/components/ui/date-field";
import { addDaysIso, todayIso } from "@/components/ui/calendar";
import { Pagination } from "@/components/ui/pagination";
import { Badge } from "@/components/ui/badge";
import { splitPeriod, yearOptions } from "@/components/analytics/statement-periods";

const PAGE_SIZE = 50;

type InvoiceRange = "all" | "year" | "custom";
import {
  BoxesEditor,
  boxesValue,
  boxesWeight,
  emptyBox,
  inr2,
  toBoxesPayload,
  type BoxForm,
} from "@/components/invoices/boxes-editor";

function money(value: number): string {
  return `₹${value.toFixed(2)}`;
}

type PanelKey = "gst" | "customs" | "custom";
const ALL_OPEN: Record<PanelKey, boolean> = { gst: false, customs: false, custom: false };

export default function AdminInvoicesPage() {
  const [customers, setCustomers] = useState<CustomerDto[]>([]);
  const [invoices, setInvoices] = useState<InvoiceDto[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isWorking, setIsWorking] = useState(false);

  const [selectedInvoiceIds, setSelectedInvoiceIds] = useState<string[]>([]);
  // Per-row, not a page-wide flag: downloading one invoice must not disable the other rows.
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  // Custom (order-less) invoice form.
  const [customCustomerId, setCustomCustomerId] = useState("");
  // That customer's recent shipments, offered as suggestions so "what is being billed" can be
  // picked rather than typed from memory with the AWB copied by hand out of another tab.
  const [billingSuggestions, setBillingSuggestions] = useState<
    ConsolidatedOrderCandidateDto[]
  >([]);
  const [customAmount, setCustomAmount] = useState("");
  const [customDescription, setCustomDescription] = useState("");
  const [customPlaceOfSupply, setCustomPlaceOfSupply] = useState("");
  // The freight schedule, when this invoice is billed from a shipment list rather than a single
  // figure. Empty means the simple one-amount form, exactly as before.
  const [customLines, setCustomLines] = useState<CustomInvoiceLineForm[]>([]);
  const [scheduleColumns, setScheduleColumns] = useState<InvoiceScheduleColumnKey[]>(ALL_SCHEDULE_COLUMNS);
  // The server's rejection, split per field, so it lands under the input that caused it instead
  // of arriving as one red paragraph listing every broken rule at once.
  const [customErrors, setCustomErrors] = useState<Record<string, string>>({});
  // The boxes and what is in each, printed on the invoice as its contents. Empty means none.
  const [customBoxes, setCustomBoxes] = useState<BoxForm[]>([]);

  // Receipts for cancelled orders: what was paid, the fee, and what goes back.
  const [cancellations, setCancellations] = useState<CancellationReceiptListDto>({
    items: [],
    missingCount: 0,
  });
  const [isIssuingMissing, setIsIssuingMissing] = useState(false);

  // Which invoices the list shows: everything, one financial year, or any dates.
  const years = useMemo(() => yearOptions(todayIso()), []);
  const [range, setRange] = useState<InvoiceRange>("all");
  const [yearValue, setYearValue] = useState(years[0].value);
  const [customFrom, setCustomFrom] = useState(() => addDaysIso(todayIso(), -29));
  const [customTo, setCustomTo] = useState(todayIso);
  const [page, setPage] = useState(1);
  const [invoiceTotal, setInvoiceTotal] = useState(0);
  const [isListLoading, setIsListLoading] = useState(false);
  const [listError, setListError] = useState<string | null>(null);
  const [listAttempt, setListAttempt] = useState(0);
  // Searched on the server: the list is paged, so filtering one page here would miss the rest.
  const [search, setSearch] = useState("");
  const query = useDebouncedValue(search.trim(), 300);

  // The three builder cards: each folds away, and one at a time can take the full width.
  const [collapsed, setCollapsed] = useState<Record<PanelKey, boolean>>(ALL_OPEN);
  const [enlarged, setEnlarged] = useState<PanelKey | null>(null);
  // What was folded before a card was enlarged, so "restore" puts the page back as it was.
  const [beforeEnlarge, setBeforeEnlarge] = useState<Record<PanelKey, boolean> | null>(null);

  function panel(key: PanelKey): PanelState {
    return {
      collapsed: collapsed[key],
      enlarged: enlarged === key,
      onToggleCollapse: () => {
        setCollapsed((c) => ({ ...c, [key]: !c[key] }));
        if (enlarged === key) {
          setEnlarged(null);
          setBeforeEnlarge(null);
        }
      },
      onToggleEnlarge: () => {
        if (enlarged === key) {
          setEnlarged(null);
          setCollapsed(beforeEnlarge ?? ALL_OPEN);
          setBeforeEnlarge(null);
          return;
        }
        setBeforeEnlarge((prev) => prev ?? collapsed);
        setEnlarged(key);
        // The enlarged card has the page to itself; the others fold into their headers.
        setCollapsed({ gst: key !== "gst", customs: key !== "customs", custom: key !== "custom" });
        requestAnimationFrame(() => {
          const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
          document.getElementById(`panel-${key}`)?.scrollIntoView({ block: "start", behavior: reduce ? "auto" : "smooth" });
        });
      },
    };
  }
  const slot = (key: PanelKey) => cn("min-w-0 scroll-mt-6", enlarged === key && "order-first 2xl:col-span-2");

  const period =
    range === "year" ? splitPeriod(yearValue) : range === "custom" ? { from: customFrom, to: customTo } : null;
  const rangeProblem = range === "custom" && customFrom > customTo ? "The start date is after the end date." : null;

  const { showToast } = useToast();

  function load() {
    setIsLoading(true);
    setError(null);
    Promise.all([
      apiClient.get<CustomerDto[]>("/customers"),
      // Its own catch: the invoices are the page, and a failed side list must not blank it.
      apiClient
        .get<CancellationReceiptListDto>("/admin/cancellation-receipts")
        .catch(() => ({ items: [], missingCount: 0 })),
    ])
      .then(([customersRes, cancellationsRes]) => {
        setCustomers(customersRes);
        setCancellations(cancellationsRes);
        setListAttempt((n) => n + 1);
      })
      .catch((err) => {
        setError(
          errorMessage(err, "Failed to load invoices."),
        );
      })
      .finally(() => setIsLoading(false));
  }

  useEffect(() => {
    // Fetching on mount is a one-shot lookup, not a subscription to external state.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, []);

  // The issued invoices for the chosen window and page. Dates are India time, both inclusive.
  const windowFrom = period?.from ?? "";
  const windowTo = period?.to ?? "";
  useEffect(() => {
    if (rangeProblem) return;
    let cancelled = false;
    const params = new URLSearchParams({ skip: String((page - 1) * PAGE_SIZE), take: String(PAGE_SIZE) });
    if (query) params.set("q", query);
    if (windowFrom && windowTo) {
      params.set("from", new Date(`${windowFrom}T00:00:00+05:30`).toISOString());
      params.set("to", new Date(`${windowTo}T23:59:59.999+05:30`).toISOString());
    }
    // A fetch keyed on the filter and page, not a subscription to external state.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setIsListLoading(true);
    setListError(null);
    apiClient
      .get<InvoiceListDto>(`/admin/invoices?${params.toString()}`)
      .then((res) => {
        if (cancelled) return;
        setInvoices(res.items);
        setInvoiceTotal(res.total);
      })
      .catch((err) => !cancelled && setListError(errorMessage(err, "Failed to load invoices.")))
      .finally(() => !cancelled && setIsListLoading(false));
    return () => {
      cancelled = true;
    };
  }, [windowFrom, windowTo, page, rangeProblem, listAttempt, query]);

  function toggle(list: string[], id: string): string[] {
    return list.includes(id) ? list.filter((x) => x !== id) : [...list, id];
  }

  /**
   * The bulk send reports partial success, because that is what the API returns and what
   * actually happens: one invoice with no rendered PDF among forty should not read as "sending
   * failed".
   */
  function reportBatch(result: InvoiceBatchResultDto, verb: string) {
    const parts = [`${result.created.length} ${verb}`];
    if (result.skipped.length) parts.push(`${result.skipped.length} skipped`);
    if (result.failed.length) parts.push(`${result.failed.length} failed`);
    showToast({
      title: parts.join(", "),
      variant: result.failed.length ? "error" : "success",
      // The reasons matter more than the count — which invoice, and why.
      description: result.failed.length
        ? result.failed
            .slice(0, 3)
            .map((f) => `${f.orderId.slice(0, 8)}: ${f.reason}`)
            .join(" · ")
        : undefined,
    });
  }

  async function sendSelected() {
    if (!selectedInvoiceIds.length) return;
    setIsWorking(true);
    try {
      const result = await apiClient.post<InvoiceBatchResultDto>("/admin/invoices/send", {
        invoiceIds: selectedInvoiceIds,
      });
      reportBatch(result, "queued for WhatsApp");
      setSelectedInvoiceIds([]);
      load();
    } catch {
      showToast({ title: "Send failed.", variant: "error" });
    } finally {
      setIsWorking(false);
    }
  }

  /** The last quarter of that customer's shipments, for the suggestions below. */
  useEffect(() => {
    if (!customCustomerId) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setBillingSuggestions([]);
      return;
    }
    let cancelled = false;
    const since = new Date();
    since.setDate(since.getDate() - 90);
    apiClient
      .get<ConsolidatedOrderCandidateDto[]>(
        `/admin/invoices/consolidate/preview?customerId=${customCustomerId}` +
          `&from=${encodeURIComponent(since.toISOString())}` +
          `&to=${encodeURIComponent(new Date().toISOString())}`,
      )
      // Suggestions are a convenience — a customer with no recent shipments is not an error.
      .then((rows) => !cancelled && setBillingSuggestions(rows))
      .catch(() => !cancelled && setBillingSuggestions([]));
    return () => {
      cancelled = true;
    };
  }, [customCustomerId]);

  async function createCustom() {
    const hasLines = customLines.length > 0;
    const grossAmount = hasLines ? customInvoiceLinesTotal(customLines) : Number(customAmount);

    const problems: Record<string, string> = {};
    if (!customCustomerId) problems.customerId = "Pick a customer.";
    if (!grossAmount || grossAmount <= 0) {
      problems[hasLines ? "lines" : "grossAmount"] = hasLines
        ? "Every row is empty. Enter what each shipment is being charged."
        : "Enter the amount being billed.";
    }
    // A schedule describes itself, so the description is only compulsory on the single-line form.
    if (!hasLines && customDescription.trim().length < 3) {
      problems.description = "Say what is being billed.";
    }
    if (Object.keys(problems).length > 0) {
      setCustomErrors(problems);
      return;
    }

    setCustomErrors({});
    setIsWorking(true);
    try {
      const invoice = await apiClient.post<InvoiceDto>("/admin/invoices/custom", {
        customerId: customCustomerId,
        // Omitted when there are rows: the server adds those up itself and would ignore it.
        grossAmount: hasLines ? undefined : grossAmount,
        description: customDescription.trim() || undefined,
        lines: hasLines ? customLines.map(toCustomInvoiceLine) : undefined,
        boxes: customBoxes.length > 0 ? toBoxesPayload(customBoxes) : undefined,
        placeOfSupplyState: customPlaceOfSupply.trim() || undefined,
        // Which columns of the schedule print: all of them unless some were switched off.
        shipment: hasLines && scheduleColumns.length < ALL_SCHEDULE_COLUMNS.length ? { scheduleColumns } : undefined,
      });
      showToast({ variant: "success", title: `Issued ${invoice.invoiceNumber}` });
      setCustomAmount("");
      setCustomDescription("");
      setCustomPlaceOfSupply("");
      setCustomLines([]);
      setScheduleColumns(ALL_SCHEDULE_COLUMNS);
      setCustomBoxes([]);
      setCustomErrors({});
      load();
    } catch (err) {
      // Anything the server blamed on a named field goes under that field. Only what is left —
      // a refusal about the invoice as a whole — is worth a toast.
      const perField = fieldErrors(err);
      setCustomErrors(perField);
      if (Object.keys(perField).length === 0) {
        showToast({
          variant: "error",
          title: errorMessage(err, "Couldn't issue that invoice."),
        });
      }
    } finally {
      setIsWorking(false);
    }
  }

  async function issueMissingCancellations() {
    setIsIssuingMissing(true);
    try {
      const result = await apiClient.post<{ issued: number; failed: number }>(
        "/admin/cancellation-receipts/issue-missing",
        {},
      );
      showToast({
        variant: result.failed ? "error" : "success",
        title: `${result.issued} cancellation receipt${result.issued === 1 ? "" : "s"} issued${
          result.failed ? `, ${result.failed} failed` : ""
        }`,
      });
      load();
    } catch (err) {
      showToast({ variant: "error", title: errorMessage(err, "Couldn't issue the receipts.") });
    } finally {
      setIsIssuingMissing(false);
    }
  }

  async function downloadCancellation(receipt: CancellationReceiptDto) {
    setDownloadingId(receipt.id);
    try {
      const { blob } = await apiClient.getBlob(`/admin/cancellation-receipts/${receipt.id}/pdf`);
      if (blob.size === 0) throw new ApiError(500, "Empty PDF body");
      downloadBlob(blob, `${receipt.receiptNumber.replace(/\//g, "-")}.pdf`);
    } catch (err) {
      showToast({ variant: "error", title: errorMessage(err, "Could not download that receipt.") });
    } finally {
      setDownloadingId(null);
    }
  }

  async function download(invoice: InvoiceDto) {
    setDownloadingId(invoice.id);
    try {
      const { blob } = await apiClient.getBlob(`/admin/invoices/${invoice.id}/pdf`);
      // A zero-byte body still resolves as a Blob, so an empty or truncated file would "download"
      // as a broken PDF with no error anywhere. Refuse it instead.
      if (blob.size === 0) throw new ApiError(500, "Empty PDF body");
      downloadBlob(blob, `${invoice.invoiceNumber.replace(/\//g, "-")}.pdf`);
    } catch (err) {
      // 404 here does not mean "no such invoice" — it is the API saying the invoice exists but
      // its rendered PDF is missing from storage, which is a different problem with a different
      // fix, and telling an admin "could not download" would send them looking in the wrong place.
      showToast({
        title:
          err instanceof ApiError && err.status === 404
            ? `${invoice.invoiceNumber} has no stored PDF file.`
            : "Could not download that invoice.",
        description:
          err instanceof ApiError && err.status === 404
            ? "It was issued but its PDF is missing from the server's storage. Re-issue it, or restore the storage/invoices directory."
            : undefined,
        variant: "error",
      });
    } finally {
      setDownloadingId(null);
    }
  }

  if (isLoading) return <TableSkeleton />;
  if (error) return <ErrorState message={error} onRetry={load} />;

  return (
    <div className="page-enter space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <div className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] text-brand-red">
            <ReceiptIndianRupee className="h-4 w-4" aria-hidden />
            Finance workspace
          </div>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">GST Invoices</h1>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
            Issue compliant tax invoices, keep the tax breakdown clear, and send selected records
            to customers on WhatsApp.
          </p>
        </div>
        <div className="flex items-center gap-3 self-start sm:self-auto">
          <div className="glass-rim flex items-center gap-3 rounded-2xl bg-white/55 px-4 py-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-red-tint text-brand-red">
              <FileText className="h-4 w-4" aria-hidden />
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Issued records</p>
              <p className="text-lg font-semibold tabular-nums text-foreground">{invoiceTotal}</p>
            </div>
          </div>
          <CompanySettingsDialog trigger={<Button variant="secondary" size="sm">Document brand</Button>} />
        </div>
      </div>

      <div className="grid items-start gap-6 2xl:grid-cols-2">
      <div id="panel-gst" className={slot("gst")}>
        <GstInvoiceBuilder customers={customers} onIssued={load} panel={panel("gst")} />
      </div>

      <div id="panel-customs" className={slot("customs")}>
        <CustomsInvoiceBuilder panel={panel("customs")} />
      </div>

      <div id="panel-custom" className={slot("custom")}>
      <Card className="glass-sheen">
        <CardHeader className="flex-row items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-red text-white">
              <ReceiptIndianRupee className="h-4 w-4" aria-hidden />
            </div>
            <div className="min-w-0">
              <CardTitle className="text-foreground">Create a custom invoice</CardTitle>
              <p className="mt-0.5 text-xs text-muted-foreground">For fees or adjustments that do not have an order.</p>
            </div>
          </div>
          <PanelControls title="custom invoice" bodyId="custom-invoice-body" {...panel("custom")} />
        </CardHeader>
        <CardContent id="custom-invoice-body" hidden={collapsed.custom} className="space-y-4">
          <p className="text-sm text-muted-foreground">
            Bill something that has no order behind it: a re-delivery fee, packaging, a
            correction. It takes the next number in the same statutory series and produces the
            same document.
          </p>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1">
              <span className="text-xs font-medium text-muted-foreground">Customer</span>
              {/* Searchable: the list runs to hundreds of accounts, and a native select cannot be
                  typed into — so the only way to tell two people apart was to read every option. */}
              <CustomerPicker
                id="custom-invoice-customer"
                customers={customers}
                value={customCustomerId}
                onChange={(id) => {
                  setCustomCustomerId(id);
                  // Clear this field's own error the moment it is answered, rather than leaving
                  // it red until the next submit.
                  setCustomErrors((prev) => {
                    const next = { ...prev };
                    delete next.customerId;
                    return next;
                  });
                }}
              />
              {customErrors.customerId && (
                <span className="block text-xs text-destructive">{customErrors.customerId}</span>
              )}
            </div>

            <label className="space-y-1">
              <span className="text-xs font-medium text-muted-foreground">
                Amount (₹, including GST)
              </span>
              {/* Tax-inclusive on purpose — it is the figure the customer was quoted, and the
                  taxable value is back-derived from it so the total lands exactly there. */}
              {customLines.length > 0 ? (
                // The schedule owns the total once there are rows. Shown, not editable: two
                // places to type the same number is how an invoice ends up disagreeing with
                // its own line items.
                <p className="glass-field flex h-10 items-center rounded-lg px-3 text-sm font-semibold text-foreground">
                  {rupees(customInvoiceLinesTotal(customLines))}
                  <span className="ml-2 text-xs font-normal text-muted-foreground">
                    from the schedule below
                  </span>
                </p>
              ) : (
                <input
                  type="number"
                  inputMode="decimal"
                  step="0.01"
                  min="0.01"
                  value={customAmount}
                  onChange={(e) => setCustomAmount(e.target.value)}
                  placeholder="0.00"
                  aria-invalid={Boolean(customErrors.grossAmount)}
                  className={`glass-field h-10 w-full rounded-lg px-3 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                    customErrors.grossAmount ? "!border-destructive" : ""
                  }`}
                />
              )}
              {customErrors.grossAmount && (
                <span className="block text-xs text-destructive">{customErrors.grossAmount}</span>
              )}
            </label>
          </div>

          <label className="block space-y-1">
            <span className="text-xs font-medium text-muted-foreground">
              What is being billed
            </span>
            <input
              value={customDescription}
              onChange={(e) => setCustomDescription(e.target.value)}
              placeholder="e.g. Re-delivery attempt: AWB NW-26-000123"
              maxLength={300}
              list="billing-suggestions"
              className="glass-field h-10 w-full rounded-lg px-3 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
            {/* The customer's own recent shipments — AWB, where it went, and what was in it —
                so the line can be picked instead of copied out of another tab from memory. */}
            <datalist id="billing-suggestions">
              {billingSuggestions.flatMap((row) => {
                const awb = row.trackingNumber;
                if (!awb) return [];
                const where = row.destination ? `: ${row.destination}` : "";
                return [
                  <option key={`${row.orderId}-awb`} value={`AWB ${awb}${where}`} />,
                  ...(row.contents
                    ? [
                        <option
                          key={`${row.orderId}-contents`}
                          value={`AWB ${awb}: ${row.contents}`}
                        />,
                      ]
                    : []),
                ];
              })}
            </datalist>
            {customErrors.description ? (
              <span className="block text-xs text-destructive">{customErrors.description}</span>
            ) : (
              <span className="text-xs text-muted-foreground">
                {customLines.length > 0
                  ? "Optional: the schedule below is itemised on the invoice."
                  : "Printed as the invoice's line item."}
              </span>
            )}
          </label>

          {/* The shipment list the office bills from: a row per AWB, with freight, GMR, PSS and
              fuel kept in their own columns. Leave it empty for a single-line invoice. */}
          <div className="space-y-2">
            <span className="text-xs font-medium text-muted-foreground">
              Shipment schedule (optional)
            </span>
            <CustomInvoiceLines
              rows={customLines}
              onChange={setCustomLines}
              columns={scheduleColumns}
              onColumnsChange={setScheduleColumns}
            />
            {customErrors.lines && (
              <span className="block text-xs text-destructive">{customErrors.lines}</span>
            )}
          </div>

          {/* What is being shipped, box by box, the same way the customs invoice takes it. Printed
              on the GST invoice as its contents list; the amount billed stays the one above. */}
          <div className="space-y-2">
            <span className="block text-xs font-medium text-muted-foreground">
              Box details (optional)
            </span>
            {customBoxes.length === 0 ? (
              <button
                type="button"
                onClick={() => setCustomBoxes([emptyBox()])}
                className="inline-flex items-center gap-1.5 rounded-lg border border-dashed border-border px-3 py-2 text-xs font-medium text-muted-foreground transition-colors hover:border-primary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden />
                Add boxes and their contents
              </button>
            ) : (
              <>
                <BoxesEditor
                  idPrefix="gst-box"
                  boxes={customBoxes}
                  onChange={setCustomBoxes}
                  minBoxes={0}
                />
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-primary/5 px-3 py-2 text-sm">
                  <span className="text-muted-foreground">
                    {customBoxes.length} {customBoxes.length === 1 ? "box" : "boxes"} ·{" "}
                    {boxesWeight(customBoxes).toFixed(2)} kg
                  </span>
                  <span className="font-semibold tabular-nums text-foreground">
                    Declared value ₹{inr2(boxesValue(customBoxes))}
                  </span>
                </div>
                <span className="block text-xs text-muted-foreground">
                  Printed on the invoice as the shipment contents. The declared value is for
                  reference and is not added to the amount billed.
                </span>
              </>
            )}
          </div>

          <label className="block space-y-1">
            <span className="text-xs font-medium text-muted-foreground">
              Place of supply (optional)
            </span>
            <input
              value={customPlaceOfSupply}
              onChange={(e) => setCustomPlaceOfSupply(e.target.value)}
              placeholder="Leave blank for an intra-state supply"
              className="glass-field h-10 w-full rounded-lg px-3 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
            <span className="text-xs text-muted-foreground">
              Naming another state is what makes this charge IGST instead of CGST+SGST.
            </span>
          </label>

          <Button className="w-full sm:w-auto" onClick={createCustom} disabled={isWorking}>
            <ReceiptIndianRupee className="mr-2 h-4 w-4" aria-hidden />
            Issue custom invoice
          </Button>
        </CardContent>
      </Card>
      </div>
      </div>

      <Card className="overflow-hidden">
        <CardHeader className="flex-row items-center justify-between space-y-0">
          <div>
            <CardTitle className="text-foreground">Issued invoices</CardTitle>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Download a clean PDF or send the selected invoices.
              {query
                ? ` ${invoiceTotal} found${period && !rangeProblem ? " in this period" : ""}.`
                : period && !rangeProblem
                  ? ` ${invoiceTotal} in this period.`
                  : ""}
            </p>
          </div>
          <Button
            onClick={sendSelected}
            disabled={isWorking || !selectedInvoiceIds.length}
            variant="secondary"
          >
            <MessageCircle className="h-4 w-4" aria-hidden />
            Send{selectedInvoiceIds.length ? ` ${selectedInvoiceIds.length}` : ""} on WhatsApp
          </Button>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="max-w-md">
            <label htmlFor="invoice-search" className="sr-only">
              Search invoices
            </label>
            <SearchInput
              id="invoice-search"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Invoice no., name, phone, GSTIN or tracking no."
              autoComplete="off"
              spellCheck={false}
            />
          </div>

          {/* Every invoice, one financial year, or any dates. */}
          <div className="flex flex-wrap items-end gap-3">
            <div className="space-y-1">
              <span className="block text-xs font-medium text-muted-foreground">Show</span>
              <SegmentedControl
                ariaLabel="Invoices to show"
                value={range}
                onChange={(v) => {
                  setRange(v);
                  setPage(1);
                }}
                options={[
                  { value: "all", label: "All" },
                  { value: "year", label: "Financial year" },
                  { value: "custom", label: "Custom dates" },
                ]}
              />
            </div>
            {range === "year" && (
              <div className="w-44 space-y-1">
                <label htmlFor="invoice-fy" className="block text-xs font-medium text-muted-foreground">
                  Financial year
                </label>
                <NativeSelect
                  id="invoice-fy"
                  value={yearValue}
                  onChange={(e) => {
                    setYearValue(e.target.value);
                    setPage(1);
                  }}
                >
                  {years.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </NativeSelect>
              </div>
            )}
            {range === "custom" && (
              <>
                <div className="w-44 space-y-1">
                  <label htmlFor="invoice-from" className="block text-xs font-medium text-muted-foreground">
                    From
                  </label>
                  <DateField
                    id="invoice-from"
                    title="Invoices from"
                    value={customFrom}
                    onChange={(v) => {
                      setCustomFrom(v);
                      setPage(1);
                    }}
                  />
                </div>
                <div className="w-44 space-y-1">
                  <label htmlFor="invoice-to" className="block text-xs font-medium text-muted-foreground">
                    To
                  </label>
                  <DateField
                    id="invoice-to"
                    title="Invoices to"
                    value={customTo}
                    error={Boolean(rangeProblem)}
                    onChange={(v) => {
                      setCustomTo(v);
                      setPage(1);
                    }}
                  />
                </div>
                {rangeProblem && <p className="pb-2 text-xs text-danger">{rangeProblem}</p>}
              </>
            )}
          </div>

          {listError ? (
            <ErrorState message={listError} onRetry={() => setListAttempt((n) => n + 1)} />
          ) : isListLoading && invoices.length === 0 ? (
            <TableSkeleton />
          ) : invoices.length === 0 ? (
            <EmptyState
              title={query ? `No invoices match “${query}”` : period ? "No invoices in this period" : "No invoices yet"}
              description={
                query
                  ? "Check the spelling, or search by invoice number, the name or phone billed, a GSTIN or a tracking number."
                  : period
                    ? "Pick another year or other dates."
                    : "Invoices appear here as orders are paid or you issue them above."
              }
            />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-10" />
                  <TableHead>Invoice</TableHead>
                  <TableHead>Customer</TableHead>
                  <TableHead>Date</TableHead>
                  <TableHead>Place of supply</TableHead>
                  <TableHead className="text-right">Taxable</TableHead>
                  <TableHead className="text-right">Tax</TableHead>
                  <TableHead className="text-right">Total</TableHead>
                  <TableHead>Sent</TableHead>
                  <TableHead className="w-10" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {invoices.map((inv) => (
                  <TableRow
                    key={inv.id}
                    className={inv.status === "CANCELLED" ? "opacity-50" : undefined}
                  >
                    <TableCell>
                      <input
                        type="checkbox"
                        aria-label={`Select ${inv.invoiceNumber}`}
                        // A cancelled invoice must never be sendable.
                        disabled={inv.status === "CANCELLED"}
                        checked={selectedInvoiceIds.includes(inv.id)}
                        onChange={() =>
                          setSelectedInvoiceIds((prev) => toggle(prev, inv.id))
                        }
                      />
                    </TableCell>
                    <TableCell>
                      <p className="font-mono text-xs font-semibold text-foreground">{inv.invoiceNumber}</p>
                      {inv.customLineDescription && <p className="mt-1 max-w-48 truncate text-xs text-muted-foreground">{inv.customLineDescription}</p>}
                      {/* text-danger — `destructive` is not a token this app defines, so this
                          label was rendering in the default ink with no colour at all. */}
                      {inv.status === "CANCELLED" && (
                        <span className="ml-2 text-xs font-medium text-danger">CANCELLED</span>
                      )}
                    </TableCell>
                    <TableCell className="font-medium">
                      {inv.customer?.name ?? inv.recipientName}
                      {/* The customer was force-deleted; the invoice is kept as a tax record. A
                          builder invoice billed to typed details never had an account. */}
                      {!inv.customerId && !inv.billedWithoutAccount && (
                        <Badge variant="neutral" className="ml-2">
                          Account deleted
                        </Badge>
                      )}
                    </TableCell>
                    <TableCell className="whitespace-nowrap">{new Date(inv.invoiceDate).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })}</TableCell>
                    <TableCell>
                      {inv.placeOfSupplyState}
                      <span className="ml-1 text-xs text-muted-foreground">
                        {/* Which tax applied is not obvious from the total, and it is the thing
                            most likely to be queried later. */}
                        {inv.igstAmount > 0 ? "IGST" : "CGST+SGST"}
                      </span>
                    </TableCell>
                    <TableCell className="text-right">{money(inv.taxableValue)}</TableCell>
                    <TableCell className="text-right">{money(inv.totalTax)}</TableCell>
                    <TableCell className="text-right font-semibold tabular-nums">
                      {money(inv.totalAmount)}
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {inv.sentAt ? new Date(inv.sentAt).toLocaleDateString() : "—"}
                    </TableCell>
                    <TableCell>
                      <button
                        type="button"
                        onClick={() => download(inv)}
                        disabled={downloadingId === inv.id}
                        aria-label={`Download ${inv.invoiceNumber}`}
                        className="glass-interactive inline-flex h-8 w-8 items-center justify-center rounded-full text-muted-foreground hover:text-foreground disabled:opacity-50"
                      >
                        {downloadingId === inv.id ? (
                          <Spinner size="sm" />
                        ) : (
                          <Download className="h-4 w-4" aria-hidden />
                        )}
                      </button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
          <Pagination page={page} pageSize={PAGE_SIZE} total={invoiceTotal} onPageChange={setPage} />
        </CardContent>
      </Card>

      <Card className="overflow-hidden">
        <CardHeader className="flex-row items-center justify-between gap-3 space-y-0">
          <div>
            <CardTitle className="text-foreground">Cancellation receipts</CardTitle>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Issued when an order is cancelled: what was paid, the cancellation fee, and what goes
              back to the customer. The fee itself is on its own GST invoice above.
            </p>
          </div>
          {cancellations.missingCount > 0 && (
            <Button
              variant="secondary"
              onClick={issueMissingCancellations}
              isLoading={isIssuingMissing}
              disabled={isIssuingMissing}
            >
              <FileX2 className="h-4 w-4" aria-hidden />
              Issue {cancellations.missingCount} missing
            </Button>
          )}
        </CardHeader>
        <CardContent>
          {cancellations.items.length === 0 ? (
            <EmptyState
              title="No cancellation receipts yet"
              description={
                cancellations.missingCount > 0
                  ? `${cancellations.missingCount} cancelled ${
                      cancellations.missingCount === 1 ? "order has" : "orders have"
                    } no receipt yet. Issue them with the button above.`
                  : "One is issued each time an order is cancelled."
              }
            />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Receipt</TableHead>
                  <TableHead>Customer</TableHead>
                  <TableHead>Cancelled</TableHead>
                  <TableHead className="text-right">Paid</TableHead>
                  <TableHead className="text-right">Fee</TableHead>
                  <TableHead className="text-right">Settlement</TableHead>
                  <TableHead>Fee invoice</TableHead>
                  <TableHead className="w-10" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {cancellations.items.map((rc) => (
                  <TableRow key={rc.id}>
                    <TableCell>
                      <p className="font-mono text-xs font-semibold text-foreground">{rc.receiptNumber}</p>
                      <p className="mt-0.5 font-mono text-[11px] text-muted-foreground">{rc.orderReference}</p>
                    </TableCell>
                    <TableCell className="font-medium">{rc.customer?.name ?? "—"}</TableCell>
                    <TableCell className="whitespace-nowrap">
                      {new Date(rc.cancelledAt).toLocaleDateString("en-IN", {
                        day: "2-digit",
                        month: "short",
                        year: "numeric",
                      })}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{money(rc.paidAmount)}</TableCell>
                    <TableCell className="text-right tabular-nums">{money(rc.cancellationFee)}</TableCell>
                    <TableCell className="whitespace-nowrap text-right tabular-nums">
                      {rc.refundDue > 0 ? (
                        <>
                          <span className="text-xs text-muted-foreground">Refund </span>
                          <span className="font-semibold">{money(rc.refundDue)}</span>
                        </>
                      ) : rc.balanceDue > 0 ? (
                        <>
                          <span className="text-xs text-muted-foreground">Owes </span>
                          <span className="font-semibold">{money(rc.balanceDue)}</span>
                        </>
                      ) : (
                        <span className="text-xs text-muted-foreground">Settled</span>
                      )}
                    </TableCell>
                    <TableCell className="font-mono text-xs">{rc.feeInvoiceNumber ?? "—"}</TableCell>
                    <TableCell>
                      <button
                        type="button"
                        onClick={() => downloadCancellation(rc)}
                        disabled={downloadingId === rc.id}
                        aria-label={`Download ${rc.receiptNumber}`}
                        className="glass-interactive inline-flex h-8 w-8 items-center justify-center rounded-full text-muted-foreground hover:text-foreground disabled:opacity-50"
                      >
                        {downloadingId === rc.id ? (
                          <Spinner size="sm" />
                        ) : (
                          <Download className="h-4 w-4" aria-hidden />
                        )}
                      </button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
