import { RateCardDataService } from './rate-card-data.service';
import { PricingEngineService } from '../pricing/pricing-engine.service';

// The rate card builder runs on the REAL pricing engine here (only the database is faked), to
// prove the prices printed on a card are the margin-inclusive ones a customer is quoted.

const SLAB = {
  id: 'slab-1',
  weightFromKg: 0,
  weightToKg: 1,
  baseRate: 1000,
  rateType: 'FLAT',
  gstPercent: 18,
  nationwideCut: 0,
};

function build(options: {
  slabCut?: number;
  bands: {
    fromKg: number;
    toKg: number | null;
    flatAmount: number;
    perKgAmount: number;
  }[];
}) {
  const slab = { ...SLAB, nationwideCut: options.slabCut ?? 0 };
  const prisma = {
    rateProvider: {
      findUnique: jest.fn().mockResolvedValue({ id: 'p1', name: 'FedEx' }),
    },
    zoneCountry: {
      findUnique: jest.fn().mockResolvedValue({
        zone: { id: 'z1' },
        country: { id: 'c1', code: 'US', name: 'United States' },
      }),
      findMany: jest
        .fn()
        .mockResolvedValue([{ rateProviderId: 'p1', zoneId: 'z1' }]),
    },
    country: { findFirst: jest.fn().mockResolvedValue(null) },
    rateCard: {
      findFirst: jest.fn().mockResolvedValue({ weightSlabs: [slab] }),
      findMany: jest.fn().mockResolvedValue([
        {
          id: 'rc1',
          currency: 'INR',
          taxInclusive: false,
          weightSlabs: [slab],
          zone: {
            rateProviderId: 'p1',
            rateProvider: {
              name: 'FedEx',
              fuelChargePercent: 0,
              pssPerKg: 0,
              marginBands: options.bands,
            },
          },
        },
      ]),
    },
  };
  const engine = new PricingEngineService(prisma as never);
  const settings = {
    id: 's',
    companyName: 'NationWide',
    tagline: null,
    logoPath: null,
    primaryColor: '#000000',
    website: null,
    supportEmail: null,
    supportPhone: null,
    address: null,
    termsAndConditions: null,
    footerNotes: null,
    insuranceDisclaimer: null,
    legalDisclaimer: null,
    restrictedItemsNotice: null,
    updatedByAdminId: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  };
  const service = new RateCardDataService(prisma as never, engine, {
    get: jest.fn().mockResolvedValue(settings),
  } as never);
  return service.build({
    rateProviderId: 'p1',
    shipmentType: 'PACKAGE',
    countries: [{ countryId: 'c1' }],
    effectiveDate: '2026-12-01',
  });
}

describe('rate card prices include NationWide margin', () => {
  it('adds the carrier margin band to the price on the card', async () => {
    const data = await build({
      bands: [{ fromKg: 0, toKg: null, flatAmount: 200, perKgAmount: 0 }],
    });
    // 1000 + 18% GST = 1180, plus the 200 margin.
    expect(data.prices[0][0]).toBe(1380);
  });

  it("lets a rate's own margin win over the band", async () => {
    const data = await build({
      slabCut: 300,
      bands: [{ fromKg: 0, toKg: null, flatAmount: 200, perKgAmount: 0 }],
    });
    expect(data.prices[0][0]).toBe(1480);
  });

  it('reports how many rates carry no margin, so the admin can be warned', async () => {
    const withMargin = await build({
      bands: [{ fromKg: 0, toKg: null, flatAmount: 200, perKgAmount: 0 }],
    });
    expect(withMargin.marginGap).toEqual({ withoutMargin: 0, total: 1 });

    const without = await build({ bands: [] });
    expect(without.marginGap).toEqual({ withoutMargin: 1, total: 1 });
  });

  it('shows the plain carrier price only when no margin is configured at all', async () => {
    const data = await build({ bands: [] });
    expect(data.prices[0][0]).toBe(1180);
  });
});
