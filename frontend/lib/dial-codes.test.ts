import { describe, expect, it } from "vitest";
import {
  DIAL_COUNTRIES,
  fromE164,
  isValidE164,
  nationalMaxLength,
  normalizeNational,
  toE164,
} from "./dial-codes";

describe("toE164", () => {
  it("joins the dial code to the national digits", () => {
    expect(toE164("+91", "9876543210")).toBe("+919876543210");
  });

  it("strips separators a user pastes in", () => {
    expect(toE164("+44", "20 7946 0958")).toBe("+442079460958");
  });

  it("is empty when there is no national number, not a bare dial code", () => {
    // "+91" alone would fail the API's E.164 check and, worse, look like a filled-in field.
    expect(toE164("+91", "")).toBe("");
  });
});

describe("fromE164", () => {
  it("splits a stored number back into country and national parts", () => {
    expect(fromE164("+919876543210", DIAL_COUNTRIES)).toEqual({
      countryCode: "IN",
      nationalNumber: "9876543210",
    });
  });

  it("prefers the longest matching dial code", () => {
    // +971 must not be matched as +9 or +97 by an earlier entry in the list.
    expect(fromE164("+971501234567", DIAL_COUNTRIES).countryCode).toBe("AE");
  });

  it("keeps an unrecognised number visible instead of blanking it", () => {
    expect(fromE164("+99912345", DIAL_COUNTRIES)).toEqual({
      countryCode: "IN",
      nationalNumber: "99912345",
    });
  });

  it("handles a legacy value stored without a plus", () => {
    expect(fromE164("9876543210", DIAL_COUNTRIES).nationalNumber).toBe(
      "9876543210",
    );
  });
});

describe("normalizeNational", () => {
  it("keeps an Indian number to ten digits", () => {
    expect(normalizeNational("IN", "+91", "98765432101234")).toBe("9876543210");
  });

  it("does not take the country code twice when a full number is pasted", () => {
    expect(normalizeNational("IN", "+91", "+91 98765 43210")).toBe(
      "9876543210",
    );
    expect(normalizeNational("IN", "+91", "919876543210")).toBe("9876543210");
    expect(toE164("+91", normalizeNational("IN", "+91", "919876543210"))).toBe(
      "+919876543210",
    );
  });

  it("leaves a ten-digit number that happens to start with 91 alone", () => {
    expect(normalizeNational("IN", "+91", "9198765432")).toBe("9198765432");
  });

  it("drops the leading zero people dial from inside India", () => {
    expect(normalizeNational("IN", "+91", "09876543210")).toBe("9876543210");
  });

  it("applies each country's own length", () => {
    expect(nationalMaxLength("AU", "+61")).toBe(9);
    expect(normalizeNational("AU", "+61", "41250839100")).toBe("412508391");
    expect(nationalMaxLength("US", "+1")).toBe(10);
    // Not listed: the E.164 ceiling of fifteen digits in all.
    expect(nationalMaxLength("ZW", "+263")).toBe(12);
  });
});

describe("isValidE164", () => {
  it("accepts a ten-digit Indian number and refuses the code typed twice", () => {
    expect(isValidE164("+919876543210")).toBe(true);
    expect(isValidE164("+91919876543210")).toBe(false);
    expect(isValidE164("+9198765432")).toBe(false);
  });

  it("checks other strict countries and leaves the rest to the E.164 range", () => {
    expect(isValidE164("+14155552671")).toBe(true);
    expect(isValidE164("+1415555267")).toBe(false);
    expect(isValidE164("+263771234567")).toBe(true);
    expect(isValidE164("9876543210")).toBe(false);
  });
});
