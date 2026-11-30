import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, type Coupon } from '@prisma/client';
import type {
  CouponCheckDto,
  CouponDetailDto,
  CouponDto,
  CouponUsageDto,
} from '@nationwide/shared-types';
import { PrismaService } from '../../database/prisma.service';

function toCouponDto(
  coupon: Coupon & { customer?: { name: string } | null },
): CouponDto {
  return {
    id: coupon.id,
    code: coupon.code,
    discountAmount: coupon.discountAmount,
    isActive: coupon.isActive,
    expiresAt: coupon.expiresAt ? coupon.expiresAt.toISOString() : null,
    maxRedemptions: coupon.maxRedemptions,
    timesUsed: coupon.timesUsed,
    customerId: coupon.customerId,
    customerName: coupon.customer?.name ?? null,
    oncePerCustomer: coupon.oncePerCustomer,
    startsAt: coupon.startsAt ? coupon.startsAt.toISOString() : null,
    minOrderAmount: coupon.minOrderAmount,
    note: coupon.note,
    createdAt: coupon.createdAt.toISOString(),
  };
}

/** Who is using the code, and on what, for the checks that depend on it. */
export interface CouponContext {
  customerId?: string;
  /** The price the code would come off; 0 or missing when it is not known yet. */
  amount?: number;
  /** A pickup that already holds the code and must not count against the customer's own use. */
  excludePickupId?: string;
}

/**
 * Discount codes: flat rupees off, created by an admin, applied when a payment is recorded.
 *
 * A code nobody has used is deleted outright. One that discounted a booking is hidden instead
 * (deletedAt): those bookings point at it and have to keep saying which code they used.
 */
@Injectable()
export class CouponsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(): Promise<CouponDto[]> {
    const coupons = await this.prisma.coupon.findMany({
      where: { deletedAt: null },
      orderBy: { createdAt: 'desc' },
      include: { customer: { select: { name: true } } },
    });
    return coupons.map(toCouponDto);
  }

  async create(
    input: {
      code: string;
      discountAmount: number;
      expiresAt?: string;
      maxRedemptions?: number;
      customerId?: string;
      oncePerCustomer?: boolean;
      startsAt?: string;
      minOrderAmount?: number;
      note?: string;
    },
    adminId: string,
  ): Promise<CouponDto> {
    const code = normalizeCode(input.code);
    if (input.customerId) {
      const customer = await this.prisma.customer.findUnique({
        where: { id: input.customerId },
        select: { id: true },
      });
      if (!customer) throw new NotFoundException('That customer was not found');
    }
    if (
      input.startsAt &&
      input.expiresAt &&
      new Date(input.startsAt) >= new Date(input.expiresAt)
    ) {
      throw new BadRequestException('The start date must be before the expiry');
    }
    try {
      const coupon = await this.prisma.coupon.create({
        data: {
          code,
          discountAmount: input.discountAmount,
          expiresAt: input.expiresAt ? new Date(input.expiresAt) : null,
          maxRedemptions: input.maxRedemptions ?? null,
          customerId: input.customerId ?? null,
          oncePerCustomer: input.oncePerCustomer ?? false,
          startsAt: input.startsAt ? new Date(input.startsAt) : null,
          minOrderAmount: input.minOrderAmount ?? null,
          note: input.note?.trim() || null,
          createdByAdminId: adminId,
        },
        include: { customer: { select: { name: true } } },
      });
      return toCouponDto(coupon);
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        const existing = await this.prisma.coupon.findUnique({
          where: { code },
          select: { deletedAt: true },
        });
        throw new ConflictException(
          existing?.deletedAt
            ? `Coupon ${code} was deleted after it had been used, so the code cannot be reused. Choose another code.`
            : `Coupon ${code} already exists`,
        );
      }
      throw error;
    }
  }

  private async findLive(id: string): Promise<Coupon> {
    const coupon = await this.prisma.coupon.findUnique({
      where: { id },
      include: { customer: { select: { name: true } } },
    });
    if (!coupon || coupon.deletedAt) {
      throw new NotFoundException('Coupon not found');
    }
    return coupon;
  }

  async setActive(id: string, isActive: boolean): Promise<CouponDto> {
    await this.findLive(id);
    const updated = await this.prisma.coupon.update({
      where: { id },
      data: { isActive },
    });
    return toCouponDto(updated);
  }

  /**
   * Who used a code: every booking it was applied to, newest first. A pickup that became an order
   * is listed once, as the pickup (with its order), not again as the order.
   */
  async detail(id: string): Promise<CouponDetailDto> {
    const coupon = await this.findLive(id);
    const [pickups, orders] = await Promise.all([
      this.prisma.pickupRequest.findMany({
        where: { couponId: id },
        orderBy: { createdAt: 'desc' },
        include: {
          customer: { select: { name: true, phone: true } },
          order: {
            select: {
              id: true,
              shipments: {
                select: { internalTrackingNumber: true },
                orderBy: { createdAt: 'asc' },
                take: 1,
              },
            },
          },
        },
      }),
      this.prisma.order.findMany({
        where: { couponId: id, pickupRequest: { is: null } },
        orderBy: { createdAt: 'desc' },
        include: {
          customer: { select: { name: true, phone: true } },
          shipments: {
            select: { internalTrackingNumber: true },
            orderBy: { createdAt: 'asc' },
            take: 1,
          },
        },
      }),
    ]);

    const usages: CouponUsageDto[] = [
      ...pickups.map((p) => ({
        id: p.id,
        kind: 'PICKUP' as const,
        customerId: p.customerId,
        customerName: p.customer.name,
        customerPhone: p.customer.phone,
        discountAmount: p.discountAmount ?? 0,
        // Redeemed when the parcel is accepted and becomes an order (acceptParcel), not at booking.
        redeemed: Boolean(p.orderId),
        status: p.status,
        orderId: p.order?.id ?? null,
        trackingNumber: p.order?.shipments[0]?.internalTrackingNumber ?? null,
        usedAt: p.createdAt.toISOString(),
      })),
      ...orders.map((o) => ({
        id: o.id,
        kind: 'ORDER' as const,
        customerId: o.customerId,
        customerName: o.customer.name,
        customerPhone: o.customer.phone,
        discountAmount: o.discountAmount ?? 0,
        redeemed: true,
        status: o.status,
        orderId: o.id,
        trackingNumber: o.shipments[0]?.internalTrackingNumber ?? null,
        usedAt: (o.paidAt ?? o.createdAt).toISOString(),
      })),
    ].sort((a, b) => b.usedAt.localeCompare(a.usedAt));

    return { coupon: toCouponDto(coupon), usages };
  }

  /**
   * Delete a code. Never used: gone, and the code is free again. Used: hidden from the list and
   * refused from now on, but kept, because the bookings it discounted still name it.
   */
  async remove(id: string): Promise<{ hidden: boolean }> {
    await this.findLive(id);
    const [pickups, orders] = await Promise.all([
      this.prisma.pickupRequest.count({ where: { couponId: id } }),
      this.prisma.order.count({ where: { couponId: id } }),
    ]);
    if (pickups + orders === 0) {
      await this.prisma.coupon.delete({ where: { id } });
      return { hidden: false };
    }
    await this.prisma.coupon.update({
      where: { id },
      data: { deletedAt: new Date(), isActive: false },
    });
    return { hidden: true };
  }

  /** What a code takes off a price, for the customer to see before booking. Claims nothing. */
  async check(
    code: string,
    amount: number,
    customerId?: string,
  ): Promise<CouponCheckDto> {
    const coupon = await this.validate(code, { customerId, amount });
    return {
      code: coupon.code,
      // 0 means "priced at pickup": the whole amount comes off once there is a price.
      discountAmount:
        amount > 0
          ? Math.min(coupon.discountAmount, amount)
          : coupon.discountAmount,
    };
  }

  /**
   * Resolve a code to the coupon it names, rejecting anything that cannot be used right now.
   *
   * This is the trust boundary: the admin screen previews a discount from the list it already
   * holds, but what actually comes off an order is decided here, against the database, at the
   * moment the payment is recorded.
   */
  async validate(code: string, ctx: CouponContext = {}): Promise<Coupon> {
    const coupon = await this.prisma.coupon.findUnique({
      where: { code: normalizeCode(code) },
    });
    if (!coupon || coupon.deletedAt) {
      throw new NotFoundException(`Unknown coupon code: ${code}`);
    }
    if (!coupon.isActive) {
      throw new BadRequestException(
        `Coupon ${coupon.code} is no longer active`,
      );
    }
    if (coupon.expiresAt && coupon.expiresAt.getTime() < Date.now()) {
      throw new BadRequestException(`Coupon ${coupon.code} has expired`);
    }
    if (
      coupon.maxRedemptions !== null &&
      coupon.timesUsed >= coupon.maxRedemptions
    ) {
      throw new BadRequestException(
        `Coupon ${coupon.code} has been fully redeemed`,
      );
    }
    if (coupon.startsAt && coupon.startsAt.getTime() > Date.now()) {
      throw new BadRequestException(`Coupon ${coupon.code} is not live yet`);
    }
    // A code made for one customer says nothing more than "not valid" to anyone else, so the
    // existence of someone's private code is not confirmed to a stranger.
    if (
      coupon.customerId &&
      ctx.customerId &&
      coupon.customerId !== ctx.customerId
    ) {
      throw new NotFoundException(`Unknown coupon code: ${code}`);
    }
    if (coupon.minOrderAmount && ctx.amount && ctx.amount > 0) {
      if (ctx.amount < coupon.minOrderAmount) {
        throw new BadRequestException(
          `Coupon ${coupon.code} needs an order of at least ₹${coupon.minOrderAmount}`,
        );
      }
    }
    if (coupon.oncePerCustomer && ctx.customerId) {
      const uses = await this.customerUses(
        coupon.id,
        ctx.customerId,
        ctx.excludePickupId,
      );
      if (uses > 0) {
        throw new BadRequestException(
          `Coupon ${coupon.code} has already been used on your account`,
        );
      }
    }
    return coupon;
  }

  /**
   * How many times this customer has used the code: orders it discounted, plus pickups still
   * holding it that have not become an order yet (and are not cancelled), so two bookings cannot
   * both claim a once-only code before either is paid.
   */
  private async customerUses(
    couponId: string,
    customerId: string,
    excludePickupId?: string,
  ): Promise<number> {
    const [orders, pickups] = await Promise.all([
      this.prisma.order.count({
        where: { couponId, customerId, status: { not: 'CANCELLED' } },
      }),
      this.prisma.pickupRequest.count({
        where: {
          couponId,
          customerId,
          orderId: null,
          status: { notIn: ['CANCELLED', 'REJECTED'] },
          ...(excludePickupId ? { id: { not: excludePickupId } } : {}),
        },
      }),
    ]);
    return orders + pickups;
  }

  /**
   * Claim one redemption, atomically. The `timesUsed < maxRedemptions` guard lives in the WHERE
   * clause rather than in a read-then-write, so two payments recorded at the same moment cannot
   * both take the last redemption of a limited code.
   */
  async redeem(code: string, ctx: CouponContext = {}): Promise<Coupon> {
    const coupon = await this.validate(code, ctx);
    const claim = await this.prisma.coupon.updateMany({
      where:
        coupon.maxRedemptions === null
          ? { id: coupon.id, isActive: true, deletedAt: null }
          : {
              id: coupon.id,
              isActive: true,
              deletedAt: null,
              timesUsed: { lt: coupon.maxRedemptions },
            },
      data: { timesUsed: { increment: 1 } },
    });
    if (claim.count === 0) {
      throw new BadRequestException(
        `Coupon ${coupon.code} has been fully redeemed`,
      );
    }
    return coupon;
  }
}

function normalizeCode(code: string): string {
  return code.trim().toUpperCase();
}
