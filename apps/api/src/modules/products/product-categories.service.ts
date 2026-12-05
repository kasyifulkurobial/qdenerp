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
import { CreateProductCategoryDto, UpdateProductCategoryDto } from './dto/category.dto';
import { ProductCategoryDto } from '@nusa-erp/core-manifest';
import { Prisma } from '@prisma/client';

@Injectable()
export class ProductCategoriesService {
  private readonly logger = new Logger(ProductCategoriesService.name);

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

  /** Compute full ancestor path ("Parent / Child / Leaf") and recursive descendant product counts. */
  private computeHierarchyMeta(
    categories: Array<{ id: string; name: string; parentId: string | null; _count: { products: number } }>,
  ): { completeNameById: Map<string, string>; totalCountById: Map<string, number> } {
    const byId = new Map(categories.map((c) => [c.id, c]));
    const childrenByParent = new Map<string, string[]>();
    for (const c of categories) {
      if (c.parentId) {
        const list = childrenByParent.get(c.parentId) ?? [];
        list.push(c.id);
        childrenByParent.set(c.parentId, list);
      }
    }

    const completeNameById = new Map<string, string>();
    for (const c of categories) {
      const parts = [c.name];
      let cur = c.parentId;
      const visited = new Set<string>([c.id]);
      while (cur && !visited.has(cur)) {
        visited.add(cur);
        const parent = byId.get(cur);
        if (!parent) break;
        parts.unshift(parent.name);
        cur = parent.parentId;
      }
      completeNameById.set(c.id, parts.join(' / '));
    }

    const totalCountById = new Map<string, number>();
    const sumSubtree = (id: string, seen: Set<string>): number => {
      if (totalCountById.has(id)) return totalCountById.get(id)!;
      if (seen.has(id)) return 0;
      seen.add(id);
      const node = byId.get(id);
      let total = node?._count.products ?? 0;
      for (const childId of childrenByParent.get(id) ?? []) {
        total += sumSubtree(childId, seen);
      }
      totalCountById.set(id, total);
      return total;
    };
    for (const c of categories) sumSubtree(c.id, new Set());

    return { completeNameById, totalCountById };
  }

  /**
   * List all categories for the active company, including hierarchical names and recursive product counts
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

    const { completeNameById, totalCountById } = this.computeHierarchyMeta(categories);

    return categories
      .map((c) => ({
        id: c.id,
        companyId: c.companyId,
        name: c.name,
        completeName: completeNameById.get(c.id) ?? c.name,
        code: c.code,
        parentId: c.parentId,
        parentName: c.parent?.name || null,
        costingMethod: c.costingMethod,
        valuationMode: c.valuationMode,
        isActive: c.isActive,
        productCount: totalCountById.get(c.id) ?? c._count.products,
        createdAt: c.createdAt.toISOString(),
        updatedAt: c.updatedAt.toISOString(),
      }))
      .sort((a, b) => (a.completeName ?? a.name).localeCompare(b.completeName ?? b.name));
  }

  /**
   * Find single category by ID
   */
  async findById(tenantId: string, companyId: string, id: string): Promise<ProductCategoryDto> {
    await this.assertModuleActive(tenantId);
    const all = await this.findAll(tenantId, companyId);
    const category = all.find((c) => c.id === id);

    if (!category) {
      throw new NotFoundException('Product category not found.');
    }

    return category;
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
      throw new BadRequestException('A category cannot be its own parent.');
    }

    const parent = await this.prisma.productCategory.findFirst({
      where: { id: parentCategoryId, tenantId, companyId },
    });

    if (!parent) {
      throw new BadRequestException('The parent category was not found in this company.');
    }

    // Traverse upwards to detect circular relationships (e.g. A -> B -> A)
    if (currentCategoryId) {
      let currentParentId: string | null = parent.parentId;
      const visited = new Set<string>([currentCategoryId, parentCategoryId]);

      while (currentParentId) {
        if (currentParentId === currentCategoryId) {
          throw new BadRequestException('Circular reference in the category hierarchy.');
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
      throw new BadRequestException(`A category named "${dto.name}" already exists in this company.`);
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
        costingMethod: dto.costingMethod || 'AVCO',
        valuationMode: dto.valuationMode || 'AUTOMATED',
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
      costingMethod: created.costingMethod,
      valuationMode: created.valuationMode,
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
      throw new NotFoundException('Product category not found.');
    }

    if (dto.name && dto.name !== existing.name) {
      const dup = await this.prisma.productCategory.findFirst({
        where: { companyId, name: dto.name, id: { not: id } },
      });
      if (dup) {
        throw new BadRequestException(`A category named "${dto.name}" already exists.`);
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
    if (dto.costingMethod !== undefined) updateData.costingMethod = dto.costingMethod;
    if (dto.valuationMode !== undefined) updateData.valuationMode = dto.valuationMode;

    // A new costing method changes what the stock of the category is worth: Inventory re-bases it in the same transaction
    const methodChanged = dto.costingMethod !== undefined && dto.costingMethod !== existing.costingMethod;
    const modeChanged = dto.valuationMode !== undefined && dto.valuationMode !== existing.valuationMode;
    const updated = await this.prisma.$transaction(async (tx) => {
      const row = await tx.productCategory.update({
        where: { id },
        data: updateData,
        include: {
          parent: { select: { id: true, name: true } },
          _count: { select: { products: true } },
        },
      });
      if (modeChanged) {
        await this.hooks.run('product-category.valuation-mode-changed', tx, { tenantId, companyId, categoryId: id, userId, previousValuationMode: existing.valuationMode });
      }
      if (methodChanged) {
        await this.hooks.run('product-category.cost-method-changed', tx, { tenantId, companyId, categoryId: id, userId, previousCostingMethod: existing.costingMethod });
      }
      return row;
    }, { timeout: 60000, maxWait: 10000 });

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
      costingMethod: updated.costingMethod,
      valuationMode: updated.valuationMode,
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
      throw new NotFoundException('Product category not found.');
    }

    if (category._count.products > 0) {
      throw new BadRequestException(
        `Category "${category.name}" cannot be deleted because ${category._count.products} product(s) still use it. Change their category first.`,
      );
    }

    if (category._count.children > 0) {
      throw new BadRequestException(
        `Category "${category.name}" has ${category._count.children} subcategories. Delete or move them first.`,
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
      message: `Category "${category.name}" deleted.`,
    };
  }
}
