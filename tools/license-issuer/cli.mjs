#!/usr/bin/env node
/**
 * Nusa ERP license issuer — trusted administrative tool, run only by the vendor on a controlled machine.
 * It is not part of the API or web build and is never exposed over HTTP. Private keys are read from files,
 * never printed or logged.
 *
 *   pnpm license keygen  --key-id <id> --out <dir outside the repo> [--passphrase-env VAR]
 *   pnpm license issue   --key <file> --key-id <id> (--deployment <id> | --request <file>) --org <name>
 *                        --license-id <id> --expires <date> [--valid-from <date>] [--grace-days <n>]
 *                        [--modules a,b] [--features x,y] [--max-users <n>] [--max-companies <n>] --out <file>
 *   pnpm license renew   --from <old.lic> --key <file> --key-id <id> --expires <date> [overrides] --out <file>
 *   pnpm license inspect <file>                      (decodes WITHOUT verifying)
 *   pnpm license verify  <file> --pub <public.pem> [--deployment <id>]
 */
import { createPrivateKey, createPublicKey, generateKeyPairSync, sign, verify } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import manifest from '../../packages/core-manifest/dist/index.js';

const {
  LICENSE_SCHEMA_VERSION,
  LICENSE_JWS_ALG,
  LICENSE_JWS_TYP,
  LICENSE_ARMOR_BEGIN,
  LICENSE_ARMOR_END,
  LICENSE_KEY_ID_PATTERN,
  DEPLOYMENT_ID_PATTERN,
  LICENSABLE_MODULES,
  LICENSED_FEATURE_CATALOG,
  validateLicensePayload,
  canonicalJson,
} = manifest;

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

class UsageError extends Error {}

const b64url = (buf) => Buffer.from(buf).toString('base64url');

function fail(message) {
  throw new UsageError(message);
}

function list(value) {
  return value ? value.split(',').map((v) => v.trim()).filter(Boolean) : [];
}

function int(value, name) {
  if (value === undefined) return undefined;
  const n = Number(value);
  if (!Number.isInteger(n)) fail(`--${name} harus bilangan bulat.`);
  return n;
}

/** Accepts YYYY-MM-DD (midnight UTC) or a full ISO timestamp; returns ISO UTC with Z. */
function utc(value, name) {
  if (!value) fail(`--${name} wajib diisi.`);
  const iso = /^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T00:00:00Z` : value;
  const ms = Date.parse(iso);
  if (Number.isNaN(ms) || !/Z$|[+-]\d{2}:\d{2}$/.test(iso)) fail(`--${name} bukan tanggal valid (YYYY-MM-DD atau ISO-8601 dengan zona waktu).`);
  return new Date(ms).toISOString().replace('.000Z', 'Z');
}

function insideRepo(path) {
  const rel = relative(REPO_ROOT, resolve(path));
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}

function readPrivateKey(file, passphraseEnv) {
  if (!file) fail('--key (berkas kunci privat) wajib diisi.');
  const passphrase = passphraseEnv ? process.env[passphraseEnv] : undefined;
  if (passphraseEnv && !passphrase) fail(`Variabel lingkungan ${passphraseEnv} kosong.`);
  let key;
  try {
    key = createPrivateKey({ key: readFileSync(file, 'utf8'), passphrase });
  } catch {
    fail('Kunci privat tidak dapat dibaca (berkas salah atau passphrase salah).');
  }
  if (key.asymmetricKeyType !== 'ed25519') fail('Kunci privat harus Ed25519.');
  return key;
}

function decode(text) {
  const compact = text.replace(LICENSE_ARMOR_BEGIN, '').replace(LICENSE_ARMOR_END, '').replace(/\s+/g, '');
  const parts = compact.split('.');
  if (parts.length !== 3) fail('Berkas bukan lisensi Nusa ERP (format JWS tidak dikenali).');
  const json = (seg) => JSON.parse(Buffer.from(seg, 'base64url').toString('utf8'));
  return { compact, parts, header: json(parts[0]), payload: json(parts[1]) };
}

function signLicense(payload, privateKey, keyId) {
  const header = { alg: LICENSE_JWS_ALG, kid: keyId, typ: LICENSE_JWS_TYP };
  const signingInput = `${b64url(canonicalJson(header))}.${b64url(canonicalJson(payload))}`;
  const signature = sign(null, Buffer.from(signingInput, 'ascii'), privateKey);
  // Self-check with the derived public key before anything is written
  if (!verify(null, Buffer.from(signingInput, 'ascii'), createPublicKey(privateKey), signature)) fail('Verifikasi tanda tangan internal gagal.');
  const compact = `${signingInput}.${b64url(signature)}`;
  return `${LICENSE_ARMOR_BEGIN}\n${compact.match(/.{1,64}/g).join('\n')}\n${LICENSE_ARMOR_END}\n`;
}

function checkKnown(payload, allowUnknown) {
  const unknownModules = payload.entitlements.modules.filter((m) => !LICENSABLE_MODULES.includes(m));
  const unknownFeatures = payload.entitlements.features.filter((f) => !LICENSED_FEATURE_CATALOG.some((c) => c.key === f));
  const orphanFeatures = payload.entitlements.features.filter((f) => {
    const def = LICENSED_FEATURE_CATALOG.find((c) => c.key === f);
    return def && !payload.entitlements.modules.includes(def.moduleId);
  });
  const problems = [
    ...unknownModules.map((m) => `modul "${m}" tidak dikenal (dikenal: ${LICENSABLE_MODULES.join(', ')})`),
    ...unknownFeatures.map((f) => `fitur "${f}" tidak dikenal (dikenal: ${LICENSED_FEATURE_CATALOG.map((c) => c.key).join(', ')})`),
    ...orphanFeatures.map((f) => `fitur "${f}" memerlukan modulnya ikut diberikan`),
  ];
  if (problems.length && !allowUnknown) fail(`Hak lisensi tidak valid: ${problems.join('; ')}. Gunakan --allow-unknown hanya untuk versi aplikasi yang lebih baru.`);
  for (const p of problems) console.warn(`Peringatan: ${p}`);
}

function writeOut(file, content, force) {
  if (!file) fail('--out wajib diisi.');
  if (existsSync(file) && !force) fail(`${file} sudah ada. Gunakan --force untuk menimpa.`);
  writeFileSync(file, content, { encoding: 'utf8', flag: force ? 'w' : 'wx' });
}

function readRequest(file) {
  const text = readFileSync(file, 'utf8');
  const field = (label) => text.match(new RegExp(`^${label}:\\s*(.+)$`, 'm'))?.[1]?.trim();
  const deploymentId = field('Deployment ID');
  if (!deploymentId || !DEPLOYMENT_ID_PATTERN.test(deploymentId)) fail('Permintaan aktivasi tidak berisi Deployment ID yang valid.');
  return { deploymentId, organization: field('Organisasi') };
}

function buildPayload(base, v, keyId) {
  // Millisecond precision: issuedAt orders renewals, and two may be issued within one second
  const now = new Date().toISOString();
  const usageLimits = { ...(base.usageLimits ?? {}) };
  const users = int(v['max-users'], 'max-users');
  const companies = int(v['max-companies'], 'max-companies');
  if (users !== undefined) users === 0 ? delete usageLimits.maxActiveUsers : (usageLimits.maxActiveUsers = users);
  if (companies !== undefined) companies === 0 ? delete usageLimits.maxCompanies : (usageLimits.maxCompanies = companies);
  return {
    schemaVersion: LICENSE_SCHEMA_VERSION,
    licenseId: v['license-id'] ?? base.licenseId,
    licensedOrganization: v.org ?? base.licensedOrganization,
    edition: 'ENTERPRISE',
    deploymentId: v.deployment ?? base.deploymentId,
    issuedAt: now,
    validFrom: v['valid-from'] ? utc(v['valid-from'], 'valid-from') : now,
    expiresAt: utc(v.expires, 'expires'),
    gracePeriodDays: int(v['grace-days'], 'grace-days') ?? base.gracePeriodDays ?? 14,
    entitlements: {
      modules: v.modules !== undefined ? list(v.modules) : (base.entitlements?.modules ?? []),
      features: v.features !== undefined ? list(v.features) : (base.entitlements?.features ?? []),
    },
    usageLimits,
    keyId,
  };
}

function finishIssue(payload, v) {
  const result = validateLicensePayload(payload);
  if (!result.ok) fail(`Isi lisensi tidak valid:\n  - ${result.errors.join('\n  - ')}`);
  checkKnown(payload, v['allow-unknown']);
  const privateKey = readPrivateKey(v.key, v['passphrase-env']);
  writeOut(v.out, signLicense(payload, privateKey, payload.keyId), v.force);
  console.log(`Lisensi ${payload.licenseId} ditulis ke ${v.out}`);
  console.log(`  Organisasi : ${payload.licensedOrganization}`);
  console.log(`  Deployment : ${payload.deploymentId}`);
  console.log(`  Berlaku    : ${payload.validFrom} s.d. ${payload.expiresAt} (tenggang ${payload.gracePeriodDays} hari)`);
  console.log(`  Modul      : ${payload.entitlements.modules.join(', ') || '-'}`);
  console.log(`  Fitur      : ${payload.entitlements.features.join(', ') || '-'}`);
  console.log(`  Batas      : ${JSON.stringify(payload.usageLimits)}`);
  console.log(`  Kunci      : ${payload.keyId}`);
}

const COMMON = {
  key: { type: 'string' },
  'key-id': { type: 'string' },
  'passphrase-env': { type: 'string' },
  out: { type: 'string' },
  force: { type: 'boolean' },
  deployment: { type: 'string' },
  request: { type: 'string' },
  org: { type: 'string' },
  'license-id': { type: 'string' },
  'valid-from': { type: 'string' },
  expires: { type: 'string' },
  'grace-days': { type: 'string' },
  modules: { type: 'string' },
  features: { type: 'string' },
  'max-users': { type: 'string' },
  'max-companies': { type: 'string' },
  'allow-unknown': { type: 'boolean' },
  from: { type: 'string' },
  pub: { type: 'string' },
};

const commands = {
  keygen(v) {
    const keyId = v['key-id'];
    if (!keyId || !LICENSE_KEY_ID_PATTERN.test(keyId)) fail('--key-id wajib (huruf kecil, angka, tanda hubung).');
    if (!v.out) fail('--out (direktori tujuan) wajib diisi.');
    if (insideRepo(v.out)) fail('Kunci tidak boleh dibuat di dalam repositori. Pilih direktori di luar repositori (mis. media terenkripsi).');
    const passphrase = v['passphrase-env'] ? process.env[v['passphrase-env']] : undefined;
    if (v['passphrase-env'] && !passphrase) fail(`Variabel lingkungan ${v['passphrase-env']} kosong.`);
    mkdirSync(v.out, { recursive: true });
    const { publicKey, privateKey } = generateKeyPairSync('ed25519');
    const privatePem = privateKey.export(passphrase ? { type: 'pkcs8', format: 'pem', cipher: 'aes-256-cbc', passphrase } : { type: 'pkcs8', format: 'pem' });
    const publicPem = publicKey.export({ type: 'spki', format: 'pem' });
    const privFile = join(v.out, `${keyId}.private.pem`);
    const pubFile = join(v.out, `${keyId}.pub.pem`);
    writeFileSync(privFile, privatePem, { mode: 0o600, flag: 'wx' });
    writeFileSync(pubFile, publicPem, { flag: 'wx' });
    console.log(`Kunci privat : ${privFile}${passphrase ? ' (terenkripsi)' : ' (TIDAK terenkripsi — simpan di media aman)'}`);
    console.log(`Kunci publik : ${pubFile}`);
    if (keyId.startsWith('dev-')) {
      console.log('\nKunci pengembangan: arahkan LICENSE_DEV_KEYS_DIR ke direktori yang berisi berkas .pub.pem ini.');
    } else {
      console.log('\nTambahkan ke PRODUCTION_KEYS di apps/api/src/core/licensing/trusted-keys.ts:');
      console.log(`  { keyId: '${keyId}', publicKeyPem: \`${publicPem.trim()}\` },`);
    }
  },

  issue(v) {
    let base = {};
    if (v.request) {
      const req = readRequest(v.request);
      base = { deploymentId: req.deploymentId, licensedOrganization: req.organization };
    }
    if (!v.deployment && !base.deploymentId) fail('--deployment atau --request wajib diisi.');
    if (!v['license-id']) fail('--license-id wajib diisi.');
    if (!v['key-id']) fail('--key-id wajib diisi.');
    finishIssue(buildPayload(base, v, v['key-id']), v);
  },

  renew(v) {
    if (!v.from) fail('--from (lisensi lama) wajib diisi.');
    if (!v['key-id']) fail('--key-id wajib diisi.');
    const old = decode(readFileSync(v.from, 'utf8')).payload;
    const prev = validateLicensePayload(old);
    if (!prev.ok) fail('Lisensi lama tidak memenuhi skema; terbitkan lisensi baru dengan perintah issue.');
    if (v['license-id'] && v['license-id'] !== old.licenseId) fail('Perpanjangan mempertahankan licenseId. Gunakan issue untuk lisensi pengganti.');
    if (v.deployment && v.deployment !== old.deploymentId) fail('Perpanjangan tidak dapat memindahkan deployment. Gunakan issue untuk deployment baru.');
    const payload = buildPayload(old, { ...v, 'license-id': old.licenseId, deployment: old.deploymentId }, v['key-id']);
    if (Date.parse(payload.expiresAt) <= Date.parse(old.expiresAt)) fail(`--expires harus setelah ${old.expiresAt}.`);
    finishIssue(payload, v);
  },

  inspect(v, positionals) {
    const file = positionals[0] ?? fail('Sebutkan berkas lisensi.');
    const { header, payload } = decode(readFileSync(file, 'utf8'));
    console.log('PERINGATAN: isi di bawah BELUM diverifikasi. Gunakan "verify" untuk memeriksa tanda tangan.\n');
    console.log(JSON.stringify({ header, payload }, null, 2));
  },

  verify(v, positionals) {
    const file = positionals[0] ?? fail('Sebutkan berkas lisensi.');
    if (!v.pub) fail('--pub (kunci publik) wajib diisi.');
    const { parts, header, payload } = decode(readFileSync(file, 'utf8'));
    if (header.alg !== LICENSE_JWS_ALG || header.typ !== LICENSE_JWS_TYP) fail('Header lisensi tidak didukung.');
    const publicKey = createPublicKey(readFileSync(v.pub, 'utf8'));
    const ok = verify(null, Buffer.from(`${parts[0]}.${parts[1]}`, 'ascii'), publicKey, Buffer.from(parts[2], 'base64url'));
    if (!ok) fail('TANDA TANGAN TIDAK VALID untuk kunci publik ini.');
    const result = validateLicensePayload(payload);
    if (!result.ok) fail(`Tanda tangan valid, tetapi isi tidak memenuhi skema:\n  - ${result.errors.join('\n  - ')}`);
    if (payload.keyId !== header.kid) fail('keyId isi tidak sama dengan kid header.');
    if (v.deployment && payload.deploymentId !== v.deployment) fail(`Lisensi untuk ${payload.deploymentId}, bukan ${v.deployment}.`);
    const now = Date.now();
    const state = now < Date.parse(payload.validFrom) ? 'belum berlaku' : now >= Date.parse(payload.expiresAt) ? 'sudah berakhir' : 'berlaku';
    console.log(`Tanda tangan valid (kunci ${header.kid}). Lisensi ${payload.licenseId} untuk ${payload.licensedOrganization}: ${state}.`);
  },
};

const [command, ...rest] = process.argv.slice(2);
try {
  if (!command || !commands[command]) fail(`Perintah: ${Object.keys(commands).join(', ')}. Lihat komentar di tools/license-issuer/cli.mjs.`);
  const { values, positionals } = parseArgs({ args: rest, options: COMMON, allowPositionals: true, strict: true });
  commands[command](values, positionals);
} catch (e) {
  // Messages only, no stack traces
  console.error(e instanceof UsageError ? `Gagal: ${e.message}` : `Gagal: ${e.code ?? ''} ${e.message}`);
  process.exitCode = 1;
}
