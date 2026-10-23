// Test-only license fixtures. Keys are generated per run in a temp directory; no private key is ever committed.
import { generateKeyPairSync, sign } from 'node:crypto';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import manifest from '@nusa-erp/core-manifest';

const { canonicalJson, LICENSE_ARMOR_BEGIN, LICENSE_ARMOR_END } = manifest;

const b64 = (v) => Buffer.from(typeof v === 'string' ? v : canonicalJson(v)).toString('base64url');

export function makeKey(keyId) {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  return { keyId, publicKey, privateKey, publicPem: publicKey.export({ type: 'spki', format: 'pem' }) };
}

/** Writes `<keyId>.pub.pem` files into a fresh temp directory (the API's LICENSE_DEV_KEYS_DIR). */
export function writeKeysDir(keys) {
  const dir = mkdtempSync(join(tmpdir(), 'nusa-license-keys-'));
  for (const k of keys) writeFileSync(join(dir, `${k.keyId}.pub.pem`), k.publicPem);
  return dir;
}

const DAY = 86_400_000;
export const iso = (ms) => new Date(ms).toISOString();

export function payload(deploymentId, overrides = {}) {
  const now = Date.now();
  return {
    schemaVersion: 1,
    licenseId: 'NUSA-TEST-0001',
    licensedOrganization: 'PT Uji Lisensi',
    edition: 'ENTERPRISE',
    deploymentId,
    issuedAt: iso(now),
    validFrom: iso(now - 60_000),
    expiresAt: iso(now + 365 * DAY),
    gracePeriodDays: 14,
    entitlements: { modules: ['analytics'], features: [] },
    usageLimits: {},
    ...overrides,
  };
}

/** Signs a payload as a JWS. `header` overrides allow crafting hostile headers. */
export function signLicense(key, body, { header = {}, armor = true } = {}) {
  const h = b64({ alg: 'EdDSA', kid: key.keyId, typ: 'nusa-license+jws', ...header });
  const p = b64({ keyId: key.keyId, ...body });
  const s = sign(null, Buffer.from(`${h}.${p}`, 'ascii'), key.privateKey).toString('base64url');
  const compact = `${h}.${p}.${s}`;
  return armor ? `${LICENSE_ARMOR_BEGIN}\n${compact.match(/.{1,64}/g).join('\n')}\n${LICENSE_ARMOR_END}\n` : compact;
}

/** Same signature, different payload bytes: what an attacker editing the JSON produces. */
export function tamper(artifact, mutate) {
  const compact = artifact.replace(LICENSE_ARMOR_BEGIN, '').replace(LICENSE_ARMOR_END, '').replace(/\s+/g, '');
  const [h, p, s] = compact.split('.');
  const body = JSON.parse(Buffer.from(p, 'base64url').toString('utf8'));
  mutate(body);
  return `${h}.${Buffer.from(JSON.stringify(body)).toString('base64url')}.${s}`;
}

export { DAY };
