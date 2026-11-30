import { describe, expect, it } from "vitest";
import { formatDateTime, formatScanTime } from "./format-date-time";

describe("formatDateTime", () => {
  it("shows the date and the IST time", () => {
    // 10:12 UTC is 15:42 IST.
    expect(formatDateTime("2026-10-27T10:12:00Z")).toMatch(/27 Oct 2026.*3:42\s?pm/i);
  });
});

describe("formatScanTime", () => {
  it("shows a carrier scan on the clock the carrier published, not converted to IST", () => {
    // Dunstable, 9:23 am: stored as 09:23 UTC, shown as 9:23 am (IST would say 2:53 pm).
    expect(formatScanTime("2026-10-21T09:23:00Z", true)).toMatch(/21 Oct.*9:23\s?am/i);
    expect(formatScanTime("2026-10-21T15:16:00Z")).toMatch(/3:16\s?pm/i);
  });

  it("shows a staff override as a real instant, in IST", () => {
    expect(formatScanTime("2026-10-21T09:23:00Z", false)).toMatch(/2:53\s?pm/i);
  });
});
