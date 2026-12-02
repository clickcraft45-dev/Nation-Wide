import type { PickupRequestDto, PickupRequestStatusCode } from "@nationwide/shared-types";

const CLOSED_STATUSES: PickupRequestStatusCode[] = ["COMPLETED", "CANCELLED", "REJECTED"];

/**
 * Whether a pickup belongs on the map: every open one, and closed ones only on the day they
 * closed, so finished work from earlier days does not crowd the city. A pickup has no single
 * "closed at": a cancellation carries its own time, and a completion or rejection is the last
 * change made to it. The table below still lists them all.
 */
export function showOnMap(
  p: Pick<PickupRequestDto, "status" | "cancelledAt" | "updatedAt">,
  now = new Date(),
): boolean {
  if (!CLOSED_STATUSES.includes(p.status)) return true;
  const closedAt = new Date(p.cancelledAt ?? p.updatedAt);
  return closedAt.toDateString() === now.toDateString();
}
