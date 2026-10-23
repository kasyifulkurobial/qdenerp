/**
 * Phase 15 — self-hosted licensing contracts shared by the API, the web client and the issuer CLI.
 * The API is the only place a license is verified; the web client only reads the resolved DTOs below.
 */

export const LICENSE_SCHEMA_VERSION = 1;
export const LICENSE_JWS_ALG = 'EdDSA';
export const LICENSE_JWS_TYP = 'nusa-license+jws';
export const LICENSE_ARMOR_BEGIN = '-----BEGIN NUSA ERP LICENSE-----';
export const LICENSE_ARMOR_END = '-----END NUSA ERP LICENSE-----';
export const LICENSE_MAX_ARTIFACT_LENGTH = 16384;
/** Days before expiry in which an active license is reported as EXPIRING. */
export const LICENSE_EXPIRY_WARNING_DAYS = 30;
export const LICENSE_MAX_GRACE_DAYS = 90;
export const LICENSE_MAX_TERM_DAYS = 3660;
export const LICENSE_MAX_LIMIT = 1_000_000;

export const LICENSE_ID_PATTERN = /^[A-Z0-9][A-Z0-9-]{2,63}$/;
export const LICENSE_KEY_ID_PATTERN = /^[a-z0-9][a-z0-9-]{1,40}$/;
/** NUSA- followed by four groups of six Crockford base32 characters (120 random bits). */
export const DEPLOYMENT_ID_PATTERN = /^NUSA(-[0-9A-HJKMNP-TV-Z]{6}){4}$/;
const ENTITLEMENT_ID_PATTERN = /^[a-z][a-z0-9-]*(\.[a-z0-9-]+)*$/;
const UTC_TIMESTAMP_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;

export type LicenseEdition = 'COMMUNITY' | 'ENTERPRISE';
export type LicenseState = 'COMMUNITY' | 'ACTIVE' | 'EXPIRING' | 'GRACE_PERIOD' | 'EXPIRED' | 'INVALID' | 'REVOKED';
/** States in which the license's Enterprise entitlements apply. */
export const LICENSE_ENTITLED_STATES: readonly LicenseState[] = ['ACTIVE', 'EXPIRING', 'GRACE_PERIOD'];

export const USAGE_LIMIT_KEYS = ['maxActiveUsers', 'maxCompanies'] as const;
export type UsageLimitKey = (typeof USAGE_LIMIT_KEYS)[number];

/** Enterprise-edition module ids a license can grant (the API fails at startup if this disagrees with the manifests). */
export const LICENSABLE_MODULES = ['analytics'] as const;

/** Feature capabilities that a license can grant. Each belongs to an enterprise-edition module. */
export const LICENSED_FEATURES = {
  ANALYTICS_FORECASTS: 'analytics.forecasts',
} as const;
export type LicensedFeatureKey = (typeof LICENSED_FEATURES)[keyof typeof LICENSED_FEATURES];

export const LICENSED_FEATURE_CATALOG: ReadonlyArray<{ key: LicensedFeatureKey; moduleId: string; name: string; description: string }> = [
  {
    key: LICENSED_FEATURES.ANALYTICS_FORECASTS,
    moduleId: 'analytics',
    name: 'Proyeksi Pendapatan',
    description: 'Proyeksi tren linear penjualan terkonfirmasi untuk tiga bulan ke depan',
  },
];

/** Error codes returned by verification/activation (also used as `error.code` in API responses). */
export type LicenseErrorCode =
  | 'LICENSE_MALFORMED'
  | 'LICENSE_TOO_LARGE'
  | 'LICENSE_UNSUPPORTED_ALGORITHM'
  | 'LICENSE_UNKNOWN_KEY'
  | 'LICENSE_KEY_RETIRED'
  | 'LICENSE_BAD_SIGNATURE'
  | 'LICENSE_UNSUPPORTED_SCHEMA'
  | 'LICENSE_INVALID_PAYLOAD'
  | 'LICENSE_KEY_MISMATCH'
  | 'LICENSE_REVOKED'
  | 'LICENSE_DEPLOYMENT_MISMATCH'
  | 'LICENSE_NOT_YET_VALID'
  | 'LICENSE_EXPIRED'
  | 'LICENSE_ISSUED_IN_FUTURE'
  | 'LICENSE_STALE'
  | 'LICENSE_ALREADY_ACTIVE'
  | 'LICENSE_ID_MISMATCH'
  | 'LICENSE_RENEWAL_NOT_LATER'
  | 'LICENSE_NOTHING_TO_RENEW';

export interface LicensePayload {
  schemaVersion: 1;
  licenseId: string;
  licensedOrganization: string;
  edition: 'ENTERPRISE';
  deploymentId: string;
  issuedAt: string;
  validFrom: string;
  expiresAt: string;
  gracePeriodDays: number;
  entitlements: { modules: string[]; features: string[] };
  usageLimits: Partial<Record<UsageLimitKey, number>>;
  keyId: string;
}

const PAYLOAD_KEYS = [
  'schemaVersion', 'licenseId', 'licensedOrganization', 'edition', 'deploymentId', 'issuedAt', 'validFrom', 'expiresAt',
  'gracePeriodDays', 'entitlements', 'usageLimits', 'keyId',
];

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function parseUtc(value: unknown, field: string, errors: string[]): number | null {
  if (typeof value !== 'string' || !UTC_TIMESTAMP_PATTERN.test(value) || Number.isNaN(Date.parse(value))) {
    errors.push(`${field} harus berupa waktu UTC ISO-8601 (contoh 2027-01-31T00:00:00Z).`);
    return null;
  }
  return Date.parse(value);
}

function idList(value: unknown, field: string, errors: string[]): string[] {
  if (!Array.isArray(value) || value.length > 64) {
    errors.push(`${field} harus berupa daftar berisi paling banyak 64 identitas.`);
    return [];
  }
  const bad = value.filter((v) => typeof v !== 'string' || v.length > 64 || !ENTITLEMENT_ID_PATTERN.test(v));
  if (bad.length) errors.push(`${field} berisi identitas yang tidak valid.`);
  if (new Set(value).size !== value.length) errors.push(`${field} berisi identitas ganda.`);
  return value as string[];
}

/**
 * Structural validation of a license payload. Callers must verify the signature first: this checks shape and
 * internal consistency only, not trust, deployment binding or the current time.
 */
export function validateLicensePayload(input: unknown): { ok: true; payload: LicensePayload } | { ok: false; unsupportedSchema: boolean; errors: string[] } {
  if (!isPlainObject(input)) return { ok: false, unsupportedSchema: false, errors: ['Isi lisensi harus berupa objek JSON.'] };
  if (input.schemaVersion !== LICENSE_SCHEMA_VERSION) {
    return { ok: false, unsupportedSchema: true, errors: [`Versi skema lisensi ${String(input.schemaVersion)} tidak didukung (didukung: ${LICENSE_SCHEMA_VERSION}).`] };
  }
  const errors: string[] = [];
  const unknown = Object.keys(input).filter((k) => !PAYLOAD_KEYS.includes(k));
  if (unknown.length) errors.push(`Kolom tidak dikenal: ${unknown.join(', ')}.`);
  for (const k of PAYLOAD_KEYS) if (!(k in input)) errors.push(`Kolom ${k} wajib ada.`);

  if (typeof input.licenseId !== 'string' || !LICENSE_ID_PATTERN.test(input.licenseId)) errors.push('licenseId tidak valid (huruf besar, angka, tanda hubung; 3–64 karakter).');
  if (typeof input.licensedOrganization !== 'string' || !input.licensedOrganization.trim() || input.licensedOrganization.length > 200) {
    errors.push('licensedOrganization wajib diisi (maksimal 200 karakter).');
  }
  if (input.edition !== 'ENTERPRISE') errors.push('edition harus ENTERPRISE.');
  if (typeof input.deploymentId !== 'string' || !DEPLOYMENT_ID_PATTERN.test(input.deploymentId)) errors.push('deploymentId tidak valid.');
  if (typeof input.keyId !== 'string' || !LICENSE_KEY_ID_PATTERN.test(input.keyId)) errors.push('keyId tidak valid.');

  const issuedAt = parseUtc(input.issuedAt, 'issuedAt', errors);
  const validFrom = parseUtc(input.validFrom, 'validFrom', errors);
  const expiresAt = parseUtc(input.expiresAt, 'expiresAt', errors);
  if (validFrom !== null && expiresAt !== null) {
    if (validFrom >= expiresAt) errors.push('validFrom harus sebelum expiresAt.');
    if (expiresAt - validFrom > LICENSE_MAX_TERM_DAYS * 86_400_000) errors.push(`Masa berlaku lisensi maksimal ${LICENSE_MAX_TERM_DAYS} hari.`);
  }
  if (issuedAt !== null && expiresAt !== null && issuedAt > expiresAt) errors.push('issuedAt tidak boleh setelah expiresAt.');

  const grace = input.gracePeriodDays;
  if (!Number.isInteger(grace) || (grace as number) < 0 || (grace as number) > LICENSE_MAX_GRACE_DAYS) {
    errors.push(`gracePeriodDays harus bilangan bulat 0–${LICENSE_MAX_GRACE_DAYS}.`);
  }

  if (!isPlainObject(input.entitlements)) {
    errors.push('entitlements harus berupa objek { modules, features }.');
  } else {
    const extra = Object.keys(input.entitlements).filter((k) => k !== 'modules' && k !== 'features');
    if (extra.length) errors.push(`entitlements berisi kolom tidak dikenal: ${extra.join(', ')}.`);
    idList(input.entitlements.modules, 'entitlements.modules', errors);
    idList(input.entitlements.features, 'entitlements.features', errors);
  }

  if (!isPlainObject(input.usageLimits)) {
    errors.push('usageLimits harus berupa objek.');
  } else {
    for (const [k, v] of Object.entries(input.usageLimits)) {
      if (!(USAGE_LIMIT_KEYS as readonly string[]).includes(k)) errors.push(`usageLimits.${k} tidak dikenal.`);
      else if (!Number.isInteger(v) || (v as number) < 1 || (v as number) > LICENSE_MAX_LIMIT) errors.push(`usageLimits.${k} harus bilangan bulat 1–${LICENSE_MAX_LIMIT}.`);
    }
  }

  return errors.length ? { ok: false, unsupportedSchema: false, errors } : { ok: true, payload: input as unknown as LicensePayload };
}

/** Deterministic JSON: object keys sorted recursively, no whitespace. Used by the issuer when signing. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (isPlainObject(value)) {
    return `{${Object.keys(value)
      .filter((k) => value[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value);
}

// ---------------------------------------------------------------------------------------------------------------------
// API DTOs
// ---------------------------------------------------------------------------------------------------------------------

/** Safe for every authenticated user: drives menus and locked states, never authorization. */
export interface LicenseEntitlementsDto {
  edition: LicenseEdition;
  state: LicenseState;
  modules: string[];
  features: string[];
}

export interface LicenseWarningDto {
  code: 'EXPIRING' | 'GRACE_PERIOD' | 'EXPIRED' | 'INVALID' | 'REVOKED' | 'CLOCK_ROLLBACK' | 'UNRECOGNIZED_ENTITLEMENTS' | 'OVER_LIMIT';
  message: string;
}

export interface LicenseDetailsDto {
  licenseId: string;
  licensedOrganization: string;
  edition: 'ENTERPRISE';
  deploymentId: string;
  keyId: string;
  issuedAt: string;
  validFrom: string;
  expiresAt: string;
  gracePeriodDays: number;
  graceEndsAt: string;
  modules: string[];
  features: string[];
  unrecognized: string[];
  usageLimits: Partial<Record<UsageLimitKey, number>>;
}

export interface LicenseStatusDto {
  edition: LicenseEdition;
  state: LicenseState;
  deploymentId: string;
  /** Present whenever a license artifact is installed and verifies, including expired ones. */
  license: (LicenseDetailsDto & { activatedAt: string; activatedBy: string | null }) | null;
  /** Why the installed artifact is INVALID/REVOKED. */
  problem: { code: LicenseErrorCode; message: string } | null;
  /** Whole days until expiresAt (negative after expiry); null without a license. */
  daysRemaining: number | null;
  graceDaysRemaining: number | null;
  enterpriseModules: Array<{ id: string; name: string; entitled: boolean; installed: boolean }>;
  enterpriseFeatures: Array<{ key: string; moduleId: string; name: string; description: string; entitled: boolean }>;
  warnings: LicenseWarningDto[];
  checkedAt: string;
}

export interface LicenseUsageItemDto {
  key: UsageLimitKey;
  label: string;
  used: number;
  limit: number | null;
  remaining: number | null;
  overLimit: boolean;
}

export interface LicenseUsageDto {
  scope: 'DEPLOYMENT';
  limitsApply: boolean;
  items: LicenseUsageItemDto[];
}

export interface LicenseDeploymentDto {
  deploymentId: string;
  createdAt: string;
  /** Plain-text activation request for the license issuer (contains no secrets). */
  activationRequest: string;
}

export interface LicenseHistoryItemDto {
  id: string;
  action: string;
  timestamp: string;
  actorName: string | null;
  licenseId: string | null;
  summary: string;
}

export interface LicenseHistoryPageDto {
  items: LicenseHistoryItemDto[];
  total: number;
  page: number;
  pageSize: number;
}

export type LicenseInstallMode = 'ACTIVATE' | 'RENEW' | 'REPLACE';

export interface LicenseVerificationDto {
  valid: boolean;
  /** What activation would do now; null when it would be rejected. */
  mode: LicenseInstallMode | null;
  license: LicenseDetailsDto | null;
  error: { code: LicenseErrorCode; message: string; details?: string[] } | null;
}

export interface LicenseActivationResultDto {
  mode: LicenseInstallMode;
  message: string;
  status: LicenseStatusDto;
}
