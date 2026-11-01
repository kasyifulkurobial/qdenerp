/**
 * Indonesian tax identity (Phase 17.1). Pure functions shared by the API (authoritative validation and normalisation)
 * and the web (inline feedback). Values are stored as digits only.
 *
 * - NPWP: 16 digits. A legacy 15-digit NPWP becomes "0" + the 15 digits (DJP conversion rule).
 * - NIK: 16 digits.
 * - NITKU: 22 digits = 16-digit NPWP + 6-digit place-of-business suffix ("000000" = head office).
 */

/** Buyer document types used by Coretax. */
export type TaxIdType = 'NPWP' | 'NIK' | 'PASSPORT' | 'OTHER';

export const TAX_ID_TYPES: readonly TaxIdType[] = ['NPWP', 'NIK', 'PASSPORT', 'OTHER'];

export const TAX_ID_TYPE_LABELS: Record<TaxIdType, string> = {
  NPWP: 'NPWP',
  NIK: 'NIK',
  PASSPORT: 'Passport',
  OTHER: 'Other document',
};

export type TaxIdField = 'taxIdNumber' | 'nitku' | 'isPkp';

export type TaxIdResult = { ok: true; value: string } | { ok: false; error: string };

const digitsOf = (input: string) => input.replace(/[\s.\-/]/g, '');

export function normalizeNpwp(input: string): TaxIdResult {
  const digits = digitsOf(input);
  if (!/^\d+$/.test(digits)) return { ok: false, error: 'NPWP hanya boleh berisi angka' };
  if (digits.length === 15) return { ok: true, value: `0${digits}` };
  if (digits.length !== 16) return { ok: false, error: 'NPWP must have 16 digits (or the old 15-digit format)' };
  return { ok: true, value: digits };
}

export function normalizeNik(input: string): TaxIdResult {
  const digits = digitsOf(input);
  if (!/^\d{16}$/.test(digits)) return { ok: false, error: 'NIK must be 16 digits' };
  return { ok: true, value: digits };
}

/** `npwp` (normalised, 16 digits) is checked as the NITKU prefix when given. */
export function normalizeNitku(input: string, npwp?: string | null): TaxIdResult {
  const digits = digitsOf(input);
  if (!/^\d{22}$/.test(digits)) return { ok: false, error: 'NITKU must be 22 digits (16-digit NPWP + 6-digit place-of-business code)' };
  if (npwp && !digits.startsWith(npwp)) return { ok: false, error: 'NITKU must start with the same NPWP' };
  return { ok: true, value: digits };
}

export function normalizeTaxIdNumber(type: TaxIdType, input: string): TaxIdResult {
  if (type === 'NPWP') return normalizeNpwp(input);
  if (type === 'NIK') return normalizeNik(input);
  const value = input.trim().toUpperCase();
  if (!/^[A-Z0-9-]{3,30}$/.test(value)) return { ok: false, error: 'Document number: 3–30 characters (letters, digits or hyphens)' };
  return { ok: true, value };
}

export interface TaxIdentityInput {
  taxIdType?: TaxIdType | null;
  taxIdNumber?: string | null;
  nitku?: string | null;
  isPkp?: boolean | null;
}

export interface TaxIdentity {
  taxIdType: TaxIdType | null;
  taxIdNumber: string | null;
  nitku: string | null;
  isPkp: boolean;
}

export type TaxIdentityResult = { ok: true; value: TaxIdentity } | { ok: false; field: TaxIdField; error: string };

/**
 * Validates and normalises a complete tax identity. Empty strings mean "not set". A NITKU needs an NPWP (or a NIK,
 * which serves as the individual's NPWP); PKP status needs an NPWP or NIK.
 */
export function validateTaxIdentity(input: TaxIdentityInput): TaxIdentityResult {
  const rawNumber = input.taxIdNumber?.trim() || null;
  const rawNitku = input.nitku?.trim() || null;
  const isPkp = Boolean(input.isPkp);
  const type = rawNumber ? (input.taxIdType ?? null) : null;

  if (rawNumber && !type) return { ok: false, field: 'taxIdNumber', error: 'Pilih jenis identitas pajak' };
  let taxIdNumber: string | null = null;
  if (rawNumber && type) {
    const r = normalizeTaxIdNumber(type, rawNumber);
    if (!r.ok) return { ok: false, field: 'taxIdNumber', error: r.error };
    taxIdNumber = r.value;
  }

  const hasTin = type === 'NPWP' || type === 'NIK';
  let nitku: string | null = null;
  if (rawNitku) {
    if (!hasTin) return { ok: false, field: 'nitku', error: 'NITKU requires an NPWP or NIK' };
    const r = normalizeNitku(rawNitku, taxIdNumber);
    if (!r.ok) return { ok: false, field: 'nitku', error: r.error };
    nitku = r.value;
  }

  if (isPkp && !hasTin) return { ok: false, field: 'isPkp', error: 'A PKP (VAT-registered business) must have an NPWP or NIK' };
  return { ok: true, value: { taxIdType: type, taxIdNumber, nitku, isPkp } };
}

/** Short label for documents and lists, e.g. "NPWP 0012345678901000". */
export function describeTaxId(type: TaxIdType | null | undefined, number: string | null | undefined): string | null {
  if (!type || !number) return null;
  return `${TAX_ID_TYPE_LABELS[type]} ${number}`;
}

// -------------------------------------------------------------
// Company profile (seller identity printed on documents)
// -------------------------------------------------------------

export interface CompanyProfileDto {
  id: string;
  code: string;
  name: string;
  legalName: string | null;
  currency: string;
  country: string;
  isActive: boolean;
  isDefault: boolean;
  npwp: string | null;
  nitku: string | null;
  isPkp: boolean;
  pkpSince: string | null;
  street: string | null;
  street2: string | null;
  city: string | null;
  province: string | null;
  postalCode: string | null;
  phone: string | null;
  email: string | null;
  website: string | null;
  receiptHeader: string | null;
  receiptFooter: string | null;
  /** ISO timestamp of the current logo, null without a logo; changes when the logo changes (cache key). */
  logoUpdatedAt: string | null;
}

export type UpdateCompanyProfileInput = Partial<
  Omit<CompanyProfileDto, 'id' | 'code' | 'isDefault' | 'logoUpdatedAt'>
>;

export const COMPANY_LOGO_MAX_BYTES = 256 * 1024;
export const COMPANY_LOGO_TYPES = ['image/png', 'image/jpeg'] as const;
