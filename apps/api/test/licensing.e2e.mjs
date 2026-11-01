// Phase 15 — Enterprise licensing end to end.
// Starts its own API process (dist/main.js) on the isolated test database with per-run Ed25519 dev keys and a preload
// that refuses every outbound connection, then restarts it to check persistence, key rotation and clock handling.
//
//   npx nest build
//   DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:5432/nusa_erp_test?schema=public node --test test/licensing.e2e.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PrismaClient } from '@prisma/client';
import { DAY, iso, makeKey, payload, signLicense, tamper, writeKeysDir } from './support/license-fixtures.mjs';

const DB = process.env.DATABASE_URL ?? '';
if (!/_test\b|_test\?/.test(DB)) throw new Error('licensing.e2e.mjs needs DATABASE_URL pointing at an isolated *_test database.');
const PORT = Number(process.env.LICENSE_TEST_PORT ?? 4110);
const BASE = `http://127.0.0.1:${PORT}/api/v1`;
const API_DIR = join(dirname(fileURLToPath(import.meta.url)), '..');
const TAG = Date.now().toString(36).toUpperCase();
const prisma = new PrismaClient({ datasources: { db: { url: DB } } });
const work = mkdtempSync(join(tmpdir(), 'nusa-license-e2e-'));
const netLogs = [];

let child = null;
let output = '';

async function startApi(keysDir) {
  const netLog = join(work, `net-${netLogs.length}.log`);
  netLogs.push(netLog);
  output = '';
  child = spawn(process.execPath, ['--require', join(API_DIR, 'test/support/block-network.cjs'), 'dist/main.js'], {
    cwd: API_DIR,
    env: { ...process.env, PORT: String(PORT), NODE_ENV: 'test', DATABASE_URL: DB, LICENSE_DEV_KEYS_DIR: keysDir, NET_BLOCK_LOG: netLog },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout.on('data', (d) => (output += d));
  child.stderr.on('data', (d) => (output += d));
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`API exited during startup:\n${output}`);
    try {
      if ((await fetch(`${BASE}/health`)).ok) return;
    } catch {
      /* not listening yet */
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`API did not start:\n${output}`);
}

async function stopApi() {
  if (!child || child.exitCode !== null) return;
  const exited = new Promise((r) => child.once('exit', r));
  child.kill();
  await exited;
}

async function call(method, path, { cookie, body } = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* empty */
  }
  return { status: res.status, body: json, text };
}

async function login(email, password) {
  const res = await fetch(`${BASE}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) });
  assert.equal(res.status, 200, `login ${email}`);
  return res.headers.get('set-cookie').split(';')[0];
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test('Phase 15 — Enterprise licensing E2E', async (t) => {
  const k1 = makeKey('dev-k1');
  const k2 = makeKey('dev-k2');
  const untrusted = makeKey('dev-k3');
  const bothKeys = writeKeysDir([k1, k2]);
  const onlyK2 = writeKeysDir([k2]);

  // Licensing state of the test database starts empty (Community); business data is untouched
  await prisma.deployment.updateMany({ data: { activeLicenseActivationId: null, clockHighWaterAt: null } });
  await prisma.licenseActivation.deleteMany({});
  const tenant = await prisma.tenant.findUniqueOrThrow({ where: { slug: 'nusa-dev' } });
  await prisma.moduleInstallation.deleteMany({ where: { tenantId: tenant.id, moduleId: 'analytics' } });
  const hq = await prisma.company.findFirstOrThrow({ where: { tenantId: tenant.id, code: 'HQ' } });

  const created = { users: [], companies: [], tenants: [] };
  t.after(async () => {
    await stopApi();
    await prisma.deployment.updateMany({ data: { activeLicenseActivationId: null, clockHighWaterAt: null } });
    await prisma.licenseActivation.deleteMany({});
    await prisma.moduleInstallation.deleteMany({ where: { tenantId: tenant.id, moduleId: 'analytics' } });
    await prisma.user.deleteMany({ where: { OR: [{ id: { in: created.users } }, { email: { startsWith: `lic-${TAG.toLowerCase()}` } }] } });
    await prisma.company.deleteMany({ where: { id: { in: created.companies } } });
    await prisma.auditLog.deleteMany({ where: { action: { startsWith: 'LICENSE_' } } });
    await prisma.tenant.deleteMany({ where: { id: { in: created.tenants } } });
    await prisma.$disconnect();
  });

  await startApi(bothKeys);
  let admin = await login('admin@nusa.erp', 'Admin123!');
  const staff = await login('staff@nusa.erp', 'Staff123!');
  let deploymentId = '';
  const adminName = (await prisma.user.findFirstOrThrow({ where: { tenantId: tenant.id, email: 'admin@nusa.erp' } })).fullName;
  const lic = (overrides, key = k1) => signLicense(key, payload(deploymentId, overrides));

  await t.test('28/1. Starts without a license and runs as Community', async () => {
    const ent = await call('GET', '/licensing/entitlements', { cookie: staff });
    assert.equal(ent.status, 200);
    assert.deepEqual(ent.body, { edition: 'COMMUNITY', state: 'COMMUNITY', modules: [], features: [] });
    const st = await call('GET', '/licensing/status', { cookie: admin });
    assert.equal(st.status, 200);
    assert.equal(st.body.state, 'COMMUNITY');
    assert.equal(st.body.license, null);
    assert.match(st.body.deploymentId, /^NUSA(-[0-9A-HJKMNP-TV-Z]{6}){4}$/);
    deploymentId = st.body.deploymentId;
    assert.equal((await prisma.deployment.findUniqueOrThrow({ where: { id: 'primary' } })).deploymentId, deploymentId);
    assert.equal((await call('GET', '/contacts', { cookie: admin })).status, 200, 'Community modules work');
    assert.equal((await call('GET', '/auth/me', { cookie: admin })).body.tenant.edition, 'community');
  });

  await t.test('Deployment id and offline activation request', async () => {
    const dep = await call('GET', '/licensing/deployment', { cookie: admin });
    assert.equal(dep.status, 200);
    assert.equal(dep.body.deploymentId, deploymentId);
    assert.match(dep.body.activationRequest, new RegExp(`^Deployment ID: ${deploymentId}$`, 'm'));
  });

  await t.test('22. Unauthenticated and unauthorized license operations are refused', async () => {
    assert.equal((await call('GET', '/licensing/entitlements')).status, 401);
    assert.equal((await call('GET', '/licensing/status', { cookie: staff })).status, 403);
    assert.equal((await call('GET', '/licensing/history', { cookie: staff })).status, 403);
    assert.equal((await call('GET', '/licensing/usage', { cookie: staff })).status, 403);
    const act = await call('POST', '/licensing/activate', { cookie: staff, body: { license: lic({}) } });
    assert.equal(act.status, 403);
    assert.equal((await call('POST', '/licensing/verify', { cookie: staff, body: { license: lic({}) } })).status, 403);
    assert.equal(await prisma.licenseActivation.count(), 0);
  });

  await t.test('27. Module Registry under Community: Enterprise module cannot be installed', async () => {
    const catalog = (await call('GET', '/modules', { cookie: admin })).body;
    const analytics = catalog.find((m) => m.id === 'analytics');
    assert.equal(analytics.isEntitled, false);
    assert.equal(analytics.canInstall, false);
    assert.ok(catalog.filter((m) => m.edition === 'community').every((m) => m.isEntitled), 'every community module stays entitled');
    const plan = await call('POST', '/modules/analytics/plan', { cookie: admin });
    assert.equal(plan.body.isEntitled, false);
    const install = await call('POST', '/modules/analytics/install', { cookie: admin });
    assert.equal(install.status, 403);
    assert.equal(install.body.error.code, 'LICENSE_REQUIRED');
    assert.match(install.body.message, /requires the Enterprise edition/);
  });

  await t.test('3–9. Forged, tampered, unknown-key, unsupported, foreign and out-of-date licenses are rejected', async () => {
    const good = lic({ licenseId: `NUSA-E2E-${TAG}-X` });
    const compact = good.replace(/-----[A-Z ]+-----/g, '').replace(/\s+/g, '');
    const [h, p, s] = compact.split('.');
    const sig = Buffer.from(s, 'base64url');
    sig[0] ^= 1;
    const cases = [
      ['bad signature', `${h}.${p}.${sig.toString('base64url')}`, 'LICENSE_BAD_SIGNATURE'],
      ['tampered limits', tamper(good, (b) => (b.usageLimits = { maxActiveUsers: 99999 })), 'LICENSE_BAD_SIGNATURE'],
      ['unknown key', lic({}, untrusted), 'LICENSE_UNKNOWN_KEY'],
      ['schema v2', lic({ schemaVersion: 2 }), 'LICENSE_UNSUPPORTED_SCHEMA'],
      ['other deployment', signLicense(k1, payload('NUSA-AAAAAA-AAAAAA-AAAAAA-AAAAAA')), 'LICENSE_DEPLOYMENT_MISMATCH'],
      ['expired', lic({ issuedAt: iso(Date.now() - 40 * DAY), validFrom: iso(Date.now() - 40 * DAY), expiresAt: iso(Date.now() - DAY) }), 'LICENSE_EXPIRED'],
      ['not yet valid', lic({ validFrom: iso(Date.now() + 10 * DAY), expiresAt: iso(Date.now() + 100 * DAY) }), 'LICENSE_NOT_YET_VALID'],
      ['plain JSON', JSON.stringify(payload(deploymentId, { keyId: 'dev-k1' })), 'LICENSE_MALFORMED'],
    ];
    for (const [name, artifact, code] of cases) {
      const v = await call('POST', '/licensing/verify', { cookie: admin, body: { license: artifact } });
      assert.equal(v.status, 200, name);
      assert.equal(v.body.valid, false, name);
      assert.equal(v.body.error.code, code, name);
    }
    // An authentic license for another deployment shows its details but cannot be installed
    const foreign = await call('POST', '/licensing/verify', { cookie: admin, body: { license: cases[4][1] } });
    assert.equal(foreign.body.license.deploymentId, 'NUSA-AAAAAA-AAAAAA-AAAAAA-AAAAAA');
    for (const i of [0, 4, 5, 7]) {
      const a = await call('POST', '/licensing/activate', { cookie: admin, body: { license: cases[i][1] } });
      assert.equal(a.status, 422, cases[i][0]);
      assert.equal(a.body.error.code, cases[i][2], cases[i][0]);
    }
    assert.equal((await call('POST', '/licensing/activate', { cookie: admin, body: { license: 'x'.repeat(17000) } })).status, 400, 'size limit');
    assert.equal(await prisma.licenseActivation.count(), 0, 'nothing stored');
    assert.equal((await call('GET', '/licensing/status', { cookie: admin })).body.state, 'COMMUNITY');
  });

  const L1 = { licenseId: `NUSA-E2E-${TAG}-1` };
  let usersAtStart = 0;
  let companiesAtStart = 0;
  let l1Artifact = '';

  await t.test('2/11. A valid signed license activates Enterprise for this deployment', async () => {
    const usage = (await call('GET', '/licensing/usage', { cookie: admin })).body;
    assert.equal(usage.limitsApply, false);
    usersAtStart = usage.items.find((i) => i.key === 'maxActiveUsers').used;
    companiesAtStart = usage.items.find((i) => i.key === 'maxCompanies').used;
    assert.equal(usersAtStart, await prisma.user.count({ where: { isActive: true } }));

    l1Artifact = lic({ ...L1, usageLimits: { maxActiveUsers: usersAtStart + 2, maxCompanies: companiesAtStart } });
    const v = await call('POST', '/licensing/verify', { cookie: admin, body: { license: l1Artifact } });
    assert.equal(v.body.valid, true);
    assert.equal(v.body.mode, 'ACTIVATE');
    assert.equal(v.body.license.licenseId, L1.licenseId);
    assert.equal(await prisma.licenseActivation.count(), 0, 'verify does not persist');

    const a = await call('POST', '/licensing/activate', { cookie: admin, body: { license: l1Artifact } });
    assert.equal(a.status, 200, a.text);
    assert.equal(a.body.mode, 'ACTIVATE');
    assert.equal(a.body.status.state, 'ACTIVE');
    assert.equal(a.body.status.edition, 'ENTERPRISE');
    assert.equal(a.body.status.license.activatedBy, adminName);
    assert.ok(!a.text.includes(l1Artifact.split('\n')[2]), 'the stored artifact is never returned');

    const ent = (await call('GET', '/licensing/entitlements', { cookie: staff })).body;
    assert.deepEqual(ent, { edition: 'ENTERPRISE', state: 'ACTIVE', modules: ['analytics'], features: [] });
    assert.equal((await call('GET', '/auth/me', { cookie: admin })).body.tenant.edition, 'enterprise');
    const dep = await prisma.deployment.findUniqueOrThrow({ where: { id: 'primary' }, include: { activeLicense: true } });
    assert.equal(dep.activeLicense.licenseId, L1.licenseId);
    assert.equal(dep.activeLicense.mode, 'ACTIVATE');
  });

  await t.test('15–17. Module and feature entitlements are enforced on backend endpoints', async () => {
    const install = await call('POST', '/modules/analytics/install', { cookie: admin });
    assert.equal(install.status, 200, install.text);
    const catalog = (await call('GET', '/modules', { cookie: admin })).body;
    assert.equal(catalog.find((m) => m.id === 'analytics').isEntitled, true);
    assert.ok((await call('GET', '/modules/navigation', { cookie: admin })).body.some((n) => n.id === 'analytics-overview'));

    const overview = await call('GET', '/analytics/overview', { cookie: admin });
    assert.equal(overview.status, 200, overview.text);
    assert.equal(overview.body.months.length, 6);
    // Module entitled, feature not: the projection is refused
    const forecast = await call('GET', '/analytics/forecast', { cookie: admin });
    assert.equal(forecast.status, 403);
    assert.equal(forecast.body.error.code, 'LICENSE_FEATURE_REQUIRED');
    // RBAC stays separate from licensing: an employee without analytics.read is refused
    assert.equal((await call('GET', '/analytics/overview', { cookie: staff })).status, 403);
  });

  const newUser = (n) => ({ email: `lic-${TAG.toLowerCase()}-${n}@nusa.erp`, fullName: `Lisensi ${n}`, password: 'Secret123!', companyIds: [hq.id], roleCodes: ['employee'] });

  await t.test('19/21. Active-user limit, including concurrent requests for the last seat', async () => {
    const first = await call('POST', '/users', { cookie: admin, body: newUser('a') });
    assert.equal(first.status, 201, first.text);
    created.users.push(first.body.id);
    // One seat left; five concurrent creations: exactly one may succeed
    const results = await Promise.all([1, 2, 3, 4, 5].map((n) => call('POST', '/users', { cookie: admin, body: newUser(`c${n}`) })));
    const ok = results.filter((r) => r.status === 201);
    const refused = results.filter((r) => r.status === 403);
    assert.equal(ok.length, 1, results.map((r) => r.status).join(','));
    assert.equal(refused.length, 4);
    assert.ok(refused.every((r) => r.body.error.code === 'LICENSE_LIMIT_REACHED'));
    created.users.push(ok[0].body.id);
    assert.equal(await prisma.user.count({ where: { isActive: true } }), usersAtStart + 2);

    // Reactivating an inactive account needs a seat too; deactivating frees one
    const dormant = await prisma.user.create({ data: { tenantId: tenant.id, email: `lic-${TAG.toLowerCase()}-dormant@nusa.erp`, fullName: 'Dormant', passwordHash: 'x', isActive: false } });
    created.users.push(dormant.id);
    const reactivate = await call('PATCH', `/users/${dormant.id}`, { cookie: admin, body: { isActive: true } });
    assert.equal(reactivate.status, 403);
    assert.equal(reactivate.body.error.code, 'LICENSE_LIMIT_REACHED');
    assert.equal((await call('PATCH', `/users/${first.body.id}`, { cookie: admin, body: { isActive: false } })).status, 200);
    assert.equal((await call('PATCH', `/users/${dormant.id}`, { cookie: admin, body: { isActive: true } })).status, 200);
    const usage = (await call('GET', '/licensing/usage', { cookie: admin })).body.items.find((i) => i.key === 'maxActiveUsers');
    assert.deepEqual([usage.used, usage.limit, usage.remaining, usage.overLimit], [usersAtStart + 2, usersAtStart + 2, 0, false]);
  });

  await t.test('20. Company limit on create and reactivation', async () => {
    const res = await call('POST', '/companies', { cookie: admin, body: { code: `L${TAG.slice(-6)}`, name: 'Perusahaan Lisensi' } });
    assert.equal(res.status, 403);
    assert.equal(res.body.error.code, 'LICENSE_LIMIT_REACHED');
    assert.equal(await prisma.company.count({ where: { isActive: true } }), companiesAtStart, 'nothing created');
    const dormant = await prisma.company.create({ data: { tenantId: tenant.id, code: `D${TAG.slice(-6)}`, name: 'Dormant Co', isActive: false } });
    created.companies.push(dormant.id);
    const reactivate = await call('PATCH', `/companies/${dormant.id}`, { cookie: admin, body: { isActive: true } });
    assert.equal(reactivate.status, 403);
    assert.equal(reactivate.body.error.code, 'LICENSE_LIMIT_REACHED');
    // Renaming an inactive company is not a capacity increase
    assert.equal((await call('PATCH', `/companies/${dormant.id}`, { cookie: admin, body: { name: 'Dormant Co 2' } })).status, 200);
  });

  let l1r = '';
  await t.test('12/14. Renewal signed with a rotated key extends the term and adds a feature', async () => {
    l1r = lic({ ...L1, expiresAt: iso(Date.now() + 730 * DAY), entitlements: { modules: ['analytics'], features: ['analytics.forecasts'] }, usageLimits: { maxActiveUsers: usersAtStart + 2, maxCompanies: companiesAtStart } }, k2);
    const r = await call('POST', '/licensing/renew', { cookie: admin, body: { license: l1r } });
    assert.equal(r.status, 200, r.text);
    assert.equal(r.body.mode, 'RENEW');
    assert.equal(r.body.status.license.keyId, 'dev-k2');
    const forecast = await call('GET', '/analytics/forecast', { cookie: admin });
    assert.equal(forecast.status, 200, forecast.text);
    assert.equal(forecast.body.method, 'LINEAR_TREND');
  });

  await t.test('13. Failed renewals and older artifacts leave the current license in place', async () => {
    const expect = async (path, artifact, status, code) => {
      const r = await call('POST', path, { cookie: admin, body: { license: artifact } });
      assert.equal(r.status, status, `${code}: ${r.text}`);
      assert.equal(r.body.error.code, code);
    };
    await expect('/licensing/renew', tamper(l1r, (b) => (b.expiresAt = iso(Date.now() + 3000 * DAY))), 422, 'LICENSE_BAD_SIGNATURE');
    await expect('/licensing/renew', lic({ licenseId: `NUSA-E2E-${TAG}-9`, expiresAt: iso(Date.now() + 900 * DAY) }), 409, 'LICENSE_ID_MISMATCH');
    await expect('/licensing/renew', lic({ ...L1, expiresAt: iso(Date.now() + 100 * DAY) }), 409, 'LICENSE_RENEWAL_NOT_LATER');
    await expect('/licensing/activate', l1Artifact, 409, 'LICENSE_STALE');
    await expect('/licensing/activate', l1r, 409, 'LICENSE_ALREADY_ACTIVE');
    const st = (await call('GET', '/licensing/status', { cookie: admin })).body;
    assert.equal(st.license.licenseId, L1.licenseId);
    assert.equal(st.license.keyId, 'dev-k2');
    assert.deepEqual(st.license.features, ['analytics.forecasts']);
    assert.equal(await prisma.licenseActivation.count(), 2);
  });

  await t.test('10. Grace period granted by the signed license keeps Enterprise available after expiry', async () => {
    const l2 = lic({ licenseId: `NUSA-E2E-${TAG}-2`, expiresAt: iso(Date.now() + 4000), gracePeriodDays: 1 });
    const a = await call('POST', '/licensing/activate', { cookie: admin, body: { license: l2 } });
    assert.equal(a.status, 200, a.text);
    assert.equal(a.body.mode, 'REPLACE');
    assert.equal(a.body.status.state, 'EXPIRING');
    await sleep(4500);
    const st = (await call('GET', '/licensing/status', { cookie: admin })).body;
    assert.equal(st.state, 'GRACE_PERIOD');
    assert.equal(st.edition, 'ENTERPRISE');
    assert.equal(st.graceDaysRemaining, 1);
    assert.ok(st.warnings.some((w) => w.code === 'GRACE_PERIOD'));
    assert.equal((await call('GET', '/analytics/overview', { cookie: admin })).status, 200);
  });

  await t.test('25/26. Expiry falls back to Community without deleting data or uninstalling modules', async () => {
    const l3 = lic({ licenseId: `NUSA-E2E-${TAG}-3`, expiresAt: iso(Date.now() + 4000), gracePeriodDays: 0, entitlements: { modules: ['analytics'], features: ['analytics.forecasts'] } });
    assert.equal((await call('POST', '/licensing/activate', { cookie: admin, body: { license: l3 } })).status, 200);
    const usersBefore = await prisma.user.count();
    await sleep(4500);
    const st = (await call('GET', '/licensing/status', { cookie: admin })).body;
    assert.equal(st.state, 'EXPIRED');
    assert.equal(st.edition, 'COMMUNITY');
    assert.ok(st.license, 'the expired license is still shown');
    assert.deepEqual((await call('GET', '/licensing/entitlements', { cookie: admin })).body.modules, []);
    const overview = await call('GET', '/analytics/overview', { cookie: admin });
    assert.equal(overview.status, 403);
    assert.equal(overview.body.error.code, 'LICENSE_REQUIRED');
    // Installed state and data are untouched; only access stops
    const inst = await prisma.moduleInstallation.findUnique({ where: { tenantId_moduleId: { tenantId: tenant.id, moduleId: 'analytics' } } });
    assert.equal(inst.status, 'INSTALLED');
    const item = (await call('GET', '/modules', { cookie: admin })).body.find((m) => m.id === 'analytics');
    assert.deepEqual([item.status, item.isEntitled], ['INSTALLED', false]);
    assert.ok(!(await call('GET', '/modules/navigation', { cookie: admin })).body.some((n) => n.id.startsWith('analytics-')));
    assert.equal(await prisma.user.count(), usersBefore);
    assert.equal((await call('GET', '/contacts', { cookie: admin })).status, 200, 'Community keeps working');
    assert.equal((await call('GET', '/auth/me', { cookie: admin })).body.tenant.edition, 'community');
    assert.equal((await call('GET', '/licensing/usage', { cookie: admin })).body.limitsApply, false);
    // Disabling stays possible; re-enabling needs the entitlement back
    assert.equal((await call('POST', '/modules/analytics/disable', { cookie: admin })).status, 200);
    const enable = await call('POST', '/modules/analytics/enable', { cookie: admin });
    assert.equal(enable.status, 403);
    assert.equal(enable.body.error.code, 'LICENSE_REQUIRED');
  });

  await t.test('29. License survives an application restart; deployment id is stable', async () => {
    const l4 = lic({ licenseId: `NUSA-E2E-${TAG}-4`, entitlements: { modules: ['analytics'], features: ['analytics.forecasts'] } });
    const a = await call('POST', '/licensing/activate', { cookie: admin, body: { license: l4 } });
    assert.equal(a.status, 200, a.text);
    assert.equal((await call('POST', '/modules/analytics/enable', { cookie: admin })).status, 200, 're-enabled with entitlement');
    await stopApi();
    await startApi(bothKeys);
    admin = await login('admin@nusa.erp', 'Admin123!');
    const st = (await call('GET', '/licensing/status', { cookie: admin })).body;
    assert.equal(st.deploymentId, deploymentId);
    assert.equal(st.state, 'ACTIVE');
    assert.equal(st.license.licenseId, `NUSA-E2E-${TAG}-4`);
    assert.equal((await call('GET', '/analytics/overview', { cookie: admin })).status, 200, 'data reachable again');
  });

  await t.test('14. Removing a signing key from the trust registry invalidates its licenses', async () => {
    await stopApi();
    await startApi(onlyK2);
    admin = await login('admin@nusa.erp', 'Admin123!');
    const st = (await call('GET', '/licensing/status', { cookie: admin })).body;
    assert.equal(st.state, 'INVALID');
    assert.equal(st.edition, 'COMMUNITY');
    assert.equal(st.problem.code, 'LICENSE_UNKNOWN_KEY');
    assert.ok(st.warnings.some((w) => w.code === 'INVALID'));
    assert.equal((await call('GET', '/analytics/overview', { cookie: admin })).status, 403);
    // A license from the remaining key can be activated over the invalid one
    const l5 = lic({ licenseId: `NUSA-E2E-${TAG}-5`, entitlements: { modules: ['analytics'], features: [] } }, k2);
    const a = await call('POST', '/licensing/activate', { cookie: admin, body: { license: l5 } });
    assert.equal(a.status, 200, a.text);
    assert.equal(a.body.mode, 'ACTIVATE');
    assert.equal(a.body.status.state, 'ACTIVE');
  });

  await t.test('Clock rollback: expiry is measured against the highest time ever observed', async () => {
    await stopApi();
    await prisma.deployment.update({ where: { id: 'primary' }, data: { clockHighWaterAt: new Date(Date.now() + 2 * DAY) } });
    await startApi(onlyK2);
    admin = await login('admin@nusa.erp', 'Admin123!');
    const st = (await call('GET', '/licensing/status', { cookie: admin })).body;
    assert.ok(st.warnings.some((w) => w.code === 'CLOCK_ROLLBACK'));
    assert.equal(st.state, 'ACTIVE');
    // Valid by the (rolled back) system clock, already expired by the high-water mark
    const shortLived = lic({ licenseId: `NUSA-E2E-${TAG}-6`, expiresAt: iso(Date.now() + DAY) }, k2);
    const v = (await call('POST', '/licensing/verify', { cookie: admin, body: { license: shortLived } })).body;
    assert.equal(v.error.code, 'LICENSE_EXPIRED');
  });

  await t.test('23/24. History is real, scoped to the caller tenant, and never exposes artifacts', async () => {
    const foreign = await prisma.tenant.create({ data: { slug: `lic-${TAG.toLowerCase()}`, name: `Tenant ${TAG}` } });
    created.tenants.push(foreign.id);
    const foreignEvent = await prisma.auditLog.create({ data: { tenantId: foreign.id, action: 'LICENSE_ACTIVATED', entity: 'LicenseActivation', payload: { summary: 'foreign' } } });

    const h = await call('GET', '/licensing/history?pageSize=100', { cookie: admin });
    assert.equal(h.status, 200);
    const actions = new Set(h.body.items.map((i) => i.action));
    for (const a of ['LICENSE_ACTIVATED', 'LICENSE_RENEWED', 'LICENSE_REPLACED', 'LICENSE_ACTIVATION_REJECTED']) assert.ok(actions.has(a), a);
    assert.ok(!h.body.items.some((i) => i.id === foreignEvent.id), 'other tenants are not visible');
    const renewed = h.body.items.find((i) => i.action === 'LICENSE_RENEWED');
    assert.equal(renewed.licenseId, L1.licenseId);
    assert.equal(renewed.actorName, adminName);
    assert.ok(renewed.summary.includes('Perpanjangan'));
    assert.ok(!h.text.includes(l1r.split('\n')[3]), 'no artifact content in history');

    const filtered = (await call('GET', '/licensing/history?action=LICENSE_RENEWED', { cookie: admin })).body;
    assert.ok(filtered.items.length >= 1 && filtered.items.every((i) => i.action === 'LICENSE_RENEWED'));
    assert.equal((await call('GET', '/licensing/history?action=USER_CREATED', { cookie: admin })).status, 400);
    const page = (await call('GET', '/licensing/history?pageSize=2&page=1', { cookie: admin })).body;
    assert.equal(page.items.length, 2);
    assert.ok(page.total >= 6);
  });

  await t.test('30. Licensing worked with every outbound connection blocked', async () => {
    for (const file of netLogs) {
      const lines = readFileSync(file, 'utf8').split('\n').filter(Boolean);
      assert.ok(lines[0]?.startsWith('# preload active'), `network block was active (${file})`);
      assert.deepEqual(lines.filter((l) => !l.startsWith('#')), [], 'no outbound connection attempted');
    }
  });

  await t.test('License mutations are rate limited', async () => {
    const statuses = [];
    for (let i = 0; i < 32; i++) statuses.push((await call('POST', '/licensing/verify', { cookie: admin, body: { license: 'garbage-garbage-garbage' } })).status);
    assert.ok(statuses.includes(429), statuses.join(','));
  });
});
