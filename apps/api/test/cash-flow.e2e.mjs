// Phase 18.9 — Cash Flow Statement (direct method, Odoo 19 account_reports) E2E suite
// Run against an isolated API and database:
//   DATABASE_URL=...nusa_erp_test PORT=4100 node dist-test/main.js
//   DATABASE_URL=...nusa_erp_test API_URL=http://127.0.0.1:4100/api/v1 node --test apps/api/test/cash-flow.e2e.mjs
// All documents are dated inside one past window (2019-03), so figures are exact and independent of other suites.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';

const BASE_URL = process.env.API_URL || 'http://127.0.0.1:4100/api/v1';
if (!/_test\b|_test\?/.test(process.env.DATABASE_URL || '')) {
  throw new Error('cash-flow.e2e.mjs refuses to run: DATABASE_URL must point to an isolated *_test database.');
}
const prisma = new PrismaClient();
const TAG = Date.now().toString(36).slice(-5).toUpperCase();
const FROM = '2019-03-01';
const TO = '2019-03-31';
const PAY_DAY = '2019-03-15';
const INV_DAY = '2019-02-10';

async function api(method, path, { token, body, raw } = {}) {
  const res = await fetch(`${BASE_URL}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (raw) return res;
  const text = await res.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    data = text;
  }
  return { status: res.status, data };
}
const ok = (r, m) => assert.ok(r.status >= 200 && r.status < 300, `${m}: HTTP ${r.status} ${JSON.stringify(r.data)}`);
const num = (v) => Math.round(Number(v) * 100);

test('Phase 18.9 — Cash Flow Statement', async (t) => {
  const ctx = { invoices: [], payments: [], accounts: [] };

  t.after(async () => {
    try {
      const window = { date: { gte: new Date(`${FROM}T00:00:00Z`), lt: new Date('2019-04-01T00:00:00Z') } };
      const invoiceWindow = { invoiceId: { in: ctx.invoices } };
      const entries = (await prisma.journalEntry.findMany({ where: { OR: [window, invoiceWindow, { paymentId: { in: ctx.payments } }] }, select: { id: true } })).map((e) => e.id);
      const manual = await prisma.manualEntry.findMany({ where: { journalEntryId: { in: entries } }, select: { id: true } });
      await prisma.manualEntryLine.deleteMany({ where: { entryId: { in: manual.map((m) => m.id) } } });
      await prisma.manualEntry.deleteMany({ where: { id: { in: manual.map((m) => m.id) } } });
      await prisma.journalEntryLine.deleteMany({ where: { entryId: { in: entries } } });
      await prisma.journalEntry.updateMany({ where: { id: { in: entries } }, data: { reversalOfId: null } });
      await prisma.journalEntry.deleteMany({ where: { id: { in: entries } } });
      await prisma.documentAllocation.deleteMany({ where: { invoiceId: { in: ctx.invoices } } });
      await prisma.payment.deleteMany({ where: { id: { in: ctx.payments } } });
      await prisma.invoice.deleteMany({ where: { id: { in: ctx.invoices } } });
      await prisma.financialAccount.deleteMany({ where: { id: { in: ctx.accounts } } });
      await prisma.contact.deleteMany({ where: { id: { in: [ctx.customer, ctx.vendor].filter(Boolean) } } });
    } catch (e) {
      console.warn('Cleanup error:', e);
    }
    await prisma.$disconnect();
  });

  const A = () => ({ token: ctx.admin });
  const cashFlow = async (extra = '') => {
    const r = await api('GET', `/accounting/reports/cash-flow?dateFrom=${FROM}&dateTo=${TO}${extra}`, A());
    ok(r, 'cash flow');
    return r.data;
  };
  const line = (report, key) => report.sections.flatMap((s) => s.lines).find((l) => l.key === key);
  const section = (report, key) => report.sections.find((s) => s.key === key);

  await t.test('01. Unauthenticated and staff access', async () => {
    assert.equal((await api('GET', '/accounting/reports/cash-flow')).status, 401);
    assert.equal((await api('GET', '/accounting/reports/cash-flow/export')).status, 401);
  });

  await t.test('02. Fixtures', async () => {
    const login = await api('POST', '/auth/login', { body: { email: 'admin@nusa.erp', password: 'Admin123!' } });
    ctx.admin = login.data.token;
    ctx.tenantId = login.data.session.tenant.id;
    ctx.companyId = login.data.session.activeCompany.id;
    for (const moduleId of ['invoicing', 'accounting']) {
      await prisma.moduleInstallation.upsert({
        where: { tenantId_moduleId: { tenantId: ctx.tenantId, moduleId } },
        update: { status: 'INSTALLED' },
        create: { tenantId: ctx.tenantId, moduleId, installedVersion: '1.0.0', status: 'INSTALLED' },
      });
    }
    ctx.customer = (await prisma.contact.create({ data: { tenantId: ctx.tenantId, companyId: ctx.companyId, type: 'COMPANY', name: `CF Customer ${TAG}`, isCustomer: true } })).id;
    ctx.vendor = (await prisma.contact.create({ data: { tenantId: ctx.tenantId, companyId: ctx.companyId, type: 'COMPANY', name: `CF Vendor ${TAG}`, isVendor: true } })).id;
    const journals = (await api('GET', '/invoicing/journals', A())).data;
    ctx.bankJournal = journals.find((j) => j.code === 'BNK').id;
    ctx.miscJournal = journals.find((j) => j.code === 'MISC').id;
    const accounts = (await api('GET', '/accounting/accounts', A())).data;
    ctx.bankAccount = accounts.find((a) => a.role === 'BANK');
    assert.ok(ctx.bankAccount);

    const mk = async (name, type, reportGroup, extra = {}) => {
      const code = `7${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`;
      const r = await api('POST', '/accounting/accounts', { ...A(), body: { code, name: `${name} ${TAG}`, type, reportGroup, ...extra } });
      ok(r, `create ${name}`);
      ctx.accounts.push(r.data.id);
      return r.data;
    };
    ctx.equity = await mk('Modal Disetor', 'EQUITY', 'EQUITY');
    ctx.fixedAsset = await mk('Mesin Produksi', 'ASSET', 'FIXED_ASSET');
    ctx.bankFee = await mk('Beban Bank', 'EXPENSE', 'OPERATING_EXPENSE');
    // Explicit activity wins over the report group: an income account tagged as financing
    ctx.grant = await mk('Hibah Pendanaan', 'INCOME', 'OTHER_INCOME', { cashFlowActivity: 'FINANCING' });
    assert.equal(ctx.grant.cashFlowActivity, 'FINANCING');
    const bad = await api('POST', '/accounting/accounts', { ...A(), body: { code: '71000099', name: 'Bad', type: 'ASSET', cashFlowActivity: 'NOPE' } });
    assert.equal(bad.status, 400);
  });

  await t.test('03. An empty window has no movement and balances', async () => {
    const r = await cashFlow();
    assert.equal(r.netIncrease, '0.00');
    assert.equal(num(r.closingBalance), num(r.openingBalance));
    assert.equal(r.unexplainedDifference, '0.00');
    assert.deepEqual(r.sections.map((s) => s.key), ['operating', 'investing', 'financing', 'unclassified']);
    assert.equal(r.months.length, 1);
    assert.equal(r.months[0].month, '2019-03');
    ctx.opening = r.openingBalance;
  });

  await t.test('04. Customer payment is attributed to the revenue account of the invoice, proportionally', async () => {
    const inv = await api('POST', '/invoicing/invoices', {
      ...A(),
      body: { documentType: 'CUSTOMER_INVOICE', partnerId: ctx.customer, invoiceDate: INV_DAY, dueDate: INV_DAY, lines: [{ description: 'Jasa', quantity: 1, unitPrice: 1000000 }] },
    });
    ok(inv, 'create invoice');
    ctx.invoices.push(inv.data.id);
    ok(await api('POST', `/invoicing/invoices/${inv.data.id}/post`, { ...A(), body: { version: inv.data.version } }), 'post invoice');
    const pay = await api('POST', '/invoicing/payments', {
      ...A(),
      body: { idempotencyKey: randomUUID(), journalId: ctx.bankJournal, method: 'BANK_TRANSFER', paymentDate: `${PAY_DAY}T00:00:00.000Z`, allocations: [{ invoiceId: inv.data.id, amount: 600000 }] },
    });
    ok(pay, 'payment');
    ctx.payments.push(pay.data.id);
    ctx.customerPayment = pay.data;

    const r = await cashFlow();
    const received = line(r, 'received_operating');
    assert.equal(received.amount, '600000.00', 'partial payment: 60% of the invoice revenue');
    assert.equal(received.accounts.length, 1);
    assert.match(received.accounts[0].name, /Pendapatan/);
    assert.equal(section(r, 'operating').amount, '600000.00');
    assert.equal(line(r, 'advance_customers').amount, '0.00');
    assert.equal(r.netIncrease, '600000.00');
    assert.equal(num(r.closingBalance) - num(r.openingBalance), 60000000);
    assert.equal(r.unexplainedDifference, '0.00');
  });

  await t.test('05. Vendor payment is cash paid for operating activities', async () => {
    const bill = await api('POST', '/invoicing/invoices', {
      ...A(),
      body: { documentType: 'VENDOR_BILL', partnerId: ctx.vendor, invoiceDate: INV_DAY, vendorReference: `CF-${TAG}`, lines: [{ description: 'Sewa', quantity: 1, unitPrice: 400000 }] },
    });
    ok(bill, 'create bill');
    ctx.invoices.push(bill.data.id);
    ok(await api('POST', `/invoicing/invoices/${bill.data.id}/post`, { ...A(), body: { version: bill.data.version } }), 'post bill');
    const pay = await api('POST', '/invoicing/payments', {
      ...A(),
      body: { idempotencyKey: randomUUID(), journalId: ctx.bankJournal, method: 'BANK_TRANSFER', paymentDate: `${PAY_DAY}T00:00:00.000Z`, allocations: [{ invoiceId: bill.data.id, amount: 400000 }] },
    });
    ok(pay, 'vendor payment');
    ctx.payments.push(pay.data.id);

    const r = await cashFlow();
    assert.equal(line(r, 'paid_operating').amount, '-400000.00');
    assert.equal(line(r, 'received_operating').amount, '600000.00');
    assert.equal(section(r, 'operating').amount, '200000.00');
    assert.equal(r.unexplainedDifference, '0.00');
  });

  await t.test('06. Manual entries are classified by account: financing, investing, explicit tag, operating', async () => {
    const entry = async (lines, reference) => {
      const e = await api('POST', '/accounting/entries', { ...A(), body: { journalId: ctx.miscJournal, date: PAY_DAY, reference: `${reference} ${TAG}`, lines } });
      ok(e, `create ${reference}`);
      ok(await api('POST', `/accounting/entries/${e.data.id}/post`, { ...A(), body: { version: e.data.version } }), `post ${reference}`);
    };
    const bank = ctx.bankAccount.id;
    await entry([{ accountId: bank, label: 'Setoran modal', debit: 5000000, credit: 0 }, { accountId: ctx.equity.id, label: 'Setoran modal', debit: 0, credit: 5000000 }], 'Modal');
    await entry([{ accountId: ctx.fixedAsset.id, label: 'Beli mesin', debit: 2000000, credit: 0 }, { accountId: bank, label: 'Beli mesin', debit: 0, credit: 2000000 }], 'Mesin');
    await entry([{ accountId: bank, label: 'Hibah', debit: 300000, credit: 0 }, { accountId: ctx.grant.id, label: 'Hibah', debit: 0, credit: 300000 }], 'Hibah');
    await entry([{ accountId: ctx.bankFee.id, label: 'Biaya admin', debit: 15000, credit: 0 }, { accountId: bank, label: 'Biaya admin', debit: 0, credit: 15000 }], 'Biaya');

    const r = await cashFlow();
    assert.equal(line(r, 'financing_in').amount, '5300000.00', 'equity plus the grant tagged financing');
    assert.equal(line(r, 'financing_in').accounts.length, 2);
    assert.equal(line(r, 'investing_out').amount, '-2000000.00');
    assert.equal(line(r, 'paid_operating').amount, '-415000.00');
    assert.equal(section(r, 'financing').amount, '5300000.00');
    assert.equal(section(r, 'investing').amount, '-2000000.00');
    assert.equal(r.netIncrease, '3485000.00');
    assert.equal(r.unexplainedDifference, '0.00');
    assert.equal(num(r.closingBalance) - num(r.openingBalance), 348500000);
    // sub-lines are ordered by account code
    const codes = line(r, 'financing_in').accounts.map((a) => a.code);
    assert.deepEqual(codes, [...codes].sort());
  });

  await t.test('07. A transfer between two bank accounts is not a cash flow', async () => {
    const before = await cashFlow();
    const cashAccount = (await api('GET', '/accounting/accounts', A())).data.find((a) => a.role === 'CASH');
    const e = await api('POST', '/accounting/entries', {
      ...A(),
      body: { journalId: ctx.miscJournal, date: PAY_DAY, reference: `Transfer ${TAG}`, lines: [{ accountId: cashAccount.id, label: 'Tarik tunai', debit: 100000, credit: 0 }, { accountId: ctx.bankAccount.id, label: 'Tarik tunai', debit: 0, credit: 100000 }] },
    });
    ok(e, 'create transfer');
    ok(await api('POST', `/accounting/entries/${e.data.id}/post`, { ...A(), body: { version: e.data.version } }), 'post transfer');
    const after = await cashFlow();
    assert.equal(after.netIncrease, before.netIncrease);
    assert.equal(after.months[0].inflow, before.months[0].inflow);
    assert.equal(after.unexplainedDifference, '0.00');
  });

  await t.test('08. Cancelling a payment reverses its attribution exactly', async () => {
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date());
    const todayReport = async () => (await api('GET', `/accounting/reports/cash-flow?dateFrom=${today}&dateTo=${today}`, A())).data;
    const before = await todayReport();
    ok(await api('POST', `/invoicing/payments/${ctx.customerPayment.id}/cancel`, { ...A(), body: { reason: 'Uji pembatalan', version: ctx.customerPayment.version } }), 'cancel payment');
    // The reversal entry is dated today: it takes back the revenue share, it is not an advance payment
    const after = await todayReport();
    const delta = (key) => num(line(after, key).amount) - num(line(before, key).amount);
    // Like Odoo, the direction decides the line: the reversal is cash out, attributed to the same revenue account
    assert.equal(delta('paid_operating'), -60000000);
    assert.equal(line(after, 'paid_operating').accounts.some((a) => /Pendapatan/.test(a.name)), true);
    assert.equal(delta('received_operating'), 0);
    assert.equal(delta('advance_customers'), 0);
    assert.equal(delta('advance_suppliers'), 0);
    assert.equal(after.unexplainedDifference, '0.00');
  });

  await t.test('09. Months, cash ratio, journal filter and CSV export', async () => {
    const r = await (await api('GET', `/accounting/reports/cash-flow?dateFrom=2019-01-15&dateTo=2019-04-10`, A())).data;
    assert.deepEqual(r.months.map((m) => m.month), ['2019-01', '2019-02', '2019-03', '2019-04']);
    assert.equal(r.months[0].inflow, '0.00');
    assert.ok(Number(r.months[2].inflow) > 0 && Number(r.months[2].outflow) > 0);
    assert.equal(r.months[3].closingBalance, r.closingBalance);
    assert.equal(r.months[2].closingBalance, r.months[3].closingBalance);
    assert.ok('ratio' in r.cashRatio && 'currentLiabilities' in r.cashRatio);

    // Only the bank journal selected: cash account movements are excluded from the liquidity set
    const bankOnly = await cashFlow(`&journalIds=${ctx.bankJournal}`);
    assert.deepEqual(bankOnly.journalIds, [ctx.bankJournal]);
    assert.ok(bankOnly.liquidityAccounts.every((a) => a.id === ctx.bankAccount.id));

    const bad = await api('GET', '/accounting/reports/cash-flow?journalIds=not-a-uuid', A());
    assert.equal(bad.status, 400);
    const reversed = await api('GET', '/accounting/reports/cash-flow?dateFrom=2019-05-01&dateTo=2019-04-01', A());
    assert.equal(reversed.status, 400);

    const csv = await api('GET', `/accounting/reports/cash-flow/export?dateFrom=${FROM}&dateTo=${TO}`, { ...A(), raw: true });
    assert.equal(csv.status, 200);
    assert.match(csv.headers.get('content-type') ?? '', /text\/csv/);
    assert.match(csv.headers.get('content-disposition') ?? '', /cash-flow-2019-03-01-2019-03-31\.csv/);
    const text = await csv.text();
    assert.match(text, /Cash and cash equivalents, beginning of period/);
    assert.match(text, /Cash flows from financing activities/);
    assert.match(text, /5300000\.00/);
  });
});
