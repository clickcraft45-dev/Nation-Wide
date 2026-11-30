import { mapRawStatus, parseXpresionTracking } from './xpresion-tracking';

describe('delivered statuses', () => {
  it.each([
    'Proof of Delivery',
    'Delivered',
    'DELIVERED - Signed for by: THIMMA',
    'Delivered, received by THIMMA',
    'Shipment delivered',
    'Signed for by: J SMITH',
    'POD',
  ])('treats "%s" as delivered', (raw) => {
    expect(mapRawStatus(raw)).toEqual({ status: 'DELIVERED', matched: true });
  });

  it.each([
    'Out for Delivery -',
    'With delivery courier',
    'Arrived at Delivery Facility in DUNSTABLE',
  ])('does not treat "%s" as delivered', (raw) => {
    expect(mapRawStatus(raw).status).not.toBe('DELIVERED');
  });

  it.each(['Shipment not delivered', 'Undelivered - consignee closed'])(
    'treats "%s" as an exception, not a delivery',
    (raw) => {
      expect(mapRawStatus(raw).status).toBe('EXCEPTION');
    },
  );
});

describe('parseXpresionTracking', () => {
  const record = {
    AWBNo: '9221390838',
    BookingDate: '17/10/2026',
    Origin: 'HYDERABAD',
    Destination: 'GREAT BRITAIN',
    Status: 'Delivered',
    DeliveryDate: '21/10/2026',
    DeliveryTime: '1516',
  };

  it('ends on Delivered when the last scan is "Proof of Delivery"', () => {
    const { events } = parseXpresionTracking(
      {
        ErrorCode: '0',
        Tracking: [record],
        Events: [
          {
            EventDate: '21/10/2026',
            EventTime: '1516',
            Location: 'Dunstable',
            Status: 'Proof of Delivery',
          },
          {
            EventDate: '21/10/2026',
            EventTime: '0923',
            Location: 'Dunstable',
            Status: 'Out for Delivery -',
          },
        ],
      },
      '9221390838',
      () => undefined,
      'World First',
    );
    expect(events.map((e) => e.status)).toEqual([
      'OUT_FOR_DELIVERY',
      'DELIVERED',
    ]);
  });

  it('trusts the carrier headline when no scan says delivered', () => {
    const { events } = parseXpresionTracking(
      {
        ErrorCode: '0',
        Tracking: [record],
        Events: [
          {
            EventDate: '21/10/2026',
            EventTime: '0923',
            Location: 'Dunstable',
            Status: 'Out for Delivery -',
          },
          {
            EventDate: '21/10/2026',
            EventTime: '1100',
            Location: 'Dunstable',
            Status: 'Some wording we have never seen',
          },
        ],
      },
      '9221390838',
      () => undefined,
      'World First',
    );
    const last = events.at(-1)!;
    expect(last.status).toBe('DELIVERED');
    expect(last.eventTime.toISOString()).toBe('2026-10-21T15:16:00.000Z');
  });
});
