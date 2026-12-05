import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type {
  GenerateVariantsResult,
  ProductAttributeDto,
  ProductTemplateDetailDto,
  ProductTemplateListItemDto,
  ProductVariantInfoDto,
  VariantDto,
} from '@nusa-erp/core-manifest';
import { PrismaService } from '../../core/prisma/prisma.service';
import { AuditService } from '../../core/audit/audit.service';
import type { ModuleActor } from '../../core/modules/module-active.guard';
import { ProductsService } from './products.service';
import {
  AttributeDto,
  AttributeValueDto,
  CreateTemplateDto,
  GenerateVariantsDto,
  UpdateAttributeDto,
  UpdateAttributeValueDto,
  UpdateTemplateDto,
} from './dto/product-variants.dto';

/** Variants created per request and per template: combinations are never generated without a bound. */
export const MAX_VARIANTS_PER_REQUEST = 100;
export const MAX_VARIANTS_PER_TEMPLATE = 500;

const attributeInclude = { values: { orderBy: [{ sequence: 'asc' }, { name: 'asc' }] } } satisfies Prisma.ProductAttributeInclude;

const variantInclude = {
  variantValues: { include: { attributeValue: { include: { attribute: { select: { id: true, name: true, sequence: true } } } } } },
} satisfies Prisma.ProductInclude;

type VariantRow = Prisma.ProductGetPayload<{ include: typeof variantInclude }>;

export function variantValues(p: VariantRow) {
  return p.variantValues
    .map((v) => ({ attributeId: v.attributeValue.attribute.id, attributeName: v.attributeValue.attribute.name, valueId: v.attributeValue.id, valueName: v.attributeValue.name, seq: v.attributeValue.attribute.sequence }))
    .sort((a, b) => a.seq - b.seq || a.attributeName.localeCompare(b.attributeName))
    .map(({ seq: _seq, ...v }) => v);
}

export function toVariantDto(p: VariantRow, onHand: string | null = null): VariantDto {
  return {
    productId: p.id,
    name: p.name,
    sku: p.internalReference,
    barcode: p.barcode,
    isActive: p.isActive,
    salePrice: p.salePrice.toFixed(2),
    values: variantValues(p),
    onHand,
  };
}

/**
 * Product templates and their variants. A variant is a regular Product (same id space as simple products),
 * so stock, sales, purchases, POS and invoices need no change. Simple products are untouched (templateId null).
 */
@Injectable()
export class ProductVariantsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly products: ProductsService,
  ) {}

  // -------------------------------------------------------------
  // ATTRIBUTES
  // -------------------------------------------------------------

  async attributes(actor: ModuleActor): Promise<ProductAttributeDto[]> {
    await this.products.assertModuleActive(actor.tenantId);
    const rows = await this.prisma.productAttribute.findMany({ where: { tenantId: actor.tenantId, companyId: actor.companyId }, include: attributeInclude, orderBy: [{ sequence: 'asc' }, { name: 'asc' }] });
    return rows.map((a) => ({
      id: a.id,
      name: a.name,
      sequence: a.sequence,
      values: a.values.map((v) => ({ id: v.id, name: v.name, code: v.code, sequence: v.sequence, priceExtra: v.priceExtra.toFixed(2) })),
    }));
  }

  async createAttribute(actor: ModuleActor, dto: AttributeDto): Promise<ProductAttributeDto[]> {
    await this.products.assertModuleActive(actor.tenantId);
    this.assertUniqueValues(dto.values);
    try {
      const row = await this.prisma.productAttribute.create({
        data: {
          tenantId: actor.tenantId,
          companyId: actor.companyId,
          name: dto.name.trim(),
          sequence: dto.sequence ?? 0,
          values: {
            create: dto.values.map((v, i) => ({
              name: v.name.trim(),
              code: v.code.toUpperCase(),
              sequence: v.sequence ?? i,
              priceExtra: new Prisma.Decimal(v.priceExtra ?? 0),
            })),
          },
        },
      });
      await this.log(actor, 'product.attribute.created', row.id, { name: row.name, values: dto.values.length });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') throw new ConflictException(`Attribute "${dto.name.trim()}" already exists`);
      throw err;
    }
    return this.attributes(actor);
  }

  async updateAttribute(actor: ModuleActor, attributeId: string, dto: UpdateAttributeDto): Promise<ProductAttributeDto[]> {
    await this.products.assertModuleActive(actor.tenantId);
    const existing = await this.prisma.productAttribute.findFirst({ where: { id: attributeId, tenantId: actor.tenantId, companyId: actor.companyId } });
    if (!existing) throw new NotFoundException('Attribute not found');
    const data: Prisma.ProductAttributeUpdateInput = {};
    if (dto.name !== undefined) data.name = dto.name.trim();
    if (dto.sequence !== undefined) data.sequence = dto.sequence;
    try {
      await this.prisma.productAttribute.update({ where: { id: attributeId }, data });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') throw new ConflictException(`Attribute "${dto.name?.trim()}" already exists`);
      throw err;
    }
    await this.log(actor, 'product.attribute.updated', attributeId, { ...dto });
    return this.attributes(actor);
  }

  async deleteAttribute(actor: ModuleActor, attributeId: string): Promise<ProductAttributeDto[]> {
    await this.products.assertModuleActive(actor.tenantId);
    const existing = await this.prisma.productAttribute.findFirst({
      where: { id: attributeId, tenantId: actor.tenantId, companyId: actor.companyId },
      include: { _count: { select: { templates: true } } },
    });
    if (!existing) throw new NotFoundException('Attribute not found');
    if (existing._count.templates > 0) {
      throw new BadRequestException(`Attribute "${existing.name}" is used on ${existing._count.templates} template(s) and cannot be deleted.`);
    }
    try {
      await this.prisma.productAttribute.delete({ where: { id: attributeId } });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2003') {
        throw new BadRequestException(`Attribute "${existing.name}" is referenced by other records and cannot be deleted.`);
      }
      throw err;
    }
    await this.log(actor, 'product.attribute.deleted', attributeId, { name: existing.name });
    return this.attributes(actor);
  }

  async addValue(actor: ModuleActor, attributeId: string, dto: AttributeValueDto): Promise<ProductAttributeDto[]> {
    await this.products.assertModuleActive(actor.tenantId);
    const attribute = await this.prisma.productAttribute.findFirst({ where: { id: attributeId, tenantId: actor.tenantId, companyId: actor.companyId }, select: { id: true } });
    if (!attribute) throw new NotFoundException('Attribute not found');
    try {
      await this.prisma.productAttributeValue.create({
        data: {
          attributeId,
          name: dto.name.trim(),
          code: dto.code.toUpperCase(),
          sequence: dto.sequence ?? 0,
          priceExtra: new Prisma.Decimal(dto.priceExtra ?? 0),
        },
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') throw new ConflictException('This attribute already has a value with that name or code');
      throw err;
    }
    await this.log(actor, 'product.attribute.value_added', attributeId, { name: dto.name.trim(), code: dto.code.toUpperCase(), priceExtra: dto.priceExtra ?? 0 });
    return this.attributes(actor);
  }

  async updateValue(actor: ModuleActor, attributeId: string, valueId: string, dto: UpdateAttributeValueDto): Promise<ProductAttributeDto[]> {
    await this.products.assertModuleActive(actor.tenantId);
    const val = await this.prisma.productAttributeValue.findFirst({
      where: { id: valueId, attributeId, attribute: { tenantId: actor.tenantId, companyId: actor.companyId } },
    });
    if (!val) throw new NotFoundException('Attribute value not found');
    const data: Prisma.ProductAttributeValueUpdateInput = {};
    if (dto.name !== undefined) data.name = dto.name.trim();
    if (dto.code !== undefined) data.code = dto.code.toUpperCase();
    if (dto.sequence !== undefined) data.sequence = dto.sequence;
    if (dto.priceExtra !== undefined) data.priceExtra = new Prisma.Decimal(dto.priceExtra);
    try {
      await this.prisma.productAttributeValue.update({ where: { id: valueId }, data });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') throw new ConflictException('This attribute already has a value with that name or code');
      throw err;
    }
    await this.log(actor, 'product.attribute.value_updated', attributeId, { valueId, ...dto });
    return this.attributes(actor);
  }

  async deleteValue(actor: ModuleActor, attributeId: string, valueId: string): Promise<ProductAttributeDto[]> {
    await this.products.assertModuleActive(actor.tenantId);
    const val = await this.prisma.productAttributeValue.findFirst({
      where: { id: valueId, attributeId, attribute: { tenantId: actor.tenantId, companyId: actor.companyId } },
      include: { _count: { select: { variants: true } } },
    });
    if (!val) throw new NotFoundException('Attribute value not found');
    if (val._count.variants > 0) {
      throw new BadRequestException(`Value "${val.name}" is used by ${val._count.variants} product variant(s) and cannot be deleted.`);
    }
    await this.prisma.productAttributeValue.delete({ where: { id: valueId } });
    await this.log(actor, 'product.attribute.value_deleted', attributeId, { valueId, name: val.name });
    return this.attributes(actor);
  }

  private assertUniqueValues(values: AttributeValueDto[]): void {
    const names = new Set(values.map((v) => v.name.trim().toLowerCase()));
    const codes = new Set(values.map((v) => v.code.toUpperCase()));
    if (names.size !== values.length || codes.size !== values.length) throw new BadRequestException('Attribute value names and codes must be unique');
  }

  // -------------------------------------------------------------
  // TEMPLATES
  // -------------------------------------------------------------

  async templates(actor: ModuleActor, search?: string): Promise<ProductTemplateListItemDto[]> {
    await this.products.assertModuleActive(actor.tenantId);
    const term = search?.trim();
    const rows = await this.prisma.productTemplate.findMany({
      where: { tenantId: actor.tenantId, companyId: actor.companyId, ...(term ? { OR: [{ name: { contains: term, mode: 'insensitive' } }, { skuPrefix: { contains: term, mode: 'insensitive' } }] } : {}) },
      include: { category: { select: { name: true } }, attributes: { include: { attribute: { select: { name: true } } }, orderBy: { sequence: 'asc' } }, _count: { select: { variants: true } } },
      orderBy: { name: 'asc' },
      take: 200,
    });
    return rows.map((t) => ({
      id: t.id,
      name: t.name,
      skuPrefix: t.skuPrefix,
      productType: t.productType,
      categoryName: t.category?.name ?? null,
      salePrice: t.salePrice.toFixed(2),
      isActive: t.isActive,
      attributeNames: t.attributes.map((a) => a.attribute.name),
      variantCount: t._count.variants,
    }));
  }

  async template(actor: ModuleActor, id: string): Promise<ProductTemplateDetailDto> {
    await this.products.assertModuleActive(actor.tenantId);
    const t = await this.prisma.productTemplate.findFirst({
      where: { id, tenantId: actor.tenantId, companyId: actor.companyId },
      include: {
        category: { select: { name: true } },
        baseUom: { select: { name: true } },
        attributes: { include: { attribute: { include: attributeInclude } }, orderBy: { sequence: 'asc' } },
        variants: { include: variantInclude, orderBy: { name: 'asc' } },
      },
    });
    if (!t) throw new NotFoundException('Product template not found');
    return {
      id: t.id,
      name: t.name,
      skuPrefix: t.skuPrefix,
      productType: t.productType,
      categoryId: t.categoryId,
      categoryName: t.category?.name ?? null,
      baseUomId: t.baseUomId,
      baseUomName: t.baseUom.name,
      salePrice: t.salePrice.toFixed(2),
      purchasePrice: t.purchasePrice.toFixed(2),
      purchasePolicy: t.purchasePolicy,
      salesInvoicePolicy: t.salesInvoicePolicy,
      trackingMethod: t.trackingMethod,
      isActive: t.isActive,
      attributeNames: t.attributes.map((a) => a.attribute.name),
      variantCount: t.variants.length,
      attributes: t.attributes.map(({ attribute: a }) => ({
        id: a.id,
        name: a.name,
        sequence: a.sequence,
        values: a.values.map((v) => ({ id: v.id, name: v.name, code: v.code, sequence: v.sequence, priceExtra: v.priceExtra.toFixed(2) })),
      })),
      variants: t.variants.map((v) => toVariantDto(v)),
    };
  }

  async createTemplate(actor: ModuleActor, dto: CreateTemplateDto): Promise<ProductTemplateDetailDto> {
    await this.products.assertModuleActive(actor.tenantId);
    const ids = Array.from(new Set(dto.attributeIds));
    if (ids.length !== dto.attributeIds.length) throw new BadRequestException('An attribute cannot be selected twice');
    const [attributes, uom, category] = await Promise.all([
      this.prisma.productAttribute.findMany({ where: { id: { in: ids }, tenantId: actor.tenantId, companyId: actor.companyId }, select: { id: true } }),
      this.prisma.uom.findFirst({ where: { id: dto.baseUomId, tenantId: actor.tenantId, isActive: true }, select: { id: true } }),
      dto.categoryId ? this.prisma.productCategory.findFirst({ where: { id: dto.categoryId, tenantId: actor.tenantId, companyId: actor.companyId, isActive: true }, select: { id: true } }) : null,
    ]);
    if (attributes.length !== ids.length) throw new BadRequestException('Attribute not found in this company');
    if (!uom) throw new BadRequestException('Base unit not found or inactive');
    if (dto.categoryId && !category) throw new BadRequestException('Category not found or inactive');
    try {
      const row = await this.prisma.productTemplate.create({
        data: {
          tenantId: actor.tenantId,
          companyId: actor.companyId,
          name: dto.name.trim(),
          skuPrefix: dto.skuPrefix.toUpperCase(),
          productType: dto.productType,
          categoryId: dto.categoryId ?? null,
          baseUomId: dto.baseUomId,
          salePrice: new Prisma.Decimal(dto.salePrice),
          purchasePrice: new Prisma.Decimal(dto.purchasePrice),
          purchasePolicy: dto.purchasePolicy ?? 'ORDERED',
          salesInvoicePolicy: dto.salesInvoicePolicy ?? 'ORDERED',
          trackingMethod: dto.trackingMethod ?? 'NONE',
          createdById: actor.userId,
          attributes: { create: ids.map((attributeId, i) => ({ attributeId, sequence: i })) },
        },
      });
      await this.log(actor, 'product.template.created', row.id, { name: row.name, attributes: ids.length });
      return this.template(actor, row.id);
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') throw new ConflictException(`SKU prefix ${dto.skuPrefix.toUpperCase()} is already used by another template`);
      throw err;
    }
  }

  async updateTemplate(actor: ModuleActor, id: string, dto: UpdateTemplateDto): Promise<ProductTemplateDetailDto> {
    await this.products.assertModuleActive(actor.tenantId);
    const existing = await this.prisma.productTemplate.findFirst({ where: { id, tenantId: actor.tenantId, companyId: actor.companyId } });
    if (!existing) throw new NotFoundException('Product template not found');

    if (dto.categoryId !== undefined && dto.categoryId !== null) {
      const cat = await this.prisma.productCategory.findFirst({ where: { id: dto.categoryId, tenantId: actor.tenantId, companyId: actor.companyId } });
      if (!cat) throw new BadRequestException('Category not found in this company');
    }

    const data: Prisma.ProductTemplateUpdateInput = {};
    if (dto.name !== undefined) data.name = dto.name.trim();
    if (dto.skuPrefix !== undefined) data.skuPrefix = dto.skuPrefix.toUpperCase();
    if (dto.categoryId !== undefined) data.category = dto.categoryId ? { connect: { id: dto.categoryId } } : { disconnect: true };
    if (dto.salePrice !== undefined) data.salePrice = new Prisma.Decimal(dto.salePrice);
    if (dto.purchasePrice !== undefined) data.purchasePrice = new Prisma.Decimal(dto.purchasePrice);
    if (dto.purchasePolicy !== undefined) data.purchasePolicy = dto.purchasePolicy;
    if (dto.salesInvoicePolicy !== undefined) data.salesInvoicePolicy = dto.salesInvoicePolicy;
    if (dto.trackingMethod !== undefined) data.trackingMethod = dto.trackingMethod;
    if (dto.isActive !== undefined) data.isActive = dto.isActive;

    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.productTemplate.update({ where: { id }, data });
        // Odoo 19 product_template.py:532-533 — archiving a template cascades archive to its active variants
        if (dto.isActive === false && existing.isActive) {
          await tx.product.updateMany({
            where: { tenantId: actor.tenantId, companyId: actor.companyId, templateId: id, isActive: true },
            data: { isActive: false, updatedById: actor.userId },
          });
        }
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new ConflictException(`SKU prefix ${dto.skuPrefix?.toUpperCase()} is already used by another template`);
      }
      throw err;
    }

    await this.log(actor, 'product.template.updated', id, { ...dto });
    return this.template(actor, id);
  }

  async deleteTemplate(actor: ModuleActor, id: string): Promise<{ success: boolean; message: string }> {
    await this.products.assertModuleActive(actor.tenantId);
    const existing = await this.prisma.productTemplate.findFirst({
      where: { id, tenantId: actor.tenantId, companyId: actor.companyId },
      include: { _count: { select: { variants: true } } },
    });
    if (!existing) throw new NotFoundException('Product template not found');
    if (existing._count.variants > 0) {
      throw new BadRequestException(
        `Template "${existing.name}" still has ${existing._count.variants} variant(s) and cannot be deleted. Archive it instead.`,
      );
    }
    try {
      await this.prisma.productTemplate.delete({ where: { id } });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2003') {
        throw new BadRequestException(`Template "${existing.name}" is referenced by other records and cannot be deleted. Archive it instead.`);
      }
      throw err;
    }
    await this.log(actor, 'product.template.deleted', id, { name: existing.name });
    return { success: true, message: `Template "${existing.name}" deleted.` };
  }

  /**
   * Create variants for the combinations of explicitly selected values (never all values implicitly).
   * Existing combinations are skipped; the unique (template, variantKey) key makes concurrent runs safe.
   */
  async generateVariants(actor: ModuleActor, templateId: string, dto: GenerateVariantsDto): Promise<GenerateVariantsResult> {
    await this.products.assertModuleActive(actor.tenantId);
    const t = await this.prisma.productTemplate.findFirst({
      where: { id: templateId, tenantId: actor.tenantId, companyId: actor.companyId },
      include: { attributes: { include: { attribute: { include: attributeInclude } }, orderBy: { sequence: 'asc' } }, _count: { select: { variants: true } } },
    });
    if (!t) throw new NotFoundException('Product template not found');
    if (!t.isActive) throw new BadRequestException('The template is inactive');
    if (dto.selections.length !== t.attributes.length || new Set(dto.selections.map((s) => s.attributeId)).size !== t.attributes.length) {
      throw new BadRequestException('Select values for each template attribute, each attribute once');
    }

    // Values per attribute in template order
    const axes = t.attributes.map(({ attribute }) => {
      const sel = dto.selections.find((s) => s.attributeId === attribute.id);
      if (!sel) throw new BadRequestException(`Attribute ${attribute.name} is not part of this template`);
      const valueIds = Array.from(new Set(sel.valueIds));
      const values = valueIds.map((vid) => {
        const v = attribute.values.find((x) => x.id === vid);
        if (!v) throw new BadRequestException(`Invalid value for attribute ${attribute.name}`);
        return v;
      });
      if (values.length === 0) throw new BadRequestException(`Select at least one ${attribute.name} value`);
      return values;
    });
    const total = axes.reduce((n, a) => n * a.length, 1);
    if (total > MAX_VARIANTS_PER_REQUEST) {
      throw new BadRequestException(`The selected combinations (${total}) exceed the limit of ${MAX_VARIANTS_PER_REQUEST} variants per run. Select fewer values.`);
    }
    let combos: Array<typeof axes[number]> = [[]];
    for (const axis of axes) combos = combos.flatMap((c) => axis.map((v) => [...c, v]));

    const keyOf = (values: Array<{ id: string }>) => values.map((v) => v.id).sort().join('.');
    const existing = new Set(
      (await this.prisma.product.findMany({ where: { templateId: t.id }, select: { variantKey: true } })).map((p) => p.variantKey),
    );
    const fresh = combos.filter((c) => !existing.has(keyOf(c)));
    if (t._count.variants + fresh.length > MAX_VARIANTS_PER_TEMPLATE) {
      throw new BadRequestException(`This template would exceed the limit of ${MAX_VARIANTS_PER_TEMPLATE} variants`);
    }
    const planned = fresh.map((values) => {
      const extra = values.reduce((sum, v) => sum.add(v.priceExtra ?? 0), new Prisma.Decimal(0));
      const variantSalePrice = t.salePrice.add(extra);
      return {
        values,
        key: keyOf(values),
        sku: `${t.skuPrefix}-${values.map((v) => v.code).join('-')}`,
        name: `${t.name} - ${values.map((v) => v.name).join(' / ')}`,
        salePrice: variantSalePrice.lt(0) ? new Prisma.Decimal(0) : variantSalePrice,
      };
    });
    if (planned.length > 0) {
      const clash = await this.prisma.product.findMany({ where: { companyId: actor.companyId, internalReference: { in: planned.map((p) => p.sku) } }, select: { internalReference: true } });
      if (clash.length > 0) throw new ConflictException(`SKU already used by another product: ${clash.map((c) => c.internalReference).join(', ')}`);
    }

    try {
      await this.prisma.$transaction(async (tx) => {
        for (const p of planned) {
          await tx.product.create({
            data: {
              tenantId: actor.tenantId,
              companyId: actor.companyId,
              name: p.name,
              internalReference: p.sku,
              productType: t.productType,
              categoryId: t.categoryId,
              baseUomId: t.baseUomId,
              salePrice: p.salePrice,
              purchasePrice: t.purchasePrice,
              purchasePolicy: t.purchasePolicy,
              salesInvoicePolicy: t.salesInvoicePolicy,
              trackingMethod: t.trackingMethod,
              templateId: t.id,
              variantKey: p.key,
              createdById: actor.userId,
              variantValues: { create: p.values.map((v) => ({ attributeValueId: v.id })) },
            },
          });
        }
      }, { timeout: 30000, maxWait: 10000 });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new ConflictException('The same variant or SKU was just created by another process. Reload and try again.');
      }
      throw err;
    }
    await this.log(actor, 'product.template.variants_generated', t.id, { created: planned.length, skipped: combos.length - planned.length });
    return { created: planned.length, skipped: combos.length - planned.length, template: await this.template(actor, t.id) };
  }

  /** Template membership of one product (Smart Button on the product page). */
  async variantInfo(actor: ModuleActor, productId: string): Promise<ProductVariantInfoDto> {
    await this.products.assertModuleActive(actor.tenantId);
    const p = await this.prisma.product.findFirst({ where: { id: productId, tenantId: actor.tenantId, companyId: actor.companyId }, include: { ...variantInclude, template: { select: { name: true } } } });
    if (!p) throw new NotFoundException('Product not found');
    if (!p.templateId) return { templateId: null, templateName: null, siblingCount: 0, values: [] };
    const siblingCount = await this.prisma.product.count({ where: { templateId: p.templateId } });
    return { templateId: p.templateId, templateName: p.template?.name ?? null, siblingCount, values: variantValues(p).map((v) => `${v.attributeName}: ${v.valueName}`) };
  }

  private async log(actor: ModuleActor, action: string, entityId: string, payload: Record<string, unknown>): Promise<void> {
    await this.audit.log({ tenantId: actor.tenantId, companyId: actor.companyId, userId: actor.userId, action, entity: 'ProductTemplate', entityId, payload });
  }
}
