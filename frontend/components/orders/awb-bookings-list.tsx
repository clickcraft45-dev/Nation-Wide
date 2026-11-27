"use client";

import { useState } from "react";
import Link from "next/link";
import { Download, Printer, RefreshCw } from "lucide-react";
import type { AwbBookingDto } from "@nationwide/shared-types";
import { apiClient, errorMessage } from "@/lib/api-client";
import { useToast } from "@/components/ui/toast";
import { cn } from "@/lib/utils/cn";

const STATUS: Record<AwbBookingDto["status"], { label: string; className: string }> = {
  SUCCESS: { label: "Booked", className: "bg-success-bg text-success" },
  FAILED: { label: "Refused", className: "bg-danger-bg text-danger" },
  UNKNOWN: { label: "No answer", className: "bg-warning-bg text-warning" },
};

const DOC_LABELS: Record<string, string> = {
  label: "AWB label",
  performa: "Proforma",
  boxLabel: "Box label",
  carrierLabel: "Carrier label",
};

const ACTION =
  "inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-border px-3 text-xs font-medium text-foreground hover:bg-muted active:bg-muted/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50";

/**
 * Every AWB booking attempt for an order, newest first, with the documents the provider sent.
 * A booked AWB can be printed on our own NationWide label, or its documents fetched again from
 * the provider's printawb, which books nothing.
 */
export function AwbBookingsList({ bookings: given }: { bookings: AwbBookingDto[] }) {
  const { showToast } = useToast();
  const [downloading, setDownloading] = useState<string | null>(null);
  const [fetching, setFetching] = useState<string | null>(null);
  // Bookings refreshed by a provider print, laid over the list the page passed in.
  const [refreshed, setRefreshed] = useState<Record<string, AwbBookingDto>>({});
  const bookings = given.map((b) => refreshed[b.id] ?? b);

  async function fetchPrint(booking: AwbBookingDto) {
    setFetching(booking.id);
    try {
      const updated = await apiClient.post<AwbBookingDto>(`/admin/awb/bookings/${booking.id}/reprint`, {});
      setRefreshed((cur) => ({ ...cur, [updated.id]: updated }));
      showToast({ variant: "success", title: `Got ${booking.providerName}'s documents for AWB ${booking.awbNo}.` });
    } catch (err) {
      showToast({ variant: "error", title: errorMessage(err, "Couldn't get the provider's print.") });
    } finally {
      setFetching(null);
    }
  }

  async function download(booking: AwbBookingDto, kind: string) {
    const key = `${booking.id}:${kind}`;
    setDownloading(key);
    try {
      const { blob } = await apiClient.getBlob(`/admin/awb/bookings/${booking.id}/${kind}`);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${DOC_LABELS[kind] ?? kind}-${booking.awbNo ?? booking.customerRefNo}.pdf`.replace(/\s+/g, "-");
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (err) {
      showToast({ variant: "error", title: errorMessage(err, "Couldn't download it.") });
    } finally {
      setDownloading(null);
    }
  }

  return (
    <section aria-label="AWB bookings" className="rounded-xl border border-border">
      <h3 className="border-b border-border px-4 py-2.5 text-sm font-semibold text-foreground">AWB bookings</h3>
      <ul className="divide-y divide-border">
        {bookings.map((b) => {
          const status = STATUS[b.status];
          return (
            <li key={b.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 text-sm">
              <span className={cn("rounded-full px-2.5 py-0.5 text-xs font-medium", status.className)}>{status.label}</span>
              <span className="font-medium text-foreground">{b.providerName}</span>
              {b.awbNo && <span className="font-mono text-foreground">{b.awbNo}</span>}
              <span className="text-muted-foreground">
                ref <span className="font-mono">{b.customerRefNo}</span>
              </span>
              <span className="text-muted-foreground">
                <time dateTime={b.createdAt}>
                  {new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).format(new Date(b.createdAt))}
                </time>
                {b.createdByName ? ` by ${b.createdByName}` : ""}
              </span>
              {b.status === "SUCCESS" && (
                <span className="text-xs text-muted-foreground">
                  {b.mappedToShipment ? "On the order for tracking" : "Not on the order yet: map it under Shipments"}
                </span>
              )}
              {(b.documents.length > 0 || (b.status === "SUCCESS" && b.awbNo)) && (
                <span className="ml-auto flex flex-wrap gap-2">
                  {b.status === "SUCCESS" && b.awbNo && (
                    <>
                      <Link
                        href={`/admin/awb-label/${b.id}`}
                        target="_blank"
                        rel="noopener"
                        className={cn(ACTION, "border-foreground")}
                      >
                        <Printer className="h-3.5 w-3.5" aria-hidden />
                        Print NW label
                      </Link>
                      <button
                        type="button"
                        onClick={() => fetchPrint(b)}
                        disabled={fetching === b.id}
                        aria-busy={fetching === b.id}
                        title={`Fetch the label and proforma again from ${b.providerName}`}
                        className={ACTION}
                      >
                        <RefreshCw className={cn("h-3.5 w-3.5", fetching === b.id && "motion-safe:animate-spin")} aria-hidden />
                        {fetching === b.id ? "Fetching…" : `${b.providerName} print`}
                      </button>
                    </>
                  )}
                  {b.documents.map((kind) => (
                    <button
                      key={kind}
                      type="button"
                      onClick={() => download(b, kind)}
                      disabled={downloading === `${b.id}:${kind}`}
                      aria-busy={downloading === `${b.id}:${kind}`}
                      className={ACTION}
                    >
                      <Download className="h-3.5 w-3.5" aria-hidden />
                      {DOC_LABELS[kind] ?? kind}
                    </button>
                  ))}
                </span>
              )}
              {b.message && b.status !== "SUCCESS" && <p className="w-full text-sm text-muted-foreground">{b.message}</p>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
