// Audit fixes: delivery from the order's warehouse, cancelling documents of a locked period, aged balances as of a date,
// cancelling a payment that is matched with a bank statement line, credit notes after a payment is cancelled.
//
//   DATABASE_URL=...nusa_erp_test API_URL=http://127.0.0.1:4100/api/v1 node --test test/accounting-integrity-fixes.e2e.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';

const BASE_URL = process.env.API_URL || 'http://127.0.0.1:4100/api/v1';
if (!/_test\b|_test\?/.test(process.env.DATABASE_URL || '')) {
  throw new Error('accounting-integrity-fixes.e2e.mjs refuses to run: DATABASE_URL must point to an isolated *_test database.');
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

test('Accounting and inventory integrity fixes E2E', async (t) => {
  const ctx = {};
  const A = () => ({ token: ctx.admin });

  t.after(async () => {
    try {
      // This suite's own periods (2017) are removed so a rerun can create them again
      await prisma.accountingPeriod.deleteMany({ where: { companyId: ctx.hq, name: { startsWith: 'Fix ' } } });
    } finally {
      await prisma.$disconnect();
    }
  });

  const mkInvoice = async (amount, invoiceDate, partnerId = ctx.partner) => {
    const r = await api('POST', '/invoicing/invoices', { ...A(), body: { documentType: 'CUSTOMER_INVOICE', partnerId, ...(invoiceDate ? { invoiceDate } : {}), lines: [{ description: 'Jasa uji', quantity: 1, unitPrice: amount }] } });
    ok(r, 'create invoice');
    return r.data;
  };
  const get = async (id) => (await api('GET', `/invoicing/invoices/${id}`, A())).data;
  const post = async (id) => {
    const r = await api('POST', `/invoicing/invoices/${id}/post`, { ...A(), body: { version: (await get(id)).version } });
    ok(r, 'post invoice');
    return r.data;
  };
  const cancelInvoice = async (id) => api('POST', `/invoicing/invoices/${id}/cancel`, { ...A(), body: { reason: 'Uji pembatalan', version: (await get(id)).version } });
  const pay = async (invoiceId, amount, paymentDate) => {
    const r = await api('POST', '/invoicing/payments', { ...A(), body: { idempotencyKey: randomUUID(), journalId: ctx.bnk, method: 'BANK_TRANSFER', ...(paymentDate ? { paymentDate: `${paymentDate}T00:00:00.000Z` } : {}), allocations: [{ invoiceId, amount }] } });
    ok(r, 'payment');
    return r.data;
  };
  const cancelPayment = async (id) => {
    const cur = (await api('GET', `/invoicing/payments/${id}`, A())).data;
    return api('POST', `/invoicing/payments/${id}/cancel`, { ...A(), body: { reason: 'Uji pembatalan', version: cur.version } });
  };
  const row = (id) => prisma.invoice.findUniqueOrThrow({ where: { id }, select: { status: true, amountPaid: true, paymentState: true } });

  await t.test('0. Setup', async () => {
    const admin = (await api('POST', '/auth/login', { body: { email: 'admin@nusa.erp', password: 'Admin123!' } })).data;
    ctx.admin = admin.token;
    ctx.tenantId = admin.session.tenant.id;
    ctx.hq = admin.session.activeCompany.id;
    for (const moduleId of ['contacts', 'products', 'sales', 'inventory', 'invoicing', 'accounting']) {
      await prisma.moduleInstallation.upsert({
        where: { tenantId_moduleId: { tenantId: ctx.tenantId, moduleId } },
        update: { status: 'INSTALLED' },
        create: { tenantId: ctx.tenantId, moduleId, installedVersion: '1.0.0', status: 'INSTALLED' },
      });
    }
    const uoms = await prisma.uom.findMany({ where: { tenantId: ctx.tenantId } });
    ctx.pcs = uoms.find((u) => u.symbol === 'pcs').id;
    ctx.partner = (await prisma.contact.create({ data: { tenantId: ctx.tenantId, companyId: ctx.hq, type: 'COMPANY', name: `Mitra Integritas ${TAG}`, isCustomer: true, isVendor: true } })).id;
    const bnk = await prisma.financialJournal.findUniqueOrThrow({ where: { companyId_code: { companyId: ctx.hq, code: 'BNK' } } });
    ctx.bnk = bnk.id;
    ctx.bankAccount = bnk.defaultAccountId;
  });

  await t.test('B8. A sales order delivers from the warehouse chosen on the order', async () => {
    const wh = await api('POST', '/inventory/warehouses', { ...A(), body: { name: `Gudang Order ${TAG}`, code: `O${TAG}` } });
    ok(wh, 'second warehouse');
    const goods = await prisma.product.create({ data: { tenantId: ctx.tenantId, companyId: ctx.hq, name: `Barang Order ${TAG}`, internalReference: `AIF-${TAG}`, productType: 'GOODS', baseUomId: ctx.pcs, salePrice: 1000, purchasePrice: 500 } });
    const so = await api('POST', '/sales/orders', { ...A(), body: { customerId: ctx.partner, warehouseId: wh.data.id, lines: [{ productId: goods.id, quantity: 3, uomId: ctx.pcs, unitPrice: 1000 }] } });
    ok(so, 'create SO');
    ok(await api('POST', `/sales/orders/${so.data.id}/confirm`, A()), 'confirm SO');
    const delivery = await prisma.stockOperation.findFirstOrThrow({ where: { salesOrderId: so.data.id, type: 'DELIVERY' } });
    assert.equal(delivery.sourceLocationId, wh.data.stockLocationId, 'the delivery leaves from the warehouse of the order');
    assert.equal(delivery.warehouseId, wh.data.id);
  });

  await t.test('B10. A document posted in a locked period cannot be cancelled', async () => {
    await prisma.accountingPeriod.deleteMany({ where: { companyId: ctx.hq, name: { startsWith: 'Fix ' } } });
    const created = await api('POST', '/accounting/periods', { ...A(), body: { name: `Fix ${TAG} Maret`, startDate: '2017-03-01', endDate: '2017-03-31' } });
    ok(created, 'create period');
    const period = created.data.find((p) => p.name === `Fix ${TAG} Maret`);
    const paidInv = await mkInvoice(5000, '2017-03-10');
    await post(paidInv.id);
    const payment = await pay(paidInv.id, 5000, '2017-03-12');
    const unpaid = await mkInvoice(7000, '2017-03-15');
    await post(unpaid.id);

    ok(await api('POST', `/accounting/periods/${period.id}/lock`, A()), 'lock');
    const cancelPay = await cancelPayment(payment.id);
    assert.equal(cancelPay.status, 400, JSON.stringify(cancelPay.data));
    assert.match(JSON.stringify(cancelPay.data), /locked accounting period/);
    assert.equal((await api('GET', `/invoicing/payments/${payment.id}`, A())).data.status, 'POSTED', 'the payment is untouched');
    const cancelInv = await cancelInvoice(unpaid.id);
    assert.equal(cancelInv.status, 400, JSON.stringify(cancelInv.data));
    assert.match(JSON.stringify(cancelInv.data), /locked accounting period/);
    assert.equal((await row(unpaid.id)).status, 'POSTED');

    ok(await api('POST', `/accounting/periods/${period.id}/unlock`, { ...A(), body: { reason: 'Koreksi uji' } }), 'unlock');
    ok(await cancelPayment(payment.id), 'the payment can be cancelled once the period is open');
    ok(await cancelInvoice(unpaid.id), 'and so can the invoice');
  });

  await t.test('B11. Aged balances can be run as of a past date', async () => {
    const amount = 100000;
    // A partner of its own: the other tests of this suite leave documents of 2017 on the first one
    const aged = (await prisma.contact.create({ data: { tenantId: ctx.tenantId, companyId: ctx.hq, type: 'COMPANY', name: `Mitra Aged ${TAG}`, isCustomer: true } })).id;
    const inv = await mkInvoice(amount, '2017-05-10', aged);
    await post(inv.id);
    const payment = await pay(inv.id, amount, '2017-07-20');
    const mine = async (asOf) => {
      const r = await api('GET', `/invoicing/reports/partner-balances?side=CUSTOMER${asOf ? `&asOf=${asOf}` : ''}`, A());
      ok(r, 'partner balances');
      return r.data.find((x) => x.partnerId === aged);
    };
    assert.equal(await mine('2017-04-01'), undefined, 'before the invoice existed');
    const june = await mine('2017-06-01');
    assert.ok(june, 'on 1 June the invoice was still open although it is paid today');
    assert.equal(Number(june.amountDue), amount);
    assert.equal(Number(june.days1To30) + Number(june.days31To60), amount, 'overdue by 22 days on that date');
    assert.equal(await mine('2017-08-01'), undefined, 'paid on 20 July');
    // a payment cancelled after the date was still in force on it
    const open = await mine();
    assert.ok(!open || Number(open.amountDue) < amount, 'today the paid invoice is not open');
    ok(await cancelPayment(payment.id), 'cancel the payment now');
    assert.equal(await mine('2017-08-01'), undefined, 'a payment cancelled today was still in force on 1 August');
  });

  await t.test('B12. A payment matched with a bank statement line cannot be cancelled until it is unmatched', async () => {
    const amount = 3000 + (Date.now() % 900) + 0.37;
    const inv = await mkInvoice(amount);
    await post(inv.id);
    const payment = await pay(inv.id, amount);
    const entryLine = await prisma.journalEntryLine.findFirstOrThrow({ where: { entry: { paymentId: payment.id }, accountId: ctx.bankAccount } });
    const stmt = await api('POST', '/accounting/bank/statement-lines', { ...A(), body: { journalId: ctx.bnk, lines: [{ transactionDate: TODAY, description: 'Transfer uji', reference: `FIX-${TAG}`, externalId: `FIX-${TAG}-1`, amount }] } });
    ok(stmt, 'statement line');
    const lineId = stmt.data.created[0].id;
    ok(await api('POST', '/accounting/bank/matches', { ...A(), body: { statementLineId: lineId, entryLineId: entryLine.id, amount } }), 'match');

    const blocked = await cancelPayment(payment.id);
    assert.equal(blocked.status, 400, JSON.stringify(blocked.data));
    assert.match(JSON.stringify(blocked.data), /bank statement/i);
    assert.equal((await api('GET', `/invoicing/payments/${payment.id}`, A())).data.status, 'POSTED');
    assert.equal((await row(inv.id)).paymentState, 'PAID', 'nothing was half-cancelled');

    const match = await prisma.bankReconciliationMatch.findFirstOrThrow({ where: { statementLineId: lineId, status: 'ACTIVE' } });
    ok(await api('POST', `/accounting/bank/matches/${match.id}/unmatch`, A()), 'unmatch');
    ok(await cancelPayment(payment.id), 'cancel after the match was removed');
  });

  await t.test('B13. A credit note that settled nothing settles the invoice again when its payment is cancelled', async () => {
    const amount = 100000;
    const inv = await mkInvoice(amount);
    await post(inv.id);
    const payment = await pay(inv.id, amount);
    assert.equal((await row(inv.id)).paymentState, 'PAID');

    const cn = await api('POST', `/invoicing/invoices/${inv.id}/credit-note`, A());
    ok(cn, 'credit note');
    await post(cn.data.invoice.id);
    assert.equal(Number((await row(cn.data.invoice.id)).amountPaid), 0, 'the invoice was paid: the credit note settled nothing');

    // a posted credit note also stops the cancellation of its document (it used to be possible once the payment was gone)
    ok(await cancelPayment(payment.id), 'cancel the payment');
    const afterInv = await row(inv.id);
    assert.equal(Number(afterInv.amountPaid), amount, 'the credit note now settles the invoice');
    assert.equal(afterInv.paymentState, 'PAID');
    assert.equal(Number((await row(cn.data.invoice.id)).amountPaid), amount, 'and is used up');
    assert.equal(await prisma.documentAllocation.count({ where: { invoiceId: inv.id, creditNoteId: cn.data.invoice.id, status: 'ACTIVE' } }), 1);
    const cancel = await cancelInvoice(inv.id);
    assert.equal(cancel.status, 400, 'the document is credited: cancel the credit note first');
  });
});
