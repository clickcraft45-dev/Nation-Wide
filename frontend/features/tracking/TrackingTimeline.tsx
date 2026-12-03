import type { PublicTrackingResultDto } from "@nationwide/shared-types";
import { TrackingStatusBadge } from "@/components/ui/status-badge";
import { Timeline } from "@/components/ui/timeline";
import { ProgressTimeline } from "@/components/ui/progress-timeline";
import { deriveMilestones } from "@/lib/tracking-milestones";
import { formatScanTime } from "@/lib/utils/format-date-time";
import {
  TrackingSummaryCard,
  type TrackingDetail,
} from "./TrackingSummaryCard";

function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function TrackingTimeline({ result }: { result: PublicTrackingResultDto }) {
  // Events arrive oldest-first from the API; the newest is what the header talks about and the
  // oldest is when the parcel entered the network.
  const newest = result.events[result.events.length - 1];
  const oldest = result.events[0];
  const isDelivered = result.currentStatus === "DELIVERED";

  const details: TrackingDetail[] = [
    { label: "Status", value: result.currentStatusLabel },
    { label: "Sender", value: result.customerName },
    {
      label: "Consignee",
      // Null only for a booking made before a destination was ever recorded — everything else
      // (self-service, staff manual quote, partner taking it down at the door) fills this in.
      value: result.consigneeName ? (
        <>
          {result.consigneeName}
          {result.consigneePhone && (
            <span className="text-muted-foreground">
              {" "}
              · {result.consigneePhone}
            </span>
          )}
        </>
      ) : (
        "—"
      ),
    },
    { label: "Last location", value: newest?.location ?? "—" },
    {
      label: isDelivered ? "Delivered" : "Latest update",
      value: newest
        ? formatScanTime(newest.eventTime, newest.localClock, { year: true })
        : "—",
    },
    {
      label: "First scanned",
      value: oldest
        ? formatScanTime(oldest.eventTime, oldest.localClock, { year: true })
        : "—",
    },
    {
      label: "Checkpoints",
      value: `${result.events.length} recorded`,
    },
    {
      label: "Last refreshed",
      value: result.lastUpdated
        ? formatDateTime(result.lastUpdated)
        : "Not synced yet",
    },
  ];

  return (
    <div className="w-full max-w-xl space-y-4">
      <TrackingSummaryCard
        trackingNumber={result.internalTrackingNumber}
        status={<TrackingStatusBadge status={result.currentStatus} />}
        details={details}
      />
      {/* How far along, before the scan-by-scan detail below. */}
      <div className="glass rounded-2xl p-5 sm:p-6">
        <h2 className="mb-5 text-sm font-semibold text-foreground">Progress</h2>
        <ProgressTimeline
          milestones={deriveMilestones(result.events).map((milestone) => ({
            label: milestone.label,
            timestamp: milestone.reachedAt
              ? formatScanTime(milestone.reachedAt, milestone.reachedLocalClock)
              : null,
          }))}
        />
      </div>

      {/* Keyed on the tracking number so looking up a different parcel replays the timeline's
          entrance instead of silently swapping the text under a static list. */}
      <Timeline
        key={result.internalTrackingNumber}
        events={[...result.events].reverse().map((event) => ({
          label: event.displayLabel,
          timestamp: formatScanTime(event.eventTime, event.localClock, {
            year: true,
          }),
          location: event.location,
        }))}
      />
      <p className="text-xs text-muted-foreground">
        Times are local to where each scan happened.
      </p>
    </div>
  );
}
