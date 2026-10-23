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
      include: { stockLocation: { select: { code: true } }, _count: { select: { locations: true } } },
      orderBy: { code: 'asc' },
    });
    return rows.map((w) => this.toWarehouseDto(w));
  }

  async getWarehouse(tenantId: string, companyId: string, id: string): Promise<WarehouseDto> {
    const w = await this.prisma.warehouse.findFirst({
      where: { id, tenantId, companyId },
      include: { stockLocation: { select: { code: true } }, _count: { select: { locations: true } } },
    });
    if (!w) throw new NotFoundException('Gudang tidak ditemukan');
    return this.toWarehouseDto(w);
  }

  async createWarehouse(tenantId: string, companyId: string, userId: string | null, dto: CreateWarehouseDto): Promise<WarehouseDto> {
    const code = dto.code.trim().toUpperCase();
    const stockCode = `${code}/STOCK`;

    const clash = await this.prisma.stockLocation.findFirst({ where: { companyId, code: stockCode } });
    if (clash) throw new ConflictException(`Kode lokasi "${stockCode}" sudah digunakan di perusahaan ini`);

    // Outside the transaction: a unique-key race here must not abort warehouse creation
    await this.ensureVirtualLocations(this.prisma, tenantId, companyId);

    let id: string;
    try {
      id = await this.prisma.$transaction(async (tx) => {
        const warehouse = await tx.warehouse.create({
          data: { tenantId, companyId, name: dto.name.trim(), code, address: dto.address?.trim() || null },
        });
        const stock = await tx.stockLocation.create({
          data: { tenantId, companyId, warehouseId: warehouse.id, name: 'Stok', code: stockCode, type: 'INTERNAL' },
        });
        await tx.warehouse.update({ where: { id: warehouse.id }, data: { stockLocationId: stock.id } });
        return warehouse.id;
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new ConflictException(`Kode gudang "${code}" sudah digunakan di perusahaan ini`);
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
    if (!existing) throw new NotFoundException('Gudang tidak ditemukan');

    if (dto.isActive === false && existing.isActive) {
      const locations = await this.prisma.stockLocation.findMany({ where: { companyId, warehouseId: id }, select: { id: true } });
      await this.assertLocationsCanBeArchived(companyId, locations.map((l) => l.id), `Gudang "${existing.code}"`);
    }

    await this.prisma.warehouse.update({
      where: { id },
      data: {
        name: dto.name?.trim(),
        address: dto.address !== undefined ? dto.address?.trim() || null : undefined,
        isActive: dto.isActive,
      },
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
    if (!l) throw new NotFoundException('Lokasi stok tidak ditemukan');
    return this.toLocationDto(l);
  }

  async createLocation(tenantId: string, companyId: string, userId: string | null, dto: CreateStockLocationDto): Promise<StockLocationDto> {
    if (!OWNED_LOCATION_TYPES.includes(dto.type)) {
      throw new BadRequestException('Lokasi virtual (pemasok, pelanggan, penyesuaian) dikelola otomatis oleh sistem');
    }

    let warehouse: { id: string; code: string } | null = null;
    if (dto.warehouseId) {
      warehouse = await this.prisma.warehouse.findFirst({
        where: { id: dto.warehouseId, tenantId, companyId, isActive: true },
        select: { id: true, code: true },
      });
      if (!warehouse) throw new BadRequestException('Gudang tidak ditemukan atau tidak aktif di perusahaan ini');
    }
    if (dto.type === 'INTERNAL' && !warehouse) {
      throw new BadRequestException('Lokasi internal wajib terhubung ke sebuah gudang');
    }

    let parent: StockLocation | null = null;
    if (dto.parentId) {
      parent = await this.prisma.stockLocation.findFirst({ where: { id: dto.parentId, tenantId, companyId } });
      this.assertValidParent(parent, warehouse?.id ?? null);
    }

    const prefix = parent?.code ?? warehouse?.code ?? 'TRANSIT';
    const code = `${prefix}/${dto.code.trim().toUpperCase()}`;
    if (code.length > 60) throw new BadRequestException('Kode lokasi lengkap melebihi 60 karakter');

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
        },
      });
      await this.audit.log({
        tenantId, companyId, userId, action: 'inventory.location.created', entity: 'StockLocation', entityId: created.id,
        payload: { code, type: dto.type },
      });
      return this.getLocation(tenantId, companyId, created.id);
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new ConflictException(`Kode lokasi "${code}" sudah digunakan di perusahaan ini`);
      }
      throw err;
    }
  }

  async updateLocation(tenantId: string, companyId: string, userId: string | null, id: string, dto: UpdateStockLocationDto): Promise<StockLocationDto> {
    const existing = await this.prisma.stockLocation.findFirst({ where: { id, tenantId, companyId } });
    if (!existing) throw new NotFoundException('Lokasi stok tidak ditemukan');
    if (existing.isSystem) throw new BadRequestException('Lokasi sistem tidak dapat diubah');

    if (dto.parentId !== undefined && dto.parentId !== existing.parentId) {
      if (dto.parentId) {
        if (dto.parentId === id) throw new BadRequestException('Lokasi tidak dapat menjadi induk bagi dirinya sendiri');
        const parent = await this.prisma.stockLocation.findFirst({ where: { id: dto.parentId, tenantId, companyId } });
        this.assertValidParent(parent, existing.warehouseId);
        await this.assertNoCycle(companyId, id, dto.parentId);
      }
    }

    if (dto.isActive === false && existing.isActive) {
      const isDefault = await this.prisma.warehouse.findFirst({ where: { stockLocationId: id } });
      if (isDefault) throw new BadRequestException('Lokasi stok utama gudang tidak dapat diarsipkan');
      const activeChildren = await this.prisma.stockLocation.count({ where: { parentId: id, isActive: true } });
      if (activeChildren > 0) throw new BadRequestException('Arsipkan sub-lokasi terlebih dahulu');
      await this.assertLocationsCanBeArchived(companyId, [id], `Lokasi "${existing.code}"`);
    }

    await this.prisma.stockLocation.update({
      where: { id },
      data: { name: dto.name?.trim(), parentId: dto.parentId, isActive: dto.isActive },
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
  async ensureVirtualLocations(db: Db, tenantId: string, companyId: string): Promise<Record<'SUPPLIER' | 'CUSTOMER' | 'INVENTORY_ADJUSTMENT', string>> {
    const ids = {} as Record<'SUPPLIER' | 'CUSTOMER' | 'INVENTORY_ADJUSTMENT', string>;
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
    requested: { sourceLocationId?: string; destinationLocationId?: string },
  ): Promise<OperationLocations> {
    const virtual = await this.ensureVirtualLocations(db, tenantId, companyId);

    let source: string | undefined;
    let destination: string | undefined;
    switch (type) {
      case 'RECEIPT':
        source = virtual.SUPPLIER;
        destination = requested.destinationLocationId ?? (await this.defaultStockLocationId(db, companyId));
        break;
      case 'DELIVERY':
        source = requested.sourceLocationId ?? (await this.defaultStockLocationId(db, companyId));
        destination = virtual.CUSTOMER;
        break;
      case 'INTERNAL_TRANSFER':
        source = requested.sourceLocationId;
        destination = requested.destinationLocationId;
        break;
      case 'ADJUSTMENT':
        source = virtual.INVENTORY_ADJUSTMENT;
        destination = requested.destinationLocationId ?? (await this.defaultStockLocationId(db, companyId));
        break;
    }

    if (!source || !destination) {
      throw new BadRequestException(
        type === 'INTERNAL_TRANSFER'
          ? 'Lokasi asal dan lokasi tujuan wajib dipilih'
          : 'Belum ada gudang aktif. Buat gudang terlebih dahulu di Inventory › Warehouses.',
      );
    }
    if (source === destination) throw new BadRequestException('Lokasi asal dan tujuan tidak boleh sama');

    const locations = await db.stockLocation.findMany({
      where: { id: { in: [source, destination] }, tenantId, companyId, isActive: true },
    });
    const src = locations.find((l) => l.id === source);
    const dst = locations.find((l) => l.id === destination);
    if (!src || !dst) throw new BadRequestException('Lokasi tidak ditemukan, tidak aktif, atau milik perusahaan lain');

    const owned = (t: StockLocationType) => OWNED_LOCATION_TYPES.includes(t);
    const rules: Record<StockOperationType, boolean> = {
      RECEIPT: src.type === 'SUPPLIER' && owned(dst.type),
      DELIVERY: owned(src.type) && dst.type === 'CUSTOMER',
      INTERNAL_TRANSFER: owned(src.type) && owned(dst.type),
      ADJUSTMENT: src.type === 'INVENTORY_ADJUSTMENT' && owned(dst.type),
    };
    if (!rules[type]) throw new BadRequestException('Kombinasi lokasi tidak sesuai dengan tipe operasi');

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
      throw new BadRequestException('Lokasi induk tidak ditemukan atau tidak aktif di perusahaan ini');
    }
    if (parent.isSystem || !OWNED_LOCATION_TYPES.includes(parent.type)) {
      throw new BadRequestException('Lokasi virtual tidak dapat menjadi induk');
    }
    if (parent.warehouseId !== warehouseId) {
      throw new BadRequestException('Lokasi induk harus berada di gudang yang sama');
    }
  }

  private async assertNoCycle(companyId: string, locationId: string, newParentId: string): Promise<void> {
    let cursor: string | null = newParentId;
    const visited = new Set<string>();
    while (cursor) {
      if (cursor === locationId) {
        throw new BadRequestException('Hierarki sirkular terdeteksi: lokasi induk merupakan turunan dari lokasi ini');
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
      throw new BadRequestException(`${label} masih memiliki stok atau reservasi aktif. Pindahkan atau sesuaikan stok terlebih dahulu.`);
    }
    const openOps = await this.prisma.stockOperation.count({
      where: {
        companyId,
        status: { in: ['DRAFT', 'READY'] },
        OR: [{ sourceLocationId: { in: locationIds } }, { destinationLocationId: { in: locationIds } }],
      },
    });
    if (openOps > 0) {
      throw new BadRequestException(`${label} masih digunakan oleh ${openOps} operasi stok yang belum selesai`);
    }
  }

  private toWarehouseDto(w: {
    id: string; name: string; code: string; address: string | null; isActive: boolean; stockLocationId: string | null;
    createdAt: Date; updatedAt: Date; stockLocation: { code: string } | null; _count: { locations: number };
  }): WarehouseDto {
    return {
      id: w.id,
      name: w.name,
      code: w.code,
      address: w.address,
      isActive: w.isActive,
      stockLocationId: w.stockLocationId,
      stockLocationCode: w.stockLocation?.code ?? null,
      locationCount: w._count.locations,
      createdAt: w.createdAt.toISOString(),
      updatedAt: w.updatedAt.toISOString(),
    };
  }

  private toLocationDto(l: Prisma.StockLocationGetPayload<{ include: typeof locationInclude }>): StockLocationDto {
    return {
      id: l.id,
      warehouseId: l.warehouseId,
      warehouseCode: l.warehouse?.code ?? null,
      parentId: l.parentId,
      parentCode: l.parent?.code ?? null,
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
