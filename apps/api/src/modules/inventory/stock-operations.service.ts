import {
  Injectable,
  BadRequestException,
  ConflictException,
  NotFoundException,
  Logger,
} from '@nestjs/common';
import { Prisma, StockOperationType } from '@prisma/client';
import type {
  LinkedOperationRef,
  PaginatedResult,
  StockOperationDetailDto,
  StockOperationListItemDto,
  ValidateStockOperationResult,
} from '@nusa-erp/core-manifest';
import { PrismaService } from '../../core/prisma/prisma.service';
import { AuditService } from '../../core/audit/audit.service';
import { StockLedgerRepository } from './stock-ledger.repository';
import { StockOperationsRepository } from './stock-operations.repository';
import { WarehousesService } from './warehouses.service';
import { InventoryValuationService } from './inventory-valuation.service';
import {
  ZERO,
  formatQuantity,
  fromBaseQuantity,
  toBaseQuantity,
} from './inventory.constants';
import {
  CancelStockOperationDto,
  CreateReturnOperationDto,
  CreateStockOperationDto,
  QueryOperationsDto,
  StockOperationLineDto,
  UpdateStockOperationDto,
  ValidateStockOperationDto,
} from './dto/inventory.dto';

export interface InventoryActor {
  tenantId: string;
  companyId: string;
  userId: string | null;
}

export type OrderKind = 'sales' | 'purchase';

type LineCreate = Omit<Prisma.StockOperationLineUncheckedCreateInput, 'operationId'>;

/** A stock document posted at once by another module (e.g. POS) inside that module's transaction. */
export interface ImmediateStockRequest {
  /** DELIVERY: goods leave `locationId` for the Customer location. RECEIPT: goods come back from the Customer location. */
  type: 'DELIVERY' | 'RECEIPT';
  locationId: string;
  partnerId?: string | null;
  notes: string;
  lines: Array<{ productId: string; uomId: string; quantity: Prisma.Decimal }>;
}

export interface ImmediateStockResult {
  operationId: string;
  documentNumber: string;
  /** Operation line ids in the order of the request lines. */
  lineIds: string[];
}

/** A manufacturing order finishing: components leave stock, finished goods enter it at the accumulated cost. */
export interface ProductionStockRequest {
  componentLocationId: string;
  finishedLocationId: string;
  /** Order number, used in the notes of both stock documents */
  reference: string;
  consume: Array<{ productId: string; uomId: string; quantity: Prisma.Decimal }>;
  produce: { productId: string; uomId: string; quantity: Prisma.Decimal };
  /** Other products that come out of the same run; each carries `costShare` percent of the total cost */
  byProducts?: Array<{ productId: string; uomId: string; quantity: Prisma.Decimal; costShare: Prisma.Decimal }>;
  /** Work-order cost added to the finished goods on top of the components */
  laborCost: Prisma.Decimal;
}

export interface ProductionStockResult {
  consumeOperationId: string;
  produceOperationId: string;
  laborEntryId: string | null;
  materialCost: Prisma.Decimal;
  totalCost: Prisma.Decimal;
  unitCost: Prisma.Decimal;
  /** Per request line, in order: what the stock valuation charged for the consumed quantity */
  components: Array<{ productId: string; totalValue: Prisma.Decimal; unitCost: Prisma.Decimal }>;
  /** Cost given to each by-product, in request order */
  byProducts: Array<{ productId: string; totalValue: Prisma.Decimal; unitCost: Prisma.Decimal }>;
}

const CONCURRENCY_MESSAGE = 'Concurrency conflict: the document was changed by another user. Reload and try again.';
const TX_OPTIONS = { timeout: 20000, maxWait: 10000 };

/** Operations that take stock out of an owned source location. */
const OUTGOING_TYPES: StockOperationType[] = ['DELIVERY', 'INTERNAL_TRANSFER'];

const postingLineInclude = {
  product: {
    select: {
      name: true,
      trackingMethod: true,
      useExpirationDate: true,
      expirationTimeDays: true,
      useTimeDays: true,
      removalTimeDays: true,
      alertTimeDays: true,
      baseUomId: true,
      baseUom: { select: { symbol: true, conversionFactor: true } },
    },
  },
  uom: { select: { conversionFactor: true } },
  lot: { select: { id: true, lotNumber: true } },
} satisfies Prisma.StockOperationLineInclude;

@Injectable()
export class StockOperationsService {
  private readonly logger = new Logger(StockOperationsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly repo: StockOperationsRepository,
    private readonly ledger: StockLedgerRepository,
    private readonly warehouses: WarehousesService,
    private readonly valuation: InventoryValuationService,
  ) {}

  // -------------------------------------------------------------
  // QUERIES
  // -------------------------------------------------------------

  async getOperation(actor: InventoryActor, id: string): Promise<StockOperationDetailDto> {
    const op = await this.repo.findDetail(this.prisma, actor.tenantId, actor.companyId, id);
    if (!op) throw new NotFoundException('Stock operation not found');
    return op;
  }

  async getOperationType(actor: InventoryActor, id: string): Promise<StockOperationType> {
    const op = await this.prisma.stockOperation.findFirst({
      where: { id, tenantId: actor.tenantId, companyId: actor.companyId },
      select: { type: true },
    });
    if (!op) throw new NotFoundException('Stock operation not found');
    return op.type;
  }

  listOperations(actor: InventoryActor, q: QueryOperationsDto): Promise<PaginatedResult<StockOperationListItemDto>> {
    return this.repo.findMany(actor.tenantId, actor.companyId, q);
  }

  // -------------------------------------------------------------
  // DRAFT LIFECYCLE (no stock effect)
  // -------------------------------------------------------------

  async create(actor: InventoryActor, dto: CreateStockOperationDto): Promise<StockOperationDetailDto> {
    const { tenantId, companyId } = actor;
    if (dto.type === 'ADJUSTMENT' && !dto.adjustmentReason) {
      throw new BadRequestException('An adjustment reason is required');
    }
    const locations = await this.warehouses.resolveOperationLocations(this.prisma, tenantId, companyId, dto.type, dto);
    const partnerId = await this.resolvePartner(tenantId, companyId, dto.partnerId);
    const lines = await this.buildLines(tenantId, companyId, dto.type, dto.lines);

    const id = await this.prisma.$transaction(async (tx) => {
      const opConfig = await tx.operationTypeConfig.findFirst({
        where: {
          companyId,
          type: dto.type,
          isActive: true,
          ...(locations.warehouseId ? { warehouseId: locations.warehouseId } : {}),
        },
        orderBy: [{ sequence: 'asc' }],
      });
      const documentNumber = await this.repo.generateDocumentNumber(
        tx,
        tenantId,
        companyId,
        dto.type,
        opConfig?.sequencePrefix,
      );
      const op = await tx.stockOperation.create({
        data: {
          tenantId,
          companyId,
          documentNumber,
          type: dto.type,
          ...locations,
          partnerId,
          adjustmentReason: dto.type === 'ADJUSTMENT' ? dto.adjustmentReason : null,
          scheduledDate: dto.scheduledDate ? new Date(dto.scheduledDate) : new Date(),
          notes: dto.notes?.trim() || null,
          createdById: actor.userId,
          lines: { create: lines },
        },
      });
      return op.id;
    });

    const created = await this.getOperation(actor, id);
    await this.log(actor, 'inventory.operation.created', id, { documentNumber: created.documentNumber, type: dto.type });
    return created;
  }

  async update(actor: InventoryActor, id: string, dto: UpdateStockOperationDto): Promise<StockOperationDetailDto> {
    const { tenantId, companyId } = actor;
    const existing = await this.prisma.stockOperation.findFirst({ where: { id, tenantId, companyId } });
    if (!existing) throw new NotFoundException('Stock operation not found');
    if (existing.status !== 'DRAFT') {
      throw new BadRequestException(
        existing.status === 'READY'
          ? 'The operation is Ready. Unreserve it first to edit it.'
          : `An operation with status ${existing.status} cannot be edited`,
      );
    }
    if (existing.version !== dto.version) throw new ConflictException(CONCURRENCY_MESSAGE);
    if (dto.lines && (existing.salesOrderId || existing.purchaseOrderId)) {
      throw new BadRequestException('Operation lines that come from an order cannot be changed. Enter the done quantities on validation.');
    }

    let locations: Awaited<ReturnType<WarehousesService['resolveOperationLocations']>> | undefined;
    if (dto.sourceLocationId || dto.destinationLocationId) {
      locations = await this.warehouses.resolveOperationLocations(this.prisma, tenantId, companyId, existing.type, {
        sourceLocationId: dto.sourceLocationId ?? existing.sourceLocationId,
        destinationLocationId: dto.destinationLocationId ?? existing.destinationLocationId,
      });
    }
    const partnerId = dto.partnerId !== undefined ? await this.resolvePartner(tenantId, companyId, dto.partnerId) : undefined;
    const lines = dto.lines ? await this.buildLines(tenantId, companyId, existing.type, dto.lines) : undefined;

    await this.prisma.$transaction(async (tx) => {
      const res = await tx.stockOperation.updateMany({
        where: { id, companyId, version: dto.version, status: 'DRAFT' },
        data: {
          ...(locations ?? {}),
          partnerId,
          scheduledDate: dto.scheduledDate ? new Date(dto.scheduledDate) : undefined,
          adjustmentReason: existing.type === 'ADJUSTMENT' ? dto.adjustmentReason : undefined,
          notes: dto.notes !== undefined ? dto.notes?.trim() || null : undefined,
          version: { increment: 1 },
        },
      });
      if (res.count === 0) throw new ConflictException(CONCURRENCY_MESSAGE);
      if (lines) {
        await tx.stockOperationLine.deleteMany({ where: { operationId: id } });
        await tx.stockOperationLine.createMany({ data: lines.map((l) => ({ ...l, operationId: id })) });
      }
    });

    await this.log(actor, 'inventory.operation.updated', id, { documentNumber: existing.documentNumber });
    return this.getOperation(actor, id);
  }

  // -------------------------------------------------------------
  // RESERVATION (READY)
  // -------------------------------------------------------------

  /** DRAFT → READY. Outgoing operations reserve their full planned quantity or fail as a whole. */
  async markReady(actor: InventoryActor, id: string, version: number): Promise<StockOperationDetailDto> {
    const { tenantId, companyId } = actor;
    const documentNumber = await this.prisma.$transaction(async (tx) => {
      const op = await this.lockAndLoad(tx, actor, id, version);
      if (op.status !== 'DRAFT') throw new BadRequestException('Only DRAFT operations can be marked as ready');

      if (OUTGOING_TYPES.includes(op.type)) {
        await this.ledger.lockProducts(tx, companyId, op.lines.map((l) => l.productId));
        const required = new Map<string, Prisma.Decimal>();
        const perLine = op.lines.map((l) => {
          const base = toBaseQuantity(l.plannedQuantity, l.uom.conversionFactor, l.product.baseUom.conversionFactor);
          required.set(l.productId, (required.get(l.productId) ?? ZERO).add(base));
          return { line: l, base };
        });
        await this.assertAvailable(tx, companyId, op.sourceLocationId, op.id, required, op.lines);

        for (const { line, base } of perLine) {
          await tx.stockReservation.upsert({
            where: { operationLineId: line.id },
            create: {
              tenantId,
              companyId,
              operationLineId: line.id,
              productId: line.productId,
              locationId: op.sourceLocationId,
              baseQuantity: base,
            },
            update: { status: 'ACTIVE', baseQuantity: base, locationId: op.sourceLocationId },
          });
        }
      }

      await this.bumpStatus(tx, id, companyId, version, ['DRAFT'], { status: 'READY' });
      return op.documentNumber;
    }, TX_OPTIONS);

    await this.log(actor, 'inventory.operation.ready', id, { documentNumber });
    return this.getOperation(actor, id);
  }

  /** READY → DRAFT, releasing reservations. */
  async unreserve(actor: InventoryActor, id: string, version: number): Promise<StockOperationDetailDto> {
    const documentNumber = await this.prisma.$transaction(async (tx) => {
      const op = await this.lockAndLoad(tx, actor, id, version);
      if (op.status !== 'READY') throw new BadRequestException('Only READY operations can be set back to DRAFT');
      await this.releaseReservations(tx, id, 'RELEASED');
      await this.bumpStatus(tx, id, actor.companyId, version, ['READY'], { status: 'DRAFT' });
      return op.documentNumber;
    }, TX_OPTIONS);

    await this.log(actor, 'inventory.operation.unreserved', id, { documentNumber });
    return this.getOperation(actor, id);
  }

  // -------------------------------------------------------------
  // POSTING ENGINE
  // -------------------------------------------------------------

  async validate(actor: InventoryActor, id: string, dto: ValidateStockOperationDto): Promise<ValidateStockOperationResult> {
    const { tenantId, companyId } = actor;

    let outcome: { documentNumber: string; type: StockOperationType; movements: number; backorderId: string | null };
    try {
      outcome = await this.prisma.$transaction(async (tx) => {
        const op = await this.lockAndLoad(tx, actor, id, dto.version);
        if (op.status !== 'DRAFT' && op.status !== 'READY') {
          throw new ConflictException(`Operation ${op.documentNumber} is already ${op.status} and cannot be validated again`);
        }

        const lineOverrides = new Map<string, { doneQuantity: Prisma.Decimal; lotId?: string | null; lotNumber?: string | null; expirationDate?: string | null }>();
        for (const l of dto.lines ?? []) {
          if (!op.lines.some((line) => line.id === l.lineId)) {
            throw new BadRequestException('Operation line not found on this document');
          }
          lineOverrides.set(l.lineId, {
            doneQuantity: new Prisma.Decimal(l.doneQuantity),
            lotId: l.lotId,
            lotNumber: l.lotNumber,
            expirationDate: l.expirationDate,
          });
        }

        await this.ledger.lockProducts(tx, companyId, op.lines.map((l) => l.productId));

        const movements: Prisma.StockMovementCreateManyInput[] = [];
        const doneByLine = new Map<string, Prisma.Decimal>();
        const lineLotUpdates = new Map<string, { lotId: string; lotNumber: string }>();
        const now = new Date();
        // Expired lots or lots past their removal date taken by this operation (Odoo expiry confirmation)
        const expiredLots: string[] = [];

        const resolveLotForLine = async (
          line: (typeof op.lines)[number],
          quantity: Prisma.Decimal,
          isOutgoing: boolean,
          overrideLotId?: string | null,
          overrideLotNumber?: string | null,
          overrideExpDate?: string | null,
        ): Promise<{ lotId: string; lotNumber: string } | null> => {
          if (line.product.trackingMethod === 'NONE') return null;

          const targetLotId = overrideLotId ?? line.lotId ?? null;
          const targetLotNumber = (overrideLotNumber ?? line.lotNumberSnapshot)?.trim() || null;

          if (!targetLotId && !targetLotNumber) {
            throw new BadRequestException(
              `Lot / Serial number is required for tracked product "${line.product.name}" (${line.product.trackingMethod})`,
            );
          }

          if (line.product.trackingMethod === 'SERIAL' && quantity.gt(1)) {
            throw new BadRequestException(
              `Serial-numbered product "${line.product.name}" cannot have done quantity greater than 1 per line`,
            );
          }

          let lot = targetLotId
            ? await tx.lotSerial.findFirst({ where: { id: targetLotId, tenantId, companyId, productId: line.productId } })
            : await tx.lotSerial.findUnique({
                where: { companyId_productId_lotNumber: { companyId, productId: line.productId, lotNumber: targetLotNumber! } },
              });

          if (!lot) {
            if (isOutgoing) {
              throw new BadRequestException(
                `Lot/Serial "${targetLotNumber || targetLotId}" not found in inventory for "${line.product.name}"`,
              );
            }
            let expirationDate: Date | null = null;
            let useDate: Date | null = null;
            let removalDate: Date | null = null;
            let alertDate: Date | null = null;

            if (overrideExpDate) {
              expirationDate = new Date(overrideExpDate);
            } else if (line.product.useExpirationDate && line.product.expirationTimeDays) {
              expirationDate = new Date(now.getTime() + line.product.expirationTimeDays * 86400000);
            }

            if (line.product.useExpirationDate) {
              if (line.product.useTimeDays) useDate = new Date(now.getTime() + line.product.useTimeDays * 86400000);
              if (line.product.removalTimeDays) removalDate = new Date(now.getTime() + line.product.removalTimeDays * 86400000);
              if (line.product.alertTimeDays) alertDate = new Date(now.getTime() + line.product.alertTimeDays * 86400000);
            }

            lot = await tx.lotSerial.create({
              data: {
                tenantId,
                companyId,
                productId: line.productId,
                lotNumber: targetLotNumber!,
                expirationDate,
                useDate,
                removalDate,
                alertDate,
              },
            });
          }

          if (isOutgoing) {
            const lotBalanceRows = await tx.$queryRaw<Array<{ qty: Prisma.Decimal }>>`
              SELECT COALESCE(SUM(t.q), 0) AS qty FROM (
                SELECT "baseQuantity" AS q FROM mod_inventory_movements
                WHERE "companyId" = ${companyId} AND "destinationLocationId" = ${op.sourceLocationId} AND "lotId" = ${lot.id}
                UNION ALL
                SELECT -"baseQuantity" AS q FROM mod_inventory_movements
                WHERE "companyId" = ${companyId} AND "sourceLocationId" = ${op.sourceLocationId} AND "lotId" = ${lot.id}
              ) t
            `;
            const lotBalance = new Prisma.Decimal(lotBalanceRows[0]?.qty ?? 0);
            const baseQty = toBaseQuantity(quantity, line.uom.conversionFactor, line.product.baseUom.conversionFactor);
            if (lotBalance.lt(baseQty)) {
              throw new BadRequestException(
                `Insufficient stock for Lot/Serial "${lot.lotNumber}" (${line.product.name}) at source location. Available: ${lotBalance.toString()}, Requested: ${baseQty.toString()}`,
              );
            }
          }

          if (isOutgoing && ((lot.expirationDate && lot.expirationDate <= now) || (lot.removalDate && lot.removalDate <= now))) {
            expiredLots.push(`${line.product.name}, ${lot.lotNumber}`);
          }

          return { lotId: lot.id, lotNumber: lot.lotNumber };
        };

        const movement = (
          line: (typeof op.lines)[number],
          quantity: Prisma.Decimal,
          uomId: string,
          baseQuantity: Prisma.Decimal,
          sourceLocationId: string,
          destinationLocationId: string,
          lotInfo?: { lotId: string; lotNumber: string } | null,
        ): Prisma.StockMovementCreateManyInput => ({
          tenantId,
          companyId,
          operationId: op.id,
          operationLineId: line.id,
          productId: line.productId,
          sourceLocationId,
          destinationLocationId,
          quantity,
          uomId,
          baseQuantity,
          lotId: lotInfo?.lotId ?? null,
          lotNumberSnapshot: lotInfo?.lotNumber ?? null,
          effectiveAt: now,
          createdById: actor.userId,
        });

        if (op.type === 'ADJUSTMENT') {
          // Difference is always computed here, under the product locks, against current stock
          const productIds = op.lines.map((l) => l.productId);
          const onHand = await this.ledger.onHandAtLocation(tx, companyId, op.destinationLocationId, productIds);
          const reserved = await this.ledger.reservedAtLocation(tx, companyId, op.destinationLocationId, productIds, op.id);
          for (const line of op.lines) {
            if (line.countedQuantity === null) {
              throw new BadRequestException(`The counted quantity for "${line.product.name}" is missing`);
            }
            const counted = toBaseQuantity(line.countedQuantity, line.uom.conversionFactor, line.product.baseUom.conversionFactor);
            const reservedQty = reserved.get(line.productId) ?? ZERO;
            if (counted.lt(reservedQty)) {
              throw new BadRequestException(
                `The count for "${line.product.name}" (${formatQuantity(counted)} ${line.product.baseUom.symbol}) is lower than the stock already reserved (${formatQuantity(reservedQty)}). Unreserve the related operations first.`,
              );
            }
            const diff = counted.sub(onHand.get(line.productId) ?? ZERO);
            if (diff.isZero()) continue;
            const abs = diff.abs();
            const [from, to] = diff.gt(0)
              ? [op.sourceLocationId, op.destinationLocationId]
              : [op.destinationLocationId, op.sourceLocationId];
            const isOutgoing = diff.lt(0);
            const lotInfo = await resolveLotForLine(line, abs, isOutgoing, line.lotId, line.lotNumberSnapshot);
            if (lotInfo) lineLotUpdates.set(line.id, lotInfo);
            movements.push(movement(line, abs.toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP), line.product.baseUomId, abs, from, to, lotInfo));
          }
        } else {
          const required = new Map<string, Prisma.Decimal>();
          for (const line of op.lines) {
            const override = lineOverrides.get(line.id);
            const done = override ? override.doneQuantity : line.doneQuantity;
            doneByLine.set(line.id, done);
            if (done.lte(0)) continue;
            const isOutgoing = OUTGOING_TYPES.includes(op.type);
            const lotInfo = await resolveLotForLine(
              line,
              done,
              isOutgoing,
              override?.lotId,
              override?.lotNumber,
              override?.expirationDate,
            );
            if (lotInfo) lineLotUpdates.set(line.id, lotInfo);
            const base = toBaseQuantity(done, line.uom.conversionFactor, line.product.baseUom.conversionFactor);
            required.set(line.productId, (required.get(line.productId) ?? ZERO).add(base));
            movements.push(movement(line, done, line.uomId, base, op.sourceLocationId, op.destinationLocationId, lotInfo));
          }
          if (movements.length === 0) {
            throw new BadRequestException('Enter a done quantity on at least one line before validating');
          }
          if (OUTGOING_TYPES.includes(op.type)) {
            await this.assertAvailable(tx, companyId, op.sourceLocationId, op.id, required, op.lines);
          }
          if ((op.salesOrderId || op.purchaseOrderId) && !op.returnOfId && (op.type === 'DELIVERY' || op.type === 'RECEIPT')) {
            await this.assertWithinOrder(tx, actor, op, movements);
          }
        }

        if (expiredLots.length > 0 && !dto.confirmExpired && op.type === 'DELIVERY') {
          throw new ConflictException({
            error: 'EXPIRED_LOTS',
            message: `You are going to deliver expired products, or products that should have been removed from stock: ${Array.from(new Set(expiredLots)).join('; ')}. Confirm to proceed.`,
          });
        }

        for (const [lineId, done] of doneByLine) {
          const lotInfo = lineLotUpdates.get(lineId);
          await tx.stockOperationLine.update({
            where: { id: lineId },
            data: {
              doneQuantity: done,
              ...(lotInfo ? { lotId: lotInfo.lotId, lotNumberSnapshot: lotInfo.lotNumber } : {}),
            },
          });
        }
        if (movements.length > 0) {
          await tx.stockMovement.createMany({ data: movements });
          await this.valuation.recordOperationValuation(tx, actor, op.id);
        }
        await this.releaseReservations(tx, op.id, 'CONSUMED');

        let backorderId: string | null = null;
        const opConfig = await tx.operationTypeConfig.findFirst({
          where: {
            companyId,
            type: op.type,
            isActive: true,
            ...(op.warehouseId ? { warehouseId: op.warehouseId } : {}),
          },
          orderBy: [{ sequence: 'asc' }],
        });

        // Determine backorder creation policy (Odoo 19 create_backorder: 'ask' | 'always' | 'never')
        let shouldCreateBackorder = false;
        if (op.type !== 'ADJUSTMENT') {
          const policy = opConfig?.createBackorder ?? 'ASK';
          if (policy === 'ALWAYS') {
            shouldCreateBackorder = true;
          } else if (policy === 'NEVER') {
            shouldCreateBackorder = false;
          } else {
            shouldCreateBackorder = dto.createBackorder !== false;
          }
        }

        if (shouldCreateBackorder) {
          const remaining: LineCreate[] = [];
          op.lines.forEach((line) => {
            const rest = line.plannedQuantity.sub(doneByLine.get(line.id) ?? ZERO);
            if (rest.gt(0)) {
              remaining.push({
                tenantId,
                companyId,
                sequence: remaining.length + 1,
                productId: line.productId,
                uomId: line.uomId,
                plannedQuantity: rest,
                salesOrderLineId: line.salesOrderLineId,
                purchaseOrderLineId: line.purchaseOrderLineId,
              });
            }
          });
          if (remaining.length > 0) {
            const documentNumber = await this.repo.generateDocumentNumber(
              tx,
              tenantId,
              companyId,
              op.type,
              opConfig?.sequencePrefix,
            );
            const backorder = await tx.stockOperation.create({
              data: {
                tenantId,
                companyId,
                documentNumber,
                type: op.type,
                warehouseId: op.warehouseId,
                sourceLocationId: op.sourceLocationId,
                destinationLocationId: op.destinationLocationId,
                partnerId: op.partnerId,
                salesOrderId: op.salesOrderId,
                purchaseOrderId: op.purchaseOrderId,
                backorderOfId: op.id,
                scheduledDate: op.scheduledDate,
                notes: `Sisa (backorder) dari ${op.documentNumber}`,
                createdById: actor.userId,
                lines: { create: remaining },
              },
            });
            backorderId = backorder.id;
          }
        }

        await this.bumpStatus(tx, op.id, companyId, dto.version, ['DRAFT', 'READY'], {
          status: 'DONE',
          validatedAt: now,
          validatedById: actor.userId,
        });

        // Chained Multi-Step Routing: if this operation has chained successors waiting, advance them to READY
        const successors = await tx.stockOperation.findMany({
          where: { chainedPredecessorId: op.id, status: 'DRAFT' },
          select: { id: true, documentNumber: true },
        });
        for (const succ of successors) {
          await tx.stockOperation.update({
            where: { id: succ.id },
            data: { status: 'READY' },
          });
        }

        return { documentNumber: op.documentNumber, type: op.type, movements: movements.length, backorderId };
      }, TX_OPTIONS);
    } catch (err) {
      // The unique movement-per-line key is the last line of defence against double posting
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new ConflictException('This operation was already posted by another process');
      }
      throw err;
    }

    await this.log(actor, 'inventory.operation.validated', id, {
      documentNumber: outcome.documentNumber,
      type: outcome.type,
      movements: outcome.movements,
      backorderId: outcome.backorderId,
    });

    const operation = await this.getOperation(actor, id);
    const backorder = operation.backorders.find((b) => b.id === outcome.backorderId) ?? null;
    return { operation, backorder };
  }

  /**
   * Create and post a DONE operation inside the caller's transaction, with the same guarantees as `validate`:
   * per-product locks, availability against on-hand minus reservations, one movement per line.
   * The caller owns the transaction, so a failure anywhere rolls the stock effect back with it.
   */
  async postImmediate(tx: Prisma.TransactionClient, actor: InventoryActor, req: ImmediateStockRequest): Promise<ImmediateStockResult> {
    const { tenantId, companyId } = actor;
    if (req.lines.length === 0) throw new BadRequestException('The stock document has no lines');
    const location = await tx.stockLocation.findFirst({
      where: { id: req.locationId, tenantId, companyId, isActive: true, type: 'INTERNAL' },
      select: { id: true, warehouseId: true },
    });
    if (!location) throw new BadRequestException('Stock location not found, inactive, or not an internal location of this company');
    const virtual = await this.warehouses.ensureVirtualLocations(tx, tenantId, companyId);
    const [sourceLocationId, destinationLocationId] =
      req.type === 'DELIVERY' ? [location.id, virtual.CUSTOMER] : [virtual.CUSTOMER, location.id];

    const [products, uoms] = await Promise.all([
      tx.product.findMany({
        where: { id: { in: req.lines.map((l) => l.productId) }, tenantId, companyId },
        select: { id: true, name: true, productType: true, baseUom: { select: { symbol: true, categoryId: true, conversionFactor: true } } },
      }),
      tx.uom.findMany({ where: { id: { in: req.lines.map((l) => l.uomId) }, tenantId }, select: { id: true, categoryId: true, conversionFactor: true } }),
    ]);
    const prepared = req.lines.map((l) => {
      const product = products.find((p) => p.id === l.productId);
      const uom = uoms.find((u) => u.id === l.uomId);
      if (!product || product.productType !== 'GOODS') throw new BadRequestException('Only goods products of this company can have their stock moved');
      if (!uom || uom.categoryId !== product.baseUom.categoryId) throw new BadRequestException(`The unit does not match the product "${product.name}"`);
      if (!l.quantity.gt(0)) throw new BadRequestException(`The quantity of "${product.name}" must be greater than 0`);
      return { ...l, product, base: toBaseQuantity(l.quantity, uom.conversionFactor, product.baseUom.conversionFactor) };
    });

    await this.ledger.lockProducts(tx, companyId, prepared.map((l) => l.productId));
    if (req.type === 'DELIVERY') {
      const required = new Map<string, Prisma.Decimal>();
      for (const l of prepared) required.set(l.productId, (required.get(l.productId) ?? ZERO).add(l.base));
      await this.assertAvailable(tx, companyId, location.id, undefined, required, prepared.map((l) => ({ productId: l.productId, product: l.product })));
    }

    const now = new Date();
    const documentNumber = await this.repo.generateDocumentNumber(tx, tenantId, companyId, req.type);
    const op = await tx.stockOperation.create({
      data: {
        tenantId,
        companyId,
        documentNumber,
        type: req.type,
        status: 'DONE',
        warehouseId: location.warehouseId,
        sourceLocationId,
        destinationLocationId,
        partnerId: req.partnerId ?? null,
        notes: req.notes,
        scheduledDate: now,
        validatedAt: now,
        validatedById: actor.userId,
        createdById: actor.userId,
        lines: {
          create: prepared.map((l, i) => ({
            tenantId,
            companyId,
            sequence: i + 1,
            productId: l.productId,
            uomId: l.uomId,
            plannedQuantity: l.quantity,
            doneQuantity: l.quantity,
          })),
        },
      },
      include: { lines: { orderBy: { sequence: 'asc' }, select: { id: true } } },
    });
    await tx.stockMovement.createMany({
      data: prepared.map((l, i) => ({
        tenantId,
        companyId,
        operationId: op.id,
        operationLineId: op.lines[i]!.id,
        productId: l.productId,
        sourceLocationId,
        destinationLocationId,
        quantity: l.quantity,
        uomId: l.uomId,
        baseQuantity: l.base,
        effectiveAt: now,
        createdById: actor.userId,
      })),
    });
    await this.valuation.recordOperationValuation(tx, actor, op.id);
    return { operationId: op.id, documentNumber, lineIds: op.lines.map((l) => l.id) };
  }

  /**
   * Post the stock side of a finished manufacturing order inside the caller's transaction:
   *   1. consume: components INTERNAL -> PRODUCTION (valued at their cost, Dr WIP / Cr Inventory),
   *   2. work-order cost: Dr WIP / Cr Production Absorbed,
   *   3. produce: PRODUCTION -> finished location at components + work-order cost (Dr Inventory / Cr WIP).
   * WIP therefore nets to zero for the order. Only goods products of the company can be consumed or produced.
   */
  async postProduction(tx: Prisma.TransactionClient, actor: InventoryActor, req: ProductionStockRequest): Promise<ProductionStockResult> {
    const { tenantId, companyId } = actor;
    if (req.consume.length === 0) throw new BadRequestException('The order consumes no components');
    if (!req.produce.quantity.gt(0)) throw new BadRequestException('The produced quantity must be greater than 0');
    const [from, to] = await Promise.all([
      tx.stockLocation.findFirst({ where: { id: req.componentLocationId, tenantId, companyId, isActive: true, type: 'INTERNAL' }, select: { id: true, warehouseId: true } }),
      tx.stockLocation.findFirst({ where: { id: req.finishedLocationId, tenantId, companyId, isActive: true, type: 'INTERNAL' }, select: { id: true, warehouseId: true } }),
    ]);
    if (!from) throw new BadRequestException('The component location was not found, is inactive, or is not an internal location of this company');
    if (!to) throw new BadRequestException('The finished goods location was not found, is inactive, or is not an internal location of this company');
    const virtual = await this.warehouses.ensureVirtualLocations(tx, tenantId, companyId);

    const extra = req.byProducts ?? [];
    const productIds = Array.from(new Set([...req.consume.map((l) => l.productId), req.produce.productId, ...extra.map((x) => x.productId)]));
    const [products, uoms] = await Promise.all([
      tx.product.findMany({
        where: { id: { in: productIds }, tenantId, companyId },
        select: { id: true, name: true, productType: true, category: { select: { valuationMode: true } }, baseUom: { select: { symbol: true, categoryId: true, conversionFactor: true } } },
      }),
      tx.uom.findMany({ where: { id: { in: [...req.consume.map((l) => l.uomId), req.produce.uomId, ...extra.map((x) => x.uomId)] }, tenantId }, select: { id: true, categoryId: true, conversionFactor: true } }),
    ]);
    const prepare = (l: { productId: string; uomId: string; quantity: Prisma.Decimal }) => {
      const product = products.find((p) => p.id === l.productId);
      const uom = uoms.find((u) => u.id === l.uomId);
      if (!product || product.productType !== 'GOODS') throw new BadRequestException('Only goods products of this company can be consumed or produced');
      if (!uom || uom.categoryId !== product.baseUom.categoryId) throw new BadRequestException(`The unit does not match the product "${product.name}"`);
      if (!l.quantity.gt(0)) throw new BadRequestException(`The quantity of "${product.name}" must be greater than 0`);
      return { ...l, product, base: toBaseQuantity(l.quantity, uom.conversionFactor, product.baseUom.conversionFactor) };
    };
    const consume = req.consume.map(prepare);
    const produce = prepare(req.produce);
    const byProductLines = extra.map((x) => ({ ...prepare(x), costShare: x.costShare }));

    await this.ledger.lockProducts(tx, companyId, productIds);
    const required = new Map<string, Prisma.Decimal>();
    for (const l of consume) required.set(l.productId, (required.get(l.productId) ?? ZERO).add(l.base));
    await this.assertAvailable(tx, companyId, from.id, undefined, required, consume.map((l) => ({ productId: l.productId, product: l.product })));

    const now = new Date();
    const post = async (source: string, destination: string, warehouseId: string | null, notes: string, lines: Array<ReturnType<typeof prepare> & { unitCost?: Prisma.Decimal; totalValue?: Prisma.Decimal }>) => {
      const documentNumber = await this.repo.generateDocumentNumber(tx, tenantId, companyId, 'PRODUCTION');
      const op = await tx.stockOperation.create({
        data: {
          tenantId,
          companyId,
          documentNumber,
          type: 'PRODUCTION',
          status: 'DONE',
          warehouseId,
          sourceLocationId: source,
          destinationLocationId: destination,
          notes,
          scheduledDate: now,
          validatedAt: now,
          validatedById: actor.userId,
          createdById: actor.userId,
          lines: { create: lines.map((l, i) => ({ tenantId, companyId, sequence: i + 1, productId: l.productId, uomId: l.uomId, plannedQuantity: l.quantity, doneQuantity: l.quantity })) },
        },
        include: { lines: { orderBy: { sequence: 'asc' }, select: { id: true } } },
      });
      await tx.stockMovement.createMany({
        data: lines.map((l, i) => ({
          tenantId,
          companyId,
          operationId: op.id,
          operationLineId: op.lines[i]!.id,
          productId: l.productId,
          sourceLocationId: source,
          destinationLocationId: destination,
          quantity: l.quantity,
          uomId: l.uomId,
          baseQuantity: l.base,
          effectiveAt: now,
          createdById: actor.userId,
          ...(l.unitCost ? { unitCost: l.unitCost, totalValue: l.totalValue ?? ZERO } : {}),
        })),
      });
      return op;
    };

    // 1. Components leave stock for the Production location; the valuation prices them
    const consumeOp = await post(from.id, virtual.PRODUCTION, from.warehouseId, `Konsumsi bahan ${req.reference}`, consume);
    await this.valuation.recordOperationValuation(tx, actor, consumeOp.id);
    const movements = await tx.stockMovement.findMany({ where: { operationId: consumeOp.id }, orderBy: { operationLine: { sequence: 'asc' } }, select: { productId: true, unitCost: true, totalValue: true } });
    const components = movements.map((m) => ({ productId: m.productId, totalValue: new Prisma.Decimal(m.totalValue), unitCost: new Prisma.Decimal(m.unitCost) }));
    const materialCost = components.reduce((a, c) => a.add(c.totalValue), ZERO);

    // 2. Work-order cost goes into WIP as well
    const laborCost = req.laborCost.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
    const laborEntryId = laborCost.gt(0) ? await this.valuation.postProductionLabor(tx, actor, consumeOp.id, req.reference, laborCost) : null;

    // 3. Finished goods enter stock at the accumulated cost
    const totalCost = materialCost.add(laborCost);
    // By-products take their share; the finished product keeps the remainder, so WIP clears to the cent
    const shares = byProductLines.map((x) => ({ x, total: totalCost.mul(x.costShare).div(100).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP) }));
    const mainTotal = totalCost.sub(shares.reduce((a, s) => a.add(s.total), ZERO));
    const per = (total: Prisma.Decimal, base: Prisma.Decimal) => total.div(base).toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP);
    const unitCost = per(mainTotal, produce.base);
    const produceOp = await post(virtual.PRODUCTION, to.id, to.warehouseId, `Hasil produksi ${req.reference}`, [
      { ...produce, unitCost, totalValue: mainTotal },
      ...shares.map(({ x, total }) => ({ ...x, unitCost: per(total, x.base), totalValue: total })),
    ]);
    await this.valuation.recordOperationValuation(tx, actor, produceOp.id);
    return {
      consumeOperationId: consumeOp.id,
      produceOperationId: produceOp.id,
      laborEntryId,
      materialCost,
      totalCost: mainTotal,
      unitCost,
      components,
      byProducts: shares.map(({ x, total }) => ({ productId: x.productId, totalValue: total, unitCost: per(total, x.base) })),
    };
  }

  async cancel(actor: InventoryActor, id: string, dto: CancelStockOperationDto): Promise<StockOperationDetailDto> {
    const documentNumber = await this.prisma.$transaction(async (tx) => {
      const op = await this.lockAndLoad(tx, actor, id, dto.version);
      if (op.status !== 'DRAFT' && op.status !== 'READY') {
        throw new BadRequestException(`An operation with status ${op.status} cannot be cancelled`);
      }
      await this.cancelLocked(tx, op.id, actor.companyId, dto.version, dto.reason.trim());
      return op.documentNumber;
    }, TX_OPTIONS);

    await this.log(actor, 'inventory.operation.cancelled', id, { documentNumber, reason: dto.reason.trim() });
    return this.getOperation(actor, id);
  }

  // -------------------------------------------------------------
  // SALES / PURCHASE INTEGRATION
  // -------------------------------------------------------------

  /**
   * Idempotently ensure an open receipt/delivery exists for the outstanding quantities of a confirmed order.
   * Serialized per order with a row lock, so retries and concurrent calls never create duplicates.
   */
  async ensureOperationForOrder(actor: InventoryActor, kind: OrderKind, orderId: string): Promise<{ operation: LinkedOperationRef | null; created: boolean }> {
    const { tenantId, companyId } = actor;
    const type: StockOperationType = kind === 'sales' ? 'DELIVERY' : 'RECEIPT';
    const locations = await this.warehouses.resolveOperationLocations(this.prisma, tenantId, companyId, type, {});

    const result = await this.prisma.$transaction(async (tx) => {
      const locked = kind === 'sales'
        ? await this.ledger.lockSalesOrder(tx, tenantId, companyId, orderId)
        : await this.ledger.lockPurchaseOrder(tx, tenantId, companyId, orderId);
      if (!locked) throw new NotFoundException(kind === 'sales' ? 'Sales order not found' : 'Purchase order not found');
      if (locked.status !== 'CONFIRMED') {
        throw new BadRequestException('Stock documents can only be created for CONFIRMED orders');
      }

      const link = kind === 'sales' ? { salesOrderId: orderId } : { purchaseOrderId: orderId };
      const open = await tx.stockOperation.findFirst({
        where: { companyId, ...link, status: { in: ['DRAFT', 'READY'] } },
        select: { id: true, documentNumber: true, status: true, type: true },
        orderBy: { createdAt: 'asc' },
      });
      if (open) return { operation: open, created: false };

      const lineInclude = {
        product: { select: { productType: true, baseUom: { select: { conversionFactor: true } } } },
        uom: { select: { conversionFactor: true } },
      } as const;
      let partnerId: string;
      let documentRef: string;
      let scheduledDate: Date;
      let orderLines: Array<{ id: string; productId: string | null; uomId: string | null; quantity: Prisma.Decimal; product: { productType: string; baseUom: { conversionFactor: Prisma.Decimal } } | null; uom: { conversionFactor: Prisma.Decimal } | null }>;
      let salesWarehouse: any = null;
      if (kind === 'sales') {
        const order = await tx.salesOrder.findUniqueOrThrow({
          where: { id: orderId },
          select: { customerId: true, documentNumber: true, warehouseId: true },
        });
        partnerId = order.customerId;
        documentRef = order.documentNumber;
        scheduledDate = new Date();
        orderLines = await tx.salesOrderLine.findMany({ where: { salesOrderId: orderId, lineType: 'PRODUCT' }, include: lineInclude, orderBy: { sequence: 'asc' } });

        if (order.warehouseId) {
          salesWarehouse = await tx.warehouse.findUnique({
            where: { id: order.warehouseId },
            include: {
              stockLocation: true,
              outputLocation: true,
              packingLocation: true,
            },
          });
        }
      } else {
        const order = await tx.purchaseOrder.findUniqueOrThrow({
          where: { id: orderId },
          select: { vendorId: true, documentNumber: true, expectedArrivalDate: true },
        });
        partnerId = order.vendorId;
        documentRef = order.documentNumber;
        scheduledDate = order.expectedArrivalDate ?? new Date();
        orderLines = await tx.purchaseOrderLine.findMany({ where: { purchaseOrderId: orderId }, include: lineInclude, orderBy: { sequence: 'asc' } });
      }

      // Services and free-text lines never move stock
      const goods = orderLines.filter((l): l is typeof l & { productId: string; uom: { conversionFactor: Prisma.Decimal } } => Boolean(l.productId && l.uom && l.product?.productType === 'GOODS'));
      const posted = await this.ledger.postedForOrderLines(tx, kind === 'sales' ? 'salesOrderLineId' : 'purchaseOrderLineId', goods.map((l) => l.id));

      const lines: LineCreate[] = [];
      for (const l of goods) {
        const baseFactor = l.product!.baseUom.conversionFactor;
        const ordered = toBaseQuantity(l.quantity, l.uom.conversionFactor, baseFactor);
        const done = posted.get(l.id) ?? ZERO;
        const outstanding = ordered.sub(done);
        if (outstanding.lte(0)) continue;
        lines.push({
          tenantId,
          companyId,
          sequence: lines.length + 1,
          productId: l.productId!,
          uomId: l.uomId!,
          plannedQuantity: done.isZero() ? l.quantity : fromBaseQuantity(outstanding, l.uom.conversionFactor, baseFactor),
          ...(kind === 'sales' ? { salesOrderLineId: l.id } : { purchaseOrderLineId: l.id }),
        });
      }
      if (lines.length === 0) return { operation: null, created: false };

      // Multi-step delivery routing for Sales Orders
      if (kind === 'sales' && salesWarehouse && salesWarehouse.deliverySteps === 'pick_ship' && salesWarehouse.stockLocationId && salesWarehouse.outputLocationId) {
        // Step 1: PICK (Stock -> Output)
        const pickDocNum = await this.repo.generateDocumentNumber(tx, tenantId, companyId, 'INTERNAL_TRANSFER');
        const pickOp = await tx.stockOperation.create({
          data: {
            tenantId,
            companyId,
            documentNumber: pickDocNum,
            type: 'INTERNAL_TRANSFER',
            status: 'READY',
            warehouseId: salesWarehouse.id,
            sourceLocationId: salesWarehouse.stockLocationId,
            destinationLocationId: salesWarehouse.outputLocationId,
            partnerId,
            salesOrderId: orderId,
            stepNumber: 1,
            totalSteps: 2,
            scheduledDate,
            notes: `Pick untuk ${documentRef}`,
            createdById: actor.userId,
            lines: {
              create: lines.map((l) => ({
                tenantId: l.tenantId,
                companyId: l.companyId,
                sequence: l.sequence,
                productId: l.productId,
                uomId: l.uomId,
                plannedQuantity: l.plannedQuantity,
                salesOrderLineId: l.salesOrderLineId,
              })),
            },
          },
          select: { id: true, documentNumber: true, status: true, type: true },
        });

        // Step 2: OUT (Output -> Customer, waiting Pick)
        const outDocNum = await this.repo.generateDocumentNumber(tx, tenantId, companyId, 'DELIVERY');
        await tx.stockOperation.create({
          data: {
            tenantId,
            companyId,
            documentNumber: outDocNum,
            type: 'DELIVERY',
            status: 'DRAFT',
            warehouseId: salesWarehouse.id,
            sourceLocationId: salesWarehouse.outputLocationId,
            destinationLocationId: locations.destinationLocationId,
            partnerId,
            salesOrderId: orderId,
            stepNumber: 2,
            totalSteps: 2,
            chainedPredecessorId: pickOp.id,
            scheduledDate,
            notes: `Pengiriman pelanggan untuk ${documentRef}`,
            createdById: actor.userId,
            lines: {
              create: lines.map((l) => ({
                tenantId: l.tenantId,
                companyId: l.companyId,
                sequence: l.sequence,
                productId: l.productId,
                uomId: l.uomId,
                plannedQuantity: l.plannedQuantity,
                salesOrderLineId: l.salesOrderLineId,
              })),
            },
          },
          select: { id: true, documentNumber: true, status: true, type: true },
        });

        return { operation: pickOp, created: true };
      }

      // Default 1-step operation creation
      const documentNumber = await this.repo.generateDocumentNumber(tx, tenantId, companyId, type);
      const op = await tx.stockOperation.create({
        data: {
          tenantId,
          companyId,
          documentNumber,
          type,
          ...locations,
          partnerId,
          ...link,
          scheduledDate,
          notes: `Dibuat otomatis dari ${documentRef}`,
          createdById: actor.userId,
          lines: { create: lines },
        },
        select: { id: true, documentNumber: true, status: true, type: true },
      });
      return { operation: op, created: true };
    }, TX_OPTIONS);

    if (result.created && result.operation) {
      await this.log(actor, 'inventory.operation.generated', result.operation.id, {
        documentNumber: result.operation.documentNumber,
        source: kind === 'sales' ? 'SalesOrder' : 'PurchaseOrder',
        orderId,
      });
    }
    return result;
  }

  /** Cancel every open operation of an order whose source document was cancelled. Completed operations are kept. */
  async cancelOpenOperationsForOrder(actor: InventoryActor, kind: OrderKind, orderId: string): Promise<number> {
    const link = kind === 'sales' ? { salesOrderId: orderId } : { purchaseOrderId: orderId };
    const open = await this.prisma.stockOperation.findMany({
      where: { tenantId: actor.tenantId, companyId: actor.companyId, ...link, status: { in: ['DRAFT', 'READY'] } },
      select: { id: true },
    });
    let cancelled = 0;
    for (const { id } of open) {
      const done = await this.prisma.$transaction(async (tx) => {
        await this.ledger.lockOperation(tx, actor.tenantId, actor.companyId, id);
        const op = await tx.stockOperation.findUniqueOrThrow({ where: { id }, select: { status: true, version: true, documentNumber: true } });
        if (op.status !== 'DRAFT' && op.status !== 'READY') return null;
        await this.cancelLocked(tx, id, actor.companyId, op.version, 'Source order cancelled');
        return op.documentNumber;
      }, TX_OPTIONS);
      if (done) {
        cancelled++;
        await this.log(actor, 'inventory.operation.cancelled', id, { documentNumber: done, reason: 'source order cancelled' });
      }
    }
    return cancelled;
  }

  // -------------------------------------------------------------
  // HELPERS
  // -------------------------------------------------------------

  private async lockAndLoad(tx: Prisma.TransactionClient, actor: InventoryActor, id: string, version: number) {
    const found = await this.ledger.lockOperation(tx, actor.tenantId, actor.companyId, id);
    if (!found) throw new NotFoundException('Stock operation not found');
    const op = await tx.stockOperation.findUniqueOrThrow({
      where: { id },
      include: { lines: { include: postingLineInclude, orderBy: { sequence: 'asc' } } },
    });
    if (op.version !== version) throw new ConflictException(CONCURRENCY_MESSAGE);
    return op;
  }

  private async bumpStatus(
    tx: Prisma.TransactionClient,
    id: string,
    companyId: string,
    version: number,
    from: Array<'DRAFT' | 'READY'>,
    data: Prisma.StockOperationUncheckedUpdateManyInput,
  ): Promise<void> {
    const res = await tx.stockOperation.updateMany({
      where: { id, companyId, version, status: { in: from } },
      data: { ...data, version: { increment: 1 } },
    });
    if (res.count === 0) throw new ConflictException(CONCURRENCY_MESSAGE);
  }

  private async cancelLocked(tx: Prisma.TransactionClient, id: string, companyId: string, version: number, reason: string): Promise<void> {
    await this.releaseReservations(tx, id, 'RELEASED');
    await this.bumpStatus(tx, id, companyId, version, ['DRAFT', 'READY'], {
      status: 'CANCELLED',
      cancelledAt: new Date(),
      cancelReason: reason,
    });
  }

  private async releaseReservations(tx: Prisma.TransactionClient, operationId: string, status: 'RELEASED' | 'CONSUMED'): Promise<void> {
    await tx.stockReservation.updateMany({
      where: { operationLine: { operationId }, status: 'ACTIVE' },
      data: { status },
    });
  }

  /** Reject when on-hand minus other operations' reservations cannot cover the required base quantities. */
  private async assertAvailable(
    tx: Prisma.TransactionClient,
    companyId: string,
    locationId: string,
    operationId: string | undefined,
    required: Map<string, Prisma.Decimal>,
    lines: Array<{ productId: string; product: { name: string; baseUom: { symbol: string } } }>,
  ): Promise<void> {
    const productIds = Array.from(required.keys());
    const [onHand, reserved, location] = await Promise.all([
      this.ledger.onHandAtLocation(tx, companyId, locationId, productIds),
      this.ledger.reservedAtLocation(tx, companyId, locationId, productIds, operationId),
      tx.stockLocation.findUniqueOrThrow({ where: { id: locationId }, select: { code: true } }),
    ]);
    const shortages: string[] = [];
    for (const [productId, need] of required) {
      const available = (onHand.get(productId) ?? ZERO).sub(reserved.get(productId) ?? ZERO);
      if (available.lt(need)) {
        const line = lines.find((l) => l.productId === productId)!;
        shortages.push(
          `"${line.product.name}": available ${formatQuantity(Prisma.Decimal.max(available, ZERO))} ${line.product.baseUom.symbol}, required ${formatQuantity(need)} ${line.product.baseUom.symbol}`,
        );
      }
    }
    if (shortages.length > 0) {
      throw new BadRequestException(`Insufficient stock at location ${location.code}: ${shortages.join('; ')}`);
    }
  }

  /** Reject over-receipt / over-delivery against the source order lines (no over-receipt policy in Phase 10). */
  private async assertWithinOrder(
    tx: Prisma.TransactionClient,
    actor: InventoryActor,
    op: { salesOrderId: string | null; purchaseOrderId: string | null; lines: Array<{ id: string; salesOrderLineId: string | null; purchaseOrderLineId: string | null; product: { name: string; baseUom: { symbol: string; conversionFactor: Prisma.Decimal } } }> },
    movements: Prisma.StockMovementCreateManyInput[],
  ): Promise<void> {
    const isSales = Boolean(op.salesOrderId);
    const locked = isSales
      ? await this.ledger.lockSalesOrder(tx, actor.tenantId, actor.companyId, op.salesOrderId!)
      : await this.ledger.lockPurchaseOrder(tx, actor.tenantId, actor.companyId, op.purchaseOrderId!);
    if (!locked || locked.status !== 'CONFIRMED') {
      throw new BadRequestException('The source order is no longer CONFIRMED');
    }

    const thisOperation = new Map<string, Prisma.Decimal>();
    for (const m of movements) {
      const line = op.lines.find((l) => l.id === m.operationLineId)!;
      const orderLineId = isSales ? line.salesOrderLineId : line.purchaseOrderLineId;
      if (!orderLineId) continue;
      thisOperation.set(orderLineId, (thisOperation.get(orderLineId) ?? ZERO).add(m.baseQuantity as Prisma.Decimal));
    }
    if (thisOperation.size === 0) return;

    const ids = Array.from(thisOperation.keys());
    const orderLines = isSales
      ? await tx.salesOrderLine.findMany({ where: { id: { in: ids }, salesOrderId: op.salesOrderId! }, select: { id: true, quantity: true, uom: { select: { conversionFactor: true } } } })
      : await tx.purchaseOrderLine.findMany({ where: { id: { in: ids }, purchaseOrderId: op.purchaseOrderId! }, select: { id: true, quantity: true, uom: { select: { conversionFactor: true } } } });
    const posted = await this.ledger.postedForOrderLines(tx, isSales ? 'salesOrderLineId' : 'purchaseOrderLineId', ids);

    for (const [orderLineId, qty] of thisOperation) {
      const orderLine = orderLines.find((l) => l.id === orderLineId);
      const line = op.lines.find((l) => (isSales ? l.salesOrderLineId : l.purchaseOrderLineId) === orderLineId)!;
      if (!orderLine || !orderLine.uom) throw new BadRequestException('Source order line not found');
      const ordered = toBaseQuantity(orderLine.quantity, orderLine.uom.conversionFactor, line.product.baseUom.conversionFactor);
      const remaining = ordered.sub(posted.get(orderLineId) ?? ZERO);
      if (qty.gt(remaining)) {
        throw new BadRequestException(
          `The quantity of "${line.product.name}" exceeds the remaining order quantity: remaining ${formatQuantity(Prisma.Decimal.max(remaining, ZERO))} ${line.product.baseUom.symbol}, done ${formatQuantity(qty)} ${line.product.baseUom.symbol}. Over-${isSales ? 'delivery' : 'receipt'} is not allowed.`,
        );
      }
    }
  }

  private async resolvePartner(tenantId: string, companyId: string, partnerId?: string | null): Promise<string | null> {
    if (!partnerId) return null;
    const partner = await this.prisma.contact.findFirst({ where: { id: partnerId, tenantId, companyId, isActive: true }, select: { id: true } });
    if (!partner) throw new BadRequestException('Partner (contact) not found or inactive in this company');
    return partner.id;
  }

  private async buildLines(tenantId: string, companyId: string, type: StockOperationType, input: StockOperationLineDto[]): Promise<LineCreate[]> {
    const [products, uoms] = await Promise.all([
      this.prisma.product.findMany({
        where: { id: { in: input.map((l) => l.productId) }, tenantId, companyId, isActive: true },
        select: { id: true, name: true, productType: true, baseUom: { select: { categoryId: true } } },
      }),
      this.prisma.uom.findMany({ where: { id: { in: input.map((l) => l.uomId) }, tenantId, isActive: true }, select: { id: true, name: true, categoryId: true } }),
    ]);

    const seen = new Set<string>();
    return input.map((l, idx) => {
      const product = products.find((p) => p.id === l.productId);
      if (!product) throw new BadRequestException('Product not found, inactive, or owned by another company');
      if (product.productType !== 'GOODS') {
        throw new BadRequestException(`The service product "${product.name}" has no stock and cannot be moved`);
      }
      const uom = uoms.find((u) => u.id === l.uomId);
      if (!uom) throw new BadRequestException('Unit of measure not found or inactive');
      if (uom.categoryId !== product.baseUom.categoryId) {
        throw new BadRequestException(`The unit "${uom.name}" does not match the unit category of the product "${product.name}"`);
      }

      if (type === 'ADJUSTMENT') {
        if (seen.has(product.id)) throw new BadRequestException(`The product "${product.name}" appears more than once in the adjustment`);
        seen.add(product.id);
        if (l.countedQuantity === undefined || l.countedQuantity === null) {
          throw new BadRequestException(`The counted quantity for "${product.name}" is required`);
        }
        return {
          tenantId,
          companyId,
          sequence: idx + 1,
          productId: product.id,
          uomId: uom.id,
          plannedQuantity: ZERO,
          doneQuantity: ZERO,
          countedQuantity: new Prisma.Decimal(l.countedQuantity),
          lotId: l.lotId || null,
          lotNumberSnapshot: l.lotNumber?.trim() || null,
        };
      }

      if (!(l.plannedQuantity > 0)) throw new BadRequestException(`The planned quantity of "${product.name}" must be greater than 0`);
      return {
        tenantId,
        companyId,
        sequence: idx + 1,
        productId: product.id,
        uomId: uom.id,
        plannedQuantity: new Prisma.Decimal(l.plannedQuantity),
        doneQuantity: new Prisma.Decimal(l.doneQuantity ?? 0),
        lotId: l.lotId || null,
        lotNumberSnapshot: l.lotNumber?.trim() || null,
      };
    });
  }


  /**
   * Return Picking (Odoo 19 parity: stock.return.picking)
   * Creates a draft return transfer reversing source and destination locations.
   */
  async createReturn(actor: InventoryActor, id: string, dto: CreateReturnOperationDto): Promise<StockOperationDetailDto> {
    const { tenantId, companyId, userId } = actor;

    const sourceOp = await this.prisma.stockOperation.findFirst({
      where: { id, tenantId, companyId },
      include: {
        lines: {
          include: {
            product: { select: { id: true, name: true, baseUomId: true } },
            uom: true,
          },
        },
        returns: {
          where: { status: { not: 'CANCELLED' } },
          include: { lines: true },
        },
      },
    });

    if (!sourceOp) throw new NotFoundException('Stock operation not found');
    if (sourceOp.status !== 'DONE') {
      throw new BadRequestException('Only completed (DONE) operations can be returned');
    }
    if (sourceOp.type === 'ADJUSTMENT') {
      throw new BadRequestException('Inventory adjustments cannot be returned. Create a new adjustment instead.');
    }

    // Determine return operation type and inverted locations
    let returnType: StockOperationType;
    let sourceLocationId: string;
    let destinationLocationId: string;

    if (sourceOp.type === 'DELIVERY') {
      // Customer Delivery -> Customer Return (RECEIPT: Customer -> Internal)
      returnType = 'RECEIPT';
      sourceLocationId = sourceOp.destinationLocationId; // Customer location
      destinationLocationId = sourceOp.sourceLocationId; // Internal warehouse location
    } else if (sourceOp.type === 'RECEIPT') {
      // Vendor Receipt -> Vendor Return (DELIVERY: Internal -> Supplier)
      returnType = 'DELIVERY';
      sourceLocationId = sourceOp.destinationLocationId; // Internal warehouse location
      destinationLocationId = sourceOp.sourceLocationId; // Supplier location
    } else if (sourceOp.type === 'INTERNAL_TRANSFER') {
      // Internal Transfer -> Reversed Internal Transfer
      returnType = 'INTERNAL_TRANSFER';
      sourceLocationId = sourceOp.destinationLocationId;
      destinationLocationId = sourceOp.sourceLocationId;
    } else {
      throw new BadRequestException(`Operation type ${sourceOp.type} cannot be returned`);
    }

    // Map existing returned quantities per original line
    const alreadyReturnedMap = new Map<string, Prisma.Decimal>();
    for (const ret of sourceOp.returns) {
      for (const line of ret.lines) {
        if (line.returnOfLineId) {
          const prev = alreadyReturnedMap.get(line.returnOfLineId) ?? new Prisma.Decimal(0);
          alreadyReturnedMap.set(line.returnOfLineId, prev.add(line.plannedQuantity));
        }
      }
    }

    // Validate requested return lines
    const returnLinesData: Prisma.StockOperationLineCreateManyOperationInput[] = [];
    const sourceLinesMap = new Map(sourceOp.lines.map((l) => [l.id, l]));

    for (let seq = 0; seq < dto.lines.length; seq++) {
      const req = dto.lines[seq];
      const sourceLine = sourceLinesMap.get(req.lineId);
      if (!sourceLine) {
        throw new BadRequestException(`Line ID "${req.lineId}" does not belong to the original operation`);
      }

      const returnQty = new Prisma.Decimal(req.quantity);
      if (returnQty.lte(0)) {
        throw new BadRequestException(`Return quantity for "${sourceLine.product.name}" must be greater than zero`);
      }

      const originalDone = sourceLine.doneQuantity;
      const alreadyReturned = alreadyReturnedMap.get(sourceLine.id) ?? new Prisma.Decimal(0);
      const remainingReturnable = originalDone.sub(alreadyReturned);

      if (returnQty.gt(remainingReturnable)) {
        throw new BadRequestException(
          `Cannot return ${returnQty.toString()} of "${sourceLine.product.name}". Max returnable is ${remainingReturnable.toString()} (${originalDone.toString()} done - ${alreadyReturned.toString()} already returned).`,
        );
      }

      returnLinesData.push({
        tenantId,
        companyId,
        sequence: seq + 1,
        productId: sourceLine.productId,
        uomId: sourceLine.uomId,
        plannedQuantity: returnQty,
        doneQuantity: returnQty,
        lotId: req.lotNumber ? undefined : sourceLine.lotId,
        lotNumberSnapshot: req.lotNumber ? req.lotNumber.trim() : sourceLine.lotNumberSnapshot,
        returnOfLineId: sourceLine.id,
        salesOrderLineId: sourceLine.salesOrderLineId,
        purchaseOrderLineId: sourceLine.purchaseOrderLineId,
      });
    }

    const returnOpId = await this.prisma.$transaction(async (tx) => {
      const documentNumber = await this.repo.generateDocumentNumber(tx, tenantId, companyId, returnType);
      const created = await tx.stockOperation.create({
        data: {
          tenantId,
          companyId,
          documentNumber,
          type: returnType,
          status: 'DRAFT',
          warehouseId: sourceOp.warehouseId,
          sourceLocationId,
          destinationLocationId,
          partnerId: sourceOp.partnerId,
          salesOrderId: sourceOp.salesOrderId,
          purchaseOrderId: sourceOp.purchaseOrderId,
          returnOfId: sourceOp.id,
          origin: `Return of ${sourceOp.documentNumber}`,
          notes: dto.notes?.trim() || `Return of ${sourceOp.documentNumber}`,
          createdById: userId,
          lines: {
            create: returnLinesData,
          },
        },
      });
      return created.id;
    });

    await this.log(actor, 'inventory.operation.return_created', returnOpId, {
      returnOfId: sourceOp.id,
      returnOfDocumentNumber: sourceOp.documentNumber,
      returnType,
    });

    const result = await this.getOperation(actor, returnOpId);
    return result;
  }

  private async log(actor: InventoryActor, action: string, entityId: string, payload: Record<string, unknown>): Promise<void> {
    await this.audit.log({ tenantId: actor.tenantId, companyId: actor.companyId, userId: actor.userId, action, entity: 'StockOperation', entityId, payload });
  }
}
