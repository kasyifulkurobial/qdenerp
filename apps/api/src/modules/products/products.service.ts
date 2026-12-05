import { resolveOrderBy } from '../../common/sorting';
import { TaxesService } from '../../core/taxes/taxes.service';
import { PostingHooksService } from '../../core/events/posting-hooks.service';
import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
  Logger,
} from '@nestjs/common';
import { lockStockOfProducts } from '../../common/sql/stock-lock';
import { PrismaService } from '../../core/prisma/prisma.service';
import { AuditService, changesOf } from '../../core/audit/audit.service';
import { ProductsRepository } from './products.repository';
import { CreateProductDto } from './dto/create-product.dto';
import { UpdateProductDto } from './dto/update-product.dto';
import { QueryProductsDto } from './dto/query-products.dto';
import {
  ProductListItemDto,
  ProductDetailDto,
  PaginatedProductsResponse,
} from '@nusa-erp/core-manifest';
import { Prisma } from '@prisma/client';

const PRODUCT_SORT: Record<string, string> = { name: 'name', createdAt: 'createdAt', salePrice: 'salePrice', internalReference: 'internalReference' };

@Injectable()
export class ProductsService {
  private readonly logger = new Logger(ProductsService.name);

  /**
   * ProductsService handles all business logic, category validations,
   * UoM compatibility checks, and company isolation for products.
   */
  constructor(
    private readonly prisma: PrismaService,
    private readonly productsRepo: ProductsRepository,
    private readonly audit: AuditService,
    private readonly taxes: TaxesService,
    private readonly hooks: PostingHooksService,
  ) {}

  /** The scanner looks packagings up before products, so a product with a packaging's barcode would never be reached. */
  private async assertBarcodeNotOnPackaging(companyId: string, barcode: string): Promise<void> {
    const packaging = await this.prisma.productPackaging.findFirst({ where: { companyId, barcode }, select: { name: true } });
    if (packaging) {
      throw new BadRequestException(`Barcode "${barcode}" is already assigned to the packaging "${packaging.name}".`);
    }
  }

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
   * List products with server-side search, multi-filter, deterministic sorting, and pagination
   */
  async findAll(
    tenantId: string,
    companyId: string,
    query: QueryProductsDto,
  ): Promise<PaginatedProductsResponse> {
    await this.assertModuleActive(tenantId);

    const {
      search,
      categoryId,
      productType,
      isActive,
      canBeSold,
      canBePurchased,
      landedCostOk,
      sortBy = 'name',
      sortOrder = 'asc',
      page = 1,
      limit = 20,
    } = query;

    const skip = (Math.max(1, page) - 1) * Math.min(100, Math.max(1, limit));
    const take = Math.min(100, Math.max(1, limit));

    const where: Prisma.ProductWhereInput = {
      tenantId,
      companyId,
    };

    if (isActive !== undefined) {
      where.isActive = isActive;
    }

    if (categoryId) {
      const descendantIds = await this.resolveCategorySubtreeIds(tenantId, companyId, categoryId);
      where.categoryId = { in: descendantIds };
    }

    if (productType) {
      where.productType = productType;
    }

    if (canBeSold !== undefined) {
      where.canBeSold = canBeSold;
    }

    if (canBePurchased !== undefined) {
      where.canBePurchased = canBePurchased;
    }
    if (landedCostOk !== undefined) {
      where.landedCostOk = landedCostOk;
    }

    if (search) {
      where.OR = [
        { name: { contains: search, mode: 'insensitive' } },
        { internalReference: { contains: search, mode: 'insensitive' } },
        { barcode: { contains: search, mode: 'insensitive' } },
        { description: { contains: search, mode: 'insensitive' } },
      ];
    }

    const orderBy = resolveOrderBy<Prisma.ProductOrderByWithRelationInput>(sortBy, sortOrder, PRODUCT_SORT, 'name');

    const [total, products] = await Promise.all([
      this.productsRepo.count(where),
      this.productsRepo.findMany({
        where,
        skip,
        take,
        orderBy,
      }),
    ]);

    const data: ProductListItemDto[] = products.map((p) => ({
      id: p.id,
      companyId: p.companyId,
      name: p.name,
      internalReference: p.internalReference,
      barcode: p.barcode,
      description: p.description,
      productType: p.productType,
      categoryId: p.categoryId,
      categoryName: p.category?.name || null,
      baseUomId: p.baseUomId,
      baseUomName: p.baseUom.name,
      baseUomSymbol: p.baseUom.symbol,
      purchaseUomId: p.purchaseUomId,
      purchaseUomSymbol: p.purchaseUom?.symbol || null,
      salePrice: p.salePrice.toFixed(2),
      purchasePrice: p.purchasePrice.toFixed(2),
      averageCost: p.averageCost.toFixed(2),
      purchasePolicy: p.purchasePolicy,
      salesInvoicePolicy: p.salesInvoicePolicy,
      landedCostOk: p.landedCostOk,
      trackingMethod: p.trackingMethod,
      useExpirationDate: p.useExpirationDate,
      expirationTimeDays: p.expirationTimeDays,
      useTimeDays: p.useTimeDays,
      removalTimeDays: p.removalTimeDays,
      alertTimeDays: p.alertTimeDays,
      saleTaxCodeId: p.saleTaxCodeId,
      purchaseTaxCodeId: p.purchaseTaxCodeId,
      currencyCode: p.currencyCode,
      canBeSold: p.canBeSold,
      canBePurchased: p.canBePurchased,
      isActive: p.isActive,
      createdAt: p.createdAt.toISOString(),
      updatedAt: p.updatedAt.toISOString(),
    }));

    return {
      data,
      meta: {
        total,
        page: Math.max(1, page),
        limit: take,
        totalPages: Math.max(1, Math.ceil(total / take)),
      },
    };
  }

  /** Resolve a category and all of its nested subcategories (Odoo 19 `child_of` domain). */
  private async resolveCategorySubtreeIds(tenantId: string, companyId: string, rootId: string): Promise<string[]> {
    const all = await this.prisma.productCategory.findMany({
      where: { tenantId, companyId },
      select: { id: true, parentId: true },
    });
    const childrenByParent = new Map<string, string[]>();
    for (const c of all) {
      if (c.parentId) {
        const list = childrenByParent.get(c.parentId) ?? [];
        list.push(c.id);
        childrenByParent.set(c.parentId, list);
      }
    }
    const result = new Set<string>([rootId]);
    const queue = [rootId];
    while (queue.length > 0) {
      const current = queue.shift()!;
      for (const childId of childrenByParent.get(current) ?? []) {
        if (!result.has(childId)) {
          result.add(childId);
          queue.push(childId);
        }
      }
    }
    return Array.from(result);
  }

  /** Walk full ancestor chain for a category (Odoo 19 `product.category.complete_name`). */
  private async buildCategoryBreadcrumb(
    tenantId: string,
    companyId: string,
    category: { id: string; name: string; parentId: string | null },
  ): Promise<{ breadcrumb: string; parentName: string | null }> {
    const parts = [category.name];
    let parentName: string | null = null;
    let currentParentId = category.parentId;
    const visited = new Set<string>([category.id]);
    let hops = 0;
    while (currentParentId && hops < 15 && !visited.has(currentParentId)) {
      visited.add(currentParentId);
      hops += 1;
      const ancestor = await this.prisma.productCategory.findFirst({
        where: { id: currentParentId, tenantId, companyId },
        select: { id: true, name: true, parentId: true },
      });
      if (!ancestor) break;
      if (parentName === null) parentName = ancestor.name;
      parts.unshift(ancestor.name);
      currentParentId = ancestor.parentId;
    }
    return { breadcrumb: parts.join(' / '), parentName };
  }

  /**
   * Find product by ID with category and UoM details
   */
  async findById(tenantId: string, companyId: string, id: string): Promise<ProductDetailDto> {
    await this.assertModuleActive(tenantId);

    const product = await this.productsRepo.findById(tenantId, companyId, id);

    if (!product) {
      throw new NotFoundException(`Product "${id}" was not found in the active company.`);
    }

    // Build full recursive hierarchy breadcrumb and populated category object
    let categoryBreadcrumb: string | null = null;
    let categoryDto: ProductDetailDto['category'] = null;
    if (product.category) {
      const { breadcrumb, parentName } = await this.buildCategoryBreadcrumb(tenantId, companyId, product.category);
      categoryBreadcrumb = breadcrumb;
      categoryDto = {
        id: product.category.id,
        companyId: product.category.companyId,
        name: product.category.name,
        completeName: breadcrumb,
        code: product.category.code,
        parentId: product.category.parentId,
        parentName,
        costingMethod: product.category.costingMethod,
        valuationMode: product.category.valuationMode,
        isActive: product.category.isActive,
        createdAt: product.category.createdAt.toISOString(),
        updatedAt: product.category.updatedAt.toISOString(),
      };
    }

    return {
      id: product.id,
      companyId: product.companyId,
      name: product.name,
      internalReference: product.internalReference,
      barcode: product.barcode,
      description: product.description,
      productType: product.productType,
      categoryId: product.categoryId,
      categoryName: product.category?.name || null,
      category: categoryDto,
      categoryBreadcrumb,
      baseUomId: product.baseUomId,
      baseUomName: product.baseUom.name,
      baseUomSymbol: product.baseUom.symbol,
      purchaseUomId: product.purchaseUomId,
      purchaseUomSymbol: product.purchaseUom?.symbol || null,
      salePrice: product.salePrice.toFixed(2),
      purchasePrice: product.purchasePrice.toFixed(2),
      averageCost: product.averageCost.toFixed(2),
      purchasePolicy: product.purchasePolicy,
      salesInvoicePolicy: product.salesInvoicePolicy,
      landedCostOk: product.landedCostOk,
      landedCostSplitMethod: product.landedCostSplitMethod,
      weight: product.weight.toFixed(4),
      volume: product.volume.toFixed(4),
      trackingMethod: product.trackingMethod,
      useExpirationDate: product.useExpirationDate,
      expirationTimeDays: product.expirationTimeDays,
      useTimeDays: product.useTimeDays,
      removalTimeDays: product.removalTimeDays,
      alertTimeDays: product.alertTimeDays,
      saleTaxCodeId: product.saleTaxCodeId,
      saleTaxCodeName: product.saleTaxCode?.name ?? null,
      purchaseTaxCodeId: product.purchaseTaxCodeId,
      purchaseTaxCodeName: product.purchaseTaxCode?.name ?? null,
      currencyCode: product.currencyCode,
      canBeSold: product.canBeSold,
      canBePurchased: product.canBePurchased,
      isActive: product.isActive,
      baseUom: {
        id: product.baseUom.id,
        tenantId: product.baseUom.tenantId,
        categoryId: product.baseUom.categoryId,
        categoryName: product.baseUom.category.name,
        name: product.baseUom.name,
        symbol: product.baseUom.symbol,
        conversionFactor: product.baseUom.conversionFactor.toString(),
        roundingPrecision: product.baseUom.roundingPrecision.toString(),
        isBaseUnit: product.baseUom.isBaseUnit,
        isActive: product.baseUom.isActive,
        coretaxUnitCode: product.baseUom.coretaxUnitCode,
        createdAt: product.baseUom.createdAt.toISOString(),
        updatedAt: product.baseUom.updatedAt.toISOString(),
      },
      purchaseUom: product.purchaseUom
        ? {
            id: product.purchaseUom.id,
            tenantId: product.purchaseUom.tenantId,
            categoryId: product.purchaseUom.categoryId,
            categoryName: product.purchaseUom.category.name,
            name: product.purchaseUom.name,
            symbol: product.purchaseUom.symbol,
            conversionFactor: product.purchaseUom.conversionFactor.toString(),
            roundingPrecision: product.purchaseUom.roundingPrecision.toString(),
            isBaseUnit: product.purchaseUom.isBaseUnit,
            isActive: product.purchaseUom.isActive,
            coretaxUnitCode: product.purchaseUom.coretaxUnitCode,
            createdAt: product.purchaseUom.createdAt.toISOString(),
            updatedAt: product.purchaseUom.updatedAt.toISOString(),
          }
        : null,
      createdById: product.createdById,
      updatedById: product.updatedById,
      createdAt: product.createdAt.toISOString(),
      updatedAt: product.updatedAt.toISOString(),
    };
  }

  /**
   * Create a new product with master validations
   */
  async create(
    tenantId: string,
    companyId: string,
    userId: string,
    dto: CreateProductDto,
  ): Promise<ProductDetailDto> {
    await this.assertModuleActive(tenantId);

    // 1. Validate SKU uniqueness within company
    if (dto.internalReference) {
      const existingSku = await this.productsRepo.findBySku(companyId, dto.internalReference);
      if (existingSku) {
        throw new BadRequestException(
          `SKU/internal reference "${dto.internalReference}" is already used by another product in this company.`,
        );
      }
    }

    // 2. Validate Barcode uniqueness within company
    if (dto.barcode) {
      const existingBarcode = await this.productsRepo.findByBarcode(companyId, dto.barcode);
      if (existingBarcode) {
        throw new BadRequestException(
          `Barcode "${dto.barcode}" is already used by another product in this company.`,
        );
      }
      await this.assertBarcodeNotOnPackaging(companyId, dto.barcode);
    }

    // 3. Validate Category (must belong to same company)
    if (dto.categoryId) {
      const category = await this.prisma.productCategory.findFirst({
        where: { id: dto.categoryId, tenantId, companyId },
      });
      if (!category) {
        throw new BadRequestException('Product category not found in the active company.');
      }
    }

    // 4. Validate Base UoM
    const baseUom = await this.prisma.uom.findFirst({
      where: { id: dto.baseUomId, tenantId },
      include: { category: true },
    });
    if (!baseUom) {
      throw new BadRequestException('Invalid base unit of measure.');
    }

    // 5. Validate Purchase UoM compatibility
    if (dto.purchaseUomId) {
      const purchaseUom = await this.prisma.uom.findFirst({
        where: { id: dto.purchaseUomId, tenantId },
        include: { category: true },
      });
      if (!purchaseUom) {
        throw new BadRequestException('Invalid purchase unit of measure.');
      }
      if (purchaseUom.categoryId !== baseUom.categoryId) {
        throw new BadRequestException(
          `The purchase unit (${purchaseUom.name}) must be in the same UoM category as the base unit (${baseUom.name} - ${baseUom.category.name}).`,
        );
      }
    }

    await this.taxes.assertDefaultCode(tenantId, companyId, dto.saleTaxCodeId, 'SALE');
    await this.taxes.assertDefaultCode(tenantId, companyId, dto.purchaseTaxCodeId, 'PURCHASE');
    const salePriceDecimal = new Prisma.Decimal(dto.salePrice !== undefined ? dto.salePrice : 0);
    const purchasePriceDecimal = new Prisma.Decimal(dto.purchasePrice !== undefined ? dto.purchasePrice : 0);

    const created = await this.productsRepo.create({
      tenant: { connect: { id: tenantId } },
      company: { connect: { id: companyId } },
      name: dto.name,
      internalReference: dto.internalReference || null,
      barcode: dto.barcode || null,
      description: dto.description || null,
      productType: dto.productType || 'GOODS',
      purchasePolicy: dto.purchasePolicy || 'ORDERED',
      salesInvoicePolicy: dto.salesInvoicePolicy || 'ORDERED',
      landedCostOk: dto.landedCostOk ?? false,
      landedCostSplitMethod: dto.landedCostOk ? dto.landedCostSplitMethod ?? 'EQUAL' : null,
      weight: dto.weight ?? 0,
      volume: dto.volume ?? 0,
      trackingMethod: dto.trackingMethod || 'NONE',
      useExpirationDate: dto.useExpirationDate ?? false,
      expirationTimeDays: dto.expirationTimeDays ?? null,
      useTimeDays: dto.useTimeDays ?? null,
      removalTimeDays: dto.removalTimeDays ?? null,
      alertTimeDays: dto.alertTimeDays ?? null,
      category: dto.categoryId ? { connect: { id: dto.categoryId } } : undefined,
      baseUom: { connect: { id: dto.baseUomId } },
      purchaseUom: dto.purchaseUomId ? { connect: { id: dto.purchaseUomId } } : undefined,
      saleTaxCode: dto.saleTaxCodeId ? { connect: { id: dto.saleTaxCodeId } } : undefined,
      purchaseTaxCode: dto.purchaseTaxCodeId ? { connect: { id: dto.purchaseTaxCodeId } } : undefined,
      salePrice: salePriceDecimal,
      purchasePrice: purchasePriceDecimal,
      currencyCode: dto.currencyCode || 'IDR',
      canBeSold: dto.canBeSold !== undefined ? dto.canBeSold : true,
      canBePurchased: dto.canBePurchased !== undefined ? dto.canBePurchased : true,
      isActive: true,
      createdById: userId,
    });

    await this.audit.log({
      tenantId,
      companyId,
      userId,
      action: 'PRODUCT_CREATED',
      entity: 'Product',
      entityId: created.id,
      payload: {
        name: created.name,
        sku: created.internalReference,
        productType: created.productType,
        salePrice: salePriceDecimal.toFixed(2),
        baseUomId: created.baseUomId,
      },
    });

    return this.findById(tenantId, companyId, created.id);
  }

  /**
   * Update product master data
   */
  async update(
    tenantId: string,
    companyId: string,
    userId: string,
    id: string,
    dto: UpdateProductDto,
  ): Promise<ProductDetailDto> {
    await this.assertModuleActive(tenantId);

    const existing = await this.productsRepo.findById(tenantId, companyId, id);

    if (!existing) {
      throw new NotFoundException('Product not found.');
    }

    // Check SKU uniqueness
    if (dto.internalReference !== undefined && dto.internalReference !== existing.internalReference) {
      if (dto.internalReference !== null) {
        const dupSku = await this.productsRepo.findBySku(companyId, dto.internalReference, id);
        if (dupSku) {
          throw new BadRequestException(
            `SKU/reference "${dto.internalReference}" is already used by another product.`,
          );
        }
      }
    }

    // Check Barcode uniqueness
    if (dto.barcode !== undefined && dto.barcode !== existing.barcode) {
      if (dto.barcode !== null) {
        const dupBarcode = await this.productsRepo.findByBarcode(companyId, dto.barcode, id);
        if (dupBarcode) {
          throw new BadRequestException(`Barcode "${dto.barcode}" is already used by another product.`);
        }
        await this.assertBarcodeNotOnPackaging(companyId, dto.barcode);
      }
    }

    // A unit, tracking or type that changes under existing stock moves would change what those moves mean
    const structureChanges: string[] = [];
    if (dto.baseUomId !== undefined && dto.baseUomId !== existing.baseUomId) structureChanges.push('unit of measure');
    if (dto.trackingMethod !== undefined && dto.trackingMethod !== existing.trackingMethod) structureChanges.push('tracking');
    if (dto.productType !== undefined && dto.productType !== existing.productType) structureChanges.push('product type');
    // (the check itself runs with the update, under the stock lock: see below)

    // Validate Category
    if (dto.categoryId !== undefined && dto.categoryId !== null) {
      const category = await this.prisma.productCategory.findFirst({
        where: { id: dto.categoryId, tenantId, companyId },
      });
      if (!category) {
        throw new BadRequestException('Product category not found in the active company.');
      }
    }

    // Determine target base & purchase UoMs
    const targetBaseUomId = dto.baseUomId || existing.baseUomId;
    const targetPurchaseUomId =
      dto.purchaseUomId !== undefined ? dto.purchaseUomId : existing.purchaseUomId;

    const baseUom = await this.prisma.uom.findFirst({
      where: { id: targetBaseUomId, tenantId },
    });
    if (!baseUom) {
      throw new BadRequestException('Invalid base unit of measure.');
    }

    if (targetPurchaseUomId) {
      const purchaseUom = await this.prisma.uom.findFirst({
        where: { id: targetPurchaseUomId, tenantId },
      });
      if (!purchaseUom) {
        throw new BadRequestException('Invalid purchase unit of measure.');
      }
      if (purchaseUom.categoryId !== baseUom.categoryId) {
        throw new BadRequestException(
          'The purchase unit must be in the same UoM category as the base unit.',
        );
      }
    }

    const updateData: Prisma.ProductUpdateInput = {
      updatedById: userId,
    };

    if (dto.name !== undefined) updateData.name = dto.name;
    if (dto.internalReference !== undefined) updateData.internalReference = dto.internalReference;
    if (dto.barcode !== undefined) updateData.barcode = dto.barcode;
    if (dto.description !== undefined) updateData.description = dto.description;
    if (dto.productType !== undefined) updateData.productType = dto.productType;
    if (dto.purchasePolicy !== undefined) updateData.purchasePolicy = dto.purchasePolicy;
    if (dto.salesInvoicePolicy !== undefined) updateData.salesInvoicePolicy = dto.salesInvoicePolicy;
    if (dto.landedCostOk !== undefined) {
      updateData.landedCostOk = dto.landedCostOk;
      if (!dto.landedCostOk) updateData.landedCostSplitMethod = null;
    }
    if (dto.landedCostSplitMethod !== undefined && dto.landedCostOk !== false) updateData.landedCostSplitMethod = dto.landedCostSplitMethod;
    if (dto.weight !== undefined) updateData.weight = dto.weight;
    if (dto.volume !== undefined) updateData.volume = dto.volume;
    if (dto.trackingMethod !== undefined) updateData.trackingMethod = dto.trackingMethod;
    if (dto.useExpirationDate !== undefined) updateData.useExpirationDate = dto.useExpirationDate;
    if (dto.expirationTimeDays !== undefined) updateData.expirationTimeDays = dto.expirationTimeDays;
    if (dto.useTimeDays !== undefined) updateData.useTimeDays = dto.useTimeDays;
    if (dto.removalTimeDays !== undefined) updateData.removalTimeDays = dto.removalTimeDays;
    if (dto.alertTimeDays !== undefined) updateData.alertTimeDays = dto.alertTimeDays;
    if (dto.categoryId !== undefined) {
      updateData.category = dto.categoryId ? { connect: { id: dto.categoryId } } : { disconnect: true };
    }
    if (dto.baseUomId !== undefined) {
      updateData.baseUom = { connect: { id: dto.baseUomId } };
    }
    if (dto.purchaseUomId !== undefined) {
      updateData.purchaseUom = dto.purchaseUomId
        ? { connect: { id: dto.purchaseUomId } }
        : { disconnect: true };
    }
    if (dto.salePrice !== undefined) {
      updateData.salePrice = new Prisma.Decimal(dto.salePrice);
    }
    if (dto.saleTaxCodeId !== undefined) {
      await this.taxes.assertDefaultCode(tenantId, companyId, dto.saleTaxCodeId, 'SALE');
      updateData.saleTaxCode = dto.saleTaxCodeId ? { connect: { id: dto.saleTaxCodeId } } : { disconnect: true };
    }
    if (dto.purchaseTaxCodeId !== undefined) {
      await this.taxes.assertDefaultCode(tenantId, companyId, dto.purchaseTaxCodeId, 'PURCHASE');
      updateData.purchaseTaxCode = dto.purchaseTaxCodeId ? { connect: { id: dto.purchaseTaxCodeId } } : { disconnect: true };
    }
    if (dto.purchasePrice !== undefined) {
      updateData.purchasePrice = new Prisma.Decimal(dto.purchasePrice);
    }
    if (dto.currencyCode !== undefined) updateData.currencyCode = dto.currencyCode;
    if (dto.canBeSold !== undefined) updateData.canBeSold = dto.canBeSold;
    if (dto.canBePurchased !== undefined) updateData.canBePurchased = dto.canBePurchased;

    // Archiving and restoring go through their own routes (products.archive); isActive is not an edit field

    // A new standard price or category changes what the stock on hand is worth: the revaluation happens in the same transaction
    const costChanged =
      (dto.purchasePrice !== undefined && !new Prisma.Decimal(dto.purchasePrice).eq(existing.purchasePrice)) ||
      (dto.categoryId !== undefined && (dto.categoryId ?? null) !== (existing.categoryId ?? null));
    if (costChanged || structureChanges.length > 0) {
      await this.prisma.$transaction(async (tx) => {
        // the stock lock before the product row: a stock posting holds that lock and then updates this row, the revaluation the hook runs
        // takes the same lock, so every path locks in the same order
        await lockStockOfProducts(tx, companyId, [id]);
        // A unit, tracking or type that changes under existing stock moves would change what those moves mean. The check runs under the
        // stock lock and in the transaction of the update: a posting that validates meanwhile waits for it (or is seen by it) instead of
        // slipping in between the check and the write.
        if (structureChanges.length > 0) {
          await this.hooks.run('product.before-structure-change', tx, { tenantId, companyId, productId: id, changes: structureChanges });
        }
        await tx.product.update({ where: { id }, data: updateData });
        if (costChanged) {
          await this.hooks.run('product.cost-changed', tx, {
            tenantId,
            companyId,
            productId: id,
            userId,
            previousPurchasePrice: existing.purchasePrice.toString(),
            previousCategoryId: existing.categoryId ?? null,
          });
        }
      }, { timeout: 30000, maxWait: 10000 });
    } else {
      await this.productsRepo.update(id, updateData);
    }

    await this.audit.log({
      tenantId,
      companyId,
      userId,
      action: 'PRODUCT_UPDATED',
      entity: 'Product',
      entityId: id,
      // The prices drive the stock valuation and the documents: the value they replaced is kept next to the new one
      payload: { ...dto, changes: changesOf(existing as unknown as Record<string, unknown>, dto as unknown as Record<string, unknown>, ['name', 'salePrice', 'purchasePrice', 'categoryId', 'baseUomId', 'trackingMethod', 'productType', 'canBeSold', 'canBePurchased', 'purchasePolicy', 'salesInvoicePolicy']) },
    });

    return this.findById(tenantId, companyId, id);
  }

  /**
   * Archive product (soft-delete)
   */
  async archive(
    tenantId: string,
    companyId: string,
    userId: string,
    id: string,
  ): Promise<{ success: boolean; message: string }> {
    await this.assertModuleActive(tenantId);

    const product = await this.productsRepo.findById(tenantId, companyId, id);

    if (!product) {
      throw new NotFoundException('Product not found.');
    }

    await this.prisma.$transaction(async (tx) => {
      await this.hooks.run('product.before-archive', tx, { tenantId, companyId, productId: id });
      await tx.product.update({
        where: { id },
        data: { isActive: false, updatedById: userId },
      });
    });

    await this.audit.log({
      tenantId,
      companyId,
      userId,
      action: 'PRODUCT_ARCHIVED',
      entity: 'Product',
      entityId: id,
      payload: { name: product.name, sku: product.internalReference },
    });

    return {
      success: true,
      message: `Product "${product.name}" archived.`,
    };
  }

  /**
   * Restore archived product
   */
  async restore(
    tenantId: string,
    companyId: string,
    userId: string,
    id: string,
  ): Promise<{ success: boolean; message: string }> {
    await this.assertModuleActive(tenantId);

    const product = await this.productsRepo.findById(tenantId, companyId, id);

    if (!product) {
      throw new NotFoundException('Product not found.');
    }

    await this.productsRepo.setActiveState(id, true, userId);

    await this.audit.log({
      tenantId,
      companyId,
      userId,
      action: 'PRODUCT_RESTORED',
      entity: 'Product',
      entityId: id,
      payload: { name: product.name, sku: product.internalReference },
    });

    return {
      success: true,
      message: `Product "${product.name}" restored.`,
    };
  }

  /**
   * Duplicate product (Odoo 19 ProductTemplate.copy() semantics: clears unique SKU & barcode).
   */
  async duplicate(
    tenantId: string,
    companyId: string,
    userId: string,
    id: string,
  ): Promise<ProductDetailDto> {
    await this.assertModuleActive(tenantId);

    const source = await this.productsRepo.findById(tenantId, companyId, id);
    if (!source) {
      throw new NotFoundException('Product not found.');
    }

    const created = await this.productsRepo.create({
      tenant: { connect: { id: tenantId } },
      company: { connect: { id: companyId } },
      name: `${source.name} (Copy)`,
      internalReference: null,
      barcode: null,
      description: source.description,
      productType: source.productType,
      purchasePolicy: source.purchasePolicy,
      salesInvoicePolicy: source.salesInvoicePolicy,
      landedCostOk: source.landedCostOk,
      landedCostSplitMethod: source.landedCostSplitMethod,
      weight: source.weight,
      volume: source.volume,
      trackingMethod: source.trackingMethod,
      useExpirationDate: source.useExpirationDate,
      expirationTimeDays: source.expirationTimeDays,
      useTimeDays: source.useTimeDays,
      removalTimeDays: source.removalTimeDays,
      alertTimeDays: source.alertTimeDays,
      category: source.categoryId ? { connect: { id: source.categoryId } } : undefined,
      baseUom: { connect: { id: source.baseUomId } },
      purchaseUom: source.purchaseUomId ? { connect: { id: source.purchaseUomId } } : undefined,
      saleTaxCode: source.saleTaxCodeId ? { connect: { id: source.saleTaxCodeId } } : undefined,
      purchaseTaxCode: source.purchaseTaxCodeId ? { connect: { id: source.purchaseTaxCodeId } } : undefined,
      salePrice: source.salePrice,
      purchasePrice: source.purchasePrice,
      currencyCode: source.currencyCode,
      canBeSold: source.canBeSold,
      canBePurchased: source.canBePurchased,
      isActive: true,
      createdById: userId,
    });

    await this.audit.log({
      tenantId,
      companyId,
      userId,
      action: 'PRODUCT_DUPLICATED',
      entity: 'Product',
      entityId: created.id,
      payload: { sourceId: source.id, name: created.name },
    });

    return this.findById(tenantId, companyId, created.id);
  }

  /**
   * Permanently delete an unused product (Odoo 19 unlink guard: refuses if referenced by orders, stock, or invoices).
   */
  async remove(
    tenantId: string,
    companyId: string,
    userId: string,
    id: string,
  ): Promise<{ success: boolean; message: string }> {
    await this.assertModuleActive(tenantId);

    const product = await this.productsRepo.findById(tenantId, companyId, id);
    if (!product) {
      throw new NotFoundException('Product not found.');
    }

    try {
      await this.prisma.$transaction(async (tx) => {
        await this.hooks.run('product.before-delete', tx, { tenantId, companyId, productId: id });
        await tx.product.delete({ where: { id } });
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2003') {
        throw new BadRequestException(
          `Product "${product.name}" is referenced by existing records and cannot be deleted. Archive it instead.`,
        );
      }
      throw err;
    }

    await this.audit.log({
      tenantId,
      companyId,
      userId,
      action: 'PRODUCT_DELETED',
      entity: 'Product',
      entityId: id,
      payload: { name: product.name, sku: product.internalReference },
    });

    return {
      success: true,
      message: `Product "${product.name}" deleted.`,
    };
  }
}
