// Advance payments, overpayments and outstanding credits, the Odoo 19 flow: Register Payment with "Keep open", a payment without
// documents, and the Outstanding credits widget of an invoice (Add / Remove) that also takes credit notes.
//
//   DATABASE_URL=...nusa_erp_test API_URL=http://127.0.0.1:4100/api/v1 node --test test/payment-credits.e2e.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';

const BASE_URL = process.env.API_URL || 'http://127.0.0.1:4100/api/v1';
if (!/_test\b|_test\?/.test(process.env.DATABASE_URL || '')) {
  throw new Error('payment-credits.e2e.mjs refuses to run: DATABASE_URL must point to an isolated *_test database.');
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

test('Advance payments, overpayments and outstanding credits', async (t) => {
  const ctx = { invoices: [], payments: [], contacts: [] };
  const A = () => ({ token: ctx.admin });

  t.after(async () => {
    try {
      const entries = (await prisma.journalEntry.findMany({ where: { OR: [{ invoiceId: { in: ctx.invoices } }, { paymentId: { in: ctx.payments } }] }, select: { id: true } })).map((e) => e.id);
      await prisma.bankReconciliationMatch.deleteMany({ where: { entryLine: { entryId: { in: entries } } } });
      await prisma.documentAllocation.deleteMany({ where: { OR: [{ invoiceId: { in: ctx.invoices } }, { creditNoteId: { in: ctx.invoices } }, { paymentId: { in: ctx.payments } }] } });
      await prisma.journalEntryLine.deleteMany({ where: { entryId: { in: entries } } });
      await prisma.journalEntry.updateMany({ where: { id: { in: entries } }, data: { reversalOfId: null } });
      await prisma.journalEntry.deleteMany({ where: { id: { in: entries } } });
      await prisma.payment.deleteMany({ where: { id: { in: ctx.payments } } });
      await prisma.invoiceLine.deleteMany({ where: { invoiceId: { in: ctx.invoices } } });
      await prisma.invoice.updateMany({ where: { id: { in: ctx.invoices } }, data: { reversedInvoiceId: null } });
      await prisma.invoice.deleteMany({ where: { id: { in: ctx.invoices } } });
      await prisma.contact.deleteMany({ where: { id: { in: ctx.contacts } } });
    } catch (e) {
      console.warn('Cleanup error:', e);
    }
    await prisma.$disconnect();
  });

  const postedInvoice = async (partnerId, amount, type = 'CUSTOMER_INVOICE') => {
    const r = await api('POST', '/invoicing/invoices', { ...A(), body: { documentType: type, partnerId, lines: [{ description: 'Jasa', quantity: 1, unitPrice: amount }] } });
    ok(r, 'invoice');
    ctx.invoices.push(r.data.id);
    const posted = await api('POST', `/invoicing/invoices/${r.data.id}/post`, { ...A(), body: { version: r.data.version } });
    ok(posted, 'post');
    return (await api('GET', `/invoicing/invoices/${r.data.id}`, A())).data;
  };
  const pay = async (body) => {
    const r = await api('POST', '/invoicing/payments', { ...A(), body: { idempotencyKey: randomUUID(), journalId: ctx.bnk, method: 'BANK_TRANSFER', ...body } });
    if (r.status < 300) ctx.payments.push(r.data.id);
    return r;
  };
  const credits = async (invoiceId) => (await api('GET', `/invoicing/invoices/${invoiceId}/credits`, A())).data;
  const getInv = async (id) => (await api('GET', `/invoicing/invoices/${id}`, A())).data;
  const getPay = async (id) => (await api('GET', `/invoicing/payments/${id}`, A())).data;

  await t.test('0. Setup', async () => {
    const login = (await api('POST', '/auth/login', { body: { email: 'admin@nusa.erp', password: 'Admin123!' } })).data;
    ctx.admin = login.token;
    ctx.tenantId = login.session.tenant.id;
    ctx.hq = login.session.activeCompany.id;
    for (const moduleId of ['invoicing', 'accounting']) {
      await prisma.moduleInstallation.upsert({ where: { tenantId_moduleId: { tenantId: ctx.tenantId, moduleId } }, create: { tenantId: ctx.tenantId, moduleId, status: 'INSTALLED', installedVersion: '1.0.0' }, update: { status: 'INSTALLED' } });
    }
    const contact = (name, extra) => prisma.contact.create({ data: { tenantId: ctx.tenantId, companyId: ctx.hq, type: 'COMPANY', name: `${name} ${TAG}`, ...extra } });
    ctx.customer = (await contact('PT Pelanggan Kredit', { isCustomer: true })).id;
    ctx.customer2 = (await contact('PT Pelanggan Uang Muka', { isCustomer: true })).id;
    ctx.vendor = (await contact('PT Pemasok Uang Muka', { isVendor: true })).id;
    ctx.contacts.push(ctx.customer, ctx.customer2, ctx.vendor);
    const journals = (await api('GET', '/accounting/journals', A())).data;
    ctx.bnk = journals.find((j) => j.code === 'BNK').id;
  });

  await t.test('1. An amount above the allocations is kept open as a credit of the customer', async () => {
    const inv = await postedInvoice(ctx.customer, 1000);
    const p = await pay({ amount: 1500, allocations: [{ invoiceId: inv.id, amount: 1000 }] });
    ok(p, 'payment of 1.500 for an invoice of 1.000');
    assert.equal(p.data.amount, '1500.00');
    assert.equal(p.data.unallocatedAmount, '500.00', 'the rest stays open');
    assert.equal((await getInv(inv.id)).paymentState, 'PAID');
    const detail = await getPay(p.data.id);
    const entry = detail.journalEntries[0];
    const ar = entry.lines.filter((l) => /Pelunasan|Kelebihan/.test(l.label));
    assert.equal(ar.length, 2, 'one line settles the invoice, one keeps the overpayment on the customer');
    assert.equal(ar.reduce((s, l) => s + cents(l.credit), 0), 150000);
    assert.equal(cents(entry.lines.reduce((s, l) => s + Number(l.debit), 0)), 150000, 'balanced');
    ctx.overpayment = p.data.id;
    // less than the allocations is refused
    const bad = await pay({ amount: 500, allocations: [{ invoiceId: inv.id, amount: 1000 }] });
    assert.equal(bad.status, 400);
  });

  await t.test('2. The credit is applied to another invoice (Add) and taken off again (Remove)', async () => {
    const inv = await postedInvoice(ctx.customer, 800);
    const open = await credits(inv.id);
    assert.equal(open.length, 1);
    assert.equal(open[0].kind, 'PAYMENT');
    assert.equal(open[0].available, '500.00');

    const applied = await api('POST', `/invoicing/invoices/${inv.id}/credits`, { ...A(), body: { paymentId: ctx.overpayment } });
    ok(applied, 'apply');
    assert.equal(applied.data.paymentState, 'PARTIAL');
    assert.equal(cents(applied.data.amountPaid), 50000);
    assert.equal((await getPay(ctx.overpayment)).unallocatedAmount, '0.00');
    assert.equal((await credits(inv.id)).length, 0, 'nothing left to apply');
    const again = await api('POST', `/invoicing/invoices/${inv.id}/credits`, { ...A(), body: { paymentId: ctx.overpayment } });
    assert.equal(again.status, 400, 'a payment that is fully applied cannot be applied again');

    const allocation = applied.data.allocations.find((a) => a.paymentId === ctx.overpayment && a.status === 'ACTIVE');
    const removed = await api('POST', `/invoicing/invoices/${inv.id}/credits/${allocation.id}/remove`, A());
    ok(removed, 'remove');
    assert.equal(removed.data.paymentState, 'NOT_PAID');
    assert.equal((await getPay(ctx.overpayment)).unallocatedAmount, '500.00', 'the credit is open again');
    assert.equal((await credits(inv.id)).length, 1);
    ctx.invoiceB = inv.id;
  });

  await t.test('3. An advance payment has no document: it is a credit of the partner until it is applied', async () => {
    const adv = await pay({ amount: 2000, partnerId: ctx.customer2, partnerType: 'CUSTOMER' });
    ok(adv, 'advance');
    assert.equal(adv.data.unallocatedAmount, '2000.00');
    assert.equal(adv.data.direction, 'INBOUND');
    assert.equal(adv.data.allocations.length, 0);
    const noPartner = await pay({ amount: 100 });
    assert.equal(noPartner.status, 400, 'a payment needs documents or a partner');
    const wrongSide = await pay({ amount: 100, partnerId: ctx.vendor, partnerType: 'CUSTOMER' });
    assert.equal(wrongSide.status, 400, 'a vendor is not a customer');
    const vendorAdv = await pay({ amount: 900, partnerId: ctx.vendor, partnerType: 'VENDOR' });
    ok(vendorAdv, 'advance to a vendor');
    assert.equal(vendorAdv.data.direction, 'OUTBOUND');
    ctx.advance = adv.data.id;

    // listed as an open credit; the aged balance and the credit summary show it
    const listed = await api('GET', `/invoicing/payments?unallocated=true&partnerId=${ctx.customer2}`, A());
    ok(listed, 'list');
    assert.ok(listed.data.items.some((x) => x.id === adv.data.id));
    const aged = (await api('GET', '/invoicing/reports/aged-balances?side=CUSTOMER', A())).data;
    const row = aged.rows.find((r) => r.partnerId === ctx.customer2);
    assert.ok(row, 'the customer is in the aged balance');
    assert.equal(cents(row.amountDue), -200000, 'a credit of 2.000 is a negative balance');
    const summary = (await api('GET', `/invoicing/integrations/contacts/${ctx.customer2}`, A())).data;
    assert.equal(cents(summary.receivableDue), -200000);
  });

  await t.test('4. Applying part of a credit; limits', async () => {
    const inv = await postedInvoice(ctx.customer2, 1200);
    const over = await api('POST', `/invoicing/invoices/${inv.id}/credits`, { ...A(), body: { paymentId: ctx.advance, amount: 2500 } });
    assert.equal(over.status, 400, 'more than the credit holds');
    const tooMuch = await api('POST', `/invoicing/invoices/${inv.id}/credits`, { ...A(), body: { paymentId: ctx.advance, amount: 1300 } });
    assert.equal(tooMuch.status, 400, 'more than is due');
    const part = await api('POST', `/invoicing/invoices/${inv.id}/credits`, { ...A(), body: { paymentId: ctx.advance, amount: 300 } });
    ok(part, 'apply 300');
    assert.equal(part.data.paymentState, 'PARTIAL');
    assert.equal((await getPay(ctx.advance)).unallocatedAmount, '1700.00');
    const rest = await api('POST', `/invoicing/invoices/${inv.id}/credits`, { ...A(), body: { paymentId: ctx.advance } });
    ok(rest, 'the rest of what is due');
    assert.equal(rest.data.paymentState, 'PAID');
    assert.equal((await getPay(ctx.advance)).unallocatedAmount, '800.00');
    // another partner's credit cannot be applied
    const other = await postedInvoice(ctx.customer, 100);
    const foreign = await api('POST', `/invoicing/invoices/${other.id}/credits`, { ...A(), body: { paymentId: ctx.advance } });
    assert.equal(foreign.status, 400, 'the credit of another customer');
    ctx.invoiceC = inv.id;
  });

  await t.test('5. A credit note is applied to any invoice of the partner, not only to its own', async () => {
    const paid = await postedInvoice(ctx.customer, 600);
    ok(await pay({ allocations: [{ invoiceId: paid.id, amount: 600 }] }), 'pay it in full');
    const cn = await api('POST', `/invoicing/invoices/${paid.id}/credit-note`, A());
    ok(cn, 'credit note');
    ctx.invoices.push(cn.data.invoice.id);
    ok(await api('POST', `/invoicing/invoices/${cn.data.invoice.id}/post`, { ...A(), body: { version: (await getInv(cn.data.invoice.id)).version } }), 'post the credit note');
    const next = await postedInvoice(ctx.customer, 400);
    const open = await credits(next.id);
    const note = open.find((c) => c.kind === 'CREDIT_NOTE' && c.id === cn.data.invoice.id);
    assert.ok(note, 'the credit note of a paid invoice is open for another invoice');
    assert.equal(note.available, '600.00');
    const applied = await api('POST', `/invoicing/invoices/${next.id}/credits`, { ...A(), body: { creditNoteId: cn.data.invoice.id } });
    ok(applied, 'apply the credit note');
    assert.equal(applied.data.paymentState, 'PAID');
    assert.equal(cents((await getInv(cn.data.invoice.id)).amountPaid), 40000, 'the credit note holds 200 of its 600 still');
  });

  await t.test('6. Cancelling a payment takes back what it settled, applied credits included', async () => {
    const before = await getPay(ctx.advance);
    assert.equal(before.unallocatedAmount, '800.00');
    const cancelled = await api('POST', `/invoicing/payments/${ctx.advance}/cancel`, { ...A(), body: { version: before.version, reason: 'Uji pembatalan' } });
    ok(cancelled, 'cancel');
    assert.equal((await getInv(ctx.invoiceC)).paymentState, 'NOT_PAID', 'the invoice it settled is due again');
    assert.equal((await getPay(ctx.advance)).unallocatedAmount, '0.00', 'a cancelled payment holds no credit');
    const aged = (await api('GET', '/invoicing/reports/aged-balances?side=CUSTOMER', A())).data;
    const row = aged.rows.find((r) => r.partnerId === ctx.customer2);
    assert.equal(cents(row.amountDue), 120000, 'only the invoice is owed now');
  });

  await t.test('7. The cash flow still explains every movement', async () => {
    const report = (await api('GET', `/accounting/reports/cash-flow?dateFrom=${TODAY}&dateTo=${TODAY}`, A())).data;
    assert.equal(report.unexplainedDifference, '0.00');
  });

  const refund = (id, body = {}) => api('POST', `/invoicing/payments/${id}/refund`, { ...A(), body: { idempotencyKey: randomUUID(), journalId: ctx.bnk, method: 'BANK_TRANSFER', ...body } });

  await t.test('8. The open credit of a payment is given back as a refund payment', async () => {
    const adv = await pay({ amount: 900, partnerId: ctx.customer2, partnerType: 'CUSTOMER' });
    ok(adv, 'advance');
    const part = await refund(adv.data.id, { amount: 400 });
    ok(part, 'refund 400');
    ctx.payments.push(part.data.id);
    assert.equal(part.data.direction, 'OUTBOUND', 'a customer gets the money back');
    assert.equal(part.data.refundOfId, adv.data.id);
    assert.equal(part.data.unallocatedAmount, '0.00', 'a refund holds no credit itself');
    const source = await getPay(adv.data.id);
    assert.equal(source.unallocatedAmount, '500.00');
    assert.equal(source.refundedAmount, '400.00');
    const lines = (await getPay(part.data.id)).journalEntries[0].lines;
    assert.equal(cents(lines.filter((l) => Number(l.debit) > 0).reduce((s, l) => s + Number(l.debit), 0)), 40000, 'Dr receivable');
    assert.equal(cents(lines.filter((l) => Number(l.credit) > 0).reduce((s, l) => s + Number(l.credit), 0)), 40000, 'Cr bank');

    assert.equal((await refund(adv.data.id, { amount: 600 })).status, 400, 'more than the credit holds');
    const blocked = await api('POST', `/invoicing/payments/${adv.data.id}/cancel`, { ...A(), body: { version: source.version, reason: 'Uji' } });
    assert.equal(blocked.status, 400, 'a payment with a refund is cancelled after the refund');
    assert.equal((await refund(part.data.id)).status, 400, 'a refund cannot be refunded');

    // the remaining credit can still be applied, and cancelling the refund gives its amount back to the credit
    const cancelled = await api('POST', `/invoicing/payments/${part.data.id}/cancel`, { ...A(), body: { version: part.data.version, reason: 'Uji' } });
    ok(cancelled, 'cancel the refund');
    assert.equal((await getPay(adv.data.id)).unallocatedAmount, '900.00');
    const all = await refund(adv.data.id);
    ok(all, 'refund everything that is left');
    ctx.payments.push(all.data.id);
    assert.equal(all.data.amount, '900.00');
    assert.equal((await getPay(adv.data.id)).unallocatedAmount, '0.00');
    assert.equal((await refund(adv.data.id)).status, 400, 'nothing left to refund');

    // a vendor gives an advance back: incoming
    const vendorAdv = await pay({ amount: 500, partnerId: ctx.vendor, partnerType: 'VENDOR' });
    ok(vendorAdv, 'advance to the vendor');
    const back = await refund(vendorAdv.data.id);
    ok(back, 'the vendor refunds');
    ctx.payments.push(back.data.id);
    assert.equal(back.data.direction, 'INBOUND');
    const report = (await api('GET', `/accounting/reports/cash-flow?dateFrom=${TODAY}&dateTo=${TODAY}`, A())).data;
    assert.equal(report.unexplainedDifference, '0.00', 'the cash flow explains the refunds too');
  });

  await t.test('8b. The balance of a credit note is paid back with Register Payment on the credit note', async () => {
    const paid = await postedInvoice(ctx.customer, 700);
    ok(await pay({ allocations: [{ invoiceId: paid.id, amount: 700 }] }), 'pay the invoice in full');
    const cn = await api('POST', `/invoicing/invoices/${paid.id}/credit-note`, A());
    ok(cn, 'credit note');
    ctx.invoices.push(cn.data.invoice.id);
    ok(await api('POST', `/invoicing/invoices/${cn.data.invoice.id}/post`, { ...A(), body: { version: (await getInv(cn.data.invoice.id)).version } }), 'post the credit note');
    const posted = await getInv(cn.data.invoice.id);
    assert.equal(posted.paymentState, 'NOT_PAID', 'the invoice was paid: the credit note settled nothing and holds its whole balance');
    const refund = await pay({ allocations: [{ invoiceId: cn.data.invoice.id, amount: 700 }] });
    ok(refund, 'register the payment on the credit note');
    assert.equal(refund.data.direction, 'OUTBOUND', 'money goes back to the customer');
    assert.equal((await getInv(cn.data.invoice.id)).paymentState, 'PAID');
    assert.equal((await credits((await postedInvoice(ctx.customer, 50)).id)).filter((c) => c.kind === 'CREDIT_NOTE' && c.id === cn.data.invoice.id).length, 0, 'a credit note that was paid back is no longer open');
  });

  await t.test('9. A payment difference is written off ("Mark as fully paid") or kept open', async () => {
    const accounts = (await api('GET', '/accounting/accounts', A())).data;
    const expense = accounts.find((a) => a.type === 'EXPENSE' && !a.role && a.isActive);
    const income = accounts.find((a) => a.type === 'INCOME' && !a.role && a.isActive);
    const receivable = accounts.find((a) => a.role === 'RECEIVABLE');
    const net = (lines, account) => lines.filter((l) => l.accountCode === account.code).reduce((s, l) => s + cents(l.debit) - cents(l.credit), 0);

    // short: 950 received for 1.000 due
    const inv = await postedInvoice(ctx.customer, 1000);
    const noHandling = await pay({ amount: 950, allocations: [{ invoiceId: inv.id, amount: 1000 }] });
    assert.equal(noHandling.status, 400, 'short without writing it off is refused');
    const noAccount = await pay({ amount: 950, differenceHandling: 'WRITE_OFF', allocations: [{ invoiceId: inv.id, amount: 1000 }] });
    assert.equal(noAccount.status, 400, 'a difference account is needed');
    const control = await pay({ amount: 950, differenceHandling: 'WRITE_OFF', writeoffAccountId: receivable.id, allocations: [{ invoiceId: inv.id, amount: 1000 }] });
    assert.equal(control.status, 400, 'not on the receivable account');
    const short = await pay({ amount: 950, differenceHandling: 'WRITE_OFF', writeoffAccountId: expense.id, allocations: [{ invoiceId: inv.id, amount: 1000 }] });
    ok(short, 'mark as fully paid');
    assert.equal(short.data.amount, '950.00');
    assert.equal(short.data.unallocatedAmount, '0.00');
    assert.equal((await getInv(inv.id)).paymentState, 'PAID', 'paid in full although 950 came in');
    const entry = (await getPay(short.data.id)).journalEntries[0].lines;
    assert.equal(net(entry, expense), 5000, '50 to the difference account, a loss');
    assert.equal(net(entry, receivable), -100000, 'the receivable is settled in full');

    // F: one allocation of a short pay that was written off cannot be removed on its own (the payment settled more than it received)
    const shortAlloc = await prisma.documentAllocation.findFirstOrThrow({ where: { paymentId: short.data.id, status: 'ACTIVE' } });
    const removeShort = await api('POST', `/invoicing/invoices/${inv.id}/credits/${shortAlloc.id}/remove`, A());
    assert.equal(removeShort.status, 400, 'removing the allocation of a written-off short pay is refused');
    assert.match(JSON.stringify(removeShort.data), /settled more than it received/);

    // over: 1.020 received for 1.000 due, the 20 is written off to income instead of kept open
    const inv2 = await postedInvoice(ctx.customer, 1000);
    const over = await pay({ amount: 1020, differenceHandling: 'WRITE_OFF', writeoffAccountId: income.id, allocations: [{ invoiceId: inv2.id, amount: 1000 }] });
    ok(over, 'over, written off');
    assert.equal(over.data.unallocatedAmount, '0.00', 'nothing stays open');
    const overLines = (await getPay(over.data.id)).journalEntries[0].lines;
    assert.equal(net(overLines, income), -2000, '20 gained');

    // the same overpayment kept open
    const inv3 = await postedInvoice(ctx.customer, 1000);
    const kept = await pay({ amount: 1020, allocations: [{ invoiceId: inv3.id, amount: 1000 }] });
    ok(kept, 'kept open');
    assert.equal(kept.data.unallocatedAmount, '20.00');
  });
});
