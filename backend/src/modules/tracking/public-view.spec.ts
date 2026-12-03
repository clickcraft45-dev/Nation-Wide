import type { TrackingResultDto } from '@nationwide/shared-types';
import { maskName, maskPhone, publicTracking } from './public-view';

describe('publicTracking', () => {
  const dto = {
    internalTrackingNumber: 'NW-26-00000001',
    customerName: 'Ravi Kumar Sharma',
    consigneeName: 'Arjun Reddy',
    consigneePhone: '+12015550123',
    items: [
      {
        description: 'Saree',
        category: 'Garments',
        quantity: 2,
        unitValue: 4500,
        hsCode: '5208',
      },
    ],
    carrier: {
      code: 'WORLDFIRST',
      name: 'World First',
      trackingNumber: '1ZGX05920434345639',
      trackingUrl: null,
      forwardingNumber: '9204343456',
      forwardingCarrier: 'UPS',
    },
  } as unknown as TrackingResultDto;

  it('keeps names short and the phone to its last four digits', () => {
    const view = publicTracking(dto);
    expect(view.customerName).toBe('Ravi S.');
    expect(view.consigneeName).toBe('Arjun R.');
    expect(view.consigneePhone).toBe('•••• 0123');
    expect(JSON.stringify(view)).not.toMatch(/4500|5208|Kumar|2015550/);
  });

  it('leaves out the carrier, its numbers and the contents', () => {
    const view = publicTracking(dto);
    expect(view).not.toHaveProperty('carrier');
    expect(view).not.toHaveProperty('items');
    expect(JSON.stringify(view)).not.toMatch(
      /World First|1ZGX|9204343456|UPS|Saree/,
    );
  });

  it('passes on the Others tracking link to redirect to', () => {
    const link = 'https://track.example-carrier.in/?awb=AB123';
    expect(publicTracking({ ...dto, redirectUrl: link }).redirectUrl).toBe(
      link,
    );
    expect(publicTracking(dto).redirectUrl).toBeNull();
  });

  it('gives the number to paste only alongside an Others link', () => {
    const link = 'https://track.example-carrier.in/';
    expect(
      publicTracking({
        ...dto,
        redirectUrl: link,
        redirectTrackingNumber: 'AB123',
      }).redirectTrackingNumber,
    ).toBe('AB123');
    expect(
      publicTracking({ ...dto, redirectTrackingNumber: 'AB123' })
        .redirectTrackingNumber,
    ).toBeNull();
  });

  it('gives the same answer when applied twice', () => {
    expect(publicTracking(publicTracking(dto))).toEqual(publicTracking(dto));
  });

  it('copes with missing values', () => {
    expect(maskName(null)).toBeNull();
    expect(maskName('Priya')).toBe('Priya');
    expect(maskPhone(null)).toBeNull();
  });
});
