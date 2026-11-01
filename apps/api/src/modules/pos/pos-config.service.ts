import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { PosPaymentMethodDto, PosRegisterDto } from '@nusa-erp/core-manifest';
import { PrismaService } from '../../core/prisma/prisma.service';
import { AuditService } from '../../core/audit/audit.service';
import { LedgerService } from '../invoicing/ledger.service';
import { PosActor } from './pos-access';
import { PaymentMethodDto, RegisterDto } from './dto/pos.dto';

const registerInclude = {
  warehouse: { select: { name: true } },
  stockLocation: { select: { code: true } },
  cashJournal: { select: { code: true } },
  defaultCustomer: { select: { name: true } },
  differenceAccount: { select: { code: true } },
  sessions: {
    where: { status: { in: ['OPEN', 'CLOSING'] } },
    select: { id: true, sessionNumber: true, status: true, openedById: true, openedBy: { select: { fullName: true } } },
    take: 1,
  },
} satisfies Prisma.PosRegisterInclude;

type RegisterRow = Prisma.PosRegisterGetPayload<{ include: typeof registerInclude }>;

function toRegisterDto(r: RegisterRow): PosRegisterDto {
  const s = r.sessions[0];
  return {
    id: r.id,
    code: r.code,
    name: r.name,
    warehouseId: r.warehouseId,
    warehouseName: r.warehouse.name,
    stockLocationId: r.stockLocationId,
    stockLocationCode: r.stockLocation.code,
    cashJournalId: r.cashJournalId,
    cashJournalCode: r.cashJournal.code,
    defaultCustomerId: r.defaultCustomerId,
    defaultCustomerName: r.defaultCustomer?.name ?? null,
    differenceAccountId: r.differenceAccountId,
    differenceAccountCode: r.differenceAccount?.code ?? null,
    maxDiscountPercent: r.maxDiscountPercent.toFixed(2),
    cashRoundingStep: r.cashRoundingStep,
    isActive: r.isActive,
    activeSession: s ? { id: s.id, sessionNumber: s.sessionNumber, status: s.status, openedById: s.openedById, openedByName: s.openedBy?.fullName ?? null } : null,
  };
}

/** Registers and payment methods: the minimal configuration a store needs; no generic settings framework. */
@Injectable()
export class PosConfigService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly ledger: LedgerService,
  ) {}

  // -------------------------------------------------------------
  // REGISTERS
  // -------------------------------------------------------------

  async registers(actor: PosActor, includeInactive = true): Promise<PosRegisterDto[]> {
    const rows = await this.prisma.posRegister.findMany({
      where: { tenantId: actor.tenantId, companyId: actor.companyId, ...(includeInactive ? {} : { isActive: true }) },
      include: registerInclude,
      orderBy: { code: 'asc' },
    });
    return rows.map(toRegisterDto);
  }

  async register(actor: PosActor, id: string): Promise<PosRegisterDto> {
    const row = await this.prisma.posRegister.findFirst({ where: { id, tenantId: actor.tenantId, companyId: actor.companyId }, include: registerInclude });
    if (!row) throw new NotFoundException('Register not found');
    return toRegisterDto(row);
  }

  async createRegister(actor: PosActor, dto: RegisterDto): Promise<PosRegisterDto> {
    await this.ledger.ensureDefaults(actor.tenantId, actor.companyId);
    await this.assertRegisterRefs(actor, dto);
    try {
      const row = await this.prisma.posRegister.create({
        data: {
          tenantId: actor.tenantId,
          companyId: actor.companyId,
          code: dto.code.toUpperCase(),
          name: dto.name.trim(),
          warehouseId: dto.warehouseId,
          stockLocationId: dto.stockLocationId,
          cashJournalId: dto.cashJournalId,
          defaultCustomerId: dto.defaultCustomerId ?? null,
          differenceAccountId: dto.differenceAccountId ?? null,
          maxDiscountPercent: new Prisma.Decimal(dto.maxDiscountPercent),
          cashRoundingStep: dto.cashRoundingStep ?? 0,
          isActive: dto.isActive ?? true,
        },
      });
      await this.log(actor, 'pos.register.created', row.id, { code: row.code });
      return this.register(actor, row.id);
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') throw new ConflictException(`Register code ${dto.code.toUpperCase()} is already in use`);
      throw err;
    }
  }

  async updateRegister(actor: PosActor, id: string, dto: RegisterDto): Promise<PosRegisterDto> {
    const current = await this.prisma.posRegister.findFirst({ where: { id, tenantId: actor.tenantId, companyId: actor.companyId } });
    if (!current) throw new NotFoundException('Register not found');
    await this.assertRegisterRefs(actor, dto);
    const active = await this.prisma.posSession.count({ where: { registerId: id, status: { in: ['OPEN', 'CLOSING'] } } });
    const operational = current.stockLocationId !== dto.stockLocationId || current.cashJournalId !== dto.cashJournalId || dto.isActive === false;
    if (active > 0 && operational) {
      throw new BadRequestException('Close the active session before changing the stock location or cash journal, or deactivating the register');
    }
    try {
      await this.prisma.posRegister.update({
        where: { id },
        data: {
          code: dto.code.toUpperCase(),
          name: dto.name.trim(),
          warehouseId: dto.warehouseId,
          stockLocationId: dto.stockLocationId,
          cashJournalId: dto.cashJournalId,
          defaultCustomerId: dto.defaultCustomerId ?? null,
          differenceAccountId: dto.differenceAccountId ?? null,
          maxDiscountPercent: new Prisma.Decimal(dto.maxDiscountPercent),
          cashRoundingStep: dto.cashRoundingStep,
          isActive: dto.isActive ?? current.isActive,
        },
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') throw new ConflictException(`Register code ${dto.code.toUpperCase()} is already in use`);
      throw err;
    }
    await this.log(actor, 'pos.register.updated', id, { before: { code: current.code, stockLocationId: current.stockLocationId, cashJournalId: current.cashJournalId, isActive: current.isActive }, changes: { ...dto } });
    return this.register(actor, id);
  }

  /** Every reference must belong to the active company; nothing is taken on trust from the client. */
  private async assertRegisterRefs(actor: PosActor, dto: RegisterDto): Promise<void> {
    const scope = { tenantId: actor.tenantId, companyId: actor.companyId };
    const [warehouse, location, journal, customer, account] = await Promise.all([
      this.prisma.warehouse.findFirst({ where: { id: dto.warehouseId, ...scope, isActive: true }, select: { id: true } }),
      this.prisma.stockLocation.findFirst({ where: { id: dto.stockLocationId, ...scope, isActive: true }, select: { warehouseId: true, type: true } }),
      this.prisma.financialJournal.findFirst({ where: { id: dto.cashJournalId, ...scope, isActive: true }, select: { type: true, defaultAccountId: true } }),
      dto.defaultCustomerId ? this.prisma.contact.findFirst({ where: { id: dto.defaultCustomerId, ...scope, isActive: true }, select: { id: true } }) : null,
      dto.differenceAccountId ? this.prisma.financialAccount.findFirst({ where: { id: dto.differenceAccountId, ...scope, isActive: true }, select: { type: true, role: true } }) : null,
    ]);
    if (!warehouse) throw new BadRequestException('The warehouse was not found or is not active in this company');
    if (!location || location.type !== 'INTERNAL' || location.warehouseId !== dto.warehouseId) {
      throw new BadRequestException('The stock location must be an active internal location of the chosen warehouse');
    }
    if (!journal || journal.type !== 'CASH' || !journal.defaultAccountId) {
      throw new BadRequestException('The cash journal must be an active journal of type Cash with a cash account');
    }
    if (dto.defaultCustomerId && !customer) throw new BadRequestException('The default customer was not found or is not active');
    // A system account (revenue, receivable…) would mix cash differences into document postings
    if (dto.differenceAccountId && (!account || account.role || (account.type !== 'EXPENSE' && account.type !== 'INCOME'))) {
      throw new BadRequestException('The cash difference account must be an active, non-system expense or income account');
    }
  }

  // -------------------------------------------------------------
  // PAYMENT METHODS
  // -------------------------------------------------------------

  async paymentMethods(actor: PosActor): Promise<PosPaymentMethodDto[]> {
    await this.ensureDefaultMethods(actor);
    const rows = await this.prisma.posPaymentMethod.findMany({
      where: { tenantId: actor.tenantId, companyId: actor.companyId },
      include: { journal: { select: { code: true } } },
      orderBy: [{ sequence: 'asc' }, { name: 'asc' }],
    });
    return rows.map((m) => ({ id: m.id, name: m.name, type: m.type, journalId: m.journalId, journalCode: m.journal?.code ?? null, sequence: m.sequence, isActive: m.isActive }));
  }

  async createPaymentMethod(actor: PosActor, dto: PaymentMethodDto): Promise<PosPaymentMethodDto[]> {
    await this.assertMethodJournal(actor, dto);
    try {
      const row = await this.prisma.posPaymentMethod.create({
        data: { tenantId: actor.tenantId, companyId: actor.companyId, name: dto.name.trim(), type: dto.type, journalId: dto.type === 'CASH' ? null : dto.journalId!, sequence: dto.sequence ?? 0, isActive: dto.isActive ?? true },
      });
      await this.log(actor, 'pos.payment_method.created', row.id, { name: row.name, type: row.type });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') throw new ConflictException(`Method "${dto.name.trim()}" already exists`);
      throw err;
    }
    return this.paymentMethods(actor);
  }

  async updatePaymentMethod(actor: PosActor, id: string, dto: PaymentMethodDto): Promise<PosPaymentMethodDto[]> {
    const current = await this.prisma.posPaymentMethod.findFirst({ where: { id, tenantId: actor.tenantId, companyId: actor.companyId } });
    if (!current) throw new NotFoundException('Payment method not found');
    if (current.type !== dto.type) {
      const used = await this.prisma.posPayment.count({ where: { paymentMethodId: id } });
      if (used > 0) throw new BadRequestException('The type of a method already used by orders cannot be changed');
    }
    await this.assertMethodJournal(actor, dto);
    try {
      await this.prisma.posPaymentMethod.update({
        where: { id },
        data: { name: dto.name.trim(), type: dto.type, journalId: dto.type === 'CASH' ? null : dto.journalId!, sequence: dto.sequence ?? current.sequence, isActive: dto.isActive ?? current.isActive },
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') throw new ConflictException(`Method "${dto.name.trim()}" already exists`);
      throw err;
    }
    await this.log(actor, 'pos.payment_method.updated', id, { before: { name: current.name, journalId: current.journalId, isActive: current.isActive }, changes: { ...dto } });
    return this.paymentMethods(actor);
  }

  /** Cash goes to the register's own cash journal; transfers and QRIS need a bank/cash journal with an account. */
  private async assertMethodJournal(actor: PosActor, dto: PaymentMethodDto): Promise<void> {
    if (dto.type === 'CASH') {
      if (dto.journalId) throw new BadRequestException('A cash method uses the register\'s cash journal; leave the journal empty');
      return;
    }
    if (!dto.journalId) throw new BadRequestException('A bank transfer/QRIS method needs a bank journal');
    const journal = await this.prisma.financialJournal.findFirst({
      where: { id: dto.journalId, tenantId: actor.tenantId, companyId: actor.companyId, isActive: true, type: { in: ['BANK', 'CASH'] }, defaultAccountId: { not: null } },
      select: { id: true },
    });
    if (!journal) throw new BadRequestException('The journal must be an active bank/cash journal of this company with a default account');
  }

  /** First use only: Tunai, Transfer Bank and QRIS (the latter two on the BNK journal). Never overwrites. */
  private async ensureDefaultMethods(actor: PosActor): Promise<void> {
    const existing = await this.prisma.posPaymentMethod.count({ where: { companyId: actor.companyId } });
    if (existing > 0) return;
    await this.ledger.ensureDefaults(actor.tenantId, actor.companyId);
    const bank = await this.prisma.financialJournal.findFirst({ where: { companyId: actor.companyId, code: 'BNK', isActive: true }, select: { id: true } });
    const defaults = [
      { name: 'Tunai', type: 'CASH' as const, journalId: null, sequence: 10 },
      ...(bank
        ? [
            { name: 'Transfer Bank', type: 'BANK_TRANSFER' as const, journalId: bank.id, sequence: 20 },
            { name: 'QRIS', type: 'QRIS' as const, journalId: bank.id, sequence: 30 },
          ]
        : []),
    ];
    await this.prisma.posPaymentMethod.createMany({ data: defaults.map((d) => ({ ...d, tenantId: actor.tenantId, companyId: actor.companyId })), skipDuplicates: true });
  }

  async log(actor: PosActor, action: string, entityId: string | null, payload: Record<string, unknown>, entity = 'PosConfig'): Promise<void> {
    await this.audit.log({ tenantId: actor.tenantId, companyId: actor.companyId, userId: actor.userId, action, entity, entityId, payload });
  }
}
