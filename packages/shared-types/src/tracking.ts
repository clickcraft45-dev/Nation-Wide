import type { ShipmentItemDto } from "./parcel";

export const TRACKING_STATUS_CODES = [
  "PICKED_UP",
  "IN_TRANSIT",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
  "EXCEPTION",
] as const;

export type TrackingStatusCode = (typeof TRACKING_STATUS_CODES)[number];

export interface TrackingEventDto {
  status: TrackingStatusCode;
  displayLabel: string;
  eventTime: string; // ISO 8601
  location: string | null;
  /**
   * True when the time is the wall clock where the scan happened (what carriers publish), stored
   * as if it were UTC: show it as is, never convert it. False for a staff override, which is a
   * real instant. Missing means a carrier scan.
   */
  localClock?: boolean;
}

/** The carrier actually moving the parcel, once an AWB has been mapped to the shipment. */
export interface TrackingCarrierDto {
  code: string;
  name: string;
  /** The carrier's own AWB / tracking number. */
  trackingNumber: string;
  // null for carriers with no public tracking page (a reseller, say) — render the name as plain
  // text rather than a dead link when this is null.
  trackingUrl: string | null;
  /**
   * The forwarding number: the network carrier's own number (the DHL / FedEx / UPS waybill) that
   * the reseller's AWB travels under, as the reseller reported it at booking. Null until known.
   * Optional because answers cached before this existed do not carry it.
   */
  forwardingNumber?: string | null;
  /** Who the forwarding number belongs to, e.g. "DHL". */
  forwardingCarrier?: string | null;
  /** That carrier's public tracking page for the forwarding number, when it has one. */
  forwardingTrackingUrl?: string | null;
}

export interface TrackingResultDto {
  internalTrackingNumber: string;
  /** Who booked the shipment, shortened to first name and initial ("Ravi K."): this is public. */
  customerName: string;
  /**
   * The receiving party — name and phone as entered on the booking, whoever entered it (the
   * customer, staff, or the pickup partner at the door). Null only for a booking made before a
   * destination was recorded at all. Public, so the name is shortened like customerName and the
   * phone shows its last four digits only.
   */
  consigneeName: string | null;
  consigneePhone: string | null;
  /**
   * What is inside, when the order recorded it. Empty when the contents were never captured.
   * Names and counts only: declared values and HS codes stay off this public answer.
   */
  items: Pick<ShipmentItemDto, "description" | "category" | "quantity">[];
  carrier: TrackingCarrierDto | null;
  // null when the shipment exists but no carrier tracking number has been mapped yet
  currentStatus: TrackingStatusCode | null;
  currentStatusLabel: string;
  // null when the shipment has never successfully synced; otherwise the last successful sync,
  // even if this particular response came from a fallback after a failed live call
  lastUpdated: string | null; // ISO 8601
  events: TrackingEventDto[];
  /**
   * Set when the AWB was mapped to an "Others" carrier: the tracking link staff saved for it.
   * The tracking page sends the visitor straight there. Optional because answers cached before
   * this existed do not carry it.
   */
  redirectUrl?: string | null;
  /**
   * With redirectUrl: the number to paste into that carrier's tracking page (the forwarding
   * number when there is one, else the AWB staff mapped).
   */
  redirectTrackingNumber?: string | null;
}

/**
 * What the public tracking endpoint answers with. The carrier behind the shipment and the
 * parcel's contents stay off it: the customer deals with NationWide, not the reseller.
 */
export type PublicTrackingResultDto = Omit<TrackingResultDto, "carrier" | "items">;

/** How many shipments one tracking search may ask about at once. */
export const MAX_TRACKING_BATCH = 30;

/** One number's answer in POST /tracking/batch: its result, or why there is none. */
export interface TrackingBatchItemDto {
  /** The number as it was asked for. */
  reference: string;
  result: PublicTrackingResultDto | null;
  /** NOT_FOUND: no shipment has this number. UNAVAILABLE: the lookup failed; try again later. */
  error: "NOT_FOUND" | "UNAVAILABLE" | null;
}

/**
 * The tracking numbers in what someone typed or pasted: one per line, though commas, semicolons
 * and spaces separate them too (a column copied from a spreadsheet, a list in an email).
 * Duplicates are dropped, case-insensitively, keeping the first spelling and the order given.
 */
export function parseTrackingNumbers(text: string): string[] {
  const seen = new Set<string>();
  const numbers: string[] = [];
  for (const raw of text.split(/[\s,;]+/)) {
    const value = raw.trim().replace(/^["'#]+|["'.]+$/g, "");
    if (!value) continue;
    const key = value.toUpperCase();
    if (seen.has(key)) continue;
    seen.add(key);
    numbers.push(value);
  }
  return numbers;
}
