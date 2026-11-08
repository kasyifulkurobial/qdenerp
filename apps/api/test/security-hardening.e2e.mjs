import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';

// Security hardening: privilege escalation through users.manage, session revocation, account lockout,
// system-admin held per company, unguarded routes and module-active enforcement.
const BASE_URL = process.env.API_URL || 'http://localhost:4000/api/v1';
const prisma = new PrismaClient();
const TAG = Date.now();
const mail = (n) => `sec.${n}.${TAG}@nusa.erp`;

async function call(method, path, { cookie, body } = {}) {
  const res = await fetch(`${BASE_URL}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let data = null;
  try {
    data = await res.json();
  } catch {
    /* empty body */
  }
  return { status: res.status, data };
}

async function login(email, password) {
  const res = await fetch(`${BASE_URL}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const data = await res.json().catch(() => null);
  return { status: res.status, data, cookie: res.headers.get('set-cookie')?.split(';')[0] ?? null };
}

test('Security hardening E2E', async (t) => {
  const ctx = { createdEmails: [] };
  let admin;

  t.after(async () => {
    try {
      await prisma.recordActivity.deleteMany({ where: { summary: { startsWith: `sec-${TAG}` } } });
      await prisma.user.deleteMany({ where: { email: { in: ctx.createdEmails } } });
      if (ctx.purchaseWas) await prisma.moduleInstallation.updateMany({ where: { moduleId: { in: ['purchase', 'sales'] } }, data: { status: 'INSTALLED' } });
    } finally {
      await prisma.$disconnect();
    }
  });

  const makeUser = async (name, roleCodes, companyIds, password = 'SecPass123!') => {
    const email = mail(name);
    ctx.createdEmails.push(email);
    const r = await call('POST', '/users', { cookie: admin.cookie, body: { email, fullName: `Sec ${name}`, password, companyIds, roleCodes } });
    assert.equal(r.status, 201, `create ${name}: ${JSON.stringify(r.data)}`);
    return { id: r.data.id, email, password };
  };

  await t.test('0. Setup: admin session and companies', async () => {
    admin = await login('admin@nusa.erp', 'Admin123!');
    assert.equal(admin.status, 200);
    ctx.adminId = admin.data.session.user.id;
    ctx.hq = admin.data.session.companies.find((c) => c.companyCode === 'HQ').companyId;
    ctx.jkt = admin.data.session.companies.find((c) => c.companyCode === 'JKT01').companyId;
    ctx.staff = await login('staff@nusa.erp', 'Staff123!');
    assert.equal(ctx.staff.status, 200);
  });

  await t.test('1. A company administrator cannot grant system-admin or take over an administrator', async () => {
    const ca = await makeUser('coadmin', ['company-admin'], [ctx.hq]);
    const s = await login(ca.email, ca.password);
    assert.equal(s.status, 200);
    assert.ok(s.data.session.permissions.includes('users.manage'), 'company-admin holds users.manage (the attack precondition)');
    assert.equal(s.data.session.roles.includes('system-admin'), false);

    const create = await call('POST', '/users', { cookie: s.cookie, body: { email: mail('evil'), fullName: 'Evil', password: 'EvilPass123!', companyIds: [ctx.hq], roleCodes: ['system-admin'] } });
    assert.equal(create.status, 403, 'cannot create a system administrator');
    assert.match(create.data.message, /system administrator/i);
    assert.equal(await prisma.user.count({ where: { email: mail('evil') } }), 0, 'nothing was created');

    const self = await call('POST', `/users/${ca.id}/memberships`, { cookie: s.cookie, body: { companyId: ctx.hq, roleCodes: ['system-admin'] } });
    assert.equal(self.status, 403, 'cannot promote self');

    const takeover = await call('PATCH', `/users/${ctx.adminId}`, { cookie: s.cookie, body: { password: 'Hacked12345!' } });
    assert.equal(takeover.status, 403, 'cannot reset the administrator password');
    const deactivate = await call('PATCH', `/users/${ctx.adminId}`, { cookie: s.cookie, body: { isActive: false } });
    assert.equal(deactivate.status, 403, 'cannot deactivate the administrator');
    const memberships = await call('POST', `/users/${ctx.adminId}/memberships`, { cookie: s.cookie, body: { companyId: ctx.hq, roleCodes: ['employee'] } });
    assert.equal(memberships.status, 403, 'cannot strip the administrator role');
    assert.equal((await login('admin@nusa.erp', 'Admin123!')).status, 200, 'the administrator can still sign in with the old password');

    // normal management still works for the company administrator
    const ok = await call('POST', '/users', { cookie: s.cookie, body: { email: mail('worker'), fullName: 'Worker', password: 'Worker123!', companyIds: [ctx.hq], roleCodes: ['employee'] } });
    ctx.createdEmails.push(mail('worker'));
    assert.equal(ok.status, 201, 'a company administrator still creates ordinary users');
  });

  await t.test('2. A system administrator can still grant roles', async () => {
    const other = await makeUser('promote', ['employee'], [ctx.jkt]);
    const r = await call('POST', `/users/${other.id}/memberships`, { cookie: admin.cookie, body: { companyId: ctx.jkt, roleCodes: ['company-admin'] } });
    assert.equal(r.status, 201);
  });

  await t.test('3. A new password or a deactivation ends every open session', async () => {
    const v = await makeUser('victim', ['employee'], [ctx.jkt]);
    const first = await login(v.email, v.password);
    const second = await login(v.email, v.password);
    assert.equal((await call('GET', '/auth/me', { cookie: first.cookie })).status, 200);

    const reset = await call('PATCH', `/users/${v.id}`, { cookie: admin.cookie, body: { password: 'NewSecret123!' } });
    assert.equal(reset.status, 200);
    assert.equal((await call('GET', '/auth/me', { cookie: first.cookie })).status, 401, 'old token 1 is dead');
    assert.equal((await call('GET', '/auth/me', { cookie: second.cookie })).status, 401, 'old token 2 is dead');
    assert.equal((await login(v.email, v.password)).status, 401, 'old password refused');
    const fresh = await login(v.email, 'NewSecret123!');
    assert.equal(fresh.status, 200, 'the new password works');

    // other edits keep the session
    assert.equal((await call('PATCH', `/users/${v.id}`, { cookie: admin.cookie, body: { fullName: 'Victim Renamed' } })).status, 200);
    assert.equal((await call('GET', '/auth/me', { cookie: fresh.cookie })).status, 200, 'a rename does not log the user out');

    assert.equal((await call('PATCH', `/users/${v.id}`, { cookie: admin.cookie, body: { isActive: false } })).status, 200);
    assert.equal((await call('GET', '/auth/me', { cookie: fresh.cookie })).status, 401, 'deactivation ends the session');
  });

  await t.test('4. Account lockout comes from the audit trail and ends with a successful sign-in window', async () => {
    const u = await makeUser('locked', ['employee'], [ctx.jkt]);
    const row = await prisma.user.findFirstOrThrow({ where: { email: u.email } });
    await prisma.auditLog.createMany({
      data: Array.from({ length: 10 }, () => ({ tenantId: row.tenantId, userId: row.id, action: 'AUTH_LOGIN_FAILED', entity: 'User', entityId: row.id })),
    });
    const blocked = await login(u.email, u.password);
    assert.equal(blocked.status, 400, 'ten recent failures lock the account, even with the right password');
    assert.match(blocked.data.message, /too many failed attempts for this account/i);
    // an unknown email is answered like a wrong password
    assert.equal((await login(mail('nobody'), 'Whatever123!')).status, 401);
    await prisma.auditLog.deleteMany({ where: { entityId: row.id, action: 'AUTH_LOGIN_FAILED' } });
    assert.equal((await login(u.email, u.password)).status, 200, 'unlocked once the failures are gone');
  });

  await t.test('5. system-admin is held per company, not carried between companies', async () => {
    const dual = await makeUser('dual', ['employee'], [ctx.hq, ctx.jkt]);
    assert.equal((await call('POST', `/users/${dual.id}/memberships`, { cookie: admin.cookie, body: { companyId: ctx.jkt, roleCodes: ['system-admin'] } })).status, 201);
    const s = await login(dual.email, dual.password);
    assert.equal(s.status, 200);

    const inHq = await call('POST', '/auth/switch-company', { cookie: s.cookie, body: { companyId: ctx.hq } });
    assert.equal(inHq.status, 200);
    assert.equal(inHq.data.session.roles.includes('system-admin'), false, 'an ordinary employee in HQ');
    assert.equal((await call('GET', '/users', { cookie: s.cookie })).status, 403, 'no admin power in HQ');

    const inJkt = await call('POST', '/auth/switch-company', { cookie: s.cookie, body: { companyId: ctx.jkt } });
    assert.equal(inJkt.data.session.roles.includes('system-admin'), true, 'system administrator in JKT01');
    assert.equal((await call('GET', '/users', { cookie: s.cookie })).status, 200);
  });

  await t.test('6. The administrator keeps full access in a company they create', async () => {
    const code = `SEC${String(TAG).slice(-5)}`;
    const created = await call('POST', '/companies', { cookie: admin.cookie, body: { code, name: `Security Test ${code}`, currency: 'IDR', country: 'ID' } });
    if (created.status !== 201) {
      t.diagnostic(`company not created (${created.status}): ${JSON.stringify(created.data)}`);
      return;
    }
    const sw = await call('POST', '/auth/switch-company', { cookie: admin.cookie, body: { companyId: created.data.id } });
    assert.equal(sw.status, 200);
    assert.equal(sw.data.session.roles.includes('system-admin'), true, 'creator is still a system administrator there');
    assert.equal((await call('GET', '/users', { cookie: admin.cookie })).status, 200);
    await call('POST', '/auth/switch-company', { cookie: admin.cookie, body: { companyId: ctx.hq } });
  });

  await t.test('7. Quotation templates are guarded', async () => {
    assert.equal((await call('GET', '/sales/quotation-templates')).status, 401, 'no session');
    assert.equal((await call('GET', '/sales/quotation-templates', { cookie: ctx.staff.cookie })).status, 200, 'sales.read lists');
    const create = await call('POST', '/sales/quotation-templates', { cookie: ctx.staff.cookie, body: { name: `T ${TAG}`, lines: [] } });
    assert.equal(create.status, 403, 'an employee cannot create');
    assert.equal((await call('PUT', `/sales/quotation-templates/${randomUUID()}`, { cookie: ctx.staff.cookie, body: { name: 'x' } })).status, 403);
    assert.equal((await call('DELETE', `/sales/quotation-templates/${randomUUID()}`, { cookie: ctx.staff.cookie })).status, 403);
  });

  await t.test('8. Chatter and activities follow the access to the document', async () => {
    const id = randomUUID();
    // a document type the employee has no permission for, and one they do
    assert.equal((await call('GET', `/chatter/feed?documentType=JOURNAL_ENTRY&documentId=${id}`, { cookie: ctx.staff.cookie })).status, 403, 'unknown type is refused');
    assert.equal((await call('GET', `/chatter/feed?documentType=SALES_ORDER&documentId=${id}`, { cookie: ctx.staff.cookie })).status, 200, 'sales.read reads sales notes');
    const note = await call('POST', '/chatter/messages', { cookie: ctx.staff.cookie, body: { documentType: 'JOURNAL_ENTRY', documentId: id, body: 'planted' } });
    assert.equal(note.status, 403);
    const attach = await call('POST', '/chatter/attachments', { cookie: ctx.staff.cookie, body: { documentType: 'JOURNAL_ENTRY', documentId: id, fileName: 'x.txt', fileData: 'eA==' } });
    assert.equal(attach.status, 403);
    assert.equal(await prisma.chatterMessage.count({ where: { documentId: id } }), 0, 'nothing was written');

    // the administrator may use any type (activities belong to a company: act in the employee's company)
    await call('POST', '/auth/switch-company', { cookie: admin.cookie, body: { companyId: ctx.jkt } });
    const types = (await call('GET', '/activities/types', { cookie: admin.cookie })).data;
    const typeId = types[0].id;
    const mk = (documentType, n) => call('POST', '/activities', { cookie: admin.cookie, body: { documentType, documentId: randomUUID(), activityTypeId: typeId, summary: `sec-${TAG}-${n}`, dueDate: '2030-01-01', assignedToId: ctx.adminId } });
    assert.equal((await mk('JOURNAL_ENTRY', 'hidden')).status, 201);
    assert.equal((await mk('SALES_ORDER', 'visible')).status, 201);

    const list = (await call('GET', '/activities', { cookie: ctx.staff.cookie })).data;
    const mine = list.filter((a) => a.summary.startsWith(`sec-${TAG}`));
    assert.deepEqual(mine.map((a) => a.documentType), ['SALES_ORDER'], 'the employee sees only the types they may read');
    assert.equal((await call('GET', '/activities?documentType=JOURNAL_ENTRY', { cookie: ctx.staff.cookie })).status, 403);
    const summary = (await call('GET', '/activities/summary?myOnly=false', { cookie: ctx.staff.cookie })).data;
    assert.equal(Object.keys(summary.byDocumentType).includes('JOURNAL_ENTRY'), false, 'the summary leaves out foreign types');

    // activity types are configuration
    assert.equal((await call('POST', '/activities/types', { cookie: ctx.staff.cookie, body: { name: `Hack ${TAG}` } })).status, 403);
    const ok = await call('POST', '/activities/types', { cookie: admin.cookie, body: { name: `Type ${TAG}` } });
    assert.equal(ok.status, 201, 'a manager creates a type');
    assert.equal((await call('PATCH', `/activities/types/${ok.data.id}`, { cookie: ctx.staff.cookie, body: { name: 'x' } })).status, 403);
    assert.equal((await call('DELETE', `/activities/types/${ok.data.id}`, { cookie: ctx.staff.cookie })).status, 403);
    assert.equal((await call('DELETE', `/activities/types/${ok.data.id}`, { cookie: admin.cookie })).status, 200);
    await call('POST', '/auth/switch-company', { cookie: admin.cookie, body: { companyId: ctx.hq } });
  });

  await t.test('9. A disabled app stops answering its API', async () => {
    ctx.purchaseWas = true;
    assert.equal((await call('GET', '/purchase/orders', { cookie: admin.cookie })).status, 200, 'enabled');
    await prisma.moduleInstallation.updateMany({ where: { moduleId: 'purchase' }, data: { status: 'DISABLED' } });
    await prisma.moduleInstallation.updateMany({ where: { moduleId: 'sales' }, data: { status: 'DISABLED' } });
    try {
      const purchase = await call('GET', '/purchase/orders', { cookie: admin.cookie });
      assert.equal(purchase.status, 403);
      assert.match(purchase.data.message, /not installed or is disabled/i);
      assert.equal((await call('GET', '/sales/subscriptions/plans', { cookie: admin.cookie })).status, 403, 'sales subscriptions');
      assert.equal((await call('GET', '/sales/quotation-templates', { cookie: admin.cookie })).status, 403, 'quotation templates');
    } finally {
      await prisma.moduleInstallation.updateMany({ where: { moduleId: { in: ['purchase', 'sales'] } }, data: { status: 'INSTALLED' } });
    }
    assert.equal((await call('GET', '/purchase/orders', { cookie: admin.cookie })).status, 200, 'enabled again');
  });
});
