import { createHash, verify as verifySignature, type KeyObject } from 'node:crypto';
import {
  LICENSE_ARMOR_BEGIN,
  LICENSE_ARMOR_END,
  LICENSE_JWS_ALG,
  LICENSE_JWS_TYP,
  LICENSE_MAX_ARTIFACT_LENGTH,
  type LicenseErrorCode,
  type LicensePayload,
  validateLicensePayload,
} from '@nusa-erp/core-manifest';

export interface TrustedKey {
  keyId: string;
  publicKey: KeyObject;
  /** Licenses issued after this instant with this key are rejected (planned rotation). */
  retiredAfter?: number;
}

export interface TrustRegistry {
  keys: ReadonlyMap<string, TrustedKey>;
  revokedLicenseIds: ReadonlySet<string>;
}

export class LicenseVerificationError extends Error {
  constructor(
    readonly code: LicenseErrorCode,
    message: string,
    readonly details?: string[],
  ) {
    super(message);
  }
}

export interface VerifiedLicense {
  payload: LicensePayload;
  /** Normalized compact JWS, the exact bytes that were verified. */
  artifact: string;
  artifactHash: string;
}

const B64URL = /^[A-Za-z0-9_-]+$/;
const HEADER_KEYS = ['alg', 'kid', 'typ'];

/** Strips optional armor lines and all whitespace; enforces the size limit before any parsing. */
export function normalizeArtifact(input: string): string {
  if (typeof input !== 'string' || input.length > LICENSE_MAX_ARTIFACT_LENGTH) {
    throw new LicenseVerificationError('LICENSE_TOO_LARGE', `The license file exceeds the ${LICENSE_MAX_ARTIFACT_LENGTH}-character limit.`);
  }
  return input.replace(LICENSE_ARMOR_BEGIN, '').replace(LICENSE_ARMOR_END, '').replace(/\s+/g, '');
}

function decodeJson(segment: string, what: string): unknown {
  try {
    return JSON.parse(Buffer.from(segment, 'base64url').toString('utf8'));
  } catch {
    throw new LicenseVerificationError('LICENSE_MALFORMED', `The license ${what} is not valid JSON.`);
  }
}

/**
 * Verifies a signed license artifact (JWS compact, EdDSA/Ed25519) against the trusted registry.
 * The payload is not interpreted before the signature over the exact signed bytes verifies.
 * Deployment binding and dates are checked separately (see assertUsable) because stored licenses
 * must still be readable after they expire.
 */
export function verifyLicenseArtifact(input: string, registry: TrustRegistry): VerifiedLicense {
  const artifact = normalizeArtifact(input);
  const parts = artifact.split('.');
  if (parts.length !== 3 || !parts.every((p) => p.length > 0 && B64URL.test(p))) {
    throw new LicenseVerificationError('LICENSE_MALFORMED', 'Unrecognized license format. Paste the full content of the .lic file unchanged.');
  }
  const [h, p, s] = parts as [string, string, string];

  const header = decodeJson(h, 'header');
  if (typeof header !== 'object' || header === null || Array.isArray(header)) {
    throw new LicenseVerificationError('LICENSE_MALFORMED', 'Invalid license header.');
  }
  const hdr = header as Record<string, unknown>;
  if (hdr.alg !== LICENSE_JWS_ALG) {
    throw new LicenseVerificationError('LICENSE_UNSUPPORTED_ALGORITHM', `Signature algorithm "${String(hdr.alg)}" is not supported. Only ${LICENSE_JWS_ALG} (Ed25519) is accepted.`);
  }
  const keys = Object.keys(hdr).sort();
  if (hdr.typ !== LICENSE_JWS_TYP || keys.length !== HEADER_KEYS.length || keys.some((k, i) => k !== HEADER_KEYS[i])) {
    throw new LicenseVerificationError('LICENSE_MALFORMED', 'The license header contains fields that are not allowed.');
  }
  const kid = hdr.kid;
  const key = typeof kid === 'string' ? registry.keys.get(kid) : undefined;
  if (!key) {
    throw new LicenseVerificationError('LICENSE_UNKNOWN_KEY', `The license is signed with key "${String(kid)}", which this installation does not trust.`);
  }

  const signature = Buffer.from(s, 'base64url');
  const valid = signature.length === 64 && verifySignature(null, Buffer.from(`${h}.${p}`, 'ascii'), key.publicKey, signature);
  if (!valid) {
    throw new LicenseVerificationError('LICENSE_BAD_SIGNATURE', 'The license digital signature is invalid. The file was modified or was not issued by Nusa ERP.');
  }

  const result = validateLicensePayload(decodeJson(p, 'isi'));
  if (!result.ok) {
    throw result.unsupportedSchema
      ? new LicenseVerificationError('LICENSE_UNSUPPORTED_SCHEMA', result.errors[0]!)
      : new LicenseVerificationError('LICENSE_INVALID_PAYLOAD', 'The license content does not match the schema.', result.errors);
  }
  const payload = result.payload;
  if (payload.keyId !== kid) {
    throw new LicenseVerificationError('LICENSE_KEY_MISMATCH', 'The keyId in the license content does not match the signing key.');
  }
  if (key.retiredAfter !== undefined && Date.parse(payload.issuedAt) > key.retiredAfter) {
    throw new LicenseVerificationError('LICENSE_KEY_RETIRED', `Key "${kid}" was retired before this license was issued.`);
  }
  if (registry.revokedLicenseIds.has(payload.licenseId)) {
    throw new LicenseVerificationError('LICENSE_REVOKED', `License ${payload.licenseId} has been revoked.`);
  }

  return { payload, artifact, artifactHash: createHash('sha256').update(artifact).digest('hex') };
}

/** Deployment binding check, applied at activation and whenever a stored license is loaded. */
export function assertDeployment(payload: LicensePayload, deploymentId: string): void {
  if (payload.deploymentId !== deploymentId) {
    throw new LicenseVerificationError(
      'LICENSE_DEPLOYMENT_MISMATCH',
      `The license was issued for deployment ${payload.deploymentId}, not for this installation (${deploymentId}).`,
    );
  }
}

/** Activation-time date checks: the license must be valid now and not issued in the future. */
export function assertUsableNow(payload: LicensePayload, now: number): void {
  if (Date.parse(payload.issuedAt) > now + 24 * 3_600_000) {
    throw new LicenseVerificationError(
      'LICENSE_ISSUED_IN_FUTURE',
      'The license issue date is in the future according to the server clock. Check the server date and time settings.',
    );
  }
  if (now < Date.parse(payload.validFrom)) {
    throw new LicenseVerificationError('LICENSE_NOT_YET_VALID', `The license is valid from ${payload.validFrom}.`);
  }
  if (now >= Date.parse(payload.expiresAt)) {
    throw new LicenseVerificationError('LICENSE_EXPIRED', `The license expired on ${payload.expiresAt}.`);
  }
}
