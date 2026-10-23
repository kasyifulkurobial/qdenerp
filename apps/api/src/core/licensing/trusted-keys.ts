import { createPublicKey } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Logger } from '@nestjs/common';
import { LICENSE_KEY_ID_PATTERN } from '@nusa-erp/core-manifest';
import type { TrustedKey, TrustRegistry } from './license-verifier';

/**
 * Production license-signing public keys, compiled into the release. The private halves never enter this repository.
 *
 * Rotation: add the new key here, issue new licenses with it, then set `retiredAfter` on the old key (licenses it issued
 * before that instant stay valid). Remove a key only when everything it signed must stop verifying (key compromise).
 * The list ships empty until the vendor generates its production key pair (`pnpm license keygen`, offline machine).
 */
const PRODUCTION_KEYS: Array<{ keyId: string; publicKeyPem: string; retiredAfter?: string }> = [];

/** License ids revoked by the vendor, shipped with a release. Offline installations learn of revocations only this way. */
const REVOKED_LICENSE_IDS: string[] = [];

const DEV_KEY_PREFIX = 'dev-';

function toTrustedKey(keyId: string, pem: string, retiredAfter?: string): TrustedKey {
  const publicKey = createPublicKey(pem);
  if (publicKey.asymmetricKeyType !== 'ed25519') throw new Error(`Kunci lisensi "${keyId}" bukan kunci publik Ed25519.`);
  return { keyId, publicKey, retiredAfter: retiredAfter ? Date.parse(retiredAfter) : undefined };
}

/**
 * Builds the trust registry once at startup. Development/test keys are read from `LICENSE_DEV_KEYS_DIR`
 * (`<keyId>.pub.pem`, ids prefixed `dev-`) and are refused when NODE_ENV=production.
 */
export function loadTrustRegistry(env: NodeJS.ProcessEnv = process.env, logger = new Logger('LicenseTrust')): TrustRegistry {
  const keys = new Map<string, TrustedKey>();
  for (const k of PRODUCTION_KEYS) {
    if (k.keyId.startsWith(DEV_KEY_PREFIX) || !LICENSE_KEY_ID_PATTERN.test(k.keyId)) throw new Error(`Id kunci produksi tidak valid: ${k.keyId}`);
    keys.set(k.keyId, toTrustedKey(k.keyId, k.publicKeyPem, k.retiredAfter));
  }

  const dir = env.LICENSE_DEV_KEYS_DIR?.trim();
  if (dir) {
    if (env.NODE_ENV === 'production') {
      logger.warn('LICENSE_DEV_KEYS_DIR diabaikan karena NODE_ENV=production.');
    } else {
      for (const file of readdirSync(dir).filter((f) => f.endsWith('.pub.pem'))) {
        const keyId = file.slice(0, -'.pub.pem'.length);
        if (!keyId.startsWith(DEV_KEY_PREFIX) || !LICENSE_KEY_ID_PATTERN.test(keyId)) {
          logger.warn(`Kunci pengembangan "${file}" diabaikan: id harus diawali "${DEV_KEY_PREFIX}".`);
          continue;
        }
        keys.set(keyId, toTrustedKey(keyId, readFileSync(join(dir, file), 'utf8')));
      }
      logger.warn(`Kunci lisensi PENGEMBANGAN dipercaya: ${[...keys.keys()].filter((k) => k.startsWith(DEV_KEY_PREFIX)).join(', ') || '(tidak ada)'}`);
    }
  }

  return { keys, revokedLicenseIds: new Set(REVOKED_LICENSE_IDS) };
}
