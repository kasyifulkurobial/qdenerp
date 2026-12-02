import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  CORETAX_FALLBACK_UNIT,
  defaultTransactionCode,
  normalizeTaxInvoiceNumber,
  type CoretaxTransactionCode,
  type EfakturExportResult,
  type EfakturIssue,
  type EfakturListDto,
  type EfakturRowDto,
  type EfakturState,
} from '@nusa-erp/core-manifest';
import { PrismaService } from '../../core/prisma/prisma.service';
import { AuditService, changesOf } from '../../core/audit/audit.service';
import { lineUntaxed } from './invoicing.constants';
import { buildTaxInvoiceBulk, type CoretaxGoodService, type CoretaxTaxInvoice } from './coretax-xml';
import type { InvoicingActor } from './invoices.service';
import type { UpdateEfakturDto } from './dto/invoicing.dto';

const TZ = 'Asia/Jakarta';
/** Coretax took over e-Faktur on 1 January 2025 */
const CORETAX_START = '2025-01-01';
const MAX_PER_FILE = 1000;
/** Country code as written in the DJP sample file */
const BUYER_COUNTRY = 'IND';
const NO_TIN = '0000000000000000';

const invoiceInclude = {
  lines: { orderBy: { sequence: 'asc' }, include: { uom: { select: { coretaxUnitCode: true } } } },
  partner: { select: { email: true } },
  creditNotes: { where: { status: 'POSTED' }, select: { id: true } },
} satisfies Prisma.InvoiceInclude;

type EfakturInvoice = Prisma.InvoiceGetPayload<{ include: typeof invoiceInclude }>;
type Seller = { npwp: string | null; nitku: string | null; isPkp: boolean };

const localDate = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(d);

/**
 * e-Faktur Coretax (Phase 17.3): checks posted customer invoices with PPN against the import rules, builds the
 * TaxInvoiceBulk XML the user uploads to Coretax, and records the NSFP Coretax assigns. Nothing is sent to DJP.
 */
@Injectable()
export class EfakturService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(actor: InvoicingActor, from?: string, to?: string): Promise<EfakturListDto> {
    const range = this.range(from, to);
    const [seller, invoices] = await Promise.all([
      this.seller(actor),
      this.prisma.invoice.findMany({
        where: { ...this.scope(actor), invoiceDate: { gte: range.start, lt: range.end } },
        include: invoiceInclude,
        orderBy: [{ invoiceDate: 'asc' }, { documentNumber: 'asc' }],
      }),
    ]);
    return { from: range.from, to: range.to, rows: invoices.map((inv) => this.row(inv, seller)) };
  }

  async exportXml(actor: InvoicingActor, invoiceIds: string[]): Promise<EfakturExportResult> {
    const ids = [...new Set(invoiceIds)];
    if (ids.length === 0) throw new BadRequestException('Select at least one invoice to export');
    if (ids.length > MAX_PER_FILE) throw new BadRequestException(`One import file holds at most ${MAX_PER_FILE} invoices`);
    const seller = await this.seller(actor);
    const invoices = await this.prisma.invoice.findMany({
      where: { ...this.scope(actor), id: { in: ids } },
      include: invoiceInclude,
      orderBy: [{ invoiceDate: 'asc' }, { documentNumber: 'asc' }],
    });
    if (invoices.length !== ids.length) throw new NotFoundException('Some invoices were not found, are not posted, or carry no PPN');

    const problems: string[] = [];
    for (const inv of invoices) {
      const errors = this.issues(inv, seller).filter((i) => i.level === 'error');
      if (inv.taxInvoiceNumber) errors.push({ level: 'error', message: 'Already has an NSFP from Coretax' });
      for (const e of errors) problems.push(`${inv.documentNumber}: ${e.message}`);
    }
    if (problems.length) throw new BadRequestException(`The invoices cannot be exported yet. ${problems.join('; ')}`);

    const xml = buildTaxInvoiceBulk(seller.npwp!, invoices.map((inv) => this.toCoretax(inv, seller)));
    const exportedAt = new Date();
    // An invoice cancelled while the file was built is no longer posted: the file would carry it, so none is handed out. The stamp is
    // one transaction that is rolled back on a mismatch: the invoices that still matched must not stay flagged as exported (and so
    // uncancellable) when no file leaves.
    await this.prisma.$transaction(async (tx) => {
      const stamped = await tx.invoice.updateMany({ where: { id: { in: ids }, ...this.scope(actor) }, data: { efakturExportedAt: exportedAt } });
      if (stamped.count !== ids.length) throw new ConflictException('An invoice was changed or cancelled while the file was prepared. Select the invoices again.');
    });
    await this.audit.log({
      tenantId: actor.tenantId,
      companyId: actor.companyId,
      userId: actor.userId,
      action: 'EFAKTUR_EXPORTED',
      entity: 'Invoice',
      entityId: null,
      payload: { count: invoices.length, documentNumbers: invoices.map((i) => i.documentNumber) },
    });
    const stamp = exportedAt.toISOString().slice(0, 16).replace(/\D/g, '');
    return { filename: `efaktur-coretax-${seller.npwp}-${stamp}.xml`, xml, count: invoices.length };
  }

  /** Transaction code and the NSFP recorded from Coretax; tax metadata only, the ledger is not touched. */
  async update(actor: InvoicingActor, id: string, dto: UpdateEfakturDto): Promise<EfakturRowDto> {
    const inv = await this.prisma.invoice.findFirst({ where: { ...this.scope(actor), id }, include: invoiceInclude });
    if (!inv) throw new NotFoundException('Posted customer invoice with PPN not found');
    const data: Prisma.InvoiceUpdateManyMutationInput = {};
    if (dto.transactionCode !== undefined && dto.transactionCode !== inv.taxTransactionCode) {
      if (inv.taxInvoiceNumber) throw new BadRequestException('The transaction code cannot be changed once the NSFP is recorded');
      data.taxTransactionCode = dto.transactionCode;
    }
    if (dto.taxInvoiceNumber !== undefined) {
      if (dto.taxInvoiceNumber === null || dto.taxInvoiceNumber.trim() === '') data.taxInvoiceNumber = null;
      else {
        const nsfp = normalizeTaxInvoiceNumber(dto.taxInvoiceNumber);
        if (!nsfp) throw new BadRequestException('The NSFP must be the 17 digits from Coretax');
        data.taxInvoiceNumber = nsfp;
      }
    }
    if (Object.keys(data).length === 0) return this.row(inv, await this.seller(actor));
    try {
      await this.prisma.$transaction(async (tx) => {
        // Only while the invoice is still the posted one that was read (the scope says POSTED): a cancel in between must not receive an NSFP
        const written = await tx.invoice.updateMany({ where: { ...this.scope(actor), id: inv.id }, data });
        if (written.count === 0) throw new ConflictException('This invoice was changed or cancelled by someone else. Reload and try again');
        // The NSFP is the number the tax office knows the invoice by: the one it replaces is kept, in the same transaction
        await this.audit.logIn(tx, {
          tenantId: actor.tenantId,
          companyId: actor.companyId,
          userId: actor.userId,
          action: 'INVOICE_EFAKTUR_UPDATED',
          entity: 'Invoice',
          entityId: inv.id,
          payload: { documentNumber: inv.documentNumber, ...changesOf({ taxInvoiceNumber: inv.taxInvoiceNumber, taxTransactionCode: inv.taxTransactionCode }, data as Record<string, unknown>, ['taxInvoiceNumber', 'taxTransactionCode']) },
        });
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw new ConflictException('This NSFP is already recorded on another invoice');
      throw e;
    }
    const fresh = await this.prisma.invoice.findUniqueOrThrow({ where: { id: inv.id }, include: invoiceInclude });
    return this.row(fresh, await this.seller(actor));
  }

  // -------------------------------------------------------------

  /** Posted customer invoices carrying PPN, in the session's company. */
  private scope(actor: InvoicingActor): Prisma.InvoiceWhereInput {
    return { tenantId: actor.tenantId, companyId: actor.companyId, documentType: 'CUSTOMER_INVOICE', status: 'POSTED', taxTotal: { gt: 0 } };
  }

  private async seller(actor: InvoicingActor): Promise<Seller> {
    const c = await this.prisma.company.findFirstOrThrow({ where: { id: actor.companyId, tenantId: actor.tenantId }, select: { npwp: true, nitku: true, isPkp: true } });
    return c;
  }

  /** Inclusive local (WIB) date range; defaults to the current month. */
  private range(from?: string, to?: string) {
    const valid = (v?: string) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) ? v : undefined);
    const today = localDate(new Date());
    const f = valid(from) ?? `${today.slice(0, 7)}-01`;
    const t = valid(to) ?? today;
    if (t < f) throw new BadRequestException('The end date cannot be before the start date');
    const start = new Date(`${f}T00:00:00+07:00`);
    const end = new Date(new Date(`${t}T00:00:00+07:00`).getTime() + 86_400_000);
    return { from: f, to: t, start, end };
  }

  private transactionCode(inv: EfakturInvoice): CoretaxTransactionCode {
    return (inv.taxTransactionCode as CoretaxTransactionCode | null) ?? defaultTransactionCode(inv.lines.filter((l) => l.taxCodeId));
  }

  private row(inv: EfakturInvoice, seller: Seller): EfakturRowDto {
    const issues = this.issues(inv, seller);
    const state: EfakturState = inv.taxInvoiceNumber ? 'NUMBERED' : issues.some((i) => i.level === 'error') ? 'BLOCKED' : inv.efakturExportedAt ? 'EXPORTED' : 'READY';
    return {
      invoiceId: inv.id,
      documentNumber: inv.documentNumber,
      invoiceDate: inv.invoiceDate.toISOString(),
      partnerName: inv.partnerNameSnapshot,
      untaxedAmount: inv.totalAmount.add(inv.withholdingTaxTotal).sub(inv.taxTotal).toFixed(2),
      taxTotal: inv.taxTotal.toFixed(2),
      totalAmount: inv.totalAmount.toFixed(2),
      transactionCode: this.transactionCode(inv),
      taxInvoiceNumber: inv.taxInvoiceNumber,
      exportedAt: inv.efakturExportedAt?.toISOString() ?? null,
      state,
      issues,
    };
  }

  /** Import rules Nusa can check before the upload; Coretax still validates NPWP/NIK/NITKU against its registry. */
  private issues(inv: EfakturInvoice, seller: Seller): EfakturIssue[] {
    const out: EfakturIssue[] = [];
    const error = (message: string) => out.push({ level: 'error', message });
    const warn = (message: string) => out.push({ level: 'warning', message });

    if (!seller.isPkp || !seller.npwp) error('The company is not a PKP with an NPWP');
    else if (!seller.nitku) warn('The company NITKU is empty; NPWP + 000000 (head office) is used');
    if (inv.currencyCode !== 'IDR') error('Export does not support invoices in a foreign currency yet');
    if (localDate(inv.invoiceDate) < CORETAX_START) error('The invoice date is before Coretax took effect (1 January 2025)');

    const type = inv.partnerTaxIdTypeSnapshot;
    if (!type || !inv.partnerTaxIdSnapshot) error('The buyer tax identity (NPWP/NIK) is not recorded on the invoice');
    else if (type === 'PASSPORT') error('Export does not support buyers with a passport yet; create the invoice directly in Coretax');
    else {
      if (type !== 'NPWP' && !inv.partnerAddressSnapshot?.trim()) error('A buyer address is required for buyers without an NPWP');
      if ((type === 'NPWP' || type === 'NIK') && !inv.partnerNitkuSnapshot) warn('The buyer NITKU is empty; NPWP/NIK + 000000 is used');
    }

    if (inv.lines.some((l) => l.lineKind === 'DOWN_PAYMENT_DEDUCTION')) {
      error('Export does not support final invoices with a down payment deduction yet; create the final invoice in Coretax');
    }
    const taxed = inv.lines.filter((l) => l.taxCodeId);
    if (taxed.some((l) => !l.quantity.gt(0) || !lineUntaxed(l).gt(0))) error('A line with PPN has a zero or negative quantity or amount');
    const code = this.transactionCode(inv);
    const fullBase = (l: (typeof taxed)[number]) => l.taxDppNumerator === l.taxDppDenominator;
    if (code === '04' && taxed.some(fullBase)) error('Code 04 is only for lines with a DPP (other value); choose another code or split the invoice');
    if (code === '01' && taxed.some((l) => !fullBase(l))) error('Code 01 is for a full DPP; lines with a DPP (other value) use code 04');
    if (taxed.length < inv.lines.length && !out.some((i) => i.level === 'error')) warn('Lines without PPN are not included in the e-Faktur');
    if (taxed.some((l) => !l.uom?.coretaxUnitCode)) warn('A unit has no Coretax code; UM.0033 (Lainnya) is used');
    if (inv.creditNotes.length) warn('There is a credit note; the buyer records the return in Coretax or the invoice is replaced');
    if (inv.efakturExportedAt && !inv.taxInvoiceNumber) warn('Already exported; uploading again can duplicate the invoice in Coretax');
    return out;
  }

  private toCoretax(inv: EfakturInvoice, seller: Seller): CoretaxTaxInvoice {
    const type = inv.partnerTaxIdTypeSnapshot!;
    const id = inv.partnerTaxIdSnapshot!;
    // NPWP and NIK are both TINs in Coretax; other documents go with an empty TIN and their own number
    const asTin = type === 'NPWP' || type === 'NIK';
    return {
      date: localDate(inv.invoiceDate),
      trxCode: this.transactionCode(inv),
      refDesc: inv.documentNumber ?? '',
      sellerIdtku: seller.nitku ?? `${seller.npwp}000000`,
      buyerTin: asTin ? id : NO_TIN,
      buyerDocument: asTin ? 'TIN' : 'Other ID',
      buyerCountry: BUYER_COUNTRY,
      buyerDocumentNumber: asTin ? '' : id,
      buyerName: inv.partnerNameSnapshot,
      buyerAddress: (inv.partnerAddressSnapshot ?? '').replace(/\s*\n\s*/g, ', '),
      buyerEmail: inv.partner.email ?? '',
      buyerIdtku: asTin ? (inv.partnerNitkuSnapshot ?? `${id}000000`) : '000000',
      lines: inv.lines.filter((l) => l.taxCodeId).map((l) => this.toGoodService(l)),
    };
  }

  /**
   * Price × Qty − TotalDiscount = TaxBase (the untaxed amount). Tax-included lines are restated without the tax:
   * the unit price is rounded up to the cent and the difference shows as discount, so the amounts still add up.
   */
  private toGoodService(l: EfakturInvoice['lines'][number]): CoretaxGoodService {
    const untaxed = lineUntaxed(l);
    let price = l.unitPrice;
    let discount = l.discountAmount;
    if (l.taxPriceIncluded && l.totalAmount.gt(0)) {
      const grossUntaxed = l.subtotal.mul(untaxed).div(l.totalAmount);
      price = grossUntaxed.div(l.quantity).toDecimalPlaces(2, Prisma.Decimal.ROUND_UP);
      discount = price.mul(l.quantity).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP).sub(untaxed);
    }
    const desc = l.description?.trim();
    const name = desc && desc !== l.productNameSnapshot ? `${l.productNameSnapshot} — ${desc}` : l.productNameSnapshot;
    return {
      opt: l.productTypeSnapshot === 'SERVICE' ? 'B' : 'A',
      code: '000000',
      name,
      unit: l.uom?.coretaxUnitCode ?? CORETAX_FALLBACK_UNIT,
      price: price.toFixed(2),
      qty: l.quantity.toFixed(4),
      totalDiscount: discount.toFixed(2),
      taxBase: untaxed.toFixed(2),
      otherTaxBase: l.taxBase.toFixed(2),
      vatRate: l.taxRate.toFixed(2),
      vat: l.taxAmount.toFixed(2),
    };
  }
}
