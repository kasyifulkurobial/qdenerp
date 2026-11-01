import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { CrmLostReason } from '@prisma/client';
import type { CreateCrmLostReasonDto, CrmLostReasonDto, UpdateCrmLostReasonDto } from '@nusa-erp/core-manifest';
import { PrismaService } from '../prisma/prisma.service';
import { CommercialActor } from './sales-teams.service';

const DEFAULT_LOST_REASONS = [
  { name: 'Too Expensive', sequence: 10 },
  { name: 'Competitor Advantage', sequence: 20 },
  { name: 'Lack of Features', sequence: 30 },
  { name: 'Budget Canceled', sequence: 40 },
  { name: 'No Response / Ghosted', sequence: 50 },
];

function toDto(r: CrmLostReason): CrmLostReasonDto {
  return {
    id: r.id,
    companyId: r.companyId,
    name: r.name,
    sequence: r.sequence,
    isActive: r.isActive,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  };
}

@Injectable()
export class CrmLostReasonsService {
  constructor(private readonly prisma: PrismaService) {}

  async ensureDefaults(tenantId: string, companyId: string): Promise<void> {
    const count = await this.prisma.crmLostReason.count({ where: { companyId } });
    if (count > 0) return;

    await this.prisma.crmLostReason.createMany({
      data: DEFAULT_LOST_REASONS.map((r) => ({ tenantId, companyId, name: r.name, sequence: r.sequence })),
      skipDuplicates: true,
    });
  }

  async list(actor: CommercialActor, includeInactive = false): Promise<CrmLostReasonDto[]> {
    await this.ensureDefaults(actor.tenantId, actor.companyId);
    const rows = await this.prisma.crmLostReason.findMany({
      where: {
        tenantId: actor.tenantId,
        companyId: actor.companyId,
        ...(includeInactive ? {} : { isActive: true }),
      },
      orderBy: [{ sequence: 'asc' }, { name: 'asc' }],
    });
    return rows.map(toDto);
  }

  async create(actor: CommercialActor, dto: CreateCrmLostReasonDto): Promise<CrmLostReasonDto> {
    const name = dto.name.trim();
    if (!name) throw new BadRequestException('Reason name is required');
    const existing = await this.prisma.crmLostReason.findFirst({ where: { companyId: actor.companyId, name } });
    if (existing) throw new ConflictException(`Lost reason "${name}" already exists`);

    const created = await this.prisma.crmLostReason.create({
      data: {
        tenantId: actor.tenantId,
        companyId: actor.companyId,
        name,
        sequence: dto.sequence ?? 10,
        isActive: dto.isActive ?? true,
      },
    });
    return toDto(created);
  }

  async update(actor: CommercialActor, id: string, dto: UpdateCrmLostReasonDto): Promise<CrmLostReasonDto> {
    const reason = await this.prisma.crmLostReason.findFirst({
      where: { id, tenantId: actor.tenantId, companyId: actor.companyId },
    });
    if (!reason) throw new NotFoundException(`Lost reason with id ${id} not found`);

    if (dto.name) {
      const name = dto.name.trim();
      const existing = await this.prisma.crmLostReason.findFirst({
        where: { companyId: actor.companyId, name, NOT: { id } },
      });
      if (existing) throw new ConflictException(`Lost reason "${name}" already exists`);
    }

    const updated = await this.prisma.crmLostReason.update({
      where: { id },
      data: {
        ...(dto.name ? { name: dto.name.trim() } : {}),
        ...(dto.sequence !== undefined ? { sequence: dto.sequence } : {}),
        ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
      },
    });
    return toDto(updated);
  }

  async delete(actor: CommercialActor, id: string): Promise<void> {
    const reason = await this.prisma.crmLostReason.findFirst({
      where: { id, tenantId: actor.tenantId, companyId: actor.companyId },
    });
    if (!reason) throw new NotFoundException(`Lost reason with id ${id} not found`);

    await this.prisma.crmLostReason.delete({ where: { id } });
  }
}
