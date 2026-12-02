// Invoicing and Accounting fixes from the Odoo 19 parity audit: invoicing status with PPN, credited down payments, billing what
// was delivered, Jakarta business days in the ledger, due dates, issued withholding certificates, archived accounts, system
// journals, bank CSV import (impossible dates, re-import), partner ledger.
//
//   DATABASE_URL=...nusa_erp_test API_URL=http://127.0.0.1:4100/api/v1 node --test test/invoicing-accounting-fixes.e2e.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';

const BASE_URL = process.env.API_URL || 'http://127.0.0.1:4100/api/v1';
if (!/_test\b|_test\?/.test(process.env.DATABASE_URL || '')) {
  throw new Error('invoicing-accounting-fixes.e2e.mjs refuses to run: DATABASE_URL must point to an isolated *_test database.');
}

const prisma = new PrismaClient();
const TAG = Date.now().toString(36).slice(-5).toUpperCase();
const YEAR = 2031; // far from the other suites: their periods and numbers are not touched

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

test('Invoicing and Accounting fixes', async (t) => {
  const ctx = { sos: [], invoices: [], contacts: [], products: [], accounts: [], entries: [], statementLines: [], periods: [] };
  const A = () => ({ token: ctx.admin });

  t.after(async () => {
    try {
      const ops = await prisma.stockOperation.findMany({ where: { salesOrderId: { in: ctx.sos } }, select: { id: true } });
      const opIds = ops.map((o) => o.id);
      const invEntries = (await prisma.journalEntry.findMany({ where: { invoiceId: { in: ctx.invoices } }, select: { id: true } })).map((e) => e.id);
      const manual = await prisma.manualEntry.findMany({ where: { id: { in: ctx.entries } }, select: { journalEntryId: true } });
      const manualEntries = manual.map((m) => m.journalEntryId).filter(Boolean);
      const revs = (await prisma.journalEntry.findMany({ where: { reversalOfId: { in: manualEntries } }, select: { id: true } })).map((e) => e.id);
      const all = [...invEntries, ...manualEntries, ...revs];
      await prisma.withholdingCertificate.deleteMany({ where: { invoiceId: { in: ctx.invoices } } });
      await prisma.documentAllocation.deleteMany({ where: { OR: [{ invoiceId: { in: ctx.invoices } }, { creditNoteId: { in: ctx.invoices } }] } });
      await prisma.stockReservation.deleteMany({ where: { operationLine: { operationId: { in: opIds } } } });
      await prisma.stockOperationLine.deleteMany({ where: { operationId: { in: opIds } } });
      await prisma.stockOperation.deleteMany({ where: { id: { in: opIds } } });
      await prisma.analyticLine.deleteMany({ where: { entryId: { in: all } } });
      await prisma.journalEntryLine.deleteMany({ where: { entryId: { in: all } } });
      await prisma.journalEntry.updateMany({ where: { id: { in: all } }, data: { reversalOfId: null } });
      await prisma.manualEntry.deleteMany({ where: { id: { in: ctx.entries } } });
      await prisma.journalEntry.deleteMany({ where: { id: { in: all } } });
      await prisma.invoiceLine.deleteMany({ where: { invoiceId: { in: ctx.invoices } } });
      await prisma.invoice.updateMany({ where: { id: { in: ctx.invoices } }, data: { reversedInvoiceId: null } });
      await prisma.invoice.deleteMany({ where: { id: { in: ctx.invoices } } });
      await prisma.salesOrderLine.deleteMany({ where: { salesOrderId: { in: ctx.sos } } });
      await prisma.salesOrder.deleteMany({ where: { id: { in: ctx.sos } } });
      await prisma.bankStatementLine.deleteMany({ where: { journalId: ctx.bnk, description: { startsWith: `Uji ${TAG}` } } });
      await prisma.accountingPeriod.deleteMany({ where: { id: { in: ctx.periods } } });
      await prisma.financialAccount.deleteMany({ where: { id: { in: ctx.accounts } } });
      await prisma.product.deleteMany({ where: { id: { in: ctx.products } } });
      await prisma.contact.deleteMany({ where: { id: { in: ctx.contacts } } });
      if (ctx.originalProfile) await prisma.company.update({ where: { id: ctx.hq }, data: ctx.originalProfile });
      if (ctx.stkId) await prisma.financialJournal.update({ where: { id: ctx.stkId }, data: { isActive: true } });
    } catch (e) {
      console.warn('Cleanup error:', e);
    }
    await prisma.$disconnect();
  });

  const makeSo = async (lines, confirm = true) => {
    const r = await api('POST', '/sales/orders', { ...A(), body: { customerId: ctx.customer, lines } });
    ok(r, 'sales order');
    ctx.sos.push(r.data.id);
    if (confirm) ok(await api('POST', `/sales/orders/${r.data.id}/confirm`, A()), 'confirm');
    return r.data.id;
  };
  const so = async (id) => (await api('GET', `/sales/orders/${id}`, A())).data;
  const orderInvoice = async (id, extra = {}) => {
    const r = await api('POST', `/invoicing/integrations/sales-orders/${id}/invoice`, { ...A(), body: { kind: 'REGULAR', requestKey: randomUUID(), ...extra } });
    if (r.status < 300) ctx.invoices.push(r.data.invoice.id);
    return r;
  };
  const getInv = async (id) => (await api('GET', `/invoicing/invoices/${id}`, A())).data;
  const postInv = async (id) => api('POST', `/invoicing/invoices/${id}/post`, { ...A(), body: { version: (await getInv(id)).version } });

  await t.test('0. Setup', async () => {
    const login = (await api('POST', '/auth/login', { body: { email: 'admin@nusa.erp', password: 'Admin123!' } })).data;
    ctx.admin = login.token;
    ctx.tenantId = login.session.tenant.id;
    ctx.hq = login.session.activeCompany.id;
    for (const moduleId of ['products', 'sales', 'invoicing', 'inventory', 'accounting']) {
      await prisma.moduleInstallation.upsert({ where: { tenantId_moduleId: { tenantId: ctx.tenantId, moduleId } }, create: { tenantId: ctx.tenantId, moduleId, status: 'INSTALLED', installedVersion: '1.0.0' }, update: { status: 'INSTALLED' } });
    }
    const hq = await prisma.company.findUniqueOrThrow({ where: { id: ctx.hq } });
    ctx.originalProfile = { npwp: hq.npwp, nitku: hq.nitku, isPkp: hq.isPkp };
    await prisma.company.update({ where: { id: ctx.hq }, data: { npwp: '0012345678901000', isPkp: true } });
    ctx.ppn = (await api('GET', '/taxes', A())).data.find((c) => c.code === 'PPN12-K')?.id;
    assert.ok(ctx.ppn, 'the seeded PPN code exists');
    const pcs = await prisma.uom.findFirstOrThrow({ where: { tenantId: ctx.tenantId, symbol: 'pcs' } });
    ctx.pcs = pcs.id;
    ctx.customer = (await prisma.contact.create({ data: { tenantId: ctx.tenantId, companyId: ctx.hq, type: 'COMPANY', name: `PT Pelanggan Audit ${TAG}`, isCustomer: true } })).id;
    ctx.contacts.push(ctx.customer);
    const mk = async (suffix, extra = {}) => {
      const p = await prisma.product.create({ data: { tenantId: ctx.tenantId, companyId: ctx.hq, name: `Barang Audit ${suffix} ${TAG}`, internalReference: `IAF-${TAG}-${suffix}`, productType: 'SERVICE', baseUomId: pcs.id, salePrice: 1000, ...extra } });
      ctx.products.push(p.id);
      return p.id;
    };
    ctx.service = await mk('S');
    const journals = (await api('GET', '/accounting/journals', A())).data;
    ctx.bnk = journals.find((j) => j.code === 'BNK').id;
    ctx.bankAccount = journals.find((j) => j.code === 'BNK').defaultAccountId;
    ctx.misc = journals.find((j) => j.code === 'MISC').id;
    ctx.stkId = journals.find((j) => j.code === 'STK')?.id;
  });

  await t.test('1. An order with PPN is invoiced in full: the status reaches INVOICED and the order cannot be billed over', async () => {
    const id = await makeSo([{ productId: ctx.service, quantity: 2, uomId: ctx.pcs, unitPrice: 500000, taxCodeId: ctx.ppn }]);
    assert.equal((await so(id)).invoiceStatus, 'TO_INVOICE');
    assert.equal(Number((await so(id)).totalAmount), 1110000, '1.000.000 + 1.110.000 / 1.000.000 effective PPN of 11% (DPP nilai lain)');
    const inv = await orderInvoice(id);
    ok(inv, 'invoice');
    assert.equal((await so(id)).invoiceStatus, 'INVOICED', 'invoiced in full, tax included in the order total');
    ok(await postInv(inv.data.invoice.id), 'post');
    assert.equal((await so(id)).invoiceStatus, 'INVOICED');
    const dp = await api('POST', `/invoicing/integrations/sales-orders/${id}/invoice`, { ...A(), body: { kind: 'DOWN_PAYMENT_FIXED', amount: 100, requestKey: randomUUID() } });
    assert.equal(dp.status, 400, 'a down payment on an order that is invoiced in full is over-billing');
  });

  await t.test('2. A down payment that was credited is not deducted again on the final invoice', async () => {
    const id = await makeSo([{ productId: ctx.service, quantity: 1, uomId: ctx.pcs, unitPrice: 1000000 }]);
    const dp = await api('POST', `/invoicing/integrations/sales-orders/${id}/invoice`, { ...A(), body: { kind: 'DOWN_PAYMENT_FIXED', amount: 400000, requestKey: randomUUID() } });
    ok(dp, 'down payment');
    ctx.invoices.push(dp.data.invoice.id);
    ok(await postInv(dp.data.invoice.id), 'post the down payment');
    const cn = await api('POST', `/invoicing/invoices/${dp.data.invoice.id}/credit-note`, A());
    ok(cn, 'credit note of the down payment');
    ctx.invoices.push(cn.data.invoice.id);
    ok(await postInv(cn.data.invoice.id), 'post the credit note');
    assert.match((await getInv(cn.data.invoice.id)).documentNumber, /^RDP\//, 'the credit note of a down payment has a number of its own: it counts apart from the down payments');
    const final = await orderInvoice(id);
    ok(final, 'final invoice');
    const draft = await getInv(final.data.invoice.id);
    assert.equal(draft.lines.filter((l) => l.lineKind === 'DOWN_PAYMENT_DEDUCTION').length, 0, 'nothing left of the down payment to deduct');
    assert.equal(Number(draft.totalAmount), 1000000);
  });

  await t.test('Z1. A down payment that a final invoice already deducted cannot be credited (the money would go back twice)', async () => {
    const id = await makeSo([{ productId: ctx.service, quantity: 1, uomId: ctx.pcs, unitPrice: 1000000 }]);
    const dp = await api('POST', `/invoicing/integrations/sales-orders/${id}/invoice`, { ...A(), body: { kind: 'DOWN_PAYMENT_FIXED', amount: 400000, requestKey: randomUUID() } });
    ok(dp, 'down payment');
    ctx.invoices.push(dp.data.invoice.id);
    ok(await postInv(dp.data.invoice.id), 'post the down payment');
    const final = await orderInvoice(id);
    ok(final, 'final invoice');
    const draft = await getInv(final.data.invoice.id);
    assert.equal(draft.lines.filter((l) => l.lineKind === 'DOWN_PAYMENT_DEDUCTION').length, 1, 'the down payment is deducted');
    ok(await postInv(final.data.invoice.id), 'post the final invoice');

    // Deducted: a credit note of the down payment is refused (at creation)
    const refused = await api('POST', `/invoicing/invoices/${dp.data.invoice.id}/credit-note`, A());
    assert.equal(refused.status, 400, `credit note of a deducted down payment: ${JSON.stringify(refused.data)}`);
    assert.match(JSON.stringify(refused.data), /deducted/i);

    // A draft that already exists (made before the deduction) is refused at posting too
    // Credit the final invoice: the deduction goes back to the down payment, which can then be credited once
    const cnFinal = await api('POST', `/invoicing/invoices/${final.data.invoice.id}/credit-note`, A());
    ok(cnFinal, 'credit note of the final invoice');
    ctx.invoices.push(cnFinal.data.invoice.id);
    ok(await postInv(cnFinal.data.invoice.id), 'post it');
    const allowed = await api('POST', `/invoicing/invoices/${dp.data.invoice.id}/credit-note`, A());
    ok(allowed, 'the down payment can be credited once the deduction was taken back');
    ctx.invoices.push(allowed.data.invoice.id);
    ok(await postInv(allowed.data.invoice.id), 'post the down payment credit note');
  });

  await t.test('Z1b. A down payment credit note drafted before the deduction is refused at posting', async () => {
    const id = await makeSo([{ productId: ctx.service, quantity: 1, uomId: ctx.pcs, unitPrice: 1000000 }]);
    const dp = await api('POST', `/invoicing/integrations/sales-orders/${id}/invoice`, { ...A(), body: { kind: 'DOWN_PAYMENT_FIXED', amount: 300000, requestKey: randomUUID() } });
    ok(dp, 'down payment');
    ctx.invoices.push(dp.data.invoice.id);
    ok(await postInv(dp.data.invoice.id), 'post the down payment');
    const cnDraft = await api('POST', `/invoicing/invoices/${dp.data.invoice.id}/credit-note`, A());
    ok(cnDraft, 'credit note draft');
    ctx.invoices.push(cnDraft.data.invoice.id);
    const final = await orderInvoice(id);
    ok(final, 'final invoice');
    assert.equal((await getInv(final.data.invoice.id)).lines.filter((l) => l.lineKind === 'DOWN_PAYMENT_DEDUCTION').length, 1);
    ok(await postInv(final.data.invoice.id), 'post the final invoice');
    const late = await postInv(cnDraft.data.invoice.id);
    assert.equal(late.status, 400, `posting the credit note: ${JSON.stringify(late.data)}`);
  });

  await t.test('Z8. A final invoice that a 100% down payment covers totals 0 and can be posted', async () => {
    const id = await makeSo([{ productId: ctx.service, quantity: 1, uomId: ctx.pcs, unitPrice: 1000000 }]);
    const dp = await api('POST', `/invoicing/integrations/sales-orders/${id}/invoice`, { ...A(), body: { kind: 'DOWN_PAYMENT_PERCENT', percent: 100, requestKey: randomUUID() } });
    ok(dp, 'down payment of 100%');
    ctx.invoices.push(dp.data.invoice.id);
    ok(await postInv(dp.data.invoice.id), 'post the down payment');
    const final = await orderInvoice(id);
    ok(final, 'final invoice');
    const draft = await getInv(final.data.invoice.id);
    assert.equal(Number(draft.totalAmount), 0, 'the deposit covers everything');
    const posted = await postInv(final.data.invoice.id);
    ok(posted, `a zero-total final invoice posts: ${JSON.stringify(posted.data)}`);
    const inv = await getInv(final.data.invoice.id);
    assert.equal(inv.status, 'POSTED');
    assert.equal(inv.paymentState, 'PAID', 'nothing is left to pay');
    const lines = inv.journalEntries[0].lines;
    const sumBy = (role) => lines.filter((l) => l.accountCode === role).reduce((a, l) => a + Number(l.debit) - Number(l.credit), 0);
    assert.equal(lines.reduce((a, l) => a + Number(l.debit) - Number(l.credit), 0), 0, 'balanced');
    assert.equal(lines.length, 2, 'revenue against the released deposit, no receivable line');
    assert.equal(sumBy('4100'), -1000000, 'revenue recognised');
    assert.equal(sumBy('2200'), 1000000, 'the deposit liability is released');
    // a zero document that deducts nothing is still refused
    const empty = await api('POST', '/invoicing/invoices', { ...A(), body: { documentType: 'CUSTOMER_INVOICE', partnerId: ctx.customer, lines: [{ description: 'Gratis', quantity: 1, unitPrice: 0 }] } });
    if (empty.status < 300) {
      ctx.invoices.push(empty.data.id);
      assert.equal((await postInv(empty.data.id)).status, 400, 'a zero document without a deposit deduction cannot be posted');
    }
  });

  await t.test('Z9. An invoice that deducted a down payment is credited in full, once (the deduction is not handed back per partial credit note)', async () => {
    const id = await makeSo([{ productId: ctx.service, quantity: 2, uomId: ctx.pcs, unitPrice: 500000 }]);
    const dp = await api('POST', `/invoicing/integrations/sales-orders/${id}/invoice`, { ...A(), body: { kind: 'DOWN_PAYMENT_FIXED', amount: 300000, requestKey: randomUUID() } });
    ok(dp, 'down payment');
    ctx.invoices.push(dp.data.invoice.id);
    ok(await postInv(dp.data.invoice.id), 'post the down payment');
    const final = await orderInvoice(id);
    ok(final, 'final invoice');
    ok(await postInv(final.data.invoice.id), 'post the final invoice');
    const cn = await api('POST', `/invoicing/invoices/${final.data.invoice.id}/credit-note`, A());
    ok(cn, 'credit note');
    ctx.invoices.push(cn.data.invoice.id);
    const draft = await getInv(cn.data.invoice.id);
    const edited = await api('PUT', `/invoicing/invoices/${draft.id}`, { ...A(), body: { version: draft.version, lines: [{ quantity: 1, unitPrice: 500000 }, { quantity: 1, unitPrice: 0 }] } });
    ok(edited, 'credit half of the goods');
    const partial = await postInv(draft.id);
    assert.equal(partial.status, 400, `partial credit note: ${JSON.stringify(partial.data)}`);
    assert.match(JSON.stringify(partial.data), /in full/i);
    const again = await getInv(draft.id);
    ok(await api('PUT', `/invoicing/invoices/${draft.id}`, { ...A(), body: { version: again.version, lines: [{ quantity: 2, unitPrice: 500000 }, { quantity: 1, unitPrice: 0 }] } }), 'back to the full quantity');
    ok(await postInv(draft.id), 'the full credit note posts');
  });

  await t.test('Z10. Request keys: `sub-` is reserved and a key cannot answer for another order or kind', async () => {
    const a = await makeSo([{ productId: ctx.service, quantity: 1, uomId: ctx.pcs, unitPrice: 100000 }]);
    const b = await makeSo([{ productId: ctx.service, quantity: 1, uomId: ctx.pcs, unitPrice: 100000 }]);
    const reserved = await api('POST', `/invoicing/integrations/sales-orders/${a}/invoice`, { ...A(), body: { kind: 'DOWN_PAYMENT_FIXED', amount: 1000, requestKey: `sub-${b}-2030-01-01` } });
    assert.equal(reserved.status, 400, 'the subscription namespace is not available to clients');
    const key = randomUUID();
    const first = await api('POST', `/invoicing/integrations/sales-orders/${a}/invoice`, { ...A(), body: { kind: 'DOWN_PAYMENT_FIXED', amount: 1000, requestKey: key } });
    ok(first, 'first use of the key');
    ctx.invoices.push(first.data.invoice.id);
    const replay = await api('POST', `/invoicing/integrations/sales-orders/${a}/invoice`, { ...A(), body: { kind: 'DOWN_PAYMENT_FIXED', amount: 1000, requestKey: key } });
    ok(replay, 'the same request replays');
    assert.equal(replay.data.invoice.id, first.data.invoice.id);
    assert.equal(replay.data.created, false);
    const otherOrder = await api('POST', `/invoicing/integrations/sales-orders/${b}/invoice`, { ...A(), body: { kind: 'DOWN_PAYMENT_FIXED', amount: 1000, requestKey: key } });
    assert.equal(otherOrder.status, 409, 'the key belongs to another order');
    const otherKind = await api('POST', `/invoicing/integrations/sales-orders/${a}/invoice`, { ...A(), body: { kind: 'REGULAR', requestKey: key } });
    assert.equal(otherKind.status, 409, 'the key belongs to a down payment, not a regular invoice');
  });

  await t.test('3. A due date follows the payment term and the invoice date; it cannot precede the invoice', async () => {
    const term = await prisma.paymentTerm.findFirst({ where: { tenantId: ctx.tenantId, lines: { some: { days: { gt: 0 } } } }, include: { lines: true } });
    if (!term) return; // no term seeded in this database
    const created = await api('POST', '/invoicing/invoices', { ...A(), body: { documentType: 'CUSTOMER_INVOICE', partnerId: ctx.customer, invoiceDate: `${YEAR}-01-10`, paymentTermId: term.id, lines: [{ description: 'Jasa', quantity: 1, unitPrice: 1000 }] } });
    ok(created, 'invoice with a term');
    ctx.invoices.push(created.data.id);
    const first = new Date(created.data.dueDate).toISOString().slice(0, 10);
    const moved = await api('PUT', `/invoicing/invoices/${created.data.id}`, { ...A(), body: { version: created.data.version, invoiceDate: `${YEAR}-02-20` } });
    ok(moved, 'move the invoice date');
    const second = new Date(moved.data.dueDate).toISOString().slice(0, 10);
    assert.notEqual(second, first, 'the due date moved with the invoice date');
    assert.ok(second > `${YEAR}-02-20`, 'and still follows the term');
    const bad = await api('PUT', `/invoicing/invoices/${created.data.id}`, { ...A(), body: { version: moved.data.version, dueDate: `${YEAR}-02-01` } });
    assert.equal(bad.status, 400, 'a due date before the invoice date');
  });

  await t.test('4. A posting made after midnight in Jakarta belongs to the Jakarta day (period lock, date)', async () => {
    const p = await prisma.accountingPeriod.create({ data: { tenantId: ctx.tenantId, companyId: ctx.hq, name: `Uji ${TAG} Februari`, startDate: new Date(`${YEAR}-02-01T00:00:00Z`), endDate: new Date(`${YEAR}-02-28T00:00:00Z`), status: 'LOCKED' } });
    ctx.periods.push(p.id);
    const expense = (await api('GET', '/accounting/accounts', A())).data.find((a) => a.type === 'EXPENSE' && !a.role && a.isActive);
    const lines = [{ accountId: expense.id, label: 'Uji', debit: 100, credit: 0 }, { accountId: ctx.bankAccount, label: 'Uji', debit: 0, credit: 100 }];
    // 03:00 on 1 March in Jakarta is 20:00 on 28 February in UTC: February is locked, March is not
    const e = await api('POST', '/accounting/entries', { ...A(), body: { journalId: ctx.misc, date: `${YEAR}-03-01T03:00:00+07:00`, reference: `Uji ${TAG}`, lines } });
    ok(e, 'create the entry');
    ctx.entries.push(e.data.id);
    const posted = await api('POST', `/accounting/entries/${e.data.id}/post`, { ...A(), body: { version: e.data.version } });
    ok(posted, 'an entry of the first morning of March is not blocked by the lock of February');
    const row = await prisma.manualEntry.findUniqueOrThrow({ where: { id: e.data.id }, include: { journalEntry: true } });
    assert.equal(row.journalEntry.date.toISOString().slice(0, 10), `${YEAR}-03-01`, 'and it is dated the 1st');
    assert.match(row.journalEntry.entryNumber, new RegExp(`/${YEAR}/`), 'numbered in its year');
  });

  await t.test('5. A locked period keeps the manual entries posted in it', async () => {
    const expense = (await api('GET', '/accounting/accounts', A())).data.find((a) => a.type === 'EXPENSE' && !a.role && a.isActive);
    const lines = [{ accountId: expense.id, label: 'Uji', debit: 50, credit: 0 }, { accountId: ctx.bankAccount, label: 'Uji', debit: 0, credit: 50 }];
    const e = await api('POST', '/accounting/entries', { ...A(), body: { journalId: ctx.misc, date: `${YEAR}-02-10`, reference: `Uji ${TAG}`, lines } });
    ok(e, 'entry in February');
    ctx.entries.push(e.data.id);
    await prisma.accountingPeriod.updateMany({ where: { id: { in: ctx.periods } }, data: { status: 'OPEN' } });
    const posted = await api('POST', `/accounting/entries/${e.data.id}/post`, { ...A(), body: { version: e.data.version } });
    ok(posted, 'post while open');
    await prisma.accountingPeriod.updateMany({ where: { id: { in: ctx.periods } }, data: { status: 'LOCKED' } });
    const cur = (await api('GET', `/accounting/entries/${e.data.id}`, A())).data;
    const rev = await api('POST', `/accounting/entries/${e.data.id}/reverse`, { ...A(), body: { version: cur.version, reason: 'Salah' } });
    assert.equal(rev.status, 400, 'reversing an entry of a locked period is refused, like invoices and payments');
    await prisma.accountingPeriod.updateMany({ where: { id: { in: ctx.periods } }, data: { status: 'OPEN' } });
  });

  await t.test('6. Archiving an account does not stop the reversal of its history; the stock journal cannot be switched off', async () => {
    const acc = await api('POST', '/accounting/accounts', { ...A(), body: { code: `9${String(Date.now()).slice(-5)}`, name: `Beban Uji ${TAG}`, type: 'EXPENSE' } });
    ok(acc, 'account');
    ctx.accounts.push(acc.data.id);
    const lines = [{ accountId: acc.data.id, label: 'Uji', debit: 70, credit: 0 }, { accountId: ctx.bankAccount, label: 'Uji', debit: 0, credit: 70 }];
    const e = await api('POST', '/accounting/entries', { ...A(), body: { journalId: ctx.misc, date: `${YEAR}-05-10`, reference: `Uji ${TAG}`, lines } });
    ok(e, 'entry');
    ctx.entries.push(e.data.id);
    ok(await api('POST', `/accounting/entries/${e.data.id}/post`, { ...A(), body: { version: e.data.version } }), 'post');
    const archived = await api('PUT', `/accounting/accounts/${acc.data.id}`, { ...A(), body: { isActive: false } });
    ok(archived, 'archive');
    const cur = (await api('GET', `/accounting/entries/${e.data.id}`, A())).data;
    ok(await api('POST', `/accounting/entries/${e.data.id}/reverse`, { ...A(), body: { version: cur.version, reason: 'Salah akun' } }), 'the reversal of an entry on an archived account works');
    if (ctx.stkId) {
      const off = await api('PUT', `/accounting/journals/${ctx.stkId}`, { ...A(), body: { isActive: false } });
      assert.equal(off.status, 400, 'the stock journal is used by every stock posting');
    }
  });

  await t.test('7. Bank CSV: an impossible date is an error, a file imported twice is not doubled', async () => {
    const csv = (rows) => `Tanggal,Keterangan,Debit,Kredit\n${rows.join('\n')}`;
    const good = csv([`${YEAR}-06-01,Uji ${TAG} setoran,0,150000`, `${YEAR}-06-02,Uji ${TAG} biaya,25000,0`, `${YEAR}-06-02,Uji ${TAG} biaya,25000,0`]);
    const first = await api('POST', '/accounting/bank/import-csv', { ...A(), body: { journalId: ctx.bnk, csvText: good, preset: 'AUTO' } });
    ok(first, 'import');
    assert.equal(first.data.created.length, 3, 'two equal lines of one file are two transactions');
    assert.equal(first.data.skippedDuplicates, 0);
    const again = await api('POST', '/accounting/bank/import-csv', { ...A(), body: { journalId: ctx.bnk, csvText: good, preset: 'AUTO' } });
    ok(again, 're-import');
    assert.equal(again.data.created.length, 0, 'the same file again adds nothing');
    assert.equal(again.data.skippedDuplicates, 3);
    const bad = await api('POST', '/accounting/bank/import-csv', { ...A(), body: { journalId: ctx.bnk, csvText: csv([`31/02/${YEAR},Uji ${TAG} salah,0,1000`]), preset: 'AUTO' } });
    assert.equal(bad.status, 400, JSON.stringify(bad.data));
    assert.match(JSON.stringify(bad.data), /does not exist/);
  });

  await t.test('8. The partner ledger keeps reversed documents, like the general ledger', async () => {
    const id = await makeSo([{ productId: ctx.service, quantity: 1, uomId: ctx.pcs, unitPrice: 1000 }]);
    const inv = await orderInvoice(id);
    ok(inv, 'invoice');
    ok(await postInv(inv.data.invoice.id), 'post');
    const cur = await getInv(inv.data.invoice.id);
    ok(await api('POST', `/invoicing/invoices/${cur.id}/cancel`, { ...A(), body: { version: cur.version, reason: 'Salah' } }), 'cancel');
    const ledger = await api('GET', `/invoicing/reports/partner-ledger?side=CUSTOMER&partnerId=${ctx.customer}`, A());
    ok(ledger, 'partner ledger');
    const text = JSON.stringify(ledger.data);
    assert.ok(text.includes('Pembalikan'), 'the reversal is listed with the document it cancels');
  });

  await t.test('9. The balance sheet tells previous years earnings from this year; a CSV date without a year is never in the future', async () => {
    // the manual entries of the tests above are expenses of 2031: seen from January 2032 they are previous years
    const bs = await api('GET', `/accounting/reports/balance-sheet?asOf=${YEAR + 1}-01-05`, A());
    ok(bs, 'balance sheet');
    assert.ok(bs.data.equity.some((l) => l.name.startsWith('Previous years earnings')), 'earnings of the years before are on their own line');
    assert.equal(bs.data.isBalanced, true);
    const same = await api('GET', `/accounting/reports/balance-sheet?asOf=${YEAR}-12-31`, A());
    ok(same, 'balance sheet of the year itself');
    assert.ok(same.data.equity.some((l) => l.name.startsWith('Current year earnings')), 'and the year itself shows current year earnings');

    const future = new Date(Date.now() + 60 * 86_400_000);
    const dd = String(future.getUTCDate()).padStart(2, '0');
    const mm = String(future.getUTCMonth() + 1).padStart(2, '0');
    const csv = `Tanggal,Keterangan,Debit,Kredit\n${dd}/${mm},Uji ${TAG} tanpa tahun,0,1000`;
    const dry = await api('POST', '/accounting/bank/import-csv', { ...A(), body: { journalId: ctx.bnk, csvText: csv, preset: 'AUTO', dryRun: true } });
    ok(dry, 'dry run');
    const parsed = dry.data.parsedLines[0].transactionDate.slice(0, 4);
    assert.equal(Number(parsed), future.getUTCFullYear() - 1, 'a date two months ahead without a year is the one of the year before');
  });

  await t.test('10. An invoice exported to Coretax is corrected with a credit note, not cancelled', async () => {
    const id = await makeSo([{ productId: ctx.service, quantity: 1, uomId: ctx.pcs, unitPrice: 1000 }]);
    const inv = await orderInvoice(id);
    ok(inv, 'invoice');
    ok(await postInv(inv.data.invoice.id), 'post');
    await prisma.invoice.update({ where: { id: inv.data.invoice.id }, data: { efakturExportedAt: new Date() } });
    const cur = await getInv(inv.data.invoice.id);
    const refused = await api('POST', `/invoicing/invoices/${cur.id}/cancel`, { ...A(), body: { version: cur.version, reason: 'Salah' } });
    assert.equal(refused.status, 400);
    assert.match(JSON.stringify(refused.data), /credit note/);
    ok(await api('POST', `/invoicing/invoices/${cur.id}/credit-note`, A()), 'a credit note is the way');
    const drafts = await prisma.invoice.findMany({ where: { reversedInvoiceId: cur.id }, select: { id: true } });
    ctx.invoices.push(...drafts.map((d) => d.id));
  });
});
