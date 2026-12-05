import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, TaxCode, TaxScope, WithholdingTaxCode } from '@prisma/client';
import type { TaxCodeDto, WithholdingTaxCodeDto } from '@nusa-erp/core-manifest';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService, changesOf, providedFields } from '../audit/audit.service';
import {
  CreateTaxCodeDto,
  CreateWithholdingTaxCodeDto,
  QueryTaxCodesDto,
  UpdateTaxCodeDto,
  UpdateWithholdingTaxCodeDto,
} from './dto/tax-code.dto';

type Db = PrismaService | Prisma.TransactionClient;

export interface TaxActor {
  tenantId: string;
  companyId: string;
  userId: string;
}

/** PMK 131/2024: 12% on a DPP nilai lain of 11/12 for goods and services other than luxury goods. */
const DEFAULT_TAX_CODES: Array<Omit<Prisma.TaxCodeUncheckedCreateInput, 'tenantId' | 'companyId'>> = [
  { code: 'PPN12-K', name: 'PPN Keluaran 12% (DPP 11/12)', scope: 'SALE', rate: 12, dppNumerator: 11, dppDenominator: 12, priceIncluded: false },
  { code: 'PPN12-KT', name: 'PPN Keluaran 12% (DPP 11/12), harga termasuk PPN', scope: 'SALE', rate: 12, dppNumerator: 11, dppDenominator: 12, priceIncluded: true },
  { code: 'PPN12-M', name: 'PPN Masukan 12% (DPP 11/12)', scope: 'PURCHASE', rate: 12, dppNumerator: 11, dppDenominator: 12, priceIncluded: false },
  { code: 'PPN12-MT', name: 'PPN Masukan 12% (DPP 11/12), harga termasuk PPN', scope: 'PURCHASE', rate: 12, dppNumerator: 11, dppDenominator: 12, priceIncluded: true },
];

/** Standard Indonesian PPh withholding tax codes (e-Bupot Unifikasi tax object codes). */
const DEFAULT_WITHHOLDING_TAX_CODES: Array<Omit<Prisma.WithholdingTaxCodeUncheckedCreateInput, 'tenantId' | 'companyId'>> = [
  { code: 'PPH23-JASA', name: 'PPh 23 Jasa Manajemen, Teknik & Konsultan (2%)', taxType: 'PPH_23', taxObjectCode: '24-104-01', scope: 'PURCHASE', rate: 2 },
  { code: 'PPH23-SEWA', name: 'PPh 23 Sewa Harta Selain Tanah/Bangunan (2%)', taxType: 'PPH_23', taxObjectCode: '24-100-01', scope: 'PURCHASE', rate: 2 },
  { code: 'PPH42-SEWA', name: 'PPh Final 4(2) Sewa Tanah & Bangunan (10%)', taxType: 'PPH_4_2', taxObjectCode: '28-403-01', scope: 'PURCHASE', rate: 10 },
  { code: 'PPH21-AHLI', name: 'PPh 21 Tenaga Ahli / Bukan Pegawai (Efektif 2.5%)', taxType: 'PPH_21', taxObjectCode: '21-100-07', scope: 'PURCHASE', rate: 2.5 },
  { code: 'PPH23-DIPOTONG', name: 'PPh 23 Dipotong Pelanggan (2%)', taxType: 'PPH_23', taxObjectCode: '24-104-01', scope: 'SALE', rate: 2 },
  { code: 'PPH42-DIPOTONG', name: 'PPh Final 4(2) Dipotong Pelanggan (10%)', taxType: 'PPH_4_2', taxObjectCode: '28-403-01', scope: 'SALE', rate: 10 },
];

export { taxRuleOfLine, taxSnapshotOf, withholdingRuleOfLine } from './tax-amounts';

@Injectable()
export class TaxesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** Seeds the standard PPN codes once per company (when it has none yet). */
  async ensureDefaults(tenantId: string, companyId: string): Promise<void> {
    if (await this.prisma.taxCode.count({ where: { companyId } })) return;
    await this.prisma.taxCode.createMany({ data: DEFAULT_TAX_CODES.map((c) => ({ ...c, tenantId, companyId })), skipDuplicates: true });
  }

  /** Seeds the standard PPh withholding codes once per company (when it has none yet). */
  async ensureWithholdingDefaults(tenantId: string, companyId: string): Promise<void> {
    if (await this.prisma.withholdingTaxCode.count({ where: { companyId } })) return;
    await this.prisma.withholdingTaxCode.createMany({
      data: DEFAULT_WITHHOLDING_TAX_CODES.map((c) => ({ ...c, tenantId, companyId })),
      skipDuplicates: true,
    });
  }

  async list(actor: TaxActor, q: QueryTaxCodesDto): Promise<TaxCodeDto[]> {
    await this.ensureDefaults(actor.tenantId, actor.companyId);
    const codes = await this.prisma.taxCode.findMany({
      where: { tenantId: actor.tenantId, companyId: actor.companyId, ...(q.scope ? { scope: q.scope } : {}), ...(q.includeInactive ? {} : { isActive: true }) },
      include: { _count: { select: { invoiceLines: true, salesOrderLines: true, purchaseOrderLines: true, posOrderLines: true } } },
      orderBy: [{ scope: 'asc' }, { code: 'asc' }],
    });
    return codes.map((c) => toDto(c, c._count.invoiceLines + c._count.salesOrderLines + c._count.purchaseOrderLines + c._count.posOrderLines > 0));
  }

  async create(actor: TaxActor, dto: CreateTaxCodeDto): Promise<TaxCodeDto> {
    const code = dto.code.trim().toUpperCase();
    assertRule(dto.dppNumerator, dto.dppDenominator);
    try {
      const created = await this.prisma.taxCode.create({
        data: {
          tenantId: actor.tenantId,
          companyId: actor.companyId,
          code,
          name: dto.name.trim(),
          scope: dto.scope,
          rate: new Prisma.Decimal(dto.rate),
          dppNumerator: dto.dppNumerator,
          dppDenominator: dto.dppDenominator,
          priceIncluded: dto.priceIncluded,
        },
      });
      await this.log(actor, 'TAX_CODE_CREATED', created.id, { code, scope: dto.scope, rate: dto.rate });
      return toDto(created, false);
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') throw new ConflictException(`Tax code ${code} is already in use`);
      throw err;
    }
  }

  /** Codes already used on documents keep their amounts; only the name and active state change. */
  async update(actor: TaxActor, id: string, dto: UpdateTaxCodeDto): Promise<TaxCodeDto> {
    const existing = await this.prisma.taxCode.findFirst({ where: { id, tenantId: actor.tenantId, companyId: actor.companyId } });
    if (!existing) throw new NotFoundException('Tax code not found');
    const inUse = await this.isInUse(id);
    const changesAmounts = dto.rate !== undefined || dto.dppNumerator !== undefined || dto.dppDenominator !== undefined || dto.priceIncluded !== undefined || dto.scope !== undefined;
    if (inUse && changesAmounts) {
      throw new BadRequestException('This tax code is already used on documents; its rate, DPP and scope cannot be changed. Create a new tax code.');
    }
    assertRule(dto.dppNumerator ?? existing.dppNumerator, dto.dppDenominator ?? existing.dppDenominator);
    const updated = await this.prisma.taxCode.update({
      where: { id },
      data: {
        name: dto.name?.trim(),
        isActive: dto.isActive,
        scope: dto.scope,
        rate: dto.rate !== undefined ? new Prisma.Decimal(dto.rate) : undefined,
        dppNumerator: dto.dppNumerator,
        dppDenominator: dto.dppDenominator,
        priceIncluded: dto.priceIncluded,
      },
    });
    await this.log(actor, 'TAX_CODE_UPDATED', id, {
      updatedFields: providedFields(dto),
      ...changesOf(existing as unknown as Record<string, unknown>, updated as unknown as Record<string, unknown>, ['name', 'isActive', 'scope', 'rate', 'dppNumerator', 'dppDenominator', 'priceIncluded']),
    });
    return toDto(updated, inUse);
  }

  // -------------------------------------------------------------
  // WITHHOLDING TAX CODES (PPh 23, 4(2), 21, 22 — Phase 18.4a)
  // -------------------------------------------------------------

  async listWithholding(actor: TaxActor, q: QueryTaxCodesDto): Promise<WithholdingTaxCodeDto[]> {
    await this.ensureWithholdingDefaults(actor.tenantId, actor.companyId);
    const codes = await this.prisma.withholdingTaxCode.findMany({
      where: {
        tenantId: actor.tenantId,
        companyId: actor.companyId,
        ...(q.scope ? { scope: q.scope } : {}),
        ...(q.includeInactive ? {} : { isActive: true }),
      },
      include: { _count: { select: { invoiceLines: true, purchaseOrderLines: true } } },
      orderBy: [{ scope: 'asc' }, { code: 'asc' }],
    });
    return codes.map((c) => toWithholdingDto(c, c._count.invoiceLines + c._count.purchaseOrderLines > 0));
  }

  async createWithholding(actor: TaxActor, dto: CreateWithholdingTaxCodeDto): Promise<WithholdingTaxCodeDto> {
    assertWithholdingScope(dto.taxType, dto.scope);
    const code = dto.code.trim().toUpperCase();
    try {
      const created = await this.prisma.withholdingTaxCode.create({
        data: {
          tenantId: actor.tenantId,
          companyId: actor.companyId,
          code,
          name: dto.name.trim(),
          taxType: dto.taxType,
          taxObjectCode: dto.taxObjectCode.trim(),
          scope: dto.scope,
          rate: new Prisma.Decimal(dto.rate),
        },
      });
      await this.audit.log({
        tenantId: actor.tenantId,
        companyId: actor.companyId,
        userId: actor.userId,
        action: 'WITHHOLDING_TAX_CODE_CREATED',
        entity: 'WithholdingTaxCode',
        entityId: created.id,
        payload: { code, taxType: dto.taxType, taxObjectCode: dto.taxObjectCode, scope: dto.scope, rate: dto.rate },
      });
      return toWithholdingDto(created, false);
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new ConflictException(`Withholding tax code ${code} is already in use`);
      }
      throw err;
    }
  }

  async updateWithholding(actor: TaxActor, id: string, dto: UpdateWithholdingTaxCodeDto): Promise<WithholdingTaxCodeDto> {
    const existing = await this.prisma.withholdingTaxCode.findFirst({ where: { id, tenantId: actor.tenantId, companyId: actor.companyId } });
    if (!existing) throw new NotFoundException('Withholding tax code not found');
    assertWithholdingScope(dto.taxType ?? existing.taxType, dto.scope ?? existing.scope);
    const inUse = await this.isWithholdingInUse(id);
    const changesAmounts = dto.rate !== undefined || dto.taxType !== undefined || dto.taxObjectCode !== undefined || dto.scope !== undefined;
    if (inUse && changesAmounts) {
      throw new BadRequestException('This withholding tax code is already used on documents; its rate, type, object code and scope cannot be changed. Create a new code.');
    }
    const updated = await this.prisma.withholdingTaxCode.update({
      where: { id },
      data: {
        name: dto.name?.trim(),
        isActive: dto.isActive,
        taxType: dto.taxType,
        taxObjectCode: dto.taxObjectCode?.trim(),
        scope: dto.scope,
        rate: dto.rate !== undefined ? new Prisma.Decimal(dto.rate) : undefined,
      },
    });
    await this.audit.log({
      tenantId: actor.tenantId,
      companyId: actor.companyId,
      userId: actor.userId,
      action: 'WITHHOLDING_TAX_CODE_UPDATED',
      entity: 'WithholdingTaxCode',
      entityId: id,
      payload: {
        updatedFields: providedFields(dto),
        ...changesOf(existing as unknown as Record<string, unknown>, updated as unknown as Record<string, unknown>, ['name', 'isActive', 'taxType', 'taxObjectCode', 'scope', 'rate']),
      },
    });
    return toWithholdingDto(updated, inUse);
  }

  /**
   * Validated codes for document lines, keyed by id: same company, active, matching scope, and the company must be PKP
   * (only a Pengusaha Kena Pajak charges output PPN or credits input PPN).
   */
  async resolveForLines(db: Db, tenantId: string, companyId: string, ids: string[], scope: TaxScope): Promise<Map<string, TaxCode>> {
    const unique = [...new Set(ids)];
    if (!unique.length) return new Map();
    const company = await db.company.findFirst({ where: { id: companyId, tenantId }, select: { isPkp: true } });
    if (!company?.isPkp) throw new BadRequestException('The company is not PKP; tax cannot be charged. Set the PKP status in the company profile.');
    const codes = await db.taxCode.findMany({ where: { id: { in: unique }, tenantId, companyId } });
    for (const id of unique) {
      const c = codes.find((x) => x.id === id);
      if (!c) throw new BadRequestException('Tax code not found or belongs to another company');
      if (!c.isActive) throw new BadRequestException(`Tax code ${c.code} is no longer active`);
      if (c.scope !== scope) throw new BadRequestException(`Tax code ${c.code} is for ${c.scope === 'SALE' ? 'sales' : 'purchases'} and cannot be used on this document`);
    }
    return new Map(codes.map((c) => [c.id, c]));
  }

  /**
   * Validated PPh withholding codes for document lines, keyed by id.
   * Unlike PPN, corporate taxpayers (PT/CV/Badan) must withhold PPh even if they are not PKP.
   */
  async resolveWithholdingForLines(db: Db, tenantId: string, companyId: string, ids: string[], scope: TaxScope): Promise<Map<string, WithholdingTaxCode>> {
    const unique = [...new Set(ids)];
    if (!unique.length) return new Map();
    const codes = await db.withholdingTaxCode.findMany({ where: { id: { in: unique }, tenantId, companyId } });
    for (const id of unique) {
      const c = codes.find((x) => x.id === id);
      if (!c) throw new BadRequestException('Withholding tax code not found or belongs to another company');
      if (!c.isActive) throw new BadRequestException(`Withholding tax code ${c.code} is no longer active`);
      assertWithholdingScope(c.taxType, c.scope);
      if (c.scope !== scope) {
        throw new BadRequestException(`Withholding tax code ${c.code} is for ${c.scope === 'SALE' ? 'sales' : 'purchases'} and cannot be used on this document`);
      }
    }
    return new Map(codes.map((c) => [c.id, c]));
  }

  /** A product's default tax code: same company and the right scope (active or not; documents check again on use). */
  async assertDefaultCode(tenantId: string, companyId: string, id: string | null | undefined, scope: TaxScope): Promise<void> {
    if (!id) return;
    const code = await this.prisma.taxCode.findFirst({ where: { id, tenantId, companyId }, select: { scope: true, code: true } });
    if (!code) throw new BadRequestException('Default tax code not found or belongs to another company');
    if (code.scope !== scope) throw new BadRequestException(`Tax code ${code.code} is not for ${scope === 'SALE' ? 'sales' : 'purchases'}`);
  }

  /** Codes on any document line keep their amounts (product defaults do not count). */
  private async isInUse(id: string): Promise<boolean> {
    const counts = await Promise.all([
      this.prisma.invoiceLine.count({ where: { taxCodeId: id } }),
      this.prisma.salesOrderLine.count({ where: { taxCodeId: id } }),
      this.prisma.purchaseOrderLine.count({ where: { taxCodeId: id } }),
      this.prisma.posOrderLine.count({ where: { taxCodeId: id } }),
    ]);
    return counts.some((n) => n > 0);
  }

  private async isWithholdingInUse(id: string): Promise<boolean> {
    const counts = await Promise.all([
      this.prisma.invoiceLine.count({ where: { withholdingTaxCodeId: id } }),
      this.prisma.purchaseOrderLine.count({ where: { withholdingTaxCodeId: id } }),
    ]);
    return counts.some((n) => n > 0);
  }

  private log(actor: TaxActor, action: string, entityId: string, payload: Record<string, unknown>) {
    return this.audit.log({ tenantId: actor.tenantId, companyId: actor.companyId, userId: actor.userId, action, entity: 'TaxCode', entityId, payload });
  }
}

function assertRule(n: number, d: number) {
  if (n > d) throw new BadRequestException('The DPP factor cannot exceed 1 (numerator ≤ denominator)');
}

function toDto(c: TaxCode, inUse: boolean): TaxCodeDto {
  return {
    id: c.id,
    code: c.code,
    name: c.name,
    scope: c.scope,
    rate: c.rate.toFixed(2),
    dppNumerator: c.dppNumerator,
    dppDenominator: c.dppDenominator,
    priceIncluded: c.priceIncluded,
    isActive: c.isActive,
    inUse,
  };
}

/** PPh 21 is withheld on payments to individuals (purchase side); there is no prepaid PPh 21 account for sales. */
export function assertWithholdingScope(taxType: string, scope: string): void {
  if (taxType === 'PPH_21' && scope === 'SALE') {
    throw new BadRequestException('PPh 21 withholding is only supported on the purchase side; it cannot be used on sales documents');
  }
}

function toWithholdingDto(c: WithholdingTaxCode, inUse: boolean): WithholdingTaxCodeDto {
  return {
    id: c.id,
    code: c.code,
    name: c.name,
    taxType: c.taxType,
    taxObjectCode: c.taxObjectCode,
    scope: c.scope,
    rate: c.rate.toFixed(2),
    isActive: c.isActive,
    inUse,
  };
}
