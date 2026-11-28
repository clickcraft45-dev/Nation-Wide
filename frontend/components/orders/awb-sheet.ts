import {
  chargeableWeightKg,
  emptyAwbParty,
  volumetricWeightKg,
  type AwbParty,
  type AwbPiece,
  type AwbSheet,
  type CustomerDto,
  type KycDocumentType,
  type OrderDto,
  type PickupRequestDto,
} from "@nationwide/shared-types";

/*
 * The AWB sheet's logic, apart from its screen: filling it from an order, the defaults staff set
 * once per provider, the weights, and what is still missing. Pure, so it is unit-tested.
 */

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Our KYC types in the wording the Xpresion API takes. */
const DOCUMENT_TYPE: Record<KycDocumentType, string> = {
  AADHAAR: "Aadhaar Number",
  PAN: "Pan Number",
  GSTIN: "GSTIN (Normal)",
  PASSPORT: "Passport Number",
  TAN: "TAN Number",
  VAT: "VAT",
  VOTER_ID: "Voter ID",
};

/** Origin codes for the cities parcels usually leave from; others go in as the city name. */
const ORIGIN_CODES: Record<string, string> = {
  HYDERABAD: "HYD",
  SECUNDERABAD: "HYD",
  MUMBAI: "BOM",
  DELHI: "DEL",
  "NEW DELHI": "DEL",
  BENGALURU: "BLR",
  BANGALORE: "BLR",
  CHENNAI: "MAA",
  KOLKATA: "CCU",
  AHMEDABAD: "AMD",
  PUNE: "PNQ",
};

/** Carriers the resellers book through, as they name them in VendorName. */
const KNOWN_VENDORS = ["DHL", "FEDEX", "UPS", "ARAMEX", "DPD", "TNT"];

export function originCode(city: string | null | undefined): string {
  const c = (city ?? "").trim().toUpperCase();
  return ORIGIN_CODES[c] ?? c;
}

/** "UPS Saver" -> vendor "UPS", service "UPS SAVER". */
export function vendorFromRate(rateName: string | null | undefined): { vendorName: string; serviceName: string } {
  const name = (rateName ?? "").trim().toUpperCase();
  if (!name) return { vendorName: "", serviceName: "" };
  const first = name.split(/\s+/)[0].replace(/[^A-Z]/g, "");
  return { vendorName: KNOWN_VENDORS.includes(first) ? first : "", serviceName: name };
}

const today = () => {
  const d = new Date();
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, "0"), String(d.getDate()).padStart(2, "0")].join("-");
};

const num = (n: number | null | undefined) => (n == null || Number.isNaN(n) ? "" : String(n));

/** The fields that are the same on every AWB with a provider, kept once per provider. */
export type AwbDefaults = Pick<
  AwbSheet,
  "companyCode" | "csbType" | "termOfInvoice" | "lspType" | "exportReason" | "buyerType" | "gst"
> & { originName: string; shipperIecNo: string };

export const BASE_DEFAULTS: AwbDefaults = {
  companyCode: "",
  csbType: "CSB 4",
  termOfInvoice: "CIF",
  lspType: "I",
  exportReason: "UNSOLICITED GIFT - NOT FOR SALE",
  buyerType: "Individual",
  originName: "",
  shipperIecNo: "",
  gst: {
    gstInvoice: "0",
    lutIgst: "N",
    totalIgst: "0",
    bankAdCode: "",
    bankAccount: "",
    bankIfsc: "",
    lutNumber: "",
    exchangeRate: "0",
    firm: "",
    nfei: "",
    payOfIgst: "",
    eCommerce: "0",
    meisScheme: "0",
    format: "C2C",
    iecNo: "",
    lutIssueDate: "",
    lutTillDate: "",
  },
};

const defaultsKey = (provider: string) => `nw-awb-defaults:${provider}`;

export function readDefaults(provider: string): AwbDefaults {
  try {
    const raw = typeof window === "undefined" ? null : window.localStorage.getItem(defaultsKey(provider));
    if (!raw) return BASE_DEFAULTS;
    const saved = JSON.parse(raw) as Partial<AwbDefaults>;
    return { ...BASE_DEFAULTS, ...saved, gst: { ...BASE_DEFAULTS.gst, ...(saved.gst ?? {}) } };
  } catch {
    return BASE_DEFAULTS;
  }
}

/** Remembers this sheet's provider-wide fields for the next AWB with the same provider. */
export function saveDefaults(sheet: AwbSheet): void {
  const defaults: AwbDefaults = {
    companyCode: sheet.companyCode,
    csbType: sheet.csbType,
    termOfInvoice: sheet.termOfInvoice,
    lspType: sheet.lspType,
    exportReason: sheet.exportReason,
    buyerType: sheet.buyerType,
    originName: sheet.originName,
    shipperIecNo: sheet.shipper.iecNo,
    gst: sheet.gst,
  };
  try {
    window.localStorage.setItem(defaultsKey(sheet.providerCode), JSON.stringify(defaults));
  } catch {
    // Storage full or disabled: the defaults are a convenience.
  }
}

/** The sheet as the order, its pickup and the customer describe the shipment. */
/**
 * The shipper's Telephone on the AWB: the pickup contact's number, or the alternate one when that
 * would only repeat the Mobile, so the carrier has two ways to reach the shipper.
 */
function shipperTelephone(
  pickup: { pickupContactPhone?: string | null; pickupContactAltPhone?: string | null } | null,
  customer: { phone: string; alternatePhone?: string | null } | null,
): string {
  const main = pickup?.pickupContactPhone || customer?.phone || "";
  const mobile = customer?.phone ?? pickup?.pickupContactPhone ?? "";
  const alt = pickup?.pickupContactAltPhone || customer?.alternatePhone || "";
  return main === mobile && alt ? alt : main;
}

export function sheetFromOrder(
  order: OrderDto | null,
  customer: CustomerDto | null,
  pickup: PickupRequestDto | null,
  providerCode: string,
  defaults: AwbDefaults = BASE_DEFAULTS,
): AwbSheet {
  const boxes = pickup?.verifiedPackages ?? pickup?.packages ?? [];
  const items = pickup?.items ?? [];
  const kyc = pickup?.kycDocument ?? null;
  const recipient = pickup?.recipient ?? null;
  const declared = items.reduce((sum, i) => sum + i.quantity * i.unitValue, 0);
  const isDocument = (pickup?.verifiedShipmentType ?? pickup?.shipmentType) === "DOCUMENT";
  const ref = order?.shipments[0]?.internalTrackingNumber ?? (order ? order.id.slice(0, 8).toUpperCase() : "");
  const { vendorName, serviceName } = vendorFromRate(pickup?.rateProviderName);
  const content = [...new Set(items.map((i) => i.description.trim().toUpperCase()).filter(Boolean))].join(", ");

  const shipper: AwbParty = {
    ...emptyAwbParty(),
    name: customer?.name ?? order?.customerName ?? "",
    // || rather than ??: a warehouse drop-off stores blank strings until its shipper details
    // are taken, and a blank must fall back like a missing value.
    contact: pickup?.pickupContactName || customer?.name || "",
    address1: pickup?.pickupAddressLine1 || customer?.address || "",
    address2: pickup?.pickupAddressLine2 || "",
    city: pickup?.pickupCity || "",
    state: pickup?.pickupState || "",
    pincode: pickup?.pickupPostalCode || "",
    telephone: shipperTelephone(pickup, customer),
    mobile: customer?.phone ?? pickup?.pickupContactPhone ?? "",
    email: customer?.email ?? "",
    country: "INDIA",
    iecNo: defaults.shipperIecNo,
    documentType: kyc ? DOCUMENT_TYPE[kyc.type] : "",
    documentNo: kyc?.number ?? "",
  };
  const consignee: AwbParty = {
    ...emptyAwbParty(),
    name: recipient?.name ?? "",
    contact: recipient?.name ?? "",
    address1: recipient?.addressLine1 ?? "",
    address2: recipient?.addressLine2 ?? "",
    city: recipient?.city ?? pickup?.destCity ?? "",
    state: recipient?.state ?? pickup?.destState ?? "",
    pincode: recipient?.postalCode ?? pickup?.destPostalCode ?? "",
    // Mobile is the main number; Telephone carries the alternate one when there is one.
    telephone: recipient?.alternatePhone || recipient?.phone || "",
    mobile: recipient?.phone ?? "",
    country: (pickup?.destCountry ?? "").toUpperCase(),
  };

  return {
    providerCode,
    orderId: order?.id ?? null,
    customerRefNo: ref,
    originName: pickup ? originCode(pickup.pickupCity) : defaults.originName,
    destinationName: (pickup?.destCountry ?? "").toUpperCase(),
    shipper,
    consignee,
    buyerSameAsConsignee: true,
    buyer: emptyAwbParty(),
    buyerType: defaults.buyerType,
    instruction: pickup?.pickupInstructions ?? "",
    vendorName,
    serviceName,
    productCode: isDocument ? "DOX" : "SPX",
    doxSpx: isDocument ? "DOX" : "SPX",
    content: content.slice(0, 200),
    currency: "INR",
    shipmentValue: declared > 0 ? String(round2(declared)) : "",
    codAmount: "0",
    csbType: defaults.csbType,
    termOfInvoice: defaults.termOfInvoice,
    invoiceNo: ref,
    invoiceDate: today(),
    companyCode: defaults.companyCode,
    isCommercial: false,
    isMedical: false,
    otp: "",
    lspType: defaults.lspType,
    requirePerforma: true,
    requireLabel: true,
    kycDocumentType: kyc ? DOCUMENT_TYPE[kyc.type] : "",
    attachKycPhotos: Boolean(pickup?.kycPhotos.length),
    businessType: "",
    selfInvoice: false,
    exportReason: defaults.exportReason,
    eawbNo: "",
    eawbDate: "",
    eawbExpDate: "",
    pieces: boxes.map((b) => ({
      count: "1",
      weightKg: num(b.weightKg),
      lengthCm: num(b.lengthCm),
      widthCm: num(b.widthCm),
      heightCm: num(b.heightCm),
    })),
    contents: items.map((i) => ({
      box: i.box ? String(i.box) : "1",
      description: i.description,
      hsCode: i.hsCode ?? "",
      quantity: String(i.quantity),
      unit: "PCS",
      rate: String(i.unitValue),
      weightKg: "",
      igstPercent: "0",
    })),
    charges: { discount: "", freight: "", insurance: "", other: "", specify: "" },
    gst: { ...defaults.gst },
    fedex: {},
    ups: {},
  };
}

/** How many pieces a dimensions row stands for: a whole number, at least 1. */
export function pieceCountOf(p: AwbPiece): number {
  const n = Math.floor(Number(p.count ?? "1"));
  return Number.isFinite(n) && n >= 1 ? Math.min(n, 500) : 1;
}

/** Weights the provider is told, from the pieces as typed (each row times its piece count). */
export function weightsOf(pieces: AwbPiece[]) {
  const parsed = pieces
    .flatMap((p) =>
      Array.from({ length: pieceCountOf(p) }, () => ({
        weightKg: Number(p.weightKg) || 0,
        lengthCm: Number(p.lengthCm) || null,
        widthCm: Number(p.widthCm) || null,
        heightCm: Number(p.heightCm) || null,
      })),
    )
    .filter((p) => p.weightKg > 0);
  return {
    actual: round2(parsed.reduce((s, p) => s + p.weightKg, 0)),
    volumetric: round2(parsed.reduce((s, p) => s + volumetricWeightKg(p), 0)),
    chargeable: parsed.length ? chargeableWeightKg(parsed) : 0,
  };
}

/**
 * Required fields still empty, as the ids of their inputs in screen order, each with the tab it
 * is on. Mirrors the server's check, which has the last word.
 */
export function missingFields(sheet: AwbSheet): { id: string; tab: AwbTab }[] {
  const missing: { id: string; tab: AwbTab }[] = [];
  const need = (id: string, v: string, tab: AwbTab = "AWB") => {
    if (!v.trim()) missing.push({ id, tab });
  };
  need("awb-ref", sheet.customerRefNo);
  need("awb-origin", sheet.originName);
  need("awb-destination", sheet.destinationName);
  need("awb-shipper-name", sheet.shipper.name);
  need("awb-shipper-address1", sheet.shipper.address1);
  need("awb-shipper-city", sheet.shipper.city);
  need("awb-shipper-pincode", sheet.shipper.pincode);
  need("awb-shipper-mobile", sheet.shipper.mobile || sheet.shipper.telephone);
  need("awb-consignee-name", sheet.consignee.name);
  need("awb-consignee-address1", sheet.consignee.address1);
  need("awb-consignee-city", sheet.consignee.city);
  need("awb-consignee-pincode", sheet.consignee.pincode);
  need("awb-consignee-telephone", sheet.consignee.telephone || sheet.consignee.mobile);
  need("awb-vendor", sheet.vendorName);
  need("awb-service", sheet.serviceName);
  need("awb-product", sheet.productCode);
  need("awb-content", sheet.content);
  need("awb-value", sheet.shipmentValue);
  if (sheet.pieces.length === 0 || sheet.pieces.some((p) => !(Number(p.weightKg) > 0))) {
    missing.push({ id: "awb-pieces", tab: "AWB" });
  }
  if (sheet.doxSpx === "SPX" && sheet.contents.length === 0) missing.push({ id: "awb-contents", tab: "AWB" });
  return missing;
}

export type AwbTab = "AWB" | "INVOICE" | "CARRIER" | "KYC";
