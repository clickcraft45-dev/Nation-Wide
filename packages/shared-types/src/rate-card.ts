import type { ShipmentTypeCode } from "./quote";

// Branding/contact/legal text that automatically populates every generated Rate Card PDF —
// singleton, never per-provider or per-template.
/** One document brand template. Exactly one isActive; new documents use that one. */
export interface CompanySettingsDto {
  id: string;
  name: string;
  isActive: boolean;
  companyName: string;
  tagline: string | null;
  logoUrl: string | null; // short-lived presigned S3 URL; re-fetch rather than caching it
  primaryColor: string; // hex, e.g. "#4F46E5"
  website: string | null;
  supportEmail: string | null;
  supportPhone: string | null;
  address: string | null;
  termsAndConditions: string | null;
  footerNotes: string | null;
  insuranceDisclaimer: string | null;
  legalDisclaimer: string | null;
  restrictedItemsNotice: string | null;
  /** How to pay (UPI ID, bank account), printed on invoices. */
  paymentDetails: string | null;
  // GST identity of the supplier. Every one of these must be set before a tax invoice can be
  // issued — InvoicesService refuses rather than printing a document with statutory blanks.
  gstin: string | null;
  legalName: string | null;
  stateName: string | null;
  stateCode: string | null; // GST state code, e.g. "36" for Telangana
  sacCode: string | null; // service accounting code, e.g. "996812" for courier
  // Where customers pay by UPI: the QR on the partner's phone and at the counter is drawn from these.
  upiId: string | null; // e.g. "name@bank"
  upiPayeeName: string | null;
  // What a customer pays for cancelling before an AWB is mapped, and the warehouse the per-km
  // part is measured from. Read off the active template at cancellation time.
  cancellationBaseFee: number;
  cancellationPerKmFee: number;
  warehouseLatitude: number | null;
  warehouseLongitude: number | null;
  updatedAt: string; // ISO 8601
}

export interface CreateBrandTemplateDto {
  name: string;
  /** Start from this template; defaults to a copy of the active one. */
  copyFromId?: string;
}

export interface UpdateCompanySettingsDto {
  name?: string;
  gstin?: string;
  legalName?: string;
  stateName?: string;
  stateCode?: string;
  sacCode?: string;
  upiId?: string;
  upiPayeeName?: string;
  companyName?: string;
  tagline?: string;
  primaryColor?: string;
  website?: string;
  supportEmail?: string;
  supportPhone?: string;
  address?: string;
  termsAndConditions?: string;
  footerNotes?: string;
  insuranceDisclaimer?: string;
  legalDisclaimer?: string;
  restrictedItemsNotice?: string;
  paymentDetails?: string;
  cancellationBaseFee?: number;
  cancellationPerKmFee?: number;
  warehouseLatitude?: number;
  warehouseLongitude?: number;
}

export const RATE_CARD_TEMPLATE_KEYS = ["CLASSIC"] as const;
export type RateCardTemplateKey = (typeof RATE_CARD_TEMPLATE_KEYS)[number];

// A country the admin picked directly — no zone selection required. Each may resolve to a
// different zone/rate card under the provider; the transit time is per-country since different
// destinations legitimately take different amounts of time.
export interface RateCardCountrySelectionDto {
  countryId: string;
  transitTime?: string;
}

// Request shared by both the stateless /admin/rate-cards/preview endpoint (renders and streams a
// PDF, no history row) and /admin/rate-cards (renders, persists, returns this DTO's saved form).
export interface GenerateRateCardDto {
  rateProviderId: string;
  shipmentType: ShipmentTypeCode;
  countries: RateCardCountrySelectionDto[]; // at least one
  effectiveDate: string; // ISO date (yyyy-mm-dd)
  templateKey?: RateCardTemplateKey; // defaults to CLASSIC
}

// A country lookup scoped to a provider — every country mapped to any of that provider's zones,
// for the admin's country multi-select (which never surfaces zones directly).
export interface RateCardCountryOptionDto {
  id: string;
  code: string;
  name: string;
}

// A persisted, history-listed generation — the actual PDF bytes are fetched separately via
// GET /admin/rate-cards/:id/download so list views stay lightweight. rateProviderName is shown
// only in this internal admin history — the generated PDF itself never names the provider.
export interface RateCardDocumentDto {
  id: string;
  rateProviderId: string;
  rateProviderName: string;
  shipmentType: ShipmentTypeCode;
  countryNames: string[];
  effectiveDate: string; // ISO date
  templateKey: RateCardTemplateKey;
  version: number;
  pdfSizeBytes: number;
  generatedByAdminEmail: string;
  createdAt: string; // ISO 8601
}
