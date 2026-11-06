import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, StockLocationType, StockOperationType } from '@prisma/client';
import type { OperationTypeConfigDto } from '@nusa-erp/core-manifest';
import { PrismaService } from '../../core/prisma/prisma.service';
import { AuditService } from '../../core/audit/audit.service';
import { WarehousesService } from './warehouses.service';
import { OWNED_LOCATION_TYPES } from './inventory.constants';
import {
  CreateOperationTypeConfigDto,
  QueryOperationTypesDto,
  UpdateOperationTypeConfigDto,
} from './dto/inventory.dto';

type Db = Prisma.TransactionClient | PrismaService;

const configInclude = {
  warehouse: { select: { name: true, code: true } },
  defaultSourceLocation: { select: { code: true, name: true } },
  defaultDestinationLocation: { select: { code: true, name: true } },
} satisfies Prisma.OperationTypeConfigInclude;

type OperationTypeRow = Prisma.OperationTypeConfigGetPayload<{ include: typeof configInclude }>;

@Injectable()
export class OperationTypesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly warehouses: WarehousesService,
  ) {}

  /**
   * Idempotently seed default operation types (Receipts, Delivery Orders,
   * Internal Transfers per warehouse + company-wide Inventory Adjustments)
   * matching Odoo 19's `stock.warehouse._create_or_update_sequences_and_picking_types`.
   */
  async ensureDefaults(tenantId: string, companyId: string): Promise<void> {
    const virtual = await this.warehouses.ensureVirtualLocations(this.prisma, tenantId, companyId);
    const [whList, existing] = await Promise.all([
      this.prisma.warehouse.findMany({
        where: { tenantId, companyId, isActive: true },
        select: { id: true, name: true, code: true, stockLocationId: true },
        orderBy: { code: 'asc' },
      }),
      this.prisma.operationTypeConfig.findMany({
        where: { tenantId, companyId },
        select: { warehouseId: true, type: true, sequencePrefix: true },
      }),
    ]);

    const hasType = (warehouseId: string | null, type: StockOperationType) =>
      existing.some((e) => e.warehouseId === warehouseId && e.type === type);
    const usedPrefixes = new Set(existing.map((e) => e.sequencePrefix.toUpperCase()));

    const uniquePrefix = (desired: string): string => {
      const base = desired.toUpperCase().slice(0, 20);
      if (!usedPrefixes.has(base)) {
        usedPrefixes.add(base);
        return base;
      }
      let n = 2;
      while (usedPrefixes.has(`${base}-${n}`)) n++;
      const candidate = `${base}-${n}`.slice(0, 20);
      usedPrefixes.add(candidate);
      return candidate;
    };

    const toCreate: Prisma.OperationTypeConfigCreateManyInput[] = [];

    whList.forEach((wh, idx) => {
      const baseSeq = (idx + 1) * 10;
      if (!hasType(wh.id, 'RECEIPT')) {
        toCreate.push({
          tenantId,
          companyId,
          warehouseId: wh.id,
          type: 'RECEIPT',
          name: 'Receipts',
          sequencePrefix: uniquePrefix(`${wh.code}/IN`),
          defaultSourceLocationId: virtual.SUPPLIER,
          defaultDestinationLocationId: wh.stockLocationId,
          sequence: baseSeq + 1,
        });
      }
      if (!hasType(wh.id, 'DELIVERY')) {
        toCreate.push({
          tenantId,
          companyId,
          warehouseId: wh.id,
          type: 'DELIVERY',
          name: 'Delivery Orders',
          sequencePrefix: uniquePrefix(`${wh.code}/OUT`),
          defaultSourceLocationId: wh.stockLocationId,
          defaultDestinationLocationId: virtual.CUSTOMER,
          sequence: baseSeq + 2,
        });
      }
      if (!hasType(wh.id, 'INTERNAL_TRANSFER')) {
        toCreate.push({
          tenantId,
          companyId,
          warehouseId: wh.id,
          type: 'INTERNAL_TRANSFER',
          name: 'Internal Transfers',
          sequencePrefix: uniquePrefix(`${wh.code}/INT`),
          defaultSourceLocationId: wh.stockLocationId,
          defaultDestinationLocationId: wh.stockLocationId,
          sequence: baseSeq + 3,
        });
      }
    });

    const firstStockLocationId = whList[0]?.stockLocationId ?? null;
    if (!existing.some((e) => e.type === 'ADJUSTMENT')) {
      toCreate.push({
        tenantId,
        companyId,
        warehouseId: null,
        type: 'ADJUSTMENT',
        name: 'Inventory Adjustments',
        sequencePrefix: uniquePrefix('INV/ADJ'),
        defaultSourceLocationId: virtual.INVENTORY_ADJUSTMENT,
        defaultDestinationLocationId: firstStockLocationId,
        sequence: 90,
      });
    }

    if (toCreate.length > 0) {
      await this.prisma.operationTypeConfig.createMany({
        data: toCreate,
        skipDuplicates: true,
      });
    }
  }

  async list(
    tenantId: string,
    companyId: string,
    q: QueryOperationTypesDto = {},
  ): Promise<OperationTypeConfigDto[]> {
    await this.ensureDefaults(tenantId, companyId);
    const searchFilter = q.search?.trim()
      ? {
          OR: [
            { name: { contains: q.search.trim(), mode: Prisma.QueryMode.insensitive } },
            { sequencePrefix: { contains: q.search.trim(), mode: Prisma.QueryMode.insensitive } },
          ],
        }
      : {};

    const rows = await this.prisma.operationTypeConfig.findMany({
      where: {
        tenantId,
        companyId,
        ...(q.warehouseId
          ? {
              OR: [{ warehouseId: q.warehouseId }, { warehouseId: null }],
            }
          : {}),
        ...(q.type ? { type: q.type } : {}),
        ...(q.includeInactive ? {} : { isActive: true }),
        ...searchFilter,
      },
      include: configInclude,
      orderBy: [{ sequence: 'asc' }, { sequencePrefix: 'asc' }],
    });
    return rows.map((r) => this.toDto(r));
  }

  async get(tenantId: string, companyId: string, id: string): Promise<OperationTypeConfigDto> {
    const row = await this.prisma.operationTypeConfig.findFirst({
      where: { id, tenantId, companyId },
      include: configInclude,
    });
    if (!row) throw new NotFoundException('Operation type not found');
    return this.toDto(row);
  }

  async create(
    tenantId: string,
    companyId: string,
    userId: string | null,
    dto: CreateOperationTypeConfigDto,
  ): Promise<OperationTypeConfigDto> {
    const sequencePrefix = dto.sequencePrefix.trim().toUpperCase();
    await this.validateWarehouse(tenantId, companyId, dto.warehouseId ?? null);
    await this.validateLocationsForType(
      tenantId,
      companyId,
      dto.type,
      dto.defaultSourceLocationId ?? null,
      dto.defaultDestinationLocationId ?? null,
    );

    let createdId: string;
    try {
      const created = await this.prisma.operationTypeConfig.create({
        data: {
          tenantId,
          companyId,
          warehouseId: dto.warehouseId ?? null,
          type: dto.type,
          name: dto.name.trim(),
          sequencePrefix,
          defaultSourceLocationId: dto.defaultSourceLocationId ?? null,
          defaultDestinationLocationId: dto.defaultDestinationLocationId ?? null,
          createBackorder: dto.createBackorder ?? 'ASK',
          reservationMethod: dto.reservationMethod ?? 'AT_CONFIRM',
          reservationDaysBefore: dto.reservationDaysBefore ?? 0,
          useCreateLots: dto.useCreateLots ?? true,
          useExistingLots: dto.useExistingLots ?? true,
          showOnDashboard: dto.showOnDashboard ?? true,
          sequence: dto.sequence ?? 10,
          isActive: dto.isActive ?? true,
        },
        select: { id: true },
      });
      createdId = created.id;
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new ConflictException(`The sequence prefix "${sequencePrefix}" is already used by another operation type`);
      }
      throw err;
    }

    await this.audit.log({
      tenantId,
      companyId,
      userId,
      action: 'inventory.operation_type.created',
      entity: 'OperationTypeConfig',
      entityId: createdId,
      payload: { name: dto.name.trim(), sequencePrefix, type: dto.type },
    });
    return this.get(tenantId, companyId, createdId);
  }

  async update(
    tenantId: string,
    companyId: string,
    userId: string | null,
    id: string,
    dto: UpdateOperationTypeConfigDto,
  ): Promise<OperationTypeConfigDto> {
    const existing = await this.prisma.operationTypeConfig.findFirst({
      where: { id, tenantId, companyId },
    });
    if (!existing) throw new NotFoundException('Operation type not found');

    const nextSourceId =
      dto.defaultSourceLocationId !== undefined ? dto.defaultSourceLocationId : existing.defaultSourceLocationId;
    const nextDestId =
      dto.defaultDestinationLocationId !== undefined
        ? dto.defaultDestinationLocationId
        : existing.defaultDestinationLocationId;

    await this.validateLocationsForType(tenantId, companyId, existing.type, nextSourceId, nextDestId);

    const sequencePrefix = dto.sequencePrefix !== undefined ? dto.sequencePrefix.trim().toUpperCase() : undefined;

    try {
      await this.prisma.operationTypeConfig.update({
        where: { id },
        data: {
          name: dto.name?.trim(),
          sequencePrefix,
          defaultSourceLocationId: dto.defaultSourceLocationId,
          defaultDestinationLocationId: dto.defaultDestinationLocationId,
          createBackorder: dto.createBackorder,
          reservationMethod: dto.reservationMethod,
          reservationDaysBefore: dto.reservationDaysBefore,
          useCreateLots: dto.useCreateLots,
          useExistingLots: dto.useExistingLots,
          showOnDashboard: dto.showOnDashboard,
          isActive: dto.isActive,
          sequence: dto.sequence,
        },
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new ConflictException(`The sequence prefix "${sequencePrefix}" is already used by another operation type`);
      }
      throw err;
    }

    await this.audit.log({
      tenantId,
      companyId,
      userId,
      action: 'inventory.operation_type.updated',
      entity: 'OperationTypeConfig',
      entityId: id,
      payload: { ...dto },
    });
    return this.get(tenantId, companyId, id);
  }

  /**
   * Look up the active OperationTypeConfig for an operation's `(companyId, type, warehouseId)`.
   * Falls back to a company-wide config (`warehouseId: null`) when no warehouse-specific config matches.
   */
  async findForOperation(
    db: Db,
    companyId: string,
    type: StockOperationType,
    warehouseId?: string | null,
  ) {
    if (warehouseId) {
      const scoped = await db.operationTypeConfig.findFirst({
        where: { companyId, type, warehouseId, isActive: true },
        orderBy: { sequence: 'asc' },
      });
      if (scoped) return scoped;
    }
    return db.operationTypeConfig.findFirst({
      where: { companyId, type, isActive: true },
      orderBy: [{ sequence: 'asc' }, { createdAt: 'asc' }],
    });
  }

  private async validateWarehouse(tenantId: string, companyId: string, warehouseId: string | null) {
    if (!warehouseId) return;
    const wh = await this.prisma.warehouse.findFirst({
      where: { id: warehouseId, tenantId, companyId },
      select: { id: true },
    });
    if (!wh) throw new BadRequestException('Warehouse not found in this company');
  }

  private async validateLocationsForType(
    tenantId: string,
    companyId: string,
    type: StockOperationType,
    sourceLocationId: string | null,
    destinationLocationId: string | null,
  ) {
    const owned = (t: StockLocationType) => OWNED_LOCATION_TYPES.includes(t);

    if (sourceLocationId) {
      const src = await this.prisma.stockLocation.findFirst({
        where: { id: sourceLocationId, tenantId, companyId, isActive: true },
      });
      if (!src) throw new BadRequestException('Default source location not found or inactive');
      const validSrc: Record<StockOperationType, boolean> = {
        RECEIPT: src.type === 'SUPPLIER' || src.type === 'CUSTOMER',
        DELIVERY: owned(src.type),
        INTERNAL_TRANSFER: owned(src.type),
        ADJUSTMENT: src.type === 'INVENTORY_ADJUSTMENT',
        PRODUCTION: false,
      };
      if (!validSrc[type]) {
        throw new BadRequestException(`Default source location "${src.code}" is not valid for ${type}`);
      }
    }

    if (destinationLocationId) {
      const dst = await this.prisma.stockLocation.findFirst({
        where: { id: destinationLocationId, tenantId, companyId, isActive: true },
      });
      if (!dst) throw new BadRequestException('Default destination location not found or inactive');
      const validDst: Record<StockOperationType, boolean> = {
        RECEIPT: owned(dst.type),
        DELIVERY: dst.type === 'CUSTOMER' || dst.type === 'SUPPLIER',
        INTERNAL_TRANSFER: owned(dst.type),
        ADJUSTMENT: owned(dst.type),
        PRODUCTION: false,
      };
      if (!validDst[type]) {
        throw new BadRequestException(`Default destination location "${dst.code}" is not valid for ${type}`);
      }
    }
  }

  private toDto(row: OperationTypeRow): OperationTypeConfigDto {
    return {
      id: row.id,
      warehouseId: row.warehouseId,
      warehouseName: row.warehouse?.name ?? null,
      warehouseCode: row.warehouse?.code ?? null,
      type: row.type,
      name: row.name,
      sequencePrefix: row.sequencePrefix,
      defaultSourceLocationId: row.defaultSourceLocationId,
      defaultSourceLocationCode: row.defaultSourceLocation?.code ?? null,
      defaultSourceLocationName: row.defaultSourceLocation?.name ?? null,
      defaultDestinationLocationId: row.defaultDestinationLocationId,
      defaultDestinationLocationCode: row.defaultDestinationLocation?.code ?? null,
      defaultDestinationLocationName: row.defaultDestinationLocation?.name ?? null,
      createBackorder: row.createBackorder,
      reservationMethod: row.reservationMethod,
      reservationDaysBefore: row.reservationDaysBefore,
      useCreateLots: row.useCreateLots,
      useExistingLots: row.useExistingLots,
      showOnDashboard: row.showOnDashboard,
      isActive: row.isActive,
      sequence: row.sequence,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }
}

