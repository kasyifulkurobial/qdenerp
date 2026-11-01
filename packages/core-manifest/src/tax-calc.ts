/**
 * Line and document amounts with PPN (Phase 17.2) and PPh Withholding (Phase 18.4a).
 * One implementation for the API (authoritative) and the web previews.
 * Integer arithmetic (BigInt, cents) so both sides produce identical results; ties round away from zero, the same as
 * Decimal ROUND_HALF_UP used for money elsewhere.
 *
 * - priced amount = qty × price − discount (2 decimals)
 * - price excludes tax: untaxed = priced; DPP nilai lain = round0(untaxed × N/D); tax = round0(DPP × rate)
 * - price includes tax: tax = round0(priced × rate·N / (100·D + rate·N)); untaxed = priced − tax; DPP = round0(untaxed × N/D)
 * - withholding tax (PPh 23 / 4(2) / 21 / 22): wht = round0(round0(untaxed) × whtRate)
 * - document totalAmount = untaxedTotal + taxTotal − withholdingTaxTotal
 * Tax amounts, DPP and PPh withholding are whole Rupiah, as e-Faktur/Coretax and e-Bupot report them.
 */

export type TaxScope = 'SALE' | 'PURCHASE';
export type WithholdingTaxType = 'PPH_23' | 'PPH_4_2' | 'PPH_21' | 'PPH_22';

/** The part of a PPN tax code that decides the amounts (also stored as a snapshot on every taxed line). */
export interface TaxRule {
  /** Percent, e.g. "12.00" */
  rate: string | number;
  dppNumerator: number;
  dppDenominator: number;
  priceIncluded: boolean;
}

/** The part of a PPh withholding tax code that decides the withheld amount. */
export interface WithholdingTaxRule {
  /** Percent, e.g. "2.00" or "10.00" */
  rate: string | number;
}

export interface TaxCodeDto extends TaxRule {
  id: string;
  code: string;
  name: string;
  scope: TaxScope;
  rate: string;
  isActive: boolean;
  /** Lines on documents use this code; its amounts can no longer be edited */
  inUse: boolean;
}

export interface TaxCodeInput {
  code: string;
  name: string;
  scope: TaxScope;
  rate: number | string;
  dppNumerator: number;
  dppDenominator: number;
  priceIncluded: boolean;
}

export interface WithholdingTaxCodeDto extends WithholdingTaxRule {
  id: string;
  code: string;
  name: string;
  taxType: WithholdingTaxType;
  /** DJP e-Bupot Unifikasi tax object code, e.g. "24-104-01" */
  taxObjectCode: string;
  scope: TaxScope;
  rate: string;
  isActive: boolean;
  /** Lines or certificates use this code; its rate/type/scope can no longer be edited */
  inUse: boolean;
}

export interface WithholdingTaxCodeInput {
  code: string;
  name: string;
  taxType: WithholdingTaxType;
  taxObjectCode: string;
  scope: TaxScope;
  rate: number | string;
}

/** Tax fields of a document line in API responses (quotations, orders, invoices). */
export interface TaxedLineFields {
  untaxedAmount: string;
  taxCodeId: string | null;
  taxName: string | null;
  taxRate: string;
  taxDppNumerator: number;
  taxDppDenominator: number;
  taxPriceIncluded: boolean;
  /** DPP nilai lain, whole Rupiah */
  taxBase: string;
  taxAmount: string;
  /** PPh Withholding snapshot (Phase 18.4a) */
  withholdingTaxCodeId?: string | null;
  withholdingTaxName?: string | null;
  withholdingTaxType?: WithholdingTaxType | null;
  withholdingTaxObjectCode?: string | null;
  withholdingTaxRate?: string;
  withholdingTaxAmount?: string;
}

/** Tax totals of a document in API responses; totalAmount = untaxedTotal + taxTotal − withholdingTaxTotal. */
export interface TaxedDocumentFields {
  untaxedTotal: string;
  taxTotal: string;
  withholdingTaxTotal?: string;
}

export interface LineAmountInput {
  quantity: string | number;
  unitPrice: string | number;
  discountPercent?: string | number | null;
  tax?: TaxRule | null;
  withholdingTax?: WithholdingTaxRule | null;
}

/** Decimal strings with 2 places. */
export interface LineAmounts {
  subtotal: string;
  discountAmount: string;
  /** Priced amount after discount (includes the PPN when the price includes it) */
  totalAmount: string;
  untaxedAmount: string;
  /** DPP nilai lain, whole Rupiah */
  taxBase: string;
  /** PPN, whole Rupiah */
  taxAmount: string;
  /** PPh withheld on this line, whole Rupiah */
  withholdingTaxAmount: string;
}

export interface DocumentAmounts {
  subtotal: string;
  discountTotal: string;
  untaxedTotal: string;
  taxTotal: string;
  withholdingTaxTotal: string;
  /** What the partner owes / is owed: untaxed + tax − withholdingTax */
  totalAmount: string;
}

/** Parses a decimal (string or number) into an integer scaled by 10^places, rounding extra digits half away from zero. */
function scaled(value: string | number, places: number): bigint {
  const text = typeof value === 'number' ? value.toFixed(places + 2) : String(value).trim();
  const m = /^([+-]?)(\d*)(?:\.(\d*))?$/.exec(text);
  if (!m || (m[2] === '' && (m[3] ?? '') === '')) throw new Error(`Angka tidak valid: ${value}`);
  const [, sign, int, frac = ''] = m;
  const digits = BigInt((int || '0') + frac.padEnd(places + 1, '0').slice(0, places + 1));
  const rounded = divRound(digits, 10n);
  return sign === '-' ? -rounded : rounded;
}

/** n / d rounded to the nearest integer, ties away from zero. */
function divRound(n: bigint, d: bigint): bigint {
  const q = n / d;
  const r = n % d;
  const abs = (x: bigint) => (x < 0n ? -x : x);
  if (2n * abs(r) >= abs(d)) return q + ((n < 0n) !== (d < 0n) ? -1n : 1n);
  return q;
}

function cents(value: bigint): string {
  const negative = value < 0n;
  const abs = negative ? -value : value;
  const text = `${abs / 100n}.${(abs % 100n).toString().padStart(2, '0')}`;
  return negative ? `-${text}` : text;
}

export function computeTaxedLine(input: LineAmountInput): LineAmounts {
  const quantity = scaled(input.quantity, 4);
  const price = scaled(input.unitPrice, 2);
  const discount = scaled(input.discountPercent ?? 0, 2);
  const subtotal = divRound(quantity * price, 10_000n);
  const discountAmount = divRound(subtotal * discount, 10_000n);
  const total = subtotal - discountAmount;

  let untaxed = total;
  let taxRp = 0n;
  let baseRp = 0n;
  if (input.tax) {
    const rate = scaled(input.tax.rate, 2); // 12.00% -> 1200
    const n = BigInt(input.tax.dppNumerator);
    const d = BigInt(input.tax.dppDenominator);
    if (n <= 0n || d <= 0n) throw new Error('The DPP factor must be positive');
    if (input.tax.priceIncluded) {
      taxRp = divRound(total * rate * n, (10_000n * d + rate * n) * 100n);
      untaxed = total - taxRp * 100n;
      baseRp = divRound(untaxed * n, d * 100n);
    } else {
      baseRp = divRound(untaxed * n, d * 100n);
      taxRp = divRound(baseRp * rate, 10_000n);
    }
  }

  let whtRp = 0n;
  if (input.withholdingTax) {
    const whtRate = scaled(input.withholdingTax.rate, 2);
    const untaxedRp = divRound(untaxed, 100n);
    whtRp = divRound(untaxedRp * whtRate, 10_000n);
  }

  return {
    subtotal: cents(subtotal),
    discountAmount: cents(discountAmount),
    totalAmount: cents(total),
    untaxedAmount: cents(untaxed),
    taxBase: cents(baseRp * 100n),
    taxAmount: cents(taxRp * 100n),
    withholdingTaxAmount: cents(whtRp * 100n),
  };
}

export function sumLineAmounts(
  lines: Array<Pick<LineAmounts, 'subtotal' | 'discountAmount' | 'untaxedAmount' | 'taxAmount'> & { withholdingTaxAmount?: string }>,
): DocumentAmounts {
  const add = (key: 'subtotal' | 'discountAmount' | 'untaxedAmount' | 'taxAmount') => lines.reduce((acc, l) => acc + scaled(l[key], 2), 0n);
  const untaxed = add('untaxedAmount');
  const tax = add('taxAmount');
  const wht = lines.reduce((acc, l) => acc + scaled(l.withholdingTaxAmount ?? '0', 2), 0n);
  return {
    subtotal: cents(add('subtotal')),
    discountTotal: cents(add('discountAmount')),
    untaxedTotal: cents(untaxed),
    taxTotal: cents(tax),
    withholdingTaxTotal: cents(wht),
    totalAmount: cents(untaxed + tax - wht),
  };
}

/** "PPN 12% (DPP 11/12)" style label for a tax rule. */
export function describeTaxRule(rule: TaxRule): string {
  const rate = Number(rule.rate).toLocaleString('id-ID', { maximumFractionDigits: 2 });
  const dpp = rule.dppNumerator === rule.dppDenominator ? '' : ` (DPP ${rule.dppNumerator}/${rule.dppDenominator})`;
  return `${rate}%${dpp}${rule.priceIncluded ? ', price includes tax' : ''}`;
}

/** "PPh 23 · 2% (24-104-01)" style label for a withholding tax code. */
export function describeWithholdingTax(code: Pick<WithholdingTaxCodeDto, 'taxType' | 'rate' | 'taxObjectCode'>): string {
  const typeLabel: Record<WithholdingTaxType, string> = {
    PPH_23: 'PPh 23',
    PPH_4_2: 'PPh 4(2) Final',
    PPH_21: 'PPh 21',
    PPH_22: 'PPh 22',
  };
  const rate = Number(code.rate).toLocaleString('id-ID', { maximumFractionDigits: 2 });
  return `${typeLabel[code.taxType]} · ${rate}% (${code.taxObjectCode})`;
}

/**
 * Cash rounding (Phase 17.2c): the amount that rounds `total` to the nearest `step` Rupiah (ties round up), e.g.
 * 12.345 with step 100 → "-45.00" (pays 12.300). "0.00" without a step.
 */
export function cashRoundingOf(total: string | number, step: number): string {
  if (!step || step <= 0) return '0.00';
  const t = scaled(total, 2);
  const unit = BigInt(Math.round(step)) * 100n;
  return cents(divRound(t, unit) * unit - t);
}
