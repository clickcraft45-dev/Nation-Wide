import { orderProfit, type OrderForProfit } from './profit-loss';
import { ProfitLossService } from './profit-loss.service';

/**
 * The rate sheet is the carrier's cost and the cut on top is NationWide's margin; these tests pin
 * that split, the adjustments that move it, and the orders that must never be guessed at.
 */
function order(overrides: Partial<OrderForProfit> = {}): OrderForProfit {
  return {
    status: 'CONFIRMED',
    paymentStatus: 'PAID',
    paidAmount: 3621.79,
    refundedAmount: null,
    discountAmount: null,
    cancellationFee: null,
    pickupRequest: null,
    quote: {
      quotedAmount: null,
      weightKg: 4.5,
      destCountry: 'United Kingdom',
      selectedOption: {
        taxableSubtotal: 2340.5,
        gstAmount: 421.29,
        nationwideCut: 860,
        finalPrice: 3621.79,
        rateProvider: { name: 'DHL Express' },
      },
    },
    ...overrides,
  };
}

describe('orderProfit', () => {
  it('splits a quoted order into rate-sheet cost, GST and the cut', () => {
    expect(orderProfit(order())).toMatchObject({
      kind: 'priced',
      billed: 3621.79,
      gst: 421.29,
      carrierCost: 2340.5,
      grossMargin: 860,
      netMargin: 860,
      carrier: 'DHL Express',
      country: 'United Kingdom',
      weightKg: 4.5,
    });
  });

  it('prefers the price verified at the door over the quote', () => {
    const p = orderProfit(
      order({
        pickupRequest: {
          verifiedTaxableSubtotal: 2911.4,
          verifiedGstAmount: 524.05,
          verifiedNationwideCut: 1045,
          verifiedPrice: 4480.45,
          verifiedWeightKg: 6.2,
          doorSurchargeAmount: null,
          rateProviderName: 'DHL Express',
        },
      }),
    );
    expect(p).toMatchObject({
      carrierCost: 2911.4,
      grossMargin: 1045,
      billed: 4480.45,
      weightKg: 6.2,
    });
  });

  it('counts the taxable part of a door surcharge as margin, and its GST as GST', () => {
    const p = orderProfit(
      order({
        // The customer paid the surcharge too; anything less would be a short payment.
        paidAmount: 3857.79,
        pickupRequest: {
          verifiedTaxableSubtotal: null,
          verifiedGstAmount: null,
          verifiedNationwideCut: null,
          verifiedPrice: null,
          verifiedWeightKg: null,
          doorSurchargeAmount: 236,
          rateProviderName: null,
        },
      }),
    );
    // 236 at 18% inside is 200 of work and 36 of tax.
    expect(p).toMatchObject({
      billed: 3857.79,
      carrierCost: 2340.5,
      grossMargin: 1060,
      netMargin: 1060,
    });
    if (p.kind === 'priced') expect(p.gst).toBeCloseTo(457.29, 2);
  });

  it('takes coupons and refunds off the margin, and flags a discount that ate it', () => {
    expect(orderProfit(order({ discountAmount: 300 }))).toMatchObject({
      discount: 300,
      netMargin: 560,
    });
    expect(
      orderProfit(order({ discountAmount: 750, refundedAmount: 140 })),
    ).toMatchObject({ netMargin: -30 });
  });

  it('keeps only what a cancelled order did not hand back', () => {
    expect(
      orderProfit(
        order({
          status: 'CANCELLED',
          paidAmount: 3621.79,
          refundedAmount: 3271.79,
        }),
      ),
    ).toEqual({ kind: 'cancelled', kept: 350, owedBack: 0 });
  });

  it('keeps only the fee when a cancelled order has no refund recorded, and flags the rest as owed', () => {
    // As found on live data: ₹1,00,000 paid, a ₹3,350 fee, no refund written down.
    expect(
      orderProfit(
        order({
          status: 'CANCELLED',
          paidAmount: 100000,
          cancellationFee: 3350,
        }),
      ),
    ).toEqual({ kind: 'cancelled', kept: 3350, owedBack: 96650 });
  });

  it('takes off money that never came in on an order marked paid', () => {
    // Priced 3,621.79 with 21.79 off, but only 2,600 received: 1,000 short.
    const p = orderProfit(order({ discountAmount: 21.79, paidAmount: 2600 }));
    expect(p).toMatchObject({
      discount: 21.79,
      shortPaid: 1000,
      collected: 2600,
      netMargin: -161.79,
    });
  });

  it('does not count a part-payment on an unpaid order as money lost', () => {
    expect(
      orderProfit(order({ paymentStatus: 'PENDING', paidAmount: 1000 })),
    ).toMatchObject({ shortPaid: 0, netMargin: 860, collected: 1000 });
  });

  it('marks a rate that carried no cut', () => {
    const p = orderProfit(
      order({
        quote: {
          quotedAmount: null,
          weightKg: 21,
          destCountry: 'United States',
          selectedOption: {
            taxableSubtotal: 77370.34,
            gstAmount: 13926.66,
            nationwideCut: 0,
            finalPrice: 91297,
            rateProvider: { name: 'UPS - Saver' },
          },
        },
        paidAmount: 91297,
      }),
    );
    expect(p).toMatchObject({ zeroCut: true, grossMargin: 0, netMargin: 0 });
  });

  it('never guesses the margin of an order priced by hand', () => {
    expect(
      orderProfit(
        order({
          paidAmount: 5400,
          quote: {
            quotedAmount: 5400,
            weightKg: 9,
            destCountry: 'Canada',
            selectedOption: null,
          },
        }),
      ),
    ).toEqual({ kind: 'unpriced', billed: 5400 });
  });
});

describe('ProfitLossService', () => {
  const now = new Date();
  const longAgo = new Date(Date.now() - 250 * 86_400_000);

  function harness(paid: unknown[], unpaid: unknown[] = []) {
    const prisma = {
      order: {
        findMany: jest
          .fn()
          .mockResolvedValueOnce(paid)
          .mockResolvedValueOnce(unpaid),
      },
      expense: {
        findMany: jest.fn().mockResolvedValue([
          { amount: 1480, expenseDate: now },
          { amount: 95, expenseDate: longAgo },
        ]),
        groupBy: jest
          .fn()
          .mockResolvedValue([
            { categoryId: 'cat-fuel', _sum: { amount: 1480 } },
          ]),
      },
      expenseCategory: {
        findMany: jest
          .fn()
          .mockResolvedValue([{ id: 'cat-fuel', name: 'Fuel', parent: null }]),
      },
    };
    return new ProfitLossService(prisma as never);
  }

  const paidOrder = (
    id: string,
    paidAt: Date,
    extra: Partial<OrderForProfit> = {},
  ) => ({
    id,
    paidAt,
    shipments: [{ internalTrackingNumber: `NW${id}` }],
    ...order(extra),
  });

  it('builds the statement: margin less running costs, by carrier, with leaks and hand-priced orders apart', async () => {
    const result = await harness(
      [
        paidOrder('1', now),
        paidOrder('2', now, { discountAmount: 900 }),
        paidOrder('3', now, {
          quote: {
            quotedAmount: 5400,
            weightKg: 9,
            destCountry: 'Canada',
            selectedOption: null,
          },
          paidAmount: 5400,
        }),
        paidOrder('4', longAgo),
      ],
      [
        {
          id: '5',
          paidAt: null,
          shipments: [],
          ...order({ paymentStatus: 'PENDING', paidAmount: 500 }),
        },
      ],
    ).get();

    expect(result.current).toMatchObject({
      orders: 2,
      carrierCost: 4681,
      grossMargin: 1720,
      discounts: 900,
      netMargin: 820,
      expenses: 1480,
      netProfit: -660,
    });
    expect(result.previous).toMatchObject({
      orders: 1,
      netMargin: 860,
      expenses: 95,
    });
    expect(result.carriers).toEqual([
      expect.objectContaining({
        carrier: 'DHL Express',
        orders: 2,
        margin: 820,
      }),
    ]);
    expect(result.leaks).toEqual([
      expect.objectContaining({
        orderId: '2',
        reference: 'NW2',
        margin: -40,
        reason: 'DISCOUNT',
      }),
    ]);
    expect(result.unpriced).toEqual({ orders: 1, billed: 5400 });
    expect(result.awaitingPayment).toEqual({
      orders: 1,
      margin: 860,
      collected: 500,
    });
    expect(result.checks).toEqual({
      refundsNotRecorded: { orders: 0, amount: 0 },
      shortPaid: { orders: 0, amount: 0 },
      zeroMargin: { orders: 0 },
    });
    expect(result.expensesByCategory).toEqual([
      { category: 'Fuel', amount: 1480 },
    ]);
    expect(result.series.reduce((sum, p) => sum + p.net, 0)).toBeCloseTo(
      -660,
      2,
    );
  });

  it('reports an empty window as zeroes, not an error', async () => {
    const result = await harness([]).get();
    expect(result.current.orders).toBe(0);
    expect(result.current.netMargin).toBe(0);
    expect(result.carriers).toEqual([]);
  });
});
