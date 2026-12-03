"use client";

import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, Copy, ExternalLink } from "lucide-react";
import { isHttpUrl, type TrackingBatchItemDto } from "@nationwide/shared-types";
import { ErrorState } from "@/components/ui/page-state";
import { TrackingStatusBadge } from "@/components/ui/status-badge";
import { cn } from "@/lib/utils/cn";
import { formatScanTime } from "@/lib/utils/format-date-time";
import { TrackingTimeline } from "./TrackingTimeline";

/**
 * What a tracking search found. One number: its full timeline, as it always was. Several: one
 * row per number in the order they were entered, each opening to the same full timeline, with the
 * numbers that were not found kept in the list so the sender can see which line to fix.
 */
export function TrackingResults({ items }: { items: TrackingBatchItemDto[] }) {
  const [open, setOpen] = useState<string | null>(null);

  if (items.length === 1) {
    const [item] = items;
    const redirectUrl = trackingLink(item.result?.redirectUrl);
    if (redirectUrl)
      return (
        <div className="glass w-full max-w-xl rounded-2xl p-5 sm:p-6">
          <CarrierHandoff url={redirectUrl} number={item.result?.redirectTrackingNumber ?? null} />
        </div>
      );
    if (item.result) return <TrackingTimeline result={item.result} />;
    return (
      <ErrorState
        message={
          item.error === "NOT_FOUND"
            ? "We couldn't find a shipment with that tracking ID."
            : "Temporarily unable to fetch live status. Please try again shortly."
        }
      />
    );
  }

  const found = items.filter((i) => i.result).length;
  const missing = items.length - found;

  return (
    <div className="w-full max-w-xl space-y-3">
      <p className="text-sm text-muted-foreground" role="status">
        {found} of {items.length} found
        {missing > 0 && ` · ${missing} need${missing === 1 ? "s" : ""} checking`}
      </p>
      <ul className="space-y-2">
        {items.map((item) => {
          const result = item.result;
          const isOpen = open === item.reference;
          const newest = result?.events[result.events.length - 1];
          const panelId = `tracking-row-${item.reference}`;
          const redirectUrl = trackingLink(result?.redirectUrl);
          const subtitle = redirectUrl
            ? "Track it on the carrier's site"
            : [newest?.location, newest ? formatScanTime(newest.eventTime, newest.localClock) : null]
                .filter(Boolean)
                .join(" · ") || "No scans yet";
          return (
            <li key={item.reference} className="glass overflow-hidden rounded-2xl">
              {result ? (
                <button
                  type="button"
                  aria-expanded={isOpen}
                  aria-controls={panelId}
                  onClick={() => setOpen(isOpen ? null : item.reference)}
                  className="flex min-h-14 w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-white/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring active:bg-muted/60"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-mono text-sm text-foreground">
                      {result.internalTrackingNumber}
                    </span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {subtitle}
                    </span>
                  </span>
                  <TrackingStatusBadge status={result.currentStatus} />
                  <ChevronDown
                    className={cn(
                      "h-4 w-4 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none",
                      isOpen && "rotate-180",
                    )}
                    aria-hidden
                  />
                </button>
              ) : (
                <div className="flex min-h-14 items-center gap-3 px-4 py-3">
                  <span className="min-w-0 flex-1 truncate font-mono text-sm text-foreground">
                    {item.reference}
                  </span>
                  <span className="shrink-0 text-xs font-medium text-warning">
                    {item.error === "NOT_FOUND" ? "Not found, check the number" : "Couldn't load, try again"}
                  </span>
                </div>
              )}
              {result && isOpen && (
                <div id={panelId} className="border-t border-(--glass-edge) p-3 sm:p-4">
                  {redirectUrl ? (
                    <CarrierHandoff url={redirectUrl} number={result.redirectTrackingNumber ?? null} />
                  ) : (
                    <TrackingTimeline result={result} />
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** The "Others" carrier link to send the visitor to, when it is a safe http(s) address. */
function trackingLink(url: string | null | undefined): string | null {
  return url && isHttpUrl(url) ? url : null;
}

/**
 * A parcel carried by a partner we have no live feed from: its own tracking page has the scans.
 * That page asks for its own number, so the visitor copies it here first, then taps through.
 * Tapping the link copies the number too, in case they skipped the first step.
 */
function CarrierHandoff({ url, number }: { url: string; number: string | null }) {
  const [copied, setCopied] = useState<"yes" | "failed" | null>(null);
  const numberRef = useRef<HTMLSpanElement>(null);
  const resetRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (resetRef.current) clearTimeout(resetRef.current);
  }, []);

  async function copy(): Promise<void> {
    if (!number) return;
    try {
      await navigator.clipboard.writeText(number);
      setCopied("yes");
    } catch {
      // No clipboard (an old browser, or a page not served over https): select the number so a
      // long-press or Ctrl+C copies it.
      const el = numberRef.current;
      const selection = window.getSelection();
      if (el && selection) {
        const range = document.createRange();
        range.selectNodeContents(el);
        selection.removeAllRanges();
        selection.addRange(range);
      }
      setCopied("failed");
    }
    if (resetRef.current) clearTimeout(resetRef.current);
    resetRef.current = setTimeout(() => setCopied(null), 4000);
  }

  return (
    <div className="space-y-4 text-left">
      <div>
        <p className="text-base font-semibold text-foreground">Track this parcel on the carrier&apos;s site</p>
        <p className="mt-1 text-sm text-muted-foreground">
          {number
            ? "Copy the forwarding number, then tap the link and paste it into their tracking box."
            : "Tap the link to see the latest scans on the carrier's own tracking page."}
        </p>
      </div>

      <ol className="space-y-3">
        {number && (
          <li className="flex items-start gap-3">
            <Step n={1} />
            <div className="min-w-0 flex-1 space-y-2">
              <p className="text-sm font-medium text-foreground">Copy the forwarding number</p>
              <div className="flex flex-wrap items-center gap-2">
                <span
                  ref={numberRef}
                  className="glass-field min-w-0 select-all break-all rounded-lg px-3 py-2 font-mono text-base tracking-wide text-foreground"
                >
                  {number}
                </span>
                <button
                  type="button"
                  onClick={() => void copy()}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-border bg-card px-4 text-sm font-medium text-foreground transition-[transform,opacity] hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring active:scale-95 motion-reduce:transition-none"
                >
                  {copied === "yes" ? (
                    <Check className="h-4 w-4 text-success" aria-hidden />
                  ) : (
                    <Copy className="h-4 w-4" aria-hidden />
                  )}
                  {copied === "yes" ? "Copied" : "Copy"}
                </button>
              </div>
              <p className="min-h-4 text-xs text-muted-foreground" role="status" aria-live="polite">
                {copied === "yes"
                  ? "Copied. Now tap the link below."
                  : copied === "failed"
                    ? "Couldn't copy automatically. The number is selected: copy it, then tap the link."
                    : ""}
              </p>
            </div>
          </li>
        )}
        <li className="flex items-start gap-3">
          {number && <Step n={2} />}
          <div className="min-w-0 flex-1 space-y-2">
            {number && <p className="text-sm font-medium text-foreground">Tap this link and paste the number</p>}
            <a
              href={url}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => {
                if (number && copied !== "yes") navigator.clipboard?.writeText(number).catch(() => {});
              }}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-primary px-5 text-sm font-medium text-primary-foreground transition-[transform,opacity] hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 active:scale-95 motion-reduce:transition-none"
            >
              Open the carrier&apos;s tracking page
              <ExternalLink className="h-4 w-4" aria-hidden />
              <span className="sr-only">(opens in a new tab)</span>
            </a>
          </div>
        </li>
      </ol>
    </div>
  );
}

function Step({ n }: { n: number }) {
  return (
    <span
      aria-hidden
      className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-foreground text-xs font-semibold text-background"
    >
      {n}
    </span>
  );
}
