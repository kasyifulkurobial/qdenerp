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
import {
  ZERO,
  formatQuantity,
  fromBaseQuantity,
  toBaseQuantity,
} from './inventory.constants';
import {
  CancelStockOperationDto,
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

const CONCURRENCY_MESSAGE = 'Konflik konkurensi: dokumen telah diubah oleh pengguna lain. Muat ulang data lalu coba lagi.';
const TX_OPTIONS = { timeout: 20000, maxWait: 10000 };

/** Operations that take stock out of an owned source location. */
const OUTGOING_TYPES: StockOperationType[] = ['DELIVERY', 'INTERNAL_TRANSFER'];

const postingLineInclude = {
  product: {
    select: {
      name: true,
      baseUomId: true,
      baseUom: { select: { symbol: true, conversionFactor: true } },
    },
  },
  uom: { select: { conversionFactor: true } },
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
  ) {}

  // -------------------------------------------------------------
  // QUERIES
  // -------------------------------------------------------------

  async getOperation(actor: InventoryActor, id: string): Promise<StockOperationDetailDto> {
    const op = await this.repo.findDetail(this.prisma, actor.tenantId, actor.companyId, id);
    if (!op) throw new NotFoundException('Operasi stok tidak ditemukan');
    return op;
  }

  async getOperationType(actor: InventoryActor, id: string): Promise<StockOperationType> {
    const op = await this.prisma.stockOperation.findFirst({
      where: { id, tenantId: actor.tenantId, companyId: actor.companyId },
      select: { type: true },
    });
    if (!op) throw new NotFoundException('Operasi stok tidak ditemukan');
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
      throw new BadRequestException('Alasan penyesuaian stok wajib dipilih');
    }
    const locations = await this.warehouses.resolveOperationLocations(this.prisma, tenantId, companyId, dto.type, dto);
    const partnerId = await this.resolvePartner(tenantId, companyId, dto.partnerId);
    const lines = await this.buildLines(tenantId, companyId, dto.type, dto.lines);

    const id = await this.prisma.$transaction(async (tx) => {
      const documentNumber = await this.repo.generateDocumentNumber(tx, tenantId, companyId, dto.type);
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
    if (!existing) throw new NotFoundException('Operasi stok tidak ditemukan');
    if (existing.status !== 'DRAFT') {
      throw new BadRequestException(
        existing.status === 'READY'
          ? 'Operasi berstatus SIAP. Batalkan reservasi terlebih dahulu untuk mengubahnya.'
          : `Operasi berstatus ${existing.status} tidak dapat diubah`,
      );
    }
    if (existing.version !== dto.version) throw new ConflictException(CONCURRENCY_MESSAGE);
    if (dto.lines && (existing.salesOrderId || existing.purchaseOrderId)) {
      throw new BadRequestException('Baris operasi yang berasal dari pesanan tidak dapat diubah. Isi kuantitas diproses saat validasi.');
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
      if (op.status !== 'DRAFT') throw new BadRequestException('Hanya operasi berstatus DRAFT yang dapat ditandai siap');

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
      if (op.status !== 'READY') throw new BadRequestException('Hanya operasi berstatus SIAP yang dapat dikembalikan ke DRAFT');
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
          throw new ConflictException(`Operasi ${op.documentNumber} sudah berstatus ${op.status} dan tidak dapat divalidasi lagi`);
        }

        const overrides = new Map<string, Prisma.Decimal>();
        for (const l of dto.lines ?? []) {
          if (!op.lines.some((line) => line.id === l.lineId)) {
            throw new BadRequestException('Baris operasi tidak ditemukan pada dokumen ini');
          }
          overrides.set(l.lineId, new Prisma.Decimal(l.doneQuantity));
        }

        await this.ledger.lockProducts(tx, companyId, op.lines.map((l) => l.productId));

        const movements: Prisma.StockMovementCreateManyInput[] = [];
        const doneByLine = new Map<string, Prisma.Decimal>();
        const now = new Date();
        const movement = (
          line: (typeof op.lines)[number],
          quantity: Prisma.Decimal,
          uomId: string,
          baseQuantity: Prisma.Decimal,
          sourceLocationId: string,
          destinationLocationId: string,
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
              throw new BadRequestException(`Kuantitas hitung fisik untuk "${line.product.name}" belum diisi`);
            }
            const counted = toBaseQuantity(line.countedQuantity, line.uom.conversionFactor, line.product.baseUom.conversionFactor);
            const reservedQty = reserved.get(line.productId) ?? ZERO;
            if (counted.lt(reservedQty)) {
              throw new BadRequestException(
                `Hasil hitung "${line.product.name}" (${formatQuantity(counted)} ${line.product.baseUom.symbol}) lebih kecil dari stok yang sudah dicadangkan (${formatQuantity(reservedQty)}). Batalkan reservasi terkait terlebih dahulu.`,
              );
            }
            const diff = counted.sub(onHand.get(line.productId) ?? ZERO);
            if (diff.isZero()) continue;
            const abs = diff.abs();
            const [from, to] = diff.gt(0)
              ? [op.sourceLocationId, op.destinationLocationId]
              : [op.destinationLocationId, op.sourceLocationId];
            movements.push(movement(line, abs.toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP), line.product.baseUomId, abs, from, to));
          }
        } else {
          const required = new Map<string, Prisma.Decimal>();
          for (const line of op.lines) {
            const done = overrides.get(line.id) ?? line.doneQuantity;
            doneByLine.set(line.id, done);
            if (done.lte(0)) continue;
            const base = toBaseQuantity(done, line.uom.conversionFactor, line.product.baseUom.conversionFactor);
            required.set(line.productId, (required.get(line.productId) ?? ZERO).add(base));
            movements.push(movement(line, done, line.uomId, base, op.sourceLocationId, op.destinationLocationId));
          }
          if (movements.length === 0) {
            throw new BadRequestException('Isi kuantitas diproses minimal pada satu baris sebelum validasi');
          }
          if (OUTGOING_TYPES.includes(op.type)) {
            await this.assertAvailable(tx, companyId, op.sourceLocationId, op.id, required, op.lines);
          }
          if (op.salesOrderId || op.purchaseOrderId) {
            await this.assertWithinOrder(tx, actor, op, movements);
          }
        }

        for (const [lineId, done] of doneByLine) {
          await tx.stockOperationLine.update({ where: { id: lineId }, data: { doneQuantity: done } });
        }
        if (movements.length > 0) await tx.stockMovement.createMany({ data: movements });
        await this.releaseReservations(tx, op.id, 'CONSUMED');

        let backorderId: string | null = null;
        if (op.type !== 'ADJUSTMENT' && dto.createBackorder !== false) {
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
            const documentNumber = await this.repo.generateDocumentNumber(tx, tenantId, companyId, op.type);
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
        return { documentNumber: op.documentNumber, type: op.type, movements: movements.length, backorderId };
      }, TX_OPTIONS);
    } catch (err) {
      // The unique movement-per-line key is the last line of defence against double posting
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new ConflictException('Operasi ini sudah diposting oleh proses lain');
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
    if (req.lines.length === 0) throw new BadRequestException('Dokumen stok tidak memiliki baris');
    const location = await tx.stockLocation.findFirst({
      where: { id: req.locationId, tenantId, companyId, isActive: true, type: 'INTERNAL' },
      select: { id: true, warehouseId: true },
    });
    if (!location) throw new BadRequestException('Lokasi stok tidak ditemukan, tidak aktif, atau bukan lokasi internal perusahaan ini');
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
      if (!product || product.productType !== 'GOODS') throw new BadRequestException('Hanya produk barang milik perusahaan ini yang dapat dipindahkan stoknya');
      if (!uom || uom.categoryId !== product.baseUom.categoryId) throw new BadRequestException(`Satuan tidak sesuai dengan produk "${product.name}"`);
      if (!l.quantity.gt(0)) throw new BadRequestException(`Kuantitas "${product.name}" harus lebih besar dari 0`);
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
    return { operationId: op.id, documentNumber, lineIds: op.lines.map((l) => l.id) };
  }

  async cancel(actor: InventoryActor, id: string, dto: CancelStockOperationDto): Promise<StockOperationDetailDto> {
    const documentNumber = await this.prisma.$transaction(async (tx) => {
      const op = await this.lockAndLoad(tx, actor, id, dto.version);
      if (op.status !== 'DRAFT' && op.status !== 'READY') {
        throw new BadRequestException(`Operasi berstatus ${op.status} tidak dapat dibatalkan`);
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
      if (!locked) throw new NotFoundException(kind === 'sales' ? 'Pesanan penjualan tidak ditemukan' : 'Pesanan pembelian tidak ditemukan');
      if (locked.status !== 'CONFIRMED') {
        throw new BadRequestException('Dokumen stok hanya dapat dibuat untuk pesanan berstatus CONFIRMED');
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
      let orderLines: Array<{ id: string; productId: string | null; uomId: string; quantity: Prisma.Decimal; product: { productType: string; baseUom: { conversionFactor: Prisma.Decimal } } | null; uom: { conversionFactor: Prisma.Decimal } }>;
      if (kind === 'sales') {
        const order = await tx.salesOrder.findUniqueOrThrow({ where: { id: orderId }, select: { customerId: true, documentNumber: true } });
        partnerId = order.customerId;
        documentRef = order.documentNumber;
        scheduledDate = new Date();
        orderLines = await tx.salesOrderLine.findMany({ where: { salesOrderId: orderId }, include: lineInclude, orderBy: { sequence: 'asc' } });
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
      const goods = orderLines.filter((l) => l.productId && l.product?.productType === 'GOODS');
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
          uomId: l.uomId,
          plannedQuantity: done.isZero() ? l.quantity : fromBaseQuantity(outstanding, l.uom.conversionFactor, baseFactor),
          ...(kind === 'sales' ? { salesOrderLineId: l.id } : { purchaseOrderLineId: l.id }),
        });
      }
      if (lines.length === 0) return { operation: null, created: false };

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
        await this.cancelLocked(tx, id, actor.companyId, op.version, 'Pesanan sumber dibatalkan');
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
    if (!found) throw new NotFoundException('Operasi stok tidak ditemukan');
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
          `"${line.product.name}": tersedia ${formatQuantity(Prisma.Decimal.max(available, ZERO))} ${line.product.baseUom.symbol}, dibutuhkan ${formatQuantity(need)} ${line.product.baseUom.symbol}`,
        );
      }
    }
    if (shortages.length > 0) {
      throw new BadRequestException(`Stok tidak mencukupi di lokasi ${location.code}: ${shortages.join('; ')}`);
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
      throw new BadRequestException('Pesanan sumber tidak lagi berstatus CONFIRMED');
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
      if (!orderLine) throw new BadRequestException('Baris pesanan sumber tidak ditemukan');
      const ordered = toBaseQuantity(orderLine.quantity, orderLine.uom.conversionFactor, line.product.baseUom.conversionFactor);
      const remaining = ordered.sub(posted.get(orderLineId) ?? ZERO);
      if (qty.gt(remaining)) {
        throw new BadRequestException(
          `Kuantitas "${line.product.name}" melebihi sisa pesanan: sisa ${formatQuantity(Prisma.Decimal.max(remaining, ZERO))} ${line.product.baseUom.symbol}, diproses ${formatQuantity(qty)} ${line.product.baseUom.symbol}. ${isSales ? 'Pengiriman' : 'Penerimaan'} berlebih tidak diizinkan.`,
        );
      }
    }
  }

  private async resolvePartner(tenantId: string, companyId: string, partnerId?: string | null): Promise<string | null> {
    if (!partnerId) return null;
    const partner = await this.prisma.contact.findFirst({ where: { id: partnerId, tenantId, companyId, isActive: true }, select: { id: true } });
    if (!partner) throw new BadRequestException('Mitra (kontak) tidak ditemukan atau tidak aktif di perusahaan ini');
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
      if (!product) throw new BadRequestException('Produk tidak ditemukan, tidak aktif, atau milik perusahaan lain');
      if (product.productType !== 'GOODS') {
        throw new BadRequestException(`Produk jasa "${product.name}" tidak memiliki stok dan tidak dapat dipindahkan`);
      }
      const uom = uoms.find((u) => u.id === l.uomId);
      if (!uom) throw new BadRequestException('Satuan ukuran tidak ditemukan atau tidak aktif');
      if (uom.categoryId !== product.baseUom.categoryId) {
        throw new BadRequestException(`Satuan "${uom.name}" tidak sesuai dengan kategori satuan produk "${product.name}"`);
      }

      if (type === 'ADJUSTMENT') {
        if (seen.has(product.id)) throw new BadRequestException(`Produk "${product.name}" tercantum lebih dari sekali dalam penyesuaian`);
        seen.add(product.id);
        if (l.countedQuantity === undefined || l.countedQuantity === null) {
          throw new BadRequestException(`Kuantitas hitung fisik untuk "${product.name}" wajib diisi`);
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
        };
      }

      if (!(l.plannedQuantity > 0)) throw new BadRequestException(`Kuantitas rencana "${product.name}" harus lebih besar dari 0`);
      return {
        tenantId,
        companyId,
        sequence: idx + 1,
        productId: product.id,
        uomId: uom.id,
        plannedQuantity: new Prisma.Decimal(l.plannedQuantity),
        doneQuantity: new Prisma.Decimal(l.doneQuantity ?? 0),
      };
    });
  }

  private async log(actor: InventoryActor, action: string, entityId: string, payload: Record<string, unknown>): Promise<void> {
    await this.audit.log({ tenantId: actor.tenantId, companyId: actor.companyId, userId: actor.userId, action, entity: 'StockOperation', entityId, payload });
  }
}
