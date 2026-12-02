import { describe, expect, it } from "vitest";
import { MIN_INK_PX, hasEnoughInk, inkBounds, inkLength } from "./signature-strokes";

describe("signature strokes", () => {
  it("measures how far the pen travelled across every stroke", () => {
    expect(
      inkLength([
        [
          { x: 0, y: 0 },
          { x: 3, y: 4 },
        ],
        [
          { x: 10, y: 10 },
          { x: 10, y: 20 },
        ],
      ]),
    ).toBe(15);
  });

  it("does not take a tap or a stray touch for a signature", () => {
    expect(hasEnoughInk([[{ x: 5, y: 5 }]])).toBe(false);
    expect(
      hasEnoughInk([
        [
          { x: 0, y: 0 },
          { x: MIN_INK_PX - 1, y: 0 },
        ],
      ]),
    ).toBe(false);
    expect(
      hasEnoughInk([
        [
          { x: 0, y: 0 },
          { x: MIN_INK_PX, y: 0 },
        ],
      ]),
    ).toBe(true);
  });

  it("finds the box the ink sits in, so the saved image is cropped to it", () => {
    expect(inkBounds([])).toBeNull();
    expect(
      inkBounds([
        [
          { x: 40, y: 12 },
          { x: 90, y: 30 },
        ],
        [{ x: 20, y: 50 }],
      ]),
    ).toEqual({ minX: 20, minY: 12, maxX: 90, maxY: 50 });
  });
});
