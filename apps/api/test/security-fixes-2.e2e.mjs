// Security audit round 2 (run-2 candidates C2, C3, C6, C7, C10 and run-1 leads A, H, I, J, K, L, M, N, O, P, Q, R, U, V, Z):
// permission splits, ownership of referenced ids, chatter hardening, login lockout and the ledger balance mask.
//
//   DATABASE_URL=...nusa_erp_test API_URL=http://127.0.0.1:4100/api/v1 node --test test/security-fixes-2.e2e.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, pbkdf2Sync, randomBytes, createHash } from 'node:crypto';
import { PrismaClient } from '@prisma/client';

const BASE_URL = process.env.API_URL || 'http://127.0.0.1:4100/api/v1';
if (!/_test\b|_test\?/.test(process.env.DATABASE_URL || '')) {
  throw new Error('security-fixes-2.e2e.mjs refuses to run: DATABASE_URL must point to an isolated *_test database.');
}

const prisma = new PrismaClient();
const TAG = Date.now().toString(36).slice(-5).toUpperCase();

async function api(method, path, { token, body } = {}) {
  const res = await fetch(`${BASE_URL}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const type = res.headers.get('content-type') || '';
  return { status: res.status, data: type.includes('application/json') ? await res.json() : await res.text() };
}
const ok = (r, msg) => assert.ok(r.status >= 200 && r.status < 300, `${msg}: HTTP ${r.status} ${JSON.stringify(r.data)}`);
const hashPassword = (password) => {
  const salt = randomBytes(16).toString('hex');
  return `${salt}:${pbkdf2Sync(password, salt, 100_000, 64, 'sha512').toString('hex')}`;
};

test('Security fixes round 2', async (t) => {
  const ctx = { users: [], roles: [], products: [], categories: [], contacts: [], invoices: [], activityTypes: [], salesOrders: [] };

  t.after(async () => {
    const step = async (fn) => { try { await fn(); } catch (e) { console.warn('Cleanup:', String(e.message).split('\n').pop()); } };
    await step(async () => {
      await prisma.recordActivity.deleteMany({ where: { activityTypeId: { in: ctx.activityTypes } } });
      await prisma.activityType.deleteMany({ where: { id: { in: ctx.activityTypes } } });
    });
    await step(async () => {
      await prisma.salesOrderLine.deleteMany({ where: { salesOrderId: { in: ctx.salesOrders } } });
      await prisma.salesOrder.deleteMany({ where: { id: { in: ctx.salesOrders } } });
    });
    await step(() => prisma.chatterAttachment.deleteMany({ where: { documentId: { in: ctx.docIds ?? [] } } }));
    await step(() => prisma.chatterMessage.deleteMany({ where: { documentId: { in: ctx.docIds ?? [] } } }));
    await step(async () => {
      const entries = await prisma.journalEntry.findMany({ where: { invoiceId: { in: ctx.invoices } }, select: { id: true } });
      const ids = entries.map((e) => e.id);
      // a cancelled invoice carries its entry and the reversal
      const reversals = await prisma.journalEntry.findMany({ where: { reversalOfId: { in: ids } }, select: { id: true } });
      const all = [...ids, ...reversals.map((e) => e.id)];
      await prisma.journalEntryLine.deleteMany({ where: { entryId: { in: all } } });
      await prisma.journalEntry.updateMany({ where: { id: { in: all } }, data: { reversalOfId: null } });
      await prisma.journalEntry.deleteMany({ where: { id: { in: all } } });
    });
    await step(() => prisma.documentAllocation.deleteMany({ where: { OR: [{ invoiceId: { in: ctx.invoices } }, { creditNoteId: { in: ctx.invoices } }] } }));
    await step(() => prisma.invoiceLine.deleteMany({ where: { invoiceId: { in: ctx.invoices } } }));
    await step(() => prisma.invoice.deleteMany({ where: { id: { in: ctx.invoices } } }));
    await step(() => prisma.product.deleteMany({ where: { id: { in: ctx.products } } }));
    await step(() => prisma.productCategory.deleteMany({ where: { id: { in: ctx.categories } } }));
    await step(() => prisma.contact.deleteMany({ where: { id: { in: ctx.contacts } } }));
    await step(() => prisma.auditLog.deleteMany({ where: { entityId: { in: ctx.users.map((u) => u.userId) } } }));
    await step(async () => {
      for (const u of ctx.users) {
        await prisma.session.deleteMany({ where: { userId: u.userId } });
        await prisma.membershipRole.deleteMany({ where: { membership: { userId: u.userId } } });
        await prisma.membership.deleteMany({ where: { userId: u.userId } });
        await prisma.user.deleteMany({ where: { id: u.userId } });
      }
      for (const roleId of ctx.roles) {
        await prisma.rolePermission.deleteMany({ where: { roleId } });
        await prisma.role.deleteMany({ where: { id: roleId } });
      }
    });
    await step(async () => {
      for (const companyId of ctx.newCompanies ?? []) {
        await prisma.membershipRole.deleteMany({ where: { membership: { companyId } } });
        await prisma.membership.deleteMany({ where: { companyId } });
        await prisma.company.deleteMany({ where: { id: companyId } });
      }
    });
    await prisma.$disconnect();
  });

  /** A user whose single role holds exactly these permissions, as a member of the given companies */
  const mkUser = async (label, permissionCodes, companyIds = [ctx.hq]) => {
    const perms = await prisma.permission.findMany({ where: { tenantId: ctx.tenantId, code: { in: permissionCodes } } });
    assert.equal(perms.length, permissionCodes.length, `permissions exist: ${permissionCodes.join(',')}`);
    const role = await prisma.role.create({ data: { tenantId: ctx.tenantId, code: `sf2${label}${TAG}`.toLowerCase(), name: `SF2 ${label} ${TAG}` } });
    ctx.roles.push(role.id);
    for (const p of perms) await prisma.rolePermission.create({ data: { roleId: role.id, permissionId: p.id } });
    const email = `sf2.${label}.${TAG}@contoh.test`.toLowerCase();
    const user = await prisma.user.create({ data: { tenantId: ctx.tenantId, email, fullName: `SF2 ${label} ${TAG}`, passwordHash: hashPassword('Uji12345!'), isActive: true } });
    for (const [i, companyId] of companyIds.entries()) {
      const membership = await prisma.membership.create({ data: { tenantId: ctx.tenantId, userId: user.id, companyId, isActive: true, isDefault: i === 0 } });
      await prisma.membershipRole.create({ data: { membershipId: membership.id, roleId: role.id } });
    }
    const entry = { userId: user.id, email };
    ctx.users.push(entry);
    // A session is created directly: a sign-in per user would use up the login throttle (30 per minute) of this suite and its neighbours
    const token = randomBytes(32).toString('hex');
    await prisma.session.create({ data: { tenantId: ctx.tenantId, userId: user.id, activeCompanyId: companyIds[0], tokenHash: createHash('sha256').update(token).digest('hex'), expiresAt: new Date(Date.now() + 86_400_000) } });
    entry.token = token;
    return entry;
  };

  await t.test('0. Setup', async () => {
    const login = (await api('POST', '/auth/login', { body: { email: 'admin@nusa.erp', password: 'Admin123!' } })).data;
    ctx.admin = login.token;
    ctx.tenantId = login.session.tenant.id;
    ctx.hq = login.session.activeCompany.id;
    const companies = await prisma.company.findMany({ where: { tenantId: ctx.tenantId, isActive: true } });
    ctx.other = companies.find((c) => c.id !== ctx.hq)?.id;
    assert.ok(ctx.other, 'a second company exists');
    for (const moduleId of ['products', 'inventory', 'invoicing', 'accounting', 'sales', 'purchase', 'projects', 'crm', 'manufacturing', 'pos']) {
      await prisma.moduleInstallation.upsert({ where: { tenantId_moduleId: { tenantId: ctx.tenantId, moduleId } }, create: { tenantId: ctx.tenantId, moduleId, status: 'INSTALLED', installedVersion: '1.0.0' }, update: { status: 'INSTALLED' } });
    }
    ctx.pcs = (await prisma.uom.findFirstOrThrow({ where: { tenantId: ctx.tenantId, symbol: 'pcs' } })).id;
    ctx.docIds = [randomUUID()];
  });

  await t.test('C7 + C6. products.update cannot archive; a valuation mode change needs inventory.manage', async () => {
    const cat = await prisma.productCategory.create({ data: { tenantId: ctx.tenantId, companyId: ctx.hq, name: `Kategori SF2 ${TAG}`, valuationMode: 'AUTOMATED' } });
    ctx.categories.push(cat.id);
    const product = await prisma.product.create({ data: { tenantId: ctx.tenantId, companyId: ctx.hq, name: `Barang SF2 ${TAG}`, internalReference: `SF2-${TAG}`, productType: 'GOODS', baseUomId: ctx.pcs, salePrice: 1000, purchasePrice: 500 } });
    ctx.products.push(product.id);

    const editor = await mkUser('prodedit', ['products.read', 'products.update', 'products.categories.manage']);
    const archive = await api('PATCH', `/products/${product.id}`, { token: editor.token, body: { isActive: false } });
    assert.equal(archive.status, 400, 'isActive is not an edit field any more');
    assert.equal((await prisma.product.findUniqueOrThrow({ where: { id: product.id } })).isActive, true, 'the product stays active');

    const mode = await api('PATCH', `/product-categories/${cat.id}`, { token: editor.token, body: { valuationMode: 'MANUAL' } });
    assert.equal(mode.status, 403, 'valuation mode needs inventory.manage');
    assert.equal((await prisma.productCategory.findUniqueOrThrow({ where: { id: cat.id } })).valuationMode, 'AUTOMATED');
    ok(await api('PATCH', `/product-categories/${cat.id}`, { token: ctx.admin, body: { valuationMode: 'MANUAL' } }), 'a stock manager may');
    assert.equal((await api('PATCH', `/product-categories/${cat.id}`, { token: editor.token, body: { name: `Kategori SF2 ${TAG} b` } })).status, 200, 'other category edits stay allowed');
  });

  await t.test('A. users.manage is confined to the companies the actor administers', async () => {
    const boss = await mkUser('boss', ['users.read', 'users.manage'], [ctx.other]);
    const victim = await mkUser('victim', ['users.read'], [ctx.hq]);
    const pull = await api('POST', `/users/${boss.userId}/memberships`, { token: boss.token, body: { companyId: ctx.hq, roleCodes: [] } });
    assert.equal(pull.status, 403, 'cannot join an unadministered company');
    const reset = await api('PATCH', `/users/${victim.userId}`, { token: boss.token, body: { password: 'Baru12345!' } });
    assert.equal(reset.status, 403, 'cannot reset the password of a user of another company');
    const create = await api('POST', '/users', { token: boss.token, body: { email: `x.${TAG}@contoh.test`.toLowerCase(), fullName: 'XX', password: 'Uji12345!', companyIds: [ctx.hq], roleCodes: ['employee'] } });
    assert.equal(create.status, 403, 'cannot create a user into an unadministered company');
    const own = await api('PATCH', `/users/${boss.userId}`, { token: boss.token, body: { fullName: `SF2 boss ${TAG} renamed` } });
    ok(own, 'may edit self');
  });

  await t.test('K, L, M, N. chatter: data URI only, no forged tracking, own uploads only, bounded feed', async () => {
    const docId = ctx.docIds[0];
    const reader = await mkUser('chat', ['sales.read']);
    const other = await mkUser('chat2', ['sales.read']);
    const feedUrl = `/chatter/feed?documentType=SALES_ORDER&documentId=${docId}`;
    const post = (token, path, body) => api('POST', path, { token, body });

    const bad = await post(reader.token, '/chatter/attachments', { documentType: 'SALES_ORDER', documentId: docId, fileName: 'x.html', mimeType: 'text/html', fileData: "javascript:document.title='x'" });
    assert.equal(bad.status, 400, 'a javascript: URI is not stored');
    const http = await post(reader.token, '/chatter/attachments', { documentType: 'SALES_ORDER', documentId: docId, fileName: 'x.pdf', fileData: 'https://example.test/x.pdf' });
    assert.equal(http.status, 400, 'a URL is not stored');
    const good = await post(reader.token, '/chatter/attachments', { documentType: 'SALES_ORDER', documentId: docId, fileName: 'x.pdf', mimeType: 'application/pdf', fileSize: 1, fileData: 'data:application/pdf;base64,JVBERi0xLjQK' });
    ok(good, 'a data URI is');

    const forged = await post(reader.token, '/chatter/messages', { documentType: 'SALES_ORDER', documentId: docId, body: 'forged', messageType: 'TRACKING', trackingData: [{ field: 'x', oldValue: 'a', newValue: 'b' }] });
    ok(forged, 'the note itself is accepted');
    assert.equal(forged.data.messageType, 'NOTE', 'a client cannot write a TRACKING row');
    assert.equal(forged.data.trackingData, null);
    const stored = await prisma.chatterMessage.findUniqueOrThrow({ where: { id: forged.data.id } });
    assert.equal(stored.messageType, 'NOTE');
    assert.equal(stored.trackingData, null);

    // M: ids that do not belong to this document
    const foreignMsg = await post(reader.token, '/chatter/attachments', { documentType: 'SALES_ORDER', documentId: randomUUID(), messageId: forged.data.id, fileName: 'y.pdf', fileData: 'data:application/pdf;base64,JVBERi0xLjQK' });
    assert.equal(foreignMsg.status, 400, 'a message of another document cannot take the file');
    const stealing = await post(reader.token, '/chatter/messages', { documentType: 'SALES_ORDER', documentId: randomUUID(), body: 'steal', attachmentIds: [good.data.id] });
    assert.equal(stealing.status, 400, 'a file of another document cannot be linked');

    // L: only the uploader (or an administrator) removes a file
    assert.equal((await api('DELETE', `/chatter/attachments/${good.data.id}`, { token: other.token })).status, 403, 'a mere reader cannot delete');
    // N: the feed lists the metadata only
    const feed = await api('GET', feedUrl, { token: other.token });
    ok(feed, 'feed');
    assert.ok(feed.data.attachments.length >= 1);
    assert.ok(feed.data.attachments.every((a) => !('fileData' in a)), 'no file contents in the feed');
    ok(await api('DELETE', `/chatter/attachments/${good.data.id}`, { token: reader.token }), 'the uploader deletes');
  });

  await t.test('R. the ledger balance of an account needs accounting.read', async () => {
    const reader = await mkUser('invread', ['invoicing.read']);
    const accounts = await api('GET', '/invoicing/accounts', { token: reader.token });
    ok(accounts, 'accounts');
    assert.ok(accounts.data.length > 0);
    assert.ok(accounts.data.every((a) => a.balance === null), 'no balance for an invoicing-only reader');
    const full = await api('GET', '/invoicing/accounts', { token: ctx.admin });
    assert.ok(full.data.some((a) => typeof a.balance === 'string'), 'the administrator still sees balances');
  });

  await t.test('Z. unlock is for sales managers', async () => {
    const editor = await mkUser('saleseditor', ['sales.read', 'sales.update']);
    const unlock = await api('POST', `/sales/orders/${randomUUID()}/unlock`, { token: editor.token });
    assert.equal(unlock.status, 403, 'sales.update alone cannot unlock');
  });

  await t.test('Q. bulk approve needs purchase.approve, not purchase.manage', async () => {
    const manager = await mkUser('buymanage', ['purchase.read', 'purchase.manage']);
    const res = await api('POST', '/purchase/orders/bulk/approve', { token: manager.token, body: { ids: [randomUUID()] } });
    assert.equal(res.status, 403, 'manage does not imply approve');
  });

  await t.test('I, J. referenced ids must belong to the company', async () => {
    const customer = await prisma.contact.create({ data: { tenantId: ctx.tenantId, companyId: ctx.hq, name: `Pelanggan SF2 ${TAG}`, isCustomer: true } });
    ctx.contacts.push(customer.id);
    const term = await api('POST', '/invoicing/invoices', { token: ctx.admin, body: { documentType: 'CUSTOMER_INVOICE', partnerId: customer.id, paymentTermId: randomUUID(), lines: [{ description: 'Jasa', quantity: 1, unitPrice: 100 }] } });
    assert.equal(term.status, 400, 'an unknown payment term is refused');
    const order = await api('POST', '/sales/orders', { token: ctx.admin, body: { customerId: customer.id, templateId: randomUUID(), lines: [{ productId: ctx.products[0], quantity: 1, unitPrice: 100 }] } });
    assert.ok([400, 404].includes(order.status), `an unknown quotation template is refused (got ${order.status})`);
    const plan = await api('POST', '/sales/orders', { token: ctx.admin, body: { customerId: customer.id, subscriptionPlanId: randomUUID(), lines: [{ productId: ctx.products[0], quantity: 1, unitPrice: 100 }] } });
    assert.ok([400, 404].includes(plan.status), `an unknown subscription plan is refused (got ${plan.status})`);
  });

  await t.test('O, P. login lockout counts per source address first, and is checked under a lock', async () => {
    // The API sees the test client as ::ffff:127.0.0.1. Failures are seeded in the audit trail (the lock reads exactly that).
    const seed = (n, ip, userId) => prisma.auditLog.createMany({
      data: Array.from({ length: n }, () => ({ tenantId: ctx.tenantId, userId, action: 'AUTH_LOGIN_FAILED', entity: 'User', entityId: userId, ipAddress: ip })),
    });
    const strangerTarget = await mkUser('lockedA', ['users.read']);
    await seed(12, '203.0.113.9', strangerTarget.userId);
    const unaffected = await api('POST', '/auth/login', { body: { email: strangerTarget.email, password: 'Uji12345!' } });
    ok(unaffected, 'twelve failures from a stranger do not lock the owner out');

    const hammered = await mkUser('lockedB', ['users.read']);
    await seed(10, '::ffff:127.0.0.1', hammered.userId);
    const locked = await api('POST', '/auth/login', { body: { email: hammered.email, password: 'Uji12345!' } });
    assert.equal(locked.status, 400, 'ten failures from this address lock it, even with the right password');

    const distributed = await mkUser('lockedC', ['users.read']);
    await seed(50, '203.0.113.10', distributed.userId);
    const wide = await api('POST', '/auth/login', { body: { email: distributed.email, password: 'Uji12345!' } });
    assert.equal(wide.status, 400, 'fifty failures from anywhere lock the account');
  });

  await t.test('C1. a deactivated company is out of reach for its members', async () => {
    const code = `S${TAG}`.slice(0, 6);
    const created = await api('POST', '/companies', { token: ctx.admin, body: { code, name: `Perusahaan SF2 ${TAG}`, currency: 'IDR', country: 'ID' } });
    ok(created, 'company');
    ctx.newCompanies = [created.data.id];
    const member = await mkUser('lonely', ['users.read'], [created.data.id]);
    ok(await api('GET', '/auth/me', { token: member.token }), 'a member of an active company is in');
    ok(await api('PATCH', `/companies/${created.data.id}`, { token: ctx.admin, body: { isActive: false } }), 'deactivate');
    const me = await api('GET', '/auth/me', { token: member.token });
    assert.ok([401, 403].includes(me.status), `the session of a deactivated company is refused (got ${me.status})`);
    const again = await api('POST', '/auth/login', { body: { email: member.email, password: 'Uji12345!' } });
    assert.equal(again.status, 401, 'and so is a new sign-in');
  });

  await t.test('C9. approving a bill matching exception is its own permission', async () => {
    const clerk = await mkUser('reconciler', ['accounting.read', 'accounting.reconcile']);
    const denied = await api('POST', '/accounting/matching/approvals', { token: clerk.token, body: { invoiceLineId: randomUUID(), reason: 'harga naik disetujui' } });
    assert.equal(denied.status, 403, 'bank reconciliation does not approve matching exceptions');
    const approver = await mkUser('approver', ['accounting.read', 'accounting.matching.approve']);
    const passed = await api('POST', '/accounting/matching/approvals', { token: approver.token, body: { invoiceLineId: randomUUID(), reason: 'harga naik disetujui' } });
    assert.notEqual(passed.status, 403, 'the approver reaches the service (the line does not exist)');
  });

  await t.test('R2, V3. a password or the active flag is global: every company of the user has to be administered; the list is scoped', async () => {
    const boss = await mkUser('bossA', ['users.read', 'users.manage'], [ctx.hq]);
    const shared = await mkUser('shared', ['users.read', 'users.manage'], [ctx.hq, ctx.other]);
    const plain = await mkUser('plainA', ['users.read'], [ctx.hq]);
    const elsewhere = await mkUser('elsewhere', ['users.read'], [ctx.other]);
    const takeover = await api('PATCH', `/users/${shared.userId}`, { token: boss.token, body: { password: 'Baru12345!' } });
    assert.equal(takeover.status, 403, 'a user who also works in a company the actor does not administer cannot be taken over');
    assert.equal((await api('PATCH', `/users/${shared.userId}`, { token: boss.token, body: { isActive: false } })).status, 403, 'nor deactivated');
    assert.equal((await api('PATCH', `/users/${shared.userId}`, { token: boss.token, body: { fullName: `SF2 shared ${TAG} renamed` } })).status, 200, 'a name is not global');
    ok(await api('PATCH', `/users/${plain.userId}`, { token: boss.token, body: { password: 'Baru12345!' } }), 'a user of the administered company only');
    // the directory shows the people of the actor's own companies, with the memberships in those companies
    const list = await api('GET', '/users', { token: boss.token });
    ok(list, 'users');
    const ids = list.data.map((u) => u.id);
    assert.ok(ids.includes(plain.userId) && ids.includes(shared.userId), 'colleagues are listed');
    assert.ok(!ids.includes(elsewhere.userId), 'someone who only works elsewhere is not');
    const sharedRow = list.data.find((u) => u.id === shared.userId);
    assert.ok(sharedRow.memberships.every((m) => m.companyId === ctx.hq), 'only the memberships in the actor companies');
    assert.equal((await api('GET', `/users/${elsewhere.userId}`, { token: boss.token })).status, 404, 'and one by id');
    const full = await api('GET', '/users', { token: ctx.admin });
    assert.ok(full.data.map((u) => u.id).includes(elsewhere.userId), 'the system administrator sees everyone');
  });

  await t.test('R3. leaving or entering a category changes the valuation mode too', async () => {
    const auto = await prisma.productCategory.create({ data: { tenantId: ctx.tenantId, companyId: ctx.hq, name: `Kat Auto ${TAG}`, valuationMode: 'AUTOMATED' } });
    const manual = await prisma.productCategory.create({ data: { tenantId: ctx.tenantId, companyId: ctx.hq, name: `Kat Manual ${TAG}`, valuationMode: 'MANUAL' } });
    ctx.categories.push(auto.id, manual.id);
    const product = await prisma.product.create({ data: { tenantId: ctx.tenantId, companyId: ctx.hq, name: `Barang Kategori ${TAG}`, internalReference: `SF2K-${TAG}`, productType: 'GOODS', baseUomId: ctx.pcs, salePrice: 1000, purchasePrice: 500 } });
    ctx.products.push(product.id);
    const editor = await mkUser('catmover', ['products.read', 'products.update']);
    const to = (categoryId, token = editor.token) => api('PATCH', `/products/${product.id}`, { token, body: { categoryId } });
    ok(await to(auto.id), 'none to an automated category is the same mode');
    assert.equal((await to(manual.id)).status, 403, 'automated to manual needs inventory.manage');
    ok(await to(null), 'automated to none is the same mode');
    assert.equal((await to(manual.id)).status, 403, 'none to manual is automated to manual: the same rule');
    ok(await to(manual.id, ctx.admin), 'a stock manager may');
    assert.equal((await to(null)).status, 403, 'and manual back to none is refused too');
  });

  await t.test('A2. an activity type that is in use is not deleted', async () => {
    const type = await api('POST', '/activities/types', { token: ctx.admin, body: { name: `Tipe SF2 ${TAG}` } });
    ok(type, 'type');
    ctx.activityTypes.push(type.data.id);
    const activity = await api('POST', '/activities', { token: ctx.admin, body: { documentType: 'SALES_ORDER', documentId: ctx.docIds[0], activityTypeId: type.data.id, summary: 'Telepon pelanggan', dueDate: '2031-01-01' } });
    ok(activity, 'activity');
    const del = await api('DELETE', `/activities/types/${type.data.id}`, { token: ctx.admin });
    assert.equal(del.status, 409, 'the type is used');
    assert.equal(await prisma.recordActivity.count({ where: { activityTypeId: type.data.id } }), 1, 'the activity is still there');
  });

  await t.test('V4, K3. modules are for a system administrator; the CRM forecast is a report', async () => {
    const companyAdmin = await mkUser('modadmin', ['modules.read', 'modules.manage']);
    assert.equal((await api('POST', '/modules/pos/disable', { token: companyAdmin.token })).status, 403, 'modules.manage of one company cannot switch a module off for the tenant');
    assert.equal((await api('POST', '/modules/pos/install', { token: companyAdmin.token })).status, 403);
    const seller = await mkUser('crmreader', ['crm.read']);
    assert.equal((await api('GET', '/crm/reports/forecast', { token: seller.token })).status, 403, 'the forecast needs crm.reports.read');
    assert.equal((await api('GET', '/crm/dashboard', { token: seller.token })).status, 200, 'the overview stays on crm.read');
    const analyst = await mkUser('crmreport', ['crm.read', 'crm.reports.read']);
    assert.equal((await api('GET', '/crm/reports/forecast', { token: analyst.token })).status, 200);
  });

  await t.test('M6, K5. list limits and typed-in minutes are bounded', async () => {
    assert.equal((await api('GET', '/sales/subscriptions?limit=100000', { token: ctx.admin })).status, 400, 'subscriptions limit');
    assert.equal((await api('GET', '/inventory/scraps?limit=100000', { token: ctx.admin })).status, 400, 'scrap limit');
    ok(await api('GET', '/sales/customers?limit=100000&hasOrdersOnly=false', { token: ctx.admin }), 'customers are clamped, not refused');
    const minutes = await api('POST', `/manufacturing/productions/${randomUUID()}/work-orders/${randomUUID()}/finish`, { token: ctx.admin, body: { version: 1, actualMinutes: 5_000_000 } });
    assert.equal(minutes.status, 400, 'actualMinutes above 31 days');
  });

  await t.test('S1. sales.manage alone does not write the POS promotions, and a percentage is at most 100', async () => {
    const manager = await mkUser('salesmgr', ['sales.read', 'sales.manage']);
    const body = { name: `Promo SF2 ${TAG}`, programType: 'PROMOTION', rewardType: 'PERCENT', rewardValue: 100000, minPurchase: 0 };
    assert.equal((await api('POST', '/sales/loyalty-programs', { token: manager.token, body })).status, 403, 'needs pos.config.manage too');
    const both = await mkUser('salesmgrpos', ['sales.read', 'sales.manage', 'pos.config.manage']);
    assert.equal((await api('POST', '/sales/loyalty-programs', { token: both.token, body })).status, 400, 'a 100000 percent reward is refused');
  });

  await t.test('V6. set-to-quotation does not reopen a locked order', async () => {
    const customer = await prisma.contact.create({ data: { tenantId: ctx.tenantId, companyId: ctx.hq, name: `Pelanggan Kunci ${TAG}`, isCustomer: true } });
    ctx.contacts.push(customer.id);
    const service = await prisma.product.create({ data: { tenantId: ctx.tenantId, companyId: ctx.hq, name: `Jasa Kunci ${TAG}`, internalReference: `SF2J-${TAG}`, productType: 'SERVICE', baseUomId: ctx.pcs, salePrice: 100, purchasePrice: 0 } });
    ctx.products.push(service.id);
    const order = await api('POST', '/sales/orders', { token: ctx.admin, body: { customerId: customer.id, lines: [{ productId: service.id, quantity: 1, uomId: ctx.pcs, unitPrice: 100 }] } });
    ok(order, 'order');
    ctx.salesOrders.push(order.data.id);
    ok(await api('POST', `/sales/orders/${order.data.id}/confirm`, { token: ctx.admin }), 'confirm');
    ok(await api('POST', `/sales/orders/${order.data.id}/lock`, { token: ctx.admin }), 'lock');
    const clerk = await mkUser('quotereset', ['sales.read', 'sales.update', 'sales.cancel']);
    const refused = await api('POST', `/sales/orders/${order.data.id}/set-to-quotation`, { token: clerk.token });
    assert.equal(refused.status, 400, 'a locked order is not set back to quotation');
    assert.match(JSON.stringify(refused.data), /locked/i);
    const still = await prisma.salesOrder.findUniqueOrThrow({ where: { id: order.data.id } });
    assert.equal(still.status, 'CONFIRMED');
    assert.equal(still.isLocked, true, 'the lock is still there');
    ok(await api('POST', `/sales/orders/${order.data.id}/unlock`, { token: ctx.admin }), 'a sales manager unlocks');
    ok(await api('POST', `/sales/orders/${order.data.id}/set-to-quotation`, { token: clerk.token }), 'then the clerk may');
    assert.equal((await prisma.salesOrder.findUniqueOrThrow({ where: { id: order.data.id } })).status, 'DRAFT');
  });

  await t.test('Hardening. ids are UUIDs, arrays and files are bounded, a correlation id is a short token', async () => {
    // a malformed id is a 400 at the door, not a database error
    assert.equal((await api('GET', '/sales/orders/not-a-uuid', { token: ctx.admin })).status, 400);
    assert.equal((await api('GET', '/purchase/orders/not-a-uuid', { token: ctx.admin })).status, 400);
    assert.equal((await api('GET', '/users/not-a-uuid', { token: ctx.admin })).status, 400);
    // an array of lines is bounded
    const many = Array.from({ length: 501 }, () => ({ description: 'x', quantity: 1, unitPrice: 1 }));
    const invoice = await api('POST', '/invoicing/invoices', { token: ctx.admin, body: { documentType: 'CUSTOMER_INVOICE', partnerId: randomUUID(), lines: many } });
    assert.equal(invoice.status, 400, 'more than 500 invoice lines');
    assert.match(JSON.stringify(invoice.data), /lines must contain no more than 500/i);
    // a statement file is bounded in size and in lines
    const journals = await api('GET', '/accounting/journals', { token: ctx.admin });
    ok(journals, 'journals');
    const bank = (journals.data.items ?? journals.data).find((j) => j.type === 'BANK');
    assert.ok(bank, 'a bank journal exists');
    const header = 'Date,Description,Amount\n';
    const rows = (n) => Array.from({ length: n }, (_, i) => `2030-01-${String((i % 27) + 1).padStart(2, '0')},Baris ${i},${100 + i}`).join('\n');
    const tooLarge = await api('POST', '/accounting/bank/import-csv', { token: ctx.admin, body: { journalId: bank.id, csvText: header + 'x'.repeat(95_000), dryRun: true } });
    assert.equal(tooLarge.status, 400, 'a file over 90,000 characters');
    // the sign-in answer carries the session token outside production only (here the API runs as NODE_ENV=test)
    const noToken = await fetch(`${BASE_URL}/health`, { headers: { 'x-correlation-id': 'a'.repeat(300) } });
    const echoed = noToken.headers.get('x-correlation-id');
    assert.ok(echoed && echoed.length <= 64, 'a 300-character correlation id is replaced');
    const kept = await fetch(`${BASE_URL}/health`, { headers: { 'x-correlation-id': 'req-123.abc' } });
    assert.equal(kept.headers.get('x-correlation-id'), 'req-123.abc', 'a short token is kept');
  });

  await t.test('C3. an invoice with a recorded NSFP is not cancelled', async () => {
    // Source check at the unit level is covered by the e-Faktur suite; here the guard message is asserted on a posted PPN-less invoice
    const customer = await prisma.contact.create({ data: { tenantId: ctx.tenantId, companyId: ctx.hq, name: `Pelanggan NSFP ${TAG}`, isCustomer: true } });
    ctx.contacts.push(customer.id);
    const draft = await api('POST', '/invoicing/invoices', { token: ctx.admin, body: { documentType: 'CUSTOMER_INVOICE', partnerId: customer.id, lines: [{ description: 'Jasa', quantity: 1, unitPrice: 100 }] } });
    ok(draft, 'draft');
    ctx.invoices.push(draft.data.id);
    const posted = await api('POST', `/invoicing/invoices/${draft.data.id}/post`, { token: ctx.admin, body: { version: draft.data.version } });
    ok(posted, 'post');
    await prisma.invoice.update({ where: { id: draft.data.id }, data: { taxInvoiceNumber: `01${Date.now()}`.padEnd(17, '0').slice(0, 17) } });
    const current = (await api('GET', `/invoicing/invoices/${draft.data.id}`, { token: ctx.admin })).data;
    const cancel = await api('POST', `/invoicing/invoices/${draft.data.id}/cancel`, { token: ctx.admin, body: { version: current.version, reason: 'uji' } });
    assert.equal(cancel.status, 400, 'a recorded NSFP blocks the cancel');
    assert.match(JSON.stringify(cancel.data), /e-Faktur/);
    await prisma.invoice.update({ where: { id: draft.data.id }, data: { taxInvoiceNumber: null } });
  });

  await t.test('Z12/Z13. A role change commits together with its audit row (and keeps the old roles); a failed audit insert rolls it back', async () => {
    const target = await mkUser('z12', ['products.read']);
    const roleCodes = async () => (await prisma.membershipRole.findMany({ where: { membership: { userId: target.userId, companyId: ctx.hq } }, select: { role: { select: { code: true } } } })).map((r) => r.role.code).sort();
    const own = `sf2z12${TAG}`.toLowerCase();
    assert.deepEqual(await roleCodes(), [own]);
    // the audit insert is made to fail for this user: the role change must not commit without its trace
    await prisma.$executeRawUnsafe(`CREATE OR REPLACE FUNCTION z12_block_audit() RETURNS trigger AS $$ BEGIN IF NEW.action = 'ROLE_ASSIGNED' AND NEW."entityId" = '${target.userId}' THEN RAISE EXCEPTION 'audit blocked (test)'; END IF; RETURN NEW; END; $$ LANGUAGE plpgsql`);
    await prisma.$executeRawUnsafe('CREATE TRIGGER z12_block BEFORE INSERT ON core_audit_logs FOR EACH ROW EXECUTE FUNCTION z12_block_audit()');
    try {
      const blocked = await api('POST', `/users/${target.userId}/memberships`, { token: ctx.admin, body: { companyId: ctx.hq, roleCodes: ['employee'] } });
      assert.ok(blocked.status >= 400, `the change fails with its trace (got ${blocked.status})`);
      assert.deepEqual(await roleCodes(), [own], 'and the roles are unchanged');
    } finally {
      await prisma.$executeRawUnsafe('DROP TRIGGER IF EXISTS z12_block ON core_audit_logs');
      await prisma.$executeRawUnsafe('DROP FUNCTION IF EXISTS z12_block_audit()');
    }
    ok(await api('POST', `/users/${target.userId}/memberships`, { token: ctx.admin, body: { companyId: ctx.hq, roleCodes: ['employee'] } }), 'the change goes through once the audit works');
    assert.deepEqual(await roleCodes(), ['employee']);
    const row = await prisma.auditLog.findFirstOrThrow({ where: { tenantId: ctx.tenantId, action: 'ROLE_ASSIGNED', entityId: target.userId }, orderBy: { timestamp: 'desc' } });
    assert.deepEqual(row.payload.roleCodes, ['employee']);
    assert.deepEqual(row.payload.previousRoleCodes, [own], 'the roles that were taken away are kept');
  });

  await t.test('Z13. A change of the company tax identity keeps the old and the new value', async () => {
    const hq = await prisma.company.findUniqueOrThrow({ where: { id: ctx.hq } });
    const next = hq.npwp === '0098765432109000' ? '0012345678901000' : '0098765432109000';
    try {
      ok(await api('PATCH', `/companies/${ctx.hq}`, { token: ctx.admin, body: { npwp: next } }), 'change the NPWP');
      const row = await prisma.auditLog.findFirstOrThrow({ where: { tenantId: ctx.tenantId, action: 'COMPANY_UPDATED', entityId: ctx.hq }, orderBy: { timestamp: 'desc' } });
      assert.equal(row.payload.after.npwp, next, 'the new NPWP is in the trail');
      assert.equal(row.payload.before.npwp, hq.npwp ?? null, 'and the one it replaced');
    } finally {
      await prisma.company.update({ where: { id: ctx.hq }, data: { npwp: hq.npwp, nitku: hq.nitku, isPkp: hq.isPkp } });
    }
  });
});
