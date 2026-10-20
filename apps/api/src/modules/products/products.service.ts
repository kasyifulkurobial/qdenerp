import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
  Logger,
} from '@nestjs/common';
import { PrismaService } from '../../core/prisma/prisma.service';
import { AuditService } from '../../core/audit/audit.service';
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
        'Modul Products belum dipasang atau sedang dinonaktifkan pada perusahaan ini.',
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
      where.categoryId = categoryId;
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

    if (search) {
      where.OR = [
        { name: { contains: search, mode: 'insensitive' } },
        { internalReference: { contains: search, mode: 'insensitive' } },
        { barcode: { contains: search, mode: 'insensitive' } },
        { description: { contains: search, mode: 'insensitive' } },
      ];
    }

    const orderBy: Prisma.ProductOrderByWithRelationInput = {
      [sortBy]: sortOrder,
    };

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

  /**
   * Find product by ID with category and UoM details
   */
  async findById(tenantId: string, companyId: string, id: string): Promise<ProductDetailDto> {
    await this.assertModuleActive(tenantId);

    const product = await this.productsRepo.findById(tenantId, companyId, id);

    if (!product) {
      throw new NotFoundException(`Produk dengan ID "${id}" tidak ditemukan dalam perusahaan aktif.`);
    }

    // Build hierarchy breadcrumb for category
    let categoryBreadcrumb: string | null = null;
    if (product.category) {
      categoryBreadcrumb = product.category.name;
      if (product.category.parentId) {
        const parent = await this.prisma.productCategory.findUnique({
          where: { id: product.category.parentId },
          select: { name: true },
        });
        if (parent) {
          categoryBreadcrumb = `${parent.name} / ${categoryBreadcrumb}`;
        }
      }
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
      categoryBreadcrumb,
      baseUomId: product.baseUomId,
      baseUomName: product.baseUom.name,
      baseUomSymbol: product.baseUom.symbol,
      purchaseUomId: product.purchaseUomId,
      purchaseUomSymbol: product.purchaseUom?.symbol || null,
      salePrice: product.salePrice.toFixed(2),
      purchasePrice: product.purchasePrice.toFixed(2),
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
          `Nomor SKU/Referensi internal "${dto.internalReference}" sudah digunakan oleh produk lain dalam perusahaan ini.`,
        );
      }
    }

    // 2. Validate Barcode uniqueness within company
    if (dto.barcode) {
      const existingBarcode = await this.productsRepo.findByBarcode(companyId, dto.barcode);
      if (existingBarcode) {
        throw new BadRequestException(
          `Kode barcode "${dto.barcode}" sudah digunakan oleh produk lain dalam perusahaan ini.`,
        );
      }
    }

    // 3. Validate Category (must belong to same company)
    if (dto.categoryId) {
      const category = await this.prisma.productCategory.findFirst({
        where: { id: dto.categoryId, tenantId, companyId },
      });
      if (!category) {
        throw new BadRequestException('Kategori produk tidak ditemukan dalam lingkup perusahaan aktif.');
      }
    }

    // 4. Validate Base UoM
    const baseUom = await this.prisma.uom.findFirst({
      where: { id: dto.baseUomId, tenantId },
      include: { category: true },
    });
    if (!baseUom) {
      throw new BadRequestException('Satuan dasar (Base UoM) tidak valid.');
    }

    // 5. Validate Purchase UoM compatibility
    if (dto.purchaseUomId) {
      const purchaseUom = await this.prisma.uom.findFirst({
        where: { id: dto.purchaseUomId, tenantId },
        include: { category: true },
      });
      if (!purchaseUom) {
        throw new BadRequestException('Satuan beli (Purchase UoM) tidak valid.');
      }
      if (purchaseUom.categoryId !== baseUom.categoryId) {
        throw new BadRequestException(
          `Satuan beli (${purchaseUom.name}) harus berada dalam kategori satuan yang sama dengan satuan dasar (${baseUom.name} - ${baseUom.category.name}).`,
        );
      }
    }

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
      category: dto.categoryId ? { connect: { id: dto.categoryId } } : undefined,
      baseUom: { connect: { id: dto.baseUomId } },
      purchaseUom: dto.purchaseUomId ? { connect: { id: dto.purchaseUomId } } : undefined,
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
      throw new NotFoundException('Data produk tidak ditemukan.');
    }

    // Check SKU uniqueness
    if (dto.internalReference !== undefined && dto.internalReference !== existing.internalReference) {
      if (dto.internalReference !== null) {
        const dupSku = await this.productsRepo.findBySku(companyId, dto.internalReference, id);
        if (dupSku) {
          throw new BadRequestException(
            `Nomor SKU/Referensi "${dto.internalReference}" sudah digunakan oleh produk lain.`,
          );
        }
      }
    }

    // Check Barcode uniqueness
    if (dto.barcode !== undefined && dto.barcode !== existing.barcode) {
      if (dto.barcode !== null) {
        const dupBarcode = await this.productsRepo.findByBarcode(companyId, dto.barcode, id);
        if (dupBarcode) {
          throw new BadRequestException(`Barcode "${dto.barcode}" sudah digunakan oleh produk lain.`);
        }
      }
    }

    // Validate Category
    if (dto.categoryId !== undefined && dto.categoryId !== null) {
      const category = await this.prisma.productCategory.findFirst({
        where: { id: dto.categoryId, tenantId, companyId },
      });
      if (!category) {
        throw new BadRequestException('Kategori produk tidak ditemukan dalam perusahaan aktif.');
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
      throw new BadRequestException('Satuan dasar (Base UoM) tidak valid.');
    }

    if (targetPurchaseUomId) {
      const purchaseUom = await this.prisma.uom.findFirst({
        where: { id: targetPurchaseUomId, tenantId },
      });
      if (!purchaseUom) {
        throw new BadRequestException('Satuan beli (Purchase UoM) tidak valid.');
      }
      if (purchaseUom.categoryId !== baseUom.categoryId) {
        throw new BadRequestException(
          'Satuan beli harus berada dalam kategori satuan yang sama dengan satuan dasar.',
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
    if (dto.purchasePrice !== undefined) {
      updateData.purchasePrice = new Prisma.Decimal(dto.purchasePrice);
    }
    if (dto.currencyCode !== undefined) updateData.currencyCode = dto.currencyCode;
    if (dto.canBeSold !== undefined) updateData.canBeSold = dto.canBeSold;
    if (dto.canBePurchased !== undefined) updateData.canBePurchased = dto.canBePurchased;
    if (dto.isActive !== undefined) updateData.isActive = dto.isActive;

    await this.productsRepo.update(id, updateData);

    await this.audit.log({
      tenantId,
      companyId,
      userId,
      action: 'PRODUCT_UPDATED',
      entity: 'Product',
      entityId: id,
      payload: { ...dto },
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
      throw new NotFoundException('Data produk tidak ditemukan.');
    }

    await this.productsRepo.setActiveState(id, false, userId);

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
      message: `Produk "${product.name}" berhasil diarsipkan.`,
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
      throw new NotFoundException('Data produk tidak ditemukan.');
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
      message: `Produk "${product.name}" berhasil dipulihkan dari arsip.`,
    };
  }
}
