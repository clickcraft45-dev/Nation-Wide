export interface ShippingProviderDto {
  id: string;
  code: string;
  name: string;
}

/**
 * The "Others" provider: a carrier we have no integration with. Staff map its AWB together with
 * that carrier's tracking link, and tracking the parcel on our site sends the visitor there.
 */
export const OTHER_PROVIDER_CODE = "OTHER";

/** What staff typed for an "Others" AWB: the carrier's name (optional) and its tracking link. */
export interface OtherCarrierDto {
  name: string | null;
  trackingUrl: string;
}

/** A tracking link staff may save: http or https only, so it can never run script on our page. */
export function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value.trim());
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}
