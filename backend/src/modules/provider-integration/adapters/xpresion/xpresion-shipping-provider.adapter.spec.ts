import { XPRESION_ACCOUNTS } from '../../../awb-booking/xpresion-accounts';
import { XpresionShippingProviderAdapter } from './xpresion-shipping-provider.adapter';
import { mapRawStatus, trackingUrlFor } from './xpresion-tracking';

const mockedPost = jest.fn();
jest.mock('./xpresion-tracking', () => ({
  ...jest.requireActual('./xpresion-tracking'),
  postJson: (...args: unknown[]) => mockedPost(...args),
}));

// The shape World First, Atlantic and United Express answer with (from their API sample), with
// the people's names replaced. Events come newest first, as they do in the sample.
const SAMPLE = {
  ResponseCode: 'RT01',
  ErrorCode: '0',
  ErrorDisc: 'Success',
  Tracking: [
    {
      AWBNo: '300002297',
      BookingDate: '30/08/2023',
      Origin: 'AHMEDABAD',
      Destination: 'U.S.A.',
      Consignee: 'TEST CONSIGNEE',
      VendorName: 'FEDEX',
      VendorAWBNo1: '',
      VendorAWBNo2: '',
      ServiceName: 'INTERNATIONAL PRIORITY',
      Status: '',
      DeliveryDate: '',
      DeliveryTime: '',
      Shipper_Name: 'TEST SHIPPER',
    },
  ],
  Events: [
    {
      EventDate: '08/03/2023',
      EventTime: '1250',
      Location: 'CHICAGO',
      Status: 'Delivered',
    },
    {
      EventDate: '08/03/2023',
      EventTime: '0913',
      Location: 'Franklin Park',
      Status: 'Out For Delivery Today',
    },
    {
      EventDate: '08/03/2023',
      EventTime: '0642',
      Location: 'Franklin Park',
      Status: 'Processing at UPS Facility',
    },
    {
      EventDate: '08/03/2023',
      EventTime: '0153',
      Location: 'Louisville',
      Status: 'Import Scan',
    },
    {
      EventDate: '07/03/2023',
      EventTime: '1054',
      Location: 'Jacksonville',
      Status:
        'We’re sorry this package has experienced a sortation delay. The package has been rerouted to the cor',
    },
    {
      EventDate: '07/03/2023',
      EventTime: '0843',
      Location: 'CHESTERFIELD',
      Status:
        'Weve corrected the postal code, and the package is on its way to the updated address.',
    },
    {
      EventDate: '04/03/2023',
      EventTime: '0030',
      Location: 'MUMBAI',
      Status: 'Departed from Facility',
    },
    {
      EventDate: '03/03/2023',
      EventTime: '2012',
      Location: 'MUMBAI',
      Status: 'Origin Scan',
    },
    {
      EventDate: '03/03/2023',
      EventTime: '1931',
      Location: 'MUMBAI',
      Status: 'SHIPMENT SENT TO DESTINATION',
    },
    {
      EventDate: '03/03/2023',
      EventTime: '1823',
      Location: '',
      Status: 'Shipper created a label, UPS has not received the package yet.',
    },
    {
      EventDate: '03/03/2023',
      EventTime: '1700',
      Location: 'MUMBAI',
      Status: 'SHIPMENT RECEIVED',
    },
  ],
};

const account = (code: string) =>
  XPRESION_ACCOUNTS.find((a) => a.code === code)!;
const config = (values: Record<string, string>) => ({
  get: jest.fn((key: string) => values[key]),
});

describe('XpresionShippingProviderAdapter', () => {
  beforeEach(() => mockedPost.mockReset());

  it('signs in with the booking login at the reseller Tracking URL, asking by AWB', async () => {
    mockedPost.mockResolvedValue({ status: 200, body: JSON.stringify(SAMPLE) });
    const adapter = new XpresionShippingProviderAdapter(
      account('WORLDFIRST'),
      config({
        AWB_WORLDFIRST_USER_ID: 'nw-user',
        AWB_WORLDFIRST_PASSWORD: 'nw-pass',
      }),
    );

    await adapter.trackShipment('300002297');

    expect(mockedPost).toHaveBeenCalledWith(
      'https://xpresion.worldfirst.in/api/v1/Tracking/Tracking',
      { UserID: 'nw-user', Password: 'nw-pass', AWBNo: '300002297', Type: 'A' },
      6000,
    );
  });

  it('turns the scans into our statuses, oldest first, with every sample status recognised', async () => {
    mockedPost.mockResolvedValue({ status: 200, body: JSON.stringify(SAMPLE) });
    const adapter = new XpresionShippingProviderAdapter(
      account('ATLANTIC'),
      config({ AWB_ATLANTIC_USER_ID: 'u', AWB_ATLANTIC_PASSWORD: 'p' }),
    );

    const { events } = await adapter.trackShipment('300002297');

    expect(events).toHaveLength(SAMPLE.Events.length);
    expect(events[0]).toEqual(
      expect.objectContaining({
        status: 'PICKED_UP',
        rawStatus: 'SHIPMENT RECEIVED',
        location: 'MUMBAI',
        eventTime: new Date(Date.UTC(2023, 2, 3, 17, 0)),
      }),
    );
    expect(events.at(-2)?.status).toBe('OUT_FOR_DELIVERY');
    expect(events.at(-1)).toEqual(
      expect.objectContaining({ status: 'DELIVERED', location: 'CHICAGO' }),
    );
    for (const raw of SAMPLE.Events) {
      expect(mapRawStatus(raw.Status).matched).toBe(true);
    }
  });

  it('reports the carrier waybill once the reseller has issued one', async () => {
    const withWaybill = {
      ...SAMPLE,
      Tracking: [{ ...SAMPLE.Tracking[0], VendorAWBNo1: ' 771234567890 ' }],
    };
    mockedPost.mockResolvedValue({
      status: 200,
      body: JSON.stringify(withWaybill),
    });
    const adapter = new XpresionShippingProviderAdapter(
      account('UNITEDEXPRESS'),
      config({
        AWB_UNITEDEXPRESS_USER_ID: 'u',
        AWB_UNITEDEXPRESS_PASSWORD: 'p',
      }),
    );

    const result = await adapter.trackShipment('300002297');

    expect(result.forwardingNumber).toBe('771234567890');
    expect(result.forwardingCarrier).toBe('FEDEX');
  });

  it('has no forwarding number while the waybill fields are empty', async () => {
    mockedPost.mockResolvedValue({ status: 200, body: JSON.stringify(SAMPLE) });
    const adapter = new XpresionShippingProviderAdapter(
      account('WORLDFIRST'),
      config({ AWB_WORLDFIRST_USER_ID: 'u', AWB_WORLDFIRST_PASSWORD: 'p' }),
    );
    const result = await adapter.trackShipment('300002297');
    expect(result.forwardingNumber).toBeNull();
    expect(result.forwardingCarrier).toBeNull();
  });

  it('throws on an error answer, so tracking falls back to the scans already saved', async () => {
    mockedPost.mockResolvedValue({
      status: 200,
      body: JSON.stringify({
        ResponseCode: 'RT02',
        ErrorCode: '1',
        ErrorDisc: 'Invalid AWB',
      }),
    });
    const adapter = new XpresionShippingProviderAdapter(
      account('WORLDFIRST'),
      config({ AWB_WORLDFIRST_USER_ID: 'u', AWB_WORLDFIRST_PASSWORD: 'p' }),
    );
    await expect(adapter.trackShipment('1')).rejects.toThrow(/Invalid AWB/);
  });

  it('does not call the reseller without a login', async () => {
    const adapter = new XpresionShippingProviderAdapter(
      account('ATLANTIC'),
      config({}),
    );
    await expect(adapter.trackShipment('1')).rejects.toThrow(
      /AWB_ATLANTIC_USER_ID/,
    );
    expect(mockedPost).not.toHaveBeenCalled();
  });
});

describe('trackingUrlFor', () => {
  it('gives each reseller its Tracking URL from its booking URL', () => {
    expect(trackingUrlFor(account('WORLDFIRST').url)).toBe(
      'https://xpresion.worldfirst.in/api/v1/Tracking/Tracking',
    );
    expect(trackingUrlFor(account('UNITEDEXPRESS').url)).toBe(
      'https://go.unitedexpress.in/api/v1/Tracking/Tracking',
    );
    expect(trackingUrlFor(account('ATLANTIC').url)).toBe(
      'https://cloud.atlanticcourier.net/api/v1/Tracking/Tracking',
    );
  });
});
