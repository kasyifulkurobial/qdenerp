import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { PageResult, PosCatalogDto, PosCatalogItemDto, PosOrderDetailDto, PosOrderListItemDto, PosPaymentDto } from '@nusa-erp/core-manifest';
import { PrismaService } from '../../core/prisma/prisma.service';
import { companyAddress } from '../../core/companies/company-profile.service';
import { documentTotals, lineUntaxed, taxedLine, taxedLineDto, taxedDocumentDto, taxRuleOfLine, taxSnapshotOf } from '../../core/taxes/tax-amounts';
import { cashRoundingOf } from '@nusa-erp/core-manifest';
import { TaxCode } from '@prisma/client';
import { PriceResolverService, ResolvedPrice } from '../../core/events/price-resolver.service';
import { DomainEventsService } from '../../core/events/domain-events.service';
import { LedgerService } from '../invoicing/ledger.service';
import { ZERO, money, sum } from '../invoicing/invoicing.constants';
import { entryInclude, toEntryDto } from '../invoicing/invoicing.repository';
import { LotFefoService } from '../inventory/lot-fefo.service';
import { StockOperationsService } from '../inventory/stock-operations.service';
import { StockLedgerRepository } from '../inventory/stock-ledger.repository';
import { PosActor } from './pos-access';
import { PosConfigService } from './pos-config.service';
import { PosLoyaltyService } from './pos-loyalty.service';
import { PosSessionsService } from './pos-sessions.service';
import { CONCURRENCY, TX, ledgerDate, localDayStart, addDays, nextDocumentNumber, requestHash } from './pos.constants';
import { CancelOrderDto, CheckoutDto, QueryCatalogDto, QueryOrdersDto, VerifyPaymentDto } from './dto/pos.dto';

const QTY_DP = 4;

const listInclude = {
  register: { select: { name: true, code: true } },
  session: { select: { sessionNumber: true } },
  customer: { select: { name: true } },
  createdBy: { select: { fullName: true } },
} satisfies Prisma.PosOrderInclude;

const detailInclude = {
  ...listInclude,
  company: {
    select: { name: true, legalName: true, street: true, street2: true, city: true, province: true, postalCode: true, phone: true, npwp: true, isPkp: true, receiptHeader: true, receiptFooter: true },
  },
  customer: { select: { name: true, loyaltyPoints: true } },
  loyaltyProgram: { select: { name: true } },
  stockOperation: { select: { documentNumber: true } },
  lines: { orderBy: { sequence: 'asc' } },
  payments: { orderBy: { createdAt: 'asc' }, include: { verifiedBy: { select: { fullName: true } } } },
  refunds: {
    orderBy: { createdAt: 'asc' },
    include: {
      session: { select: { sessionNumber: true } },
      createdBy: { select: { fullName: true } },
      stockOperation: { select: { documentNumber: true } },
      paymentMethod: { select: { name: true } },
      lines: { include: { orderLine: { select: { productNameSnapshot: true } } } },
    },
  },
} satisfies Prisma.PosOrderInclude;

type ListRow = Prisma.PosOrderGetPayload<{ include: typeof listInclude }>;
type DetailRow = Prisma.PosOrderGetPayload<{ include: typeof detailInclude }>;
type PaymentRow = Prisma.PosPaymentGetPayload<{ include: { verifiedBy: { select: { fullName: true } } } }>;

function toListItem(o: ListRow): PosOrderListItemDto {
  return {
    id: o.id,
    orderNumber: o.orderNumber,
    status: o.status,
    registerName: o.register.name,
    sessionNumber: o.session.sessionNumber,
    customerId: o.customerId ?? null,
    customerName: o.customer?.name ?? null,
    cashierName: o.createdBy?.fullName ?? null,
    totalAmount: o.totalAmount.toFixed(2),
    refundedAmount: o.refundedAmount.toFixed(2),
    createdAt: o.createdAt.toISOString(),
    completedAt: o.completedAt?.toISOString() ?? null,
  };
}

export function toPaymentDto(p: PaymentRow, orderNumber: string | null): PosPaymentDto {
  return {
    id: p.id,
    orderId: p.orderId,
    orderNumber,
    paymentMethodId: p.paymentMethodId,
    methodName: p.methodName,
    methodType: p.methodType,
    amount: p.amount.toFixed(2),
    tenderedAmount: p.tenderedAmount?.toFixed(2) ?? null,
    changeAmount: p.changeAmount.toFixed(2),
    reference: p.reference,
    verificationStatus: p.verificationStatus,
    verifiedByName: p.verifiedBy?.fullName ?? null,
    verifiedAt: p.verifiedAt?.toISOString() ?? null,
    createdAt: p.createdAt.toISOString(),
  };
}

/** Price per selling unit: the master price is per base unit, converted by the UoM factors. */
function unitPriceFor(salePrice: Prisma.Decimal, uomFactor: Prisma.Decimal, baseFactor: Prisma.Decimal): Prisma.Decimal {
  return money(salePrice.mul(uomFactor).div(baseFactor));
}

@Injectable()
export class PosOrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ledger: LedgerService,
    private readonly stock: StockOperationsService,
    private readonly stockLedger: StockLedgerRepository,
    private readonly sessions: PosSessionsService,
    private readonly config: PosConfigService,
    private readonly pricing: PriceResolverService,
    private readonly loyalty: PosLoyaltyService,
    private readonly events: DomainEventsService,
    private readonly fefo: LotFefoService,
  ) {}

  // -------------------------------------------------------------
  // CATALOG
  // -------------------------------------------------------------

  async catalog(actor: PosActor, registerId: string, q: QueryCatalogDto): Promise<PosCatalogDto> {
    const register = await this.activeRegister(actor, registerId);
    const term = q.search?.trim();
    const products = await this.prisma.product.findMany({
      where: {
        tenantId: actor.tenantId,
        companyId: actor.companyId,
        isActive: true,
        canBeSold: true,
        ...(q.categoryId ? { categoryId: q.categoryId } : {}),
        ...(term
          ? { OR: [{ name: { contains: term, mode: 'insensitive' } }, { internalReference: { contains: term, mode: 'insensitive' } }, { barcode: term }] }
          : {}),
      },
      include: { baseUom: { select: { name: true } }, category: { select: { name: true } }, saleTaxCode: true },
      orderBy: { name: 'asc' },
      take: 60,
    });
    const categories = await this.prisma.productCategory.findMany({
      where: { tenantId: actor.tenantId, companyId: actor.companyId, isActive: true },
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
    });
    const [available, prices, isPkp] = await Promise.all([
      this.availability(register.stockLocationId, actor.companyId, products.filter((p) => p.productType === 'GOODS').map((p) => p.id)),
      this.prices(actor, register.id, products.map((p) => p.id)),
      this.isPkp(actor),
    ]);
    return {
      items: products.map((p) => this.toCatalogItem(p, available, prices, isPkp)),
      categories,
    };
  }

  /** Exact barcode or SKU match inside the active company (barcodes are unique per company, not globally). */
  async lookup(actor: PosActor, registerId: string, code: string): Promise<PosCatalogItemDto> {
    const register = await this.activeRegister(actor, registerId);
    const value = code.trim();
    const matches = await this.prisma.product.findMany({
      where: { tenantId: actor.tenantId, companyId: actor.companyId, isActive: true, canBeSold: true, OR: [{ barcode: value }, { internalReference: value }] },
      include: { baseUom: { select: { name: true } }, category: { select: { name: true } }, saleTaxCode: true },
      take: 2,
    });
    if (matches.length === 0) throw new NotFoundException(`No product with barcode/SKU "${value}"`);
    if (matches.length > 1) throw new ConflictException(`Code "${value}" matches more than one product. Choose the product from the list.`);
    const [available, prices, isPkp] = await Promise.all([
      this.availability(register.stockLocationId, actor.companyId, matches[0]!.productType === 'GOODS' ? [matches[0]!.id] : []),
      this.prices(actor, register.id, [matches[0]!.id]),
      this.isPkp(actor),
    ]);
    return this.toCatalogItem(matches[0]!, available, prices, isPkp);
  }

  /** Authoritative per-base-unit prices from an installed pricing module (Retail); master price otherwise. */
  private prices(actor: PosActor, registerId: string, productIds: string[], quantities?: Map<string, Prisma.Decimal>): Promise<Map<string, ResolvedPrice>> {
    return this.pricing.resolve(this.prisma, { tenantId: actor.tenantId, companyId: actor.companyId, registerId, productIds, quantities, at: new Date() });
  }

  private async availability(locationId: string, companyId: string, productIds: string[]): Promise<Map<string, Prisma.Decimal>> {
    const result = new Map<string, Prisma.Decimal>();
    if (productIds.length === 0) return result;
    const [onHand, reserved] = await Promise.all([
      this.stockLedger.onHandAtLocation(this.prisma, companyId, locationId, productIds),
      this.stockLedger.reservedAtLocation(this.prisma, companyId, locationId, productIds),
    ]);
    for (const id of productIds) result.set(id, (onHand.get(id) ?? ZERO).sub(reserved.get(id) ?? ZERO));
    return result;
  }

  /** The lots a cashier can sell of a product at the register's location, earliest expiry first */
  async lots(actor: PosActor, registerId: string, productId: string) {
    const register = await this.activeRegister(actor, registerId);
    return this.fefo.availableLots({ tenantId: actor.tenantId, companyId: actor.companyId, userId: actor.userId }, productId, register.stockLocationId);
  }

  private toCatalogItem(
    p: Prisma.ProductGetPayload<{ include: { baseUom: { select: { name: true } }; category: { select: { name: true } }; saleTaxCode: true } }>,
    available: Map<string, Prisma.Decimal>,
    prices: Map<string, ResolvedPrice>,
    isPkp: boolean,
  ): PosCatalogItemDto {
    const resolved = prices.get(p.id);
    const code = isPkp && p.saleTaxCode?.isActive && p.saleTaxCode.scope === 'SALE' ? p.saleTaxCode : null;
    return {
      id: p.id,
      name: p.name,
      sku: p.internalReference,
      barcode: p.barcode,
      productType: p.productType,
      trackingMethod: p.trackingMethod,
      categoryId: p.categoryId,
      categoryName: p.category?.name ?? null,
      uomId: p.baseUomId,
      uomName: p.baseUom.name,
      salePrice: (resolved?.price ?? p.salePrice).toFixed(2),
      priceListName: resolved?.priceListName ?? null,
      available: p.productType === 'GOODS' ? Prisma.Decimal.max(available.get(p.id) ?? ZERO, ZERO).toFixed(QTY_DP) : null,
      tax: code ? { name: code.name, rule: taxRuleOfLine(taxSnapshotOf(code))! } : null,
    };
  }

  /** Only a PKP company charges PPN at the register. */
  private async isPkp(actor: PosActor): Promise<boolean> {
    const c = await this.prisma.company.findFirst({ where: { id: actor.companyId, tenantId: actor.tenantId }, select: { isPkp: true } });
    return Boolean(c?.isPkp);
  }

  /**
   * The product's default sale tax for a PKP company. An archived or wrong-scope default stops the sale with a clear
   * message instead of silently selling without PPN.
   */
  private lineTaxCode(p: { name: string; saleTaxCode: TaxCode | null }, isPkp: boolean): TaxCode | null {
    if (!isPkp || !p.saleTaxCode) return null;
    if (!p.saleTaxCode.isActive || p.saleTaxCode.scope !== 'SALE') {
      throw new BadRequestException(`The default tax of product "${p.name}" (${p.saleTaxCode.code}) is inactive or not a sales tax. Update the product's default tax.`);
    }
    return p.saleTaxCode;
  }

  // -------------------------------------------------------------
  // QUERIES
  // -------------------------------------------------------------

  async list(actor: PosActor, q: QueryOrdersDto): Promise<PageResult<PosOrderListItemDto>> {
    const page = q.page ?? 1;
    const limit = q.limit ?? 20;
    const term = q.search?.trim();
    const where: Prisma.PosOrderWhereInput = {
      tenantId: actor.tenantId,
      companyId: actor.companyId,
      ...(q.status ? { status: q.status } : {}),
      ...(q.sessionId ? { sessionId: q.sessionId } : {}),
      ...(q.registerId ? { registerId: q.registerId } : {}),
      ...(q.customerId ? { customerId: q.customerId } : {}),
      ...(q.productId ? { lines: { some: { productId: q.productId } } } : {}),
      ...(q.dateFrom || q.dateTo
        ? {
            createdAt: {
              ...(q.dateFrom ? { gte: localDayStart(q.dateFrom.slice(0, 10)) } : {}),
              ...(q.dateTo ? { lt: localDayStart(addDays(q.dateTo.slice(0, 10), 1)) } : {}),
            },
          }
        : {}),
      ...(term ? { OR: [{ orderNumber: { contains: term, mode: 'insensitive' } }, { customer: { name: { contains: term, mode: 'insensitive' } } }] } : {}),
    };
    const [total, rows] = await Promise.all([
      this.prisma.posOrder.count({ where }),
      this.prisma.posOrder.findMany({ where, include: listInclude, orderBy: { createdAt: 'desc' }, skip: (page - 1) * limit, take: limit }),
    ]);
    return { items: rows.map(toListItem), total, page, limit, totalPages: Math.max(1, Math.ceil(total / limit)) };
  }

  async get(actor: PosActor, id: string): Promise<PosOrderDetailDto> {
    const o = await this.prisma.posOrder.findFirst({ where: { id, tenantId: actor.tenantId, companyId: actor.companyId }, include: detailInclude });
    if (!o) throw new NotFoundException('POS order not found');
    return this.toDetail(o);
  }

  /** Recovery after a lost response: the client asks what happened to its idempotency key. */
  async getByKey(actor: PosActor, key: string): Promise<PosOrderDetailDto> {
    const o = await this.prisma.posOrder.findUnique({ where: { companyId_idempotencyKey: { companyId: actor.companyId, idempotencyKey: key } }, select: { id: true, tenantId: true } });
    if (!o || o.tenantId !== actor.tenantId) throw new NotFoundException('No order with this key yet');
    return this.get(actor, o.id);
  }

  private async toDetail(o: DetailRow): Promise<PosOrderDetailDto> {
    const entryIds = [o.journalEntryId, ...o.refunds.map((r) => r.journalEntryId)].filter((v): v is string => Boolean(v));
    const entries = entryIds.length
      ? await this.prisma.journalEntry.findMany({ where: { OR: [{ id: { in: entryIds } }, { reversalOfId: { in: entryIds } }] }, include: entryInclude, orderBy: { postedAt: 'asc' } })
      : [];
    const entryDtos = new Map(entries.map((e) => [e.id, toEntryDto(e)]));
    return {
      ...toListItem(o),
      registerId: o.registerId,
      registerCode: o.register.code,
      sessionId: o.sessionId,
      customerId: o.customerId,
      idempotencyKey: o.idempotencyKey,
      currencyCode: o.currencyCode,
      subtotal: o.subtotal.toFixed(2),
      discountTotal: o.discountTotal.toFixed(2),
      ...taxedDocumentDto(o),
      roundingAmount: o.roundingAmount.toFixed(2),
      paidAmount: o.paidAmount.toFixed(2),
      changeAmount: o.changeAmount.toFixed(2),
      cancelReason: o.cancelReason,
      cancelledAt: o.cancelledAt?.toISOString() ?? null,
      version: o.version,
      stockOperationId: o.stockOperationId,
      stockOperationNumber: o.stockOperation?.documentNumber ?? null,
      companyName: o.company.name,
      receiptProfile: {
        name: o.company.legalName || o.company.name,
        address: companyAddress(o.company),
        phone: o.company.phone,
        npwp: o.company.isPkp ? o.company.npwp : null,
        header: o.company.receiptHeader,
        footer: o.company.receiptFooter,
      },
      lines: o.lines.map((l) => ({
        id: l.id,
        sequence: l.sequence,
        productId: l.productId,
        productName: l.productNameSnapshot,
        productSku: l.productSkuSnapshot,
        productType: l.productType,
        uomName: l.uomNameSnapshot,
        quantity: l.quantity.toFixed(QTY_DP),
        unitPrice: l.unitPrice.toFixed(2),
        priceListName: l.priceListName,
        discountPercent: l.discountPercent.toFixed(2),
        subtotal: l.subtotal.toFixed(2),
        discountAmount: l.discountAmount.toFixed(2),
        totalAmount: l.totalAmount.toFixed(2),
        ...taxedLineDto(l),
        refundedQuantity: l.refundedQuantity.toFixed(QTY_DP),
      })),
      payments: o.payments.map((p) => toPaymentDto(p, o.orderNumber)),
      refunds: o.refunds.map((r) => ({
        id: r.id,
        refundNumber: r.refundNumber,
        orderId: o.id,
        orderNumber: o.orderNumber,
        methodName: r.paymentMethod.name,
        methodType: r.methodType,
        amount: r.amount.toFixed(2),
        taxAmount: r.taxAmount.toFixed(2),
        roundingAmount: r.roundingAmount.toFixed(2),
        reason: r.reason,
        reference: r.reference,
        sessionNumber: r.session?.sessionNumber ?? null,
        createdByName: r.createdBy?.fullName ?? null,
        createdAt: r.createdAt.toISOString(),
        stockOperationId: r.stockOperationId,
        stockOperationNumber: r.stockOperation?.documentNumber ?? null,
        lines: r.lines.map((l) => ({ orderLineId: l.orderLineId, productName: l.orderLine.productNameSnapshot, quantity: l.quantity.toFixed(QTY_DP), amount: l.amount.toFixed(2), taxAmount: l.taxAmount.toFixed(2), restock: l.restock })),
        journalEntries: entries.filter((e) => e.id === r.journalEntryId || e.reversalOfId === r.journalEntryId).map((e) => entryDtos.get(e.id)!),
      })),
      journalEntries: entries.filter((e) => e.id === o.journalEntryId || (o.journalEntryId && e.reversalOfId === o.journalEntryId)).map((e) => entryDtos.get(e.id)!),
      loyaltyProgramId: o.loyaltyProgramId,
      loyaltyProgramName: o.loyaltyProgram?.name ?? null,
      couponCode: o.couponCode,
      loyaltyPointsEarned: o.loyaltyPointsEarned,
      loyaltyPointsSpent: o.loyaltyPointsSpent,
      loyaltyDiscountAmount: o.loyaltyDiscountAmount.toFixed(2),
      customerLoyaltyPoints: o.loyaltyBalanceAfter ?? o.customer?.loyaltyPoints ?? null,
    };
  }

  // -------------------------------------------------------------
  // CHECKOUT
  // -------------------------------------------------------------

  /**
   * Idempotent checkout. Prices, discounts, totals and change are computed here; the client only sends
   * products, quantities and tendered amounts. Fully verified payments complete the order in the same
   * transaction (stock + ledger); unverified transfer/QRIS lines leave a DRAFT with no effects.
   */
  async checkout(actor: PosActor, dto: CheckoutDto): Promise<PosOrderDetailDto> {
    const hash = requestHash({ sessionId: dto.sessionId, customerId: dto.customerId ?? null, lines: dto.lines, payments: dto.payments, couponCode: dto.couponCode?.trim().toUpperCase() ?? null, pointsSpent: dto.loyaltyPointsSpent ?? 0 });
    const replay = await this.replay(actor, dto.idempotencyKey, hash);
    if (replay) return replay;

    const session = await this.prisma.posSession.findFirst({
      where: { id: dto.sessionId, tenantId: actor.tenantId, companyId: actor.companyId },
      include: { register: true },
    });
    if (!session) throw new NotFoundException('Session not found');
    this.sessions.assertOwner(actor, session);
    if (session.status !== 'OPEN') throw new BadRequestException('The session is not open for selling');
    if (!session.register.isActive) throw new BadRequestException('The register is inactive');

    if (dto.customerId) {
      const customer = await this.prisma.contact.findFirst({ where: { id: dto.customerId, tenantId: actor.tenantId, companyId: actor.companyId, isActive: true }, select: { id: true } });
      if (!customer) throw new BadRequestException('The customer was not found or is not active in this company');
    }
    const customerId = dto.customerId ?? session.register.defaultCustomerId ?? null;
    // Loyalty belongs to a member the cashier picked. The register's walk-in customer is a shared contact for invoicing: it
    // must not collect points that any cashier could then redeem, nor share one per-customer voucher limit.
    const memberId = dto.customerId ?? null;

    await this.ledger.ensureDefaults(actor.tenantId, actor.companyId);
    const maxDiscount = session.register.maxDiscountPercent;
    let lines = await this.priceLines(actor, dto, maxDiscount, session.registerId);
    // totalAmount = untaxed + PPN (documentTotals, shared with every other document)
    const before = documentTotals(lines);
    if (!before.totalAmount.gt(0)) throw new BadRequestException('The order total must be greater than 0');

    // Loyalty (Odoo pos_loyalty): promotion, voucher code and points are always computed here, never taken from the client
    const couponCode = dto.couponCode?.trim() ? dto.couponCode.trim().toUpperCase() : null;
    const requestedPoints = dto.loyaltyPointsSpent ?? 0;
    if (requestedPoints > 0 && !memberId) throw new BadRequestException('Select a member to redeem points');
    if (memberId && requestedPoints > 0) {
      const member = await this.prisma.contact.findFirst({ where: { id: memberId, tenantId: actor.tenantId, companyId: actor.companyId }, select: { loyaltyPoints: true } });
      if ((member?.loyaltyPoints ?? 0) < requestedPoints) throw new BadRequestException(`The member only has ${member?.loyaltyPoints ?? 0} points (${requestedPoints} requested)`);
    }
    const rewards = await this.loyalty.calculateRewards(actor.tenantId, actor.companyId, { subtotal: Number(before.totalAmount), customerId: memberId, promoCode: couponCode, pointsToRedeem: requestedPoints });
    // Same basis as the register preview: the voucher is checked after the automatic promotion
    if (couponCode && !rewards.appliedCoupon) throw new BadRequestException(rewards.couponMessage ?? 'The voucher is not valid');
    if (rewards.totalDiscount > 0) {
      // The reward lowers every line by the same share, so revenue, PPN and the ledger entry stay consistent
      const share = new Prisma.Decimal(Math.min(rewards.totalDiscount, Number(before.totalAmount) - 1)).div(before.totalAmount).mul(100).toDecimalPlaces(6);
      lines = await this.priceLines(actor, dto, maxDiscount, session.registerId, share);
    }
    const { subtotal, discountTotal: effectiveDiscountTotal, taxTotal, totalAmount: effectiveTotal } = documentTotals(lines);
    if (!effectiveTotal.gt(0)) throw new BadRequestException('The order total must be greater than 0');
    const loyaltyDiscount = before.totalAmount.sub(effectiveTotal);
    const rates = await this.loyalty.rates(actor.tenantId, actor.companyId);
    // The discount is capped so the sale keeps a positive total: points that would only pay for the capped part are not charged
    const cappedAway = rewards.totalDiscount - Number(loyaltyDiscount);
    // (rupiah rounding of the shared line share is at most one rupiah per line, not a cap)
    const pointsSpent = rewards.pointsToRedeem > 0 && cappedAway > lines.length
      ? Math.max(0, rewards.pointsToRedeem - Math.floor(cappedAway / rates.pointValue))
      : rewards.pointsToRedeem;
    const pointsEarned = memberId ? Math.floor(Number(effectiveTotal) / rates.spendPerPoint) + (rewards.appliedCoupon?.bonusPoints ?? 0) : 0;
    const loyaltyProgramId = rewards.appliedCoupon?.programId ?? rewards.appliedPromo?.programId ?? null;
    const appliedCode = rewards.appliedCoupon?.code ?? null;

    const rounding = await this.cashRounding(actor, dto, effectiveTotal, session.register.cashRoundingStep);
    const payable = effectiveTotal.add(rounding);
    const payments = await this.planPayments(actor, dto, payable);
    const allVerified = payments.every((p) => p.verified);

    let orderId: string;
    try {
      orderId = await this.prisma.$transaction(async (tx) => {
        const locked = await this.sessions.lock(tx, actor, session.id);
        if (locked.status !== 'OPEN') throw new BadRequestException('The session is not open for selling');
        // Voucher limits are counted under a per-program lock, so two sales at once cannot both take the last use
        const limits = loyaltyProgramId ? await tx.loyaltyProgram.findUnique({ where: { id: loyaltyProgramId }, select: { usageLimit: true, perCustomerLimit: true } }) : null;
        if (loyaltyProgramId && limits && (limits.usageLimit !== null || limits.perCustomerLimit !== null)) {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${loyaltyProgramId}))`;
          const used = await tx.posOrder.count({ where: { loyaltyProgramId, status: { not: 'CANCELLED' } } });
          if (limits.usageLimit !== null && used >= limits.usageLimit) throw new BadRequestException('The voucher has reached its usage limit');
          if (limits.perCustomerLimit !== null && memberId) {
            const byMember = await tx.posOrder.count({ where: { loyaltyProgramId, customerId: memberId, status: { not: 'CANCELLED' } } });
            if (byMember >= limits.perCustomerLimit) throw new BadRequestException('This member already used the voucher the maximum number of times');
          }
        }
        const now = new Date();
        const order = await tx.posOrder.create({
          data: {
            tenantId: actor.tenantId,
            companyId: actor.companyId,
            registerId: session.registerId,
            sessionId: session.id,
            idempotencyKey: dto.idempotencyKey,
            requestHash: hash,
            customerId,
            status: 'DRAFT',
            subtotal,
            discountTotal: effectiveDiscountTotal,
            taxTotal,
            totalAmount: effectiveTotal,
            roundingAmount: rounding,
            paidAmount: payable,
            changeAmount: sum(payments.map((p) => p.change)),
            createdById: actor.userId,
            loyaltyProgramId,
            couponCode: appliedCode,
            loyaltyPointsEarned: pointsEarned,
            loyaltyPointsSpent: pointsSpent,
            loyaltyDiscountAmount: loyaltyDiscount,
            lines: { create: lines.map((l, i) => ({ ...l, tenantId: actor.tenantId, companyId: actor.companyId, sequence: i + 1 })) },
            payments: {
              create: payments.map((p) => ({
                tenantId: actor.tenantId,
                companyId: actor.companyId,
                paymentMethodId: p.method.id,
                methodType: p.method.type,
                methodName: p.method.name,
                amount: p.amount,
                tenderedAmount: p.tendered,
                changeAmount: p.change,
                reference: p.reference,
                verificationStatus: p.verified ? 'VERIFIED' : 'PENDING',
                verifiedById: p.verified ? actor.userId : null,
                verifiedAt: p.verified ? now : null,
              })),
            },
          },
        });
        if (allVerified) await this.complete(tx, actor, order.id);
        return order.id;
      }, TX);
    } catch (err) {
      // A concurrent request with the same key committed first: answer with that result instead of a second sale
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002' && String(err.meta?.target ?? '').includes('idempotencyKey')) {
        const winner = await this.replay(actor, dto.idempotencyKey, hash);
        if (winner) return winner;
      }
      throw err;
    }
    const order = await this.get(actor, orderId);
    await this.config.log(actor, allVerified ? 'pos.order.completed' : 'pos.order.awaiting_verification', orderId, {
      orderNumber: order.orderNumber,
      sessionId: session.id,
      total: order.totalAmount,
      stockOperationId: order.stockOperationId,
    }, 'PosOrder');
    return order;
  }

  private async replay(actor: PosActor, key: string, hash: string): Promise<PosOrderDetailDto | null> {
    const existing = await this.prisma.posOrder.findUnique({ where: { companyId_idempotencyKey: { companyId: actor.companyId, idempotencyKey: key } }, select: { id: true, requestHash: true } });
    if (!existing) return null;
    if (existing.requestHash !== hash) throw new ConflictException('This order key was already used for a different cart. Reload the register and try again.');
    return this.get(actor, existing.id);
  }

  /**
   * Cash rounding applies only when the whole sale is paid in cash (a card or transfer pays the exact amount).
   * The difference goes to the CASH_ROUNDING account.
   */
  private async cashRounding(actor: PosActor, dto: CheckoutDto, total: Prisma.Decimal, step: number): Promise<Prisma.Decimal> {
    if (!step) return ZERO;
    const methods = await this.prisma.posPaymentMethod.findMany({ where: { id: { in: dto.payments.map((p) => p.paymentMethodId) }, tenantId: actor.tenantId, companyId: actor.companyId }, select: { type: true } });
    if (!methods.length || methods.some((m) => m.type !== 'CASH')) return ZERO;
    return new Prisma.Decimal(cashRoundingOf(total.toFixed(2), step));
  }

  private async priceLines(actor: PosActor, dto: CheckoutDto, maxDiscount: Prisma.Decimal, registerId: string, rewardShare: Prisma.Decimal = ZERO) {
    const products = await this.prisma.product.findMany({
      where: { id: { in: dto.lines.map((l) => l.productId) }, tenantId: actor.tenantId, companyId: actor.companyId, isActive: true, canBeSold: true },
      include: { baseUom: true, saleTaxCode: true },
    });
    const isPkp = await this.isPkp(actor);
    const uomIds = dto.lines.map((l) => l.uomId).filter((v): v is string => Boolean(v));
    const uoms = uomIds.length ? await this.prisma.uom.findMany({ where: { id: { in: uomIds }, tenantId: actor.tenantId, isActive: true } }) : [];
    // Quantity per product in base units (all lines of the product together), for price-list minimum quantities
    const baseQuantities = new Map<string, Prisma.Decimal>();
    for (const l of dto.lines) {
      const p = products.find((x) => x.id === l.productId);
      const u = p && l.uomId ? uoms.find((x) => x.id === l.uomId) : p?.baseUom;
      if (!p || !u) continue;
      baseQuantities.set(p.id, (baseQuantities.get(p.id) ?? ZERO).add(new Prisma.Decimal(l.quantity).mul(u.conversionFactor).div(p.baseUom.conversionFactor)));
    }
    const prices = await this.prices(actor, registerId, products.map((p) => p.id), baseQuantities);
    return dto.lines.map((l) => {
      const p = products.find((x) => x.id === l.productId);
      if (!p) throw new BadRequestException('The product was not found, is inactive, is not sold, or belongs to another company');
      const uom = l.uomId ? uoms.find((u) => u.id === l.uomId) : p.baseUom;
      if (!uom || uom.categoryId !== p.baseUom.categoryId) throw new BadRequestException(`The unit does not match product "${p.name}"`);
      const pct = new Prisma.Decimal(l.discountPercent ?? 0);
      if (pct.gt(maxDiscount)) throw new BadRequestException(`The ${pct.toFixed(2)}% discount on "${p.name}" exceeds the register limit of ${maxDiscount.toFixed(2)}%`);
      const quantity = new Prisma.Decimal(l.quantity).toDecimalPlaces(QTY_DP, Prisma.Decimal.ROUND_HALF_UP);
      const resolved = prices.get(p.id);
      const unitPrice = unitPriceFor(resolved?.price ?? p.salePrice, uom.conversionFactor, p.baseUom.conversionFactor);
      return {
        // Amounts and PPN from the shared calculator (the product's sale tax; register prices usually include it)
        // Amounts use the cashier's discount plus the loyalty share; the stored percent stays the cashier's own
        ...taxedLine(quantity, unitPrice, new Prisma.Decimal(100).sub(new Prisma.Decimal(100).sub(pct).mul(new Prisma.Decimal(100).sub(rewardShare)).div(100)), this.lineTaxCode(p, isPkp)),
        productId: p.id,
        productNameSnapshot: p.name,
        productSkuSnapshot: p.internalReference,
        productType: p.productType,
        uomId: uom.id,
        uomNameSnapshot: uom.name,
        quantity,
        unitPrice,
        priceListName: resolved?.priceListName ?? null,
        discountPercent: pct,
        lotId: p.productType === 'GOODS' && p.trackingMethod !== 'NONE' ? (l.lotId ?? null) : null,
      };
    });
  }

  /** Cash takes the remainder and gives change; transfer/QRIS must be exact and need a reference to be confirmed. */
  private async planPayments(actor: PosActor, dto: CheckoutDto, total: Prisma.Decimal) {
    const methods = await this.prisma.posPaymentMethod.findMany({
      where: { id: { in: dto.payments.map((p) => p.paymentMethodId) }, tenantId: actor.tenantId, companyId: actor.companyId, isActive: true },
    });
    const rows = dto.payments.map((p) => {
      const method = methods.find((m) => m.id === p.paymentMethodId);
      if (!method) throw new BadRequestException('The payment method was not found or is not active');
      return { method, input: p, amount: money(p.amount) };
    });
    const cash = rows.filter((r) => r.method.type === 'CASH');
    if (cash.length > 1) throw new BadRequestException('Use only one cash payment line');
    const nonCash = rows.filter((r) => r.method.type !== 'CASH');
    const nonCashTotal = sum(nonCash.map((r) => r.amount));
    if (nonCashTotal.gt(total)) throw new BadRequestException('Non-cash payments exceed the order total');
    const cashDue = total.sub(nonCashTotal);
    if (cash.length === 0 && !cashDue.isZero()) throw new BadRequestException('The payments do not add up to the order total');
    if (cash.length === 1) {
      if (cashDue.isZero()) throw new BadRequestException('Non-cash payments already cover the total; remove the cash line');
      if (cash[0]!.amount.lt(cashDue)) throw new BadRequestException(`Not enough cash: ${cashDue.toFixed(2)} is needed`);
    }
    return rows.map((r) => {
      if (r.method.type === 'CASH') {
        // Proceeds are the amount due; the rest is change handed back, recorded separately
        return { method: r.method, amount: cashDue, tendered: r.amount, change: r.amount.sub(cashDue), reference: null, verified: true };
      }
      const reference = r.input.reference?.trim() || null;
      const verified = r.input.verified === true;
      if (verified && !actor.can('pos.payments.verify')) throw new ForbiddenException('You are not allowed to confirm non-cash payments');
      if (verified && (!reference || reference.length < 3)) throw new BadRequestException(`Enter the ${r.method.name} reference number before confirming the money was received`);
      return { method: r.method, amount: r.amount, tendered: null, change: ZERO, reference, verified };
    });
  }

  // -------------------------------------------------------------
  // VERIFICATION, CANCELLATION
  // -------------------------------------------------------------

  async verifyPayment(actor: PosActor, orderId: string, paymentId: string, dto: VerifyPaymentDto): Promise<PosOrderDetailDto> {
    const completed = await this.prisma.$transaction(async (tx) => {
      const order = await this.lockOrder(tx, actor, orderId);
      if (order.status !== 'DRAFT') throw new ConflictException('This order is not awaiting payment confirmation');
      if (order.version !== dto.version) throw new ConflictException(CONCURRENCY);
      const session = await this.sessions.lock(tx, actor, order.sessionId);
      if (session.status === 'CLOSED') throw new BadRequestException('The session is already closed');
      const payment = await tx.posPayment.findFirst({ where: { id: paymentId, orderId } });
      if (!payment) throw new NotFoundException('Payment not found on this order');
      if (payment.verificationStatus === 'VERIFIED') throw new ConflictException('This payment is already confirmed');
      await tx.posPayment.update({ where: { id: paymentId }, data: { verificationStatus: 'VERIFIED', reference: dto.reference.trim(), verifiedById: actor.userId, verifiedAt: new Date() } });
      const pending = await tx.posPayment.count({ where: { orderId, verificationStatus: 'PENDING' } });
      if (pending === 0) {
        await this.complete(tx, actor, orderId);
      } else {
        const res = await tx.posOrder.updateMany({ where: { id: orderId, version: dto.version }, data: { version: { increment: 1 } } });
        if (res.count === 0) throw new ConflictException(CONCURRENCY);
      }
      return pending === 0;
    }, TX);
    await this.config.log(actor, completed ? 'pos.order.completed' : 'pos.payment.verified', orderId, { paymentId, reference: dto.reference.trim() }, 'PosOrder');
    // Apps that wait for the payment (a restaurant table held until the bill is paid) react after the commit
    if (completed) await this.events.emit('pos.order.completed', { tenantId: actor.tenantId, companyId: actor.companyId, userId: actor.userId, orderId });
    return this.get(actor, orderId);
  }

  async cancel(actor: PosActor, orderId: string, dto: CancelOrderDto): Promise<PosOrderDetailDto> {
    await this.prisma.$transaction(async (tx) => {
      const order = await this.lockOrder(tx, actor, orderId);
      if (order.status !== 'DRAFT') throw new ConflictException('Only orders that are not completed can be cancelled. Use a refund for completed orders.');
      const session = await tx.posSession.findUniqueOrThrow({ where: { id: order.sessionId } });
      this.sessions.assertOwner(actor, session);
      const res = await tx.posOrder.updateMany({
        where: { id: orderId, version: dto.version, status: 'DRAFT' },
        data: { status: 'CANCELLED', cancelledAt: new Date(), cancelReason: dto.reason.trim(), version: { increment: 1 } },
      });
      if (res.count === 0) throw new ConflictException(CONCURRENCY);
    }, TX);
    await this.config.log(actor, 'pos.order.cancelled', orderId, { reason: dto.reason.trim() }, 'PosOrder');
    await this.events.emit('pos.order.cancelled', { tenantId: actor.tenantId, companyId: actor.companyId, userId: actor.userId, orderId });
    return this.get(actor, orderId);
  }

  async lockOrder(tx: Prisma.TransactionClient, actor: PosActor, id: string) {
    const rows = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM mod_pos_orders WHERE id = ${id} AND "tenantId" = ${actor.tenantId} AND "companyId" = ${actor.companyId} FOR UPDATE`;
    if (rows.length === 0) throw new NotFoundException('POS order not found');
    return tx.posOrder.findUniqueOrThrow({ where: { id } });
  }

  /**
   * Stock out (Inventory) + revenue/cash entry (ledger) + COMPLETED, inside the caller's transaction.
   * Any failure (stock, locked period, inactive account) rolls everything back: the order is never
   * COMPLETED without its effects.
   */
  private async complete(tx: Prisma.TransactionClient, actor: PosActor, orderId: string): Promise<void> {
    const order = await tx.posOrder.findUniqueOrThrow({
      where: { id: orderId },
      include: {
        lines: { orderBy: { sequence: 'asc' } },
        payments: { include: { paymentMethod: { include: { journal: true } } } },
        register: { include: { cashJournal: true } },
      },
    });
    const orderNumber = await nextDocumentNumber(tx, actor.tenantId, actor.companyId, 'POS_ORDER', 'POS');

    let stockOperationId: string | null = null;
    const goods = order.lines.filter((l) => l.productType === 'GOODS');
    if (goods.length > 0) {
      const posted = await this.stock.postImmediate(tx, actor, {
        type: 'DELIVERY',
        locationId: order.register.stockLocationId,
        partnerId: order.customerId,
        notes: `Penjualan POS ${orderNumber}`,
        lines: goods.map((l) => ({ productId: l.productId, uomId: l.uomId, quantity: l.quantity, lotId: l.lotId })),
      });
      stockOperationId = posted.operationId;
      for (const [i, l] of goods.entries()) {
        await tx.posOrderLine.update({ where: { id: l.id }, data: { stockOperationLineId: posted.lineIds[i] } });
      }
    }

    // Debit where the money is (cash drawer account or the method's bank account), credit revenue
    const debits = new Map<string, Prisma.Decimal>();
    for (const p of order.payments) {
      const accountId = p.methodType === 'CASH' ? order.register.cashJournal.defaultAccountId : p.paymentMethod.journal?.defaultAccountId;
      if (!accountId) throw new BadRequestException(`Method ${p.methodName} has no cash/bank account yet`);
      debits.set(accountId, (debits.get(accountId) ?? ZERO).add(p.amount));
    }
    const revenue = await this.ledger.accountByRole(tx, actor.companyId, 'SALES_REVENUE');
    // Revenue excludes PPN; PPN Keluaran and the cash rounding get their own lines (Phase 17.2)
    const untaxed = sum(order.lines.map((l) => lineUntaxed(l)));
    const credits: Array<{ accountId: string; partnerId?: string | null; label: string; debit?: Prisma.Decimal; credit?: Prisma.Decimal }> = [
      { accountId: revenue.id, partnerId: order.customerId, label: `Penjualan POS ${orderNumber}`, credit: untaxed },
    ];
    if (!order.taxTotal.isZero()) {
      const vat = await this.ledger.accountByRole(tx, actor.companyId, 'VAT_OUTPUT');
      credits.push({ accountId: vat.id, label: `PPN Keluaran POS ${orderNumber}`, credit: order.taxTotal });
    }
    if (!order.roundingAmount.isZero()) {
      const acc = await this.ledger.accountByRole(tx, actor.companyId, 'CASH_ROUNDING');
      const up = order.roundingAmount.gt(0);
      credits.push({ accountId: acc.id, label: `Pembulatan tunai ${orderNumber}`, ...(up ? { credit: order.roundingAmount } : { debit: order.roundingAmount.abs() }) });
    }
    const journalEntryId = await this.ledger.post(tx, {
      tenantId: actor.tenantId,
      companyId: actor.companyId,
      journalId: order.register.cashJournalId,
      sourceKey: `pos:order:${order.id}`,
      date: ledgerDate(),
      reference: `Penjualan POS ${orderNumber}`,
      createdById: actor.userId,
      lines: [...Array.from(debits, ([accountId, amount]) => ({ accountId, label: `Penerimaan POS ${orderNumber}`, debit: amount })), ...credits],
    });

    const res = await tx.posOrder.updateMany({
      where: { id: order.id, status: 'DRAFT' },
      data: { status: 'COMPLETED', orderNumber, completedAt: new Date(), stockOperationId, journalEntryId, version: { increment: 1 } },
    });
    if (res.count === 0) throw new ConflictException(CONCURRENCY);

    // Member points move once, when the sale completes. The guarded update makes two sales that were both pending
    // unable to spend the same points: the second one fails instead of driving the balance below zero.
    if (order.customerId && (order.loyaltyPointsEarned > 0 || order.loyaltyPointsSpent > 0)) {
      const moved = await tx.contact.updateMany({
        where: { id: order.customerId, loyaltyPoints: { gte: order.loyaltyPointsSpent } },
        data: { loyaltyPoints: { increment: order.loyaltyPointsEarned - order.loyaltyPointsSpent } },
      });
      if (moved.count === 0) throw new ConflictException('The member no longer has enough points for this order. Cancel it and charge it again.');
      const balance = await tx.contact.findUniqueOrThrow({ where: { id: order.customerId }, select: { loyaltyPoints: true } });
      await tx.posOrder.update({ where: { id: order.id }, data: { loyaltyBalanceAfter: balance.loyaltyPoints } });
    }
  }

  private async activeRegister(actor: PosActor, registerId: string) {
    const register = await this.prisma.posRegister.findFirst({ where: { id: registerId, tenantId: actor.tenantId, companyId: actor.companyId, isActive: true } });
    if (!register) throw new NotFoundException('The register was not found or is inactive');
    return register;
  }
}
