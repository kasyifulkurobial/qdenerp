import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Tag } from '@prisma/client';
import type { CreateTagDto, TagDto, UpdateTagDto } from '@nusa-erp/core-manifest';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { CommercialActor } from './sales-teams.service';

function toDto(t: Tag): TagDto {
  return {
    id: t.id,
    companyId: t.companyId,
    name: t.name,
    colorHex: t.colorHex,
    createdAt: t.createdAt.toISOString(),
    updatedAt: t.updatedAt.toISOString(),
  };
}

@Injectable()
export class TagsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(actor: CommercialActor): Promise<TagDto[]> {
    const rows = await this.prisma.tag.findMany({
      where: { tenantId: actor.tenantId, companyId: actor.companyId },
      orderBy: { name: 'asc' },
    });
    return rows.map(toDto);
  }

  async create(actor: CommercialActor, dto: CreateTagDto): Promise<TagDto> {
    const name = dto.name.trim();
    if (!name) throw new BadRequestException('Tag name is required');

    const existing = await this.prisma.tag.findFirst({
      where: { companyId: actor.companyId, name },
      select: { id: true },
    });
    if (existing) throw new ConflictException(`Tag "${name}" already exists`);

    const created = await this.prisma.tag.create({
      data: {
        tenantId: actor.tenantId,
        companyId: actor.companyId,
        name,
        colorHex: dto.colorHex?.trim() || null,
      },
    });

    return toDto(created);
  }

  async update(actor: CommercialActor, id: string, dto: UpdateTagDto): Promise<TagDto> {
    const tag = await this.prisma.tag.findFirst({
      where: { id, tenantId: actor.tenantId, companyId: actor.companyId },
    });
    if (!tag) throw new NotFoundException(`Tag with id ${id} not found`);

    if (dto.name) {
      const name = dto.name.trim();
      const existing = await this.prisma.tag.findFirst({
        where: { companyId: actor.companyId, name, NOT: { id } },
        select: { id: true },
      });
      if (existing) throw new ConflictException(`Tag "${name}" already exists`);
    }

    const updated = await this.prisma.tag.update({
      where: { id },
      data: {
        ...(dto.name ? { name: dto.name.trim() } : {}),
        ...(dto.colorHex !== undefined ? { colorHex: dto.colorHex?.trim() || null } : {}),
      },
    });

    return toDto(updated);
  }

  async delete(actor: CommercialActor, id: string): Promise<void> {
    const tag = await this.prisma.tag.findFirst({
      where: { id, tenantId: actor.tenantId, companyId: actor.companyId },
    });
    if (!tag) throw new NotFoundException(`Tag with id ${id} not found`);

    await this.prisma.tag.delete({ where: { id } });
  }
}
