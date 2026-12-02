"use client";

import { useEffect, useMemo, useState } from "react";
import { CreditCard } from "lucide-react";
import type { OrderDto } from "@nationwide/shared-types";
import { apiClient, errorMessage } from "@/lib/api-client";
import { SearchInput } from "@/components/ui/search-input";
import { SegmentedControl } from "@/components/ui/segmented-control";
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
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { PaymentStatusBadge } from "@/components/ui/status-badge";
import {
  MarkPaidDialog,
  type MarkPaidDetails,
} from "@/components/payments/mark-paid-dialog";
import { DueDialog } from "@/components/payments/due-dialog";
import { RefundDialog } from "@/components/payments/refund-dialog";
import { OnlinePaymentsReview } from "@/components/payments/online-payments-review";
import { UpiSettingsCard } from "@/components/payments/upi-settings-card";
import { NativeSelect } from "@/components/ui/select";
import { DateField } from "@/components/ui/date-field";
import { compressImage } from "@/lib/utils/compress-image";
import {
  describeOrderPayment,
  matchesMethod,
  type MethodFilter,
} from "@/components/payments/payment-method-label";

const METHOD_FILTERS: { value: MethodFilter; label: string }[] = [
  { value: "", label: "All methods" },
  { value: "CASH", label: "Cash" },
  { value: "UPI", label: "UPI" },
  { value: "BANK_TRANSFER", label: "Bank transfer" },
  { value: "RAZORPAY", label: "Online" },
  { value: "SPLIT", label: "Split payments" },
];

/** The calendar day (India time) a payment landed on, as YYYY-MM-DD. */
const paidDay = (iso: string) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(
    new Date(iso),
  );

// The four states a payment can be in, as one row of choices rather than a dropdown: there are
// only ever these five options, and the count of each is what an admin is scanning for.
type StatusFilter = "" | "PENDING" | "PAID" | "FAILED" | "REFUNDED";

const STATUS_TABS: { value: StatusFilter; label: string }[] = [
  { value: "", label: "All" },
  { value: "PENDING", label: "Pending" },
  { value: "PAID", label: "Paid" },
  { value: "FAILED", label: "Failed" },
  { value: "REFUNDED", label: "Refunded" },
];

const inr = (n: number) =>
  `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

/** Today in India as YYYY-MM-DD: an order is overdue once its due day is before this. */
const todayIST = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(
    new Date(),
  );

const isOverdue = (o: OrderDto) =>
  o.paymentStatus === "PENDING" &&
  o.status !== "CANCELLED" &&
  Boolean(o.dueDate) &&
  (o.dueDate as string).slice(0, 10) < todayIST();

const formatDueDate = (iso: string) =>
  new Intl.DateTimeFormat("en-IN", {
    dateStyle: "medium",
    timeZone: "UTC",
  }).format(new Date(iso));

export default function AdminPaymentsPage() {
  const [orders, setOrders] = useState<OrderDto[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("");
  // How the money came in, and when: for counting the day's cash, or finding a UPI payment.
  const [methodFilter, setMethodFilter] = useState<MethodFilter>("");
  const [paidFrom, setPaidFrom] = useState("");
  const [paidTo, setPaidTo] = useState("");
  const { showToast } = useToast();

  function load() {
    setIsLoading(true);
    setError(null);
    // Just the orders: each one already carries its customer's name (that is what customerName
    // on OrderDto is for), so the whole customer table used to be downloaded alongside to build
    // an id -> name map that the server had already built.
    apiClient
      .get<OrderDto[]>("/orders")
      .then(setOrders)
      .catch((err) => {
        setError(errorMessage(err, "Failed to load payments."));
      })
      .finally(() => setIsLoading(false));
  }

  useEffect(() => {
    // Fetching on mount is a one-shot lookup, not a subscription to external state.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, []);

  const filtered = useMemo(() => {
    let result = orders;
    if (statusFilter)
      result = result.filter((o) => o.paymentStatus === statusFilter);
    if (methodFilter)
      result = result.filter((o) => o.paidAt && matchesMethod(o, methodFilter));
    if (paidFrom || paidTo) {
      result = result.filter((o) => {
        if (!o.paidAt) return false;
        const day = paidDay(o.paidAt);
        return (!paidFrom || day >= paidFrom) && (!paidTo || day <= paidTo);
      });
    }
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      result = result.filter(
        (o) =>
          o.id.toLowerCase().includes(q) ||
          (o.customerName ?? "").toLowerCase().includes(q),
      );
    }
    return result;
  }, [orders, search, statusFilter, methodFilter, paidFrom, paidTo]);

  // The money in the rows shown, so a filtered view (today's cash, say) is also its total.
  const filteredTotal = useMemo(
    () =>
      filtered.reduce((sum, o) => {
        if (o.paidAmount == null) return sum;
        if (
          methodFilter &&
          methodFilter !== "SPLIT" &&
          o.paymentSplits &&
          o.paymentSplits.length > 1
        ) {
          return (
            sum +
            o.paymentSplits
              .filter((p) => p.method === methodFilter)
              .reduce((s, p) => s + p.amount, 0)
          );
        }
        return sum + o.paidAmount;
      }, 0),
    [filtered, methodFilter],
  );
  // What is outstanding across every pending order, whatever filter is showing.
  const pendingSummary = useMemo(() => {
    const owing = orders.filter(
      (o) =>
        o.paymentStatus === "PENDING" &&
        o.status !== "CANCELLED" &&
        (o.dueAmount ?? 0) > 0,
    );
    const overdue = owing.filter(isOverdue);
    const sum = (list: OrderDto[]) =>
      list.reduce((t, o) => t + (o.dueAmount ?? 0), 0);
    return {
      count: owing.length,
      total: sum(owing),
      overdueCount: overdue.length,
      overdueTotal: sum(overdue),
    };
  }, [orders]);
  const anyFilter = Boolean(
    statusFilter || methodFilter || paidFrom || paidTo || search.trim(),
  );

  async function markPaid(id: string, details: MarkPaidDetails) {
    try {
      await apiClient.patch(`/admin/orders/${id}/payment`, {
        paymentStatus: "PAID",
        paymentMethod: details.method,
        paidAmount: details.amount,
        payments: details.payments,
        paymentPayerName: details.payerName,
        paymentNote: details.note,
        couponCode: details.couponCode,
      });
      if (details.proofFile) {
        // After the payment is saved and reported on its own: a failed upload should cost the
        // photo, not the payment that was just recorded.
        const form = new FormData();
        form.append("file", await compressImage(details.proofFile));
        try {
          await apiClient.postForm(`/admin/orders/${id}/payment-proof`, form);
        } catch (err) {
          showToast({
            variant: "error",
            title: errorMessage(err, "The payment was saved, but the photo did not upload."),
          });
        }
      }
      showToast({ variant: "success", title: "Payment marked as paid" });
      load();
    } catch (err) {
      showToast({
        variant: "error",
        title: errorMessage(err, "Couldn't update payment."),
      });
    }
  }

  /** Opens the proof-of-payment photo through a short-lived link. */
  async function openProof(id: string) {
    // Opened first so a popup blocker treats it as the admin's own click.
    const tab = window.open("", "_blank");
    try {
      const { url } = await apiClient.get<{ url: string }>(`/admin/orders/${id}/payment-proof`);
      if (tab) tab.location.href = url;
    } catch (err) {
      tab?.close();
      showToast({ variant: "error", title: errorMessage(err, "Could not open the photo.") });
    }
  }

  async function saveDue(
    id: string,
    due: { dueDate: string | null },
  ) {
    try {
      await apiClient.patch(`/admin/orders/${id}/due`, due);
      showToast({ variant: "success", title: "Due saved" });
      load();
    } catch (err) {
      showToast({
        variant: "error",
        title: errorMessage(err, "Could not save the due."),
      });
    }
  }

  async function markRefunded(id: string, amount: number, note?: string) {
    try {
      await apiClient.patch(`/admin/orders/${id}/payment`, {
        paymentStatus: "REFUNDED",
        refundedAmount: amount,
        refundNote: note,
      });
      showToast({ variant: "success", title: "Refund recorded" });
      load();
    } catch (err) {
      showToast({
        variant: "error",
        title: errorMessage(err, "Couldn't record the refund."),
      });
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-foreground">Payments</h1>
        <p className="text-sm text-muted-foreground">
          Payment status per order. UPI payments made from the customer portal
          wait here for you to confirm against the bank. Everything else is
          marked received manually.
        </p>
      </div>

      <UpiSettingsCard />

      <OnlinePaymentsReview onChanged={load} />

      {pendingSummary.count > 0 && (
        <div className="grid gap-3 sm:grid-cols-2">
          <button
            type="button"
            onClick={() => setStatusFilter("PENDING")}
            className="rounded-xl border border-border bg-card p-4 text-left transition-colors hover:border-foreground/30 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
          >
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
              Total due
            </p>
            <p className="mt-1 text-2xl font-semibold tabular-nums text-foreground">
              {inr(pendingSummary.total)}
            </p>
            <p className="text-sm text-muted-foreground">
              across {pendingSummary.count} pending{" "}
              {pendingSummary.count === 1 ? "order" : "orders"}
            </p>
          </button>
          <div className="rounded-xl border border-border bg-card p-4">
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
              Overdue
            </p>
            <p
              className={`mt-1 text-2xl font-semibold tabular-nums ${pendingSummary.overdueCount ? "text-danger" : "text-foreground"}`}
            >
              {inr(pendingSummary.overdueTotal)}
            </p>
            <p className="text-sm text-muted-foreground">
              {pendingSummary.overdueCount} past the due date
            </p>
          </div>
        </div>
      )}

      <div className="flex flex-col gap-3 sm:flex-row">
        <div className="sm:w-72">
          <SearchInput
            placeholder="Search by order or customer…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Search payments"
          />
        </div>
        <div className="sm:flex-1">
          <SegmentedControl
            ariaLabel="Filter by status"
            value={statusFilter}
            onChange={setStatusFilter}
            options={STATUS_TABS}
          />
        </div>
      </div>

      <div className="flex flex-wrap items-end gap-3">
        <div className="w-48 space-y-1">
          <label
            htmlFor="payments-method"
            className="block text-xs font-medium text-muted-foreground"
          >
            Method
          </label>
          <NativeSelect
            id="payments-method"
            value={methodFilter}
            onChange={(e) => setMethodFilter(e.target.value as MethodFilter)}
          >
            {METHOD_FILTERS.map((m) => (
              <option key={m.value} value={m.value}>
                {m.label}
              </option>
            ))}
          </NativeSelect>
        </div>
        <div className="w-44 space-y-1">
          <label
            htmlFor="payments-from"
            className="block text-xs font-medium text-muted-foreground"
          >
            Paid from
          </label>
          <DateField
            id="payments-from"
            title="Paid from"
            value={paidFrom}
            onChange={setPaidFrom}
            clearable
          />
        </div>
        <div className="w-44 space-y-1">
          <label
            htmlFor="payments-to"
            className="block text-xs font-medium text-muted-foreground"
          >
            Paid to
          </label>
          <DateField
            id="payments-to"
            title="Paid to"
            value={paidTo}
            onChange={setPaidTo}
            clearable
          />
        </div>
        {anyFilter && (
          <p className="pb-2 text-sm text-muted-foreground">
            {filtered.length} {filtered.length === 1 ? "payment" : "payments"} ·{" "}
            <span className="font-semibold tabular-nums text-foreground">
              ₹
              {filteredTotal.toLocaleString("en-IN", {
                maximumFractionDigits: 2,
              })}
            </span>
            {methodFilter && methodFilter !== "SPLIT"
              ? " by this method"
              : " collected"}
          </p>
        )}
        {(methodFilter || paidFrom || paidTo) && (
          <Button
            variant="secondary"
            size="sm"
            className="mb-1"
            onClick={() => {
              setMethodFilter("");
              setPaidFrom("");
              setPaidTo("");
            }}
          >
            Clear filters
          </Button>
        )}
      </div>

      {isLoading && <TableSkeleton columns={9} />}

      {!isLoading && error && <ErrorState message={error} onRetry={load} />}

      {!isLoading && !error && filtered.length === 0 && (
        <EmptyState
          icon={<CreditCard className="h-8 w-8" aria-hidden />}
          title="No payments found"
        />
      )}

      {!isLoading && !error && filtered.length > 0 && (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Order</TableHead>
              <TableHead>Customer</TableHead>
              <TableHead>Amount</TableHead>
              <TableHead>Due</TableHead>
              <TableHead>Due date</TableHead>
              <TableHead>Refunded</TableHead>
              <TableHead>Method</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Settlement</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filtered.map((o) => {
              return (
                <TableRow key={o.id} href={`/admin/orders/${o.id}`}>
                  <TableCell className="font-mono text-xs">
                    {o.shipments[0]?.internalTrackingNumber ?? o.id.slice(0, 8)}
                  </TableCell>
                  <TableCell>{o.customerName ?? "Unknown"}</TableCell>
                  <TableCell>
                    {o.paidAmount != null
                      ? `₹${o.paidAmount.toLocaleString("en-IN")}`
                      : "—"}
                  </TableCell>
                  <TableCell>
                    {o.paymentStatus === "PENDING" && o.dueAmount ? (
                      <span className="font-semibold tabular-nums">
                        {inr(o.dueAmount)}
                      </span>
                    ) : (
                      "—"
                    )}
                  </TableCell>
                  <TableCell>
                    {o.paymentStatus === "PENDING" && o.dueDate ? (
                      <span className="inline-flex flex-wrap items-center gap-2">
                        {formatDueDate(o.dueDate)}
                        {isOverdue(o) && (
                          <span className="rounded-full bg-danger/10 px-2 py-0.5 text-xs font-semibold text-danger">
                            Overdue
                          </span>
                        )}
                      </span>
                    ) : (
                      "—"
                    )}
                  </TableCell>
                  <TableCell>
                    {o.refundedAmount != null
                      ? `₹${o.refundedAmount.toLocaleString("en-IN")}`
                      : "—"}
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {describeOrderPayment(o)}
                    {o.hasPaymentProof && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          void openProof(o.id);
                        }}
                        className="mt-0.5 block text-xs font-medium text-foreground underline underline-offset-2 hover:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        View photo
                      </button>
                    )}
                  </TableCell>
                  <TableCell>
                    <PaymentStatusBadge status={o.paymentStatus} />
                  </TableCell>
                  <TableCell>
                    {o.paymentStatus === "PAID" ? (
                      // Refunding is only meaningful against money that actually came in.
                      <RefundDialog
                        order={o}
                        onConfirm={(amount, note) =>
                          markRefunded(o.id, amount, note)
                        }
                        trigger={
                          <Button variant="secondary" size="sm">
                            Refund
                          </Button>
                        }
                      />
                    ) : o.paymentStatus === "REFUNDED" ? (
                      <span className="text-xs text-muted-foreground">
                        {o.refundedAt
                          ? new Date(o.refundedAt).toLocaleDateString()
                          : "Refunded"}
                      </span>
                    ) : (
                      <div className="flex flex-wrap gap-2">
                        {o.status !== "CANCELLED" && (
                          <DueDialog
                            order={o}
                            onConfirm={(due) => saveDue(o.id, due)}
                            trigger={
                              <Button variant="secondary" size="sm">
                                Set due
                              </Button>
                            }
                          />
                        )}
                        <MarkPaidDialog
                          order={o}
                          onConfirm={(details) => markPaid(o.id, details)}
                          trigger={
                            <Button variant="secondary" size="sm">
                              Mark Paid
                            </Button>
                          }
                        />
                      </div>
                    )}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}
    </div>
  );
}
