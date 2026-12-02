import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../core/prisma/prisma.service';
import type {
  CreateQuotationTemplateInput,
  QuotationTemplateDto,
  QuotationTemplateLineDto,
  UpdateQuotationTemplateInput,
} from '@nusa-erp/core-manifest';

export interface SalesActor {
  tenantId: string;
  companyId: string;
  userId: string;
}

@Injectable()
export class QuotationTemplatesService {
  constructor(private readonly prisma: PrismaService) {}

  async list(actor: SalesActor): Promise<QuotationTemplateDto[]> {
    const templates = await this.prisma.quotationTemplate.findMany({
      where: {
        tenantId: actor.tenantId,
        companyId: actor.companyId,
      },
      orderBy: [{ sequence: 'asc' }, { createdAt: 'desc' }],
      include: {
        _count: {
          select: { lines: true },
        },
      },
    });

    return templates.map((t) => ({
      id: t.id,
      companyId: t.companyId,
      name: t.name,
      validityDays: t.validityDays,
      notes: t.notes,
      termsAndConditions: t.termsAndConditions,
      isActive: t.isActive,
      sequence: t.sequence,
      linesCount: t._count.lines,
      createdAt: t.createdAt.toISOString(),
      updatedAt: t.updatedAt.toISOString(),
    }));
  }

  async getById(actor: SalesActor, id: string): Promise<QuotationTemplateDto> {
    const template = await this.prisma.quotationTemplate.findFirst({
      where: {
        id,
        tenantId: actor.tenantId,
        companyId: actor.companyId,
      },
      include: {
        lines: {
          orderBy: { sequence: 'asc' },
          include: {
            product: {
              select: {
                id: true,
                name: true,
                internalReference: true,
              },
            },
            uom: {
              select: {
                id: true,
                name: true,
              },
            },
          },
        },
      },
    });

    if (!template) {
      throw new NotFoundException(`Quotation template with ID ${id} not found`);
    }

    const lines: QuotationTemplateLineDto[] = template.lines.map((l) => ({
      id: l.id,
      templateId: l.templateId,
      sequence: l.sequence,
      lineType: l.lineType as any,
      productId: l.productId,
      productName: l.product?.name ?? null,
      productSku: l.product?.internalReference ?? null,
      name: l.name,
      quantity: l.quantity.toString(),
      uomId: l.uomId,
      uomName: l.uom?.name ?? null,
      unitPrice: l.unitPrice ? l.unitPrice.toString() : null,
      discountPercent: l.discountPercent.toString(),
      isOptional: l.isOptional,
    }));

    return {
      id: template.id,
      companyId: template.companyId,
      name: template.name,
      validityDays: template.validityDays,
      notes: template.notes,
      termsAndConditions: template.termsAndConditions,
      isActive: template.isActive,
      sequence: template.sequence,
      linesCount: lines.length,
      lines,
      createdAt: template.createdAt.toISOString(),
      updatedAt: template.updatedAt.toISOString(),
    };
  }

  /** Units of measure are tenant-wide rows: a unit id of another tenant must not be attached to a template line */
  private async assertUoms(actor: SalesActor, ids: Array<string | null | undefined>) {
    const wanted = Array.from(new Set(ids.filter((v): v is string => typeof v === 'string' && v.length > 0)));
    if (wanted.length === 0) return;
    const found = await this.prisma.uom.count({ where: { id: { in: wanted }, tenantId: actor.tenantId } });
    if (found !== wanted.length) throw new BadRequestException('The selected unit of measure was not found');
  }

  async create(actor: SalesActor, dto: CreateQuotationTemplateInput): Promise<QuotationTemplateDto> {
    if (!dto.name || !dto.name.trim()) {
      throw new BadRequestException('Template name is required');
    }

    // A template line can only point at a product of this company (its name and reference would show on the template)
    await assertOwnedProducts(this.prisma, actor, (dto.lines || []).map((l) => l.productId));
    await this.assertUoms(actor, (dto.lines || []).map((l) => l.uomId));
    const linesData = (dto.lines || []).map((l, index) => ({
      tenantId: actor.tenantId,
      companyId: actor.companyId,
      sequence: l.sequence ?? (index + 1) * 10,
      lineType: l.lineType ?? 'PRODUCT',
      productId: l.productId || null,
      name: l.name.trim(),
      quantity: new Prisma.Decimal(l.quantity || 1),
      uomId: l.uomId || null,
      unitPrice: l.unitPrice != null ? new Prisma.Decimal(l.unitPrice) : null,
      discountPercent: new Prisma.Decimal(l.discountPercent || 0),
      isOptional: Boolean(l.isOptional),
    }));

    const created = await this.prisma.quotationTemplate.create({
      data: {
        tenantId: actor.tenantId,
        companyId: actor.companyId,
        name: dto.name.trim(),
        validityDays: dto.validityDays ?? 30,
        notes: dto.notes?.trim() || null,
        termsAndConditions: dto.termsAndConditions?.trim() || null,
        isActive: dto.isActive ?? true,
        sequence: dto.sequence ?? 10,
        lines: {
          create: linesData,
        },
      },
    });

    return this.getById(actor, created.id);
  }

  async update(actor: SalesActor, id: string, dto: UpdateQuotationTemplateInput): Promise<QuotationTemplateDto> {
    await this.getById(actor, id);
    if (dto.lines !== undefined) {
      await assertOwnedProducts(this.prisma, actor, dto.lines.map((l) => l.productId));
      await this.assertUoms(actor, dto.lines.map((l) => l.uomId));
    }

    const data: Prisma.QuotationTemplateUpdateInput = {};
    if (dto.name !== undefined) data.name = dto.name.trim();
    if (dto.validityDays !== undefined) data.validityDays = dto.validityDays;
    if (dto.notes !== undefined) data.notes = dto.notes?.trim() || null;
    if (dto.termsAndConditions !== undefined) data.termsAndConditions = dto.termsAndConditions?.trim() || null;
    if (dto.isActive !== undefined) data.isActive = dto.isActive;
    if (dto.sequence !== undefined) data.sequence = dto.sequence;

    await this.prisma.$transaction(async (tx) => {
      await tx.quotationTemplate.update({
        where: { id },
        data,
      });

      if (dto.lines !== undefined) {
        // Replace lines with updated array
        await tx.quotationTemplateLine.deleteMany({
          where: { templateId: id },
        });

        if (dto.lines.length > 0) {
          const linesData = dto.lines.map((l, index) => ({
            tenantId: actor.tenantId,
            companyId: actor.companyId,
            templateId: id,
            sequence: l.sequence ?? (index + 1) * 10,
            lineType: l.lineType ?? 'PRODUCT',
            productId: l.productId || null,
            name: l.name.trim(),
            quantity: new Prisma.Decimal(l.quantity || 1),
            uomId: l.uomId || null,
            unitPrice: l.unitPrice != null ? new Prisma.Decimal(l.unitPrice) : null,
            discountPercent: new Prisma.Decimal(l.discountPercent || 0),
            isOptional: Boolean(l.isOptional),
          }));

          await tx.quotationTemplateLine.createMany({
            data: linesData,
          });
        }
      }
    });

    return this.getById(actor, id);
  }

  async delete(actor: SalesActor, id: string): Promise<{ success: boolean; id: string }> {
    await this.getById(actor, id);

    await this.prisma.quotationTemplate.delete({
      where: { id },
    });

    return { success: true, id };
  }
}

/** Product ids of a template that are not products of the company are refused (assertOwned has no product kind: products are checked here). */
async function assertOwnedProducts(prisma: PrismaService, actor: SalesActor, ids: Array<string | null | undefined>): Promise<void> {
  const wanted = Array.from(new Set(ids.filter((v): v is string => typeof v === 'string' && v.length > 0)));
  if (wanted.length === 0) return;
  const found = await prisma.product.count({ where: { id: { in: wanted }, tenantId: actor.tenantId, companyId: actor.companyId } });
  if (found !== wanted.length) throw new BadRequestException('A product of the template was not found in the active company');
}
