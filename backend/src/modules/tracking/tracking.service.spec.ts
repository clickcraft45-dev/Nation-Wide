import { NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { TrackingService } from './tracking.service';

const CANONICAL_STATUSES = [
  { id: 'status-picked-up', code: 'PICKED_UP', displayLabel: 'Picked Up' },
  { id: 'status-in-transit', code: 'IN_TRANSIT', displayLabel: 'In Transit' },
  { id: 'status-delivered', code: 'DELIVERED', displayLabel: 'Delivered' },
];

const baseShipment = {
  id: 'shipment-1',
  // The response and the cache key are both taken from the shipment's own number, never from the
  // string the caller passed in — getStatus now accepts an AWB or an order id too.
  internalTrackingNumber: 'NW-1',
  providerId: 'provider-1',
  provider: {
    id: 'provider-1',
    code: 'DHL',
    name: 'DHL Express',
    adapterClass: 'StubShippingProviderAdapter',
  },
  order: {
    customerId: 'customer-1',
    customer: { name: 'Asha Menon' },
    quote: {
      items: [{ description: 'Saree', quantity: 2, unitValue: 1200 }],
      destName: 'Travis Head',
      destPhone: '+911234567890',
    },
  },
};

describe('TrackingService', () => {
  let prisma: {
    shipment: {
      findUnique: jest.Mock;
      findFirst: jest.Mock;
      findUniqueOrThrow: jest.Mock;
      update: jest.Mock;
    };
    trackingEvent: {
      count: jest.Mock;
      findFirst: jest.Mock;
      findMany: jest.Mock;
      createMany: jest.Mock;
      update: jest.Mock;
    };
    trackingStatus: { findMany: jest.Mock };
    apiRequestLog: { create: jest.Mock };
    awbBooking: { findFirst: jest.Mock; updateMany: jest.Mock };
    $transaction: jest.Mock;
  };
  let redis: { cacheGet: jest.Mock; cacheSet: jest.Mock };
  let providerRegistry: { resolve: jest.Mock };
  let configService: { get: jest.Mock };
  let notificationsService: { enqueue: jest.Mock };
  let service: TrackingService;

  beforeEach(() => {
    prisma = {
      shipment: {
        findUnique: jest.fn(),
        // The AWB and order-id fallbacks getStatus tries when the internal number misses.
        findFirst: jest.fn().mockResolvedValue(null),
        findUniqueOrThrow: jest.fn().mockResolvedValue({
          id: 'shipment-1',
          currentStatus: null,
          lastSyncedAt: null,
        }),
        update: jest.fn(),
      },
      trackingEvent: {
        count: jest.fn().mockResolvedValue(0),
        findFirst: jest.fn().mockResolvedValue(null),
        findMany: jest.fn().mockResolvedValue([]),
        createMany: jest.fn(),
        update: jest.fn(),
      },
      trackingStatus: {
        findMany: jest.fn().mockResolvedValue(CANONICAL_STATUSES),
      },
      apiRequestLog: { create: jest.fn().mockResolvedValue(undefined) },
      // No AWB booked through admin > AWB unless a test says so.
      awbBooking: {
        findFirst: jest.fn().mockResolvedValue(null),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      $transaction: jest.fn().mockResolvedValue(undefined),
    };
    redis = {
      cacheGet: jest.fn().mockResolvedValue(null),
      cacheSet: jest.fn(),
    };
    providerRegistry = { resolve: jest.fn() };
    configService = { get: jest.fn().mockReturnValue(undefined) };
    notificationsService = { enqueue: jest.fn().mockResolvedValue(undefined) };

    service = new TrackingService(
      prisma as never,
      redis as never,
      providerRegistry as never,
      configService as never,
      notificationsService as never,
      { requestFeedback: jest.fn().mockResolvedValue(undefined) } as never,
    );
  });

  describe('an AWB no order carries', () => {
    const iclProvider = {
      id: 'icl',
      code: 'ICL',
      name: 'ICL',
      adapterClass: 'ICLShippingProviderAdapter',
    };
    beforeEach(() => {
      prisma.shipment.findUnique.mockResolvedValue(null);
      (prisma as unknown as Record<string, unknown>).shippingProvider = {
        findMany: jest.fn().mockResolvedValue([iclProvider]),
      };
    });

    it('asks the live provider and returns its timeline', async () => {
      const trackShipment = jest.fn().mockResolvedValue({
        events: [
          {
            status: 'PICKED_UP',
            rawStatus: 'Booked',
            location: 'DELHI',
            eventTime: new Date('2026-11-01T10:00:00Z'),
          },
          {
            status: 'DELIVERED',
            rawStatus: 'DELIVERED',
            location: 'NEW YORK',
            eventTime: new Date('2026-11-06T15:00:00Z'),
          },
        ],
      });
      providerRegistry.resolve.mockReturnValue({ trackShipment });

      const result = await service.getStatus(' 6003770226 ');

      expect(trackShipment).toHaveBeenCalledWith('6003770226');
      expect(result.internalTrackingNumber).toBe('6003770226');
      expect(result.currentStatus).toBe('DELIVERED');
      expect(result.events).toHaveLength(2);
      expect(result.carrier?.trackingNumber).toBe('6003770226');
      expect(redis.cacheSet).toHaveBeenCalledWith(
        'tracking:AWB:6003770226',
        expect.any(String),
        expect.any(Number),
      );
    });

    it('finds an AWB that belongs to another reseller than the first', async () => {
      const atlantic = {
        id: 'atl',
        code: 'ATLANTIC',
        name: 'Atlantic',
        adapterClass: 'XpresionShippingProviderAdapter:ATLANTIC',
      };
      const manual = {
        id: 'man',
        code: 'WF',
        name: 'World First',
        adapterClass: 'ManualAdapter',
      };
      (
        prisma as unknown as Record<string, { findMany: jest.Mock }>
      ).shippingProvider.findMany.mockResolvedValue([
        iclProvider,
        manual,
        atlantic,
      ]);
      const events = [
        {
          status: 'IN_TRANSIT',
          rawStatus: 'In Transit',
          location: 'DUBAI',
          eventTime: new Date('2026-11-02T10:00:00Z'),
        },
      ];
      providerRegistry.resolve.mockImplementation((adapterClass: string) => ({
        trackShipment: jest
          .fn()
          .mockImplementation(() =>
            adapterClass.endsWith(':ATLANTIC')
              ? Promise.resolve({ events })
              : Promise.reject(new Error('AWB does not exist..!')),
          ),
      }));

      const result = await service.getStatus('A1B2C3D4E5');

      expect(result.carrier?.code).toBe('ATLANTIC');
      expect(providerRegistry.resolve).not.toHaveBeenCalledWith(
        'ManualAdapter',
      );
    });

    it('is not found when the provider does not know the AWB', async () => {
      providerRegistry.resolve.mockReturnValue({
        trackShipment: jest
          .fn()
          .mockRejectedValue(new Error('AWB does not exist..!')),
      });

      await expect(service.getStatus('982547327')).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  it('throws NotFoundException for an unknown tracking number', async () => {
    prisma.shipment.findUnique.mockResolvedValue(null);

    await expect(service.getStatus('NW-UNKNOWN')).rejects.toThrow(
      NotFoundException,
    );
    expect(redis.cacheGet).not.toHaveBeenCalled();
  });

  // Every entry point offers more than the internal number — the search box says "Order ID /
  // Tracking ID" and the hero says "the Order ID from your confirmation, or the carrier tracking
  // ID". Those used to be a flat 404, which read to a customer as "tracking is broken".
  describe('accepts any reference the UI offers', () => {
    beforeEach(() => {
      prisma.shipment.findUnique.mockResolvedValue(null);
      prisma.shipment.findFirst.mockResolvedValue(null);
    });

    it('uppercases and trims a pasted internal number', async () => {
      prisma.shipment.findUnique.mockResolvedValue({
        ...baseShipment,
        externalTrackingNumbers: [],
      });

      await service.getStatus('  nw-1 ');

      expect(prisma.shipment.findUnique).toHaveBeenCalledWith(
        expect.objectContaining({ where: { internalTrackingNumber: 'NW-1' } }),
      );
    });

    it('falls back to the carrier AWB, then to the order id', async () => {
      await expect(service.getStatus('ICL-999')).rejects.toThrow(
        NotFoundException,
      );

      const [awbQuery, orderQuery] = prisma.shipment.findFirst.mock.calls;
      expect(awbQuery[0].where).toEqual({
        externalTrackingNumbers: {
          some: {
            externalTrackingNumber: { equals: 'ICL-999', mode: 'insensitive' },
          },
        },
      });
      expect(orderQuery[0].where).toEqual({ orderId: 'ICL-999' });
    });

    it('reports the canonical number, and caches under it, whatever was typed', async () => {
      prisma.shipment.findFirst.mockResolvedValueOnce({
        ...baseShipment,
        externalTrackingNumbers: [],
      });

      const result = await service.getStatus('ICL-1');

      // Caching under the typed alias would strand the entry: ShipmentsService busts
      // `tracking:<internalTrackingNumber>` after a manual override and would never reach it.
      expect(result.internalTrackingNumber).toBe('NW-1');
      expect(redis.cacheGet).toHaveBeenCalledWith('tracking:NW-1');
    });
  });

  it('returns the cached result on a cache hit without calling the provider', async () => {
    prisma.shipment.findUnique.mockResolvedValue({
      ...baseShipment,
      externalTrackingNumbers: [
        {
          id: 'ext-1',
          providerId: 'provider-1',
          externalTrackingNumber: 'ICL-1',
        },
      ],
    });
    const cachedDto = {
      internalTrackingNumber: 'NW-1',
      currentStatus: 'DELIVERED',
      currentStatusLabel: 'Delivered',
      lastUpdated: '2026-01-01T00:00:00.000Z',
      events: [],
    };
    redis.cacheGet.mockResolvedValue(JSON.stringify(cachedDto));

    const result = await service.getStatus('NW-1');

    expect(result).toEqual(cachedDto);
    expect(providerRegistry.resolve).not.toHaveBeenCalled();
  });

  it('returns "not yet available" without calling the provider when no external number is mapped', async () => {
    prisma.shipment.findUnique.mockResolvedValue({
      ...baseShipment,
      externalTrackingNumbers: [],
    });

    const result = await service.getStatus('NW-1');

    expect(result).toEqual({
      internalTrackingNumber: 'NW-1',
      customerName: 'Asha Menon',
      consigneeName: 'Travis Head',
      consigneePhone: '+911234567890',
      items: [{ description: 'Saree', quantity: 2, unitValue: 1200 }],
      // No AWB mapped yet, so there is no carrier page to send anyone to.
      carrier: null,
      currentStatus: null,
      currentStatusLabel: 'Tracking not yet available',
      lastUpdated: null,
      events: [],
      redirectUrl: null,
      redirectTrackingNumber: null,
    });
    expect(providerRegistry.resolve).not.toHaveBeenCalled();
    expect(redis.cacheSet).not.toHaveBeenCalled();
  });

  it('answers an Others AWB with its tracking link, without asking any carrier', async () => {
    prisma.shipment.findUnique.mockResolvedValue({
      ...baseShipment,
      provider: {
        ...baseShipment.provider,
        code: 'OTHER',
        name: 'Others',
        adapterClass: 'ManualAdapter',
      },
      externalTrackingNumbers: [
        {
          id: 'etn-other',
          providerId: 'provider-1',
          externalTrackingNumber: 'AB123456',
          rawMetadata: {
            otherCarrierName: 'Aramex',
            otherCarrierTrackingUrl: 'https://www.aramex.com/track',
          },
        },
      ],
    });
    prisma.shipment.findUniqueOrThrow.mockResolvedValue({
      currentStatus: null,
      lastSyncedAt: null,
    });
    prisma.trackingEvent.findMany.mockResolvedValue([]);

    const result = await service.getStatus('NW-1');

    expect(result.redirectUrl).toBe('https://www.aramex.com/track');
    // The number they paste into Aramex's page.
    expect(result.redirectTrackingNumber).toBe('AB123456');
    expect(providerRegistry.resolve).not.toHaveBeenCalled();
  });

  it('names the sender, its contents, and a deep link to the carrier page for the mapped AWB', async () => {
    prisma.shipment.findUnique.mockResolvedValue({
      ...baseShipment,
      externalTrackingNumbers: [
        {
          id: 'ext-1',
          providerId: 'provider-1',
          externalTrackingNumber: 'JD0123456789',
        },
      ],
    });
    providerRegistry.resolve.mockReturnValue({
      trackShipment: jest.fn().mockResolvedValue({ events: [] }),
    });

    const result = await service.getStatus('NW-1');

    expect(result.customerName).toBe('Asha Menon');
    expect(result.consigneeName).toBe('Travis Head');
    expect(result.consigneePhone).toBe('+911234567890');
    expect(result.items).toEqual([
      { description: 'Saree', quantity: 2, unitValue: 1200 },
    ]);
    expect(result.carrier).toEqual({
      code: 'DHL',
      name: 'DHL Express',
      trackingNumber: 'JD0123456789',
      trackingUrl:
        'https://www.dhl.com/in-en/home/tracking/tracking-express.html?submit=1&tracking-id=JD0123456789',
      forwardingNumber: null,
      forwardingCarrier: null,
      forwardingTrackingUrl: null,
    });
  });

  it('shows the forwarding number behind a booked AWB, linked to that carrier', async () => {
    prisma.shipment.findUnique.mockResolvedValue({
      ...baseShipment,
      externalTrackingNumbers: [
        {
          id: 'ext-1',
          providerId: 'provider-1',
          externalTrackingNumber: '50012345',
        },
      ],
    });
    prisma.awbBooking.findFirst.mockResolvedValue({
      forwardingNo: ' 1234567890 ',
      request: { VendorName: 'DHL', ServiceName: 'EXPRESS' },
    });
    providerRegistry.resolve.mockReturnValue({
      trackShipment: jest.fn().mockResolvedValue({ events: [] }),
    });

    const result = await service.getStatus('NW-1');

    expect(prisma.awbBooking.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          awbNo: { equals: '50012345', mode: 'insensitive' },
        }),
      }),
    );
    expect(result.carrier).toEqual(
      expect.objectContaining({
        forwardingNumber: '1234567890',
        forwardingCarrier: 'DHL',
        forwardingTrackingUrl:
          'https://www.dhl.com/in-en/home/tracking/tracking-express.html?submit=1&tracking-id=1234567890',
      }),
    );
  });

  it('keeps the carrier waybill a reseller reports while tracking, and shows it', async () => {
    prisma.shipment.findUnique.mockResolvedValue({
      ...baseShipment,
      orderId: 'order-1',
      externalTrackingNumbers: [
        {
          id: 'ext-1',
          providerId: 'provider-1',
          externalTrackingNumber: '300002297',
        },
      ],
    });
    providerRegistry.resolve.mockReturnValue({
      trackShipment: jest.fn().mockResolvedValue({
        events: [],
        forwardingNumber: '771234567890',
        forwardingCarrier: 'FEDEX',
      }),
    });

    const result = await service.getStatus('NW-1');

    expect(prisma.awbBooking.updateMany).toHaveBeenCalledWith({
      where: {
        orderId: 'order-1',
        awbNo: { equals: '300002297', mode: 'insensitive' },
        forwardingNo: null,
      },
      data: { forwardingNo: '771234567890' },
    });
    expect(result.carrier).toEqual(
      expect.objectContaining({
        forwardingNumber: '771234567890',
        forwardingCarrier: 'FEDEX',
        forwardingTrackingUrl:
          'https://www.fedex.com/fedextrack/?trknbr=771234567890',
      }),
    );
  });

  it('finds the shipment from its forwarding number', async () => {
    prisma.shipment.findUnique.mockResolvedValue(null);
    prisma.awbBooking.findFirst.mockResolvedValueOnce({ orderId: 'order-1' });
    prisma.shipment.findFirst
      .mockResolvedValueOnce(null) // not a carrier AWB
      .mockResolvedValueOnce({ ...baseShipment, externalTrackingNumbers: [] });

    const result = await service.getStatus('1234567890');

    expect(prisma.shipment.findFirst).toHaveBeenLastCalledWith(
      expect.objectContaining({ where: { orderId: 'order-1' } }),
    );
    expect(result.internalTrackingNumber).toBe(
      baseShipment.internalTrackingNumber,
    );
  });

  it('fetches from the provider on a cache miss, persists new events, and caches the result', async () => {
    prisma.shipment.findUnique.mockResolvedValue({
      ...baseShipment,
      externalTrackingNumbers: [
        {
          id: 'ext-1',
          providerId: 'provider-1',
          externalTrackingNumber: 'ICL-1',
        },
      ],
    });
    const eventTime = new Date('2026-01-01T00:00:00.000Z');
    providerRegistry.resolve.mockReturnValue({
      trackShipment: jest.fn().mockResolvedValue({
        events: [
          {
            status: 'PICKED_UP',
            rawStatus: 'PICKED_UP',
            eventTime,
            location: 'Mumbai',
          },
        ],
      }),
    });
    prisma.shipment.findUniqueOrThrow.mockResolvedValue({
      id: 'shipment-1',
      currentStatus: 'PICKED_UP',
      lastSyncedAt: eventTime,
    });
    prisma.trackingEvent.findMany.mockResolvedValue([
      {
        canonicalStatus: { code: 'PICKED_UP', displayLabel: 'Picked Up' },
        eventTime,
        location: 'Mumbai',
      },
    ]);

    let updateCallArgs:
      | {
          where: { id: string };
          data: { currentStatus: string; lastSyncedAt: Date };
        }
      | undefined;
    prisma.shipment.update.mockImplementation(
      (args: {
        where: { id: string };
        data: { currentStatus: string; lastSyncedAt: Date };
      }) => {
        updateCallArgs = args;
        return Promise.resolve(args);
      },
    );

    let apiRequestLogArgs:
      | {
          data: {
            providerId: string;
            shipmentId: string;
            responseStatus: number | null;
          };
        }
      | undefined;
    prisma.apiRequestLog.create.mockImplementation(
      (args: {
        data: {
          providerId: string;
          shipmentId: string;
          responseStatus: number | null;
        };
      }) => {
        apiRequestLogArgs = args;
        return Promise.resolve(args);
      },
    );

    const result = await service.getStatus('NW-1');

    expect(providerRegistry.resolve).toHaveBeenCalledWith(
      'StubShippingProviderAdapter',
    );
    expect(prisma.trackingEvent.createMany).toHaveBeenCalledWith({
      data: [
        expect.objectContaining({
          shipmentId: 'shipment-1',
          canonicalStatusId: 'status-picked-up',
          rawStatus: 'PICKED_UP',
        }),
      ],
    });

    expect(updateCallArgs?.where).toEqual({ id: 'shipment-1' });
    expect(updateCallArgs?.data.currentStatus).toBe('PICKED_UP');
    expect(updateCallArgs?.data.lastSyncedAt).toBeInstanceOf(Date);
    expect(result.currentStatus).toBe('PICKED_UP');
    expect(redis.cacheSet).toHaveBeenCalledWith(
      'tracking:NW-1',
      expect.any(String),
      300, // default active TTL
    );
    expect(apiRequestLogArgs?.data).toMatchObject({
      providerId: 'provider-1',
      shipmentId: 'shipment-1',
      responseStatus: 200,
    });
    expect(notificationsService.enqueue).toHaveBeenCalledWith(
      'customer-1',
      'WHATSAPP',
      'pickup_confirmation',
      { trackingNumber: 'NW-1' },
    );
  });

  it('does not persist events that are not newer than the latest known event', async () => {
    prisma.shipment.findUnique.mockResolvedValue({
      ...baseShipment,
      externalTrackingNumbers: [
        {
          id: 'ext-1',
          providerId: 'provider-1',
          externalTrackingNumber: 'ICL-1',
        },
      ],
    });
    const oldEventTime = new Date('2026-01-01T00:00:00.000Z');
    prisma.trackingEvent.findFirst.mockResolvedValue({
      eventTime: oldEventTime,
    });
    providerRegistry.resolve.mockReturnValue({
      trackShipment: jest.fn().mockResolvedValue({
        events: [
          {
            status: 'PICKED_UP',
            rawStatus: 'PICKED_UP',
            eventTime: oldEventTime,
            location: null,
          },
        ],
      }),
    });

    await service.getStatus('NW-1');

    expect(prisma.trackingEvent.createMany).not.toHaveBeenCalled();
    expect(prisma.shipment.update).not.toHaveBeenCalled();
  });

  it('corrects a stored scan that was read as In Transit and now reads as Delivered', async () => {
    prisma.shipment.findUnique.mockResolvedValue({
      ...baseShipment,
      externalTrackingNumbers: [
        {
          id: 'ext-1',
          providerId: 'provider-1',
          externalTrackingNumber: '9221390838',
        },
      ],
    });
    const deliveredAt = new Date('2026-10-21T15:16:00.000Z');
    // The newest stored scan is the one saved before we could read "Proof of Delivery".
    prisma.trackingEvent.findFirst
      .mockResolvedValueOnce({ eventTime: deliveredAt })
      .mockResolvedValueOnce({ canonicalStatus: { code: 'DELIVERED' } });
    prisma.trackingEvent.findMany.mockResolvedValueOnce([
      {
        id: 'event-9',
        eventTime: deliveredAt,
        rawStatus: 'Proof of Delivery',
        canonicalStatusId: 'status-in-transit',
      },
    ]);
    prisma.shipment.findUniqueOrThrow.mockResolvedValue({
      id: 'shipment-1',
      currentStatus: 'IN_TRANSIT',
      lastSyncedAt: null,
    });
    providerRegistry.resolve.mockReturnValue({
      trackShipment: jest.fn().mockResolvedValue({
        events: [
          {
            status: 'DELIVERED',
            rawStatus: 'Proof of Delivery',
            eventTime: deliveredAt,
            location: 'Dunstable',
          },
        ],
      }),
    });

    await service.getStatus('NW-1');

    expect(prisma.trackingEvent.update).toHaveBeenCalledWith({
      where: { id: 'event-9' },
      data: { canonicalStatusId: 'status-delivered' },
    });
    expect(prisma.shipment.update).toHaveBeenCalledWith({
      where: { id: 'shipment-1' },
      data: expect.objectContaining({ currentStatus: 'DELIVERED' }) as object,
    });
    expect(notificationsService.enqueue).toHaveBeenCalled();
    // Nothing is appended twice.
    expect(prisma.trackingEvent.createMany).not.toHaveBeenCalled();
  });

  it('falls back to last-known data when the provider call fails and prior data exists', async () => {
    prisma.shipment.findUnique.mockResolvedValue({
      ...baseShipment,
      externalTrackingNumbers: [
        {
          id: 'ext-1',
          providerId: 'provider-1',
          externalTrackingNumber: 'ICL-1',
        },
      ],
    });
    providerRegistry.resolve.mockReturnValue({
      trackShipment: jest
        .fn()
        .mockRejectedValue(new Error('provider unreachable')),
    });
    prisma.trackingEvent.count.mockResolvedValue(2);
    prisma.shipment.findUniqueOrThrow.mockResolvedValue({
      id: 'shipment-1',
      currentStatus: 'IN_TRANSIT',
      lastSyncedAt: new Date('2026-01-01T00:00:00.000Z'),
    });
    prisma.trackingEvent.findMany.mockResolvedValue([
      {
        canonicalStatus: { code: 'IN_TRANSIT', displayLabel: 'In Transit' },
        eventTime: new Date('2026-01-01T00:00:00.000Z'),
        location: null,
      },
    ]);

    let apiRequestLogArgs:
      { data: { responseStatus: number | null } } | undefined;
    prisma.apiRequestLog.create.mockImplementation(
      (args: { data: { responseStatus: number | null } }) => {
        apiRequestLogArgs = args;
        return Promise.resolve(args);
      },
    );

    const result = await service.getStatus('NW-1');

    expect(result.currentStatus).toBe('IN_TRANSIT');
    expect(redis.cacheSet).not.toHaveBeenCalled();
    expect(apiRequestLogArgs?.data.responseStatus).toBeNull();
  });

  it('throws ServiceUnavailableException when the provider call fails and there is no prior data', async () => {
    prisma.shipment.findUnique.mockResolvedValue({
      ...baseShipment,
      externalTrackingNumbers: [
        {
          id: 'ext-1',
          providerId: 'provider-1',
          externalTrackingNumber: 'ICL-1',
        },
      ],
    });
    providerRegistry.resolve.mockReturnValue({
      trackShipment: jest
        .fn()
        .mockRejectedValue(new Error('provider unreachable')),
    });
    prisma.trackingEvent.count.mockResolvedValue(0);

    await expect(service.getStatus('NW-1')).rejects.toThrow(
      ServiceUnavailableException,
    );
  });

  it('treats a provider call that exceeds the timeout the same as a failure', async () => {
    prisma.shipment.findUnique.mockResolvedValue({
      ...baseShipment,
      externalTrackingNumbers: [
        {
          id: 'ext-1',
          providerId: 'provider-1',
          externalTrackingNumber: 'ICL-1',
        },
      ],
    });
    configService.get.mockImplementation((key: string) =>
      key === 'TRACKING_PROVIDER_TIMEOUT_MS' ? 10 : undefined,
    );
    providerRegistry.resolve.mockReturnValue({
      trackShipment: jest
        .fn()
        .mockImplementation(
          () =>
            new Promise((resolve) => setTimeout(resolve, 200, { events: [] })),
        ),
    });
    prisma.trackingEvent.count.mockResolvedValue(0);

    await expect(service.getStatus('NW-1')).rejects.toThrow(
      ServiceUnavailableException,
    );
  });
});
