import { describe, expect, it } from "vitest";
import type { CustomerDto, OrderDto, PickupRequestDto } from "@nationwide/shared-types";
import { BASE_DEFAULTS, missingFields, originCode, pieceCountOf, sheetFromOrder, vendorFromRate, weightsOf } from "./awb-sheet";

const order = {
  id: "0f6c1a2b-0000-4000-8000-000000000001",
  customerName: "Latha Reddy",
  destination: "Toronto, Canada",
  shipments: [{ id: "s1", providerId: "p1", internalTrackingNumber: "NW-7Q4K2M", currentStatus: null, createdAt: "", externalTrackingNumber: null }],
} as unknown as OrderDto;

const customer = { id: "c1", name: "Latha Reddy", phone: "+919849012345", email: "latha@example.in", address: null } as CustomerDto;

const pickup = {
  pickupContactName: "Latha",
  pickupContactPhone: "+919849012345",
  pickupAddressLine1: "12-8-334, Alugaddabavi",
  pickupAddressLine2: "Mettuguda",
  pickupCity: "Secunderabad",
  pickupState: "Telangana",
  pickupPostalCode: "500017",
  pickupInstructions: "Ring twice",
  destCountry: "ca",
  destCity: null,
  destState: null,
  destPostalCode: null,
  recipient: {
    name: "Ravi Kumar",
    phone: "+14165550134",
    addressLine1: "88 Bloor St",
    addressLine2: null,
    city: "Toronto",
    state: "Ontario",
    postalCode: "M4W 3L4",
  },
  shipmentType: "PACKAGE",
  verifiedShipmentType: "PACKAGE",
  packages: null,
  verifiedPackages: [
    { weightKg: 28.6, lengthCm: 56, widthCm: 50, heightCm: 50 },
    { weightKg: 17.8, lengthCm: 48, widthCm: 44, heightCm: 32 },
  ],
  items: [
    { description: "Steel plate", quantity: 1, unitValue: 80, box: 1 },
    { description: "Pickles", quantity: 6, unitValue: 250, box: 2, hsCode: "2001" },
  ],
  kycDocument: { type: "AADHAAR", number: "679092506087" },
  rateProviderName: "UPS Saver",
  kycPhotos: [{ id: "k1", kind: "KYC", label: "Front", createdAt: "" }],
} as unknown as PickupRequestDto;

describe("AWB sheet from an order", () => {
  const sheet = sheetFromOrder(order, customer, pickup, "UNITEDEXPRESS");

  it("fills the booking fields", () => {
    expect(sheet).toMatchObject({
      providerCode: "UNITEDEXPRESS",
      orderId: order.id,
      customerRefNo: "NW-7Q4K2M",
      invoiceNo: "NW-7Q4K2M",
      originName: "HYD",
      destinationName: "CA",
      vendorName: "UPS",
      serviceName: "UPS SAVER",
      productCode: "SPX",
      doxSpx: "SPX",
      content: "STEEL PLATE, PICKLES",
      shipmentValue: "1580",
      instruction: "Ring twice",
      kycDocumentType: "Aadhaar Number",
      attachKycPhotos: true,
    });
  });

  it("fills the shipper and consignee", () => {
    expect(sheet.shipper).toMatchObject({
      name: "Latha Reddy",
      contact: "Latha",
      pincode: "500017",
      country: "INDIA",
      documentType: "Aadhaar Number",
      documentNo: "679092506087",
    });
    expect(sheet.consignee).toMatchObject({ name: "Ravi Kumar", address1: "88 Bloor St", pincode: "M4W 3L4", telephone: "+14165550134", country: "CA" });
  });

  it("takes boxes and proforma lines with their box", () => {
    expect(sheet.pieces).toHaveLength(2);
    expect(sheet.contents.map((c) => [c.box, c.rate, c.unit])).toEqual([
      ["1", "80", "PCS"],
      ["2", "250", "PCS"],
    ]);
  });

  it("applies the provider's saved defaults", () => {
    const s = sheetFromOrder(order, customer, pickup, "ATLANTIC", {
      ...BASE_DEFAULTS,
      companyCode: "NWICL",
      gst: { ...BASE_DEFAULTS.gst, iecNo: "0912345678" },
    });
    expect(s.companyCode).toBe("NWICL");
    expect(s.gst.iecNo).toBe("0912345678");
  });

  it("is complete as filled", () => {
    expect(missingFields(sheet)).toEqual([]);
  });

  it("points at the empty required fields and their tab", () => {
    const gaps = missingFields({ ...sheet, vendorName: "", consignee: { ...sheet.consignee, telephone: "", mobile: "" } });
    expect(gaps).toEqual([
      { id: "awb-consignee-telephone", tab: "AWB" },
      { id: "awb-vendor", tab: "AWB" },
    ]);
  });

  it("starts blank without an order", () => {
    const blank = sheetFromOrder(null, null, null, "WORLDFIRST");
    expect(blank.orderId).toBeNull();
    expect(blank.pieces).toEqual([]);
    expect(missingFields(blank).map((m) => m.id)).toContain("awb-pieces");
  });
});

describe("AWB sheet helpers", () => {
  it("maps cities to origin codes", () => {
    expect(originCode("Secunderabad")).toBe("HYD");
    expect(originCode("Warangal")).toBe("WARANGAL");
  });

  it("splits a rate name into vendor and service", () => {
    expect(vendorFromRate("DHL Express")).toEqual({ vendorName: "DHL", serviceName: "DHL EXPRESS" });
    expect(vendorFromRate("Economy Saver")).toEqual({ vendorName: "", serviceName: "ECONOMY SAVER" });
  });

  it("counts a row of identical pieces", () => {
    const rows = [{ count: "3", weightKg: "2", lengthCm: "40", widthCm: "30", heightCm: "20" }];
    expect(pieceCountOf(rows[0])).toBe(3);
    expect(pieceCountOf({ count: "0", weightKg: "", lengthCm: "", widthCm: "", heightCm: "" })).toBe(1);
    // Each piece is charged at its own weight rounded up to the next kilo: 4.8 kg volumetric is 5.
    expect(weightsOf(rows)).toMatchObject({ actual: 6, volumetric: 14.4, chargeable: 15 });
  });

  it("works out weights", () => {
    expect(weightsOf([{ weightKg: "28.6", lengthCm: "56", widthCm: "50", heightCm: "50" }])).toMatchObject({ actual: 28.6, volumetric: 28 });
  });
});

describe("alternate numbers on the AWB", () => {
  it("puts the second number in Telephone when it would only repeat Mobile", () => {
    const withAlt = {
      ...pickup,
      pickupContactAltPhone: "+919701234567",
      recipient: { ...pickup.recipient!, alternatePhone: "+14165550199" },
    } as PickupRequestDto;
    const s = sheetFromOrder(order, customer, withAlt, "UNITEDEXPRESS");
    expect(s.shipper.mobile).toBe("+919849012345");
    expect(s.shipper.telephone).toBe("+919701234567");
    expect(s.consignee.mobile).toBe("+14165550134");
    expect(s.consignee.telephone).toBe("+14165550199");
  });

  it("keeps one number in both when there is no second", () => {
    const s = sheetFromOrder(order, customer, pickup, "UNITEDEXPRESS");
    expect(s.shipper.telephone).toBe("+919849012345");
    expect(s.consignee.telephone).toBe("+14165550134");
  });
});
