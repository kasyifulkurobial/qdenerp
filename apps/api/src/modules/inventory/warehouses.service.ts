import {
  Injectable,
  BadRequestException,
  NotFoundException,
  ConflictException,
} from '@nestjs/common';
import { Prisma, StockLocation, StockLocationType, StockOperationType } from '@prisma/client';
import type { StockLocationDto, WarehouseDto } from '@nusa-erp/core-manifest';
import { PrismaService } from '../../core/prisma/prisma.service';
import { AuditService } from '../../core/audit/audit.service';
import { StockLedgerRepository } from './stock-ledger.repository';
import { OWNED_LOCATION_TYPES, VIRTUAL_LOCATIONS } from './inventory.constants';
import {
  CreateStockLocationDto,
  CreateWarehouseDto,
  QueryLocationsDto,
  UpdateStockLocationDto,
  UpdateWarehouseDto,
} from './dto/inventory.dto';

type Db = Prisma.TransactionClient | PrismaService;

export interface OperationLocations {
  sourceLocationId: string;
  destinationLocationId: string;
  warehouseId: string | null;
}

const locationInclude = {
  warehouse: { select: { code: true } },
  parent: { select: { code: true } },
} satisfies Prisma.StockLocationInclude;

/** One owned location per subcontractor (Odoo's per-partner subcontractor location), named after the vendor. */
export const SUBCONTRACT_LOCATION_PREFIX = 'SUBCON/';
export const subcontractLocationCode = (partnerId: string) => `${SUBCONTRACT_LOCATION_PREFIX}${partnerId.slice(0, 8).toUpperCase()}`;

@Injectable()
export class WarehousesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly ledger: StockLedgerRepository,
  ) {}

  // -------------------------------------------------------------
  // WAREHOUSES
  // -------------------------------------------------------------

  async listWarehouses(tenantId: string, companyId: string, includeInactive = false): Promise<WarehouseDto[]> {
    const rows = await this.prisma.warehouse.findMany({
      where: { tenantId, companyId, ...(includeInactive ? {} : { isActive: true }) },
      include: {
        stockLocation: { select: { code: true } },
        inputLocation: { select: { code: true } },
        qualityLocation: { select: { code: true } },
        packingLocation: { select: { code: true } },
        outputLocation: { select: { code: true } },
        _count: { select: { locations: true } },
      },
      orderBy: { code: 'asc' },
    });
    return rows.map((w) => this.toWarehouseDto(w));
  }

  async getWarehouse(tenantId: string, companyId: string, id: string): Promise<WarehouseDto> {
    const w = await this.prisma.warehouse.findFirst({
      where: { id, tenantId, companyId },
      include: {
        stockLocation: { select: { code: true } },
        inputLocation: { select: { code: true } },
        qualityLocation: { select: { code: true } },
        packingLocation: { select: { code: true } },
        outputLocation: { select: { code: true } },
        _count: { select: { locations: true } },
      },
    });
    if (!w) throw new NotFoundException('Warehouse not found');
    return this.toWarehouseDto(w);
  }

  async createWarehouse(tenantId: string, companyId: string, userId: string | null, dto: CreateWarehouseDto): Promise<WarehouseDto> {
    const code = dto.code.trim().toUpperCase();
    const stockCode = `${code}/STOCK`;

    const clash = await this.prisma.stockLocation.findFirst({ where: { companyId, code: stockCode } });
    if (clash) throw new ConflictException(`The location code "${stockCode}" is already used in this company`);

    // Outside the transaction: a unique-key race here must not abort warehouse creation
    await this.ensureVirtualLocations(this.prisma, tenantId, companyId);

    let id: string;
    try {
      id = await this.prisma.$transaction(async (tx) => {
        const warehouse = await tx.warehouse.create({
          data: {
            tenantId,
            companyId,
            name: dto.name.trim(),
            code,
            address: dto.address?.trim() || null,
            receptionSteps: dto.receptionSteps || 'one_step',
            deliverySteps: dto.deliverySteps || 'ship_only',
          },
        });
        const stock = await tx.stockLocation.create({
          data: { tenantId, companyId, warehouseId: warehouse.id, name: 'Stok', code: stockCode, type: 'INTERNAL' },
        });
        const routingLocs = await this.syncWarehouseRoutingLocations(
          tx,
          tenantId,
          companyId,
          warehouse.id,
          code,
          dto.receptionSteps,
          dto.deliverySteps,
        );
        await tx.warehouse.update({
          where: { id: warehouse.id },
          data: {
            stockLocationId: stock.id,
            ...routingLocs,
          },
        });
        return warehouse.id;
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new ConflictException(`The warehouse code "${code}" is already used in this company`);
      }
      throw err;
    }

    await this.audit.log({
      tenantId, companyId, userId, action: 'inventory.warehouse.created', entity: 'Warehouse', entityId: id,
      payload: { code, name: dto.name.trim() },
    });
    return this.getWarehouse(tenantId, companyId, id);
  }

  async updateWarehouse(tenantId: string, companyId: string, userId: string | null, id: string, dto: UpdateWarehouseDto): Promise<WarehouseDto> {
    const existing = await this.prisma.warehouse.findFirst({ where: { id, tenantId, companyId } });
    if (!existing) throw new NotFoundException('Warehouse not found');

    if (dto.isActive === false && existing.isActive) {
      const locations = await this.prisma.stockLocation.findMany({ where: { companyId, warehouseId: id }, select: { id: true } });
      await this.assertLocationsCanBeArchived(companyId, locations.map((l) => l.id), `Warehouse "${existing.code}"`);
    }

    await this.prisma.$transaction(async (tx) => {
      const routingLocs = await this.syncWarehouseRoutingLocations(
        tx,
        tenantId,
        companyId,
        id,
        existing.code,
        dto.receptionSteps,
        dto.deliverySteps,
      );
      await tx.warehouse.update({
        where: { id },
        data: {
          name: dto.name?.trim(),
          address: dto.address !== undefined ? dto.address?.trim() || null : undefined,
          isActive: dto.isActive,
          receptionSteps: dto.receptionSteps,
          deliverySteps: dto.deliverySteps,
          ...routingLocs,
        },
      });
    });
    await this.audit.log({
      tenantId, companyId, userId, action: 'inventory.warehouse.updated', entity: 'Warehouse', entityId: id,
      payload: { ...dto },
    });
    return this.getWarehouse(tenantId, companyId, id);
  }

  // -------------------------------------------------------------
  // LOCATIONS
  // -------------------------------------------------------------

  async listLocations(tenantId: string, companyId: string, q: QueryLocationsDto): Promise<StockLocationDto[]> {
    await this.ensureVirtualLocations(this.prisma, tenantId, companyId);
    const rows = await this.prisma.stockLocation.findMany({
      where: {
        tenantId,
        companyId,
        ...(q.includeInactive ? {} : { isActive: true }),
        ...(q.type ? { type: q.type } : {}),
        ...(q.warehouseId ? { warehouseId: q.warehouseId } : {}),
        ...(q.search
          ? { OR: [{ name: { contains: q.search, mode: 'insensitive' } }, { code: { contains: q.search, mode: 'insensitive' } }] }
          : {}),
      },
      include: locationInclude,
      orderBy: [{ isSystem: 'asc' }, { code: 'asc' }],
    });
    return rows.map((l) => this.toLocationDto(l));
  }

  async getLocation(tenantId: string, companyId: string, id: string): Promise<StockLocationDto> {
    const l = await this.prisma.stockLocation.findFirst({ where: { id, tenantId, companyId }, include: locationInclude });
    if (!l) throw new NotFoundException('Stock location not found');
    return this.toLocationDto(l);
  }

  async createLocation(tenantId: string, companyId: string, userId: string | null, dto: CreateStockLocationDto): Promise<StockLocationDto> {
    if (!OWNED_LOCATION_TYPES.includes(dto.type)) {
      throw new BadRequestException('Virtual locations (vendor, customer, adjustment) are managed by the system');
    }

    let warehouse: { id: string; code: string } | null = null;
    if (dto.warehouseId) {
      warehouse = await this.prisma.warehouse.findFirst({
        where: { id: dto.warehouseId, tenantId, companyId, isActive: true },
        select: { id: true, code: true },
      });
      if (!warehouse) throw new BadRequestException('Warehouse not found or inactive in this company');
    }
    if (dto.type === 'INTERNAL' && !warehouse) {
      throw new BadRequestException('An internal location must belong to a warehouse');
    }

    let parent: StockLocation | null = null;
    if (dto.parentId) {
      parent = await this.prisma.stockLocation.findFirst({ where: { id: dto.parentId, tenantId, companyId } });
      this.assertValidParent(parent, warehouse?.id ?? null);
    }

    const prefix = parent?.code ?? warehouse?.code ?? 'TRANSIT';
    const code = `${prefix}/${dto.code.trim().toUpperCase()}`;
    if (code.length > 60) throw new BadRequestException('The full location code exceeds 60 characters');

    try {
      const created = await this.prisma.stockLocation.create({
        data: {
          tenantId,
          companyId,
          warehouseId: warehouse?.id ?? null,
          parentId: parent?.id ?? null,
          name: dto.name.trim(),
          code,
          type: dto.type,
          storageCategoryId: dto.type === 'INTERNAL' ? await this.checkedStorageCategory(tenantId, companyId, dto.storageCategoryId ?? null) : null,
        },
      });
      await this.audit.log({
        tenantId, companyId, userId, action: 'inventory.location.created', entity: 'StockLocation', entityId: created.id,
        payload: { code, type: dto.type },
      });
      return this.getLocation(tenantId, companyId, created.id);
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new ConflictException(`The location code "${code}" is already used in this company`);
      }
      throw err;
    }
  }

  async updateLocation(tenantId: string, companyId: string, userId: string | null, id: string, dto: UpdateStockLocationDto): Promise<StockLocationDto> {
    const existing = await this.prisma.stockLocation.findFirst({ where: { id, tenantId, companyId } });
    if (!existing) throw new NotFoundException('Stock location not found');
    if (existing.isSystem) throw new BadRequestException('System locations cannot be changed');

    if (dto.parentId !== undefined && dto.parentId !== existing.parentId) {
      if (dto.parentId) {
        if (dto.parentId === id) throw new BadRequestException('A location cannot be its own parent');
        const parent = await this.prisma.stockLocation.findFirst({ where: { id: dto.parentId, tenantId, companyId } });
        this.assertValidParent(parent, existing.warehouseId);
        await this.assertNoCycle(companyId, id, dto.parentId);
      }
    }

    if (dto.isActive === false && existing.isActive) {
      const isDefault = await this.prisma.warehouse.findFirst({ where: { stockLocationId: id } });
      if (isDefault) throw new BadRequestException('The main stock location of a warehouse cannot be archived');
      const activeChildren = await this.prisma.stockLocation.count({ where: { parentId: id, isActive: true } });
      if (activeChildren > 0) throw new BadRequestException('Archive the sub-locations first');
      await this.assertLocationsCanBeArchived(companyId, [id], `Location "${existing.code}"`);
    }

    await this.prisma.stockLocation.update({
      where: { id },
      data: {
        name: dto.name?.trim(),
        parentId: dto.parentId,
        isActive: dto.isActive,
        ...(dto.storageCategoryId !== undefined ? { storageCategoryId: existing.type === 'INTERNAL' ? await this.checkedStorageCategory(tenantId, companyId, dto.storageCategoryId) : null } : {}),
      },
    });
    await this.audit.log({
      tenantId, companyId, userId, action: 'inventory.location.updated', entity: 'StockLocation', entityId: id,
      payload: { ...dto },
    });
    return this.getLocation(tenantId, companyId, id);
  }

  // -------------------------------------------------------------
  // OPERATION SUPPORT
  // -------------------------------------------------------------

  /** Idempotently create the company's system counterpart locations. */
  async getOrCreateVirtualScrapLocation(db: Db, tenantId: string, companyId: string): Promise<string> {
    const code = 'VIRTUAL/SCRAP';
    let row = await db.stockLocation.findUnique({ where: { companyId_code: { companyId, code } }, select: { id: true } });
    if (!row) {
      try {
        row = await db.stockLocation.create({
          data: {
            tenantId,
            companyId,
            code,
            name: 'Barang Rusak / Scrap (Virtual)',
            type: 'INVENTORY_ADJUSTMENT',
            isSystem: true,
          },
          select: { id: true },
        });
      } catch (err) {
        if (!(err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002')) throw err;
        row = await db.stockLocation.findUniqueOrThrow({ where: { companyId_code: { companyId, code } }, select: { id: true } });
      }
    }
    return row.id;
  }

  /** Idempotently create the company's system counterpart locations. */
  /**
   * The company's Subcontracting location (Odoo mrp_subcontracting): an INTERNAL location, so components sent to a
   * subcontractor stay owned stock and can be counted there. Created on first use.
   */
  async ensureSubcontractLocation(db: Db, tenantId: string, companyId: string, partnerId: string): Promise<string> {
    const code = subcontractLocationCode(partnerId);
    const found = await db.stockLocation.findUnique({ where: { companyId_code: { companyId, code } }, select: { id: true } });
    if (found) return found.id;
    const vendor = await db.contact.findUnique({ where: { id: partnerId }, select: { name: true } });
    try {
      return (await db.stockLocation.create({ data: { tenantId, companyId, code, name: `Subcontracting / ${vendor?.name ?? 'Vendor'}`.slice(0, 120), type: 'INTERNAL', isSystem: true }, select: { id: true } })).id;
    } catch (err) {
      if (!(err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002')) throw err;
      return (await db.stockLocation.findUniqueOrThrow({ where: { companyId_code: { companyId, code } }, select: { id: true } })).id;
    }
  }

  /** The vendor's subcontracting location when it exists (nothing was ever sent to the vendor otherwise). */
  async findSubcontractLocation(db: Db, companyId: string, partnerId: string): Promise<string | null> {
    return (await db.stockLocation.findUnique({ where: { companyId_code: { companyId, code: subcontractLocationCode(partnerId) } }, select: { id: true } }))?.id ?? null;
  }

  async ensureVirtualLocations(db: Db, tenantId: string, companyId: string): Promise<Record<'SUPPLIER' | 'CUSTOMER' | 'INVENTORY_ADJUSTMENT' | 'PRODUCTION', string>> {
    const ids = {} as Record<'SUPPLIER' | 'CUSTOMER' | 'INVENTORY_ADJUSTMENT' | 'PRODUCTION', string>;
    for (const v of VIRTUAL_LOCATIONS) {
      let row = await db.stockLocation.findUnique({ where: { companyId_code: { companyId, code: v.code } }, select: { id: true } });
      if (!row) {
        try {
          row = await db.stockLocation.create({
            data: { tenantId, companyId, code: v.code, name: v.name, type: v.type, isSystem: true },
            select: { id: true },
          });
        } catch (err) {
          // A concurrent request created it first
          if (!(err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002')) throw err;
          row = await db.stockLocation.findUniqueOrThrow({ where: { companyId_code: { companyId, code: v.code } }, select: { id: true } });
        }
      }
      ids[v.type as keyof typeof ids] = row.id;
    }
    return ids;
  }

  /**
   * Resolve and validate the location pair for an operation type.
   * Client-supplied ids are only accepted when they belong to the company and match the type rules.
   */
  async resolveOperationLocations(
    db: Db,
    tenantId: string,
    companyId: string,
    type: StockOperationType,
    requested: { sourceLocationId?: string; destinationLocationId?: string; warehouseId?: string | null },
  ): Promise<OperationLocations> {
    const virtual = await this.ensureVirtualLocations(db, tenantId, companyId);

    let defaultWhStockLocId: string | undefined;
    if (requested.warehouseId) {
      const wh = await db.warehouse.findFirst({
        where: { id: requested.warehouseId, companyId, isActive: true },
        select: { stockLocationId: true },
      });
      if (wh?.stockLocationId) defaultWhStockLocId = wh.stockLocationId;
    }
    const defaultLoc = defaultWhStockLocId ?? (await this.defaultStockLocationId(db, companyId));

    const opConfig = await db.operationTypeConfig.findFirst({
      where: {
        companyId,
        type,
        isActive: true,
        ...(requested.warehouseId ? { warehouseId: requested.warehouseId } : {}),
      },
      orderBy: [{ sequence: 'asc' }],
    });

    let source: string | undefined;
    let destination: string | undefined;
    switch (type) {
      case 'RECEIPT':
        source = requested.sourceLocationId ?? opConfig?.defaultSourceLocationId ?? virtual.SUPPLIER;
        destination = requested.destinationLocationId ?? opConfig?.defaultDestinationLocationId ?? defaultLoc;
        break;
      case 'DELIVERY':
        source = requested.sourceLocationId ?? opConfig?.defaultSourceLocationId ?? defaultLoc;
        destination = requested.destinationLocationId ?? opConfig?.defaultDestinationLocationId ?? virtual.CUSTOMER;
        break;
      case 'INTERNAL_TRANSFER':
        source = (requested.sourceLocationId ?? opConfig?.defaultSourceLocationId) || undefined;
        destination = (requested.destinationLocationId ?? opConfig?.defaultDestinationLocationId) || undefined;
        break;
      case 'ADJUSTMENT':
        source = requested.sourceLocationId ?? opConfig?.defaultSourceLocationId ?? virtual.INVENTORY_ADJUSTMENT;
        destination = requested.destinationLocationId ?? opConfig?.defaultDestinationLocationId ?? defaultLoc;
        break;
    }

    if (!source || !destination) {
      throw new BadRequestException(
        type === 'INTERNAL_TRANSFER'
          ? 'Source and destination locations are required'
          : 'There is no active warehouse. Create one first in Inventory › Warehouses.',
      );
    }
    if (source === destination) throw new BadRequestException('Source and destination locations cannot be the same');

    const locations = await db.stockLocation.findMany({
      where: { id: { in: [source, destination] }, tenantId, companyId, isActive: true },
    });
    const src = locations.find((l) => l.id === source);
    const dst = locations.find((l) => l.id === destination);
    if (!src || !dst) throw new BadRequestException('Location not found, inactive, or owned by another company');

    const owned = (t: StockLocationType) => OWNED_LOCATION_TYPES.includes(t);
    const rules: Record<StockOperationType, boolean> = {
      RECEIPT: (src.type === 'SUPPLIER' || src.type === 'CUSTOMER') && owned(dst.type),
      DELIVERY: owned(src.type) && (dst.type === 'CUSTOMER' || dst.type === 'SUPPLIER'),
      INTERNAL_TRANSFER: owned(src.type) && owned(dst.type),
      ADJUSTMENT: src.type === 'INVENTORY_ADJUSTMENT' && owned(dst.type),
      PRODUCTION: false, // only the Manufacturing module posts these
    };
    if (!rules[type]) throw new BadRequestException('The location combination does not match the operation type');

    const internalSide = type === 'DELIVERY' || type === 'INTERNAL_TRANSFER' ? src : dst;
    return { sourceLocationId: src.id, destinationLocationId: dst.id, warehouseId: internalSide.warehouseId };
  }

  private async defaultStockLocationId(db: Db, companyId: string): Promise<string | undefined> {
    const warehouse = await db.warehouse.findFirst({
      where: { companyId, isActive: true, stockLocationId: { not: null }, stockLocation: { isActive: true } },
      orderBy: { createdAt: 'asc' },
      select: { stockLocationId: true },
    });
    return warehouse?.stockLocationId ?? undefined;
  }

  // -------------------------------------------------------------
  // HELPERS
  // -------------------------------------------------------------

  private assertValidParent(parent: StockLocation | null, warehouseId: string | null): asserts parent is StockLocation {
    if (!parent || !parent.isActive) {
      throw new BadRequestException('Parent location not found or inactive in this company');
    }
    if (parent.isSystem || !OWNED_LOCATION_TYPES.includes(parent.type)) {
      throw new BadRequestException('A virtual location cannot be a parent');
    }
    if (parent.warehouseId !== warehouseId) {
      throw new BadRequestException('The parent location must be in the same warehouse');
    }
  }

  private async assertNoCycle(companyId: string, locationId: string, newParentId: string): Promise<void> {
    let cursor: string | null = newParentId;
    const visited = new Set<string>();
    while (cursor) {
      if (cursor === locationId) {
        throw new BadRequestException('Circular hierarchy: the parent location is a descendant of this location');
      }
      if (visited.has(cursor)) break;
      visited.add(cursor);
      const next: { parentId: string | null } | null = await this.prisma.stockLocation.findFirst({
        where: { id: cursor, companyId },
        select: { parentId: true },
      });
      cursor = next?.parentId ?? null;
    }
  }

  private async assertLocationsCanBeArchived(companyId: string, locationIds: string[], label: string): Promise<void> {
    if (locationIds.length === 0) return;
    if (await this.ledger.hasStockOrReservations(this.prisma, companyId, locationIds)) {
      throw new BadRequestException(`${label} still has stock or active reservations. Move or adjust the stock first.`);
    }
    const openOps = await this.prisma.stockOperation.count({
      where: {
        companyId,
        status: { in: ['DRAFT', 'READY'] },
        OR: [{ sourceLocationId: { in: locationIds } }, { destinationLocationId: { in: locationIds } }],
      },
    });
    if (openOps > 0) {
      throw new BadRequestException(`${label} is still used by ${openOps} open stock operation(s)`);
    }
  }


  private async syncWarehouseRoutingLocations(
    tx: Prisma.TransactionClient,
    tenantId: string,
    companyId: string,
    warehouseId: string,
    code: string,
    receptionSteps?: string,
    deliverySteps?: string,
  ): Promise<{
    inputLocationId?: string | null;
    qualityLocationId?: string | null;
    packingLocationId?: string | null;
    outputLocationId?: string | null;
  }> {
    const updates: {
      inputLocationId?: string | null;
      qualityLocationId?: string | null;
      packingLocationId?: string | null;
      outputLocationId?: string | null;
    } = {};

    const ensureLoc = async (suffix: string, name: string): Promise<string> => {
      const locCode = `${code}/${suffix}`;
      const existing = await tx.stockLocation.findFirst({
        where: { companyId, code: locCode },
        select: { id: true },
      });
      if (existing) return existing.id;
      const created = await tx.stockLocation.create({
        data: {
          tenantId,
          companyId,
          warehouseId,
          name,
          code: locCode,
          type: 'INTERNAL',
        },
        select: { id: true },
      });
      return created.id;
    };

    // Reception multi-step routing
    if (receptionSteps === 'two_steps' || receptionSteps === 'three_steps') {
      updates.inputLocationId = await ensureLoc('INPUT', 'Input / Penerimaan');
    }
    if (receptionSteps === 'three_steps') {
      updates.qualityLocationId = await ensureLoc('QC', 'Quality Control');
    }

    // Delivery multi-step routing
    if (deliverySteps === 'pick_ship' || deliverySteps === 'pick_pack_ship') {
      updates.outputLocationId = await ensureLoc('OUTPUT', 'Output / Pengeluaran');
    }
    if (deliverySteps === 'pick_pack_ship') {
      updates.packingLocationId = await ensureLoc('PACK', 'Packing Zone');
    }

    return updates;
  }

  private toWarehouseDto(w: any): WarehouseDto {
    return {
      id: w.id,
      name: w.name,
      code: w.code,
      address: w.address,
      isActive: w.isActive,
      stockLocationId: w.stockLocationId,
      stockLocationCode: w.stockLocation?.code ?? null,
      receptionSteps: w.receptionSteps || 'one_step',
      deliverySteps: w.deliverySteps || 'ship_only',
      inputLocationId: w.inputLocationId ?? null,
      inputLocationCode: w.inputLocation?.code ?? null,
      qualityLocationId: w.qualityLocationId ?? null,
      qualityLocationCode: w.qualityLocation?.code ?? null,
      packingLocationId: w.packingLocationId ?? null,
      packingLocationCode: w.packingLocation?.code ?? null,
      outputLocationId: w.outputLocationId ?? null,
      outputLocationCode: w.outputLocation?.code ?? null,
      locationCount: w._count?.locations ?? 0,
      createdAt: w.createdAt instanceof Date ? w.createdAt.toISOString() : w.createdAt,
      updatedAt: w.updatedAt instanceof Date ? w.updatedAt.toISOString() : w.updatedAt,
    };
  }

  private async checkedStorageCategory(tenantId: string, companyId: string, id: string | null): Promise<string | null> {
    if (!id) return null;
    const found = await this.prisma.storageCategory.findFirst({ where: { id, tenantId, companyId, isActive: true }, select: { id: true } });
    if (!found) throw new BadRequestException('Storage category not found or archived');
    return found.id;
  }

  private toLocationDto(l: Prisma.StockLocationGetPayload<{ include: typeof locationInclude }>): StockLocationDto {
    return {
      id: l.id,
      warehouseId: l.warehouseId,
      warehouseCode: l.warehouse?.code ?? null,
      parentId: l.parentId,
      parentCode: l.parent?.code ?? null,
      storageCategoryId: l.storageCategoryId ?? null,
      name: l.name,
      code: l.code,
      type: l.type,
      isSystem: l.isSystem,
      isActive: l.isActive,
      createdAt: l.createdAt.toISOString(),
      updatedAt: l.updatedAt.toISOString(),
    };
  }
}
