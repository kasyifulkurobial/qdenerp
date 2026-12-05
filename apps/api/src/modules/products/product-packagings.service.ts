import {
  Injectable,
  BadRequestException,
  NotFoundException,
  ConflictException,
  Logger,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { BarcodeLookupResultDto, ProductPackagingDto } from '@nusa-erp/core-manifest';
import { PrismaService } from '../../core/prisma/prisma.service';
import { AuditService } from '../../core/audit/audit.service';
import {
  CreateProductPackagingDto,
  UpdateProductPackagingDto,
} from './dto/product-packaging.dto';

const packagingInclude = {
  product: {
    select: {
      name: true,
      internalReference: true,
      salePrice: true,
      purchasePrice: true,
      baseUom: { select: { id: true, symbol: true } },
    },
  },
} satisfies Prisma.ProductPackagingInclude;

type PackagingWithProduct = Prisma.ProductPackagingGetPayload<{ include: typeof packagingInclude }>;

@Injectable()
export class ProductPackagingsService {
  private readonly logger = new Logger(ProductPackagingsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async findByProductId(tenantId: string, companyId: string, productId: string): Promise<ProductPackagingDto[]> {
    const rows = await this.prisma.productPackaging.findMany({
      where: { tenantId, companyId, productId },
      include: packagingInclude,
      orderBy: [{ sequence: 'asc' }, { createdAt: 'asc' }],
    });
    return rows.map((r) => this.toDto(r));
  }

  async findById(tenantId: string, companyId: string, id: string): Promise<ProductPackagingDto> {
    const row = await this.prisma.productPackaging.findFirst({
      where: { id, tenantId, companyId },
      include: packagingInclude,
    });
    if (!row) {
      throw new NotFoundException(`Packaging with ID "${id}" was not found.`);
    }
    return this.toDto(row);
  }

  async create(
    tenantId: string,
    companyId: string,
    userId: string | null,
    productId: string,
    dto: CreateProductPackagingDto,
  ): Promise<ProductPackagingDto> {
    const product = await this.prisma.product.findFirst({
      where: { id: productId, tenantId, companyId },
      select: { id: true, name: true },
    });
    if (!product) {
      throw new NotFoundException(`Product "${productId}" was not found.`);
    }

    const name = dto.name.trim();
    const barcode = dto.barcode?.trim() || null;
    const quantity = new Prisma.Decimal(dto.quantity);

    if (quantity.lte(0)) {
      throw new BadRequestException('Packaging quantity must be greater than zero.');
    }

    // Check duplicate name for same product
    const existingName = await this.prisma.productPackaging.findUnique({
      where: { companyId_productId_name: { companyId, productId, name } },
    });
    if (existingName) {
      throw new ConflictException(`Packaging "${name}" already exists for product "${product.name}".`);
    }

    // Check barcode uniqueness in company
    if (barcode) {
      const existingBarcode = await this.prisma.productPackaging.findUnique({
        where: { companyId_barcode: { companyId, barcode } },
      });
      if (existingBarcode) {
        throw new ConflictException(`Barcode "${barcode}" is already assigned to another packaging.`);
      }

      // Also check product barcodes
      const existingProductBarcode = await this.prisma.product.findFirst({
        where: { companyId, barcode },
        select: { id: true, name: true },
      });
      if (existingProductBarcode) {
        throw new ConflictException(`Barcode "${barcode}" is already assigned to product "${existingProductBarcode.name}".`);
      }
    }

    const created = await this.prisma.$transaction(async (tx) => {
      if (dto.isDefaultSales) {
        await tx.productPackaging.updateMany({
          where: { companyId, productId, isDefaultSales: true },
          data: { isDefaultSales: false },
        });
      }
      if (dto.isDefaultPurchase) {
        await tx.productPackaging.updateMany({
          where: { companyId, productId, isDefaultPurchase: true },
          data: { isDefaultPurchase: false },
        });
      }

      return tx.productPackaging.create({
        data: {
          tenantId,
          companyId,
          productId,
          name,
          quantity,
          barcode,
          isDefaultSales: dto.isDefaultSales ?? false,
          isDefaultPurchase: dto.isDefaultPurchase ?? false,
          sequence: dto.sequence ?? 0,
        },
        include: packagingInclude,
      });
    });

    await this.audit.log({
      tenantId,
      companyId,
      userId,
      action: 'products.packaging.created',
      entity: 'ProductPackaging',
      entityId: created.id,
      payload: { name, productId, quantity: quantity.toString(), barcode },
    });

    return this.toDto(created);
  }

  async update(
    tenantId: string,
    companyId: string,
    userId: string | null,
    id: string,
    dto: UpdateProductPackagingDto,
  ): Promise<ProductPackagingDto> {
    const existing = await this.prisma.productPackaging.findFirst({
      where: { id, tenantId, companyId },
    });
    if (!existing) {
      throw new NotFoundException(`Packaging with ID "${id}" was not found.`);
    }

    const name = dto.name !== undefined ? dto.name.trim() : existing.name;
    const barcode = dto.barcode !== undefined ? (dto.barcode?.trim() || null) : existing.barcode;
    const quantity = dto.quantity !== undefined ? new Prisma.Decimal(dto.quantity) : existing.quantity;

    if (quantity.lte(0)) {
      throw new BadRequestException('Packaging quantity must be greater than zero.');
    }

    // Name conflict check
    if (dto.name !== undefined && name !== existing.name) {
      const clash = await this.prisma.productPackaging.findUnique({
        where: { companyId_productId_name: { companyId, productId: existing.productId, name } },
      });
      if (clash && clash.id !== id) {
        throw new ConflictException(`Packaging "${name}" already exists for this product.`);
      }
    }

    // Barcode conflict check
    if (barcode && barcode !== existing.barcode) {
      const clash = await this.prisma.productPackaging.findUnique({
        where: { companyId_barcode: { companyId, barcode } },
      });
      if (clash && clash.id !== id) {
        throw new ConflictException(`Barcode "${barcode}" is already assigned to another packaging.`);
      }
      const productClash = await this.prisma.product.findFirst({
        where: { companyId, barcode },
      });
      if (productClash) {
        throw new ConflictException(`Barcode "${barcode}" is already assigned to product "${productClash.name}".`);
      }
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      if (dto.isDefaultSales) {
        await tx.productPackaging.updateMany({
          where: { companyId, productId: existing.productId, isDefaultSales: true, id: { not: id } },
          data: { isDefaultSales: false },
        });
      }
      if (dto.isDefaultPurchase) {
        await tx.productPackaging.updateMany({
          where: { companyId, productId: existing.productId, isDefaultPurchase: true, id: { not: id } },
          data: { isDefaultPurchase: false },
        });
      }

      return tx.productPackaging.update({
        where: { id },
        data: {
          name,
          quantity,
          barcode,
          isDefaultSales: dto.isDefaultSales !== undefined ? dto.isDefaultSales : existing.isDefaultSales,
          isDefaultPurchase: dto.isDefaultPurchase !== undefined ? dto.isDefaultPurchase : existing.isDefaultPurchase,
          sequence: dto.sequence !== undefined ? dto.sequence : existing.sequence,
        },
        include: packagingInclude,
      });
    });

    await this.audit.log({
      tenantId,
      companyId,
      userId,
      action: 'products.packaging.updated',
      entity: 'ProductPackaging',
      entityId: id,
      payload: { name, quantity: quantity.toString(), barcode },
    });

    return this.toDto(updated);
  }

  async delete(tenantId: string, companyId: string, userId: string | null, id: string): Promise<{ success: boolean; message: string }> {
    const existing = await this.prisma.productPackaging.findFirst({
      where: { id, tenantId, companyId },
    });
    if (!existing) {
      throw new NotFoundException(`Packaging with ID "${id}" was not found.`);
    }

    await this.prisma.productPackaging.delete({ where: { id } });

    await this.audit.log({
      tenantId,
      companyId,
      userId,
      action: 'products.packaging.deleted',
      entity: 'ProductPackaging',
      entityId: id,
      payload: { name: existing.name, productId: existing.productId },
    });

    return { success: true, message: `Packaging "${existing.name}" was successfully removed.` };
  }

  async lookupBarcode(tenantId: string, companyId: string, barcode: string): Promise<BarcodeLookupResultDto> {
    const code = barcode.trim();
    if (!code) {
      throw new BadRequestException('Barcode string cannot be empty.');
    }

    // 1. Check Product Packaging (active products only, multi-tenant scoped)
    const packaging = await this.prisma.productPackaging.findFirst({
      where: { tenantId, companyId, barcode: code, product: { isActive: true } },
      include: packagingInclude,
    });
    if (packaging) {
      return {
        type: 'PACKAGING',
        productId: packaging.productId,
        productName: packaging.product.name,
        productSku: packaging.product.internalReference,
        baseUomId: packaging.product.baseUom.id,
        baseUomSymbol: packaging.product.baseUom.symbol,
        salePrice: packaging.product.salePrice.toFixed(2),
        purchasePrice: packaging.product.purchasePrice.toFixed(2),
        packagingId: packaging.id,
        packagingName: packaging.name,
        packagingQuantity: packaging.quantity.toString(),
        matchedBarcode: code,
      };
    }

    // 2. Check Product (active products only, multi-tenant scoped)
    const product = await this.prisma.product.findFirst({
      where: { tenantId, companyId, barcode: code, isActive: true },
      select: {
        id: true,
        name: true,
        internalReference: true,
        salePrice: true,
        purchasePrice: true,
        baseUom: { select: { id: true, symbol: true } },
      },
    });
    if (product) {
      return {
        type: 'PRODUCT',
        productId: product.id,
        productName: product.name,
        productSku: product.internalReference,
        baseUomId: product.baseUom.id,
        baseUomSymbol: product.baseUom.symbol,
        salePrice: product.salePrice.toFixed(2),
        purchasePrice: product.purchasePrice.toFixed(2),
        packagingId: null,
        packagingName: null,
        packagingQuantity: null,
        matchedBarcode: code,
      };
    }

    throw new NotFoundException(`No product or packaging matched barcode "${code}".`);
  }

  // -------------------------------------------------------------
  // Helpers
  // -------------------------------------------------------------

  private toDto(r: PackagingWithProduct): ProductPackagingDto {
    return {
      id: r.id,
      companyId: r.companyId,
      productId: r.productId,
      productName: r.product.name,
      name: r.name,
      quantity: r.quantity.toString(),
      barcode: r.barcode,
      isDefaultSales: r.isDefaultSales,
      isDefaultPurchase: r.isDefaultPurchase,
      sequence: r.sequence,
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
    };
  }
}

