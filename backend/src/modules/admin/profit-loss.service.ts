import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type {
  ProfitLossCarrierDto,
  ProfitLossDestinationDto,
  ProfitLossDto,
  ProfitLossLeakDto,
} from '@nationwide/shared-types';
import { PrismaService } from '../../database/prisma.service';
import { analyticsWindow, round2 } from './analytics-window';
import {
  addOrder,
  emptyTotals,
  finishTotals,
  leakReason,
  marginOf,
  orderProfit,
} from './profit-loss';

const ORDER_SELECT = {
  id: true,
  status: true,
  paymentStatus: true,
  cancellationFee: true,
  paidAt: true,
  paidAmount: true,
  refundedAmount: true,
  discountAmount: true,
  pickupRequest: {
    select: {
      verifiedTaxableSubtotal: true,
      verifiedGstAmount: true,
      verifiedNationwideCut: true,
      verifiedPrice: true,
      verifiedWeightKg: true,
      doorSurchargeAmount: true,
      rateProviderName: true,
    },
  },
  quote: {
    select: {
      quotedAmount: true,
      weightKg: true,
      destCountry: true,
      selectedOption: {
        select: {
          taxableSubtotal: true,
          gstAmount: true,
          nationwideCut: true,
          finalPrice: true,
          rateProvider: { select: { name: true } },
        },
      },
    },
  },
  shipments: {
    select: { internalTrackingNumber: true },
    orderBy: { createdAt: 'asc' },
    take: 1,
  },
} satisfies Prisma.OrderSelect;

const LEAK_LIMIT = 20;
const DESTINATION_LIMIT = 10;

/**
 * The profit and loss statement behind the SUPER_ADMIN Profit & Loss page.
 *
 * The Command Centre answers "how much cash came in against how much went out". This answers
 * "how much of it was ours": each paid order is split into the carrier's rate-sheet cost, the
 * government's GST and NationWide's margin, then the running costs come off the margin.
 *
 * Cash basis, as the owner asked: an order counts in the window it was paid, the same rule the
 * Command Centre and reports use for money in.
 */
@Injectable()
export class ProfitLossService {
  constructor(private readonly prisma: PrismaService) {}

  async get(from?: string, to?: string): Promise<ProfitLossDto> {
    const w = analyticsWindow(from, to, 180);
    const span = { gte: w.previousStart, lt: w.end };
    const inWindow = { gte: w.start, lt: w.end };

    const [paidOrders, unpaidOrders, expenses, expensesByCategory] =
      await Promise.all([
        // REFUNDED too: a refunded order was still paid, and what it kept is part of the window.
        this.prisma.order.findMany({
          where: { paymentStatus: { in: ['PAID', 'REFUNDED'] }, paidAt: span },
          select: ORDER_SELECT,
        }),
        this.prisma.order.findMany({
          where: { paymentStatus: 'PENDING', status: { not: 'CANCELLED' } },
          select: ORDER_SELECT,
        }),
        this.prisma.expense.findMany({
          where: { expenseDate: span },
          select: { amount: true, expenseDate: true },
        }),
        this.prisma.expense.groupBy({
          by: ['categoryId'],
          where: { expenseDate: inWindow },
          _sum: { amount: true },
        }),
      ]);

    const current = emptyTotals();
    const previous = emptyTotals();
    // Every bucket present, oldest first, so a quiet period shows as a zero instead of vanishing.
    const buckets = new Map(
      w.keys.map((start) => [start, { margin: 0, expenses: 0 }]),
    );
    const carriers = new Map<string, ProfitLossCarrierDto>();
    const destinations = new Map<string, ProfitLossDestinationDto>();
    const leaks: ProfitLossLeakDto[] = [];
    const unpriced = { orders: 0, billed: 0 };
    const checks = {
      refundsNotRecorded: { orders: 0, amount: 0 },
      shortPaid: { orders: 0, amount: 0 },
      zeroMargin: { orders: 0 },
    };

    for (const order of paidOrders) {
      const p = orderProfit(order);
      const key = w.keyOf(order.paidAt!);
      if (!key) {
        addOrder(previous, p);
        continue;
      }
      addOrder(current, p);
      buckets.get(key)!.margin += marginOf(p);

      if (p.kind === 'unpriced') {
        unpriced.orders += 1;
        unpriced.billed += p.billed;
        continue;
      }
      if (p.kind === 'cancelled') {
        if (p.owedBack > 0) {
          checks.refundsNotRecorded.orders += 1;
          checks.refundsNotRecorded.amount += p.owedBack;
        }
        continue;
      }
      if (p.shortPaid > 0) {
        checks.shortPaid.orders += 1;
        checks.shortPaid.amount += p.shortPaid;
      }
      if (p.zeroCut) checks.zeroMargin.orders += 1;

      const carrier = carriers.get(p.carrier) ?? {
        carrier: p.carrier,
        orders: 0,
        billed: 0,
        carrierCost: 0,
        margin: 0,
        weightKg: 0,
        zeroMarginOrders: 0,
      };
      carrier.orders += 1;
      if (p.zeroCut) carrier.zeroMarginOrders += 1;
      carrier.billed += p.billed;
      carrier.carrierCost += p.carrierCost;
      carrier.margin += p.netMargin;
      carrier.weightKg += p.weightKg;
      carriers.set(p.carrier, carrier);

      const country = p.country ?? 'Not recorded';
      const destination = destinations.get(country) ?? {
        country,
        orders: 0,
        margin: 0,
      };
      destination.orders += 1;
      destination.margin += p.netMargin;
      destinations.set(country, destination);

      if (p.netMargin <= 0) {
        leaks.push({
          orderId: order.id,
          reason: leakReason(p),
          reference:
            order.shipments[0]?.internalTrackingNumber ??
            order.id.slice(0, 8).toUpperCase(),
          carrier: p.carrier,
          country: p.country,
          paidAt: order.paidAt!.toISOString(),
          billed: p.billed,
          margin: p.netMargin,
        });
      }
    }

    let spend = 0;
    let previousSpend = 0;
    for (const expense of expenses) {
      const key = w.keyOf(expense.expenseDate);
      if (key) {
        spend += expense.amount;
        buckets.get(key)!.expenses += expense.amount;
      } else previousSpend += expense.amount;
    }

    const awaitingPayment = { orders: 0, margin: 0, collected: 0 };
    for (const order of unpaidOrders) {
      const p = orderProfit(order);
      if (p.kind !== 'priced') continue;
      awaitingPayment.orders += 1;
      awaitingPayment.margin += p.netMargin;
      // Part-payments already taken on an order still marked unpaid.
      awaitingPayment.collected += p.collected ?? 0;
    }

    // groupBy hands back category ids; the chart needs the headings they stand for.
    const categories = await this.prisma.expenseCategory.findMany({
      where: { id: { in: expensesByCategory.map((row) => row.categoryId) } },
      include: { parent: { select: { name: true } } },
    });
    const categoryName = new Map(
      categories.map((c) => [
        c.id,
        c.parent ? `${c.parent.name} → ${c.name}` : c.name,
      ]),
    );

    return {
      from: w.from,
      to: w.to,
      bucket: w.bucket,
      current: finishTotals(current, spend),
      previous: finishTotals(previous, previousSpend),
      series: [...buckets].map(([start, b]) => ({
        start,
        margin: round2(b.margin),
        expenses: round2(b.expenses),
        net: round2(b.margin - b.expenses),
      })),
      carriers: [...carriers.values()]
        .map((c) => ({
          ...c,
          billed: round2(c.billed),
          carrierCost: round2(c.carrierCost),
          margin: round2(c.margin),
          weightKg: round2(c.weightKg),
        }))
        .sort((a, b) => b.margin - a.margin),
      destinations: [...destinations.values()]
        .map((d) => ({ ...d, margin: round2(d.margin) }))
        .sort((a, b) => b.margin - a.margin)
        .slice(0, DESTINATION_LIMIT),
      expensesByCategory: expensesByCategory
        .map((row) => ({
          category: categoryName.get(row.categoryId) ?? 'Uncategorised',
          amount: round2(row._sum.amount ?? 0),
        }))
        .sort((a, b) => b.amount - a.amount),
      leaks: leaks.sort((a, b) => a.margin - b.margin).slice(0, LEAK_LIMIT),
      unpriced: { orders: unpriced.orders, billed: round2(unpriced.billed) },
      awaitingPayment: {
        orders: awaitingPayment.orders,
        margin: round2(awaitingPayment.margin),
        collected: round2(awaitingPayment.collected),
      },
      checks: {
        refundsNotRecorded: {
          orders: checks.refundsNotRecorded.orders,
          amount: round2(checks.refundsNotRecorded.amount),
        },
        shortPaid: {
          orders: checks.shortPaid.orders,
          amount: round2(checks.shortPaid.amount),
        },
        zeroMargin: checks.zeroMargin,
      },
    };
  }
}
