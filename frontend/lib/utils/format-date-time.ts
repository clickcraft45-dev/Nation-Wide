/**
 * A carrier scan's time, as the carrier shows it: the wall clock where the scan happened.
 *
 * Carriers publish those times with no time zone, and they are stored as if they were UTC, so
 * reading them back in UTC gives the same clock face the carrier shows ("9:23 am" in Dunstable
 * stays "9:23 am"), where converting to the viewer's zone would shift it by hours. A staff
 * override (`localClock === false`) is a real instant and is shown in IST like everything else.
 */
export function formatScanTime(
  iso: string,
  localClock?: boolean,
  options: { year?: boolean } = {},
): string {
  return new Date(iso).toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    ...(options.year ? { year: "numeric" as const } : {}),
    hour: "numeric",
    minute: "2-digit",
    timeZone: localClock === false ? "Asia/Kolkata" : "UTC",
  });
}

/** "27 Oct 2026, 3:42 pm" in IST, whatever the viewer's device clock says. */
export function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "Asia/Kolkata",
  });
}
