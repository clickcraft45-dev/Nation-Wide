import { carrierTrackingUrl } from './carrier-tracking-url';

describe('carrierTrackingUrl', () => {
  it('links the carrier however the reseller spells it', () => {
    const fedex = 'https://www.fedex.com/fedextrack/?trknbr=771234567890';
    expect(carrierTrackingUrl('FEDEX', '771234567890')).toBe(fedex);
    expect(carrierTrackingUrl('FedEx', '771234567890')).toBe(fedex);
    expect(carrierTrackingUrl('FDX', '771234567890')).toBe(fedex);
    expect(carrierTrackingUrl('DHL EXPRESS', '1234567890')).toMatch(
      /dhl\.com.*1234567890$/,
    );
  });

  it('has no link for a reseller without a public page', () => {
    expect(carrierTrackingUrl('ICL', '300002297')).toBeNull();
    expect(carrierTrackingUrl('WORLDFIRST', '300002297')).toBeNull();
  });
});
