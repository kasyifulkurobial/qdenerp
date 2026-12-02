import { FinancialAccountType, FinancialJournalType, InvoiceDocumentType, PaymentDirection, Prisma } from '@prisma/client';
import { taxedLineAmounts } from '../../core/taxes/tax-amounts';

export { lineUntaxed, taxedLineAmounts } from '../../core/taxes/tax-amounts';

export const INVOICING_MODULE_ID = 'invoicing';

/** IDR: 2 decimals, half-up (docs/phase-11-invoicing-plan.md §2). */
export const MONEY_DECIMALS = 2;
export const ZERO = new Prisma.Decimal(0);

export function money(value: Prisma.Decimal.Value): Prisma.Decimal {
  return new Prisma.Decimal(value).toDecimalPlaces(MONEY_DECIMALS, Prisma.Decimal.ROUND_HALF_UP);
}

export function sum(values: Prisma.Decimal[]): Prisma.Decimal {
  return values.reduce((acc, v) => acc.add(v), ZERO);
}

export function formatIdr(value: Prisma.Decimal): string {
  return `Rp ${Number(value).toLocaleString('id-ID', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
}

export type AccountRole =
  | 'RECEIVABLE'
  | 'CASH'
  | 'BANK'
  | 'STOCK_PURCHASE_CLEARING'
  | 'LANDED_COST_CLEARING'
  | 'WIP'
  | 'PRODUCTION_ABSORBED'
  | 'PAYABLE'
  | 'CUSTOMER_DOWN_PAYMENT'
  | 'SALES_REVENUE'
  | 'PURCHASE_EXPENSE'
  | 'PURCHASE_PRICE_DIFFERENCE'
  | 'VAT_OUTPUT'
  | 'VAT_INPUT'
  | 'WITHHOLDING_PAYABLE_23'
  | 'WITHHOLDING_PAYABLE_4_2'
  | 'WITHHOLDING_PAYABLE_21'
  | 'WITHHOLDING_PAYABLE_22'
  | 'PREPAID_TAX_23'
  | 'PREPAID_TAX_4_2'
  | 'PREPAID_TAX_22'
  | 'INVENTORY_ASSET'
  | 'COGS'
  | 'INVENTORY_ADJUSTMENT'
  | 'INVENTORY_REVALUATION'
  | 'CASH_ROUNDING';

/** Operational accounts created per company on first use. Codes are stable identifiers. */
export const DEFAULT_ACCOUNTS: Array<{ role: AccountRole; code: string; name: string; type: FinancialAccountType; reportGroup: string; reconcilable: boolean }> = [
  { role: 'CASH', code: '1010', name: 'Kas', type: 'ASSET', reportGroup: 'CURRENT_ASSET', reconcilable: true },
  { role: 'BANK', code: '1020', name: 'Bank', type: 'ASSET', reportGroup: 'CURRENT_ASSET', reconcilable: true },
  { role: 'RECEIVABLE', code: '1100', name: 'Piutang Usaha', type: 'ASSET', reportGroup: 'CURRENT_ASSET', reconcilable: false },
  { role: 'INVENTORY_ASSET', code: '1200', name: 'Persediaan Barang Dagang', type: 'ASSET', reportGroup: 'CURRENT_ASSET', reconcilable: false },
  { role: 'STOCK_PURCHASE_CLEARING', code: '1300', name: 'Pembelian Persediaan (Belum Dinilai)', type: 'ASSET', reportGroup: 'CURRENT_ASSET', reconcilable: false },
  { role: 'WIP', code: '1250', name: 'Barang Dalam Proses (WIP)', type: 'ASSET', reportGroup: 'CURRENT_ASSET', reconcilable: false },
  { role: 'LANDED_COST_CLEARING', code: '1310', name: 'Akrual Biaya Masuk (Clearing)', type: 'ASSET', reportGroup: 'CURRENT_ASSET', reconcilable: false },
  // PPN (Phase 17.2): input tax is credited against output tax in the monthly settlement (a manual entry)
  { role: 'VAT_INPUT', code: '1410', name: 'PPN Masukan', type: 'ASSET', reportGroup: 'CURRENT_ASSET', reconcilable: false },
  // PPh Prepaid / Creditable Withholding (Phase 18.4a): withheld by customers from our sales invoices
  { role: 'PREPAID_TAX_23', code: '1420', name: 'PPh 23 Dibayar di Muka', type: 'ASSET', reportGroup: 'CURRENT_ASSET', reconcilable: false },
  { role: 'PREPAID_TAX_4_2', code: '1430', name: 'PPh Final 4(2) Dipotong Pihak Lain', type: 'ASSET', reportGroup: 'CURRENT_ASSET', reconcilable: false },
  { role: 'PREPAID_TAX_22', code: '1440', name: 'PPh 22 Dibayar di Muka', type: 'ASSET', reportGroup: 'CURRENT_ASSET', reconcilable: false },
  { role: 'PAYABLE', code: '2100', name: 'Utang Usaha', type: 'LIABILITY', reportGroup: 'CURRENT_LIABILITY', reconcilable: false },
  { role: 'CUSTOMER_DOWN_PAYMENT', code: '2200', name: 'Uang Muka Pelanggan', type: 'LIABILITY', reportGroup: 'CURRENT_LIABILITY', reconcilable: false },
  { role: 'VAT_OUTPUT', code: '2310', name: 'PPN Keluaran', type: 'LIABILITY', reportGroup: 'CURRENT_LIABILITY', reconcilable: false },
  // PPh Payable (Phase 18.4a): withheld from vendor bills and settled to DJP via NTPN
  { role: 'WITHHOLDING_PAYABLE_23', code: '2320', name: 'Utang PPh Pasal 23', type: 'LIABILITY', reportGroup: 'CURRENT_LIABILITY', reconcilable: false },
  { role: 'WITHHOLDING_PAYABLE_4_2', code: '2330', name: 'Utang PPh Final Pasal 4(2)', type: 'LIABILITY', reportGroup: 'CURRENT_LIABILITY', reconcilable: false },
  { role: 'WITHHOLDING_PAYABLE_21', code: '2340', name: 'Utang PPh Pasal 21', type: 'LIABILITY', reportGroup: 'CURRENT_LIABILITY', reconcilable: false },
  { role: 'WITHHOLDING_PAYABLE_22', code: '2350', name: 'Utang PPh Pasal 22', type: 'LIABILITY', reportGroup: 'CURRENT_LIABILITY', reconcilable: false },
  { role: 'SALES_REVENUE', code: '4100', name: 'Pendapatan Penjualan', type: 'INCOME', reportGroup: 'OPERATING_REVENUE', reconcilable: false },
  // POS cash rounding differences (Phase 17.2c): credit when rounded up, debit when rounded down
  { role: 'CASH_ROUNDING', code: '4910', name: 'Selisih Pembulatan Kas', type: 'INCOME', reportGroup: 'OTHER_INCOME', reconcilable: false },
  { role: 'COGS', code: '5000', name: 'Harga Pokok Penjualan (HPP)', type: 'EXPENSE', reportGroup: 'COST_OF_SALES', reconcilable: false },
  { role: 'PURCHASE_EXPENSE', code: '5100', name: 'Beban Pembelian', type: 'EXPENSE', reportGroup: 'COST_OF_SALES', reconcilable: false },
  // Standard cost (Odoo "Price Difference Account"): bill price minus standard price, posted when a vendor bill is posted
  { role: 'PURCHASE_PRICE_DIFFERENCE', code: '5110', name: 'Selisih Harga Pembelian (Standard Cost)', type: 'EXPENSE', reportGroup: 'COST_OF_SALES', reconcilable: false },
  { role: 'PRODUCTION_ABSORBED', code: '5400', name: 'Biaya Produksi Dibebankan', type: 'EXPENSE', reportGroup: 'COST_OF_SALES', reconcilable: false },
  { role: 'INVENTORY_ADJUSTMENT', code: '5300', name: 'Selisih & Penyesuaian Persediaan', type: 'EXPENSE', reportGroup: 'COST_OF_SALES', reconcilable: false },
  // Revaluation of stock on hand when a standard price or a costing method changes
  { role: 'INVENTORY_REVALUATION', code: '5310', name: 'Selisih Revaluasi Persediaan', type: 'EXPENSE', reportGroup: 'COST_OF_SALES', reconcilable: false },
];

/** Accounts settled through documents (invoices, bills, payments): never posted to by manual entries. */
export const CONTROL_ACCOUNT_ROLES: AccountRole[] = ['RECEIVABLE', 'PAYABLE', 'CUSTOMER_DOWN_PAYMENT'];

export const DEFAULT_JOURNALS: Array<{ code: string; name: string; type: FinancialJournalType; accountRole?: AccountRole }> = [
  { code: 'INV', name: 'Penjualan', type: 'SALES' },
  { code: 'BILL', name: 'Pembelian', type: 'PURCHASE' },
  { code: 'CSH', name: 'Kas', type: 'CASH', accountRole: 'CASH' },
  { code: 'BNK', name: 'Bank', type: 'BANK', accountRole: 'BANK' },
  { code: 'STK', name: 'Persediaan (Stok)', type: 'GENERAL' },
  { code: 'MISC', name: 'Umum', type: 'GENERAL' },
];

export interface DocumentTypeMeta {
  /** Customer side uses Receivable, vendor side uses Payable. */
  side: 'CUSTOMER' | 'VENDOR';
  isCreditNote: boolean;
  /** Payment direction that settles this document. */
  settlementDirection: PaymentDirection;
  journalCode: 'INV' | 'BILL';
  sequenceType: string;
  prefix: string;
  label: string;
}

export const DOCUMENT_TYPES: Record<InvoiceDocumentType, DocumentTypeMeta> = {
  CUSTOMER_INVOICE: { side: 'CUSTOMER', isCreditNote: false, settlementDirection: 'INBOUND', journalCode: 'INV', sequenceType: 'CUSTOMER_INVOICE', prefix: 'INV', label: 'Faktur pelanggan' },
  CUSTOMER_CREDIT_NOTE: { side: 'CUSTOMER', isCreditNote: true, settlementDirection: 'OUTBOUND', journalCode: 'INV', sequenceType: 'CUSTOMER_CREDIT_NOTE', prefix: 'RINV', label: 'Nota kredit pelanggan' },
  VENDOR_BILL: { side: 'VENDOR', isCreditNote: false, settlementDirection: 'OUTBOUND', journalCode: 'BILL', sequenceType: 'VENDOR_BILL', prefix: 'BILL', label: 'Tagihan vendor' },
  VENDOR_CREDIT_NOTE: { side: 'VENDOR', isCreditNote: true, settlementDirection: 'INBOUND', journalCode: 'BILL', sequenceType: 'VENDOR_CREDIT_NOTE', prefix: 'RBILL', label: 'Nota kredit vendor' },
};

export function creditNoteTypeFor(type: InvoiceDocumentType): InvoiceDocumentType {
  if (type === 'CUSTOMER_INVOICE') return 'CUSTOMER_CREDIT_NOTE';
  if (type === 'VENDOR_BILL') return 'VENDOR_CREDIT_NOTE';
  throw new Error('Credit notes can only be issued for invoices and bills');
}

/** Untaxed line amounts for lines without tax fields (down-payment amounts before tax). */
export function computeLineAmounts(quantity: Prisma.Decimal, unitPrice: Prisma.Decimal, discountPercent: Prisma.Decimal) {
  const { subtotal, discountAmount, totalAmount } = taxedLineAmounts(quantity, unitPrice, discountPercent);
  return { subtotal, discountAmount, totalAmount };
}

export function isControlRole(role: string | null | undefined): boolean {
  return (CONTROL_ACCOUNT_ROLES as readonly string[]).includes(role ?? '');
}
