// Reconciliation models (Odoo account.reconcile.model, the "button" kind): the entry that settles a bank statement line nothing
// else explains, posted and matched in one step.
//
//   DATABASE_URL=...nusa_erp_test API_URL=http://127.0.0.1:4100/api/v1 node --test test/reconcile-models.e2e.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { PrismaClient } from '@prisma/client';

const BASE_URL = process.env.API_URL || 'http://127.0.0.1:4100/api/v1';
if (!/_test\b|_test\?/.test(process.env.DATABASE_URL || '')) {
  throw new Error('reconcile-models.e2e.mjs refuses to run: DATABASE_URL must point to an isolated *_test database.');
}

const prisma = new PrismaClient();
const TAG = Date.now().toString(36).slice(-5).toUpperCase();
const TODAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date());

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

test('Reconciliation models', async (t) => {
  const ctx = { accounts: [] };
  const A = () => ({ token: ctx.admin });

  t.after(async () => {
    try {
      const lines = await prisma.bankStatementLine.findMany({ where: { description: { startsWith: `Uji ${TAG}` } }, select: { id: true } });
      const lineIds = lines.map((l) => l.id);
      const direct = (await prisma.journalEntry.findMany({ where: { reference: { contains: `Uji ${TAG}` } }, select: { id: true } })).map((e) => e.id);
      // a reversed entry also has its mirror (reference "Pembalikan ..."): take both, unlink the mirrors first
      const mirrors = (await prisma.journalEntry.findMany({ where: { reversalOfId: { in: direct } }, select: { id: true } })).map((e) => e.id);
      const entries = [...direct, ...mirrors];
      await prisma.journalEntry.updateMany({ where: { id: { in: mirrors } }, data: { reversalOfId: null } });
      await prisma.bankReconciliationMatch.deleteMany({ where: { OR: [{ statementLineId: { in: lineIds } }, { entryLine: { entryId: { in: entries } } }] } });
      await prisma.bankStatementLine.deleteMany({ where: { id: { in: lineIds } } });
      await prisma.journalEntryLine.deleteMany({ where: { entryId: { in: entries } } });
      await prisma.journalEntry.deleteMany({ where: { id: { in: entries } } });
      const models = await prisma.reconcileModel.findMany({ where: { name: { startsWith: `Uji ${TAG}` } }, select: { id: true } });
      await prisma.reconcileModel.deleteMany({ where: { id: { in: models.map((m) => m.id) } } });
      await prisma.financialAccount.deleteMany({ where: { id: { in: ctx.accounts } } });
    } catch (e) {
      console.warn('Cleanup error:', e);
    }
    await prisma.$disconnect();
  });

  const model = (name, lines, extra = {}) => api('POST', '/accounting/reconcile-models', { ...A(), body: { name: `Uji ${TAG} ${name}`, lines, ...extra } });
  const statement = async (description, amount) => {
    const r = await api('POST', '/accounting/bank/statement-lines', { ...A(), body: { journalId: ctx.bnk, lines: [{ transactionDate: TODAY, description: `Uji ${TAG} ${description}`, amount }] } });
    ok(r, 'statement line');
    return r.data.created[0];
  };
  const apply = (lineId, modelId) => api('POST', `/accounting/bank/statement-lines/${lineId}/apply-model`, { ...A(), body: { modelId } });
  const entryOf = async (matchEntryNumber) => {
    const e = await prisma.journalEntry.findFirstOrThrow({ where: { entryNumber: matchEntryNumber }, include: { lines: true } });
    return e;
  };

  await t.test('0. Setup', async () => {
    const login = (await api('POST', '/auth/login', { body: { email: 'admin@nusa.erp', password: 'Admin123!' } })).data;
    ctx.admin = login.token;
    ctx.tenantId = login.session.tenant.id;
    for (const moduleId of ['invoicing', 'accounting']) {
      await prisma.moduleInstallation.upsert({ where: { tenantId_moduleId: { tenantId: ctx.tenantId, moduleId } }, create: { tenantId: ctx.tenantId, moduleId, status: 'INSTALLED', installedVersion: '1.0.0' }, update: { status: 'INSTALLED' } });
    }
    const journals = (await api('GET', '/accounting/journals', A())).data;
    const bnk = journals.find((j) => j.code === 'BNK');
    ctx.bnk = bnk.id;
    ctx.bankAccount = bnk.defaultAccountId;
    ctx.csh = journals.find((j) => j.code === 'CSH')?.id;
    const accounts = (await api('GET', '/accounting/accounts', A())).data;
    ctx.ar = accounts.find((a) => a.role === 'RECEIVABLE');
    const mk = async (type, label) => {
      const r = await api('POST', '/accounting/accounts', { ...A(), body: { code: `9${String(Date.now()).slice(-5)}${type === 'INCOME' ? '1' : '2'}`.slice(0, 7), name: `${label} Uji ${TAG}`, type } });
      ok(r, label);
      ctx.accounts.push(r.data.id);
      return r.data;
    };
    ctx.expense = await mk('EXPENSE', 'Biaya admin bank');
    ctx.income = await mk('INCOME', 'Bunga bank');
    ctx.income2 = await mk('INCOME', 'Pendapatan lain');
  });

  await t.test('1. A model needs sound accounts and lines that make the whole amount', async () => {
    const wrongSum = await model('salah', [{ accountId: ctx.expense.id, amountType: 'PERCENTAGE', amount: 60 }, { accountId: ctx.income.id, amountType: 'PERCENTAGE', amount: 30 }]);
    assert.equal(wrongSum.status, 400, 'percentages must make 100%');
    assert.match(JSON.stringify(wrongSum.data), /100%/);
    const control = await model('kontrol', [{ accountId: ctx.ar.id, amountType: 'PERCENTAGE', amount: 100 }]);
    assert.equal(control.status, 400, 'not a receivable account');
    const bank = await model('bank', [{ accountId: ctx.bankAccount, amountType: 'PERCENTAGE', amount: 100 }]);
    assert.equal(bank.status, 400, 'not the bank account itself');
    const good = await model('biaya admin', [{ accountId: ctx.expense.id, label: 'Biaya administrasi', amountType: 'PERCENTAGE', amount: 100 }]);
    ok(good, 'a one-line model');
    ctx.charges = good.data;
    assert.equal(good.data.lines[0].accountCode, ctx.expense.code);
    assert.equal((await model('biaya admin', [{ accountId: ctx.expense.id, amountType: 'PERCENTAGE', amount: 100 }])).status, 409, 'names are unique');
    const listed = (await api('GET', '/accounting/reconcile-models', A())).data;
    assert.ok(listed.some((m) => m.id === good.data.id));
  });

  await t.test('2. Applying a model posts the entry and reconciles the line in one step', async () => {
    const line = await statement('biaya admin', -2500);
    const done = await apply(line.id, ctx.charges.id);
    ok(done, 'apply');
    assert.equal(done.data.status, 'RECONCILED');
    assert.equal(done.data.remaining, '0.00');
    assert.equal(done.data.matches.length, 1);
    const entry = await entryOf(done.data.matches[0].entryNumber);
    const bankLeg = entry.lines.find((l) => l.accountId === ctx.bankAccount);
    const expenseLeg = entry.lines.find((l) => l.accountId === ctx.expense.id);
    assert.equal(cents(bankLeg.credit), 250000, 'money out: Cr bank');
    assert.equal(cents(expenseLeg.debit), 250000, 'Dr the expense of the model');
    assert.equal(expenseLeg.label, 'Biaya administrasi');
    assert.equal((await apply(line.id, ctx.charges.id)).status, 400, 'nothing left to reconcile');

    // unmatching puts the line back and reverses the entry the model posted (Odoo: unreconciling a write-off removes its move)
    const undone = await api('POST', `/accounting/bank/matches/${done.data.matches[0].id}/unmatch`, A());
    ok(undone, 'unmatch');
    assert.equal(undone.data.status, 'UNRECONCILED');
    const reversed = await prisma.journalEntry.count({ where: { reversalOf: { sourceKey: { startsWith: `bank-model:${line.id}:` } } } });
    assert.equal(reversed, 1, 'the entry of the model was reversed');
    // applying the model again posts one fresh entry, so the books carry one net entry for one statement line
    ok(await apply(line.id, ctx.charges.id), 'apply again');
    const open = await prisma.journalEntry.count({ where: { sourceKey: { startsWith: `bank-model:${line.id}:` }, reversalOfId: null, reversedBy: { is: null } } });
    assert.equal(open, 1, 'exactly one entry of the model is left standing');
  });

  await t.test('Z17. Removing a model match locks the entry before it decides what to reverse (an entry reversed meanwhile is not reversed twice)', async () => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const line = await statement('biaya admin', -2500);
    const done = await apply(line.id, ctx.charges.id);
    ok(done, 'apply');
    const entry = await entryOf(done.data.matches[0].entryNumber);
    // another transaction holds the entry and reverses it (as a manual reversal would) while the unmatch is on its way
    const reverser = prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM mod_acc_journal_entries WHERE id = ${entry.id} FOR UPDATE`;
      await sleep(1500);
      await tx.journalEntry.create({
        data: {
          tenantId: entry.tenantId, companyId: entry.companyId, journalId: entry.journalId, entryNumber: `ZREV-${TAG}`, sourceKey: `${entry.sourceKey}:reversal`,
          date: entry.date, reference: 'Pembalikan uji Z17', reversalOfId: entry.id, totalDebit: entry.totalCredit, totalCredit: entry.totalDebit,
        },
      });
    }, { timeout: 20000 });
    await sleep(300);
    const undone = await api('POST', `/accounting/bank/matches/${done.data.matches[0].id}/unmatch`, A());
    await reverser;
    ok(undone, 'the unmatch sees the entry as reversed once the lock is free and does not reverse it again');
    assert.equal(await prisma.journalEntry.count({ where: { reversalOfId: entry.id } }), 1, 'one reversal, not two');
    await prisma.journalEntry.deleteMany({ where: { entryNumber: `ZREV-${TAG}` } });
  });

  await t.test('3. Percentages split what is left; money in is credited', async () => {
    const split = await model('bunga', [{ accountId: ctx.income.id, label: 'Bunga', amountType: 'PERCENTAGE', amount: 70 }, { accountId: ctx.income2.id, amountType: 'PERCENTAGE', amount: 30 }]);
    ok(split, 'two-line model');
    const line = await statement('bunga', 1001);
    const done = await apply(line.id, split.data.id);
    ok(done, 'apply');
    assert.equal(done.data.status, 'RECONCILED');
    const entry = await entryOf(done.data.matches[0].entryNumber);
    const credit = (accountId) => cents(entry.lines.find((l) => l.accountId === accountId)?.credit ?? 0);
    assert.equal(credit(ctx.income.id) + credit(ctx.income2.id), 100100, 'the whole line is explained, the rounding cent included');
    assert.equal(credit(ctx.income.id), 70070);
    assert.equal(cents(entry.lines.find((l) => l.accountId === ctx.bankAccount).debit), 100100, 'money in: Dr bank');
  });

  await t.test('4. Fixed amounts have to make the whole line; a model can belong to one journal', async () => {
    const fixed = await model('tetap', [{ accountId: ctx.expense.id, amountType: 'FIXED', amount: 300 }]);
    ok(fixed, 'a fixed model');
    const line = await statement('tetap', -1000);
    const short = await apply(line.id, fixed.data.id);
    assert.equal(short.status, 400);
    assert.match(JSON.stringify(short.data), /left on the statement line/);
    assert.equal((await api('GET', `/accounting/bank/statement-lines/${line.id}`, A())).data.status, 'UNRECONCILED', 'nothing was posted');
    if (ctx.csh) {
      const cashOnly = await model('khusus kas', [{ accountId: ctx.expense.id, amountType: 'PERCENTAGE', amount: 100 }], { journalId: ctx.csh });
      ok(cashOnly, 'a model of the cash journal');
      const wrong = await apply(line.id, cashOnly.data.id);
      assert.equal(wrong.status, 400, 'a cash model on a bank line');
    }
    // an archived model is not offered nor applied
    ok(await api('PUT', `/accounting/reconcile-models/${ctx.charges.id}`, { ...A(), body: { isActive: false } }), 'archive');
    assert.equal((await apply(line.id, ctx.charges.id)).status, 404);
    assert.ok(!(await api('GET', '/accounting/reconcile-models', A())).data.some((m) => m.id === ctx.charges.id), 'not in the list');
  });
});
