import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
  Logger,
} from '@nestjs/common';
import { PrismaService } from '../../core/prisma/prisma.service';
import { AuditService } from '../../core/audit/audit.service';
import { PostingHooksService } from '../../core/events/posting-hooks.service';
import { CreateUomCategoryDto, CreateUomDto, UpdateUomDto, ConvertUomDto } from './dto/uom.dto';
import { UomCategoryDto, UomDto, UomConversionResultDto } from '@nusa-erp/core-manifest';
import { Prisma } from '@prisma/client';

@Injectable()
export class UomService {
  private readonly logger = new Logger(UomService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly hooks: PostingHooksService,
  ) {}

  /**
   * Verify that the Products module is installed and active for the tenant
   */
  async assertModuleActive(tenantId: string): Promise<void> {
    const installation = await this.prisma.moduleInstallation.findUnique({
      where: {
        tenantId_moduleId: {
          tenantId,
          moduleId: 'products',
        },
      },
    });

    if (!installation || installation.status !== 'INSTALLED') {
      throw new ForbiddenException(
        'The Products module is not installed or is disabled for this company.',
      );
    }
  }

  /**
   * List all UoM categories with their member units
   */
  async getCategories(tenantId: string): Promise<UomCategoryDto[]> {
    await this.assertModuleActive(tenantId);
    const categories = await this.prisma.uomCategory.findMany({
      where: { tenantId },
      include: {
        uoms: {
          orderBy: [{ isBaseUnit: 'desc' }, { name: 'asc' }],
        },
      },
      orderBy: { name: 'asc' },
    });

    return categories.map((c) => ({
      id: c.id,
      tenantId: c.tenantId,
      name: c.name,
      isActive: c.isActive,
      uoms: c.uoms.map((u) => ({
        id: u.id,
        tenantId: u.tenantId,
        categoryId: u.categoryId,
        categoryName: c.name,
        name: u.name,
        symbol: u.symbol,
        conversionFactor: u.conversionFactor.toString(),
        roundingPrecision: u.roundingPrecision.toString(),
        isBaseUnit: u.isBaseUnit,
        isActive: u.isActive,
      coretaxUnitCode: u.coretaxUnitCode,
        createdAt: u.createdAt.toISOString(),
        updatedAt: u.updatedAt.toISOString(),
      })),
      createdAt: c.createdAt.toISOString(),
      updatedAt: c.updatedAt.toISOString(),
    }));
  }

  /**
   * Create a new UoM category
   */
  async createCategory(tenantId: string, userId: string, dto: CreateUomCategoryDto): Promise<UomCategoryDto> {
    await this.assertModuleActive(tenantId);
    const dup = await this.prisma.uomCategory.findFirst({
      where: { tenantId, name: { equals: dto.name, mode: 'insensitive' } },
    });
    if (dup) {
      throw new BadRequestException(`UoM category "${dto.name}" already exists.`);
    }
    const created = await this.prisma.uomCategory.create({
      data: { tenantId, name: dto.name, isActive: true },
    });
    await this.audit.log({
      tenantId,
      userId,
      action: 'UOM_CATEGORY_CREATED',
      entity: 'UomCategory',
      entityId: created.id,
      payload: { name: created.name },
    });
    return {
      id: created.id,
      tenantId: created.tenantId,
      name: created.name,
      isActive: created.isActive,
      uoms: [],
      createdAt: created.createdAt.toISOString(),
      updatedAt: created.updatedAt.toISOString(),
    };
  }

  /**
   * List all UoMs, optionally filtered by categoryId and/or activeOnly
   */
  async getUoms(tenantId: string, categoryId?: string, activeOnly = false): Promise<UomDto[]> {
    await this.assertModuleActive(tenantId);
    const where: Prisma.UomWhereInput = { tenantId };
    if (categoryId) {
      where.categoryId = categoryId;
    }
    if (activeOnly) {
      where.isActive = true;
    }

    const uoms = await this.prisma.uom.findMany({
      where,
      include: {
        category: {
          select: { name: true },
        },
      },
      orderBy: [{ isBaseUnit: 'desc' }, { name: 'asc' }],
    });

    return uoms.map((u) => ({
      id: u.id,
      tenantId: u.tenantId,
      categoryId: u.categoryId,
      categoryName: u.category.name,
      name: u.name,
      symbol: u.symbol,
      conversionFactor: u.conversionFactor.toString(),
      roundingPrecision: u.roundingPrecision.toString(),
      isBaseUnit: u.isBaseUnit,
      isActive: u.isActive,
      coretaxUnitCode: u.coretaxUnitCode,
      createdAt: u.createdAt.toISOString(),
      updatedAt: u.updatedAt.toISOString(),
    }));
  }

  /**
   * Get single UoM by ID
   */
  async findUomById(tenantId: string, id: string): Promise<UomDto> {
    await this.assertModuleActive(tenantId);
    const uom = await this.prisma.uom.findFirst({
      where: { id, tenantId },
      include: { category: { select: { name: true } } },
    });

    if (!uom) {
      throw new NotFoundException('Unit of measure not found.');
    }

    return {
      id: uom.id,
      tenantId: uom.tenantId,
      categoryId: uom.categoryId,
      categoryName: uom.category.name,
      name: uom.name,
      symbol: uom.symbol,
      conversionFactor: uom.conversionFactor.toString(),
      roundingPrecision: uom.roundingPrecision.toString(),
      isBaseUnit: uom.isBaseUnit,
      isActive: uom.isActive,
      coretaxUnitCode: uom.coretaxUnitCode,
      createdAt: uom.createdAt.toISOString(),
      updatedAt: uom.updatedAt.toISOString(),
    };
  }

  /**
   * Create a new Unit of Measure
   */
  async createUom(tenantId: string, userId: string, dto: CreateUomDto): Promise<UomDto> {
    await this.assertModuleActive(tenantId);
    const category = await this.prisma.uomCategory.findFirst({
      where: { id: dto.categoryId, tenantId },
    });

    if (!category) {
      throw new BadRequestException('UoM category not found.');
    }

    let factor: Prisma.Decimal;
    try {
      factor = new Prisma.Decimal(dto.conversionFactor);
    } catch {
      throw new BadRequestException('Invalid conversion factor.');
    }

    if (factor.lte(0)) {
      throw new BadRequestException('The conversion factor must be a positive number greater than zero.');
    }

    if (dto.isBaseUnit) {
      const existingBase = await this.prisma.uom.findFirst({
        where: { tenantId, categoryId: dto.categoryId, isBaseUnit: true },
      });
      if (existingBase) {
        throw new BadRequestException(
          `Category "${category.name}" already has a base unit (${existingBase.name} - ${existingBase.symbol}). Change the existing base unit first.`,
        );
      }
      if (!factor.equals(1)) {
        throw new BadRequestException('A base unit must have a conversion factor of exactly 1.0.');
      }
    }

    // Check duplicate symbol
    const existingSymbol = await this.prisma.uom.findFirst({
      where: { tenantId, categoryId: dto.categoryId, symbol: dto.symbol },
    });
    if (existingSymbol) {
      throw new BadRequestException(`Unit symbol "${dto.symbol}" is already used in this category.`);
    }

    let precision: Prisma.Decimal = new Prisma.Decimal('0.001');
    if (dto.roundingPrecision !== undefined) {
      try {
        precision = new Prisma.Decimal(dto.roundingPrecision);
      } catch {
        // Fallback to default
      }
    }

    const uom = await this.prisma.uom.create({
      data: {
        tenantId,
        categoryId: dto.categoryId,
        name: dto.name,
        symbol: dto.symbol,
        conversionFactor: factor,
        roundingPrecision: precision,
        isBaseUnit: Boolean(dto.isBaseUnit),
        isActive: true,
        coretaxUnitCode: dto.coretaxUnitCode ?? null,
      },
      include: {
        category: { select: { name: true } },
      },
    });

    await this.audit.log({
      tenantId,
      userId,
      action: 'UOM_CREATED',
      entity: 'Uom',
      entityId: uom.id,
      payload: {
        categoryId: uom.categoryId,
        name: uom.name,
        symbol: uom.symbol,
        conversionFactor: factor.toString(),
        isBaseUnit: uom.isBaseUnit,
      },
    });

    return {
      id: uom.id,
      tenantId: uom.tenantId,
      categoryId: uom.categoryId,
      categoryName: uom.category.name,
      name: uom.name,
      symbol: uom.symbol,
      conversionFactor: uom.conversionFactor.toString(),
      roundingPrecision: uom.roundingPrecision.toString(),
      isBaseUnit: uom.isBaseUnit,
      isActive: uom.isActive,
      coretaxUnitCode: uom.coretaxUnitCode,
      createdAt: uom.createdAt.toISOString(),
      updatedAt: uom.updatedAt.toISOString(),
    };
  }

  /**
   * Update Unit of Measure with protection against breaking referenced products
   */
  async updateUom(tenantId: string, userId: string, id: string, dto: UpdateUomDto): Promise<UomDto> {
    await this.assertModuleActive(tenantId);
    const uom = await this.prisma.uom.findFirst({
      where: { id, tenantId },
      include: { category: true },
    });

    if (!uom) {
      throw new NotFoundException('Unit of measure not found.');
    }

    // Check references by products
    const referencedProductCount = await this.prisma.product.count({
      where: {
        tenantId,
        OR: [{ baseUomId: id }, { purchaseUomId: id }],
      },
    });

    const updateData: Prisma.UomUpdateInput = {};

    if (dto.name !== undefined) updateData.name = dto.name;
    if (dto.symbol !== undefined) {
      if (dto.symbol !== uom.symbol) {
        const dup = await this.prisma.uom.findFirst({
          where: { tenantId, categoryId: uom.categoryId, symbol: dto.symbol, id: { not: id } },
        });
        if (dup) {
          throw new BadRequestException(`Unit symbol "${dto.symbol}" is already used.`);
        }
      }
      updateData.symbol = dto.symbol;
    }

    if (dto.conversionFactor !== undefined) {
      let newFactor: Prisma.Decimal;
      try {
        newFactor = new Prisma.Decimal(dto.conversionFactor);
      } catch {
        throw new BadRequestException('Invalid conversion factor.');
      }
      if (newFactor.lte(0)) {
        throw new BadRequestException('The conversion factor must be a positive number greater than zero.');
      }

      // If unit is base unit, factor must remain 1
      if (uom.isBaseUnit && !newFactor.equals(1)) {
        throw new BadRequestException('The conversion factor of a base unit cannot be changed from 1.0.');
      }

      // If referenced by products, prevent altering conversion factor
      if (referencedProductCount > 0 && !newFactor.equals(uom.conversionFactor)) {
        throw new BadRequestException(
          'This unit is used by products. Its conversion factor cannot be changed, to keep transactions consistent.',
        );
      }

      updateData.conversionFactor = newFactor;
    }

    const factorChanged =
      updateData.conversionFactor !== undefined &&
      !(updateData.conversionFactor as Prisma.Decimal).equals(uom.conversionFactor);

    if (dto.roundingPrecision !== undefined) {
      let precision: Prisma.Decimal;
      try {
        precision = new Prisma.Decimal(dto.roundingPrecision);
      } catch {
        throw new BadRequestException('Invalid rounding precision.');
      }
      if (precision.lte(0)) throw new BadRequestException('The rounding precision must be greater than zero.');
      updateData.roundingPrecision = precision;
    }

    if (dto.coretaxUnitCode !== undefined) updateData.coretaxUnitCode = dto.coretaxUnitCode;

    if (dto.isActive !== undefined) {
      if (!dto.isActive && uom.isBaseUnit) {
        throw new BadRequestException('A base unit of measure cannot be deactivated.');
      }
      if (!dto.isActive && referencedProductCount > 0) {
        throw new BadRequestException('A unit of measure used by products cannot be deactivated.');
      }
      updateData.isActive = dto.isActive;
    }

    // Documents in other modules (orders, stock moves, invoices, price lists) are expressed in this unit too:
    // run the guard hook inside the same transaction as the update.
    const updated = await this.prisma.$transaction(async (tx) => {
      if (factorChanged) {
        await this.hooks.run('uom.before-factor-change', tx, { tenantId, uomId: id });
      }
      return tx.uom.update({
        where: { id },
        data: updateData,
        include: { category: { select: { name: true } } },
      });
    });

    await this.audit.log({
      tenantId,
      userId,
      action: 'UOM_UPDATED',
      entity: 'Uom',
      entityId: id,
      payload: { ...dto },
    });

    return {
      id: updated.id,
      tenantId: updated.tenantId,
      categoryId: updated.categoryId,
      categoryName: updated.category.name,
      name: updated.name,
      symbol: updated.symbol,
      conversionFactor: updated.conversionFactor.toString(),
      roundingPrecision: updated.roundingPrecision.toString(),
      isBaseUnit: updated.isBaseUnit,
      isActive: updated.isActive,
      coretaxUnitCode: updated.coretaxUnitCode,
      createdAt: updated.createdAt.toISOString(),
      updatedAt: updated.updatedAt.toISOString(),
    };
  }

  /**
   * Delete an unused unit of measure (refuses base units or any unit referenced by products/documents)
   */
  async deleteUom(tenantId: string, userId: string, id: string): Promise<{ success: boolean; message: string }> {
    await this.assertModuleActive(tenantId);
    const uom = await this.prisma.uom.findFirst({ where: { id, tenantId } });
    if (!uom) throw new NotFoundException('Unit of measure not found.');
    if (uom.isBaseUnit) {
      throw new BadRequestException('A base unit of measure cannot be deleted.');
    }
    const [prodCount, tmplCount] = await Promise.all([
      this.prisma.product.count({ where: { tenantId, OR: [{ baseUomId: id }, { purchaseUomId: id }] } }),
      this.prisma.productTemplate.count({ where: { tenantId, baseUomId: id } }),
    ]);
    if (prodCount + tmplCount > 0) {
      throw new BadRequestException('This unit is used by products or templates and cannot be deleted.');
    }

    try {
      await this.prisma.$transaction(async (tx) => {
        await this.hooks.run('uom.before-factor-change', tx, { tenantId, uomId: id });
        await tx.uom.delete({ where: { id } });
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2003') {
        throw new BadRequestException('This unit is referenced by existing documents and cannot be deleted. Deactivate it instead.');
      }
      throw err;
    }

    await this.audit.log({
      tenantId,
      userId,
      action: 'UOM_DELETED',
      entity: 'Uom',
      entityId: id,
      payload: { name: uom.name, symbol: uom.symbol },
    });

    return { success: true, message: `Unit "${uom.name}" deleted.` };
  }

  /**
   * Convert quantity from one UoM to another within the same category
   * Formula:
   * quantityInBaseUnit = quantity * factorToBase
   * targetQuantity = quantityInBaseUnit / targetFactorToBase
   */
  async convert(tenantId: string, dto: ConvertUomDto): Promise<UomConversionResultDto> {
    await this.assertModuleActive(tenantId);
    const [fromUom, toUom] = await Promise.all([
      this.prisma.uom.findFirst({
        where: { id: dto.fromUomId, tenantId },
        include: { category: true },
      }),
      this.prisma.uom.findFirst({
        where: { id: dto.toUomId, tenantId },
        include: { category: true },
      }),
    ]);

    if (!fromUom) {
      throw new NotFoundException('Source unit of measure (fromUom) not found.');
    }
    if (!toUom) {
      throw new NotFoundException('Target unit of measure (toUom) not found.');
    }

    // Must be in the exact same category
    if (fromUom.categoryId !== toUom.categoryId) {
      throw new BadRequestException(
        `Cannot convert between different UoM categories (${fromUom.category.name} to ${toUom.category.name}).`,
      );
    }

    let inputQty: Prisma.Decimal;
    try {
      inputQty = new Prisma.Decimal(dto.quantity);
    } catch {
      throw new BadRequestException('Invalid quantity.');
    }

    const fromFactor = new Prisma.Decimal(fromUom.conversionFactor);
    const toFactor = new Prisma.Decimal(toUom.conversionFactor);

    if (fromFactor.lte(0) || toFactor.lte(0)) {
      throw new BadRequestException('Invalid unit conversion factor.');
    }

    // quantityInBaseUnit = quantity * factorToBase
    const qtyInBase = inputQty.mul(fromFactor);

    // targetQuantity = quantityInBaseUnit / targetFactorToBase
    const convertedQty = qtyInBase.div(toFactor);

    const relativeFactor = fromFactor.div(toFactor);

    return {
      fromUomId: fromUom.id,
      fromName: fromUom.name,
      fromSymbol: fromUom.symbol,
      toUomId: toUom.id,
      toName: toUom.name,
      toSymbol: toUom.symbol,
      originalQuantity: inputQty.toString(),
      convertedQuantity: convertedQty.toString(),
      conversionFactor: relativeFactor.toString(),
      categoryName: fromUom.category.name,
    };
  }
}
