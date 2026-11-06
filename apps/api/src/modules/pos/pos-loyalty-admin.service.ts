import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { PosLoyaltyProgramDto } from '@nusa-erp/core-manifest';
import { PrismaService } from '../../core/prisma/prisma.service';
import { PosActor } from './pos-access';
import { PosConfigService } from './pos-config.service';
import { LoyaltyProgramDto } from './dto/pos.dto';

type Row = Prisma.LoyaltyProgramGetPayload<object>;

const toDto = (p: Row): PosLoyaltyProgramDto => ({
  id: p.id,
  name: p.name,
  programType: p.programType as PosLoyaltyProgramDto['programType'],
  rewardType: p.rewardType as PosLoyaltyProgramDto['rewardType'],
  rewardValue: Number(p.rewardValue),
  minPurchase: Number(p.minPurchase),
  promoCode: p.promoCode,
  usageLimit: p.usageLimit,
  perCustomerLimit: p.perCustomerLimit,
  spendPerPoint: Number(p.spendPerPoint),
  pointValue: Number(p.pointValue),
  isActive: p.isActive,
  startDate: p.startDate?.toISOString() ?? null,
  endDate: p.endDate?.toISOString() ?? null,
});

/** Configuration > Loyalty: create and change promotions, voucher codes and the loyalty card. */
@Injectable()
export class PosLoyaltyAdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: PosConfigService,
  ) {}

  async list(actor: PosActor): Promise<Array<PosLoyaltyProgramDto & { uses: number }>> {
    const rows = await this.prisma.loyaltyProgram.findMany({ where: { tenantId: actor.tenantId, companyId: actor.companyId }, orderBy: [{ isActive: 'desc' }, { createdAt: 'desc' }] });
    const counts = await this.prisma.posOrder.groupBy({ by: ['loyaltyProgramId'], where: { tenantId: actor.tenantId, companyId: actor.companyId, loyaltyProgramId: { not: null }, status: { not: 'CANCELLED' } }, _count: { _all: true } });
    const uses = new Map(counts.map((c) => [c.loyaltyProgramId, c._count._all]));
    return rows.map((r) => ({ ...toDto(r), uses: uses.get(r.id) ?? 0 }));
  }

  async get(actor: PosActor, id: string): Promise<PosLoyaltyProgramDto> {
    const row = await this.prisma.loyaltyProgram.findFirst({ where: { id, tenantId: actor.tenantId, companyId: actor.companyId } });
    if (!row) throw new NotFoundException('Loyalty program not found');
    return toDto(row);
  }

  async save(actor: PosActor, id: string | null, dto: LoyaltyProgramDto): Promise<PosLoyaltyProgramDto> {
    const code = dto.promoCode?.trim() ? dto.promoCode.trim().toUpperCase() : null;
    if (dto.programType === 'COUPON' && !code) throw new BadRequestException('A voucher needs a code');
    if (dto.programType === 'LOYALTY_CARD' && code) throw new BadRequestException('A loyalty card has no code');
    if (dto.rewardType === 'PERCENT' && dto.rewardValue > 100) throw new BadRequestException('A percentage reward cannot be more than 100');
    if (dto.startDate && dto.endDate && new Date(dto.endDate) < new Date(dto.startDate)) throw new BadRequestException('The end date is before the start date');
    if (id) await this.get(actor, id);
    if (code) {
      const dup = await this.prisma.loyaltyProgram.findFirst({ where: { tenantId: actor.tenantId, companyId: actor.companyId, promoCode: { equals: code, mode: 'insensitive' }, ...(id ? { id: { not: id } } : {}) }, select: { id: true } });
      if (dup) throw new ConflictException(`The code ${code} is already used by another program`);
    }
    const data = {
      name: dto.name.trim(),
      programType: dto.programType,
      rewardType: dto.rewardType,
      rewardValue: dto.rewardValue,
      minPurchase: dto.minPurchase,
      promoCode: code,
      usageLimit: dto.usageLimit ?? null,
      perCustomerLimit: dto.perCustomerLimit ?? null,
      ...(dto.spendPerPoint ? { spendPerPoint: dto.spendPerPoint } : {}),
      ...(dto.pointValue ? { pointValue: dto.pointValue } : {}),
      startDate: dto.startDate ? new Date(dto.startDate) : null,
      endDate: dto.endDate ? new Date(dto.endDate) : null,
      isActive: dto.isActive,
    };
    const row = id
      ? await this.prisma.loyaltyProgram.update({ where: { id }, data })
      : await this.prisma.loyaltyProgram.create({ data: { ...data, tenantId: actor.tenantId, companyId: actor.companyId } });
    await this.config.log(actor, id ? 'pos.loyalty.updated' : 'pos.loyalty.created', row.id, { name: row.name, type: row.programType, active: row.isActive }, 'LoyaltyProgram');
    return toDto(row);
  }
}
