import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { cashRoundingOf } from '@nusa-erp/core-manifest';
import { lineUntaxed } from '../../core/taxes/tax-amounts';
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

    if (!dto.confirmed) throw new BadRequestException('Confirm that the money was handed over or the refund transfer was sent');
    const method = await this.prisma.posPaymentMethod.findFirst({ where: { id: dto.paymentMethodId, tenantId: actor.tenantId, companyId: actor.companyId, isActive: true }, include: { journal: true } });
    if (!method) throw new BadRequestException('The refund method was not found or is not active');
    const reference = dto.reference?.trim() || null;
    if (method.type === 'CASH' && !dto.sessionId) throw new BadRequestException('A cash refund must be paid from an open session');
    if (method.type !== 'CASH' && (!reference || reference.length < 3)) throw new BadRequestException('Enter the reference number of the refund transfer');
    const seen = new Set<string>();
    for (const l of dto.lines) {
      if (seen.has(l.orderLineId)) throw new BadRequestException('An order line may appear only once in a refund');
      seen.add(l.orderLineId);
    }

    let refundId: string;
    try {
      refundId = await this.prisma.$transaction(async (tx) => {
        // Order first, then session: the same lock order as payment verification
        const order = await this.orders.lockOrder(tx, actor, orderId);
        if (order.status !== 'COMPLETED' && order.status !== 'PARTIALLY_REFUNDED') {
          throw new BadRequestException('Only completed orders that are not fully refunded can be refunded');
        }
        let cashJournal: { id: string; defaultAccountId: string | null } | null = null;
        let cashStep = 0;
        if (method.type === 'CASH') {
          const session = await this.sessions.lock(tx, actor, dto.sessionId!);
          if (session.status !== 'OPEN') throw new BadRequestException('The session for the cash refund is not open');
          this.sessions.assertOwner(actor, session);
          const register = await tx.posRegister.findUniqueOrThrow({ where: { id: session.registerId }, include: { cashJournal: true } });
          cashJournal = register.cashJournal;
          cashStep = register.cashRoundingStep;
        }

        const orderLines = await tx.posOrderLine.findMany({ where: { orderId }, include: { refundLines: { select: { amount: true, taxAmount: true } } } });
        const register = await tx.posRegister.findUniqueOrThrow({ where: { id: order.registerId } });
        const planned = dto.lines.map((l) => {
          const line = orderLines.find((x) => x.id === l.orderLineId);
          if (!line) throw new BadRequestException('The refund line was not found on this order');
          const quantity = new Prisma.Decimal(l.quantity).toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP);
          const remaining = line.quantity.sub(line.refundedQuantity);
          if (quantity.gt(remaining)) {
            throw new BadRequestException(`The refund quantity of "${line.productNameSnapshot}" exceeds what can still be refunded (${remaining.toFixed(4).replace(/\.?0+$/, '')})`);
          }
          // What the customer paid for the line (untaxed + PPN); the last return takes exactly what is left, so rounding never drifts
          const paid = lineUntaxed(line).add(line.taxAmount);
          const last = quantity.equals(remaining);
          const amount = last ? paid.sub(sum(line.refundLines.map((r) => r.amount))) : money(paid.mul(quantity).div(line.quantity));
          // PPN returned with it, whole Rupiah like the tax itself
          const taxAmount = last
            ? line.taxAmount.sub(sum(line.refundLines.map((r) => r.taxAmount)))
            : line.taxAmount.mul(quantity).div(line.quantity).toDecimalPlaces(0, Prisma.Decimal.ROUND_HALF_UP);
          return { line, quantity, amount, taxAmount, restock: l.restock && line.productType === 'GOODS' };
        });
        const amount = sum(planned.map((p) => p.amount));
        if (!amount.gt(0)) throw new BadRequestException('The refund amount must be greater than 0');
        const taxAmount = sum(planned.map((p) => p.taxAmount));
        // A cash payout rounds like the register's sales: only an order that was paid entirely in cash, and on the CUMULATIVE cash
        // refunded so far (rounding each refund document on its own would pay up to half a step extra per refund, and many small
        // refunds of one line would pay out far more than the goods were worth). The difference goes to the cash rounding account.
        let rounding = new Prisma.Decimal(0);
        if (method.type === 'CASH' && cashStep > 0) {
          const payments = await tx.posPayment.findMany({ where: { orderId }, select: { methodType: true } });
          if (payments.length > 0 && payments.every((pm) => pm.methodType === 'CASH')) {
            const earlierCash = await tx.posRefund.findMany({ where: { orderId, methodType: 'CASH' }, select: { amount: true, roundingAmount: true } });
            const cashBefore = sum(earlierCash.map((x) => x.amount));
            const roundedBefore = sum(earlierCash.map((x) => x.roundingAmount));
            rounding = new Prisma.Decimal(cashRoundingOf(cashBefore.add(amount).toFixed(2), cashStep)).sub(roundedBefore);
          }
        }
        const payout = amount.add(rounding);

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
            taxAmount,
            roundingAmount: rounding,
            reason: dto.reason.trim(),
            reference,
            createdById: actor.userId,
            lines: { create: planned.map((p) => ({ orderLineId: p.line.id, quantity: p.quantity, amount: p.amount, taxAmount: p.taxAmount, restock: p.restock })) },
          },
          include: { lines: true },
        });

        // Goods accepted back go into the register's location; damaged goods stay out of stock
        let stockOperationId: string | null = null;
        const restock = planned.filter((p) => p.restock);
        if (restock.length > 0) {
          // A tracked product comes back into the lots it was sold from (the movements of the sale), in the order they were taken
          const requestLines: Array<{ productId: string; uomId: string; quantity: Prisma.Decimal; lotId?: string | null }> = [];
          const firstIndex: number[] = [];
          // What earlier lines of THIS refund already send back into each lot: two lines of one tracked product must not both take the
          // same lot (the sale's movements are read per product, not per line)
          const returningNow = new Map<string, Prisma.Decimal>();
          for (const p of restock) {
            firstIndex.push(requestLines.length);
            // What each lot of the sale still has to take back: what was sold from it, less what earlier refunds returned to it
            const soldRows = order.stockOperationId
              ? await tx.stockMovement.findMany({ where: { operationId: order.stockOperationId, productId: p.line.productId, lotId: { not: null } }, orderBy: [{ operationLine: { sequence: 'asc' } }, { id: 'asc' }], select: { lotId: true, quantity: true } })
              : [];
            const earlier = await tx.posRefund.findMany({ where: { orderId, stockOperationId: { not: null } }, select: { stockOperationId: true } });
            const returnedRows = earlier.length
              ? await tx.stockMovement.findMany({ where: { operationId: { in: earlier.map((r) => r.stockOperationId!) }, productId: p.line.productId, lotId: { not: null } }, select: { lotId: true, quantity: true } })
              : [];
            const returned = new Map<string, Prisma.Decimal>();
            for (const m of returnedRows) returned.set(m.lotId!, (returned.get(m.lotId!) ?? new Prisma.Decimal(0)).add(m.quantity));
            for (const [lotId, q] of returningNow) returned.set(lotId, (returned.get(lotId) ?? new Prisma.Decimal(0)).add(q));
            const sold = soldRows
              .map((m) => {
                const back = Prisma.Decimal.min(returned.get(m.lotId!) ?? new Prisma.Decimal(0), m.quantity);
                returned.set(m.lotId!, (returned.get(m.lotId!) ?? new Prisma.Decimal(0)).sub(back));
                return { lotId: m.lotId, quantity: m.quantity.sub(back) };
              })
              .filter((m) => m.quantity.gt(0));
            let left = p.quantity;
            for (const m of sold) {
              if (!left.gt(0)) break;
              const take = Prisma.Decimal.min(left, m.quantity);
              requestLines.push({ productId: p.line.productId, uomId: p.line.uomId, quantity: take, lotId: m.lotId });
              returningNow.set(m.lotId!, (returningNow.get(m.lotId!) ?? new Prisma.Decimal(0)).add(take));
              left = left.sub(take);
            }
            if (left.gt(0) || soldRows.length === 0) requestLines.push({ productId: p.line.productId, uomId: p.line.uomId, quantity: left.gt(0) ? left : p.quantity });
          }
          const posted = await this.stock.postImmediate(tx, actor, {
            type: 'RECEIPT',
            locationId: register.stockLocationId,
            partnerId: order.customerId,
            notes: `Retur POS ${refundNumber} atas ${order.orderNumber}`,
            lines: requestLines,
          });
          stockOperationId = posted.operationId;
          for (const [i, p] of restock.entries()) {
            const refundLine = refund.lines.find((rl) => rl.orderLineId === p.line.id)!;
            await tx.posRefundLine.update({ where: { id: refundLine.id }, data: { stockOperationLineId: posted.lineIds[firstIndex[i]!] } });
          }
        }

        const journalId = method.type === 'CASH' ? cashJournal!.id : method.journalId!;
        const creditAccountId = method.type === 'CASH' ? cashJournal!.defaultAccountId : method.journal?.defaultAccountId;
        if (!creditAccountId) throw new BadRequestException(`Method ${method.name} has no cash/bank account yet`);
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
            { accountId: revenue.id, partnerId: order.customerId, label: `Retur penjualan ${order.orderNumber}`, debit: amount.sub(taxAmount) },
            ...(taxAmount.isZero() ? [] : [{ accountId: (await this.ledger.accountByRole(tx, actor.companyId, 'VAT_OUTPUT')).id, label: `PPN retur ${refundNumber}`, debit: taxAmount }]),
            ...(rounding.isZero()
              ? []
              : [{ accountId: (await this.ledger.accountByRole(tx, actor.companyId, 'CASH_ROUNDING')).id, label: `Pembulatan tunai ${refundNumber}`, ...(rounding.gt(0) ? { debit: rounding } : { credit: rounding.abs() }) }]),
            { accountId: creditAccountId, label: `Pengembalian dana ${refundNumber}`, credit: payout },
          ],
        });
        await tx.posRefund.update({ where: { id: refund.id }, data: { stockOperationId, journalEntryId } });

        for (const p of planned) {
          await tx.posOrderLine.update({ where: { id: p.line.id }, data: { refundedQuantity: { increment: p.quantity } } });
        }
        const lines = await tx.posOrderLine.findMany({ where: { orderId }, select: { quantity: true, refundedQuantity: true } });
        const fully = lines.every((l) => l.refundedQuantity.gte(l.quantity));
        const updated = await tx.posOrder.update({
          where: { id: orderId },
          data: { status: fully ? 'REFUNDED' : 'PARTIALLY_REFUNDED', refundedAmount: { increment: amount }, version: { increment: 1 } },
        });
        // Member points follow the refunded share: earned points are taken back, redeemed points handed back
        if (updated.customerId && (updated.loyaltyPointsEarned > 0 || updated.loyaltyPointsSpent > 0)) {
          const share = fully ? 1 : Math.min(1, Number(updated.refundedAmount) / Number(updated.totalAmount));
          const reverse = Math.round(updated.loyaltyPointsEarned * share) - updated.loyaltyPointsReversed;
          const restore = Math.round(updated.loyaltyPointsSpent * share) - updated.loyaltyPointsRestored;
          if (reverse !== 0 || restore !== 0) {
            // A balance never goes below zero: points the member already spent elsewhere cannot be taken back twice. The change is one
            // relative statement on the current row, so a sale or another refund of the same member that commits meanwhile is not lost
            // (an absolute value computed from an earlier read would erase it)
            await tx.$executeRaw`UPDATE mod_contacts SET "loyaltyPoints" = GREATEST(0, "loyaltyPoints" - ${reverse}::int + ${restore}::int) WHERE id = ${updated.customerId} AND "tenantId" = ${actor.tenantId} AND "companyId" = ${actor.companyId}`;
            await tx.posOrder.update({ where: { id: orderId }, data: { loyaltyPointsReversed: { increment: reverse }, loyaltyPointsRestored: { increment: restore } } });
          }
        }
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
    // Goods accepted back are stock again: deliveries that wait for them reserve them
    const restocked = await this.prisma.posRefundLine.findMany({ where: { refundId, restock: true }, select: { orderLine: { select: { productId: true } } } });
    if (restocked.length > 0) {
      const location = await this.prisma.posRefund.findUnique({ where: { id: refundId }, select: { order: { select: { session: { select: { register: { select: { stockLocationId: true } } } } } } } });
      const locationId = location?.order.session.register.stockLocationId;
      if (locationId) await this.stock.assignWaiting(actor, [locationId], Array.from(new Set(restocked.map((r) => r.orderLine.productId))));
    }
    return this.orders.get(actor, orderId);
  }

  private async replay(actor: PosActor, key: string, hash: string, orderId: string): Promise<PosOrderDetailDto | null> {
    const existing = await this.prisma.posRefund.findUnique({
      where: { companyId_idempotencyKey: { companyId: actor.companyId, idempotencyKey: key } },
      select: { orderId: true, requestHash: true, tenantId: true },
    });
    if (!existing || existing.tenantId !== actor.tenantId) return null;
    // Same key and same request: return the stored result instead of refunding twice
    if (existing.orderId !== orderId || existing.requestHash !== hash) throw new ConflictException('This refund key was already used for a different request');
    return this.orders.get(actor, orderId);
  }
}
