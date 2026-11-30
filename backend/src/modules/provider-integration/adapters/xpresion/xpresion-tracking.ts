import * as https from 'node:https';
import * as http from 'node:http';
import { constants as cryptoConstants } from 'node:crypto';
import type { TrackingStatusCode } from '@nationwide/shared-types';
import type { NormalizedTrackingEvent } from '../../interfaces/shipping-provider.interface';
import { dayAnchoredEventTime } from '../day-anchored-timestamp.util';

/**
 * The Xpresion Tracking API, shared by every reseller on that platform: ICL, World First,
 * Atlantic and United Express all answer POST /api/v1/Tracking/Tracking with the same record and
 * event shapes. ICL wraps them in a `Response` object; the others return them at the top level.
 * Everything here is pure apart from postJson, so the parsing is tested without the network.
 */

interface RawHttpResponse {
  status: number;
  body: string;
}

// Some of these hosts (ICL's, confirmed) are older IIS/.NET servers that negotiate TLS in a way
// OpenSSL 3 refuses as "unsafe legacy renegotiation". SSL_OP_LEGACY_SERVER_CONNECT tolerates it,
// as curl does; that is why this uses node:https rather than fetch, whose dispatcher cannot be
// configured without adding undici as a dependency.
export function postJson(
  targetUrl: string,
  payload: unknown,
  timeoutMs: number,
): Promise<RawHttpResponse> {
  const url = new URL(targetUrl);
  const body = JSON.stringify(payload);
  const isHttps = url.protocol === 'https:';
  const client = isHttps ? https : http;

  return new Promise((resolve, reject) => {
    const req = client.request(
      {
        hostname: url.hostname,
        port: url.port || (isHttps ? 443 : 80),
        path: `${url.pathname}${url.search}`,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(body),
        },
        timeout: timeoutMs,
        ...(isHttps
          ? { secureOptions: cryptoConstants.SSL_OP_LEGACY_SERVER_CONNECT }
          : {}),
      },
      (res) => {
        let responseBody = '';
        res.on('data', (chunk: Buffer) => {
          responseBody += chunk.toString('utf8');
        });
        res.on('end', () => {
          resolve({ status: res.statusCode ?? 0, body: responseBody });
        });
      },
    );

    req.on('timeout', () => req.destroy(new Error('Request timed out')));
    req.on('error', reject);
    req.write(body);
    req.end();
  });
}

export interface XpresionTrackingRecord {
  AWBNo: string;
  BookingDate: string; // "DD/MM/YYYY"
  Status: string; // free-text current status, e.g. "In Transit", "DELIVERED"
  DeliveryDate: string; // "DD/MM/YYYY", empty until delivered
  DeliveryTime: string; // "HHMM" (no separator), empty until delivered
  Origin?: string;
  Destination?: string;
  /** The network carrier behind the AWB, e.g. "FEDEX", and its own waybill once issued. */
  VendorName?: string;
  VendorAWBNo1?: string;
  VendorAWBNo2?: string;
}

export interface XpresionTrackingEvent {
  EventDate: string; // "DD/MM/YYYY"
  EventTime: string; // "HHMM" (no separator)
  Location: string;
  Status: string; // free-text, e.g. "Departed Facility in CINCINNATI HUB,OH-USA"
}

export interface XpresionTrackingBody {
  ResponseCode?: string;
  ErrorCode?: string; // "0" on success
  ErrorDisc?: string;
  Tracking?: XpresionTrackingRecord[];
  Events?: XpresionTrackingEvent[];
}

// No discrete vocabulary is documented, so these are mapped defensively from confirmed real
// values plus conventional courier wording. Matched by substring on a normalized (uppercased,
// non-alphanumerics stripped) status, EXCEPT DELIVERED, which must START the status: real data
// includes "With delivery courier" and "Arrived at Delivery Facility in ..." for parcels still in
// transit. EXCEPTION and DELIVERED are checked first so a terminal status is never swallowed by
// the broader transit markers.
const EXCEPTION_MARKERS = [
  'RTO',
  'RETURN',
  'UNDELIVER',
  'EXCEPTION',
  'HOLD',
  'HELD',
  'CANCEL',
  'FAIL',
  'LOST',
  'DAMAGE',
  // "Shipment not delivered", "Not delivered - business closed": the word delivered is in it,
  // but the parcel is not.
  'NOTDELIVER',
];
// What carriers print for the final scan when it does not begin with the word "Delivered":
// "Proof of Delivery" (DHL), "Signed for by ...", "Shipment delivered", "Delivered to ...".
const DELIVERED_MARKERS = [
  'PROOFOFDELIVERY',
  'SIGNEDFOR',
  'SHIPMENTDELIVERED',
  'DELIVEREDTO',
  'DELIVEREDRECEIVEDBY',
];
const OUT_FOR_DELIVERY_MARKERS = [
  'OUTFORDELIVER',
  'WITHDELIVERYCOURIER',
  'WITHCOURIER',
  'ONVEHICLEFORDELIVERY',
];
// Transit-network chatter (facility scans, customs, flights), matched explicitly so routine
// scans do not trip the "did not match any known mapping" warning.
const IN_TRANSIT_MARKERS = [
  'TRANSIT',
  'DEPART',
  'ARRIV',
  'PROCESSED',
  'PROCESSING',
  'FACILITY',
  'HUB',
  'CUSTOM',
  'CLEARANCE',
  'SORT',
  'FLIGHT',
  'FORWARD',
  'IMPORTSCAN',
  'ORIGINSCAN',
  'SENTTODESTINATION',
  'REROUTE',
  'CORRECTED',
];
const PICKED_UP_MARKERS = ['PICK', 'BOOK', 'MANIFEST', 'RECEIVED', 'LABEL'];

function normalize(value: string): string {
  return value.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function mapRawStatus(rawStatus: string): {
  status: TrackingStatusCode;
  matched: boolean;
} {
  const normalized = normalize(rawStatus);

  if (EXCEPTION_MARKERS.some((marker) => normalized.includes(marker))) {
    return { status: 'EXCEPTION', matched: true };
  }
  if (
    normalized.startsWith('DELIVERED') ||
    normalized === 'POD' ||
    DELIVERED_MARKERS.some((marker) => normalized.includes(marker))
  ) {
    return { status: 'DELIVERED', matched: true };
  }
  if (OUT_FOR_DELIVERY_MARKERS.some((marker) => normalized.includes(marker))) {
    return { status: 'OUT_FOR_DELIVERY', matched: true };
  }
  if (IN_TRANSIT_MARKERS.some((marker) => normalized.includes(marker))) {
    return { status: 'IN_TRANSIT', matched: true };
  }
  if (PICKED_UP_MARKERS.some((marker) => normalized.includes(marker))) {
    return { status: 'PICKED_UP', matched: true };
  }

  return { status: 'IN_TRANSIT', matched: false };
}

// Times are "HHMM" with no separator ("1303" = 13:03) in real data; a colon form is handled too.
function parseTime(time: string): { hours: number; minutes: number } | null {
  if (!time) return null;
  if (time.includes(':')) {
    const [hours, minutes] = time.split(':').map(Number);
    return Number.isNaN(hours) ? null : { hours, minutes: minutes || 0 };
  }
  const digits = time.replace(/\D/g, '');
  if (!digits) return null;
  const minutes = Number(digits.slice(-2));
  const hours = Number(digits.slice(0, -2) || '0');
  return Number.isNaN(hours) || Number.isNaN(minutes)
    ? null
    : { hours, minutes };
}

/** "DD/MM/YYYY" plus an optional "HHMM"; null for blank or unparseable values. */
export function parseXpresionDate(value: string, time?: string): Date | null {
  if (!value) return null;
  const [day, month, year] = value.split('/').map(Number);
  if (!day || !month || !year) return null;

  const date = new Date(Date.UTC(year, month - 1, day));
  const parsedTime = time ? parseTime(time) : null;
  if (parsedTime) {
    date.setUTCHours(parsedTime.hours, parsedTime.minutes, 0, 0);
  }
  return date;
}

type Warn = (message: string) => void;

/** The per-scan history, each with its own timestamp, oldest first whatever order it came in. */
export function eventsFromHistory(
  record: XpresionTrackingRecord,
  history: XpresionTrackingEvent[],
  warn: Warn,
  label: string,
): NormalizedTrackingEvent[] {
  const events = history
    .map((raw) => {
      const eventTime = parseXpresionDate(raw.EventDate, raw.EventTime);
      if (!eventTime) return null;
      const { status, matched } = mapRawStatus(raw.Status);
      if (!matched) {
        warn(
          `${label} event status "${raw.Status}" for AWB ${record.AWBNo} did not match any known mapping — defaulted to IN_TRANSIT`,
        );
      }
      return {
        status,
        rawStatus: raw.Status,
        location: raw.Location || null,
        eventTime,
      } satisfies NormalizedTrackingEvent;
    })
    .filter((event): event is NormalizedTrackingEvent => event !== null);

  events.sort((a, b) => a.eventTime.getTime() - b.eventTime.getTime());
  return events;
}

/**
 * For an AWB with no scan history yet: a PICKED_UP from the booking date, then the current
 * status (at its delivery time when delivered, otherwise a day-anchored synthetic time so repeated
 * polls of an unchanged status dedupe).
 */
export function eventsFromSummary(
  record: XpresionTrackingRecord,
  warn: Warn,
  label: string,
): NormalizedTrackingEvent[] {
  const events: NormalizedTrackingEvent[] = [];

  const bookingTime = parseXpresionDate(record.BookingDate);
  if (bookingTime) {
    events.push({
      status: 'PICKED_UP',
      rawStatus: 'Booked',
      location: record.Origin ?? null,
      eventTime: bookingTime,
    });
  }

  // A freshly booked AWB has an empty Status: the booking event alone says all there is.
  if (!record.Status?.trim()) return events;

  const { status: currentStatus, matched } = mapRawStatus(record.Status);
  const isDuplicateOfBooking =
    events.length > 0 && currentStatus === 'PICKED_UP';

  if (!matched) {
    warn(
      `${label} status "${record.Status}" for AWB ${record.AWBNo} did not match any known mapping — defaulted to IN_TRANSIT`,
    );
  }

  if (!isDuplicateOfBooking) {
    const deliveredTime =
      currentStatus === 'DELIVERED'
        ? parseXpresionDate(record.DeliveryDate, record.DeliveryTime)
        : null;

    if (currentStatus === 'DELIVERED' && !deliveredTime) {
      warn(
        `${label} reported DELIVERED for AWB ${record.AWBNo} without a usable DeliveryDate/DeliveryTime — falling back to a synthetic timestamp`,
      );
    }

    events.push({
      status: currentStatus,
      rawStatus: record.Status,
      location: record.Destination ?? null,
      eventTime: deliveredTime ?? dayAnchoredEventTime(record.Status),
    });
  }

  return events;
}

/**
 * The tracking answer for one AWB: its events, and the network carrier's own waybill when the
 * reseller has issued one. Throws on an error answer, so the caller falls back to cached scans.
 */
export function parseXpresionTracking(
  body: XpresionTrackingBody,
  awb: string,
  warn: Warn,
  label: string,
): {
  events: NormalizedTrackingEvent[];
  forwardingNumber: string | null;
  forwardingCarrier: string | null;
} {
  if (body.ErrorCode !== '0') {
    throw new Error(
      `${label} Tracking API error for AWB ${awb}: ${body.ErrorDisc ?? body.ErrorCode ?? 'no answer'}`,
    );
  }
  const record = body.Tracking?.[0];
  if (!record) {
    throw new Error(
      `${label} Tracking API returned no tracking record for AWB ${awb}`,
    );
  }
  const events =
    body.Events && body.Events.length > 0
      ? eventsFromHistory(record, body.Events, warn, label)
      : eventsFromSummary(record, warn, label);
  // The carrier's own headline says Delivered but no scan did (it words the last scan oddly, or
  // leaves it out): trust the headline, at the delivery time it reports.
  if (
    mapRawStatus(record.Status ?? '').status === 'DELIVERED' &&
    !events.some((event) => event.status === 'DELIVERED')
  ) {
    const lastTime = events.at(-1)?.eventTime.getTime() ?? 0;
    const reported = parseXpresionDate(
      record.DeliveryDate,
      record.DeliveryTime,
    );
    events.push({
      status: 'DELIVERED',
      rawStatus: record.Status,
      location: record.Destination ?? null,
      // Never before the last scan, or the timeline would show it out of order.
      eventTime:
        reported && reported.getTime() >= lastTime
          ? reported
          : new Date(lastTime + 60_000),
    });
  }
  const forwardingNumber =
    record.VendorAWBNo1?.trim() || record.VendorAWBNo2?.trim() || null;
  return {
    events,
    forwardingNumber,
    forwardingCarrier: forwardingNumber
      ? record.VendorName?.trim() || null
      : null,
  };
}

/** The Tracking URL beside a booking (Awbentry) URL: same host, /api/v1/Tracking/Tracking. */
export function trackingUrlFor(awbEntryUrl: string): string {
  const url = new URL(awbEntryUrl);
  url.pathname = url.pathname.replace(
    /\/[^/]+\/[^/]+\/?$/,
    '/Tracking/Tracking',
  );
  return url.toString();
}
