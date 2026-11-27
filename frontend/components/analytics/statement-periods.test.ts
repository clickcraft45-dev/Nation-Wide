import { describe, expect, it } from "vitest";
import { monthOptions, quarterOptions, splitPeriod, yearOptions } from "./statement-periods";

describe("monthOptions", () => {
  it("starts at this month and steps back across the year end", () => {
    const months = monthOptions("2027-01-15", 3);
    expect(months.map((m) => m.label)).toEqual(["January 2027", "December 2026", "November 2026"]);
    expect(splitPeriod(months[1].value)).toEqual({
      from: "2026-12-01",
      to: "2026-12-31",
    });
  });

  it("knows February's last day in a leap year", () => {
    expect(splitPeriod(monthOptions("2028-02-10", 1)[0].value).to).toBe("2028-02-29");
  });
});

describe("quarterOptions", () => {
  it("uses financial-year quarters, Q4 being January to March", () => {
    const quarters = quarterOptions("2026-11-26", 3);
    expect(quarters[0]).toEqual({
      value: "2026-10-01|2026-12-31",
      label: "Q3 FY 2026-27 (Oct to Dec 2026)",
    });
    expect(quarters[1].label).toBe("Q2 FY 2026-27 (Jul to Sep 2026)");
    expect(quarters[2].label).toBe("Q1 FY 2026-27 (Apr to Jun 2026)");
  });

  it("steps back from Q4 into the previous calendar year", () => {
    const quarters = quarterOptions("2027-02-01", 2);
    expect(quarters[0].label).toBe("Q4 FY 2026-27 (Jan to Mar 2027)");
    expect(quarters[1].value).toBe("2026-10-01|2026-12-31");
  });
});

describe("yearOptions", () => {
  it("runs April to March, and January still belongs to the year that began the April before", () => {
    expect(yearOptions("2027-01-10", 2)).toEqual([
      { value: "2026-04-01|2027-03-31", label: "FY 2026-27" },
      { value: "2025-04-01|2026-03-31", label: "FY 2025-26" },
    ]);
  });
});
