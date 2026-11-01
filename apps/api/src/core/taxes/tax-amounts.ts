import { Prisma, TaxCode, WithholdingTaxCode, WithholdingTaxType } from '@prisma/client';
import {
  computeTaxedLine,
  type TaxRule,
  type TaxedDocumentFields,
  type TaxedLineFields,
  type WithholdingTaxRule,
} from '@nusa-erp/core-manifest';

const ZERO = new Prisma.Decimal(0);

/**
 * Line amounts for every document (quotations, orders, invoices, POS) from the shared core-manifest calculator, the same
 * code the web previews use: priced amount, whole-Rupiah DPP nilai lain, PPN, and PPh withholding.
 */
export function taxedLineAmounts(
  quantity: Prisma.Decimal.Value,
  unitPrice: Prisma.Decimal.Value,
  discountPercent: Prisma.Decimal.Value,
  tax: TaxRule | null = null,
  withholdingTax: WithholdingTaxRule | null = null,
) {
  const r = computeTaxedLine({
    quantity: new Prisma.Decimal(quantity).toString(),
    unitPrice: new Prisma.Decimal(unitPrice).toString(),
    discountPercent: new Prisma.Decimal(discountPercent).toString(),
    tax,
    withholdingTax,
  });
  const d = (v: string) => new Prisma.Decimal(v);
  return {
    subtotal: d(r.subtotal),
    discountAmount: d(r.discountAmount),
    totalAmount: d(r.totalAmount),
    taxBase: d(r.taxBase),
    taxAmount: d(r.taxAmount),
    withholdingTaxAmount: d(r.withholdingTaxAmount),
  };
}

/** Untaxed part of a line: the priced amount, minus the tax when the price includes it. */
export function lineUntaxed(line: { totalAmount: Prisma.Decimal; taxAmount?: Prisma.Decimal | null; taxPriceIncluded?: boolean | null }): Prisma.Decimal {
  return line.taxPriceIncluded ? line.totalAmount.sub(line.taxAmount ?? ZERO) : line.totalAmount;
}

type Amount = Prisma.Decimal | Prisma.DecimalJsLike | string | number;

/**
 * Document totals: totalAmount is what the partner pays/owes net of withholding tax
 * (`untaxedTotal + taxTotal - withholdingTaxTotal`).
 */
export function documentTotals(
  lines: Array<{
    subtotal?: Amount;
    discountAmount?: Amount;
    totalAmount?: Amount;
    taxAmount?: Amount;
    taxPriceIncluded?: boolean | null;
    withholdingTaxAmount?: Amount;
  }>,
) {
  const d = (v?: Amount) => new Prisma.Decimal((v ?? 0) as Prisma.Decimal.Value);
  const add = (values: Prisma.Decimal[]) => values.reduce((acc, v) => acc.add(v), ZERO);
  const taxTotal = add(lines.map((l) => d(l.taxAmount)));
  const withholdingTaxTotal = add(lines.map((l) => d(l.withholdingTaxAmount)));
  const untaxed = add(lines.map((l) => lineUntaxed({ totalAmount: d(l.totalAmount), taxAmount: d(l.taxAmount), taxPriceIncluded: l.taxPriceIncluded })));
  return {
    subtotal: add(lines.map((l) => d(l.subtotal))),
    discountTotal: add(lines.map((l) => d(l.discountAmount))),
    taxTotal,
    withholdingTaxTotal,
    totalAmount: untaxed.add(taxTotal).sub(withholdingTaxTotal),
  };
}

/** Tax snapshot plus amounts of one line priced with `code` (or untaxed) and optional `withholdingCode`. */
export function taxedLine(
  quantity: Prisma.Decimal.Value,
  unitPrice: Prisma.Decimal.Value,
  discountPercent: Prisma.Decimal.Value,
  code: TaxCode | null,
  withholdingCode: WithholdingTaxCode | null = null,
) {
  const snapshot = taxSnapshotOf(code, withholdingCode);
  return {
    ...snapshot,
    ...taxedLineAmounts(quantity, unitPrice, discountPercent, taxRuleOfLine(snapshot), withholdingRuleOfLine(snapshot)),
  };
}

export interface TaxSnapshot {
  taxCodeId: string | null;
  taxNameSnapshot: string | null;
  taxRate: Prisma.Decimal;
  taxDppNumerator: number;
  taxDppDenominator: number;
  taxPriceIncluded: boolean;
  withholdingTaxCodeId: string | null;
  withholdingTaxNameSnapshot: string | null;
  withholdingTaxType: WithholdingTaxType | null;
  withholdingTaxObjectCode: string | null;
  withholdingTaxRate: Prisma.Decimal;
}

/** Tax fields copied onto a document line; the line keeps them even if the code changes later. */
export function taxSnapshotOf(code: TaxCode | null, withholdingCode: WithholdingTaxCode | null = null): TaxSnapshot {
  return {
    taxCodeId: code?.id ?? null,
    taxNameSnapshot: code?.name ?? null,
    taxRate: code?.rate ?? ZERO,
    taxDppNumerator: code?.dppNumerator ?? 1,
    taxDppDenominator: code?.dppDenominator ?? 1,
    taxPriceIncluded: code?.priceIncluded ?? false,
    withholdingTaxCodeId: withholdingCode?.id ?? null,
    withholdingTaxNameSnapshot: withholdingCode?.name ?? null,
    withholdingTaxType: withholdingCode?.taxType ?? null,
    withholdingTaxObjectCode: withholdingCode?.taxObjectCode ?? null,
    withholdingTaxRate: withholdingCode?.rate ?? ZERO,
  };
}

/** The snapshot fields of an existing line (to copy it onto a derived document line). */
export function snapshotOfLine(
  line: Omit<TaxSnapshot, 'withholdingTaxCodeId' | 'withholdingTaxNameSnapshot' | 'withholdingTaxType' | 'withholdingTaxObjectCode' | 'withholdingTaxRate'> & {
    withholdingTaxCodeId?: string | null;
    withholdingTaxNameSnapshot?: string | null;
    withholdingTaxType?: WithholdingTaxType | null;
    withholdingTaxObjectCode?: string | null;
    withholdingTaxRate?: Prisma.Decimal;
  },
): TaxSnapshot {
  return {
    taxCodeId: line.taxCodeId,
    taxNameSnapshot: line.taxNameSnapshot,
    taxRate: line.taxRate,
    taxDppNumerator: line.taxDppNumerator,
    taxDppDenominator: line.taxDppDenominator,
    taxPriceIncluded: line.taxPriceIncluded,
    withholdingTaxCodeId: line.withholdingTaxCodeId ?? null,
    withholdingTaxNameSnapshot: line.withholdingTaxNameSnapshot ?? null,
    withholdingTaxType: line.withholdingTaxType ?? null,
    withholdingTaxObjectCode: line.withholdingTaxObjectCode ?? null,
    withholdingTaxRate: line.withholdingTaxRate ?? ZERO,
  };
}

/** The amount rule of a taxed line snapshot, or null for an untaxed line. */
export function taxRuleOfLine(line: { taxCodeId: string | null; taxRate: Prisma.Decimal; taxDppNumerator: number; taxDppDenominator: number; taxPriceIncluded: boolean }): TaxRule | null {
  if (!line.taxCodeId) return null;
  return { rate: line.taxRate.toFixed(2), dppNumerator: line.taxDppNumerator, dppDenominator: line.taxDppDenominator, priceIncluded: line.taxPriceIncluded };
}

/** The withholding rule of a line snapshot, or null when no withholding tax applies. */
export function withholdingRuleOfLine(line: { withholdingTaxCodeId?: string | null; withholdingTaxRate?: Prisma.Decimal }): WithholdingTaxRule | null {
  if (!line.withholdingTaxCodeId || !line.withholdingTaxRate) return null;
  return { rate: line.withholdingTaxRate.toFixed(2) };
}

type StoredTaxLine = Omit<TaxSnapshot, 'withholdingTaxCodeId' | 'withholdingTaxNameSnapshot' | 'withholdingTaxType' | 'withholdingTaxObjectCode' | 'withholdingTaxRate'> & {
  totalAmount: Prisma.Decimal;
  taxBase: Prisma.Decimal;
  taxAmount: Prisma.Decimal;
  withholdingTaxCodeId?: string | null;
  withholdingTaxNameSnapshot?: string | null;
  withholdingTaxType?: WithholdingTaxType | null;
  withholdingTaxObjectCode?: string | null;
  withholdingTaxRate?: Prisma.Decimal;
  withholdingTaxAmount?: Prisma.Decimal;
};

/** Persisted tax fields of a computed line (snapshot + amounts). */
export function taxFieldsOf(
  line: Omit<TaxSnapshot, 'withholdingTaxCodeId' | 'withholdingTaxNameSnapshot' | 'withholdingTaxType' | 'withholdingTaxObjectCode' | 'withholdingTaxRate'> & {
    taxBase: Prisma.Decimal;
    taxAmount: Prisma.Decimal;
    withholdingTaxCodeId?: string | null;
    withholdingTaxNameSnapshot?: string | null;
    withholdingTaxType?: WithholdingTaxType | null;
    withholdingTaxObjectCode?: string | null;
    withholdingTaxRate?: Prisma.Decimal;
    withholdingTaxAmount?: Prisma.Decimal;
  },
) {
  return {
    ...snapshotOfLine(line),
    taxBase: line.taxBase,
    taxAmount: line.taxAmount,
    withholdingTaxAmount: line.withholdingTaxAmount ?? ZERO,
  };
}

/** API representation of a stored line's tax (TaxedLineFields). */
export function taxedLineDto(line: StoredTaxLine): TaxedLineFields {
  return {
    untaxedAmount: lineUntaxed(line).toFixed(2),
    taxCodeId: line.taxCodeId,
    taxName: line.taxNameSnapshot,
    taxRate: line.taxRate.toFixed(2),
    taxDppNumerator: line.taxDppNumerator,
    taxDppDenominator: line.taxDppDenominator,
    taxPriceIncluded: line.taxPriceIncluded,
    taxBase: line.taxBase.toFixed(2),
    taxAmount: line.taxAmount.toFixed(2),
    withholdingTaxCodeId: line.withholdingTaxCodeId ?? null,
    withholdingTaxName: line.withholdingTaxNameSnapshot ?? null,
    withholdingTaxType: line.withholdingTaxType ?? null,
    withholdingTaxObjectCode: line.withholdingTaxObjectCode ?? null,
    withholdingTaxRate: (line.withholdingTaxRate ?? ZERO).toFixed(2),
    withholdingTaxAmount: (line.withholdingTaxAmount ?? ZERO).toFixed(2),
  };
}

/** API representation of a stored document's tax totals (TaxedDocumentFields). */
export function taxedDocumentDto(doc: { totalAmount: Prisma.Decimal; taxTotal: Prisma.Decimal; withholdingTaxTotal?: Prisma.Decimal }): TaxedDocumentFields {
  const wht = doc.withholdingTaxTotal ?? ZERO;
  return {
    untaxedTotal: doc.totalAmount.add(wht).sub(doc.taxTotal).toFixed(2),
    taxTotal: doc.taxTotal.toFixed(2),
    withholdingTaxTotal: wht.toFixed(2),
  };
}
