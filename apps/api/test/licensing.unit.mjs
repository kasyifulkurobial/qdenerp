// Phase 15 — license verifier, lifecycle and service-level entitlement checks (no API or database needed).
// Run after `npx nest build`: node --test test/licensing.unit.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import manifest from '@nusa-erp/core-manifest';
import verifier from '../dist/core/licensing/license-verifier.js';
import lifecycle from '../dist/core/licensing/license-state.js';
import trust from '../dist/core/licensing/trusted-keys.js';
import entitlementsModule from '../dist/core/licensing/entitlements.service.js';
import analyticsModule from '../dist/modules/analytics/analytics.service.js';
import { DAY, iso, makeKey, payload, signLicense, tamper } from './support/license-fixtures.mjs';

const { verifyLicenseArtifact, assertDeployment, assertUsableNow, LicenseVerificationError } = verifier;
const { resolveTimeline } = lifecycle;
const { canonicalJson, validateLicensePayload } = manifest;
const DEP = 'NUSA-ABCDEF-GHJKMN-PQRSTV-WXYZ01';
const OTHER_DEP = 'NUSA-ZZZZZZ-GHJKMN-PQRSTV-WXYZ01';

const k1 = makeKey('dev-k1');
const k2 = makeKey('dev-k2');
const registry = (keys = [k1], { retired = {}, revoked = [] } = {}) => ({
  keys: new Map(keys.map((k) => [k.keyId, { keyId: k.keyId, publicKey: k.publicKey, retiredAfter: retired[k.keyId] }])),
  revokedLicenseIds: new Set(revoked),
});

function rejects(fn, code) {
  assert.throws(fn, (e) => {
    assert.ok(e instanceof LicenseVerificationError, `expected LicenseVerificationError, got ${e}`);
    assert.equal(e.code, code);
    return true;
  });
}

test('Phase 15 — license verification', async (t) => {
  await t.test('valid license verifies; armor and whitespace are tolerated', () => {
    const lic = signLicense(k1, payload(DEP));
    const v = verifyLicenseArtifact(lic, registry());
    assert.equal(v.payload.licenseId, 'NUSA-TEST-0001');
    assert.equal(v.payload.keyId, 'dev-k1');
    assert.match(v.artifactHash, /^[0-9a-f]{64}$/);
    // Same artifact without armor, with CRLF line breaks, gives the same normalized bytes
    const compact = signLicense(k1, payload(DEP), { armor: false });
    assert.equal(verifyLicenseArtifact(`  ${compact.match(/.{1,50}/g).join('\r\n')}  `, registry()).artifact, compact);
  });

  await t.test('invalid digital signature is rejected', () => {
    const compact = signLicense(k1, payload(DEP), { armor: false });
    const [h, p, s] = compact.split('.');
    const sig = Buffer.from(s, 'base64url');
    sig[10] ^= 0xff;
    rejects(() => verifyLicenseArtifact(`${h}.${p}.${sig.toString('base64url')}`, registry()), 'LICENSE_BAD_SIGNATURE');
    // A signature made by another (untrusted for this kid) key
    const forged = signLicense({ ...k2, keyId: 'dev-k1' }, payload(DEP));
    rejects(() => verifyLicenseArtifact(forged, registry()), 'LICENSE_BAD_SIGNATURE');
  });

  await t.test('tampered payload is rejected before it is interpreted', () => {
    const lic = signLicense(k1, payload(DEP, { usageLimits: { maxActiveUsers: 5 } }));
    rejects(() => verifyLicenseArtifact(tamper(lic, (b) => (b.usageLimits.maxActiveUsers = 5000)), registry()), 'LICENSE_BAD_SIGNATURE');
    rejects(() => verifyLicenseArtifact(tamper(lic, (b) => (b.expiresAt = '2099-01-01T00:00:00Z')), registry()), 'LICENSE_BAD_SIGNATURE');
    rejects(() => verifyLicenseArtifact(tamper(lic, (b) => b.entitlements.features.push('analytics.forecasts')), registry()), 'LICENSE_BAD_SIGNATURE');
  });

  await t.test('unknown signing key is rejected; keys never come from the artifact', () => {
    rejects(() => verifyLicenseArtifact(signLicense(k2, payload(DEP)), registry([k1])), 'LICENSE_UNKNOWN_KEY');
    const embedded = signLicense(k2, payload(DEP), { header: { jwk: { kty: 'OKP', crv: 'Ed25519', x: 'x' } } });
    rejects(() => verifyLicenseArtifact(embedded, registry([k1, k2])), 'LICENSE_MALFORMED');
  });

  await t.test('unsupported algorithms and header members are rejected', () => {
    rejects(() => verifyLicenseArtifact(signLicense(k1, payload(DEP), { header: { alg: 'none' } }), registry()), 'LICENSE_UNSUPPORTED_ALGORITHM');
    rejects(() => verifyLicenseArtifact(signLicense(k1, payload(DEP), { header: { alg: 'HS256' } }), registry()), 'LICENSE_UNSUPPORTED_ALGORITHM');
    rejects(() => verifyLicenseArtifact(signLicense(k1, payload(DEP), { header: { typ: 'JWT' } }), registry()), 'LICENSE_MALFORMED');
    rejects(() => verifyLicenseArtifact(signLicense(k1, payload(DEP), { header: { crit: ['exp'] } }), registry()), 'LICENSE_MALFORMED');
  });

  await t.test('unsupported schema version and invalid payloads are rejected after signature checks', () => {
    rejects(() => verifyLicenseArtifact(signLicense(k1, payload(DEP, { schemaVersion: 2 })), registry()), 'LICENSE_UNSUPPORTED_SCHEMA');
    const extra = signLicense(k1, payload(DEP, { maxSeats: 10 }));
    assert.throws(() => verifyLicenseArtifact(extra, registry()), (e) => e.code === 'LICENSE_INVALID_PAYLOAD' && e.details.some((d) => /maxSeats/.test(d)));
    rejects(() => verifyLicenseArtifact(signLicense(k1, payload(DEP, { edition: 'COMMUNITY' })), registry()), 'LICENSE_INVALID_PAYLOAD');
    rejects(() => verifyLicenseArtifact(signLicense(k1, payload(DEP, { usageLimits: { maxActiveUsers: 0 } })), registry()), 'LICENSE_INVALID_PAYLOAD');
    rejects(() => verifyLicenseArtifact(signLicense(k1, payload(DEP, { keyId: 'dev-k2' })), registry([k1, k2])), 'LICENSE_KEY_MISMATCH');
  });

  await t.test('malformed and oversized input', () => {
    rejects(() => verifyLicenseArtifact('not-a-license', registry()), 'LICENSE_MALFORMED');
    rejects(() => verifyLicenseArtifact('a.b', registry()), 'LICENSE_MALFORMED');
    rejects(() => verifyLicenseArtifact('x'.repeat(20000), registry()), 'LICENSE_TOO_LARGE');
    rejects(() => verifyLicenseArtifact(`${Buffer.from('{').toString('base64url')}.e30.AA`, registry()), 'LICENSE_MALFORMED');
  });

  await t.test('deployment binding', () => {
    const v = verifyLicenseArtifact(signLicense(k1, payload(OTHER_DEP)), registry());
    rejects(() => assertDeployment(v.payload, DEP), 'LICENSE_DEPLOYMENT_MISMATCH');
    assert.doesNotThrow(() => assertDeployment(v.payload, OTHER_DEP));
  });

  await t.test('expired, not yet valid and future-issued licenses cannot be installed', () => {
    const now = Date.now();
    rejects(() => assertUsableNow(payload(DEP, { validFrom: iso(now - 30 * DAY), expiresAt: iso(now - DAY), issuedAt: iso(now - 30 * DAY) }), now), 'LICENSE_EXPIRED');
    rejects(() => assertUsableNow(payload(DEP, { validFrom: iso(now + DAY), expiresAt: iso(now + 30 * DAY) }), now), 'LICENSE_NOT_YET_VALID');
    rejects(() => assertUsableNow(payload(DEP, { issuedAt: iso(now + 3 * DAY) }), now), 'LICENSE_ISSUED_IN_FUTURE');
    assert.doesNotThrow(() => assertUsableNow(payload(DEP), now));
  });

  await t.test('public key rotation: retirement and removal', () => {
    const now = Date.now();
    const oldLic = signLicense(k1, payload(DEP, { issuedAt: iso(now - 10 * DAY) }));
    const newLic = signLicense(k1, payload(DEP, { issuedAt: iso(now) }));
    const rotated = registry([k1, k2], { retired: { 'dev-k1': now - 5 * DAY } });
    // Issued before retirement: still valid. Issued after: rejected. The new key works.
    assert.equal(verifyLicenseArtifact(oldLic, rotated).payload.keyId, 'dev-k1');
    rejects(() => verifyLicenseArtifact(newLic, rotated), 'LICENSE_KEY_RETIRED');
    assert.equal(verifyLicenseArtifact(signLicense(k2, payload(DEP)), rotated).payload.keyId, 'dev-k2');
    // Removing the old key invalidates everything it signed
    rejects(() => verifyLicenseArtifact(oldLic, registry([k2])), 'LICENSE_UNKNOWN_KEY');
  });

  await t.test('local revocation list', () => {
    rejects(() => verifyLicenseArtifact(signLicense(k1, payload(DEP)), registry([k1], { revoked: ['NUSA-TEST-0001'] })), 'LICENSE_REVOKED');
  });
});

test('Phase 15 — lifecycle (expiry, grace period)', async (t) => {
  const expires = Date.parse('2027-06-30T00:00:00Z');
  const p = (grace) => payload(DEP, { validFrom: '2026-07-01T00:00:00Z', expiresAt: iso(expires), gracePeriodDays: grace, issuedAt: '2026-07-01T00:00:00Z' });

  await t.test('ACTIVE until 30 days before expiry, then EXPIRING', () => {
    assert.equal(resolveTimeline(p(14), expires - 31 * DAY).state, 'ACTIVE');
    assert.equal(resolveTimeline(p(14), expires - 30 * DAY).state, 'EXPIRING');
    assert.equal(resolveTimeline(p(14), expires - 1).state, 'EXPIRING');
    assert.equal(resolveTimeline(p(14), expires - 10 * DAY).daysRemaining, 10);
  });

  await t.test('grace starts exactly at expiresAt and ends exclusively after gracePeriodDays', () => {
    const atExpiry = resolveTimeline(p(14), expires);
    assert.equal(atExpiry.state, 'GRACE_PERIOD');
    assert.equal(atExpiry.graceDaysRemaining, 14);
    assert.equal(resolveTimeline(p(14), expires + 14 * DAY - 1).state, 'GRACE_PERIOD');
    assert.equal(resolveTimeline(p(14), expires + 14 * DAY).state, 'EXPIRED');
    assert.equal(resolveTimeline(p(14), expires).graceEndsAt, expires + 14 * DAY);
  });

  await t.test('no grace unless the signed license grants it', () => {
    assert.equal(resolveTimeline(p(0), expires).state, 'EXPIRED');
    assert.equal(resolveTimeline(p(0), expires - 1).state, 'EXPIRING');
  });

  await t.test('a stored license that is not valid yet is INVALID', () => {
    assert.equal(resolveTimeline(p(14), Date.parse('2026-06-30T00:00:00Z')).state, 'INVALID');
  });
});

test('Phase 15 — shared contracts', async (t) => {
  await t.test('canonical JSON is deterministic', () => {
    assert.equal(canonicalJson({ b: 1, a: { d: [2, { z: 1, y: 2 }], c: 'x' } }), '{"a":{"c":"x","d":[2,{"y":2,"z":1}]},"b":1}');
    assert.equal(canonicalJson({ a: 1, b: undefined }), '{"a":1}');
  });

  await t.test('payload validation rules', () => {
    const ok = payload(DEP, { keyId: 'dev-k1' });
    assert.equal(validateLicensePayload(ok).ok, true);
    const bad = (o) => validateLicensePayload({ ...ok, ...o }).ok;
    assert.equal(bad({ gracePeriodDays: 91 }), false);
    assert.equal(bad({ gracePeriodDays: 1.5 }), false);
    assert.equal(bad({ expiresAt: '2027-01-01' }), false);
    assert.equal(bad({ validFrom: ok.expiresAt }), false);
    assert.equal(bad({ entitlements: { modules: ['analytics', 'analytics'], features: [] } }), false);
    assert.equal(bad({ entitlements: { modules: ['Analytics!'], features: [] } }), false);
    assert.equal(bad({ usageLimits: { maxSeats: 3 } }), false);
    assert.equal(bad({ deploymentId: 'NUSA-123' }), false);
    assert.equal(bad({ licensedOrganization: '   ' }), false);
    assert.equal(bad({ validFrom: '2020-01-01T00:00:00Z', expiresAt: '2035-01-01T00:00:00Z' }), false);
    assert.equal(validateLicensePayload({ ...ok, schemaVersion: 3 }).unsupportedSchema, true);
  });
});

test('Phase 15 — trusted key registry', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'nusa-trust-'));
  writeFileSync(join(dir, 'dev-a.pub.pem'), makeKey('dev-a').publicPem);
  writeFileSync(join(dir, 'prod-b.pub.pem'), makeKey('prod-b').publicPem);
  const quiet = { warn() {}, log() {} };

  await t.test('development keys load only outside production and only with the dev- prefix', () => {
    const dev = trust.loadTrustRegistry({ LICENSE_DEV_KEYS_DIR: dir, NODE_ENV: 'test' }, quiet);
    assert.deepEqual([...dev.keys.keys()], ['dev-a']);
    const prod = trust.loadTrustRegistry({ LICENSE_DEV_KEYS_DIR: dir, NODE_ENV: 'production' }, quiet);
    assert.equal(prod.keys.size, 0, 'production ships no development keys (and no vendor key yet)');
  });
});

test('Phase 15 — entitlement checks inside services (outside HTTP guards)', async (t) => {
  const evaluation = (o = {}) => ({
    state: 'ACTIVE', edition: 'ENTERPRISE', entitled: true, modules: new Set(['analytics']), features: new Set(),
    limits: { maxActiveUsers: 2, maxCompanies: null }, ...o,
  });
  const licensing = (ev, used = 2) => ({ evaluation: async () => ev, countUsage: async () => used });
  const untouchable = new Proxy({}, { get: (_, prop) => { throw new Error(`database touched: ${String(prop)}`); } });
  const actor = { tenantId: 't', companyId: 'c', userId: 'u', can: () => true };

  await t.test('AnalyticsService.forecast refuses without the feature, before reading data', async () => {
    const svc = new analyticsModule.AnalyticsService(untouchable, new entitlementsModule.EntitlementsService(licensing(evaluation())));
    await assert.rejects(svc.forecast(actor), (e) => e.getStatus() === 403 && e.getResponse().error === 'LICENSE_FEATURE_REQUIRED');
  });

  await t.test('AnalyticsService.overview refuses after expiry (Community fallback)', async () => {
    const expired = evaluation({ state: 'EXPIRED', edition: 'COMMUNITY', entitled: false, modules: new Set() });
    const svc = new analyticsModule.AnalyticsService(untouchable, new entitlementsModule.EntitlementsService(licensing(expired)));
    await assert.rejects(svc.overview(actor), (e) => e.getStatus() === 403 && e.getResponse().error === 'LICENSE_REQUIRED');
  });

  await t.test('usage limit: locks, counts and refuses the seat beyond the limit', async () => {
    const calls = [];
    const tx = { $queryRaw: async (...args) => calls.push(args) };
    const svc = new entitlementsModule.EntitlementsService(licensing(evaluation(), 2));
    await assert.rejects(svc.assertWithinUsageLimit(tx, 'maxActiveUsers'), (e) => e.getResponse().error === 'LICENSE_LIMIT_REACHED');
    assert.equal(calls.length, 1, 'advisory lock taken inside the transaction');
    const roomy = new entitlementsModule.EntitlementsService(licensing(evaluation(), 1));
    await roomy.assertWithinUsageLimit(tx, 'maxActiveUsers');
    // No limit configured (Community or unlimited license): no lock, no count
    const unlimited = new entitlementsModule.EntitlementsService({ evaluation: async () => evaluation(), countUsage: async () => { throw new Error('counted'); } });
    await unlimited.assertWithinUsageLimit(tx, 'maxCompanies');
    assert.equal(calls.length, 2);
  });
});
