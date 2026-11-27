import { describe, expect, it } from "vitest";
import { CODE128_PATTERNS, code128Bars, code128Values, code128Widths } from "./code128";
import { barcodeModuleMm } from "./awb-label";

describe("barcode size on the label", () => {
  it("uses whole 203 dpi dots, fits 90 mm, and never goes under 2 dots", () => {
    for (const awb of ["300004783", "3000004783", "1Z999AA10123456784"]) {
      const total = code128Bars(awb).modules + 20;
      const mm = barcodeModuleMm(total);
      expect(Number.isInteger(mm / 0.125), awb).toBe(true);
      expect(mm).toBeGreaterThanOrEqual(0.25);
      expect(total * mm, awb).toBeLessThanOrEqual(90);
    }
    // A 9-digit AWB (154 modules with quiet zones) gets 4 dots, 0.5 mm a module.
    expect(barcodeModuleMm(154)).toBe(0.5);
  });
});

describe("Code 128", () => {
  it("has 107 distinct symbols of 11 modules (the stop is 13)", () => {
    expect(CODE128_PATTERNS).toHaveLength(107);
    expect(new Set(CODE128_PATTERNS).size).toBe(107);
    CODE128_PATTERNS.forEach((p, i) => {
      const sum = p.split("").reduce((a, d) => a + Number(d), 0);
      expect(sum, `symbol ${i}`).toBe(i === 106 ? 13 : 11);
    });
  });

  it("encodes an even all-digit AWB in set C with the right check symbol", () => {
    // 30 00 00 47 83: (105 + 30*1 + 0*2 + 0*3 + 47*4 + 83*5) % 103 = 738 % 103 = 17
    expect(code128Values("3000004783")).toEqual([105, 30, 0, 0, 47, 83, 17]);
  });

  it("encodes anything else in set B", () => {
    // (104 + 48*1 + 42*2 + 42*3 + 17*4 + 18*5 + 19*6 + 35*7) % 103 = 879 % 103 = 55
    expect(code128Values("PJJ123C")).toEqual([104, 48, 42, 42, 17, 18, 19, 35, 55]);
    // An odd-length number stays in set B.
    expect(code128Values("300004783")[0]).toBe(104);
  });

  it("starts and ends on a bar and adds up to 11 modules a symbol plus the stop", () => {
    const widths = code128Widths("300004783");
    expect(widths.length % 2).toBe(1);
    const symbols = code128Values("300004783").length;
    expect(widths.reduce((a, b) => a + b, 0)).toBe(symbols * 11 + 13);
    const { bars, modules } = code128Bars("300004783");
    expect(modules).toBe(symbols * 11 + 13);
    expect(bars[0][0]).toBe(0);
  });

  it("refuses what Code 128 cannot carry", () => {
    expect(() => code128Values("")).toThrow();
    expect(() => code128Values("AWB₹1")).toThrow();
  });
});
