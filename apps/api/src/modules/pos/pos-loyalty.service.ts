import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../core/prisma/prisma.service';
import type {
  CalculateRewardsResultDto,
  CouponValidationResultDto,
  PosLoyaltyProgramDto,
} from '@nusa-erp/core-manifest';
import { CalculateRewardsDto, ValidateCouponDto } from './dto/pos.dto';

// Defaults when the company has no active LOYALTY_CARD program: 1 point = Rp 1,000, 1 point per Rp 10,000 spent
export const POINT_REDEMPTION_VALUE_IDR = 1000;
export const SPEND_PER_POINT_IDR = 10000;

export interface LoyaltyRates {
  spendPerPoint: number;
  pointValue: number;
}

@Injectable()
export class PosLoyaltyService {
  constructor(private readonly prisma: PrismaService) {}

  /** Earn and redeem rates: the newest active loyalty card of the company, else the defaults. */
  async rates(tenantId: string, companyId: string): Promise<LoyaltyRates> {
    const card = await this.prisma.loyaltyProgram.findFirst({ where: { tenantId, companyId, isActive: true, programType: 'LOYALTY_CARD' }, orderBy: { createdAt: 'desc' } });
    return { spendPerPoint: card ? Number(card.spendPerPoint) : SPEND_PER_POINT_IDR, pointValue: card ? Number(card.pointValue) : POINT_REDEMPTION_VALUE_IDR };
  }

  /** Completed or pending sales that used the program (cancelled ones free the code again). */
  private async uses(programId: string, customerId?: string | null): Promise<number> {
    return this.prisma.posOrder.count({ where: { loyaltyProgramId: programId, status: { not: 'CANCELLED' }, ...(customerId ? { customerId } : {}) } });
  }

  /**
   * List active loyalty programs for the company (promotions, coupons, loyalty point cards).
   */
  async getPrograms(tenantId: string, companyId: string): Promise<PosLoyaltyProgramDto[]> {
    const now = new Date();
    const programs = await this.prisma.loyaltyProgram.findMany({
      where: {
        tenantId,
        companyId,
        isActive: true,
        OR: [
          { startDate: null, endDate: null },
          { startDate: { lte: now }, endDate: null },
          { startDate: null, endDate: { gte: now } },
          { startDate: { lte: now }, endDate: { gte: now } },
        ],
      },
      orderBy: { createdAt: 'desc' },
    });

    return programs.map((p) => ({
      id: p.id,
      name: p.name,
      programType: p.programType as 'LOYALTY_CARD' | 'PROMOTION' | 'COUPON',
      rewardType: p.rewardType as 'PERCENT' | 'FIXED' | 'POINTS',
      rewardValue: Number(p.rewardValue),
      minPurchase: Number(p.minPurchase),
      promoCode: p.promoCode,
      isActive: p.isActive,
      startDate: p.startDate?.toISOString() ?? null,
      endDate: p.endDate?.toISOString() ?? null,
    }));
  }

  /**
   * Validate a coupon or promo code entered by the cashier.
   */
  async validateCoupon(
    tenantId: string,
    companyId: string,
    dto: ValidateCouponDto,
  ): Promise<CouponValidationResultDto> {
    const code = dto.promoCode.trim().toUpperCase();
    const now = new Date();

    const program = await this.prisma.loyaltyProgram.findFirst({
      where: {
        tenantId,
        companyId,
        isActive: true,
        promoCode: { equals: code, mode: 'insensitive' },
      },
    });

    if (!program) {
      return {
        valid: false,
        message: `Voucher "${code}" was not found or is no longer active.`,
      };
    }

    if (program.startDate && program.startDate > now) {
      return {
        valid: false,
        message: `Voucher "${code}" is not valid yet (starts ${program.startDate.toLocaleDateString('en-GB')}).`,
      };
    }

    if (program.endDate && program.endDate < now) {
      return {
        valid: false,
        message: `Voucher "${code}" expired on ${program.endDate.toLocaleDateString('en-GB')}.`,
      };
    }

    if (program.usageLimit !== null && (await this.uses(program.id)) >= program.usageLimit) {
      return { valid: false, message: `Voucher "${code}" has reached its usage limit.` };
    }
    if (program.perCustomerLimit !== null && dto.customerId && (await this.uses(program.id, dto.customerId)) >= program.perCustomerLimit) {
      return { valid: false, message: `This member already used voucher "${code}" the maximum number of times.` };
    }

    const minPurchase = Number(program.minPurchase);
    if (dto.subtotal < minPurchase) {
      return {
        valid: false,
        message: `The voucher needs a minimum purchase of Rp ${minPurchase.toLocaleString('id-ID')}.`,
      };
    }

    const rewardValue = Number(program.rewardValue);
    let discountAmount = 0;

    if (program.rewardType === 'PERCENT') {
      discountAmount = Math.round(dto.subtotal * (rewardValue / 100));
    } else if (program.rewardType === 'FIXED') {
      discountAmount = Math.min(dto.subtotal, rewardValue);
    } else if (program.rewardType === 'POINTS') {
      discountAmount = 0; // Bonus points handled at checkout
    }

    return {
      valid: true,
      programId: program.id,
      programName: program.name,
      rewardType: program.rewardType as 'PERCENT' | 'FIXED' | 'POINTS',
      rewardValue,
      discountAmount,
      message: `Voucher "${code}" applied. You save Rp ${discountAmount.toLocaleString('id-ID')}`,
    };
  }

  /**
   * Calculate live rewards: automatic promotion, applied coupon, and member loyalty points.
   */
  async calculateRewards(
    tenantId: string,
    companyId: string,
    dto: CalculateRewardsDto,
  ): Promise<CalculateRewardsResultDto> {
    const programs = await this.getPrograms(tenantId, companyId);
    const rates = await this.rates(tenantId, companyId);
    let subtotalRemaining = dto.subtotal;
    let totalDiscount = 0;

    // 1. Automatic Promotion (programs without promoCode)
    let appliedPromo: CalculateRewardsResultDto['appliedPromo'] = null;
    // A promotion with a usage limit is only offered while a use is left (the sale that takes the last use is counted at checkout), and
    // never next to a voucher: the order records one program, so the use of the second one would never be counted against its limit.
    const candidates = programs.filter((p) => p.programType === 'PROMOTION' && !p.promoCode && dto.subtotal >= p.minPurchase);
    const limited = candidates.length
      ? await this.prisma.loyaltyProgram.findMany({ where: { tenantId, companyId, id: { in: candidates.map((p) => p.id) }, OR: [{ usageLimit: { not: null } }, { perCustomerLimit: { not: null } }] }, select: { id: true, usageLimit: true, perCustomerLimit: true } })
      : [];
    const limitsOf = new Map(limited.map((l) => [l.id, l]));
    const withCoupon = Boolean(dto.promoCode && dto.promoCode.trim());
    const autoPromos: typeof candidates = [];
    for (const promo of candidates) {
      const limits = limitsOf.get(promo.id);
      if (!limits) {
        autoPromos.push(promo);
        continue;
      }
      if (withCoupon) continue;
      if (limits.usageLimit !== null && (await this.uses(promo.id)) >= limits.usageLimit) continue;
      if (limits.perCustomerLimit !== null && dto.customerId && (await this.uses(promo.id, dto.customerId)) >= limits.perCustomerLimit) continue;
      autoPromos.push(promo);
    }

    if (autoPromos.length > 0) {
      // Pick best promotion
      let maxDiscount = 0;
      let bestPromo = autoPromos[0]!;

      for (const promo of autoPromos) {
        let disc = 0;
        if (promo.rewardType === 'PERCENT') {
          disc = Math.round(dto.subtotal * (promo.rewardValue / 100));
        } else if (promo.rewardType === 'FIXED') {
          disc = Math.min(dto.subtotal, promo.rewardValue);
        }
        if (disc > maxDiscount) {
          maxDiscount = disc;
          bestPromo = promo;
        }
      }

      if (maxDiscount > 0) {
        appliedPromo = {
          programId: bestPromo.id,
          programName: bestPromo.name,
          discountAmount: maxDiscount,
        };
        totalDiscount += maxDiscount;
        subtotalRemaining = Math.max(0, subtotalRemaining - maxDiscount);
      }
    }

    // 2. Applied Coupon (if promoCode provided)
    let appliedCoupon: CalculateRewardsResultDto['appliedCoupon'] = null;
    let couponMessage: string | null = null;
    let bonusPoints = 0;
    if (dto.promoCode && dto.promoCode.trim()) {
      const couponRes = await this.validateCoupon(tenantId, companyId, {
        promoCode: dto.promoCode,
        subtotal: subtotalRemaining,
        customerId: dto.customerId,
      });

      if (!couponRes.valid) couponMessage = couponRes.message ?? null;
      const givesPoints = couponRes.valid && couponRes.rewardType === 'POINTS';
      if (givesPoints && !dto.customerId) {
        // Bonus points need a member to receive them
        couponMessage = `Voucher "${dto.promoCode.trim().toUpperCase()}" gives bonus points: select a member first.`;
      } else if (couponRes.valid && (couponRes.discountAmount || givesPoints)) {
        bonusPoints = givesPoints ? Math.max(0, Math.floor(couponRes.rewardValue ?? 0)) : 0;
        appliedCoupon = {
          programId: couponRes.programId!,
          programName: couponRes.programName!,
          discountAmount: couponRes.discountAmount ?? 0,
          code: dto.promoCode.trim().toUpperCase(),
          ...(bonusPoints > 0 ? { bonusPoints } : {}),
        };
        totalDiscount += couponRes.discountAmount ?? 0;
        subtotalRemaining = Math.max(0, subtotalRemaining - (couponRes.discountAmount ?? 0));
      }
    }

    // 3. Customer Points Redemption & Earning
    let pointsRedemptionValue = 0;
    let pointsToRedeem = 0;
    let customerPoints = 0;

    if (dto.customerId) {
      const contact = await this.prisma.contact.findFirst({
        where: { id: dto.customerId, tenantId, companyId },
        select: { loyaltyPoints: true },
      });

      const currentPoints = contact?.loyaltyPoints ?? 0;
      customerPoints = currentPoints;
      const requestedRedeem = Math.max(0, dto.pointsToRedeem ?? 0);

      if (requestedRedeem > 0 && currentPoints > 0) {
        // Never more points than the remaining amount can use
        pointsToRedeem = Math.min(requestedRedeem, currentPoints, Math.ceil(subtotalRemaining / rates.pointValue));
        const maxRedemptionValue = pointsToRedeem * rates.pointValue;
        pointsRedemptionValue = Math.min(subtotalRemaining, maxRedemptionValue);
        totalDiscount += pointsRedemptionValue;
        subtotalRemaining = Math.max(0, subtotalRemaining - pointsRedemptionValue);
      }
    }

    // Points earned on net transaction after discounts
    const pointsEarnable = Math.floor(subtotalRemaining / rates.spendPerPoint) + bonusPoints;

    return {
      appliedPromo,
      appliedCoupon,
      pointsEarnable,
      pointsRedemptionValue,
      pointsToRedeem,
      totalDiscount,
      finalSubtotal: subtotalRemaining,
      customerPoints,
      spendPerPoint: rates.spendPerPoint,
      pointValue: rates.pointValue,
      couponMessage,
    };
  }
}

