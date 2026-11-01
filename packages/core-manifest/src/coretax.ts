// =============================================================
// e-FAKTUR CORETAX (Phase 17.3)
// Reference values of the DJP import format "Faktur Pajak Keluaran" (TaxInvoiceBulk XML, template v1.4,
// converter v1.6). Nusa produces the file; the user uploads and signs it in Coretax.
// =============================================================

/**
 * Transaction codes Nusa can export. Codes 05–10 need facility stamps, special bases or supporting documents
 * and are issued in Coretax directly.
 */
export type CoretaxTransactionCode = '01' | '02' | '03' | '04';

export const CORETAX_TRANSACTION_CODES: ReadonlyArray<{ code: CoretaxTransactionCode; label: string }> = [
  { code: '04', label: '04 — Other tax base (DPP nilai lain, PPN 12% × 11/12)' },
  { code: '01', label: '01 — To a buyer who does not collect VAT' },
  { code: '02', label: '02 — To a government VAT collector' },
  { code: '03', label: '03 — To another VAT collector (non-government)' },
];

export const isCoretaxTransactionCode = (v: unknown): v is CoretaxTransactionCode =>
  typeof v === 'string' && CORETAX_TRANSACTION_CODES.some((c) => c.code === v);

/** DJP units of measure ("Satuan Ukur") as listed in the Coretax reference. */
export const CORETAX_UNIT_CODES: ReadonlyArray<{ code: string; name: string }> = [
  { code: 'UM.0001', name: 'Metrik Ton' },
  { code: 'UM.0002', name: 'Wet Ton' },
  { code: 'UM.0003', name: 'Kilogram' },
  { code: 'UM.0004', name: 'Gram' },
  { code: 'UM.0005', name: 'Karat' },
  { code: 'UM.0006', name: 'Kiloliter' },
  { code: 'UM.0007', name: 'Liter' },
  { code: 'UM.0008', name: 'Barrel' },
  { code: 'UM.0009', name: 'MMBTU' },
  { code: 'UM.0010', name: 'Ampere' },
  { code: 'UM.0011', name: 'Sentimeter Kubik' },
  { code: 'UM.0012', name: 'Meter Persegi' },
  { code: 'UM.0013', name: 'Meter' },
  { code: 'UM.0014', name: 'Inci' },
  { code: 'UM.0015', name: 'Sentimeter' },
  { code: 'UM.0016', name: 'Yard' },
  { code: 'UM.0017', name: 'Lusin' },
  { code: 'UM.0018', name: 'Unit' },
  { code: 'UM.0019', name: 'Set' },
  { code: 'UM.0020', name: 'Lembar' },
  { code: 'UM.0021', name: 'Piece' },
  { code: 'UM.0022', name: 'Boks' },
  { code: 'UM.0023', name: 'Tahun' },
  { code: 'UM.0024', name: 'Bulan' },
  { code: 'UM.0025', name: 'Minggu' },
  { code: 'UM.0026', name: 'Hari' },
  { code: 'UM.0027', name: 'Jam' },
  { code: 'UM.0028', name: 'Menit' },
  { code: 'UM.0030', name: 'Kegiatan' },
  { code: 'UM.0033', name: 'Others (Lainnya)' },
  { code: 'UM.0034', name: 'Meter Kubik' },
  { code: 'UM.0035', name: 'Sentimeter Persegi' },
  { code: 'UM.0036', name: 'Drum' },
  { code: 'UM.0037', name: 'Karton' },
  { code: 'UM.0038', name: 'kWh' },
  { code: 'UM.0039', name: 'Roll' },
];

/** Used for lines whose unit has no Coretax code. */
export const CORETAX_FALLBACK_UNIT = 'UM.0033';

export const isCoretaxUnitCode = (v: unknown): boolean => typeof v === 'string' && CORETAX_UNIT_CODES.some((u) => u.code === v);

/** Default transaction code: 04 when every taxed line uses a DPP nilai lain (N/D ≠ 1), else 01. */
export function defaultTransactionCode(lines: ReadonlyArray<{ taxDppNumerator: number; taxDppDenominator: number }>): CoretaxTransactionCode {
  return lines.length > 0 && lines.every((l) => l.taxDppNumerator !== l.taxDppDenominator) ? '04' : '01';
}

/** NSFP (Nomor Seri Faktur Pajak) issued by Coretax: 17 digits; punctuation is accepted on input. */
export function normalizeTaxInvoiceNumber(input: string): string | null {
  const digits = input.replace(/[\s.\-]/g, '');
  return /^\d{17}$/.test(digits) ? digits : null;
}

export type EfakturIssueLevel = 'error' | 'warning';

export interface EfakturIssue {
  level: EfakturIssueLevel;
  message: string;
}

/** e-Faktur state of a posted customer invoice with PPN. */
export type EfakturState = 'BLOCKED' | 'READY' | 'EXPORTED' | 'NUMBERED';

export interface EfakturRowDto {
  invoiceId: string;
  documentNumber: string | null;
  invoiceDate: string;
  partnerName: string;
  untaxedAmount: string;
  taxTotal: string;
  totalAmount: string;
  /** Stored code, or the default when none was chosen */
  transactionCode: CoretaxTransactionCode;
  taxInvoiceNumber: string | null;
  exportedAt: string | null;
  state: EfakturState;
  issues: EfakturIssue[];
}

export interface EfakturListDto {
  from: string;
  to: string;
  rows: EfakturRowDto[];
}

export interface EfakturExportPayload {
  invoiceIds: string[];
}

export interface EfakturExportResult {
  filename: string;
  xml: string;
  count: number;
}

export interface UpdateEfakturPayload {
  transactionCode?: CoretaxTransactionCode;
  /** NSFP from Coretax; null clears it */
  taxInvoiceNumber?: string | null;
}
