import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type {
  LotExpirationStatus,
  LotLocationBreakdownDto,
  LotSerialDto,
  LotTraceabilityReportDto,
  LotTraceabilityRowDto,
  LotTraceEventDto,
  PaginatedResult,
} from '@nusa-erp/core-manifest';
import { PrismaService } from '../../core/prisma/prisma.service';
import { AuditService } from '../../core/audit/audit.service';
import type { InventoryActor } from './inventory-access';
import { CreateLotSerialDto, QueryLotsDto, UpdateLotSerialDto } from './dto/inventory.dto';

function computeExpirationStatus(expirationDate: Date | null, alertDate: Date | null, now: Date = new Date(), removalDate: Date | null = null): LotExpirationStatus {
  if (!expirationDate) return 'NO_EXPIRY';
  // Past its removal date a lot is not to be delivered any more: the same rule as FEFO (lot-fefo.service) and the expiry confirmation
  if (expirationDate.getTime() < now.getTime() || (removalDate && removalDate.getTime() <= now.getTime())) return 'EXPIRED';
  if (alertDate && alertDate.getTime() <= now.getTime()) return 'EXPIRING_SOON';
  const thirtyDays = 30 * 24 * 60 * 60 * 1000;
  if (expirationDate.getTime() - now.getTime() <= thirtyDays) return 'EXPIRING_SOON';
  return 'GOOD';
}

@Injectable()
export class LotsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async findAll(actor: InventoryActor, q: QueryLotsDto): Promise<PaginatedResult<LotSerialDto>> {
    const { tenantId, companyId } = actor;
    const page = q.page ?? 1;
    const limit = q.limit ?? 20;

    const where: Prisma.LotSerialWhereInput = {
      tenantId,
      companyId,
      ...(q.productId ? { productId: q.productId } : {}),
      ...(q.search
        ? {
            OR: [
              { lotNumber: { contains: q.search, mode: 'insensitive' } },
              { product: { name: { contains: q.search, mode: 'insensitive' } } },
              { product: { internalReference: { contains: q.search, mode: 'insensitive' } } },
            ],
          }
        : {}),
    };

    // The status filter belongs in the query: filtering a page afterwards leaves short pages and wrong totals
    const now = new Date();
    const inThirtyDays = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
    const notRemoved = { OR: [{ removalDate: null }, { removalDate: { gt: now } }] };
    if (q.expirationStatus === 'EXPIRED') {
      where.AND = [{ expirationDate: { not: null } }, { OR: [{ expirationDate: { lt: now } }, { removalDate: { lte: now } }] }];
    } else if (q.expirationStatus === 'NO_EXPIRY') {
      where.expirationDate = null;
    } else if (q.expirationStatus === 'EXPIRING_SOON') {
      // same rule as computeExpirationStatus: not expired, and within 30 days or past its alert date
      where.AND = [{ expirationDate: { gte: now } }, notRemoved, { OR: [{ expirationDate: { lte: inThirtyDays } }, { alertDate: { lte: now } }] }];
    } else if (q.expirationStatus === 'GOOD') {
      where.AND = [{ expirationDate: { gt: inThirtyDays } }, notRemoved, { OR: [{ alertDate: null }, { alertDate: { gt: now } }] }];
    }

    const [total, rows] = await Promise.all([
      this.prisma.lotSerial.count({ where }),
      this.prisma.lotSerial.findMany({
        where,
        include: {
          product: {
            select: {
              name: true,
              internalReference: true,
              baseUom: { select: { symbol: true } },
            },
          },
        },
        orderBy: [{ expirationDate: 'asc' }, { createdAt: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);

    if (rows.length === 0) {
      return { items: [], total, page, limit, totalPages: Math.max(1, Math.ceil(total / limit)) };
    }

    const lotIds = rows.map((r) => r.id);
    const balanceRows = await this.prisma.$queryRaw<Array<{ lotId: string; qty: Prisma.Decimal }>>`
      SELECT m."lotId",
        SUM(CASE WHEN d.type IN ('INTERNAL','TRANSIT') THEN m."baseQuantity" ELSE 0 END) -
        SUM(CASE WHEN s.type IN ('INTERNAL','TRANSIT') THEN m."baseQuantity" ELSE 0 END) AS qty
      FROM mod_inventory_movements m
      JOIN mod_inventory_locations s ON s.id = m."sourceLocationId"
      JOIN mod_inventory_locations d ON d.id = m."destinationLocationId"
      WHERE m."companyId" = ${companyId} AND m."lotId" IN (${Prisma.join(lotIds)})
      GROUP BY m."lotId"
    `;

    const balances = new Map<string, Prisma.Decimal>();
    for (const b of balanceRows) {
      balances.set(b.lotId, new Prisma.Decimal(b.qty ?? 0));
    }

    const items: LotSerialDto[] = rows.map((r) => {
      const expStatus = computeExpirationStatus(r.expirationDate, r.alertDate, now, r.removalDate);
      return {
        id: r.id,
        companyId: r.companyId,
        productId: r.productId,
        productName: r.product.name,
        productSku: r.product.internalReference,
        baseUomSymbol: r.product.baseUom.symbol,
        lotNumber: r.lotNumber,
        expirationDate: r.expirationDate?.toISOString() ?? null,
        useDate: r.useDate?.toISOString() ?? null,
        removalDate: r.removalDate?.toISOString() ?? null,
        alertDate: r.alertDate?.toISOString() ?? null,
        notes: r.notes,
        onHandQuantity: (balances.get(r.id) ?? new Prisma.Decimal(0)).toString(),
        expirationStatus: expStatus,
        createdAt: r.createdAt.toISOString(),
        updatedAt: r.updatedAt.toISOString(),
      };
    });

    return {
      items,
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    };
  }

  async findById(actor: InventoryActor, id: string): Promise<LotSerialDto> {
    const { tenantId, companyId } = actor;
    const lot = await this.prisma.lotSerial.findFirst({
      where: { id, tenantId, companyId },
      include: {
        product: {
          select: {
            name: true,
            internalReference: true,
            baseUom: { select: { symbol: true } },
          },
        },
      },
    });

    if (!lot) {
      throw new NotFoundException(`Lot or serial number "${id}" was not found.`);
    }

    const locationRows = await this.prisma.$queryRaw<
      Array<{ locationId: string; locationCode: string; locationName: string; qty: Prisma.Decimal }>
    >`
      SELECT l.id AS "locationId", l.code AS "locationCode", l.name AS "locationName",
        SUM(CASE WHEN m."destinationLocationId" = l.id THEN m."baseQuantity" ELSE -m."baseQuantity" END) AS qty
      FROM mod_inventory_movements m
      JOIN mod_inventory_locations l ON (l.id = m."destinationLocationId" OR l.id = m."sourceLocationId")
      WHERE m."companyId" = ${companyId} AND m."lotId" = ${id} AND l.type IN ('INTERNAL','TRANSIT')
      GROUP BY l.id, l.code, l.name
      HAVING SUM(CASE WHEN m."destinationLocationId" = l.id THEN m."baseQuantity" ELSE -m."baseQuantity" END) > 0
      ORDER BY l.code ASC
    `;

    const locations: LotLocationBreakdownDto[] = locationRows.map((loc) => ({
      locationId: loc.locationId,
      locationCode: loc.locationCode,
      locationName: loc.locationName,
      quantity: new Prisma.Decimal(loc.qty ?? 0).toString(),
      uomSymbol: lot.product.baseUom.symbol,
    }));

    const totalOnHand = locations.reduce((acc, loc) => acc.add(new Prisma.Decimal(loc.quantity)), new Prisma.Decimal(0));

    return {
      id: lot.id,
      companyId: lot.companyId,
      productId: lot.productId,
      productName: lot.product.name,
      productSku: lot.product.internalReference,
      baseUomSymbol: lot.product.baseUom.symbol,
      lotNumber: lot.lotNumber,
      expirationDate: lot.expirationDate?.toISOString() ?? null,
      useDate: lot.useDate?.toISOString() ?? null,
      removalDate: lot.removalDate?.toISOString() ?? null,
      alertDate: lot.alertDate?.toISOString() ?? null,
      notes: lot.notes,
      onHandQuantity: totalOnHand.toString(),
      expirationStatus: computeExpirationStatus(lot.expirationDate, lot.alertDate, new Date(), lot.removalDate),
      locations,
      createdAt: lot.createdAt.toISOString(),
      updatedAt: lot.updatedAt.toISOString(),
    };
  }

  async getTraceability(actor: InventoryActor, id: string): Promise<LotTraceabilityReportDto> {
    const lot = await this.findById(actor, id);

    const movements = await this.prisma.stockMovement.findMany({
      where: { companyId: actor.companyId, lotId: id },
      include: {
        sourceLocation: { select: { code: true, type: true } },
        destinationLocation: { select: { code: true, type: true } },
        uom: { select: { symbol: true } },
        operation: {
          select: {
            documentNumber: true,
            type: true,
            partner: { select: { name: true } },
            salesOrder: { select: { documentNumber: true } },
            purchaseOrder: { select: { documentNumber: true } },
          },
        },
      },
      orderBy: { effectiveAt: 'asc' },
    });

    const rows: LotTraceabilityRowDto[] = movements.map((m) => {
      const originDoc =
        m.operation.salesOrder?.documentNumber ??
        m.operation.purchaseOrder?.documentNumber ??
        null;
      return {
        movementId: m.id,
        effectiveAt: m.effectiveAt.toISOString(),
        operationId: m.operationId,
        operationNumber: m.operation.documentNumber,
        operationType: m.operation.type,
        sourceLocationCode: m.sourceLocation.code,
        destinationLocationCode: m.destinationLocation.code,
        quantity: m.quantity.toString(),
        uomSymbol: m.uom.symbol,
        originDocumentNumber: originDoc,
        partnerName: m.operation.partner?.name ?? null,
        direction: (m.sourceLocation.type === 'SUPPLIER' ? 'IN' : m.destinationLocation.type === 'CUSTOMER' ? 'OUT' : 'INTERNAL') as 'IN' | 'OUT' | 'INTERNAL',
      };
    });

    // Upstream: receipts from suppliers (vendor, purchase order, where it was put away). Downstream: deliveries to customers.
    const eventOf = (m: (typeof movements)[number], locationCode: string): LotTraceEventDto => ({
      operationId: m.operationId,
      operationNumber: m.operation.documentNumber,
      effectiveAt: m.effectiveAt.toISOString(),
      partnerName: m.operation.partner?.name ?? null,
      originDocumentNumber: null,
      quantity: m.quantity.toString(),
      uomSymbol: m.uom.symbol,
      locationCode,
    });
    const upstream = movements
      .filter((m) => m.sourceLocation.type === 'SUPPLIER')
      .map((m) => ({ ...eventOf(m, m.destinationLocation.code), originDocumentNumber: m.operation.purchaseOrder?.documentNumber ?? null }));
    const downstream = movements
      .filter((m) => m.destinationLocation.type === 'CUSTOMER')
      .map((m) => ({ ...eventOf(m, m.sourceLocation.code), originDocumentNumber: m.operation.salesOrder?.documentNumber ?? null }));

    return {
      lot,
      movements: rows,
      upstream,
      downstream,
    };
  }

  async create(actor: InventoryActor, dto: CreateLotSerialDto): Promise<LotSerialDto> {
    const { tenantId, companyId, userId } = actor;

    const product = await this.prisma.product.findFirst({
      where: { id: dto.productId, tenantId, companyId, isActive: true },
      select: { id: true, name: true, trackingMethod: true },
    });

    if (!product) {
      throw new NotFoundException(`Product not found or inactive in this company.`);
    }

    if (product.trackingMethod === 'NONE') {
      throw new BadRequestException(`Product "${product.name}" does not have tracking enabled.`);
    }

    const cleanLotNumber = dto.lotNumber.trim();
    const existing = await this.prisma.lotSerial.findUnique({
      where: {
        companyId_productId_lotNumber: {
          companyId,
          productId: product.id,
          lotNumber: cleanLotNumber,
        },
      },
    });

    if (existing) {
      throw new ConflictException(`Lot/Serial number "${cleanLotNumber}" already exists for product "${product.name}".`);
    }

    const created = await this.prisma.lotSerial.create({
      data: {
        tenantId,
        companyId,
        productId: product.id,
        lotNumber: cleanLotNumber,
        expirationDate: dto.expirationDate ? new Date(dto.expirationDate) : null,
        useDate: dto.useDate ? new Date(dto.useDate) : null,
        removalDate: dto.removalDate ? new Date(dto.removalDate) : null,
        alertDate: dto.alertDate ? new Date(dto.alertDate) : null,
        notes: dto.notes?.trim() || null,
      },
    });

    await this.audit.log({
      tenantId,
      companyId,
      userId,
      action: 'inventory.lot.created',
      entity: 'LotSerial',
      entityId: created.id,
      payload: { lotNumber: created.lotNumber, productId: created.productId },
    });

    return this.findById(actor, created.id);
  }

  async update(actor: InventoryActor, id: string, dto: UpdateLotSerialDto): Promise<LotSerialDto> {
    const { tenantId, companyId, userId } = actor;

    const existing = await this.prisma.lotSerial.findFirst({
      where: { id, tenantId, companyId },
    });

    if (!existing) {
      throw new NotFoundException(`Lot or serial number "${id}" was not found.`);
    }

    const updated = await this.prisma.lotSerial.update({
      where: { id },
      data: {
        expirationDate: dto.expirationDate !== undefined ? (dto.expirationDate ? new Date(dto.expirationDate) : null) : undefined,
        useDate: dto.useDate !== undefined ? (dto.useDate ? new Date(dto.useDate) : null) : undefined,
        removalDate: dto.removalDate !== undefined ? (dto.removalDate ? new Date(dto.removalDate) : null) : undefined,
        alertDate: dto.alertDate !== undefined ? (dto.alertDate ? new Date(dto.alertDate) : null) : undefined,
        notes: dto.notes !== undefined ? (dto.notes?.trim() || null) : undefined,
      },
    });

    await this.audit.log({
      tenantId,
      companyId,
      userId,
      action: 'inventory.lot.updated',
      entity: 'LotSerial',
      entityId: updated.id,
      payload: { lotNumber: updated.lotNumber },
    });

    return this.findById(actor, updated.id);
  }
}

