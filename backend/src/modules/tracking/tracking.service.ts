import {
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import {
  OTHER_PROVIDER_CODE,
  type ShipmentItemDto,
  type TrackingResultDto,
  type TrackingStatusCode,
} from '@nationwide/shared-types';
import { PrismaService } from '../../database/prisma.service';
import { ReviewsService } from '../reviews/reviews.service';
import { RedisService } from '../../database/redis.service';
import { ProviderAdapterRegistry } from '../provider-integration/provider-adapter.registry';
import type { NormalizedTrackingEvent } from '../provider-integration/interfaces/shipping-provider.interface';
import { NotificationsService } from '../notifications/notifications.service';
import { templateForTrackingStatus } from '../notifications/templates';
import { trackingCacheKey } from './tracking-cache-key';
import { carrierTrackingUrl } from './carrier-tracking-url';
import { otherCarrierFrom } from '../shipments/other-carrier';

const DEFAULT_PROVIDER_TIMEOUT_MS = 6000;
const DEFAULT_ACTIVE_TTL_SECONDS = 300;
const DEFAULT_TERMINAL_TTL_SECONDS = 86400;
const TERMINAL_STATUSES: TrackingStatusCode[] = ['DELIVERED'];

/** No forwarding number known (yet): nothing booked through admin > AWB, or not reported. */
const NO_FORWARDING = {
  forwardingNumber: null as string | null,
  forwardingCarrier: null as string | null,
  forwardingTrackingUrl: null as string | null,
};

/** Everything about the parcel that does not come from the scan feed: who sent it, what is in it,
 *  and which carrier is carrying it. Threaded through the builders so the DTO says the same thing
 *  on the live path, the cached path and the stale-data fallback. */
type ShipmentDetails = Pick<
  TrackingResultDto,
  | 'customerName'
  | 'consigneeName'
  | 'consigneePhone'
  | 'items'
  | 'carrier'
  | 'redirectUrl'
  | 'redirectTrackingNumber'
>;

@Injectable()
export class TrackingService {
  private readonly logger = new Logger(TrackingService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly providerRegistry: ProviderAdapterRegistry,
    private readonly configService: ConfigService,
    private readonly notificationsService: NotificationsService,
    private readonly reviews: ReviewsService,
  ) {}

  async getStatus(reference: string): Promise<TrackingResultDto> {
    const shipment = await this.findShipmentByReference(reference);
    if (!shipment) {
      return this.trackUnlinkedAwb(reference);
    }

    // Canonical from here down. Everything below — the cache key above all — must key off the
    // shipment's OWN number rather than whatever the customer typed: ShipmentsService busts the
    // cache with trackingCacheKey(internalTrackingNumber) after a manual override, so caching a
    // result under an AWB or an order id would leave that entry stale and unreachable.
    const internalTrackingNumber = shipment.internalTrackingNumber;

    const cacheKey = this.cacheKeyFor(internalTrackingNumber);
    const cached = await this.redis.cacheGet(cacheKey);
    if (cached) {
      return JSON.parse(cached) as TrackingResultDto;
    }

    // A shipment can accumulate one ExternalTrackingNumber row per reseller it has ever been
    // assigned to (see ShipmentsService.mapExternalTrackingNumber); only the row for the
    // shipment's *current* provider is the live mapping — picking index [0] would risk calling
    // the wrong adapter with a stale AWB left over from a previous reseller.
    const externalTrackingNumber = shipment.externalTrackingNumbers.find(
      (etn) => etn.providerId === shipment.providerId,
    );
    const forwarding = externalTrackingNumber
      ? await this.forwardingFor(
          shipment.orderId,
          externalTrackingNumber.externalTrackingNumber,
        )
      : NO_FORWARDING;
    const isOther =
      Boolean(externalTrackingNumber) &&
      shipment.provider.code === OTHER_PROVIDER_CODE;
    const details: ShipmentDetails = {
      customerName: shipment.order.customer.name,
      consigneeName: shipment.order.quote?.destName ?? null,
      consigneePhone: shipment.order.quote?.destPhone ?? null,
      items: (shipment.order.quote?.items as ShipmentItemDto[] | null) ?? [],
      carrier: externalTrackingNumber
        ? {
            code: shipment.provider.code,
            name: shipment.provider.name,
            trackingNumber: externalTrackingNumber.externalTrackingNumber,
            trackingUrl: carrierTrackingUrl(
              shipment.provider.code,
              externalTrackingNumber.externalTrackingNumber,
            ),
            ...forwarding,
          }
        : null,
      // An "Others" carrier: no feed to ask, so the tracking page sends the visitor to the link
      // staff saved with the AWB.
      redirectUrl: isOther
        ? (otherCarrierFrom(externalTrackingNumber?.rawMetadata)?.trackingUrl ??
          null)
        : null,
      // What the visitor pastes into that page.
      redirectTrackingNumber: isOther
        ? (forwarding.forwardingNumber ??
          externalTrackingNumber?.externalTrackingNumber ??
          null)
        : null,
    };

    if (!externalTrackingNumber) {
      // Shipment exists, but no carrier tracking number has been mapped yet (Section 3: staff
      // maps this manually, or a future real adapter's createShipment() call would set it).
      return this.buildDto(internalTrackingNumber, details, null, null, []);
    }

    if (details.redirectUrl) {
      // Nothing to sync: what we hold is any status staff set by hand, and the link.
      const dto = await this.buildDtoFromDb(
        internalTrackingNumber,
        details,
        shipment.id,
      );
      await this.cacheResult(cacheKey, dto);
      return dto;
    }

    const correlationId = randomUUID();
    const startedAt = Date.now();
    try {
      const adapter = this.providerRegistry.resolve(
        shipment.provider.adapterClass,
      );
      const result = await this.withTimeout(
        adapter.trackShipment(externalTrackingNumber.externalTrackingNumber),
        this.configService.get<number>('TRACKING_PROVIDER_TIMEOUT_MS') ??
          DEFAULT_PROVIDER_TIMEOUT_MS,
      );

      await this.logApiRequest({
        providerId: shipment.providerId,
        shipmentId: shipment.id,
        adapterClass: shipment.provider.adapterClass,
        latencyMs: Date.now() - startedAt,
        responseStatus: 200,
        responsePayload: result as unknown as Prisma.InputJsonValue,
      });

      await this.persistNewEvents(
        shipment.id,
        shipment.providerId,
        externalTrackingNumber.id,
        result.events,
        shipment.order.customerId,
        internalTrackingNumber,
      );

      // The reseller issued the network carrier's own waybill: keep it as the booking's
      // forwarding number (only where none is recorded yet) and show it on this answer.
      if (
        result.forwardingNumber &&
        details.carrier &&
        !details.carrier.forwardingNumber
      ) {
        await this.prisma.awbBooking.updateMany({
          where: {
            orderId: shipment.orderId,
            awbNo: {
              equals: externalTrackingNumber.externalTrackingNumber,
              mode: 'insensitive',
            },
            forwardingNo: null,
          },
          data: { forwardingNo: result.forwardingNumber },
        });
        const carrier =
          result.forwardingCarrier ?? details.carrier.forwardingCarrier ?? null;
        details.carrier = {
          ...details.carrier,
          forwardingNumber: result.forwardingNumber,
          forwardingCarrier: carrier,
          forwardingTrackingUrl: carrier
            ? carrierTrackingUrl(carrier, result.forwardingNumber)
            : null,
        };
      }
    } catch (error) {
      await this.logApiRequest({
        providerId: shipment.providerId,
        shipmentId: shipment.id,
        adapterClass: shipment.provider.adapterClass,
        latencyMs: Date.now() - startedAt,
        responseStatus: null,
        responsePayload: {
          error: error instanceof Error ? error.message : String(error),
        },
      });
      this.logger.error(
        `Provider lookup failed for ${internalTrackingNumber} [correlationId=${correlationId}]`,
        error instanceof Error ? error.stack : String(error),
      );
      return this.buildFallbackDto(
        internalTrackingNumber,
        details,
        shipment.id,
      );
    }

    const dto = await this.buildDtoFromDb(
      internalTrackingNumber,
      details,
      shipment.id,
    );
    await this.cacheResult(cacheKey, dto);
    return dto;
  }

  /**
   * A carrier AWB that no order in our system carries yet: shipments booked with ICL directly,
   * or ones staff have not linked to an order. Ask the live tracking provider for it instead of
   * answering "not found" for a parcel the carrier knows about. Nothing is persisted (there is no
   * shipment row to hang events on), and no customer details are exposed because there are none.
   */
  private async trackUnlinkedAwb(
    reference: string,
  ): Promise<TrackingResultDto> {
    const awb = reference.trim();
    const notFound = new NotFoundException(`Tracking number ${awb} not found`);
    // Our own numbers (NW-...) and order uuids never reach a carrier; only AWB-shaped input does.
    if (!/^[A-Za-z0-9]{6,20}$/.test(awb) || /^NW/i.test(awb)) throw notFound;

    // Every reseller with a live tracking feed: ICL, and World First, Atlantic and United
    // Express (the Xpresion adapters). Manual and stub rows never answer, so they are skipped.
    const candidates = (
      await this.prisma.shippingProvider.findMany({
        where: { isActive: true },
        orderBy: { createdAt: 'asc' },
      })
    ).filter(
      (p) =>
        p.adapterClass === 'ICLShippingProviderAdapter' ||
        p.adapterClass.startsWith('XpresionShippingProviderAdapter:'),
    );
    if (candidates.length === 0) throw notFound;

    const cacheKey = this.cacheKeyFor(`AWB:${awb.toUpperCase()}`);
    const cached = await this.redis.cacheGet(cacheKey);
    if (cached) return JSON.parse(cached) as TrackingResultDto;

    // Ask them all at once: an AWB belongs to one reseller and the rest answer "unknown AWB",
    // which is indistinguishable from an outage here. The first (in provider order) with scans wins.
    const timeoutMs =
      this.configService.get<number>('TRACKING_PROVIDER_TIMEOUT_MS') ??
      DEFAULT_PROVIDER_TIMEOUT_MS;
    const answers = await Promise.allSettled(
      candidates.map((candidate) =>
        this.withTimeout(
          this.providerRegistry
            .resolve(candidate.adapterClass)
            .trackShipment(awb),
          timeoutMs,
        ),
      ),
    );
    let provider: (typeof candidates)[number] | null = null;
    let events: NormalizedTrackingEvent[] = [];
    answers.forEach((answer, index) => {
      if (answer.status === 'rejected') {
        this.logger.warn(
          `Unlinked AWB lookup of ${awb} with ${candidates[index].code} failed: ${answer.reason instanceof Error ? answer.reason.message : String(answer.reason)}`,
        );
      } else if (!provider && answer.value.events.length > 0) {
        provider = candidates[index];
        events = answer.value.events;
      }
    });
    if (!provider) throw notFound;
    const found: (typeof candidates)[number] = provider;

    const statuses = await this.prisma.trackingStatus.findMany();
    const labelByCode = new Map(statuses.map((s) => [s.code, s.displayLabel]));
    const current = events[events.length - 1].status;

    const dto = this.buildDto(
      awb,
      {
        customerName: '—',
        consigneeName: null,
        consigneePhone: null,
        items: [],
        carrier: {
          code: found.code,
          name: found.name,
          trackingNumber: awb,
          trackingUrl: carrierTrackingUrl(found.code, awb),
          ...NO_FORWARDING,
        },
      },
      current,
      new Date(),
      events.map((event) => ({
        status: event.status,
        displayLabel: labelByCode.get(event.status) ?? event.rawStatus,
        eventTime: event.eventTime.toISOString(),
        location: event.location,
        localClock: true,
      })),
    );
    await this.cacheResult(cacheKey, dto);
    return dto;
  }

  /**
   * Resolve whatever the customer pasted into a shipment.
   *
   * The lookup used to be `findUnique({ internalTrackingNumber })` and nothing else, while every
   * entry point invites more than that: the search box says "Order ID / Tracking ID" and the
   * homepage hero says "Use the Order ID from your confirmation, or the carrier tracking ID".
   * Two of those three simply returned "not found", and a number typed in lower case or pasted
   * with a trailing space failed as well — the reference is minted upper case (NW-26-000123).
   *
   * Order of preference is deliberate: our own number first (the one notifications hand out and
   * the only one guaranteed unique), then the carrier AWB, then the order id. A shipment is
   * looked up by at most three cheap indexed queries, and only when the earlier ones miss.
   */
  /**
   * The forwarding number for a booked AWB: the network carrier's own waybill, which the reseller
   * reports when the AWB is booked (admin > AWB). The carrier comes from the booking's own
   * request, so the link goes to that carrier's tracking page (DHL, FedEx, UPS...).
   */
  private async forwardingFor(
    orderId: string,
    awb: string,
  ): Promise<typeof NO_FORWARDING> {
    const booking = await this.prisma.awbBooking.findFirst({
      where: {
        orderId,
        awbNo: { equals: awb, mode: 'insensitive' },
        forwardingNo: { not: null },
      },
      orderBy: { createdAt: 'desc' },
      select: { forwardingNo: true, request: true },
    });
    const number = booking?.forwardingNo?.trim();
    if (!booking || !number) return NO_FORWARDING;
    const request =
      booking.request &&
      typeof booking.request === 'object' &&
      !Array.isArray(booking.request)
        ? (booking.request as Record<string, unknown>)
        : {};
    const vendor =
      typeof request.VendorName === 'string' && request.VendorName.trim()
        ? request.VendorName.trim()
        : null;
    return {
      forwardingNumber: number,
      forwardingCarrier: vendor,
      forwardingTrackingUrl: vendor ? carrierTrackingUrl(vendor, number) : null,
    };
  }

  /** The order a forwarding number was booked for, or null. */
  private async orderIdForForwardingNumber(
    reference: string,
  ): Promise<string | null> {
    if (!/^[A-Za-z0-9]{6,30}$/.test(reference)) return null;
    const booking = await this.prisma.awbBooking.findFirst({
      where: {
        forwardingNo: { equals: reference, mode: 'insensitive' },
        orderId: { not: null },
      },
      orderBy: { createdAt: 'desc' },
      select: { orderId: true },
    });
    return booking?.orderId ?? null;
  }

  private findShipmentByReference(reference: string) {
    const trimmed = reference.trim();
    if (!trimmed) return Promise.resolve(null);

    const include = {
      provider: true,
      externalTrackingNumbers: true,
      order: {
        select: {
          customerId: true,
          customer: { select: { name: true } },
          // Contents live on the quote the order was accepted from — the commercial-invoice
          // lines the customer (or the pickup partner at the door) filled in. destName/destPhone
          // are the consignee, on the same row regardless of which flow booked the shipment (see
          // pickup-requests.service.ts's recipientToQuoteData).
          quote: { select: { items: true, destName: true, destPhone: true } },
        },
      },
    } as const;

    return this.prisma.shipment
      .findUnique({
        where: { internalTrackingNumber: trimmed.toUpperCase() },
        include,
      })
      .then(
        (byInternal) =>
          byInternal ??
          this.prisma.shipment.findFirst({
            where: {
              externalTrackingNumbers: {
                some: {
                  externalTrackingNumber: {
                    equals: trimmed,
                    mode: 'insensitive',
                  },
                },
              },
            },
            include,
          }),
      )
      .then(async (found) => {
        if (found) return found;
        // The forwarding number (the DHL / FedEx waybill behind a reseller AWB), which is what
        // a recipient abroad often has: find the order it was booked for.
        const orderId = await this.orderIdForForwardingNumber(trimmed);
        return orderId
          ? this.prisma.shipment.findFirst({
              where: { orderId },
              include,
              orderBy: { createdAt: 'asc' },
            })
          : null;
      })
      .then(
        (found) =>
          found ??
          // Order ids are uuids, so this only ever matches a full one — the truncated 8-character
          // form the tables display is not a lookup key and must not be treated as one.
          this.prisma.shipment.findFirst({
            where: { orderId: trimmed },
            include,
            orderBy: { createdAt: 'asc' },
          }),
      );
  }

  private async buildFallbackDto(
    internalTrackingNumber: string,
    details: ShipmentDetails,
    shipmentId: string,
  ): Promise<TrackingResultDto> {
    const hasPriorData =
      (await this.prisma.trackingEvent.count({ where: { shipmentId } })) > 0;
    if (!hasPriorData) {
      throw new ServiceUnavailableException(
        'Temporarily unable to fetch live tracking status. Please try again shortly.',
      );
    }
    // Serve the last-known state rather than an error page (Section 4 reliability NFR) — the
    // lastUpdated timestamp in the response communicates staleness to the customer.
    return this.buildDtoFromDb(internalTrackingNumber, details, shipmentId);
  }

  private async persistNewEvents(
    shipmentId: string,
    providerId: string,
    externalTrackingNumberId: string,
    events: NormalizedTrackingEvent[],
    customerId: string,
    internalTrackingNumber: string,
  ): Promise<void> {
    if (events.length === 0) {
      return;
    }

    const statuses = await this.prisma.trackingStatus.findMany();
    const statusIdByCode = new Map(statuses.map((s) => [s.code, s.id]));

    const latest = await this.prisma.trackingEvent.findFirst({
      where: { shipmentId },
      orderBy: { eventTime: 'desc' },
    });
    await this.correctStoredStatuses(
      shipmentId,
      externalTrackingNumberId,
      events,
      statusIdByCode,
      customerId,
      internalTrackingNumber,
    );
    const newEvents = latest
      ? events.filter((event) => event.eventTime > latest.eventTime)
      : events;

    if (newEvents.length === 0) {
      return;
    }

    await this.prisma.$transaction([
      this.prisma.trackingEvent.createMany({
        data: newEvents.map((event) => {
          const canonicalStatusId = statusIdByCode.get(event.status);
          if (!canonicalStatusId) {
            throw new Error(
              `Unknown canonical tracking status code: ${event.status}`,
            );
          }
          return {
            shipmentId,
            providerId,
            externalTrackingNumberId,
            rawStatus: event.rawStatus,
            canonicalStatusId,
            eventTime: event.eventTime,
            location: event.location,
            // Prisma.DbNull, not null: on the Postgres connector a bare `null` in a nullable
            // Json column is ambiguous (JSON `null` vs SQL NULL) and rejected at the type level.
            // DbNull is the SQL NULL the Mongo connector used to write for a plain null.
            rawPayload: event.rawPayload ?? Prisma.DbNull,
          };
        }),
      }),
      this.prisma.shipment.update({
        where: { id: shipmentId },
        data: {
          currentStatus: newEvents[newEvents.length - 1].status,
          lastSyncedAt: new Date(),
        },
      }),
    ]);

    await this.notificationsService.enqueue(
      customerId,
      'WHATSAPP',
      templateForTrackingStatus(newEvents[newEvents.length - 1].status),
      { trackingNumber: internalTrackingNumber },
    );

    // Delivery is the moment to ask, while the experience is fresh. Idempotent and non-throwing,
    // so a status that flaps or a re-sync cannot mail the customer twice and a mail outage
    // cannot fail the status update that already happened.
    if (newEvents[newEvents.length - 1].status === 'DELIVERED') {
      await this.reviews.requestFeedback(shipmentId);
    }
  }

  /**
   * Scans saved earlier under a status we have since learned to read properly. Only events
   * newer than the latest are appended, so a scan once stored as "In Transit" would stay that
   * way for good: "Proof of Delivery" was, which kept a delivered parcel on "Out for delivery".
   * Matching on the same time and the same carrier wording, the stored scan takes the corrected
   * status, and the shipment's current status follows (a late delivery is announced as usual).
   */
  private async correctStoredStatuses(
    shipmentId: string,
    externalTrackingNumberId: string,
    events: NormalizedTrackingEvent[],
    statusIdByCode: Map<string, string>,
    customerId: string,
    internalTrackingNumber: string,
  ): Promise<void> {
    const stored = await this.prisma.trackingEvent.findMany({
      where: { shipmentId, externalTrackingNumberId },
      select: {
        id: true,
        eventTime: true,
        rawStatus: true,
        canonicalStatusId: true,
      },
    });
    const corrections: { id: string; canonicalStatusId: string }[] = [];
    for (const event of events) {
      const canonicalStatusId = statusIdByCode.get(event.status);
      if (!canonicalStatusId) continue;
      const match = stored.find(
        (row) =>
          row.eventTime.getTime() === event.eventTime.getTime() &&
          row.rawStatus === event.rawStatus,
      );
      if (match && match.canonicalStatusId !== canonicalStatusId) {
        corrections.push({ id: match.id, canonicalStatusId });
      }
    }
    if (corrections.length === 0) return;

    await this.prisma.$transaction(
      corrections.map((fix) =>
        this.prisma.trackingEvent.update({
          where: { id: fix.id },
          data: { canonicalStatusId: fix.canonicalStatusId },
        }),
      ),
    );

    const [shipment, newest] = await Promise.all([
      this.prisma.shipment.findUniqueOrThrow({ where: { id: shipmentId } }),
      this.prisma.trackingEvent.findFirst({
        where: { shipmentId },
        orderBy: { eventTime: 'desc' },
        include: { canonicalStatus: true },
      }),
    ]);
    if (!newest) return;
    const status = newest.canonicalStatus.code as TrackingStatusCode;
    if (shipment.currentStatus === status) return;

    await this.prisma.shipment.update({
      where: { id: shipmentId },
      data: { currentStatus: status, lastSyncedAt: new Date() },
    });
    this.logger.log(
      `Corrected ${internalTrackingNumber}: ${shipment.currentStatus ?? 'none'} -> ${status}`,
    );
    await this.notificationsService.enqueue(
      customerId,
      'WHATSAPP',
      templateForTrackingStatus(status),
      { trackingNumber: internalTrackingNumber },
    );
    if (status === 'DELIVERED') {
      await this.reviews.requestFeedback(shipmentId);
    }
  }

  private async buildDtoFromDb(
    internalTrackingNumber: string,
    details: ShipmentDetails,
    shipmentId: string,
  ): Promise<TrackingResultDto> {
    const [shipment, events] = await Promise.all([
      this.prisma.shipment.findUniqueOrThrow({ where: { id: shipmentId } }),
      this.prisma.trackingEvent.findMany({
        where: { shipmentId },
        include: { canonicalStatus: true },
        orderBy: { eventTime: 'asc' },
      }),
    ]);

    return this.buildDto(
      internalTrackingNumber,
      details,
      shipment.currentStatus as TrackingStatusCode | null,
      shipment.lastSyncedAt,
      events.map((event) => ({
        status: event.canonicalStatus.code as TrackingStatusCode,
        displayLabel: event.canonicalStatus.displayLabel,
        eventTime: event.eventTime.toISOString(),
        location: event.location,
        // A staff override is a real moment in time; a carrier scan is the clock at its location.
        localClock: event.rawStatus !== 'MANUAL_OVERRIDE',
      })),
    );
  }

  private buildDto(
    internalTrackingNumber: string,
    details: ShipmentDetails,
    currentStatus: TrackingStatusCode | null,
    lastUpdated: Date | null,
    events: TrackingResultDto['events'],
  ): TrackingResultDto {
    return {
      internalTrackingNumber,
      ...details,
      currentStatus,
      currentStatusLabel: currentStatus
        ? (events.find((e) => e.status === currentStatus)?.displayLabel ??
          currentStatus)
        : 'Tracking not yet available',
      lastUpdated: lastUpdated ? lastUpdated.toISOString() : null,
      events,
    };
  }

  private async cacheResult(
    cacheKey: string,
    dto: TrackingResultDto,
  ): Promise<void> {
    const isTerminal =
      dto.currentStatus && TERMINAL_STATUSES.includes(dto.currentStatus);
    const ttlSeconds = isTerminal
      ? (this.configService.get<number>(
          'TRACKING_CACHE_TTL_TERMINAL_SECONDS',
        ) ?? DEFAULT_TERMINAL_TTL_SECONDS)
      : (this.configService.get<number>('TRACKING_CACHE_TTL_ACTIVE_SECONDS') ??
        DEFAULT_ACTIVE_TTL_SECONDS);

    await this.redis.cacheSet(cacheKey, JSON.stringify(dto), ttlSeconds);
  }

  private cacheKeyFor(internalTrackingNumber: string): string {
    return trackingCacheKey(internalTrackingNumber);
  }

  private async logApiRequest(entry: {
    providerId: string;
    shipmentId: string;
    adapterClass: string;
    latencyMs: number;
    responseStatus: number | null;
    responsePayload: Prisma.InputJsonValue;
  }): Promise<void> {
    // Observability logging must never break the actual tracking lookup — swallow failures.
    try {
      await this.prisma.apiRequestLog.create({
        data: {
          providerId: entry.providerId,
          shipmentId: entry.shipmentId,
          requestUrl: `adapter:${entry.adapterClass}#trackShipment`,
          responseStatus: entry.responseStatus,
          responsePayload: entry.responsePayload,
          latencyMs: entry.latencyMs,
        },
      });
    } catch (error) {
      this.logger.warn(
        `Failed to write api_request_logs entry: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  private async withTimeout<T>(
    promise: Promise<T>,
    timeoutMs: number,
  ): Promise<T> {
    let timer: ReturnType<typeof setTimeout>;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => reject(new Error('Provider call timed out')),
        timeoutMs,
      );
    });
    try {
      return await Promise.race([promise, timeout]);
    } finally {
      clearTimeout(timer!);
    }
  }
}
