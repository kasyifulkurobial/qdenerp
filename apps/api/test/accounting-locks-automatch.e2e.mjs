// Odoo 19 lock dates (fiscal year, tax, sales, purchase, hard), income and expense starting over with the fiscal year in the trial
// balance, and the automatic matching of bank statement lines.
//
//   DATABASE_URL=...nusa_erp_test API_URL=http://127.0.0.1:4100/api/v1 node --test test/accounting-locks-automatch.e2e.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { PrismaClient } from '@prisma/client';

const BASE_URL = process.env.API_URL || 'http://127.0.0.1:4100/api/v1';
if (!/_test\b|_test\?/.test(process.env.DATABASE_URL || '')) {
  throw new Error('accounting-locks-automatch.e2e.mjs refuses to run: DATABASE_URL must point to an isolated *_test database.');
}

const prisma = new PrismaClient();
const TAG = Date.now().toString(36).slice(-5).toUpperCase();
const TODAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date());
const Y = 2033; // far from the other suites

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
const cents = (v) => Math.round(Number(v) * 100);

test('Lock dates, fiscal year in the trial balance, automatic matching', async (t) => {
  const ctx = { entries: [], invoices: [], accounts: [], contacts: [] };
  const A = () => ({ token: ctx.admin });

  t.after(async () => {
    try {
      const lines = await prisma.bankStatementLine.findMany({ where: { description: { startsWith: `Uji ${TAG}` } }, select: { id: true } });
      const manual = await prisma.manualEntry.findMany({ where: { id: { in: ctx.entries } }, select: { journalEntryId: true } });
      const invEntries = (await prisma.journalEntry.findMany({ where: { invoiceId: { in: ctx.invoices } }, select: { id: true } })).map((e) => e.id);
      const base = [...manual.map((m) => m.journalEntryId).filter(Boolean), ...invEntries];
      const revs = (await prisma.journalEntry.findMany({ where: { reversalOfId: { in: base } }, select: { id: true } })).map((e) => e.id);
      const all = [...base, ...revs];
      await prisma.bankReconciliationMatch.deleteMany({ where: { OR: [{ statementLineId: { in: lines.map((l) => l.id) } }, { entryLine: { entryId: { in: all } } }] } });
      await prisma.bankStatementLine.deleteMany({ where: { id: { in: lines.map((l) => l.id) } } });
      await prisma.analyticLine.deleteMany({ where: { entryId: { in: all } } });
      await prisma.journalEntryLine.deleteMany({ where: { entryId: { in: all } } });
      await prisma.journalEntry.updateMany({ where: { id: { in: all } }, data: { reversalOfId: null } });
      await prisma.manualEntry.deleteMany({ where: { id: { in: ctx.entries } } });
      await prisma.journalEntry.deleteMany({ where: { id: { in: all } } });
      await prisma.invoiceLine.deleteMany({ where: { invoiceId: { in: ctx.invoices } } });
      await prisma.invoice.deleteMany({ where: { id: { in: ctx.invoices } } });
      await prisma.accountingLockDates.deleteMany({ where: { companyId: ctx.hq } });
      await prisma.financialAccount.deleteMany({ where: { id: { in: ctx.accounts } } });
      await prisma.contact.deleteMany({ where: { id: { in: ctx.contacts } } });
      if (ctx.originalProfile) await prisma.company.update({ where: { id: ctx.hq }, data: ctx.originalProfile });
    } catch (e) {
      console.warn('Cleanup error:', e);
    }
    await prisma.$disconnect();
  });

  const setLocks = (body) => api('PUT', '/accounting/lock-dates', { ...A(), body });
  const clearLocks = () => setLocks({ fiscalLockDate: null, taxLockDate: null, saleLockDate: null, purchaseLockDate: null });
  const entry = async (date, debitAccount, creditAccount, amount, extra = {}) => {
    const r = await api('POST', '/accounting/entries', { ...A(), body: { journalId: ctx.misc, date, reference: `Uji ${TAG}`, lines: [{ accountId: debitAccount, label: 'Uji', debit: amount, credit: 0 }, { accountId: creditAccount, label: 'Uji', debit: 0, credit: amount }], ...extra } });
    ok(r, 'entry');
    ctx.entries.push(r.data.id);
    return r.data;
  };
  const post = (e) => api('POST', `/accounting/entries/${e.id}/post`, { ...A(), body: { version: e.version } });
  const invoice = async (type, date, tax = false) => {
    const r = await api('POST', '/invoicing/invoices', { ...A(), body: { documentType: type, partnerId: ctx.partner, invoiceDate: date, dueDate: date, ...(type === 'VENDOR_BILL' ? { vendorReference: `V-${Math.random().toString(36).slice(2, 8)}` } : {}), lines: [{ description: 'Jasa', quantity: 1, unitPrice: 1000, ...(tax ? { taxCodeId: ctx.ppn } : {}) }] } });
    ok(r, 'invoice');
    ctx.invoices.push(r.data.id);
    return r.data;
  };
  const postInv = (inv) => api('POST', `/invoicing/invoices/${inv.id}/post`, { ...A(), body: { version: inv.version } });

  await t.test('0. Setup', async () => {
    const login = (await api('POST', '/auth/login', { body: { email: 'admin@nusa.erp', password: 'Admin123!' } })).data;
    ctx.admin = login.token;
    ctx.tenantId = login.session.tenant.id;
    ctx.hq = login.session.activeCompany.id;
    for (const moduleId of ['invoicing', 'accounting']) {
      await prisma.moduleInstallation.upsert({ where: { tenantId_moduleId: { tenantId: ctx.tenantId, moduleId } }, create: { tenantId: ctx.tenantId, moduleId, status: 'INSTALLED', installedVersion: '1.0.0' }, update: { status: 'INSTALLED' } });
    }
    const hq = await prisma.company.findUniqueOrThrow({ where: { id: ctx.hq } });
    ctx.originalProfile = { npwp: hq.npwp, nitku: hq.nitku, isPkp: hq.isPkp };
    await prisma.company.update({ where: { id: ctx.hq }, data: { npwp: '0012345678901000', isPkp: true } });
    ctx.ppn = (await api('GET', '/taxes', A())).data.find((c) => c.code === 'PPN12-K')?.id;
    const journals = (await api('GET', '/accounting/journals', A())).data;
    ctx.misc = journals.find((j) => j.code === 'MISC').id;
    ctx.bnk = journals.find((j) => j.code === 'BNK').id;
    ctx.bankAccount = journals.find((j) => j.code === 'BNK').defaultAccountId;
    const mk = async (type, label, n) => {
      const r = await api('POST', '/accounting/accounts', { ...A(), body: { code: `8${String(Date.now()).slice(-5)}${n}`.slice(0, 7), name: `${label} Uji ${TAG}`, type } });
      ok(r, label);
      ctx.accounts.push(r.data.id);
      return r.data;
    };
    ctx.expense = await mk('EXPENSE', 'Beban', '1');
    ctx.income = await mk('INCOME', 'Pendapatan', '2');
    ctx.partner = (await prisma.contact.create({ data: { tenantId: ctx.tenantId, companyId: ctx.hq, type: 'COMPANY', name: `PT Kunci ${TAG}`, isCustomer: true, isVendor: true } })).id;
    ctx.contacts.push(ctx.partner);
    await clearLocks();
  });

  await t.test('1. The fiscal lock date stops every posting on or before it, and the reversal of what was posted before', async () => {
    const before = await entry(`${Y}-03-10`, ctx.expense.id, ctx.bankAccount, 100);
    ok(await post(before), 'posted while nothing is locked');
    ok(await setLocks({ fiscalLockDate: `${Y}-03-31` }), 'set the fiscal lock date');
    assert.equal((await api('GET', '/accounting/lock-dates', A())).data.fiscalLockDate, `${Y}-03-31`);
    const inside = await entry(`${Y}-03-15`, ctx.expense.id, ctx.bankAccount, 50);
    const refused = await post(inside);
    assert.equal(refused.status, 400, JSON.stringify(refused.data));
    assert.match(JSON.stringify(refused.data), /fiscal year lock date/);
    ok(await post(await entry(`${Y}-04-05`, ctx.expense.id, ctx.bankAccount, 50)), 'the day after the lock date is open');
    const cur = (await api('GET', `/accounting/entries/${before.id}`, A())).data;
    const rev = await api('POST', `/accounting/entries/${before.id}/reverse`, { ...A(), body: { version: cur.version, reason: 'Uji kunci' } });
    assert.equal(rev.status, 400, 'an entry on a locked date cannot be reversed');
    const staff = (await api('POST', '/auth/login', { body: { email: 'staff@nusa.erp', password: 'Staff123!' } })).data;
    assert.equal((await api('PUT', '/accounting/lock-dates', { token: staff.token, body: { fiscalLockDate: null } })).status, 403, 'changing lock dates needs the permission');
    ok(await clearLocks(), 'clear');
    ok(await post(inside), 'the same entry posts once the lock is cleared');
  });

  await t.test('2. The sales and purchase lock dates only stop their own journals', async () => {
    ok(await setLocks({ saleLockDate: `${Y}-06-30` }), 'sales lock');
    const sale = await invoice('CUSTOMER_INVOICE', `${Y}-05-05`);
    const blocked = await postInv(sale);
    assert.equal(blocked.status, 400);
    assert.match(JSON.stringify(blocked.data), /sales lock date/);
    const bill = await invoice('VENDOR_BILL', `${Y}-05-05`);
    ok(await postInv(bill), 'a vendor bill of the same day is not a sales document');
    ok(await setLocks({ saleLockDate: null, purchaseLockDate: `${Y}-06-30` }), 'purchase lock');
    assert.equal((await postInv(await invoice('VENDOR_BILL', `${Y}-05-06`))).status, 400);
    ok(await postInv(sale), 'and the sale posts now');
    ok(await clearLocks(), 'clear');
  });

  await t.test('3. The tax lock date stops entries with PPN only', async () => {
    assert.ok(ctx.ppn, 'the PPN code exists');
    ok(await setLocks({ taxLockDate: `${Y}-09-30` }), 'tax lock');
    const taxed = await invoice('CUSTOMER_INVOICE', `${Y}-08-01`, true);
    const blocked = await postInv(taxed);
    assert.equal(blocked.status, 400);
    assert.match(JSON.stringify(blocked.data), /tax lock date/);
    ok(await postInv(await invoice('CUSTOMER_INVOICE', `${Y}-08-02`, false)), 'an invoice without tax is not affected');
    ok(await clearLocks(), 'clear');
  });

  await t.test('4. The hard lock date holds for everyone and only moves forward', async () => {
    ok(await setLocks({ hardLockDate: '2001-01-01' }), 'hard lock');
    assert.equal((await setLocks({ hardLockDate: '2000-01-01' })).status, 400, 'not back');
    assert.equal((await setLocks({ hardLockDate: null })).status, 400, 'not away');
    assert.equal((await setLocks({ hardLockDate: `${Y + 5}-01-01` })).status, 400, 'not in the future');
    const old = await entry('2001-01-01', ctx.expense.id, ctx.bankAccount, 10);
    const blocked = await post(old);
    assert.equal(blocked.status, 400);
    assert.match(JSON.stringify(blocked.data), /hard lock date/);
    ok(await setLocks({ hardLockDate: '2001-06-30' }), 'forward is fine');
    assert.equal((await api('GET', '/accounting/lock-dates', A())).data.hardLockDate, '2001-06-30');
  });

  await t.test('5. Income and expense start over with the fiscal year in the trial balance', async () => {
    await prisma.accountingLockDates.deleteMany({ where: { companyId: ctx.hq } }); // the hard lock of the test above ends here
    const row = (tb, id) => tb.rows.find((r) => r.accountId === id);
    // the entries of March and April 2033 are already on the expense account
    const sameYear = (await api('GET', `/accounting/reports/trial-balance?dateFrom=${Y}-05-01&dateTo=${Y}-05-31`, A())).data;
    assert.equal(sameYear.isBalanced, true);
    const mine = row(sameYear, ctx.expense.id);
    assert.ok(mine && cents(mine.openingDebit) > 0, 'within the year the opening balance carries what the year made before');
    const nextYear = (await api('GET', `/accounting/reports/trial-balance?dateFrom=${Y + 1}-01-01&dateTo=${Y + 1}-03-31`, A())).data;
    assert.equal(nextYear.isBalanced, true, 'opening, period and closing totals stay equal');
    assert.equal(row(nextYear, ctx.expense.id), undefined, 'a new fiscal year starts with income and expense at zero');
    const previous = nextYear.rows.find((r) => r.name === 'Previous years unallocated earnings');
    assert.ok(previous, 'what the years before made is one line of equity');
    assert.ok(cents(previous.openingDebit) >= cents(mine.openingDebit), 'it holds at least the expenses of 2033');
    assert.equal(previous.closingDebit, previous.openingDebit, 'and does not move during the year');
  });

  await t.test('6. Automatic matching matches what is unambiguous and leaves the rest', async () => {
    const amount = 7000 + (Date.now() % 900) + 0.31;
    const dup = amount + 1111;
    const money = (n) => Math.round(n * 100) / 100;
    const bankEntry = async (value) => post(await entry(TODAY, ctx.bankAccount, ctx.income.id, money(value)));
    ok(await bankEntry(amount), 'one receipt of the amount');
    ok(await bankEntry(dup), 'two receipts of another amount');
    ok(await bankEntry(dup), 'the second one');
    const stmt = async (description, value) => {
      const r = await api('POST', '/accounting/bank/statement-lines', { ...A(), body: { journalId: ctx.bnk, lines: [{ transactionDate: TODAY, description: `Uji ${TAG} ${description}`, amount: money(value) }] } });
      ok(r, 'statement line');
      return r.data.created[0];
    };
    const single = await stmt('satu', amount);
    const twin = await stmt('ganda', dup);
    const none = await stmt('tanpa', 99999.17);
    const res = await api('POST', '/accounting/bank/auto-match', { ...A(), body: { journalId: ctx.bnk } });
    ok(res, 'auto match');
    assert.ok(res.data.matched >= 1);
    assert.ok(res.data.ambiguous >= 1);
    assert.ok(res.data.notFound >= 1);
    const status = async (id) => (await api('GET', `/accounting/bank/statement-lines/${id}`, A())).data.status;
    assert.equal(await status(single.id), 'RECONCILED', 'the unambiguous line is matched');
    assert.equal(await status(twin.id), 'UNRECONCILED', 'two candidates: a person decides');
    assert.equal(await status(none.id), 'UNRECONCILED', 'no candidate');
  });
});
