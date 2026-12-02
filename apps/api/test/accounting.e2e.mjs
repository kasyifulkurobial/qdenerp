// Phase 12 — Accounting, General Ledger, Reconciliation & Bill Matching E2E suite.
//
// Runs against an API connected to an ISOLATED database (see Run.md §9):
//   DATABASE_URL=...nusa_erp_test API_URL=http://127.0.0.1:4100/api/v1 node --test test/accounting.e2e.mjs
// Report assertions use entries dated in a random far-future year, so they are exact even though the
// shared test database contains documents from other suites.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { moduleToggler } from './support/modules.mjs';
import { PrismaClient } from '@prisma/client';

const BASE_URL = process.env.API_URL || 'http://127.0.0.1:4100/api/v1';
if (!/_test\b|_test\?/.test(process.env.DATABASE_URL || '')) {
  throw new Error('accounting.e2e.mjs refuses to run: DATABASE_URL must point to an isolated *_test database.');
}
const prisma = new PrismaClient();
const TAG = Date.now().toString(36).slice(-5).toUpperCase();
const Y = 2100 + Math.floor(Date.now() / 1000) % 800; // isolated reporting year for this run
const CODE = () => `8${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`;

async function api(method, path, { token, body } = {}) {
  const res = await fetch(`${BASE_URL}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  let data = null;
  try {
    data = await res.json();
  } catch {}
  return { status: res.status, data };
}
const ok = (r, m) => assert.ok(r.status >= 200 && r.status < 300, `${m}: HTTP ${r.status} ${JSON.stringify(r.data)}`);
const msg = (r) => JSON.stringify(r.data);
const cents = (v) => Math.round(Number(v) * 100);

test('Nusa ERP — Accounting, Ledger, Reconciliation & Bill Matching E2E (Phase 12)', async (t) => {
  const ctx = {};
  t.after(async () => {
    if (ctx.tenantId) {
      await prisma.moduleInstallation.updateMany({ where: { tenantId: ctx.tenantId, moduleId: { in: ['accounting', 'invoicing'] } }, data: { status: 'INSTALLED' } });
      await prisma.billMatchPolicy.deleteMany({ where: { companyId: ctx.hqId } });
      await prisma.accountingPeriod.updateMany({ where: { companyId: ctx.hqId, name: { startsWith: `Uji ${TAG}` } }, data: { status: 'OPEN' } });
    }
    await prisma.$disconnect();
  });

  const A = () => ({ token: ctx.admin });
  const entry = (lines, extra = {}) =>
    api('POST', '/accounting/entries', { ...A(), body: { journalId: ctx.misc, date: `${Y}-02-10`, reference: `Uji ${TAG}`, lines, ...extra } });
  const getEntry = (id, token = ctx.admin) => api('GET', `/accounting/entries/${id}`, { token });
  const postEntry = async (id, token = ctx.admin) => api('POST', `/accounting/entries/${id}/post`, { token, body: { version: (await getEntry(id)).data.version } });
  const line = (accountId, debit, credit, label = 'Baris uji') => ({ accountId, label, debit, credit });
  const invoicePost = async (id) => api('POST', `/invoicing/invoices/${id}/post`, { ...A(), body: { version: (await api('GET', `/invoicing/invoices/${id}`, A())).data.version } });
  const ledgerSum = async (accountId, from, to) => {
    const lines = await prisma.journalEntryLine.findMany({ where: { accountId, entry: { date: { ...(from ? { gte: new Date(from) } : {}), ...(to ? { lt: new Date(new Date(to).getTime() + 864e5) } : {}) } } } });
    return lines.reduce((s, l) => s + cents(l.debit) - cents(l.credit), 0);
  };

  await t.test('01. Unauthenticated requests are rejected', async () => {
    for (const p of ['/accounting/overview', '/accounting/accounts', '/accounting/entries', '/accounting/reports/trial-balance']) {
      assert.equal((await api('GET', p)).status, 401, p);
    }
  });

  await t.test('02. Sessions, modules and fixtures', async () => {
    const admin = (await api('POST', '/auth/login', { body: { email: 'admin@nusa.erp', password: 'Admin123!' } })).data;
    ctx.admin = admin.token;
    ctx.tenantId = admin.session.tenant.id;
    ctx.hqId = admin.session.activeCompany.id;
    const staff = (await api('POST', '/auth/login', { body: { email: 'staff@nusa.erp', password: 'Staff123!' } })).data;
    ctx.staff = staff.token;
    ctx.jktId = staff.session.activeCompany.id;
    const adminJkt = (await api('POST', '/auth/login', { body: { email: 'admin@nusa.erp', password: 'Admin123!' } })).data;
    ctx.adminJkt = adminJkt.token;
    ok(await api('POST', '/auth/switch-company', { token: ctx.adminJkt, body: { companyId: ctx.jktId } }), 'switch');
    for (const moduleId of ['inventory', 'invoicing', 'accounting']) {
      await prisma.moduleInstallation.upsert({
        where: { tenantId_moduleId: { tenantId: ctx.tenantId, moduleId } },
        update: { status: 'INSTALLED' },
        create: { tenantId: ctx.tenantId, moduleId, installedVersion: '1.0.0', status: 'INSTALLED' },
      });
    }
    await prisma.billMatchPolicy.deleteMany({ where: { companyId: ctx.hqId } });

    const journals = await api('GET', '/accounting/journals', A());
    ok(journals, 'journals');
    ctx.misc = journals.data.find((j) => j.code === 'MISC')?.id;
    assert.ok(ctx.misc, 'a GENERAL journal (MISC) is created for existing companies');
    const bnk = journals.data.find((j) => j.code === 'BNK');
    ctx.bnk = bnk.id;
    ctx.bankAccount = bnk.defaultAccountId;
    ctx.salesJournal = journals.data.find((j) => j.code === 'INV').id;

    const accounts = await api('GET', '/accounting/accounts', A());
    const byRole = (r) => accounts.data.find((a) => a.role === r);
    ctx.ar = byRole('RECEIVABLE');
    ctx.ap = byRole('PAYABLE');
    assert.equal(ctx.ar.isControlAccount, true);
    assert.equal(byRole('BANK').reconcilable, true, 'Phase 11 accounts receive classification');
    assert.equal(byRole('SALES_REVENUE').reportGroup, 'OPERATING_REVENUE');

    const uoms = await prisma.uom.findMany({ where: { tenantId: ctx.tenantId } });
    ctx.pcs = uoms.find((u) => u.symbol === 'pcs').id;
    ctx.svcUom = uoms.find((u) => u.symbol === 'service').id;
    const product = (name, baseUomId, productType = 'GOODS') =>
      prisma.product.create({ data: { tenantId: ctx.tenantId, companyId: ctx.hqId, name: `${name} ${TAG}`, internalReference: `ACC-${TAG}-${name.slice(0, 3).toUpperCase()}`, productType, baseUomId, salePrice: 1000, purchasePrice: 500 } });
    ctx.goods = (await product('Barang Akun', ctx.pcs)).id;
    ctx.service = (await product('Jasa Akun', ctx.svcUom, 'SERVICE')).id;
    ctx.partner = (await prisma.contact.create({ data: { tenantId: ctx.tenantId, companyId: ctx.hqId, type: 'COMPANY', name: `Mitra Akun ${TAG}`, isCustomer: true, isVendor: true } })).id;
  });

  await t.test('03. Chart of accounts: validation, uniqueness, hierarchy, starter chart', async () => {
    const code = CODE();
    const parent = await api('POST', '/accounting/accounts', { ...A(), body: { code, name: `Beban Induk ${TAG}`, type: 'EXPENSE', reportGroup: 'OPERATING_EXPENSE' } });
    ok(parent, 'create parent');
    ctx.expense = parent.data;
    assert.equal((await api('POST', '/accounting/accounts', { ...A(), body: { code, name: 'Dup', type: 'EXPENSE' } })).status, 409, 'unique code per company');
    assert.equal((await api('POST', '/accounting/accounts', { ...A(), body: { code: CODE(), name: 'X', type: 'EXPENSE', reportGroup: 'CURRENT_ASSET' } })).status, 400, 'group must fit type');
    assert.equal((await api('POST', '/accounting/accounts', { ...A(), body: { code: 'AB12', name: 'X', type: 'ASSET' } })).status, 400, 'numeric codes only');
    assert.equal((await api('POST', '/accounting/accounts', { token: ctx.staff, body: { code: CODE(), name: 'X', type: 'ASSET' } })).status, 403);
    assert.equal((await api('POST', '/accounting/accounts', { ...A(), body: { code: CODE(), name: 'X', type: 'ASSET', parentId: ctx.expense.id } })).status, 400, 'parent of another type rejected');

    const child = await api('POST', '/accounting/accounts', { ...A(), body: { code: CODE(), name: `Beban Anak ${TAG}`, type: 'EXPENSE', parentId: ctx.expense.id } });
    ok(child, 'child');
    ctx.expenseChild = child.data;
    const cycle = await api('PUT', `/accounting/accounts/${ctx.expense.id}`, { ...A(), body: { parentId: child.data.id } });
    assert.equal(cycle.status, 400, `cycle rejected: ${msg(cycle)}`);

    const income = await api('POST', '/accounting/accounts', { ...A(), body: { code: CODE(), name: `Pendapatan Uji ${TAG}`, type: 'INCOME', reportGroup: 'OTHER_INCOME' } });
    ok(income, 'income account');
    ctx.income = income.data;

    const revenueBefore = (await api('GET', '/accounting/accounts', A())).data.find((a) => a.role === 'SALES_REVENUE');
    const starter = await api('POST', '/accounting/accounts/starter-chart', A());
    ok(starter, 'starter chart');
    const again = await api('POST', '/accounting/accounts/starter-chart', A());
    assert.deepEqual(again.data.created, [], 'starter chart is idempotent');
    const revenueAfter = (await api('GET', '/accounting/accounts', A())).data.find((a) => a.role === 'SALES_REVENUE');
    assert.equal(revenueAfter.name, revenueBefore.name, 'existing accounts are never overwritten');
    assert.equal((await api('PUT', `/accounting/accounts/${ctx.ar.id}`, { ...A(), body: { isActive: false } })).status, 400, 'system accounts cannot be archived');
  });

  await t.test('04. Manual entries: draft has no effect, balanced posting once, validation', async () => {
    const before = await prisma.journalEntry.count({ where: { companyId: ctx.hqId } });
    const e = await entry([line(ctx.expense.id, 100, 0), line(ctx.bankAccount, 0, 100)]);
    ok(e, 'create draft');
    assert.equal(e.data.status, 'DRAFT');
    assert.equal(e.data.isBalanced, true);
    assert.equal(await prisma.journalEntry.count({ where: { companyId: ctx.hqId } }), before, 'drafts do not touch the ledger');

    const results = await Promise.all([1, 2].map(() => api('POST', `/accounting/entries/${e.data.id}/post`, { ...A(), body: { version: e.data.version } })));
    assert.deepEqual(results.map((r) => r.status).sort(), [201, 409], 'concurrent posting: exactly one wins');
    const posted = (await getEntry(e.data.id)).data;
    assert.equal(posted.status, 'POSTED');
    assert.match(posted.entryNumber, /^MISC\/JE\/\d{4}\/\d{6}$/);
    assert.equal(posted.journalEntries.length, 1);
    assert.equal(posted.journalEntries[0].totalDebit, posted.journalEntries[0].totalCredit);
    ctx.entry1 = posted;
    assert.equal((await api('PUT', `/accounting/entries/${e.data.id}`, { ...A(), body: { version: posted.version, reference: 'ubah' } })).status, 400, 'posted entries are immutable');

    const unbalanced = await entry([line(ctx.expense.id, 100, 0), line(ctx.bankAccount, 0, 99.99)]);
    ok(unbalanced, 'unbalanced drafts may be saved');
    assert.equal(unbalanced.data.isBalanced, false);
    const rejected = await postEntry(unbalanced.data.id);
    assert.equal(rejected.status, 400, `unbalanced entry rejected: ${msg(rejected)}`);
    assert.match(rejected.data.message, /not balanced/);

    assert.equal((await entry([line(ctx.ar.id, 10, 0), line(ctx.bankAccount, 0, 10)])).status, 400, 'control accounts are document-only');
    assert.equal((await entry([line(ctx.expense.id, 10, 10), line(ctx.bankAccount, 0, 0)])).status, 400, 'one side per line');
    assert.equal((await entry([line(ctx.expense.id, -1, 0), line(ctx.bankAccount, 0, -1)])).status, 400, 'negative amounts rejected');
    assert.equal((await entry([line(ctx.expense.id, 10, 0), line(ctx.bankAccount, 0, 10)], { journalId: ctx.salesJournal })).status, 400, 'sales journal is document-only');
  });

  await t.test('05. Reversal: mirror entry, single reversal under concurrency', async () => {
    const e = ctx.entry1;
    const results = await Promise.all([1, 2].map(() => api('POST', `/accounting/entries/${e.id}/reverse`, { ...A(), body: { version: e.version, reason: 'Salah akun' } })));
    assert.deepEqual(results.map((r) => r.status).sort(), [201, 409], 'only one reversal');
    const reversed = (await getEntry(e.id)).data;
    assert.equal(reversed.status, 'REVERSED');
    assert.equal(reversed.journalEntries.length, 2);
    assert.equal(reversed.journalEntries[1].reversalOfId, reversed.journalEntries[0].id);
    const net = reversed.journalEntries.flatMap((j) => j.lines).filter((l) => l.accountCode === ctx.expense.code).reduce((s, l) => s + cents(l.debit) - cents(l.credit), 0);
    assert.equal(net, 0, 'reversal cancels the original');
  });

  await t.test('06. Accounting periods block posting everywhere, unlock is controlled', async () => {
    const p = await api('POST', '/accounting/periods', { ...A(), body: { name: `Uji ${TAG} Maret`, startDate: `${Y}-03-01`, endDate: `${Y}-03-31` } });
    ok(p, 'create period');
    ctx.period = p.data.find((x) => x.name === `Uji ${TAG} Maret`);
    assert.equal((await api('POST', '/accounting/periods', { ...A(), body: { name: `Uji ${TAG} overlap`, startDate: `${Y}-03-15`, endDate: `${Y}-04-15` } })).status, 409, 'overlap rejected');
    assert.equal((await api('POST', `/accounting/periods/${ctx.period.id}/lock`, { token: ctx.staff })).status, 403);
    ok(await api('POST', `/accounting/periods/${ctx.period.id}/lock`, A()), 'lock');

    const inLocked = await entry([line(ctx.expense.id, 50, 0), line(ctx.bankAccount, 0, 50)], { date: `${Y}-03-15` });
    ok(inLocked, 'draft in locked period may be saved');
    const blocked = await postEntry(inLocked.data.id);
    assert.equal(blocked.status, 400, 'manual posting into a locked period rejected');
    assert.match(blocked.data.message, /is locked/);

    const inv = await api('POST', '/invoicing/invoices', { ...A(), body: { documentType: 'CUSTOMER_INVOICE', partnerId: ctx.partner, invoiceDate: `${Y}-03-20`, lines: [{ description: 'Jasa', quantity: 1, unitPrice: 10 }] } });
    ok(inv, 'invoice draft');
    assert.equal((await invoicePost(inv.data.id)).status, 400, 'invoice posting respects the period lock');

    assert.equal((await api('POST', `/accounting/periods/${ctx.period.id}/unlock`, { ...A(), body: { reason: 'x' } })).status, 400, 'unlock requires a reason');
    ok(await api('POST', `/accounting/periods/${ctx.period.id}/unlock`, { ...A(), body: { reason: 'Koreksi penutupan bulan' } }), 'unlock');
    ok(await postEntry(inLocked.data.id), 'posting allowed after unlock');
    ok(await invoicePost(inv.data.id), 'invoice posts after unlock');
    ctx.periodInvoice = inv.data.id;
  });

  await t.test('07. General ledger: opening, period, closing, running balance', async () => {
    // Fresh account: Y-02-10 +100 (posted then reversed, reversal dated today), Y-03-15 +50, plus Y-02-25 +30
    const e = await entry([line(ctx.expenseChild.id, 30, 0), line(ctx.bankAccount, 0, 30)], { date: `${Y}-02-25` });
    ok(await postEntry(e.data.id), 'post Y-02-25');
    const e2 = await entry([line(ctx.expenseChild.id, 20, 0), line(ctx.bankAccount, 0, 20)], { date: `${Y}-03-05` });
    ok(await postEntry(e2.data.id), 'post Y-03-05');

    const gl = await api('GET', `/accounting/ledger?accountId=${ctx.expenseChild.id}&dateFrom=${Y}-03-01&dateTo=${Y}-03-31`, A());
    ok(gl, 'ledger');
    assert.equal(gl.data.openingBalance, '30.00');
    assert.equal(gl.data.periodDebit, '20.00');
    assert.equal(gl.data.periodCredit, '0.00');
    assert.equal(gl.data.closingBalance, '50.00');
    assert.equal(gl.data.lines.total, 1);
    assert.equal(gl.data.lines.items[0].runningBalance, '50.00');
    assert.equal(gl.data.lines.items[0].source.kind, 'MANUAL');

    // Boundary days belong to the period regardless of the database session timezone
    const e3 = await entry([line(ctx.expenseChild.id, 7, 0), line(ctx.bankAccount, 0, 7)], { date: `${Y}-04-01` });
    ok(await postEntry(e3.data.id), 'post Y-04-01');
    const e4 = await entry([line(ctx.expenseChild.id, 3, 0), line(ctx.bankAccount, 0, 3)], { date: `${Y}-04-30` });
    ok(await postEntry(e4.data.id), 'post Y-04-30');
    const apr = await api('GET', `/accounting/ledger?accountId=${ctx.expenseChild.id}&dateFrom=${Y}-04-01&dateTo=${Y}-04-30`, A());
    assert.deepEqual([apr.data.openingBalance, apr.data.periodDebit, apr.data.lines.total], ['50.00', '10.00', 2]);
    const mar = await api('GET', `/accounting/ledger?accountId=${ctx.expenseChild.id}&dateFrom=${Y}-03-01&dateTo=${Y}-03-31`, A());
    assert.equal(mar.data.closingBalance, '50.00', 'next-day entry excluded from the period');

    const bank = await api('GET', `/accounting/ledger?accountId=${ctx.bankAccount}&dateFrom=${Y}-01-01&dateTo=${Y}-12-31&limit=2&page=1`, A());
    ok(bank, 'paginated bank ledger');
    assert.ok(bank.data.lines.items.length <= 2);
    const expectedClosing = await ledgerSum(ctx.bankAccount, null, `${Y}-12-31`);
    assert.equal(cents(bank.data.closingBalance), expectedClosing, 'closing equals the sum of posted lines');
    assert.equal((await api('GET', `/accounting/ledger?accountId=${ctx.bankAccount}`, { token: ctx.adminJkt })).status, 404, 'other company account');
  });

  await t.test('08. Trial balance: equal totals and per-account closing from posted lines', async () => {
    const tb = await api('GET', `/accounting/reports/trial-balance?dateFrom=${Y}-03-01&dateTo=${Y}-03-31`, A());
    ok(tb, 'trial balance');
    assert.equal(tb.data.isBalanced, true);
    assert.equal(tb.data.totals.openingDebit, tb.data.totals.openingCredit);
    assert.equal(tb.data.totals.periodDebit, tb.data.totals.periodCredit);
    assert.equal(tb.data.totals.closingDebit, tb.data.totals.closingCredit);
    const row = tb.data.rows.find((r) => r.accountId === ctx.expenseChild.id);
    assert.deepEqual([row.openingDebit, row.periodDebit, row.closingDebit, row.closingCredit], ['30.00', '20.00', '50.00', '0.00'], 'debit-nature sign convention');
    const bankRow = tb.data.rows.find((r) => r.accountId === ctx.bankAccount);
    const closing = await ledgerSum(ctx.bankAccount, null, `${Y}-03-31`);
    assert.equal(cents(bankRow.closingDebit) - cents(bankRow.closingCredit), closing);
  });

  await t.test('09. Profit & loss from posted income and expense only', async () => {
    const e = await entry([line(ctx.bankAccount, 1000, 0), line(ctx.income.id, 0, 1000, 'Pendapatan jasa')], { date: `${Y}-02-20` });
    ok(await postEntry(e.data.id), 'income entry');
    const pl = await api('GET', `/accounting/reports/profit-loss?dateFrom=${Y}-02-01&dateTo=${Y}-03-31&compare=true`, A());
    ok(pl, 'p&l');
    const incomeLine = pl.data.income.find((l) => l.accountId === ctx.income.id);
    assert.equal(incomeLine.amount, '1000.00', 'income shown on its natural side');
    const expenseTotal = pl.data.expense.filter((l) => [ctx.expense.id, ctx.expenseChild.id].includes(l.accountId)).reduce((s, l) => s + cents(l.amount), 0);
    // expense: +100 (Y-02-10, its reversal is dated today), +50 (Y-03-15), +30, +20
    assert.equal(expenseTotal, 20000);
    assert.equal(cents(pl.data.netProfit), cents(pl.data.totalIncome) - cents(pl.data.totalExpense));
    assert.ok(pl.data.compareFrom && pl.data.compareNetProfit !== null, 'comparison period computed');

    const unposted = await api('POST', '/sales/orders', { ...A(), body: { customerId: ctx.partner, lines: [{ productId: ctx.service, quantity: 1, uomId: ctx.svcUom, unitPrice: 999999 }] } });
    ok(await api('POST', `/sales/orders/${unposted.data.id}/confirm`, A()), 'confirm SO');
    const pl2 = await api('GET', `/accounting/reports/profit-loss?dateFrom=${Y}-02-01&dateTo=${Y}-03-31`, A());
    assert.equal(pl2.data.totalIncome, pl.data.totalIncome, 'sales orders are not revenue until invoiced and posted');
  });

  await t.test('10. Balance sheet equation holds and matches the ledger', async () => {
    const bs = await api('GET', `/accounting/reports/balance-sheet?asOf=${Y}-12-31`, A());
    ok(bs, 'balance sheet');
    assert.equal(bs.data.isBalanced, true, `difference ${bs.data.difference}`);
    assert.equal(bs.data.difference, '0.00');
    assert.ok(bs.data.equity.some((l) => l.name.startsWith('Current year earnings')), 'unclosed earnings shown in equity');
    const assetAccounts = await prisma.financialAccount.findMany({ where: { companyId: ctx.hqId, type: 'ASSET' }, select: { id: true } });
    let assets = 0;
    for (const a of assetAccounts) assets += await ledgerSum(a.id, null, `${Y}-12-31`);
    assert.equal(cents(bs.data.totalAssets), assets);
  });

  await t.test('11. Receivable and payable ledgers equal the invoice subledger', async () => {
    const docs = await prisma.invoice.findMany({ where: { companyId: ctx.hqId, status: 'POSTED' }, select: { documentType: true, totalAmount: true, amountPaid: true } });
    const open = (types) => docs.filter((d) => types.includes(d.documentType)).reduce((s, d) => s + cents(d.totalAmount) - cents(d.amountPaid), 0);
    const ar = open(['CUSTOMER_INVOICE']) - open(['CUSTOMER_CREDIT_NOTE']);
    const ap = open(['VENDOR_BILL']) - open(['VENDOR_CREDIT_NOTE']);
    const arLedger = await ledgerSum(ctx.ar.id, null, null);
    assert.equal(arLedger, ar, 'AR ledger = open customer documents');
    assert.equal(0 - (await ledgerSum(ctx.ap.id, null, null)), ap, 'AP ledger = open vendor documents'); // 0 - x: an empty ledger is 0, not -0
    const overview = await api('GET', '/accounting/overview', A());
    ok(overview, 'overview');
    // Overview is as of today, so far-future test documents are excluded
    assert.equal(cents(overview.data.receivable), await ledgerSum(ctx.ar.id, null, new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date())));
    assert.equal(overview.data.ledgerBalanced, true);
  });

  await t.test('12. Bank reconciliation: exact, partial, duplicate, direction, concurrency, unmatch', async () => {
    const mkPaid = async (amount) => {
      const inv = await api('POST', '/invoicing/invoices', { ...A(), body: { documentType: 'CUSTOMER_INVOICE', partnerId: ctx.partner, lines: [{ description: 'Jasa rekon', quantity: 1, unitPrice: amount }] } });
      ok(await invoicePost(inv.data.id), 'post');
      const p = await api('POST', '/invoicing/payments', { ...A(), body: { idempotencyKey: randomUUID(), journalId: ctx.bnk, method: 'BANK_TRANSFER', allocations: [{ invoiceId: inv.data.id, amount }] } });
      ok(p, 'payment');
      return (await prisma.journalEntryLine.findFirst({ where: { entry: { paymentId: p.data.id }, accountId: ctx.bankAccount } })).id;
    };
    const stmt = (lines) => api('POST', '/accounting/bank/statement-lines', { ...A(), body: { journalId: ctx.bnk, lines } });
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date());

    // A run-unique amount: the shared test database holds many earlier same-day bank lines of round amounts
    const amt1 = 3000 + (Date.now() % 900) + 0.37;
    const pay1 = await mkPaid(amt1);
    const s1 = await stmt([{ transactionDate: today, description: 'Transfer masuk', reference: `TRF-${TAG}`, externalId: `EXT-${TAG}-1`, amount: amt1 }]);
    ok(s1, 'statement line');
    const line1 = s1.data.created[0];
    const cands = await api('GET', `/accounting/bank/statement-lines/${line1.id}/candidates`, A());
    ok(cands, 'candidates');
    const exact = cands.data.find((c) => c.entryLineId === pay1);
    assert.ok(exact && exact.isExactMatch, 'payment proposed as exact match');
    const m = await api('POST', '/accounting/bank/matches', { ...A(), body: { statementLineId: line1.id, entryLineId: pay1, amount: amt1 } });
    ok(m, 'match');
    assert.equal(m.data.status, 'RECONCILED');
    assert.equal((await api('POST', '/accounting/bank/matches', { ...A(), body: { statementLineId: line1.id, entryLineId: pay1, amount: 1 } })).status, 400, 'no double reconciliation');

    assert.equal((await stmt([{ transactionDate: today, description: 'Lagi', externalId: `EXT-${TAG}-1`, amount: 3000 }])).status, 409, 'externalId deduplicated');
    const twin = await stmt([{ transactionDate: today, description: 'Transfer masuk', reference: `TRF-${TAG}`, amount: amt1 }]);
    ok(twin, 'identical line without externalId allowed');
    assert.equal(twin.data.possibleDuplicates.length, 1, 'but flagged as possible duplicate');

    // Partial: one 3000 payment reconciled by two statement lines
    const pay2 = await mkPaid(3000);
    const parts = await stmt([
      { transactionDate: today, description: 'Bagian 1', amount: 1000 },
      { transactionDate: today, description: 'Bagian 2', amount: 2000 },
    ]);
    ok(await api('POST', '/accounting/bank/matches', { ...A(), body: { statementLineId: parts.data.created[0].id, entryLineId: pay2, amount: 1000 } }), 'partial 1');
    ok(await api('POST', '/accounting/bank/matches', { ...A(), body: { statementLineId: parts.data.created[1].id, entryLineId: pay2, amount: 2000 } }), 'partial 2');
    const extra = await stmt([{ transactionDate: today, description: 'Lebih', amount: 500 }]);
    assert.equal((await api('POST', '/accounting/bank/matches', { ...A(), body: { statementLineId: extra.data.created[0].id, entryLineId: pay2, amount: 500 } })).status, 400, 'ledger line fully reconciled');

    const out = await stmt([{ transactionDate: today, description: 'Keluar', amount: -3000 }]);
    assert.equal((await api('POST', '/accounting/bank/matches', { ...A(), body: { statementLineId: out.data.created[0].id, entryLineId: pay1, amount: 3000 } })).status, 400, 'direction must match');

    // Concurrency: two statement lines racing for the same 700 ledger line
    const pay3 = await mkPaid(700);
    const race = await stmt([
      { transactionDate: today, description: 'Race A', amount: 700 },
      { transactionDate: today, description: 'Race B', amount: 700 },
    ]);
    const raced = await Promise.all(race.data.created.map((l) => api('POST', '/accounting/bank/matches', { ...A(), body: { statementLineId: l.id, entryLineId: pay3, amount: 700 } })));
    assert.deepEqual(raced.map((r) => r.status).sort(), [201, 400], 'one ledger line cannot be reconciled twice');
    const active = await prisma.bankReconciliationMatch.aggregate({ where: { entryLineId: pay3, status: 'ACTIVE' }, _sum: { amount: true } });
    assert.equal(Number(active._sum.amount), 700);

    const matchId = m.data.matches[0].id;
    const un = await api('POST', `/accounting/bank/matches/${matchId}/unmatch`, A());
    ok(un, 'unmatch');
    assert.equal(un.data.status, 'UNRECONCILED');
    assert.equal((await api('POST', `/accounting/bank/matches/${matchId}/unmatch`, A())).status, 409);
    assert.equal((await api('DELETE', `/accounting/bank/statement-lines/${line1.id}`, A())).status, 400, 'matched history cannot be deleted');

    // A reconciled manual bank entry cannot be reversed
    const fee = await entry([line(ctx.expense.id, 25, 0, 'Biaya admin'), line(ctx.bankAccount, 0, 25, 'Biaya admin')], { date: today });
    ok(await postEntry(fee.data.id), 'post fee');
    const feeLine = await prisma.journalEntryLine.findFirst({ where: { entry: { manualEntry: { id: fee.data.id } }, accountId: ctx.bankAccount } });
    const feeStmt = await stmt([{ transactionDate: today, description: 'Biaya admin', amount: -25 }]);
    ok(await api('POST', '/accounting/bank/matches', { ...A(), body: { statementLineId: feeStmt.data.created[0].id, entryLineId: feeLine.id, amount: 25 } }), 'match fee');
    const fresh = (await getEntry(fee.data.id)).data;
    assert.equal((await api('POST', `/accounting/entries/${fee.data.id}/reverse`, { ...A(), body: { version: fresh.version, reason: 'coba' } })).status, 400);
    ctx.statementLine = feeStmt.data.created[0];
  });

  await t.test('Y1. A match and the reversal of the same entry exclude each other (both take the lock of the entry)', async () => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date());
    const mkPaid = async (amount) => {
      const inv = await api('POST', '/invoicing/invoices', { ...A(), body: { documentType: 'CUSTOMER_INVOICE', partnerId: ctx.partner, lines: [{ description: 'Jasa kunci', quantity: 1, unitPrice: amount }] } });
      ok(await invoicePost(inv.data.id), 'post');
      const pay = await api('POST', '/invoicing/payments', { ...A(), body: { idempotencyKey: randomUUID(), journalId: ctx.bnk, method: 'BANK_TRANSFER', allocations: [{ invoiceId: inv.data.id, amount }] } });
      ok(pay, 'payment');
      const line = await prisma.journalEntryLine.findFirstOrThrow({ where: { entry: { paymentId: pay.data.id }, accountId: ctx.bankAccount } });
      return { payment: pay.data, entryId: line.entryId, lineId: line.id };
    };
    // another transaction holds the entry (as a reversal in progress does) for ~1.6 s
    const holdEntry = (entryId) => prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM mod_acc_journal_entries WHERE id = ${entryId} FOR UPDATE`;
      await sleep(1600);
    }, { timeout: 20000 });

    // the match waits for the entry
    const amt = 7000 + (Date.now() % 900) + 0.41;
    const a = await mkPaid(amt);
    const s = await api('POST', '/accounting/bank/statement-lines', { ...A(), body: { journalId: ctx.bnk, lines: [{ transactionDate: today, description: 'Uji kunci entri', externalId: `EXT-${TAG}-Y1`, amount: amt }] } });
    ok(s, 'statement line');
    const held = holdEntry(a.entryId);
    await sleep(300);
    const t0 = Date.now();
    const matched = await api('POST', '/accounting/bank/matches', { ...A(), body: { statementLineId: s.data.created[0].id, entryLineId: a.lineId, amount: amt } });
    const matchWaited = Date.now() - t0;
    await held;
    ok(matched, 'the match goes through once the entry is free');
    assert.ok(matchWaited >= 1000, `the match waited for the entry lock (waited ${matchWaited} ms)`);

    // the cancel of a payment waits for the entry before it looks for matches
    const b = await mkPaid(amt + 11);
    const held2 = holdEntry(b.entryId);
    await sleep(300);
    const t1 = Date.now();
    const cancelled = await api('POST', `/invoicing/payments/${b.payment.id}/cancel`, { ...A(), body: { version: b.payment.version, reason: 'Uji kunci entri' } });
    const cancelWaited = Date.now() - t1;
    await held2;
    ok(cancelled, 'the cancel goes through once the entry is free');
    assert.ok(cancelWaited >= 1000, `the cancel waited for the entry lock (waited ${cancelWaited} ms)`);
  });

  await t.test('13. Three-way matching: partial receipts and bills, mismatches, approvals, posting block', async () => {
    const po = await api('POST', '/purchase/orders', {
      ...A(),
      body: { vendorId: ctx.partner, lines: [{ productId: ctx.goods, quantity: 10, uomId: ctx.pcs, unitPrice: 500 }, { productId: ctx.service, quantity: 2, uomId: ctx.svcUom, unitPrice: 300 }] },
    });
    ok(po, 'PO');
    ok(await api('POST', `/purchase/orders/${po.data.id}/confirm`, A()), 'confirm PO');
    ctx.po = po.data.id;
    const receipt = (await api('GET', `/inventory/operations?purchaseOrderId=${po.data.id}`, A())).data.items[0];
    const r = (await api('GET', `/inventory/operations/${receipt.id}`, A())).data;
    const v = await api('POST', `/inventory/operations/${r.id}/validate`, { ...A(), body: { version: r.version, lines: [{ lineId: r.lines[0].id, doneQuantity: 4 }] } });
    ok(v, 'receive 4');
    ctx.backorder = v.data.backorder;

    const bill = await api('POST', `/invoicing/integrations/purchase-orders/${po.data.id}/bill`, { ...A(), body: { basis: 'ORDERED', requestKey: randomUUID() } });
    ok(bill, 'bill draft');
    ctx.bill = bill.data.invoice.id;
    let match = await api('GET', `/accounting/matching/bills/${ctx.bill}`, A());
    ok(match, 'evaluate');
    const goodsLine = () => match.data.lines.find((l) => l.productName.startsWith('Barang Akun'));
    const svcLine = () => match.data.lines.find((l) => l.productName.startsWith('Jasa Akun'));
    assert.equal(goodsLine().classification, 'QUANTITY_MISMATCH', 'billing 10 with only 4 received');
    assert.equal(goodsLine().receivedQuantity, '4');
    assert.equal(svcLine().classification, 'MATCHED', 'services compare with ordered quantity');
    const blocked = await invoicePost(ctx.bill);
    assert.equal(blocked.status, 400, 'mismatching bill cannot be posted');
    assert.match(blocked.data.message, /three-way matching/);

    const draft = (await api('GET', `/invoicing/invoices/${ctx.bill}`, A())).data;
    const lines = draft.lines.map((l) => (l.productId === ctx.goods ? { quantity: 4, unitPrice: 510 } : { quantity: Number(l.quantity), unitPrice: Number(l.unitPrice) }));
    ok(await api('PUT', `/invoicing/invoices/${ctx.bill}`, { ...A(), body: { version: draft.version, lines } }), 'bill 4 at a higher price');
    match = await api('GET', `/accounting/matching/bills/${ctx.bill}`, A());
    assert.equal(goodsLine().classification, 'PRICE_MISMATCH');
    assert.equal(match.data.blockingCount, 1);

    assert.equal((await api('POST', '/accounting/matching/approvals', { token: ctx.staff, body: { invoiceLineId: goodsLine().invoiceLineId, reason: 'Kenaikan harga disetujui' } })).status, 403);
    const approve = await api('POST', '/accounting/matching/approvals', { ...A(), body: { invoiceLineId: goodsLine().invoiceLineId, reason: 'Kenaikan harga bahan baku disetujui direksi' } });
    ok(approve, 'approve exception');
    assert.equal(approve.data.blockingCount, 0);
    assert.equal((await api('POST', '/accounting/matching/approvals', { ...A(), body: { invoiceLineId: goodsLine().invoiceLineId, reason: 'Kenaikan harga bahan baku disetujui direksi' } })).status, 409, 'duplicate approval rejected');
    ok(await invoicePost(ctx.bill), 'approved bill posts');

    // Second receipt and second (partial) bill: cumulative quantities
    const bo = (await api('GET', `/inventory/operations/${ctx.backorder.id}`, A())).data;
    ok(await api('POST', `/inventory/operations/${bo.id}/validate`, { ...A(), body: { version: bo.version, lines: [{ lineId: bo.lines[0].id, doneQuantity: 6 }] } }), 'receive remaining 6');
    const bill2 = await api('POST', `/invoicing/integrations/purchase-orders/${po.data.id}/bill`, { ...A(), body: { basis: 'RECEIVED', requestKey: randomUUID() } });
    ok(bill2, 'second bill');
    const m2 = await api('GET', `/accounting/matching/bills/${bill2.data.invoice.id}`, A());
    const g2 = m2.data.lines.find((l) => l.productName.startsWith('Barang Akun'));
    assert.deepEqual([g2.classification, g2.billQuantity, g2.billedOtherQuantity, g2.receivedQuantity], ['MATCHED', '6', '4', '10']);
    ok(await invoicePost(bill2.data.invoice.id), 'post second bill');
    const summary = await api('GET', `/accounting/matching/purchase-orders/${po.data.id}`, A());
    ok(summary, 'PO summary');
    assert.equal(summary.data.status, 'MATCHED');
    assert.equal(summary.data.lines.find((l) => l.productName.startsWith('Barang Akun')).billed, '10');
  });

  await t.test('14. Missing receipt, approval invalidation, tolerances and PO requirement', async () => {
    const po = await api('POST', '/purchase/orders', { ...A(), body: { vendorId: ctx.partner, lines: [{ productId: ctx.goods, quantity: 5, uomId: ctx.pcs, unitPrice: 500 }] } });
    ok(await api('POST', `/purchase/orders/${po.data.id}/confirm`, A()), 'confirm');
    const bill = await api('POST', `/invoicing/integrations/purchase-orders/${po.data.id}/bill`, { ...A(), body: { requestKey: randomUUID() } });
    const id = bill.data.invoice.id;
    let m = await api('GET', `/accounting/matching/bills/${id}`, A());
    assert.equal(m.data.lines[0].classification, 'MISSING_RECEIPT');
    ok(await api('POST', '/accounting/matching/approvals', { ...A(), body: { invoiceLineId: m.data.lines[0].invoiceLineId, reason: 'Barang langsung dikirim ke proyek' } }), 'approve');
    const draft = (await api('GET', `/invoicing/invoices/${id}`, A())).data;
    ok(await api('PUT', `/invoicing/invoices/${id}`, { ...A(), body: { version: draft.version, lines: [{ quantity: 4, unitPrice: 500 }] } }), 'edit after approval');
    m = await api('GET', `/accounting/matching/bills/${id}`, A());
    assert.equal(m.data.lines[0].approved, false, 'changed situation invalidates the approval');
    assert.equal((await invoicePost(id)).status, 400);

    // Tolerance: 2% price difference accepted with a 5% policy
    const p1 = await api('POST', '/purchase/orders', { ...A(), body: { vendorId: ctx.partner, lines: [{ productId: ctx.service, quantity: 1, uomId: ctx.svcUom, unitPrice: 1000 }] } });
    ok(await api('POST', `/purchase/orders/${p1.data.id}/confirm`, A()), 'confirm service PO');
    const b1 = await api('POST', `/invoicing/integrations/purchase-orders/${p1.data.id}/bill`, { ...A(), body: { requestKey: randomUUID() } });
    const d1 = (await api('GET', `/invoicing/invoices/${b1.data.invoice.id}`, A())).data;
    ok(await api('PUT', `/invoicing/invoices/${d1.id}`, { ...A(), body: { version: d1.version, lines: [{ quantity: 1, unitPrice: 1020 }] } }), 'price +2%');
    assert.equal((await api('GET', `/accounting/matching/bills/${d1.id}`, A())).data.lines[0].classification, 'PRICE_MISMATCH', 'strict by default');
    assert.equal((await api('PUT', '/accounting/matching/policy', { token: ctx.staff, body: { quantityTolerancePercent: 0, priceTolerancePercent: 5, blockPosting: true, requirePurchaseOrder: false } })).status, 403);
    ok(await api('PUT', '/accounting/matching/policy', { ...A(), body: { quantityTolerancePercent: 0, priceTolerancePercent: 5, blockPosting: true, requirePurchaseOrder: false } }), 'tolerance policy');
    assert.equal((await api('GET', `/accounting/matching/bills/${d1.id}`, A())).data.lines[0].classification, 'MATCHED');
    ok(await invoicePost(d1.id), 'within tolerance posts');

    // Manual bill without PO: informational unless the policy requires a PO
    const manual = await api('POST', '/invoicing/invoices', { ...A(), body: { documentType: 'VENDOR_BILL', partnerId: ctx.partner, lines: [{ description: 'Sewa', quantity: 1, unitPrice: 100 }] } });
    assert.equal((await api('GET', `/accounting/matching/bills/${manual.data.id}`, A())).data.overall, 'MISSING_PURCHASE_ORDER');
    ok(await api('PUT', '/accounting/matching/policy', { ...A(), body: { quantityTolerancePercent: 0, priceTolerancePercent: 0, blockPosting: true, requirePurchaseOrder: true } }), 'require PO');
    assert.equal((await invoicePost(manual.data.id)).status, 400, 'PO required by policy');
    ok(await api('PUT', '/accounting/matching/policy', { ...A(), body: { quantityTolerancePercent: 0, priceTolerancePercent: 0, blockPosting: true, requirePurchaseOrder: false } }), 'reset policy');
    ok(await invoicePost(manual.data.id), 'manual bill posts with default policy');
  });

  await t.test('15. Company and tenant isolation', async () => {
    assert.equal((await getEntry(ctx.entry1.id, ctx.adminJkt)).status, 404);
    assert.equal((await api('GET', `/accounting/accounts/${ctx.expense.id}`, { token: ctx.adminJkt })).status, 404);
    assert.equal((await api('GET', `/accounting/matching/bills/${ctx.bill}`, { token: ctx.adminJkt })).status, 404);
    assert.equal((await api('POST', '/accounting/bank/matches/' + randomUUID() + '/unmatch', { token: ctx.adminJkt })).status, 404);
    const jktEntry = await api('POST', '/accounting/entries', { token: ctx.adminJkt, body: { journalId: ctx.misc, date: `${Y}-01-05`, reference: 'Lintas', lines: [line(ctx.expense.id, 1, 0), line(ctx.bankAccount, 0, 1)] } });
    assert.equal(jktEntry.status, 400, 'HQ journal/accounts cannot be used from JKT01');
    const foreignTenant = await prisma.tenant.create({ data: { slug: `acc-${TAG.toLowerCase()}`, name: `T ${TAG}` } });
    const foreignCompany = await prisma.company.create({ data: { tenantId: foreignTenant.id, code: 'X', name: 'X' } });
    const foreignAccount = await prisma.financialAccount.create({ data: { tenantId: foreignTenant.id, companyId: foreignCompany.id, code: '1000', name: 'Asing', type: 'ASSET' } });
    assert.equal((await api('GET', `/accounting/accounts/${foreignAccount.id}`, A())).status, 404);
    assert.equal((await api('GET', `/accounting/ledger?accountId=${foreignAccount.id}`, A())).status, 404);
    await prisma.financialAccount.delete({ where: { id: foreignAccount.id } });
    await prisma.company.delete({ where: { id: foreignCompany.id } });
    await prisma.tenant.delete({ where: { id: foreignTenant.id } });
  });

  await t.test('16. RBAC: employee drafts entries but cannot post, reconcile or read reports', async () => {
    const journals = (await api('GET', '/accounting/journals', { token: ctx.staff })).data;
    const accounts = (await api('GET', '/accounting/accounts', { token: ctx.staff })).data;
    const misc = journals.find((j) => j.code === 'MISC');
    const bankAcc = journals.find((j) => j.code === 'BNK').defaultAccountId;
    const exp = accounts.find((a) => a.type === 'EXPENSE');
    const d = await api('POST', '/accounting/entries', { token: ctx.staff, body: { journalId: misc.id, date: `${Y}-01-05`, reference: `Staf ${TAG}`, lines: [line(exp.id, 5, 0), line(bankAcc, 0, 5)] } });
    ok(d, 'employee drafts');
    assert.equal((await api('POST', `/accounting/entries/${d.data.id}/post`, { token: ctx.staff, body: { version: d.data.version } })).status, 403);
    assert.equal((await api('GET', '/accounting/reports/balance-sheet', { token: ctx.staff })).status, 403);
    assert.equal((await api('POST', '/accounting/bank/statement-lines', { token: ctx.staff, body: { journalId: journals.find((j) => j.code === 'BNK').id, lines: [{ transactionDate: `${Y}-01-05`, description: 'x', amount: 1 }] } })).status, 403);
    assert.equal((await api('PUT', `/accounting/journals/${misc.id}`, { token: ctx.staff, body: { name: 'x' } })).status, 403);
    ok(await api('POST', `/accounting/entries/${d.data.id}/cancel`, { token: ctx.staff, body: { version: d.data.version } }), 'employee cancels own draft');
  });

  await t.test('17. Disabled module: endpoints blocked and bill matching hook inactive', async () => {
    const po = await api('POST', '/purchase/orders', { ...A(), body: { vendorId: ctx.partner, lines: [{ productId: ctx.goods, quantity: 3, uomId: ctx.pcs, unitPrice: 500 }] } });
    ok(await api('POST', `/purchase/orders/${po.data.id}/confirm`, A()), 'confirm');
    const bill = await api('POST', `/invoicing/integrations/purchase-orders/${po.data.id}/bill`, { ...A(), body: { requestKey: randomUUID() } });
    const mods = moduleToggler((method, path) => api(method, path, A()));
    try {
      ok(await mods.disableWithDependents('accounting'), 'disable accounting (and the modules that depend on it)');
      assert.equal((await api('GET', '/accounting/overview', A())).status, 403);
      ok(await invoicePost(bill.data.invoice.id), 'without Accounting, Invoicing posts as in Phase 11');
    } finally {
      await mods.restore();
    }
    ok(await api('GET', '/accounting/overview', A()), 'restored');
  });

  await t.test('18. Audit trail and overall ledger integrity', async () => {
    const actions = (await prisma.auditLog.findMany({ where: { tenantId: ctx.tenantId, action: { startsWith: 'accounting.' }, timestamp: { gte: new Date(Date.now() - 3600e3) } }, select: { action: true, userId: true } }));
    for (const a of ['accounting.account.created', 'accounting.entry.posted', 'accounting.entry.reversed', 'accounting.period.locked', 'accounting.period.unlocked', 'accounting.bank.matched', 'accounting.bank.unmatched', 'accounting.matching.exception_approved', 'accounting.matching.policy_updated']) {
      assert.ok(actions.some((x) => x.action === a), `${a} audited`);
    }
    assert.ok(actions.every((a) => a.userId), 'actor recorded');
    const totals = await prisma.journalEntryLine.aggregate({ where: { companyId: ctx.hqId }, _sum: { debit: true, credit: true } });
    assert.equal(cents(totals._sum.debit), cents(totals._sum.credit), 'whole company ledger balanced');
  });
});
