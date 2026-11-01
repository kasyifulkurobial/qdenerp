import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { PageResult, PosSessionDto, PosSessionSummaryDto } from '@nusa-erp/core-manifest';
import { PrismaService } from '../../core/prisma/prisma.service';
import { LedgerService } from '../invoicing/ledger.service';
import { ZERO, money } from '../invoicing/invoicing.constants';
import { entryInclude, toEntryDto } from '../invoicing/invoicing.repository';
import { PosActor } from './pos-access';
import { PosConfigService } from './pos-config.service';
import { CONCURRENCY, TX, ledgerDate, nextDocumentNumber } from './pos.constants';
import { CloseSessionDto, OpenSessionDto, QuerySessionsDto } from './dto/pos.dto';

type Db = Prisma.TransactionClient | PrismaService;

const sessionInclude = {
  register: { select: { name: true } },
  openedBy: { select: { fullName: true } },
  closedBy: { select: { fullName: true } },
} satisfies Prisma.PosSessionInclude;

type SessionRow = Prisma.PosSessionGetPayload<{ include: typeof sessionInclude }>;

const fixed = (v: Prisma.Decimal | null) => (v === null ? null : v.toFixed(2));

function toSessionDto(s: SessionRow): PosSessionDto {
  return {
    id: s.id,
    sessionNumber: s.sessionNumber,
    registerId: s.registerId,
    registerName: s.register.name,
    status: s.status,
    openingCash: s.openingCash.toFixed(2),
    expectedCash: fixed(s.expectedCash),
    countedCash: fixed(s.countedCash),
    cashDifference: fixed(s.cashDifference),
    differenceReason: s.differenceReason,
    openedById: s.openedById,
    openedByName: s.openedBy?.fullName ?? null,
    closedByName: s.closedBy?.fullName ?? null,
    openedAt: s.openedAt.toISOString(),
    closedAt: s.closedAt?.toISOString() ?? null,
    version: s.version,
  };
}

/** Orders that count for money and stock (a draft or cancelled order never does). */
export const SETTLED_STATUSES = ['COMPLETED', 'PARTIALLY_REFUNDED', 'REFUNDED'] as const;

@Injectable()
export class PosSessionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ledger: LedgerService,
    private readonly config: PosConfigService,
  ) {}

  async list(actor: PosActor, q: QuerySessionsDto): Promise<PageResult<PosSessionDto>> {
    const page = q.page ?? 1;
    const limit = q.limit ?? 20;
    const where: Prisma.PosSessionWhereInput = {
      tenantId: actor.tenantId,
      companyId: actor.companyId,
      ...(q.registerId ? { registerId: q.registerId } : {}),
      ...(q.status ? { status: q.status } : {}),
    };
    const [total, rows] = await Promise.all([
      this.prisma.posSession.count({ where }),
      this.prisma.posSession.findMany({ where, include: sessionInclude, orderBy: { openedAt: 'desc' }, skip: (page - 1) * limit, take: limit }),
    ]);
    return { items: rows.map(toSessionDto), total, page, limit, totalPages: Math.max(1, Math.ceil(total / limit)) };
  }

  async summary(actor: PosActor, id: string): Promise<PosSessionSummaryDto> {
    const s = await this.prisma.posSession.findFirst({ where: { id, tenantId: actor.tenantId, companyId: actor.companyId }, include: sessionInclude });
    if (!s) throw new NotFoundException('Session not found');
    const [figures, orders, drafts, sales, refunds, byMethod, diffEntry] = await Promise.all([
      this.cashFigures(this.prisma, s.id),
      this.prisma.posOrder.count({ where: { sessionId: s.id, status: { in: [...SETTLED_STATUSES] } } }),
      this.prisma.posOrder.count({ where: { sessionId: s.id, status: 'DRAFT' } }),
      this.prisma.posOrder.aggregate({ where: { sessionId: s.id, status: { in: [...SETTLED_STATUSES] } }, _sum: { totalAmount: true } }),
      this.prisma.posRefund.aggregate({ where: { sessionId: s.id }, _sum: { amount: true } }),
      this.prisma.posPayment.groupBy({
        by: ['methodName', 'methodType'],
        where: { verificationStatus: 'VERIFIED', order: { sessionId: s.id, status: { in: [...SETTLED_STATUSES] } } },
        _sum: { amount: true },
        orderBy: { methodName: 'asc' },
      }),
      s.differenceEntryId ? this.prisma.journalEntry.findUnique({ where: { id: s.differenceEntryId }, include: entryInclude }) : null,
    ]);
    return {
      ...toSessionDto(s),
      orderCount: orders,
      draftOrderCount: drafts,
      salesTotal: (sales._sum.totalAmount ?? ZERO).toFixed(2),
      refundTotal: (refunds._sum.amount ?? ZERO).toFixed(2),
      payments: byMethod.map((m) => ({ methodName: m.methodName, methodType: m.methodType, amount: (m._sum.amount ?? ZERO).toFixed(2) })),
      cashRefunds: figures.cashRefunds.toFixed(2),
      currentExpectedCash: s.openingCash.add(figures.cashIn).sub(figures.cashRefunds).toFixed(2),
      differenceEntry: diffEntry ? toEntryDto(diffEntry) : null,
    };
  }

  async open(actor: PosActor, dto: OpenSessionDto): Promise<PosSessionSummaryDto> {
    const register = await this.prisma.posRegister.findFirst({
      where: { id: dto.registerId, tenantId: actor.tenantId, companyId: actor.companyId },
      include: { cashJournal: { select: { isActive: true, defaultAccountId: true } }, stockLocation: { select: { isActive: true } } },
    });
    if (!register) throw new NotFoundException('Register not found');
    if (!register.isActive) throw new BadRequestException('The register is inactive');
    if (!register.cashJournal.isActive || !register.cashJournal.defaultAccountId || !register.stockLocation.isActive) {
      throw new BadRequestException('The register configuration is incomplete: the cash journal or stock location is not active');
    }
    let id: string;
    try {
      id = await this.prisma.$transaction(async (tx) => {
        const sessionNumber = await nextDocumentNumber(tx, actor.tenantId, actor.companyId, `POS_SESSION_${register.code}`, `${register.code}/SES`);
        const row = await tx.posSession.create({
          data: {
            tenantId: actor.tenantId,
            companyId: actor.companyId,
            registerId: register.id,
            sessionNumber,
            status: 'OPEN',
            activeRegisterKey: register.id,
            openingCash: money(dto.openingCash),
            openedById: actor.userId,
          },
        });
        return row.id;
      }, TX);
    } catch (err) {
      // The unique active key is the database-level guard against two open sessions on one register
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new ConflictException(`Register ${register.name} already has an active session`);
      }
      throw err;
    }
    await this.config.log(actor, 'pos.session.opened', id, { registerId: register.id, openingCash: dto.openingCash }, 'PosSession');
    return this.summary(actor, id);
  }

  /** CLOSING stops new sales while the cash is counted; `resume` reopens it. */
  async setClosing(actor: PosActor, id: string, version: number, closing: boolean): Promise<PosSessionSummaryDto> {
    const s = await this.load(actor, id);
    this.assertOwner(actor, s);
    const [from, to] = closing ? (['OPEN', 'CLOSING'] as const) : (['CLOSING', 'OPEN'] as const);
    if (s.status !== from) throw new ConflictException(closing ? 'Only an OPEN session can start closing' : 'Only a CLOSING session can be resumed');
    const res = await this.prisma.posSession.updateMany({
      where: { id, version, status: from },
      data: { status: to, closingStartedAt: closing ? new Date() : null, version: { increment: 1 } },
    });
    if (res.count === 0) throw new ConflictException(CONCURRENCY);
    await this.config.log(actor, closing ? 'pos.session.closing_started' : 'pos.session.resumed', id, {}, 'PosSession');
    return this.summary(actor, id);
  }

  async close(actor: PosActor, id: string, dto: CloseSessionDto): Promise<PosSessionSummaryDto> {
    const counted = money(dto.countedCash);
    const reason = dto.differenceReason?.trim() || null;
    const result = await this.prisma.$transaction(async (tx) => {
      const s = await this.lock(tx, actor, id);
      this.assertOwner(actor, s);
      if (s.status === 'CLOSED') throw new ConflictException('This session is already closed');
      if (s.version !== dto.version) throw new ConflictException(CONCURRENCY);
      const drafts = await tx.posOrder.count({ where: { sessionId: id, status: 'DRAFT' } });
      if (drafts > 0) {
        throw new BadRequestException(`${drafts} order(s) are still awaiting payment confirmation. Complete or cancel them before closing the session.`);
      }
      // Expected cash is recomputed from stored payments and refunds, never taken from the client
      const figures = await this.cashFigures(tx, id);
      const expected = s.openingCash.add(figures.cashIn).sub(figures.cashRefunds);
      const difference = counted.sub(expected);
      let differenceEntryId: string | null = null;
      if (!difference.isZero()) {
        if (!reason || reason.length < 5) throw new BadRequestException('There is a cash difference. Enter the reason (at least 5 characters).');
        const register = await tx.posRegister.findUniqueOrThrow({ where: { id: s.registerId }, include: { cashJournal: true } });
        if (!register.differenceAccountId) {
          throw new BadRequestException('No cash difference account is set on this register. Set it in the register configuration before closing a session with a difference.');
        }
        const cashAccountId = register.cashJournal.defaultAccountId!;
        const abs = difference.abs();
        const shortage = difference.isNegative();
        differenceEntryId = await this.ledger.post(tx, {
          tenantId: actor.tenantId,
          companyId: actor.companyId,
          journalId: register.cashJournalId,
          sourceKey: `pos:session:${id}:difference`,
          date: ledgerDate(),
          reference: `Selisih kas sesi ${s.sessionNumber}: ${reason}`,
          createdById: actor.userId,
          lines: [
            { accountId: register.differenceAccountId, label: shortage ? 'Kekurangan kas kasir' : 'Kelebihan kas kasir', debit: shortage ? abs : ZERO, credit: shortage ? ZERO : abs },
            { accountId: cashAccountId, label: `Selisih kas ${s.sessionNumber}`, debit: shortage ? ZERO : abs, credit: shortage ? abs : ZERO },
          ],
        });
      }
      const res = await tx.posSession.updateMany({
        where: { id, version: dto.version, status: { in: ['OPEN', 'CLOSING'] } },
        data: {
          status: 'CLOSED',
          activeRegisterKey: null,
          expectedCash: expected,
          countedCash: counted,
          cashDifference: difference,
          differenceReason: difference.isZero() ? null : reason,
          differenceEntryId,
          closedById: actor.userId,
          closedAt: new Date(),
          version: { increment: 1 },
        },
      });
      if (res.count === 0) throw new ConflictException(CONCURRENCY);
      return { expected, difference };
    }, TX);
    await this.config.log(actor, 'pos.session.closed', id, { expectedCash: result.expected.toFixed(2), countedCash: counted.toFixed(2), difference: result.difference.toFixed(2), reason }, 'PosSession');
    return this.summary(actor, id);
  }

  // -------------------------------------------------------------
  // SHARED WITH ORDERS / REFUNDS
  // -------------------------------------------------------------

  /** Row-lock a session of the active company; callers lock the session before any order or stock row. */
  async lock(tx: Prisma.TransactionClient, actor: PosActor, id: string) {
    const rows = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM mod_pos_sessions WHERE id = ${id} AND "tenantId" = ${actor.tenantId} AND "companyId" = ${actor.companyId} FOR UPDATE`;
    if (rows.length === 0) throw new NotFoundException('Session not found');
    return tx.posSession.findUniqueOrThrow({ where: { id } });
  }

  /** Only the cashier who opened a session, or a supervisor, may sell in it or close it. */
  assertOwner(actor: PosActor, s: { openedById: string | null }): void {
    if (s.openedById !== actor.userId && !actor.can('pos.sessions.manage')) {
      throw new ForbiddenException('This session was opened by another cashier. Only that cashier or a supervisor can use it.');
    }
  }

  async cashFigures(db: Db, sessionId: string): Promise<{ cashIn: Prisma.Decimal; cashRefunds: Prisma.Decimal }> {
    const [cashIn, cashRefunds] = await Promise.all([
      db.posPayment.aggregate({
        where: { methodType: 'CASH', verificationStatus: 'VERIFIED', order: { sessionId, status: { in: [...SETTLED_STATUSES] } } },
        _sum: { amount: true },
      }),
      db.posRefund.aggregate({ where: { sessionId, methodType: 'CASH' }, _sum: { amount: true, roundingAmount: true } }),
    ]);
    // Cash refunds hand back the goods value plus their cash rounding
    return { cashIn: cashIn._sum.amount ?? ZERO, cashRefunds: (cashRefunds._sum.amount ?? ZERO).add(cashRefunds._sum.roundingAmount ?? ZERO) };
  }

  private async load(actor: PosActor, id: string) {
    const s = await this.prisma.posSession.findFirst({ where: { id, tenantId: actor.tenantId, companyId: actor.companyId } });
    if (!s) throw new NotFoundException('Session not found');
    return s;
  }
}
