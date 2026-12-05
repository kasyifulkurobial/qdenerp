import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../core/prisma/prisma.service';

export interface FindProductsOptions {
  where: Prisma.ProductWhereInput;
  skip: number;
  take: number;
  orderBy: Prisma.ProductOrderByWithRelationInput;
}

@Injectable()
export class ProductsRepository {
  constructor(private readonly prisma: PrismaService) {}

  async count(where: Prisma.ProductWhereInput): Promise<number> {
    return this.prisma.product.count({ where });
  }

  async findMany(options: FindProductsOptions) {
    return this.prisma.product.findMany({
      where: options.where,
      skip: options.skip,
      take: options.take,
      orderBy: options.orderBy,
      include: {
        category: {
          select: { id: true, name: true, code: true },
        },
        baseUom: {
          select: { id: true, name: true, symbol: true, categoryId: true },
        },
        purchaseUom: {
          select: { id: true, name: true, symbol: true, categoryId: true },
        },
      },
    });
  }

  async findById(tenantId: string, companyId: string, id: string) {
    return this.prisma.product.findFirst({
      where: { id, tenantId, companyId },
      include: {
        category: {
          select: {
            id: true,
            companyId: true,
            name: true,
            code: true,
            parentId: true,
            costingMethod: true,
            valuationMode: true,
            isActive: true,
            createdAt: true,
            updatedAt: true,
          },
        },
        baseUom: {
          include: { category: true },
        },
        purchaseUom: {
          include: { category: true },
        },
        saleTaxCode: {
          select: { id: true, name: true },
        },
        purchaseTaxCode: {
          select: { id: true, name: true },
        },
      },
    });
  }

  async findBySku(companyId: string, sku: string, excludeId?: string) {
    return this.prisma.product.findFirst({
      where: {
        companyId,
        internalReference: sku,
        ...(excludeId ? { NOT: { id: excludeId } } : {}),
      },
      select: { id: true, name: true, internalReference: true },
    });
  }

  async findByBarcode(companyId: string, barcode: string, excludeId?: string) {
    return this.prisma.product.findFirst({
      where: {
        companyId,
        barcode,
        ...(excludeId ? { NOT: { id: excludeId } } : {}),
      },
      select: { id: true, name: true, barcode: true },
    });
  }

  async create(data: Prisma.ProductCreateInput) {
    return this.prisma.product.create({
      data,
      include: {
        category: true,
        baseUom: true,
        purchaseUom: true,
      },
    });
  }

  async update(id: string, data: Prisma.ProductUpdateInput) {
    return this.prisma.product.update({
      where: { id },
      data,
      include: {
        category: true,
        baseUom: true,
        purchaseUom: true,
      },
    });
  }

  async setActiveState(id: string, isActive: boolean, userId: string) {
    return this.prisma.product.update({
      where: { id },
      data: {
        isActive,
        updatedById: userId,
      },
    });
  }
}
