import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { randomUUID } from 'crypto';
import type { DiningAreaDto, KitchenTicketDto, PageResult, RestaurantOrderDetailDto, RestaurantOrderListItemDto, RestaurantTableDto } from '@nusa-erp/core-manifest';
import { PrismaService } from '../../core/prisma/prisma.service';
import { AuditService } from '../../core/audit/audit.service';
import { PriceResolverService } from '../../core/events/price-resolver.service';
import type { ModuleActor } from '../../core/modules/module-active.guard';
import { money, sum } from '../invoicing/invoicing.constants';
import { PosOrdersService } from '../pos/pos-orders.service';
import { TX, nextDocumentNumber } from '../pos/pos.constants';
import { AreaDto, CancelRestaurantOrderDto, CreateOrderDto, OrderLinesDto, PayOrderDto, QueryRestaurantOrdersDto, SendToKitchenDto, TableDto, TicketStatusDto } from './dto/restaurant.dto';

const CONCURRENCY = 'Pesanan telah diubah oleh pengguna lain. Muat ulang lalu coba lagi.';

/** Allowed kitchen transitions: one step forward at a time; cancellable until served. */
const NEXT: Record<string, string[]> = {
  QUEUED: ['PREPARING', 'CANCELLED'],
  PREPARING: ['READY', 'CANCELLED'],
  READY: ['SERVED', 'CANCELLED'],
  SERVED: [],
  CANCELLED: [],
};

const ticketInclude = {
  order: { select: { orderNumber: true, type: true, table: { select: { name: true } } } },
  lines: { include: { orderLine: { include: { product: { select: { name: true } } } } } },
} satisfies Prisma.KitchenTicketInclude;

function toTicketDto(t: Prisma.KitchenTicketGetPayload<{ include: typeof ticketInclude }>): KitchenTicketDto {
  return {
    id: t.id,
    ticketNumber: t.ticketNumber,
    orderId: t.orderId,
    orderNumber: t.order.orderNumber,
    tableName: t.order.table?.name ?? null,
    orderType: t.order.type,
    status: t.status,
    version: t.version,
    createdAt: t.createdAt.toISOString(),
    updatedAt: t.updatedAt.toISOString(),
    lines: t.lines.map((l) => ({ productName: l.orderLine.product.name, quantity: l.quantity.toFixed(4), note: l.orderLine.note })),
  };
}

/**
 * Restaurant orders, tables and kitchen tickets. Payment and stock are never handled here:
 * an order is paid through the idempotent POS checkout, which posts stock (goods menu items) and the ledger.
 */
@Injectable()
export class RestaurantService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly pricing: PriceResolverService,
    private readonly pos: PosOrdersService,
  ) {}

  // -------------------------------------------------------------
  // AREAS & TABLES
  // -------------------------------------------------------------

  async areas(actor: ModuleActor): Promise<DiningAreaDto[]> {
    const rows = await this.prisma.diningArea.findMany({ where: { tenantId: actor.tenantId, companyId: actor.companyId }, orderBy: [{ sequence: 'asc' }, { name: 'asc' }] });
    return rows.map((a) => ({ id: a.id, name: a.name, sequence: a.sequence, isActive: a.isActive }));
  }

  async createArea(actor: ModuleActor, dto: AreaDto): Promise<DiningAreaDto[]> {
    try {
      const a = await this.prisma.diningArea.create({ data: { tenantId: actor.tenantId, companyId: actor.companyId, name: dto.name.trim(), sequence: dto.sequence ?? 0 } });
      await this.log(actor, 'restaurant.area.created', a.id, { name: a.name }, 'DiningArea');
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') throw new ConflictException(`Area "${dto.name.trim()}" sudah ada`);
      throw err;
    }
    return this.areas(actor);
  }

  async tables(actor: ModuleActor): Promise<RestaurantTableDto[]> {
    const rows = await this.prisma.restaurantTable.findMany({
      where: { tenantId: actor.tenantId, companyId: actor.companyId },
      include: { area: { select: { name: true, sequence: true } }, activeOrder: { select: { id: true, orderNumber: true, guestCount: true, createdAt: true } } },
      orderBy: [{ area: { sequence: 'asc' } }, { name: 'asc' }],
    });
    return rows.map((t) => ({
      id: t.id,
      areaId: t.areaId,
      areaName: t.area.name,
      name: t.name,
      capacity: t.capacity,
      isActive: t.isActive,
      version: t.version,
      activeOrder: t.activeOrder ? { id: t.activeOrder.id, orderNumber: t.activeOrder.orderNumber, guestCount: t.activeOrder.guestCount, openedAt: t.activeOrder.createdAt.toISOString() } : null,
    }));
  }

  async saveTable(actor: ModuleActor, id: string | null, dto: TableDto): Promise<RestaurantTableDto[]> {
    const area = await this.prisma.diningArea.findFirst({ where: { id: dto.areaId, tenantId: actor.tenantId, companyId: actor.companyId }, select: { id: true } });
    if (!area) throw new BadRequestException('Area tidak ditemukan di perusahaan ini');
    try {
      if (id) {
        const current = await this.prisma.restaurantTable.findFirst({ where: { id, tenantId: actor.tenantId, companyId: actor.companyId } });
        if (!current) throw new NotFoundException('Meja tidak ditemukan');
        if (dto.isActive === false && current.activeOrderId) throw new BadRequestException('Meja sedang dipakai pesanan; selesaikan pesanan dulu');
        await this.prisma.restaurantTable.update({ where: { id }, data: { areaId: dto.areaId, name: dto.name.trim(), capacity: dto.capacity, isActive: dto.isActive ?? current.isActive, version: { increment: 1 } } });
      } else {
        await this.prisma.restaurantTable.create({ data: { tenantId: actor.tenantId, companyId: actor.companyId, areaId: dto.areaId, name: dto.name.trim(), capacity: dto.capacity } });
      }
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') throw new ConflictException(`Meja "${dto.name.trim()}" sudah ada`);
      throw err;
    }
    await this.log(actor, id ? 'restaurant.table.updated' : 'restaurant.table.created', id, { name: dto.name.trim(), areaId: dto.areaId }, 'RestaurantTable');
    return this.tables(actor);
  }

  // -------------------------------------------------------------
  // ORDERS
  // -------------------------------------------------------------

  async list(actor: ModuleActor, q: QueryRestaurantOrdersDto): Promise<PageResult<RestaurantOrderListItemDto>> {
    const page = q.page ?? 1;
    const limit = q.limit ?? 20;
    const where: Prisma.RestaurantOrderWhereInput = { tenantId: actor.tenantId, companyId: actor.companyId, ...(q.status ? { status: q.status } : {}) };
    const [total, rows] = await Promise.all([
      this.prisma.restaurantOrder.count({ where }),
      this.prisma.restaurantOrder.findMany({ where, include: this.orderInclude, orderBy: { createdAt: 'desc' }, skip: (page - 1) * limit, take: limit }),
    ]);
    const prices = await this.priceMap(actor, rows);
    return { items: rows.map((o) => this.toListItem(o, prices)), total, page, limit, totalPages: Math.max(1, Math.ceil(total / limit)) };
  }

  async get(actor: ModuleActor, id: string): Promise<RestaurantOrderDetailDto> {
    const o = await this.prisma.restaurantOrder.findFirst({
      where: { id, tenantId: actor.tenantId, companyId: actor.companyId },
      include: { ...this.orderInclude, posOrder: { select: { orderNumber: true, status: true } }, tickets: { include: ticketInclude, orderBy: { createdAt: 'asc' } } },
    });
    if (!o) throw new NotFoundException('Pesanan restoran tidak ditemukan');
    const prices = await this.priceMap(actor, [o]);
    return {
      ...this.toListItem(o, prices),
      tableId: o.tableId,
      registerId: o.registerId,
      version: o.version,
      posOrderId: o.posOrderId,
      posOrderNumber: o.posOrder?.orderNumber ?? null,
      posOrderStatus: o.posOrder?.status ?? null,
      cancelReason: o.cancelReason,
      paidAt: o.paidAt?.toISOString() ?? null,
      lines: o.lines.map((l) => ({
        id: l.id,
        productId: l.productId,
        productName: l.product.name,
        productType: l.product.productType,
        unitPrice: (prices.get(`${o.registerId}:${l.productId}`) ?? l.product.salePrice).toFixed(2),
        quantity: l.quantity.toFixed(4),
        sentQuantity: l.sentQuantity.toFixed(4),
        note: l.note,
      })),
      tickets: o.tickets.map(toTicketDto),
    };
  }

  private readonly orderInclude = {
    table: { select: { name: true } },
    register: { select: { name: true } },
    lines: { orderBy: { sequence: 'asc' }, include: { product: { select: { name: true, productType: true, salePrice: true } } } },
  } satisfies Prisma.RestaurantOrderInclude;

  /** Display estimate only; the POS checkout recomputes the authoritative amount. */
  private async priceMap(actor: ModuleActor, orders: Array<{ registerId: string; lines: Array<{ productId: string }> }>) {
    const result = new Map<string, Prisma.Decimal>();
    for (const registerId of new Set(orders.map((o) => o.registerId))) {
      const ids = Array.from(new Set(orders.filter((o) => o.registerId === registerId).flatMap((o) => o.lines.map((l) => l.productId))));
      const resolved = await this.pricing.resolve(this.prisma, { tenantId: actor.tenantId, companyId: actor.companyId, registerId, productIds: ids, at: new Date() });
      for (const [pid, r] of resolved) result.set(`${registerId}:${pid}`, r.price);
    }
    return result;
  }

  private toListItem(o: Prisma.RestaurantOrderGetPayload<{ include: RestaurantService['orderInclude'] }>, prices: Map<string, Prisma.Decimal>): RestaurantOrderListItemDto {
    const total = sum(o.lines.map((l) => money((prices.get(`${o.registerId}:${l.productId}`) ?? l.product.salePrice).mul(l.quantity))));
    return {
      id: o.id,
      orderNumber: o.orderNumber,
      type: o.type,
      status: o.status,
      tableName: o.table?.name ?? null,
      guestCount: o.guestCount,
      customerName: o.customerName,
      registerName: o.register.name,
      estimatedTotal: total.toFixed(2),
      createdAt: o.createdAt.toISOString(),
    };
  }

  async create(actor: ModuleActor, dto: CreateOrderDto): Promise<RestaurantOrderDetailDto> {
    const register = await this.prisma.posRegister.findFirst({ where: { id: dto.registerId, tenantId: actor.tenantId, companyId: actor.companyId, isActive: true }, select: { id: true } });
    if (!register) throw new BadRequestException('Kasir tidak ditemukan atau nonaktif');
    if (dto.type === 'DINE_IN' && !dto.tableId) throw new BadRequestException('Pesanan makan di tempat memerlukan meja');
    if (dto.type === 'TAKEAWAY' && dto.tableId) throw new BadRequestException('Pesanan bawa pulang tidak memakai meja');
    let id: string;
    try {
      id = await this.prisma.$transaction(async (tx) => {
        const orderNumber = await nextDocumentNumber(tx, actor.tenantId, actor.companyId, 'RESTAURANT_ORDER', 'RST');
        const order = await tx.restaurantOrder.create({
          data: {
            tenantId: actor.tenantId,
            companyId: actor.companyId,
            orderNumber,
            type: dto.type,
            registerId: register.id,
            tableId: dto.tableId ?? null,
            guestCount: dto.guestCount ?? 1,
            customerName: dto.customerName?.trim() || null,
            createdById: actor.userId,
          },
        });
        if (dto.tableId) {
          // Seat the order: only a free, active table of this company can be taken; concurrent seating loses here
          const seated = await tx.restaurantTable.updateMany({
            where: { id: dto.tableId, tenantId: actor.tenantId, companyId: actor.companyId, isActive: true, activeOrderId: null },
            data: { activeOrderId: order.id, version: { increment: 1 } },
          });
          if (seated.count === 0) throw new ConflictException('Meja tidak tersedia: sudah dipakai pesanan lain atau tidak aktif');
        }
        return order.id;
      }, TX);
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') throw new ConflictException('Meja baru saja dipakai pesanan lain');
      throw err;
    }
    await this.log(actor, 'restaurant.order.created', id, { type: dto.type, tableId: dto.tableId ?? null });
    return this.get(actor, id);
  }

  /** Replace the order lines; quantities already sent to the kitchen cannot be reduced or removed. */
  async setLines(actor: ModuleActor, id: string, dto: OrderLinesDto): Promise<RestaurantOrderDetailDto> {
    const productIds = Array.from(new Set(dto.lines.map((l) => l.productId)));
    const products = await this.prisma.product.findMany({ where: { id: { in: productIds }, tenantId: actor.tenantId, companyId: actor.companyId, isActive: true, canBeSold: true }, select: { id: true } });
    if (products.length !== productIds.length) throw new BadRequestException('Menu tidak ditemukan, tidak aktif, atau tidak dijual');
    await this.prisma.$transaction(async (tx) => {
      const order = await this.lock(tx, actor, id);
      if (order.status !== 'OPEN') throw new BadRequestException('Pesanan sudah ditutup');
      if (order.version !== dto.version) throw new ConflictException(CONCURRENCY);
      if (order.posOrderId) throw new BadRequestException('Pembayaran sudah dimulai; isi pesanan tidak dapat diubah');
      const existing = await tx.restaurantOrderLine.findMany({ where: { orderId: id } });
      for (const line of existing) {
        const next = dto.lines.find((l) => l.id === line.id);
        if (line.sentQuantity.gt(0) && (!next || new Prisma.Decimal(next.quantity).lt(line.sentQuantity) || next.productId !== line.productId)) {
          throw new BadRequestException('Item yang sudah dikirim ke dapur tidak dapat dihapus atau dikurangi. Batalkan tiket dapurnya terlebih dahulu.');
        }
      }
      for (const l of dto.lines) if (l.id && !existing.some((e) => e.id === l.id)) throw new BadRequestException('Baris pesanan tidak ditemukan');
      const keep = new Set(dto.lines.map((l) => l.id).filter(Boolean));
      await tx.restaurantOrderLine.deleteMany({ where: { orderId: id, id: { notIn: Array.from(keep) as string[] }, sentQuantity: 0 } });
      for (const [i, l] of dto.lines.entries()) {
        const data = { sequence: i + 1, productId: l.productId, quantity: new Prisma.Decimal(l.quantity), note: l.note?.trim() || null };
        if (l.id) await tx.restaurantOrderLine.update({ where: { id: l.id }, data });
        else await tx.restaurantOrderLine.create({ data: { ...data, orderId: id } });
      }
      await tx.restaurantOrder.update({ where: { id }, data: { version: { increment: 1 } } });
    }, TX);
    return this.get(actor, id);
  }

  /** One ticket for the quantities not yet sent. The send key makes a retry or double click return the same ticket. */
  async send(actor: ModuleActor, id: string, dto: SendToKitchenDto): Promise<RestaurantOrderDetailDto> {
    const existing = await this.prisma.kitchenTicket.findUnique({ where: { companyId_sendKey: { companyId: actor.companyId, sendKey: dto.sendKey } }, select: { orderId: true } });
    if (existing) {
      if (existing.orderId !== id) throw new ConflictException('Kunci pengiriman sudah dipakai pesanan lain');
      return this.get(actor, id);
    }
    let ticketId: string;
    try {
      ticketId = await this.prisma.$transaction(async (tx) => {
        const order = await this.lock(tx, actor, id);
        if (order.status !== 'OPEN') throw new BadRequestException('Pesanan sudah ditutup');
        if (order.version !== dto.version) throw new ConflictException(CONCURRENCY);
        const lines = await tx.restaurantOrderLine.findMany({ where: { orderId: id }, orderBy: { sequence: 'asc' } });
        const pending = lines.filter((l) => l.quantity.gt(l.sentQuantity));
        if (pending.length === 0) throw new BadRequestException('Tidak ada item baru untuk dikirim ke dapur');
        const ticketNumber = await nextDocumentNumber(tx, actor.tenantId, actor.companyId, 'KITCHEN_TICKET', 'KOT');
        const ticket = await tx.kitchenTicket.create({
          data: {
            tenantId: actor.tenantId,
            companyId: actor.companyId,
            orderId: id,
            ticketNumber,
            sendKey: dto.sendKey,
            lines: { create: pending.map((l) => ({ orderLineId: l.id, quantity: l.quantity.sub(l.sentQuantity) })) },
          },
        });
        for (const l of pending) await tx.restaurantOrderLine.update({ where: { id: l.id }, data: { sentQuantity: l.quantity } });
        await tx.restaurantOrder.update({ where: { id }, data: { version: { increment: 1 } } });
        return ticket.id;
      }, TX);
    } catch (err) {
      // Same key committed concurrently: the first request's ticket stands
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002' && String(err.meta?.target ?? '').includes('sendKey')) return this.get(actor, id);
      throw err;
    }
    await this.log(actor, 'restaurant.ticket.created', ticketId, { orderId: id }, 'KitchenTicket');
    return this.get(actor, id);
  }

  // -------------------------------------------------------------
  // KITCHEN
  // -------------------------------------------------------------

  async kitchen(actor: ModuleActor): Promise<KitchenTicketDto[]> {
    const since = new Date(Date.now() - 2 * 3600e3);
    const rows = await this.prisma.kitchenTicket.findMany({
      where: { tenantId: actor.tenantId, companyId: actor.companyId, OR: [{ status: { in: ['QUEUED', 'PREPARING', 'READY'] } }, { status: 'SERVED', updatedAt: { gte: since } }] },
      include: ticketInclude,
      orderBy: { createdAt: 'asc' },
      take: 200,
    });
    return rows.map(toTicketDto);
  }

  async setTicketStatus(actor: ModuleActor, ticketId: string, dto: TicketStatusDto): Promise<KitchenTicketDto> {
    const t = await this.prisma.kitchenTicket.findFirst({ where: { id: ticketId, tenantId: actor.tenantId, companyId: actor.companyId } });
    if (!t) throw new NotFoundException('Tiket dapur tidak ditemukan');
    if (!NEXT[t.status]!.includes(dto.status)) throw new BadRequestException(`Status tiket tidak dapat berubah dari ${t.status} ke ${dto.status}`);
    if (dto.status === 'CANCELLED' && !actor.can('restaurant.orders.manage')) throw new ForbiddenException('Pembatalan tiket memerlukan izin kelola pesanan');
    await this.prisma.$transaction(async (tx) => {
      const res = await tx.kitchenTicket.updateMany({ where: { id: ticketId, version: dto.version, status: t.status }, data: { status: dto.status, version: { increment: 1 } } });
      if (res.count === 0) throw new ConflictException('Tiket telah diubah oleh pengguna lain. Muat ulang layar dapur.');
      if (dto.status === 'CANCELLED') {
        // Cancelled quantities can be changed or sent again
        const lines = await tx.kitchenTicketLine.findMany({ where: { ticketId } });
        for (const l of lines) await tx.restaurantOrderLine.update({ where: { id: l.orderLineId }, data: { sentQuantity: { decrement: l.quantity } } });
      }
    }, TX);
    await this.log(actor, 'restaurant.ticket.status_changed', ticketId, { from: t.status, to: dto.status }, 'KitchenTicket');
    const fresh = await this.prisma.kitchenTicket.findUniqueOrThrow({ where: { id: ticketId }, include: ticketInclude });
    return toTicketDto(fresh);
  }

  // -------------------------------------------------------------
  // PAYMENT (through POS) AND CLOSING
  // -------------------------------------------------------------

  async pay(actor: ModuleActor, id: string, dto: PayOrderDto): Promise<RestaurantOrderDetailDto> {
    if (!actor.can('pos.sell')) throw new ForbiddenException('Menagih pesanan memerlukan izin berjualan di kasir POS');
    const order = await this.prisma.restaurantOrder.findFirst({ where: { id, tenantId: actor.tenantId, companyId: actor.companyId }, include: { lines: true } });
    if (!order) throw new NotFoundException('Pesanan restoran tidak ditemukan');
    if (order.status !== 'OPEN') throw new BadRequestException('Pesanan sudah ditutup');
    if (order.version !== dto.version) throw new ConflictException(CONCURRENCY);
    if (order.lines.length === 0) throw new BadRequestException('Pesanan belum berisi menu');
    const session = await this.prisma.posSession.findFirst({ where: { id: dto.sessionId, tenantId: actor.tenantId, companyId: actor.companyId }, select: { registerId: true } });
    if (!session || session.registerId !== order.registerId) throw new BadRequestException('Gunakan sesi kasir yang sedang dibuka pada kasir pesanan ini');

    // One idempotency key per order: every attempt reuses it, so the POS can never charge it twice
    let paymentKey = order.paymentKey;
    if (!paymentKey) {
      paymentKey = randomUUID();
      const res = await this.prisma.restaurantOrder.updateMany({ where: { id, version: dto.version, paymentKey: null }, data: { paymentKey } });
      if (res.count === 0) throw new ConflictException(CONCURRENCY);
    }
    const posOrder = await this.pos.checkout(actor, {
      idempotencyKey: paymentKey,
      sessionId: dto.sessionId,
      customerId: null,
      lines: order.lines.sort((a, b) => a.sequence - b.sequence).map((l) => ({ productId: l.productId, quantity: Number(l.quantity) })),
      payments: dto.payments,
    });
    await this.prisma.restaurantOrder.updateMany({ where: { id, posOrderId: null }, data: { posOrderId: posOrder.id } });
    await this.log(actor, 'restaurant.order.charged', id, { posOrderId: posOrder.id, posStatus: posOrder.status });
    return this.settle(actor, id);
  }

  /** Close the order once its POS order is completed; a cancelled POS draft frees the order for a new attempt. */
  async settle(actor: ModuleActor, id: string): Promise<RestaurantOrderDetailDto> {
    await this.prisma.$transaction(async (tx) => {
      const order = await this.lock(tx, actor, id);
      if (order.status !== 'OPEN' || !order.posOrderId) return;
      const posOrder = await tx.posOrder.findUniqueOrThrow({ where: { id: order.posOrderId }, select: { status: true } });
      if (posOrder.status === 'COMPLETED') {
        await tx.restaurantOrder.update({ where: { id }, data: { status: 'PAID', paidAt: new Date(), version: { increment: 1 } } });
        await tx.restaurantTable.updateMany({ where: { activeOrderId: id }, data: { activeOrderId: null, version: { increment: 1 } } });
      } else if (posOrder.status === 'CANCELLED') {
        await tx.restaurantOrder.update({ where: { id }, data: { posOrderId: null, paymentKey: null, version: { increment: 1 } } });
      }
    }, TX);
    return this.get(actor, id);
  }

  async cancel(actor: ModuleActor, id: string, dto: CancelRestaurantOrderDto): Promise<RestaurantOrderDetailDto> {
    await this.prisma.$transaction(async (tx) => {
      const order = await this.lock(tx, actor, id);
      if (order.status !== 'OPEN') throw new BadRequestException('Pesanan sudah ditutup');
      if (order.version !== dto.version) throw new ConflictException(CONCURRENCY);
      if (order.posOrderId) throw new BadRequestException('Pesanan sedang dibayar di POS. Batalkan transaksi POS-nya terlebih dahulu, lalu periksa pembayaran.');
      await tx.kitchenTicket.updateMany({ where: { orderId: id, status: { in: ['QUEUED', 'PREPARING', 'READY'] } }, data: { status: 'CANCELLED', version: { increment: 1 } } });
      await tx.restaurantOrder.update({ where: { id }, data: { status: 'CANCELLED', cancelReason: dto.reason.trim(), version: { increment: 1 } } });
      await tx.restaurantTable.updateMany({ where: { activeOrderId: id }, data: { activeOrderId: null, version: { increment: 1 } } });
    }, TX);
    await this.log(actor, 'restaurant.order.cancelled', id, { reason: dto.reason.trim() });
    return this.get(actor, id);
  }

  /** Smart Button counts for a POS order. */
  async forPosOrder(actor: ModuleActor, posOrderId: string): Promise<{ orderId: string | null; orderNumber: string | null; ticketCount: number }> {
    const o = await this.prisma.restaurantOrder.findFirst({ where: { posOrderId, tenantId: actor.tenantId, companyId: actor.companyId }, select: { id: true, orderNumber: true, _count: { select: { tickets: true } } } });
    return { orderId: o?.id ?? null, orderNumber: o?.orderNumber ?? null, ticketCount: o?._count.tickets ?? 0 };
  }

  private async lock(tx: Prisma.TransactionClient, actor: ModuleActor, id: string) {
    const rows = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM mod_restaurant_orders WHERE id = ${id} AND "tenantId" = ${actor.tenantId} AND "companyId" = ${actor.companyId} FOR UPDATE`;
    if (rows.length === 0) throw new NotFoundException('Pesanan restoran tidak ditemukan');
    return tx.restaurantOrder.findUniqueOrThrow({ where: { id } });
  }

  private async log(actor: ModuleActor, action: string, entityId: string | null, payload: Record<string, unknown>, entity = 'RestaurantOrder'): Promise<void> {
    await this.audit.log({ tenantId: actor.tenantId, companyId: actor.companyId, userId: actor.userId, action, entity, entityId, payload });
  }
}

