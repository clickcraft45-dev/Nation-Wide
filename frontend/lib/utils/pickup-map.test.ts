import { describe, expect, it } from "vitest";
import { showOnMap } from "./pickup-map";

const now = new Date(2026, 11, 2, 18, 30);
const today = new Date(2026, 11, 2, 9, 15).toISOString();
const yesterday = new Date(2026, 11, 1, 17, 0).toISOString();

describe("showOnMap", () => {
  it("keeps every open pickup, however old", () => {
    expect(showOnMap({ status: "ASSIGNED", cancelledAt: null, updatedAt: yesterday }, now)).toBe(true);
  });

  it("keeps a pickup completed today and drops one completed yesterday", () => {
    expect(showOnMap({ status: "COMPLETED", cancelledAt: null, updatedAt: today }, now)).toBe(true);
    expect(showOnMap({ status: "COMPLETED", cancelledAt: null, updatedAt: yesterday }, now)).toBe(false);
  });

  it("dates a cancellation by when it was cancelled, not its last edit", () => {
    expect(showOnMap({ status: "CANCELLED", cancelledAt: yesterday, updatedAt: today }, now)).toBe(false);
    expect(showOnMap({ status: "REJECTED", cancelledAt: null, updatedAt: yesterday }, now)).toBe(false);
  });
});
