// CRM > Sales pages: GET /crm/customers (contacts used by CRM records) and the fromOpportunity filter of the sales lists.
//
//   DATABASE_URL=...nusa_erp_test API_URL=http://127.0.0.1:4100/api/v1 node --test test/crm-customers-quotations.e2e.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { PrismaClient } from '@prisma/client';

const BASE_URL = process.env.API_URL || 'http://127.0.0.1:4100/api/v1';
if (!/_test\b|_test\?/.test(process.env.DATABASE_URL || '')) {
  throw new Error('crm-customers-quotations.e2e.mjs refuses to run: DATABASE_URL must point to an isolated *_test database.');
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

test('CRM customers and opportunity quotations', async (t) => {
  const ctx = { contacts: [], records: [], orders: [] };
  const A = () => ({ token: ctx.admin });
  const customers = (qs = '', token = ctx.admin) => api('GET', `/crm/customers?search=${TAG}${qs}`, { token });

  t.after(async () => {
    try {
      // Confirming an order creates its delivery with lines, reservations and (valued stock) journal entries
      const ops = await prisma.stockOperation.findMany({ where: { salesOrderId: { in: ctx.orders } }, select: { id: true, journalEntryId: true } });
      const opIds = ops.map((o) => o.id);
      const entryIds = ops.map((o) => o.journalEntryId).filter(Boolean);
      await prisma.stockReservation.deleteMany({ where: { operationLine: { operationId: { in: opIds } } } });
      await prisma.stockValuationLayer.deleteMany({ where: { operationId: { in: opIds } } });
      await prisma.stockMovement.deleteMany({ where: { operationId: { in: opIds } } });
      await prisma.stockOperationLine.deleteMany({ where: { operationId: { in: opIds } } });
      await prisma.stockOperation.updateMany({ where: { id: { in: opIds } }, data: { journalEntryId: null, backorderOfId: null, chainedPredecessorId: null } });
      await prisma.stockOperation.deleteMany({ where: { id: { in: opIds } } });
      await prisma.journalEntryLine.deleteMany({ where: { entryId: { in: entryIds } } });
      await prisma.journalEntry.deleteMany({ where: { id: { in: entryIds } } });
      await prisma.salesOrderLine.deleteMany({ where: { salesOrderId: { in: ctx.orders } } });
      await prisma.salesOrder.deleteMany({ where: { id: { in: ctx.orders } } });
      await prisma.crmRecord.deleteMany({ where: { id: { in: ctx.records } } });
      if (ctx.product) await prisma.product.deleteMany({ where: { id: ctx.product } });
      await prisma.contact.deleteMany({ where: { id: { in: ctx.contacts } } });
      if (ctx.noPermUser) {
        await prisma.membershipRole.deleteMany({ where: { roleId: ctx.noPermRole } });
        await prisma.membership.deleteMany({ where: { userId: ctx.noPermUser } });
        await prisma.user.deleteMany({ where: { id: ctx.noPermUser } });
        await prisma.role.deleteMany({ where: { id: ctx.noPermRole } });
      }
      if (ctx.foreignTenant) await prisma.tenant.deleteMany({ where: { id: ctx.foreignTenant } });
    } catch (e) {
      console.warn('Cleanup error:', e);
    }
    await prisma.$disconnect();
  });

  await t.test('0. Setup: logins, modules, contacts, records and documents', async () => {
    const login = (await api('POST', '/auth/login', { body: { email: 'admin@nusa.erp', password: 'Admin123!' } })).data;
    ctx.admin = login.token;
    ctx.tenantId = login.session.tenant.id;
    ctx.hq = login.session.activeCompany.id;
    const staffLogin = (await api('POST', '/auth/login', { body: { email: 'staff@nusa.erp', password: 'Staff123!' } })).data;
    ctx.staff = staffLogin.token;
    ctx.jkt = staffLogin.session.activeCompany.id;
    assert.notEqual(ctx.hq, ctx.jkt);
    for (const moduleId of ['contacts', 'crm', 'products', 'sales']) {
      await prisma.moduleInstallation.upsert({
        where: { tenantId_moduleId: { tenantId: ctx.tenantId, moduleId } },
        create: { tenantId: ctx.tenantId, moduleId, status: 'INSTALLED', installedVersion: '1.0.0' },
        update: { status: 'INSTALLED' },
      });
    }

    const mk = async (body) => {
      const r = await api('POST', '/contacts', { ...A(), body });
      ok(r, `contact ${body.name}`);
      ctx.contacts.push(r.data.id);
      return r.data.id;
    };
    ctx.alfa = await mk({ type: 'COMPANY', name: `PT Alfa ${TAG}`, isCustomer: true, email: `alfa${TAG.toLowerCase()}@contoh.test`, phone: '0211110000', address: { label: 'Kantor', street: 'Jl. Alfa 1', city: 'Bandung' } });
    ctx.budi = await mk({ type: 'PERSON', name: `Budi ${TAG}`, isCustomer: true, email: `budi${TAG.toLowerCase()}@contoh.test` });
    ctx.unused = await mk({ type: 'PERSON', name: `Tanpa CRM ${TAG}`, isCustomer: true });

    const rec = async (path, body) => {
      const r = await api('POST', path, { ...A(), body });
      ok(r, `${path} ${body.title}`);
      ctx.records.push(r.data.id);
      return r.data;
    };
    ctx.opp1 = await rec('/crm/opportunities', { title: `Alfa 1 ${TAG}`, contactId: ctx.alfa, expectedRevenue: 1000, probability: 50 });
    ctx.opp2 = await rec('/crm/opportunities', { title: `Alfa 2 ${TAG}`, contactId: ctx.alfa, expectedRevenue: 500, probability: 50 });
    // The lead API takes no contact; a lead gets one when it is converted, so it is written directly
    ctx.lead = await prisma.crmRecord.create({ data: { tenantId: ctx.tenantId, companyId: ctx.hq, recordType: 'LEAD', title: `Alfa lead ${TAG}`, contactId: ctx.alfa } });
    ctx.records.push(ctx.lead.id);
    ctx.opp3 = await rec('/crm/opportunities', { title: `Budi 1 ${TAG}`, contactId: ctx.budi, expectedRevenue: 300, probability: 50 });
    ok(await api('POST', `/crm/opportunities/${ctx.opp2.id}/won`, A()), 'mark the second opportunity won');

    // Foreign rows: another company of this tenant, and another tenant altogether
    const jktContact = await prisma.contact.create({ data: { tenantId: ctx.tenantId, companyId: ctx.jkt, type: 'COMPANY', name: `PT Cabang ${TAG}`, isCustomer: true } });
    ctx.contacts.push(jktContact.id);
    const jktRec = await prisma.crmRecord.create({ data: { tenantId: ctx.tenantId, companyId: ctx.jkt, recordType: 'OPPORTUNITY', title: `Cabang ${TAG}`, contactId: jktContact.id } });
    ctx.records.push(jktRec.id);
    const tenant = await prisma.tenant.create({ data: { slug: `other-${TAG.toLowerCase()}`, name: `Other ${TAG}` } });
    ctx.foreignTenant = tenant.id;
    const company = await prisma.company.create({ data: { tenantId: tenant.id, code: `O${TAG}`, name: `Other ${TAG}` } });
    const foreign = await prisma.contact.create({ data: { tenantId: tenant.id, companyId: company.id, type: 'COMPANY', name: `PT Asing ${TAG}` } });
    await prisma.crmRecord.create({ data: { tenantId: tenant.id, companyId: company.id, recordType: 'OPPORTUNITY', title: `Asing ${TAG}`, contactId: foreign.id } });

    // Sales documents: one from opportunity 1, one plain
    const pcs = (await prisma.uom.findFirstOrThrow({ where: { tenantId: ctx.tenantId, symbol: 'pcs' } })).id;
    const product = await prisma.product.create({ data: { tenantId: ctx.tenantId, companyId: ctx.hq, name: `Barang CCQ ${TAG}`, internalReference: `CCQ-${TAG}`, productType: 'GOODS', baseUomId: pcs, salePrice: 1000, purchasePrice: 500 } });
    ctx.product = product.id;
    const line = { productId: product.id, quantity: 1, uomId: pcs, unitPrice: 1000 };
    const fromOpp = await api('POST', '/sales/orders', { ...A(), body: { customerId: ctx.alfa, opportunityId: ctx.opp1.id, lines: [line] } });
    ok(fromOpp, 'quotation from the opportunity');
    ctx.orders.push(fromOpp.data.id);
    ctx.qOpp = fromOpp.data;
    const plain = await api('POST', '/sales/orders', { ...A(), body: { customerId: ctx.alfa, lines: [line] } });
    ok(plain, 'plain quotation');
    ctx.orders.push(plain.data.id);
    ctx.qPlain = plain.data;
  });

  await t.test('1. fromOpportunity=true keeps only the quotations that came from an opportunity', async () => {
    const all = await api('GET', `/sales/quotations?customerId=${ctx.alfa}&limit=100`, A());
    ok(all, 'all quotations');
    const allIds = all.data.data.map((d) => d.id);
    assert.ok(allIds.includes(ctx.qOpp.id) && allIds.includes(ctx.qPlain.id), 'without the filter both are listed');

    const only = await api('GET', `/sales/quotations?customerId=${ctx.alfa}&fromOpportunity=true&limit=100`, A());
    ok(only, 'fromOpportunity=true');
    const ids = only.data.data.map((d) => d.id);
    assert.ok(ids.includes(ctx.qOpp.id), 'the opportunity quotation is listed');
    assert.ok(!ids.includes(ctx.qPlain.id), 'the plain quotation is not');
    assert.ok(only.data.data.every((d) => d.opportunityId), 'every row has an opportunity');

    const off = await api('GET', `/sales/quotations?customerId=${ctx.alfa}&fromOpportunity=false&limit=100`, A());
    ok(off, 'fromOpportunity=false');
    const offIds = off.data.data.map((d) => d.id);
    assert.ok(offIds.includes(ctx.qOpp.id) && offIds.includes(ctx.qPlain.id), 'false does not filter');
  });

  await t.test('2. fromOpportunity also applies to /sales/orders, and bad values are rejected', async () => {
    ok(await api('POST', `/sales/orders/${ctx.qOpp.id}/confirm`, A()), 'confirm the opportunity quotation');
    const only = await api('GET', `/sales/orders?customerId=${ctx.alfa}&fromOpportunity=true&limit=100`, A());
    ok(only, 'orders fromOpportunity=true');
    assert.deepEqual(only.data.data.map((d) => d.id), [ctx.qOpp.id]);
    for (const bad of ['abc', '1', 'yes', '']) {
      const r = await api('GET', `/sales/quotations?fromOpportunity=${bad}`, A());
      assert.equal(r.status, 400, `fromOpportunity=${JSON.stringify(bad)} must be 400, got ${r.status}`);
    }
  });

  await t.test('3. GET /crm/customers lists only the contacts used by CRM records, with counts', async () => {
    const r = await customers();
    ok(r, 'customers');
    const names = r.data.data.map((c) => c.name);
    assert.deepEqual(names, [`Budi ${TAG}`, `PT Alfa ${TAG}`], 'ordered by name; unused, other-company and other-tenant contacts are absent');
    assert.deepEqual(Object.keys(r.data.meta).sort(), ['limit', 'page', 'total', 'totalPages']);
    assert.equal(r.data.meta.total, 2);
    const alfa = r.data.data.find((c) => c.id === ctx.alfa);
    assert.deepEqual(
      { ...alfa, lastRecordAt: typeof alfa.lastRecordAt },
      {
        id: ctx.alfa,
        name: `PT Alfa ${TAG}`,
        type: 'COMPANY',
        email: `alfa${TAG.toLowerCase()}@contoh.test`,
        phone: '0211110000',
        city: 'Bandung',
        leadsCount: 1,
        opportunitiesCount: 2,
        wonCount: 1,
        openExpectedRevenue: 1000,
        lastRecordAt: 'string',
        isActive: true,
      },
    );
    assert.ok(!Number.isNaN(Date.parse(alfa.lastRecordAt)));
    const budi = r.data.data.find((c) => c.id === ctx.budi);
    assert.deepEqual([budi.type, budi.city, budi.phone, budi.leadsCount, budi.opportunitiesCount, budi.wonCount, budi.openExpectedRevenue], ['PERSON', null, null, 0, 1, 0, 300]);
  });

  await t.test('4. Search is case-insensitive over name, email and phone', async () => {
    const byEmail = await api('GET', `/crm/customers?search=ALFA${TAG}@CONTOH`, A());
    ok(byEmail, 'search by email');
    assert.deepEqual(byEmail.data.data.map((c) => c.id), [ctx.alfa]);
    const byName = await api('GET', `/crm/customers?search=${encodeURIComponent(`budi ${TAG.toLowerCase()}`)}`, A());
    assert.deepEqual(byName.data.data.map((c) => c.id), [ctx.budi]);
    const byPhone = await api('GET', `/crm/customers?search=0211110000`, A());
    assert.ok(byPhone.data.data.some((c) => c.id === ctx.alfa));
    const none = await api('GET', `/crm/customers?search=zzz-no-such-${TAG}`, A());
    assert.equal(none.data.meta.total, 0);
    assert.deepEqual(none.data.data, []);
    // A contact without CRM records never shows up, even when searched by its exact name
    const unused = await api('GET', `/crm/customers?search=${encodeURIComponent(`Tanpa CRM ${TAG}`)}`, A());
    assert.equal(unused.data.meta.total, 0);
  });

  await t.test('5. Pagination and sorting', async () => {
    const p1 = await customers('&limit=1&page=1');
    assert.deepEqual([p1.data.data.length, p1.data.meta.total, p1.data.meta.totalPages, p1.data.meta.page, p1.data.meta.limit], [1, 2, 2, 1, 1]);
    const p2 = await customers('&limit=1&page=2');
    assert.equal(p2.data.data.length, 1);
    assert.notEqual(p1.data.data[0].id, p2.data.data[0].id);
    assert.equal((await customers('&limit=1&page=3')).data.data.length, 0);

    const byName = await customers('&sortOrder=desc');
    assert.deepEqual(byName.data.data.map((c) => c.id), [ctx.alfa, ctx.budi]);
    const byOpps = await customers('&sortBy=opportunitiesCount&sortOrder=desc');
    assert.deepEqual(byOpps.data.data.map((c) => c.id), [ctx.alfa, ctx.budi]);
    const byOppsAsc = await customers('&sortBy=opportunitiesCount&sortOrder=asc');
    assert.deepEqual(byOppsAsc.data.data.map((c) => c.id), [ctx.budi, ctx.alfa]);
    const byRevenue = await customers('&sortBy=expectedRevenue&sortOrder=asc');
    assert.deepEqual(byRevenue.data.data.map((c) => c.id), [ctx.budi, ctx.alfa]);
    const paged = await customers('&sortBy=expectedRevenue&sortOrder=desc&limit=1&page=2');
    assert.deepEqual(paged.data.data.map((c) => c.id), [ctx.budi]);
  });

  await t.test('6. Invalid input is a 400', async () => {
    for (const qs of ['limit=101', 'limit=0', 'page=0', 'page=abc', 'sortBy=email', 'sortOrder=up', 'unknown=1']) {
      const r = await api('GET', `/crm/customers?${qs}`, A());
      assert.equal(r.status, 400, `${qs} must be 400, got ${r.status}`);
    }
  });

  await t.test('7. Company isolation: another company sees only its own CRM contacts', async () => {
    const staff = await customers('', ctx.staff);
    ok(staff, 'staff customers');
    assert.deepEqual(staff.data.data.map((c) => c.name), [`PT Cabang ${TAG}`]);
    assert.ok(!staff.data.data.some((c) => [ctx.alfa, ctx.budi].includes(c.id)));
    const asing = await api('GET', `/crm/customers?search=${encodeURIComponent(`PT Asing ${TAG}`)}`, A());
    assert.equal(asing.data.meta.total, 0, 'another tenant never leaks');
  });

  await t.test('8. Authentication and permission', async () => {
    assert.equal((await api('GET', '/crm/customers')).status, 401);

    const staffRow = await prisma.user.findFirstOrThrow({ where: { tenantId: ctx.tenantId, email: 'staff@nusa.erp' } });
    const role = await prisma.role.create({ data: { tenantId: ctx.tenantId, code: `noperm-${TAG}`, name: `No permissions ${TAG}` } });
    ctx.noPermRole = role.id;
    const user = await prisma.user.create({ data: { tenantId: ctx.tenantId, email: `noperm-${TAG.toLowerCase()}@nusa.erp`, fullName: 'No Permission', passwordHash: staffRow.passwordHash, isActive: true } });
    ctx.noPermUser = user.id;
    const membership = await prisma.membership.create({ data: { tenantId: ctx.tenantId, userId: user.id, companyId: ctx.hq, isDefault: true, isActive: true } });
    await prisma.membershipRole.create({ data: { membershipId: membership.id, roleId: role.id } });
    const login = await api('POST', '/auth/login', { body: { email: user.email, password: 'Staff123!' } });
    ok(login, 'login without permissions');
    const r = await api('GET', '/crm/customers', { token: login.data.token });
    assert.equal(r.status, 403, `a user without crm.read must get 403, got ${r.status}`);
  });
});
