// Phase 18.8 — Analytic accounting and customer follow-ups E2E suite
// Run against an isolated API and database:
//   DATABASE_URL=...nusa_erp_test PORT=4100 node dist-test/main.js
//   DATABASE_URL=...nusa_erp_test API_URL=http://127.0.0.1:4100/api/v1 node --test apps/api/test/analytic-followups.e2e.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';

const BASE_URL = process.env.API_URL || 'http://127.0.0.1:4100/api/v1';
if (!/_test\b|_test\?/.test(process.env.DATABASE_URL || '')) {
  throw new Error('analytic-followups.e2e.mjs refuses to run: DATABASE_URL must point to an isolated *_test database.');
}
const prisma = new PrismaClient();
const TAG = Date.now().toString(36).slice(-5).toUpperCase();

async function api(method, path, { token, body } = {}) {
  const res = await fetch(`${BASE_URL}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = null;
  try {
    data = JSON.parse(text);
  } catch {
    data = text;
  }
  return { status: res.status, data };
}
const ok = (r, m) => assert.ok(r.status >= 200 && r.status < 300, `${m}: HTTP ${r.status} ${JSON.stringify(r.data)}`);

test('Phase 18.8 — Analytic accounting and follow-ups', async (t) => {
  const ctx = { invoices: [] };
  const created = { plans: [], contacts: [] };

  t.after(async () => {
    try {
      const entryWhere = { invoiceId: { in: ctx.invoices } };
      const entries = (await prisma.journalEntry.findMany({ where: entryWhere, select: { id: true } })).map((e) => e.id);
      await prisma.analyticLine.deleteMany({ where: { entryId: { in: entries } } });
      await prisma.journalEntryLine.deleteMany({ where: { entryId: { in: entries } } });
      await prisma.journalEntry.updateMany({ where: { id: { in: entries } }, data: { reversalOfId: null } });
      await prisma.journalEntry.deleteMany({ where: { id: { in: entries } } });
      await prisma.documentAllocation.deleteMany({ where: { invoiceId: { in: ctx.invoices } } });
      await prisma.withholdingCertificate.deleteMany({ where: { invoiceId: { in: ctx.invoices } } });
      await prisma.invoice.deleteMany({ where: { id: { in: ctx.invoices } } });
      if (ctx.soId) {
        await prisma.salesOrderLine.deleteMany({ where: { salesOrderId: ctx.soId } });
        await prisma.salesOrder.deleteMany({ where: { id: ctx.soId } });
      }
      await prisma.dunningLog.deleteMany({ where: { partnerId: { in: created.contacts } } });
      await prisma.analyticAccount.deleteMany({ where: { planId: { in: created.plans } } });
      await prisma.analyticPlan.deleteMany({ where: { id: { in: created.plans } } });
      await prisma.contact.deleteMany({ where: { id: { in: created.contacts } } });
    } catch (e) {
      console.warn('Cleanup error:', e);
    }
    await prisma.$disconnect();
  });

  const A = () => ({ token: ctx.admin });

  await t.test('01. Authenticate and prepare', async () => {
    const login = async (email, password) => (await api('POST', '/auth/login', { body: { email, password } })).data;
    const admin = await login('admin@nusa.erp', 'Admin123!');
    ctx.admin = admin.token;
    ctx.tenantId = admin.session.tenant.id;
    ctx.companyId = admin.session.activeCompany.id;
    ctx.staff = (await login('staff@nusa.erp', 'Staff123!')).token;
    for (const moduleId of ['invoicing', 'accounting']) {
      await prisma.moduleInstallation.upsert({
        where: { tenantId_moduleId: { tenantId: ctx.tenantId, moduleId } },
        update: { status: 'INSTALLED' },
        create: { tenantId: ctx.tenantId, moduleId, installedVersion: '1.0.0', status: 'INSTALLED' },
      });
    }
    const customer = await prisma.contact.create({
      data: { tenantId: ctx.tenantId, companyId: ctx.companyId, name: `Analytic Customer ${TAG}`, type: 'COMPANY', isCustomer: true, email: `cust-${TAG}@example.test` },
    });
    const vendor = await prisma.contact.create({
      data: { tenantId: ctx.tenantId, companyId: ctx.companyId, name: `Analytic Vendor ${TAG}`, type: 'COMPANY', isVendor: true },
    });
    created.contacts.push(customer.id, vendor.id);
    ctx.customer = customer.id;
    ctx.vendor = vendor.id;
  });

  await t.test('02. Plans and accounts: create, uniqueness, permissions', async () => {
    const project = await api('POST', '/accounting/analytic/plans', { ...A(), body: { name: `Project ${TAG}` } });
    ok(project, 'create plan');
    const dept = await api('POST', '/accounting/analytic/plans', { ...A(), body: { name: `Department ${TAG}` } });
    ok(dept, 'create plan 2');
    created.plans.push(project.data.id, dept.data.id);
    ctx.project = project.data.id;

    const dup = await api('POST', '/accounting/analytic/plans', { ...A(), body: { name: `Project ${TAG}` } });
    assert.equal(dup.status, 409);

    const mk = async (planId, name) => {
      const r = await api('POST', '/accounting/analytic/accounts', { ...A(), body: { planId, name } });
      ok(r, `create account ${name}`);
      return r.data.id;
    };
    ctx.p1 = await mk(project.data.id, 'Project Alpha');
    ctx.p2 = await mk(project.data.id, 'Project Beta');
    ctx.d1 = await mk(dept.data.id, 'Sales Department');

    const dupAcc = await api('POST', '/accounting/analytic/accounts', { ...A(), body: { planId: project.data.id, name: 'Project Alpha' } });
    assert.equal(dupAcc.status, 409);
    const denied = await api('POST', '/accounting/analytic/plans', { token: ctx.staff, body: { name: `Nope ${TAG}` } });
    assert.ok([401, 403].includes(denied.status), `staff cannot manage analytic plans, got ${denied.status}`);

    const list = await api('GET', `/accounting/analytic/accounts?planId=${project.data.id}`, A());
    ok(list, 'list accounts');
    assert.equal(list.data.length, 2);
  });

  await t.test('03. Invoice line distributions are validated', async () => {
    const line = (analyticDistribution) => ({ description: 'Consulting', quantity: 1, unitPrice: 1000000, analyticDistribution });
    const body = (analyticDistribution) => ({ documentType: 'CUSTOMER_INVOICE', partnerId: ctx.customer, lines: [line(analyticDistribution)] });
    const over = await api('POST', '/invoicing/invoices', { ...A(), body: body({ [ctx.p1]: 70, [ctx.p2]: 40 }) });
    assert.equal(over.status, 400, 'one plan cannot exceed 100%');
    const zero = await api('POST', '/invoicing/invoices', { ...A(), body: body({ [ctx.p1]: 0 }) });
    assert.equal(zero.status, 400);
    const ghost = await api('POST', '/invoicing/invoices', { ...A(), body: body({ [randomUUID()]: 50 }) });
    assert.equal(ghost.status, 400);
    // two different plans may each use 100%
    const both = await api('POST', '/invoicing/invoices', { ...A(), body: body({ [ctx.p1]: 100, [ctx.d1]: 100 }) });
    ok(both, 'two plans at 100% each');
    ctx.invoices.push(both.data.id);
    assert.deepEqual(both.data.lines[0].analyticDistribution, { [ctx.p1]: 100, [ctx.d1]: 100 });
  });

  await t.test('04. Posting creates analytic rows; the report separates income and expense per account', async () => {
    const inv = await api('POST', '/invoicing/invoices', {
      ...A(),
      body: {
        documentType: 'CUSTOMER_INVOICE',
        partnerId: ctx.customer,
        invoiceDate: new Date().toISOString().slice(0, 10),
        lines: [
          { description: 'Phase 1', quantity: 1, unitPrice: 1000000, analyticDistribution: { [ctx.p1]: 60, [ctx.p2]: 40 } },
          { description: 'Phase 2', quantity: 1, unitPrice: 500000, analyticDistribution: { [ctx.p1]: 100, [ctx.d1]: 100 } },
          { description: 'Untagged', quantity: 1, unitPrice: 250000 },
        ],
      },
    });
    ok(inv, 'create invoice');
    ctx.invoices.push(inv.data.id);
    ctx.salesInvoice = inv.data;
    const posted = await api('POST', `/invoicing/invoices/${inv.data.id}/post`, { ...A(), body: { version: inv.data.version } });
    ok(posted, 'post invoice');

    const bill = await api('POST', '/invoicing/invoices', {
      ...A(),
      body: {
        documentType: 'VENDOR_BILL',
        partnerId: ctx.vendor,
        vendorReference: `V-${TAG}`,
        lines: [{ description: 'Contractor', quantity: 1, unitPrice: 200000, analyticDistribution: { [ctx.p1]: 100 } }],
      },
    });
    ok(bill, 'create vendor bill');
    ctx.invoices.push(bill.data.id);
    ctx.bill = bill.data;
    ok(await api('POST', `/invoicing/invoices/${bill.data.id}/post`, { ...A(), body: { version: bill.data.version } }), 'post bill');

    const report = await api('GET', `/accounting/analytic/report?planId=${ctx.project}`, A());
    ok(report, 'report');
    const row = (id) => report.data.rows.find((r) => r.accountId === id);
    assert.equal(row(ctx.p1).income, 1100000, 'Alpha: 60% of 1,000,000 + 100% of 500,000');
    assert.equal(row(ctx.p1).expense, 200000);
    assert.equal(row(ctx.p1).balance, 900000);
    assert.equal(row(ctx.p2).income, 400000);
    assert.equal(row(ctx.p2).expense, 0);

    const all = await api('GET', '/accounting/analytic/report', A());
    const dept = all.data.rows.find((r) => r.accountId === ctx.d1);
    assert.equal(dept.income, 500000);
    assert.equal(all.data.rows.some((r) => r.accountId === 'none'), false);

    const accounts = await api('GET', `/accounting/analytic/accounts?planId=${ctx.project}`, A());
    assert.equal(accounts.data.find((a) => a.id === ctx.p1).balance, 900000);

    // the ledger is unchanged by the tags: untagged line is not analytic
    const rows = await prisma.analyticLine.findMany({ where: { invoiceId: ctx.salesInvoice.id } });
    assert.equal(rows.length, 4);
  });

  await t.test('05. Cancelling a posted document mirrors its analytic rows', async () => {
    const before = (await api('GET', '/accounting/analytic/report', A())).data.rows.find((r) => r.accountId === ctx.p2);
    assert.equal(before.income, 400000);
    const cancel = await api('POST', `/invoicing/invoices/${ctx.salesInvoice.id}/cancel`, { ...A(), body: { reason: 'Test reversal', version: ctx.salesInvoice.version + 1 } });
    ok(cancel, 'cancel');
    const after = (await api('GET', '/accounting/analytic/report', A())).data.rows.find((r) => r.accountId === ctx.p2);
    assert.equal(after.income, 0, 'income is reversed, not turned into expense');
    assert.equal(after.expense, 0);
    const alpha = (await api('GET', '/accounting/analytic/report', A())).data.rows.find((r) => r.accountId === ctx.p1);
    assert.equal(alpha.balance, -200000, 'only the vendor bill is left');
  });

  await t.test('06. Follow-ups: levels, overdue customers, send and log', async () => {
    const levels = await api('GET', '/accounting/follow-ups/levels', A());
    ok(levels, 'levels');
    assert.equal(levels.data.length, 3);
    assert.deepEqual(levels.data.map((l) => l.name), ['Reminder', 'Urgent', 'Final Notice']);

    // overdue invoice: due 20 days ago -> level 1 (>=1 day), not yet level 2 (>=15)? 20 days reaches Urgent
    const due = new Date(Date.now() - 20 * 86400000).toISOString().slice(0, 10);
    const inv = await api('POST', '/invoicing/invoices', {
      ...A(),
      body: { documentType: 'CUSTOMER_INVOICE', partnerId: ctx.customer, invoiceDate: due, dueDate: due, lines: [{ description: 'Overdue work', quantity: 1, unitPrice: 750000 }] },
    });
    ok(inv, 'create overdue invoice');
    ctx.invoices.push(inv.data.id);
    ok(await api('POST', `/invoicing/invoices/${inv.data.id}/post`, { ...A(), body: { version: inv.data.version } }), 'post overdue invoice');

    const list = await api('GET', `/accounting/follow-ups?search=${encodeURIComponent(`Analytic Customer ${TAG}`)}`, A());
    ok(list, 'follow-up list');
    const row = list.data.find((r) => r.partnerId === ctx.customer);
    assert.ok(row, 'customer is listed');
    assert.equal(row.overdueAmount, 750000);
    assert.ok(row.oldestDaysOverdue >= 19);
    assert.equal(row.suggestedLevel.name, 'Urgent');
    assert.equal(row.lastReminder, null);

    // escalation order is enforced
    const bad = await api('PUT', `/accounting/follow-ups/levels/${levels.data[1].id}`, { ...A(), body: { delayDays: 40 } });
    assert.equal(bad.status, 400);
    const denied = await api('POST', `/accounting/follow-ups/${ctx.customer}/send`, { token: ctx.staff, body: {} });
    assert.ok([401, 403].includes(denied.status));

    const sent = await api('POST', `/accounting/follow-ups/${ctx.customer}/send`, { ...A(), body: {} });
    ok(sent, 'send reminder');
    assert.equal(sent.data.channel, 'EMAIL');
    assert.equal(sent.data.levelName, 'Urgent');
    const mail = await prisma.mailLog.findFirst({ where: { documentType: 'FOLLOW_UP', documentId: ctx.customer }, orderBy: { sentAt: 'desc' } });
    assert.ok(mail && mail.bodyText.includes('Rp 750.000'), 'the email lists the overdue amount');

    const after = (await api('GET', `/accounting/follow-ups?search=${encodeURIComponent(`Analytic Customer ${TAG}`)}`, A())).data.find((r) => r.partnerId === ctx.customer);
    assert.equal(after.lastReminder.levelName, 'Urgent');

    // record-only works without sending; a customer without overdue invoices is rejected
    const manual = await api('POST', `/accounting/follow-ups/${ctx.customer}/send`, { ...A(), body: { recordOnly: true, levelId: levels.data[0].id } });
    ok(manual, 'record only');
    assert.equal(manual.data.channel, 'MANUAL');
    const none = await api('POST', `/accounting/follow-ups/${ctx.vendor}/send`, { ...A(), body: {} });
    assert.equal(none.status, 400);

    const log = await api('GET', `/accounting/follow-ups/log?partnerId=${ctx.customer}`, A());
    ok(log, 'log');
    assert.equal(log.data.length, 2);

    // the same level is not sent to the same customer twice in a week, unless it is done on purpose
    const repeat = await api('POST', `/accounting/follow-ups/${ctx.customer}/send`, { ...A(), body: { recordOnly: true, levelId: levels.data[0].id } });
    assert.equal(repeat.status, 400, JSON.stringify(repeat.data));
    assert.match(JSON.stringify(repeat.data), /already sent/);
    ok(await api('POST', `/accounting/follow-ups/${ctx.customer}/send`, { ...A(), body: { recordOnly: true, levelId: levels.data[0].id, sendAgain: true } }), 'send again on purpose');
  });

  await t.test('07. An invoice that is not yet due is not listed as overdue', async () => {
    const future = new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 10);
    const inv = await api('POST', '/invoicing/invoices', {
      ...A(),
      body: { documentType: 'CUSTOMER_INVOICE', partnerId: ctx.customer, dueDate: future, lines: [{ description: 'Future', quantity: 1, unitPrice: 100000 }] },
    });
    ok(inv, 'create future invoice');
    ctx.invoices.push(inv.data.id);
    ok(await api('POST', `/invoicing/invoices/${inv.data.id}/post`, { ...A(), body: { version: inv.data.version } }), 'post');
    const row = (await api('GET', '/accounting/follow-ups', A())).data.find((r) => r.partnerId === ctx.customer);
    assert.equal(row.invoiceCount, 1, 'only the overdue invoice counts');
    assert.equal(row.overdueAmount, 750000);
  });

  await t.test('08. The reminder letter is a PDF and travels with the email', async () => {
    const res = await fetch(`${BASE_URL}/accounting/follow-ups/${ctx.customer}/letter`, { headers: { Authorization: `Bearer ${ctx.admin}` } });
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type') ?? '', /application\/pdf/);
    const bytes = Buffer.from(await res.arrayBuffer());
    assert.equal(bytes.subarray(0, 4).toString(), '%PDF');
    const mail = await prisma.mailLog.findFirst({ where: { documentType: 'FOLLOW_UP', documentId: ctx.customer }, orderBy: { sentAt: 'desc' } });
    assert.equal(mail.hasAttachment, true);
    assert.match(mail.attachmentName ?? '', /^Surat-Pengingat-2-/);
    const nobody = await fetch(`${BASE_URL}/accounting/follow-ups/${ctx.vendor}/letter`, { headers: { Authorization: `Bearer ${ctx.admin}` } });
    assert.equal(nobody.status, 400);
  });

  await t.test('09. Sales order line tags reach the customer invoice and its analytic rows', async () => {
    const service = await prisma.product.findFirst({ where: { tenantId: ctx.tenantId, companyId: ctx.companyId, productType: 'SERVICE', canBeSold: true, isActive: true } });
    assert.ok(service, 'a sellable service product exists');
    const so = await api('POST', '/sales/orders', {
      ...A(),
      body: { customerId: ctx.customer, lines: [{ productId: service.id, quantity: 2, uomId: service.baseUomId, unitPrice: 300000, analyticDistribution: { [ctx.p2]: 100 } }] },
    });
    ok(so, 'create sales order');
    ctx.soId = so.data.id;
    assert.deepEqual(so.data.lines[0].analyticDistribution, { [ctx.p2]: 100 });
    const bad = await api('POST', '/sales/orders', {
      ...A(),
      body: { customerId: ctx.customer, lines: [{ productId: service.id, quantity: 1, uomId: service.baseUomId, unitPrice: 1000, analyticDistribution: { [ctx.p2]: 150 } }] },
    });
    assert.equal(bad.status, 400);
    ok(await api('POST', `/sales/orders/${so.data.id}/confirm`, A()), 'confirm');
    const gen = await api('POST', `/invoicing/integrations/sales-orders/${so.data.id}/invoice`, { ...A(), body: { kind: 'REGULAR', requestKey: randomUUID() } });
    ok(gen, 'invoice from order');
    const inv = gen.data.invoice ?? gen.data;
    ctx.invoices.push(inv.id);
    const full = (await api('GET', `/invoicing/invoices/${inv.id}`, A())).data;
    assert.deepEqual(full.lines[0].analyticDistribution, { [ctx.p2]: 100 });
    ok(await api('POST', `/invoicing/invoices/${inv.id}/post`, { ...A(), body: { version: full.version } }), 'post');
    const row = (await api('GET', `/accounting/analytic/report?planId=${ctx.project}`, A())).data.rows.find((r) => r.accountId === ctx.p2);
    assert.equal(row.income, 600000);
  });
});
