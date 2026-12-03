"use client";

import { useEffect, useState } from "react";
import { ChevronDown, ExternalLink } from "lucide-react";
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
    if (redirectUrl) return <CarrierRedirect url={redirectUrl} />;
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
          return (
            <li key={item.reference} className="glass overflow-hidden rounded-2xl">
              {result && redirectUrl ? (
                <a
                  href={redirectUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex min-h-14 w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-white/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring active:bg-muted/60"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-mono text-sm text-foreground">
                      {result.internalTrackingNumber}
                    </span>
                    <span className="block truncate text-xs text-muted-foreground">
                      Open the live tracking page
                    </span>
                  </span>
                  <ExternalLink className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                  <span className="sr-only">(opens in a new tab)</span>
                </a>
              ) : result ? (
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
                      {[
                        newest?.location,
                        newest ? formatScanTime(newest.eventTime, newest.localClock) : null,
                      ]
                        .filter(Boolean)
                        .join(" · ") || "No scans yet"}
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
                  <TrackingTimeline result={result} />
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
 * A parcel carried by a partner we have no live feed from: its own tracking page is the one
 * with the scans, so the visitor goes straight there. The link stays on screen in case the
 * browser blocks the move or they come back.
 */
function CarrierRedirect({ url }: { url: string }) {
  useEffect(() => {
    window.location.assign(url);
  }, [url]);

  return (
    <div className="glass w-full max-w-xl space-y-3 rounded-2xl p-5 text-center sm:p-6" role="status">
      <p className="text-sm font-medium text-foreground">
        Opening the live tracking page for this parcel…
      </p>
      <a
        href={url}
        rel="noopener noreferrer"
        className="inline-flex min-h-11 items-center gap-1.5 rounded-full px-4 text-sm font-medium text-foreground underline underline-offset-4 hover:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        Not moving? Open it here
        <ExternalLink className="h-4 w-4" aria-hidden />
      </a>
    </div>
  );
}
