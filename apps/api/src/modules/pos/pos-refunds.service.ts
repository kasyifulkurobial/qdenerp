import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { PosOrderDetailDto } from '@nusa-erp/core-manifest';
import { PrismaService } from '../../core/prisma/prisma.service';
import { LedgerService } from '../invoicing/ledger.service';
import { money, sum } from '../invoicing/invoicing.constants';
import { StockOperationsService } from '../inventory/stock-operations.service';
import { PosActor } from './pos-access';
import { PosConfigService } from './pos-config.service';
import { PosOrdersService } from './pos-orders.service';
import { PosSessionsService } from './pos-sessions.service';
import { TX, ledgerDate, nextDocumentNumber, requestHash } from './pos.constants';
import { RefundDto } from './dto/pos.dto';

/**
 * Returns and refunds against a completed order. The original order, payments and entries are never
 * edited: the refund is its own document with its own stock receipt and reversing journal entry.
 */
@Injectable()
export class PosRefundsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ledger: LedgerService,
    private readonly stock: StockOperationsService,
    private readonly orders: PosOrdersService,
    private readonly sessions: PosSessionsService,
    private readonly config: PosConfigService,
  ) {}

  async refund(actor: PosActor, orderId: string, dto: RefundDto): Promise<PosOrderDetailDto> {
    const hash = requestHash({ orderId, paymentMethodId: dto.paymentMethodId, sessionId: dto.sessionId ?? null, lines: dto.lines });
    const replay = await this.replay(actor, dto.idempotencyKey, hash, orderId);
    if (replay) return replay;

    if (!dto.confirmed) throw new BadRequestException('Konfirmasi bahwa uang sudah diserahkan atau transfer pengembalian sudah dikirim');
    const method = await this.prisma.posPaymentMethod.findFirst({ where: { id: dto.paymentMethodId, tenantId: actor.tenantId, companyId: actor.companyId, isActive: true }, include: { journal: true } });
    if (!method) throw new BadRequestException('Metode pengembalian dana tidak ditemukan atau tidak aktif');
    const reference = dto.reference?.trim() || null;
    if (method.type === 'CASH' && !dto.sessionId) throw new BadRequestException('Pengembalian tunai harus dibayar dari sesi kasir yang sedang dibuka');
    if (method.type !== 'CASH' && (!reference || reference.length < 3)) throw new BadRequestException('Isi nomor referensi transfer pengembalian dana');
    const seen = new Set<string>();
    for (const l of dto.lines) {
      if (seen.has(l.orderLineId)) throw new BadRequestException('Satu baris pesanan hanya boleh muncul sekali dalam retur');
      seen.add(l.orderLineId);
    }

    let refundId: string;
    try {
      refundId = await this.prisma.$transaction(async (tx) => {
        // Order first, then session: the same lock order as payment verification
        const order = await this.orders.lockOrder(tx, actor, orderId);
        if (order.status !== 'COMPLETED' && order.status !== 'PARTIALLY_REFUNDED') {
          throw new BadRequestException('Hanya transaksi selesai yang belum diretur penuh yang dapat diretur');
        }
        let cashJournal: { id: string; defaultAccountId: string | null } | null = null;
        if (method.type === 'CASH') {
          const session = await this.sessions.lock(tx, actor, dto.sessionId!);
          if (session.status !== 'OPEN') throw new BadRequestException('Sesi kasir untuk pengembalian tunai tidak sedang dibuka');
          this.sessions.assertOwner(actor, session);
          const register = await tx.posRegister.findUniqueOrThrow({ where: { id: session.registerId }, include: { cashJournal: true } });
          cashJournal = register.cashJournal;
        }

        const orderLines = await tx.posOrderLine.findMany({ where: { orderId }, include: { refundLines: { select: { amount: true } } } });
        const register = await tx.posRegister.findUniqueOrThrow({ where: { id: order.registerId } });
        const planned = dto.lines.map((l) => {
          const line = orderLines.find((x) => x.id === l.orderLineId);
          if (!line) throw new BadRequestException('Baris retur tidak ditemukan pada transaksi ini');
          const quantity = new Prisma.Decimal(l.quantity).toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP);
          const remaining = line.quantity.sub(line.refundedQuantity);
          if (quantity.gt(remaining)) {
            throw new BadRequestException(`Kuantitas retur "${line.productNameSnapshot}" melebihi sisa yang dapat diretur (${remaining.toFixed(4).replace(/\.?0+$/, '')})`);
          }
          // The last return of a line takes exactly what is left of its total, so rounding never drifts
          const refundedSoFar = sum(line.refundLines.map((r) => r.amount));
          const amount = quantity.equals(remaining) ? line.totalAmount.sub(refundedSoFar) : money(line.totalAmount.mul(quantity).div(line.quantity));
          return { line, quantity, amount, restock: l.restock && line.productType === 'GOODS' };
        });
        const amount = sum(planned.map((p) => p.amount));
        if (!amount.gt(0)) throw new BadRequestException('Nominal retur harus lebih dari 0');

        const refundNumber = await nextDocumentNumber(tx, actor.tenantId, actor.companyId, 'POS_REFUND', 'POSR');
        const refund = await tx.posRefund.create({
          data: {
            tenantId: actor.tenantId,
            companyId: actor.companyId,
            orderId,
            sessionId: method.type === 'CASH' ? dto.sessionId! : null,
            refundNumber,
            idempotencyKey: dto.idempotencyKey,
            requestHash: hash,
            paymentMethodId: method.id,
            methodType: method.type,
            amount,
            reason: dto.reason.trim(),
            reference,
            createdById: actor.userId,
            lines: { create: planned.map((p) => ({ orderLineId: p.line.id, quantity: p.quantity, amount: p.amount, restock: p.restock })) },
          },
          include: { lines: true },
        });

        // Goods accepted back go into the register's location; damaged goods stay out of stock
        let stockOperationId: string | null = null;
        const restock = planned.filter((p) => p.restock);
        if (restock.length > 0) {
          const posted = await this.stock.postImmediate(tx, actor, {
            type: 'RECEIPT',
            locationId: register.stockLocationId,
            partnerId: order.customerId,
            notes: `Retur POS ${refundNumber} atas ${order.orderNumber}`,
            lines: restock.map((p) => ({ productId: p.line.productId, uomId: p.line.uomId, quantity: p.quantity })),
          });
          stockOperationId = posted.operationId;
          for (const [i, p] of restock.entries()) {
            const refundLine = refund.lines.find((rl) => rl.orderLineId === p.line.id)!;
            await tx.posRefundLine.update({ where: { id: refundLine.id }, data: { stockOperationLineId: posted.lineIds[i] } });
          }
        }

        const journalId = method.type === 'CASH' ? cashJournal!.id : method.journalId!;
        const creditAccountId = method.type === 'CASH' ? cashJournal!.defaultAccountId : method.journal?.defaultAccountId;
        if (!creditAccountId) throw new BadRequestException(`Metode ${method.name} belum memiliki akun kas/bank`);
        const revenue = await this.ledger.accountByRole(tx, actor.companyId, 'SALES_REVENUE');
        const journalEntryId = await this.ledger.post(tx, {
          tenantId: actor.tenantId,
          companyId: actor.companyId,
          journalId,
          sourceKey: `pos:refund:${refund.id}`,
          date: ledgerDate(),
          reference: `Retur POS ${refundNumber} atas ${order.orderNumber}`,
          createdById: actor.userId,
          lines: [
            { accountId: revenue.id, partnerId: order.customerId, label: `Retur penjualan ${order.orderNumber}`, debit: amount },
            { accountId: creditAccountId, label: `Pengembalian dana ${refundNumber}`, credit: amount },
          ],
        });
        await tx.posRefund.update({ where: { id: refund.id }, data: { stockOperationId, journalEntryId } });

        for (const p of planned) {
          await tx.posOrderLine.update({ where: { id: p.line.id }, data: { refundedQuantity: { increment: p.quantity } } });
        }
        const lines = await tx.posOrderLine.findMany({ where: { orderId }, select: { quantity: true, refundedQuantity: true } });
        const fully = lines.every((l) => l.refundedQuantity.gte(l.quantity));
        await tx.posOrder.update({
          where: { id: orderId },
          data: { status: fully ? 'REFUNDED' : 'PARTIALLY_REFUNDED', refundedAmount: { increment: amount }, version: { increment: 1 } },
        });
        return refund.id;
      }, TX);
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002' && String(err.meta?.target ?? '').includes('idempotencyKey')) {
        const winner = await this.replay(actor, dto.idempotencyKey, hash, orderId);
        if (winner) return winner;
      }
      throw err;
    }
    await this.config.log(actor, 'pos.order.refunded', orderId, { refundId, reason: dto.reason.trim(), method: method.name }, 'PosOrder');
    return this.orders.get(actor, orderId);
  }

  private async replay(actor: PosActor, key: string, hash: string, orderId: string): Promise<PosOrderDetailDto | null> {
    const existing = await this.prisma.posRefund.findUnique({
      where: { companyId_idempotencyKey: { companyId: actor.companyId, idempotencyKey: key } },
      select: { orderId: true, requestHash: true, tenantId: true },
    });
    if (!existing || existing.tenantId !== actor.tenantId) return null;
    // Same key and same request: return the stored result instead of refunding twice
    if (existing.orderId !== orderId || existing.requestHash !== hash) throw new ConflictException('Kunci retur ini sudah dipakai untuk permintaan yang berbeda');
    return this.orders.get(actor, orderId);
  }
}
