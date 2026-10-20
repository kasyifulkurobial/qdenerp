import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
  Logger,
} from '@nestjs/common';
import { PrismaService } from '../../core/prisma/prisma.service';
import { AuditService } from '../../core/audit/audit.service';
import { CreateProductCategoryDto, UpdateProductCategoryDto } from './dto/category.dto';
import { ProductCategoryDto } from '@nusa-erp/core-manifest';
import { Prisma } from '@prisma/client';

@Injectable()
export class ProductCategoriesService {
  private readonly logger = new Logger(ProductCategoriesService.name);

  constructor(
    private readonly prisma: PrismaService,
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
   * List all categories for the active company, including product counts
   */
  async findAll(tenantId: string, companyId: string): Promise<ProductCategoryDto[]> {
    await this.assertModuleActive(tenantId);
    const categories = await this.prisma.productCategory.findMany({
      where: { tenantId, companyId },
      include: {
        parent: { select: { id: true, name: true } },
        _count: { select: { products: true } },
      },
      orderBy: [{ name: 'asc' }],
    });

    return categories.map((c) => ({
      id: c.id,
      companyId: c.companyId,
      name: c.name,
      code: c.code,
      parentId: c.parentId,
      parentName: c.parent?.name || null,
      isActive: c.isActive,
      productCount: c._count.products,
      createdAt: c.createdAt.toISOString(),
      updatedAt: c.updatedAt.toISOString(),
    }));
  }

  /**
   * Find single category by ID
   */
  async findById(tenantId: string, companyId: string, id: string): Promise<ProductCategoryDto> {
    await this.assertModuleActive(tenantId);
    const category = await this.prisma.productCategory.findFirst({
      where: { id, tenantId, companyId },
      include: {
        parent: { select: { id: true, name: true } },
        _count: { select: { products: true } },
      },
    });

    if (!category) {
      throw new NotFoundException('Kategori produk tidak ditemukan.');
    }

    return {
      id: category.id,
      companyId: category.companyId,
      name: category.name,
      code: category.code,
      parentId: category.parentId,
      parentName: category.parent?.name || null,
      isActive: category.isActive,
      productCount: category._count.products,
      createdAt: category.createdAt.toISOString(),
      updatedAt: category.updatedAt.toISOString(),
    };
  }

  /**
   * Validate parent category relationship and prevent cycles
   */
  private async validateParentCategory(
    tenantId: string,
    companyId: string,
    parentCategoryId: string,
    currentCategoryId?: string,
  ): Promise<void> {
    if (currentCategoryId && parentCategoryId === currentCategoryId) {
      throw new BadRequestException('Kategori tidak dapat menjadi induk bagi dirinya sendiri.');
    }

    const parent = await this.prisma.productCategory.findFirst({
      where: { id: parentCategoryId, tenantId, companyId },
    });

    if (!parent) {
      throw new BadRequestException('Kategori induk tidak ditemukan dalam lingkup perusahaan yang sama.');
    }

    // Traverse upwards to detect circular relationships (e.g. A -> B -> A)
    if (currentCategoryId) {
      let currentParentId: string | null = parent.parentId;
      const visited = new Set<string>([currentCategoryId, parentCategoryId]);

      while (currentParentId) {
        if (currentParentId === currentCategoryId) {
          throw new BadRequestException('Terdeteksi hubungan siklus sirkular dalam hierarki kategori.');
        }
        if (visited.has(currentParentId)) {
          break;
        }
        visited.add(currentParentId);

        const ancestor = await this.prisma.productCategory.findFirst({
          where: { id: currentParentId, tenantId, companyId },
          select: { parentId: true },
        });

        currentParentId = ancestor?.parentId || null;
      }
    }
  }

  /**
   * Create category
   */
  async create(
    tenantId: string,
    companyId: string,
    userId: string,
    dto: CreateProductCategoryDto,
  ): Promise<ProductCategoryDto> {
    await this.assertModuleActive(tenantId);
    // Check duplicate name in same company
    const dup = await this.prisma.productCategory.findFirst({
      where: { companyId, name: dto.name },
    });
    if (dup) {
      throw new BadRequestException(`Kategori dengan nama "${dto.name}" sudah ada pada perusahaan ini.`);
    }

    if (dto.parentId) {
      await this.validateParentCategory(tenantId, companyId, dto.parentId);
    }

    const created = await this.prisma.productCategory.create({
      data: {
        tenantId,
        companyId,
        name: dto.name,
        code: dto.code || null,
        parentId: dto.parentId || null,
        isActive: true,
      },
      include: {
        parent: { select: { id: true, name: true } },
      },
    });

    await this.audit.log({
      tenantId,
      companyId,
      userId,
      action: 'PRODUCT_CATEGORY_CREATED',
      entity: 'ProductCategory',
      entityId: created.id,
      payload: { name: created.name, code: created.code, parentId: created.parentId },
    });

    return {
      id: created.id,
      companyId: created.companyId,
      name: created.name,
      code: created.code,
      parentId: created.parentId,
      parentName: created.parent?.name || null,
      isActive: created.isActive,
      productCount: 0,
      createdAt: created.createdAt.toISOString(),
      updatedAt: created.updatedAt.toISOString(),
    };
  }

  /**
   * Update category
   */
  async update(
    tenantId: string,
    companyId: string,
    userId: string,
    id: string,
    dto: UpdateProductCategoryDto,
  ): Promise<ProductCategoryDto> {
    await this.assertModuleActive(tenantId);
    const existing = await this.prisma.productCategory.findFirst({
      where: { id, tenantId, companyId },
    });

    if (!existing) {
      throw new NotFoundException('Kategori produk tidak ditemukan.');
    }

    if (dto.name && dto.name !== existing.name) {
      const dup = await this.prisma.productCategory.findFirst({
        where: { companyId, name: dto.name, id: { not: id } },
      });
      if (dup) {
        throw new BadRequestException(`Kategori dengan nama "${dto.name}" sudah digunakan.`);
      }
    }

    if (dto.parentId) {
      await this.validateParentCategory(tenantId, companyId, dto.parentId, id);
    }

    const updateData: Prisma.ProductCategoryUpdateInput = {};
    if (dto.name !== undefined) updateData.name = dto.name;
    if (dto.code !== undefined) updateData.code = dto.code;
    if (dto.parentId !== undefined) updateData.parent = dto.parentId ? { connect: { id: dto.parentId } } : { disconnect: true };
    if (dto.isActive !== undefined) updateData.isActive = dto.isActive;

    const updated = await this.prisma.productCategory.update({
      where: { id },
      data: updateData,
      include: {
        parent: { select: { id: true, name: true } },
        _count: { select: { products: true } },
      },
    });

    await this.audit.log({
      tenantId,
      companyId,
      userId,
      action: 'PRODUCT_CATEGORY_UPDATED',
      entity: 'ProductCategory',
      entityId: id,
      payload: { ...dto },
    });

    return {
      id: updated.id,
      companyId: updated.companyId,
      name: updated.name,
      code: updated.code,
      parentId: updated.parentId,
      parentName: updated.parent?.name || null,
      isActive: updated.isActive,
      productCount: updated._count.products,
      createdAt: updated.createdAt.toISOString(),
      updatedAt: updated.updatedAt.toISOString(),
    };
  }

  /**
   * Delete category with reference protection
   */
  async delete(tenantId: string, companyId: string, userId: string, id: string): Promise<{ success: boolean; message: string }> {
    await this.assertModuleActive(tenantId);
    const category = await this.prisma.productCategory.findFirst({
      where: { id, tenantId, companyId },
      include: {
        _count: { select: { products: true, children: true } },
      },
    });

    if (!category) {
      throw new NotFoundException('Kategori produk tidak ditemukan.');
    }

    if (category._count.products > 0) {
      throw new BadRequestException(
        `Kategori "${category.name}" tidak dapat dihapus karena masih digunakan oleh ${category._count.products} produk. Ubah kategori produk terlebih dahulu.`,
      );
    }

    if (category._count.children > 0) {
      throw new BadRequestException(
        `Kategori "${category.name}" memiliki ${category._count.children} sub-kategori. Hapus atau pindahkan sub-kategori terlebih dahulu.`,
      );
    }

    await this.prisma.productCategory.delete({ where: { id } });

    await this.audit.log({
      tenantId,
      companyId,
      userId,
      action: 'PRODUCT_CATEGORY_DELETED',
      entity: 'ProductCategory',
      entityId: id,
      payload: { name: category.name, code: category.code },
    });

    return {
      success: true,
      message: `Kategori "${category.name}" berhasil dihapus.`,
    };
  }
}
