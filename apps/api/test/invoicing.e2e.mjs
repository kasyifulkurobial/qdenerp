// Phase 11 — Invoicing, Vendor Bills & Payments E2E suite.
//
// Runs against an API instance connected to an ISOLATED database (see Run.md §9):
//   DATABASE_URL=...nusa_erp_test PORT=4100 node dist/main.js
//   DATABASE_URL=...nusa_erp_test API_URL=http://127.0.0.1:4100/api/v1 node --test test/invoicing.e2e.mjs
// Requires `nest build` (the ledger unit checks load the compiled LedgerService).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';

const BASE_URL = process.env.API_URL || 'http://127.0.0.1:4100/api/v1';
if (!/_test\b|_test\?/.test(process.env.DATABASE_URL || '')) {
  throw new Error('invoicing.e2e.mjs refuses to run: DATABASE_URL must point to an isolated *_test database.');
}

const require = createRequire(import.meta.url);
const { LedgerService } = require('../dist/modules/invoicing/ledger.service.js');
const prisma = new PrismaClient();
const TAG = Date.now().toString(36).slice(-5).toUpperCase();

async function api(method, path, { token, body } = {}) {
  const res = await fetch(`${BASE_URL}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const type = res.headers.get('content-type') || '';
  let data = null;
  if (type.includes('application/json')) data = await res.json();
  else data = Buffer.from(await res.arrayBuffer());
  return { status: res.status, data, type };
}
const ok = (r, msg) => assert.ok(r.status >= 200 && r.status < 300, `${msg}: HTTP ${r.status} ${JSON.stringify(r.data)}`);
const msg = (r) => JSON.stringify(r.data);

test('Nusa ERP — Invoicing, Vendor Bills & Payments E2E (Phase 11)', async (t) => {
  const ctx = {};
  t.after(async () => {
    // Other suites assume JKT01 starts without contacts: remove this suite's JKT01 fixtures and their documents
    const jktContacts = await prisma.contact.findMany({ where: { name: { startsWith: 'Mitra Jkt ' } }, select: { id: true } });
    const ids = jktContacts.map((c) => c.id);
    if (ids.length) {
      const docs = (await prisma.invoice.findMany({ where: { partnerId: { in: ids } }, select: { id: true } })).map((d) => d.id);
      const pays = (await prisma.payment.findMany({ where: { partnerId: { in: ids } }, select: { id: true } })).map((p) => p.id);
      const entryWhere = { OR: [{ invoiceId: { in: docs } }, { paymentId: { in: pays } }] };
      await prisma.journalEntryLine.deleteMany({ where: { entry: entryWhere } });
      await prisma.journalEntry.updateMany({ where: entryWhere, data: { reversalOfId: null } });
      await prisma.journalEntry.deleteMany({ where: entryWhere });
      await prisma.documentAllocation.deleteMany({ where: { OR: [{ invoiceId: { in: docs } }, { paymentId: { in: pays } }] } });
      await prisma.payment.deleteMany({ where: { id: { in: pays } } });
      await prisma.invoice.deleteMany({ where: { id: { in: docs } } });
      await prisma.contact.deleteMany({ where: { id: { in: ids } } });
    }
    if (ctx.tenantId) {
      await prisma.moduleInstallation.updateMany({ where: { tenantId: ctx.tenantId, moduleId: 'invoicing' }, data: { status: 'INSTALLED' } });
    }
    await prisma.$disconnect();
  });

  const A = () => ({ token: ctx.admin });
  const get = (id, token = ctx.admin) => api('GET', `/invoicing/invoices/${id}`, { token });
  const post = async (id, token = ctx.admin) => {
    const cur = await get(id, token);
    return api('POST', `/invoicing/invoices/${id}/post`, { token, body: { version: cur.data?.version ?? 1 } });
  };
  const balances = async () => {
    const r = await api('GET', '/invoicing/accounts', A());
    ok(r, 'accounts');
    return Object.fromEntries(r.data.map((a) => [a.code, Number(a.balance)]));
  };
  const pay = (allocations, extra = {}, token = ctx.admin) =>
    api('POST', '/invoicing/payments', { token, body: { idempotencyKey: randomUUID(), journalId: ctx.bankJournal, method: 'BANK_TRANSFER', allocations, ...extra } });
  const entrySums = (entry, code) =>
    entry.lines.filter((l) => l.accountCode === code).reduce((acc, l) => acc + Number(l.debit) - Number(l.credit), 0);
  const assertBalanced = (entries) => {
    for (const e of entries) {
      const d = e.lines.reduce((s, l) => s + Math.round(Number(l.debit) * 100), 0);
      const c = e.lines.reduce((s, l) => s + Math.round(Number(l.credit) * 100), 0);
      assert.equal(d, c, `entry ${e.entryNumber} balanced`);
      assert.equal(e.totalDebit, e.totalCredit);
    }
  };

  await t.test('01. Unauthenticated requests are rejected', async () => {
    for (const p of ['/invoicing/overview', '/invoicing/invoices', '/invoicing/payments', '/invoicing/accounts']) {
      assert.equal((await api('GET', p)).status, 401, p);
    }
  });

  await t.test('02. Sessions, module and fixtures', async () => {
    const admin = (await api('POST', '/auth/login', { body: { email: 'admin@nusa.erp', password: 'Admin123!' } })).data;
    ctx.admin = admin.token;
    ctx.tenantId = admin.session.tenant.id;
    ctx.hqId = admin.session.activeCompany.id;
    const staff = (await api('POST', '/auth/login', { body: { email: 'staff@nusa.erp', password: 'Staff123!' } })).data;
    ctx.staff = staff.token;
    ctx.jktId = staff.session.activeCompany.id;
    const adminJkt = (await api('POST', '/auth/login', { body: { email: 'admin@nusa.erp', password: 'Admin123!' } })).data;
    ctx.adminJkt = adminJkt.token;
    ok(await api('POST', '/auth/switch-company', { token: ctx.adminJkt, body: { companyId: ctx.jktId } }), 'switch company');

    for (const moduleId of ['invoicing', 'inventory']) {
      await prisma.moduleInstallation.upsert({
        where: { tenantId_moduleId: { tenantId: ctx.tenantId, moduleId } },
        update: { status: 'INSTALLED' },
        create: { tenantId: ctx.tenantId, moduleId, installedVersion: '1.0.0', status: 'INSTALLED' },
      });
    }

    const uoms = await prisma.uom.findMany({ where: { tenantId: ctx.tenantId } });
    ctx.pcs = uoms.find((u) => u.symbol === 'pcs').id;
    ctx.serviceUom = uoms.find((u) => u.symbol === 'service').id;
    const product = (companyId, name, baseUomId, productType = 'GOODS') =>
      prisma.product.create({ data: { tenantId: ctx.tenantId, companyId, name: `${name} ${TAG}`, internalReference: `FIN-${TAG}-${name.slice(0, 3).toUpperCase()}`, productType, baseUomId, salePrice: 1000, purchasePrice: 500 } });
    ctx.goods = (await product(ctx.hqId, 'Barang Uji', ctx.pcs)).id;
    ctx.service = (await product(ctx.hqId, 'Jasa Uji', ctx.serviceUom, 'SERVICE')).id;
    const contact = (companyId, name, flags) => prisma.contact.create({ data: { tenantId: ctx.tenantId, companyId, type: 'COMPANY', name: `${name} ${TAG}`, ...flags } });
    ctx.partner = (await contact(ctx.hqId, 'Mitra Keuangan', { isCustomer: true, isVendor: true })).id;
    ctx.customerOnly = (await contact(ctx.hqId, 'Pelanggan Saja', { isCustomer: true })).id;
    ctx.jktPartner = (await contact(ctx.jktId, 'Mitra Jkt', { isCustomer: true, isVendor: true })).id;

    const journals = await api('GET', '/invoicing/journals', A());
    ok(journals, 'journals');
    ctx.bankJournal = journals.data.find((j) => j.code === 'BNK').id;
    ctx.cashJournal = journals.data.find((j) => j.code === 'CSH').id;
    ctx.salesJournal = journals.data.find((j) => j.code === 'INV').id;
    assert.deepEqual(journals.data.map((j) => j.code).sort().slice(0, 4), ['BILL', 'BNK', 'CSH', 'INV']);
  });

  await t.test('03. Customer invoice draft: server totals, edits, optimistic locking', async () => {
    const r = await api('POST', '/invoicing/invoices', {
      ...A(),
      body: {
        documentType: 'CUSTOMER_INVOICE',
        partnerId: ctx.partner,
        dueDate: new Date(Date.now() + 30 * 864e5).toISOString(),
        lines: [
          { productId: ctx.goods, quantity: 3, unitPrice: 1000.5, discountPercent: 10 },
          { description: 'Ongkos kirim', quantity: 1, unitPrice: 15000 },
        ],
      },
    });
    ok(r, 'create invoice');
    assert.equal(r.data.status, 'DRAFT');
    assert.equal(r.data.documentNumber, null, 'drafts are not numbered');
    assert.equal(r.data.lines[0].subtotal, '3001.50');
    assert.equal(r.data.lines[0].discountAmount, '300.15');
    assert.equal(r.data.lines[0].totalAmount, '2701.35');
    assert.equal(r.data.totalAmount, '17701.35');
    assert.equal(r.data.journalEntries.length, 0, 'drafts have no accounting effect');
    ctx.inv1 = r.data.id;

    const edit = await api('PUT', `/invoicing/invoices/${ctx.inv1}`, {
      ...A(),
      body: { version: r.data.version, lines: [{ productId: ctx.goods, quantity: 4, unitPrice: 1000.5, discountPercent: 10 }, { description: 'Ongkos kirim', quantity: 1, unitPrice: 15000 }] },
    });
    ok(edit, 'edit draft');
    assert.equal(edit.data.totalAmount, '18601.80');
    const stale = await api('PUT', `/invoicing/invoices/${ctx.inv1}`, { ...A(), body: { version: r.data.version, notes: 'x' } });
    assert.equal(stale.status, 409, 'stale version rejected');

    const vendorOnly = await api('POST', '/invoicing/invoices', { ...A(), body: { documentType: 'VENDOR_BILL', partnerId: ctx.customerOnly, lines: [{ description: 'X', quantity: 1, unitPrice: 1 }] } });
    assert.equal(vendorOnly.status, 400, 'vendor bills require a vendor contact');
    const noDesc = await api('POST', '/invoicing/invoices', { ...A(), body: { documentType: 'CUSTOMER_INVOICE', partnerId: ctx.partner, lines: [{ quantity: 1, unitPrice: 1 }] } });
    assert.equal(noDesc.status, 400);
    const tooPrecise = await api('POST', '/invoicing/invoices', { ...A(), body: { documentType: 'CUSTOMER_INVOICE', partnerId: ctx.partner, lines: [{ description: 'X', quantity: 1, unitPrice: 1.005 }] } });
    assert.equal(tooPrecise.status, 400, 'money has at most 2 decimals');
  });

  await t.test('04. Posting: balanced entry, snapshots, no double posting, immutability', async () => {
    const before = await balances();
    await prisma.product.update({ where: { id: ctx.goods }, data: { name: `Nama Baru ${TAG}` } });
    const p = await post(ctx.inv1);
    ok(p, 'post invoice');
    assert.equal(p.data.status, 'POSTED');
    assert.match(p.data.documentNumber, /^INV\/\d{4}\/\d{6}$/);
    assert.equal(p.data.lines[0].productNameSnapshot, `Barang Uji ${TAG}`, 'posted lines keep the historical product name');
    assert.equal(p.data.journalEntries.length, 1);
    assertBalanced(p.data.journalEntries);
    const e = p.data.journalEntries[0];
    assert.equal(entrySums(e, '1100'), 18601.8, 'Dr receivable');
    assert.equal(entrySums(e, '4100'), -18601.8, 'Cr revenue');
    const after = await balances();
    assert.equal(Math.round((after['1100'] - before['1100']) * 100), 1860180);

    const again = await api('POST', `/invoicing/invoices/${ctx.inv1}/post`, { ...A(), body: { version: p.data.version } });
    assert.equal(again.status, 409, 'cannot post twice');
    const parallel = await Promise.all([1, 2].map(() => api('POST', `/invoicing/invoices/${ctx.inv1}/post`, { ...A(), body: { version: p.data.version } })));
    assert.ok(parallel.every((r) => r.status === 409));
    assert.equal(await prisma.journalEntry.count({ where: { invoiceId: ctx.inv1 } }), 1, 'still one entry');

    const edit = await api('PUT', `/invoicing/invoices/${ctx.inv1}`, { ...A(), body: { version: p.data.version, notes: 'x' } });
    assert.equal(edit.status, 400, 'posted documents are immutable');
    assert.equal((await api('PUT', `/invoicing/journal-entries/${e.id}`, { ...A(), body: {} })).status, 404, 'no endpoint edits journal entries');
  });

  await t.test('05. Ledger service rejects unbalanced or duplicate entries and rolls back', async () => {
    const ledger = new LedgerService(prisma);
    const accounts = await prisma.financialAccount.findMany({ where: { companyId: ctx.hqId } });
    const ar = accounts.find((a) => a.role === 'RECEIVABLE').id;
    const rev = accounts.find((a) => a.role === 'SALES_REVENUE').id;
    const beforeCount = await prisma.journalEntry.count({ where: { companyId: ctx.hqId } });
    const base = { tenantId: ctx.tenantId, companyId: ctx.hqId, journalId: ctx.salesJournal, date: new Date(), reference: 'test', createdById: null };
    const D = (v) => new (require('@prisma/client').Prisma.Decimal)(v);

    await assert.rejects(
      prisma.$transaction((tx) => ledger.post(tx, { ...base, sourceKey: `test:${TAG}:unbalanced`, lines: [{ accountId: ar, label: 'a', debit: D(100) }, { accountId: rev, label: 'b', credit: D(99.99) }] })),
      /tidak seimbang/,
    );
    await assert.rejects(
      prisma.$transaction((tx) => ledger.post(tx, { ...base, sourceKey: `test:${TAG}:both`, lines: [{ accountId: ar, label: 'a', debit: D(5), credit: D(5) }, { accountId: rev, label: 'b', credit: D(0) }] })),
      /minimal dua baris|debit atau kredit/,
    );
    const foreign = await prisma.financialAccount.findFirst({ where: { companyId: ctx.jktId } });
    if (foreign) {
      await assert.rejects(
        prisma.$transaction((tx) => ledger.post(tx, { ...base, sourceKey: `test:${TAG}:foreign`, lines: [{ accountId: foreign.id, label: 'a', debit: D(1) }, { accountId: rev, label: 'b', credit: D(1) }] })),
        /perusahaan lain/,
      );
    }
    // Atomicity: a failure after a successful posting rolls everything back
    await assert.rejects(
      prisma.$transaction(async (tx) => {
        await ledger.post(tx, { ...base, sourceKey: `test:${TAG}:rollback`, lines: [{ accountId: ar, label: 'a', debit: D(1) }, { accountId: rev, label: 'b', credit: D(1) }] });
        throw new Error('boom');
      }),
      /boom/,
    );
    await assert.rejects(
      prisma.$transaction((tx) => ledger.post(tx, { ...base, sourceKey: `invoice:${ctx.inv1}:post`, lines: [{ accountId: ar, label: 'a', debit: D(1) }, { accountId: rev, label: 'b', credit: D(1) }] })),
      /sudah diposting/,
      'duplicate sourceKey is rejected by the database',
    );
    assert.equal(await prisma.journalEntry.count({ where: { companyId: ctx.hqId } }), beforeCount, 'nothing persisted');
  });

  await t.test('06. Company isolation', async () => {
    assert.equal((await get(ctx.inv1, ctx.staff)).status, 404);
    assert.equal((await get(ctx.inv1, ctx.adminJkt)).status, 404);
    const foreignPartner = await api('POST', '/invoicing/invoices', { token: ctx.adminJkt, body: { documentType: 'CUSTOMER_INVOICE', partnerId: ctx.partner, lines: [{ description: 'X', quantity: 1, unitPrice: 1 }] } });
    assert.equal(foreignPartner.status, 400, 'partner of another company rejected');
    const list = await api('GET', '/invoicing/invoices?limit=200', { token: ctx.adminJkt });
    assert.ok(list.data.items.every((i) => i.id !== ctx.inv1));
    const foreignPay = await api('POST', '/invoicing/payments', {
      token: ctx.adminJkt,
      body: { idempotencyKey: randomUUID(), journalId: ctx.bankJournal, method: 'CASH', allocations: [{ invoiceId: ctx.inv1, amount: 1 }] },
    });
    assert.equal(foreignPay.status, 400, 'cross-company payment allocation rejected');
  });

  await t.test('07. Credit note: partial correction applied to the original, cap enforced', async () => {
    const cn = await api('POST', `/invoicing/invoices/${ctx.inv1}/credit-note`, A());
    ok(cn, 'create credit note');
    assert.equal(cn.data.created, true);
    const replay = await api('POST', `/invoicing/invoices/${ctx.inv1}/credit-note`, A());
    assert.equal(replay.data.invoice.id, cn.data.invoice.id, 'existing draft is reused');
    const draft = (await get(cn.data.invoice.id)).data;
    assert.equal(draft.documentType, 'CUSTOMER_CREDIT_NOTE');
    // Credit only the shipping line
    const edit = await api('PUT', `/invoicing/invoices/${draft.id}`, {
      ...A(),
      body: { version: draft.version, lines: [{ quantity: 4, unitPrice: 0 }, { quantity: 1, unitPrice: 15000, description: 'Ongkos kirim' }] },
    });
    ok(edit, 'edit credit note');
    assert.equal(edit.data.totalAmount, '15000.00');
    const added = await api('PUT', `/invoicing/invoices/${draft.id}`, { ...A(), body: { version: edit.data.version, lines: [{ quantity: 1, unitPrice: 1 }] } });
    assert.equal(added.status, 400, 'linked lines cannot be added or removed');

    const posted = await post(draft.id);
    ok(posted, 'post credit note');
    assert.match(posted.data.documentNumber, /^RINV\//);
    assertBalanced(posted.data.journalEntries);
    assert.equal(entrySums(posted.data.journalEntries[0], '1100'), -15000, 'Cr receivable');
    assert.equal(entrySums(posted.data.journalEntries[0], '4100'), 15000, 'Dr revenue');
    const original = (await get(ctx.inv1)).data;
    assert.equal(original.amountPaid, '15000.00');
    assert.equal(original.amountDue, '3601.80');
    assert.equal(original.paymentState, 'PARTIAL');
    assert.equal(original.creditNotes.length, 1);

    const cn2 = await api('POST', `/invoicing/invoices/${ctx.inv1}/credit-note`, A());
    ok(cn2, 'second credit note draft');
    const over = await post(cn2.data.invoice.id);
    assert.equal(over.status, 400, `credit notes cannot exceed the original: ${msg(over)}`);
    ok(await api('POST', `/invoicing/invoices/${cn2.data.invoice.id}/cancel`, { ...A(), body: { version: (await get(cn2.data.invoice.id)).data.version, reason: 'Tidak jadi' } }), 'cancel draft credit note');

    const cancelOriginal = await api('POST', `/invoicing/invoices/${ctx.inv1}/cancel`, { ...A(), body: { version: original.version, reason: 'Salah input' } });
    assert.equal(cancelOriginal.status, 400, 'invoice with an applied credit note cannot be cancelled');
  });

  await t.test('08. Payments: partial, over-allocation, idempotency, full settlement', async () => {
    const before = await balances();
    const p1 = await pay([{ invoiceId: ctx.inv1, amount: 1000 }]);
    ok(p1, 'partial payment');
    assert.match(p1.data.paymentNumber, /^PAY\/IN\//);
    assert.equal(p1.data.direction, 'INBOUND');
    assertBalanced(p1.data.journalEntries);
    assert.equal(entrySums(p1.data.journalEntries[0], '1020'), 1000, 'Dr bank');
    assert.equal(entrySums(p1.data.journalEntries[0], '1100'), -1000, 'Cr receivable');
    assert.equal((await get(ctx.inv1)).data.amountDue, '2601.80');

    const over = await pay([{ invoiceId: ctx.inv1, amount: 2601.81 }]);
    assert.equal(over.status, 400, `overpayment rejected: ${msg(over)}`);

    const key = randomUUID();
    const body = { idempotencyKey: key, journalId: ctx.cashJournal, method: 'CASH', allocations: [{ invoiceId: ctx.inv1, amount: 2601.8 }] };
    const [a, b] = await Promise.all([api('POST', '/invoicing/payments', { ...A(), body }), api('POST', '/invoicing/payments', { ...A(), body })]);
    ok(a, 'idempotent payment a');
    ok(b, 'idempotent payment b');
    assert.equal(a.data.id, b.data.id, 'same idempotency key returns the same payment');
    assert.equal(await prisma.payment.count({ where: { idempotencyKey: key } }), 1);
    const inv = (await get(ctx.inv1)).data;
    assert.equal(inv.paymentState, 'PAID');
    assert.equal(inv.amountDue, '0.00');
    const after = await balances();
    assert.equal(Math.round((after['1100'] - before['1100']) * 100), -360180, 'receivable reduced by exactly the payments');

    const paidAgain = await pay([{ invoiceId: ctx.inv1, amount: 1 }]);
    assert.equal(paidAgain.status, 400, 'paid invoices accept no further allocation');
    ctx.payment1 = p1.data;
  });

  await t.test('09. Concurrent payments cannot exceed the outstanding balance', async () => {
    const inv = await api('POST', '/invoicing/invoices', { ...A(), body: { documentType: 'CUSTOMER_INVOICE', partnerId: ctx.partner, lines: [{ description: 'Konsultasi', quantity: 1, unitPrice: 5000 }] } });
    ok(await post(inv.data.id), 'post');
    ctx.inv2 = inv.data.id;
    const results = await Promise.all([1, 2, 3].map(() => pay([{ invoiceId: ctx.inv2, amount: 3000 }])));
    const statuses = results.map((r) => r.status).sort();
    assert.deepEqual(statuses, [201, 400, 400], `only one fits: ${results.map((r) => r.data?.message ?? r.status).join(' | ')}`);
    const fresh = (await get(ctx.inv2)).data;
    assert.equal(fresh.amountPaid, '3000.00');
    const allocated = await prisma.documentAllocation.aggregate({ where: { invoiceId: ctx.inv2, status: 'ACTIVE' }, _sum: { amount: true } });
    assert.equal(Number(allocated._sum.amount), 3000, 'stored amountPaid equals the sum of active allocations');
  });

  await t.test('10. Payment cancellation posts a reversal and restores the balance', async () => {
    const pay1 = (await api('GET', `/invoicing/payments/${ctx.payment1.id}`, A())).data;
    const c = await api('POST', `/invoicing/payments/${pay1.id}/cancel`, { ...A(), body: { version: pay1.version, reason: 'Transfer gagal' } });
    ok(c, 'cancel payment');
    assert.equal(c.data.status, 'CANCELLED');
    assert.equal(c.data.journalEntries.length, 2, 'original + reversal');
    assertBalanced(c.data.journalEntries);
    assert.ok(c.data.journalEntries[0].isReversed);
    assert.equal(c.data.journalEntries[1].reversalOfId, c.data.journalEntries[0].id);
    const inv = (await get(ctx.inv1)).data;
    assert.equal(inv.amountDue, '1000.00');
    assert.equal(inv.paymentState, 'PARTIAL');
    const again = await api('POST', `/invoicing/payments/${pay1.id}/cancel`, { ...A(), body: { version: c.data.version, reason: 'lagi' } });
    assert.equal(again.status, 409);
  });

  await t.test('11. Vendor bill: goods to purchase clearing, services to expense, duplicate reference blocked', async () => {
    const bill = await api('POST', '/invoicing/invoices', {
      ...A(),
      body: {
        documentType: 'VENDOR_BILL',
        partnerId: ctx.partner,
        vendorReference: `VB-${TAG}`,
        lines: [
          { productId: ctx.goods, quantity: 2, unitPrice: 500 },
          { productId: ctx.service, quantity: 1, unitPrice: 300 },
        ],
      },
    });
    ok(bill, 'create bill');
    const dup = await api('POST', '/invoicing/invoices', { ...A(), body: { documentType: 'VENDOR_BILL', partnerId: ctx.partner, vendorReference: `vb-${TAG}`, lines: [{ description: 'X', quantity: 1, unitPrice: 1 }] } });
    assert.equal(dup.status, 409, 'same vendor reference for the same vendor is rejected');
    const p = await post(bill.data.id);
    ok(p, 'post bill');
    assert.match(p.data.documentNumber, /^BILL\//);
    const e = p.data.journalEntries[0];
    assertBalanced(p.data.journalEntries);
    assert.equal(entrySums(e, '1300'), 1000, 'goods → stock purchase clearing (not expensed)');
    assert.equal(entrySums(e, '5100'), 300, 'service → purchase expense');
    assert.equal(entrySums(e, '2100'), -1300, 'Cr payable');
    ctx.bill1 = bill.data.id;

    const mixed = await pay([{ invoiceId: ctx.inv2, amount: 1 }, { invoiceId: ctx.bill1, amount: 1 }]);
    assert.equal(mixed.status, 400, 'customer and vendor documents cannot share a payment');

    const out = await pay([{ invoiceId: ctx.bill1, amount: 1300 }]);
    ok(out, 'vendor payment');
    assert.equal(out.data.direction, 'OUTBOUND');
    assert.equal(entrySums(out.data.journalEntries[0], '2100'), 1300, 'Dr payable');
    assert.equal(entrySums(out.data.journalEntries[0], '1020'), -1300, 'Cr bank');

    const vcn = await api('POST', `/invoicing/invoices/${ctx.bill1}/credit-note`, A());
    ok(vcn, 'vendor credit note');
    const vcnDraft = (await get(vcn.data.invoice.id)).data;
    ok(await api('PUT', `/invoicing/invoices/${vcnDraft.id}`, { ...A(), body: { version: vcnDraft.version, lines: [{ quantity: 2, unitPrice: 0 }, { quantity: 1, unitPrice: 300 }] } }), 'edit vcn');
    const vcnPosted = await post(vcnDraft.id);
    ok(vcnPosted, 'post vendor credit note');
    assert.equal(entrySums(vcnPosted.data.journalEntries[0], '2100'), 300, 'Dr payable');
    assert.equal(entrySums(vcnPosted.data.journalEntries[0], '5100'), -300, 'Cr expense');
    assert.equal(vcnPosted.data.amountDue, '300.00', 'bill already paid: credit remains refundable');
    const refund = await pay([{ invoiceId: vcnDraft.id, amount: 300 }]);
    ok(refund, 'vendor refund');
    assert.equal(refund.data.direction, 'INBOUND');
    assert.equal(entrySums(refund.data.journalEntries[0], '2100'), -300);
  });

  await t.test('12. Sales down payments: %, fixed, cap, idempotency, deduction, single revenue recognition', async () => {
    const so = await api('POST', '/sales/orders', { ...A(), body: { customerId: ctx.partner, lines: [{ productId: ctx.service, quantity: 10, uomId: ctx.serviceUom, unitPrice: 1000 }] } });
    ok(so, 'create SO');
    ctx.so1 = so.data.id;
    const early = await api('POST', `/invoicing/integrations/sales-orders/${ctx.so1}/invoice`, { ...A(), body: { kind: 'REGULAR', requestKey: randomUUID() } });
    assert.equal(early.status, 400, 'unconfirmed orders cannot be invoiced');
    ok(await api('POST', `/sales/orders/${ctx.so1}/confirm`, A()), 'confirm SO');

    const before = await balances();
    const key = randomUUID();
    const dp1 = await api('POST', `/invoicing/integrations/sales-orders/${ctx.so1}/invoice`, { ...A(), body: { kind: 'DOWN_PAYMENT_PERCENT', percent: 30, requestKey: key } });
    ok(dp1, 'dp 30%');
    assert.equal(dp1.data.invoice.totalAmount, '3000.00');
    assert.equal(dp1.data.invoice.isDownPayment, true);
    const dp1Replay = await api('POST', `/invoicing/integrations/sales-orders/${ctx.so1}/invoice`, { ...A(), body: { kind: 'DOWN_PAYMENT_PERCENT', percent: 30, requestKey: key } });
    assert.equal(dp1Replay.data.invoice.id, dp1.data.invoice.id, 'repeated request returns the same down payment');
    assert.equal(dp1Replay.data.created, false);

    const dp2 = await api('POST', `/invoicing/integrations/sales-orders/${ctx.so1}/invoice`, { ...A(), body: { kind: 'DOWN_PAYMENT_FIXED', amount: 2500, requestKey: randomUUID() } });
    ok(dp2, 'dp fixed');
    assert.equal(dp2.data.invoice.totalAmount, '2500.00');
    const overDp = await api('POST', `/invoicing/integrations/sales-orders/${ctx.so1}/invoice`, { ...A(), body: { kind: 'DOWN_PAYMENT_FIXED', amount: 5000, requestKey: randomUUID() } });
    assert.equal(overDp.status, 400, `over-invoicing via down payments rejected: ${msg(overDp)}`);
    const negative = await api('POST', `/invoicing/integrations/sales-orders/${ctx.so1}/invoice`, { ...A(), body: { kind: 'DOWN_PAYMENT_FIXED', amount: -1, requestKey: randomUUID() } });
    assert.equal(negative.status, 400);

    const dp1Posted = await post(dp1.data.invoice.id);
    ok(dp1Posted, 'post dp1');
    assert.match(dp1Posted.data.documentNumber, /^DP\//);
    assert.equal(entrySums(dp1Posted.data.journalEntries[0], '2200'), -3000, 'Cr customer down payment liability');
    assert.equal(entrySums(dp1Posted.data.journalEntries[0], '4100'), 0, 'down payments are not revenue');
    assert.equal(dp1Posted.data.paymentState, 'NOT_PAID', 'a down payment invoice is not automatically paid');
    ok(await pay([{ invoiceId: dp1.data.invoice.id, amount: 3000 }]), 'pay dp1');

    const dp2Draft = (await get(dp2.data.invoice.id)).data;
    ok(await api('POST', `/invoicing/invoices/${dp2Draft.id}/cancel`, { ...A(), body: { version: dp2Draft.version, reason: 'Diganti' } }), 'cancel dp2 draft');

    const final = await api('POST', `/invoicing/integrations/sales-orders/${ctx.so1}/invoice`, { ...A(), body: { kind: 'REGULAR', requestKey: randomUUID() } });
    ok(final, 'final invoice');
    const finalDraft = (await get(final.data.invoice.id)).data;
    const deduction = finalDraft.lines.find((l) => l.lineKind === 'DOWN_PAYMENT_DEDUCTION');
    assert.ok(deduction, 'posted down payment is deducted');
    assert.equal(deduction.totalAmount, '-3000.00');
    assert.equal(deduction.downPaymentInvoiceId, dp1.data.invoice.id);
    assert.equal(finalDraft.totalAmount, '7000.00');
    const sameDraft = await api('POST', `/invoicing/integrations/sales-orders/${ctx.so1}/invoice`, { ...A(), body: { kind: 'REGULAR', requestKey: randomUUID() } });
    assert.equal(sameDraft.data.invoice.id, finalDraft.id, 'open regular draft is returned instead of a duplicate');

    const finalPosted = await post(finalDraft.id);
    ok(finalPosted, 'post final');
    const e = finalPosted.data.journalEntries[0];
    assertBalanced(finalPosted.data.journalEntries);
    assert.equal(entrySums(e, '1100'), 7000);
    assert.equal(entrySums(e, '2200'), 3000, 'Dr down payment liability (cleared)');
    assert.equal(entrySums(e, '4100'), -10000, 'revenue recognised once, in full');
    const after = await balances();
    assert.equal(Math.round((after['4100'] - before['4100']) * 100), -1000000, 'total revenue for the order = order total');
    assert.equal(Math.round((after['2200'] - before['2200']) * 100), 0, 'liability fully released');

    const nothing = await api('POST', `/invoicing/integrations/sales-orders/${ctx.so1}/invoice`, { ...A(), body: { kind: 'REGULAR', requestKey: randomUUID() } });
    assert.equal(nothing.status, 400, 'nothing left to invoice');
    const lateDp = await api('POST', `/invoicing/integrations/sales-orders/${ctx.so1}/invoice`, { ...A(), body: { kind: 'DOWN_PAYMENT_FIXED', amount: 1, requestKey: randomUUID() } });
    assert.equal(lateDp.status, 400, 'fully invoiced orders accept no down payment');
    const dpCancel = await api('POST', `/invoicing/invoices/${dp1.data.invoice.id}/cancel`, { ...A(), body: { version: (await get(dp1.data.invoice.id)).data.version, reason: 'x x x' } });
    assert.equal(dpCancel.status, 400, 'deducted down payment cannot be cancelled');

    const summary = await api('GET', `/invoicing/integrations/sales-orders/${ctx.so1}`, A());
    ok(summary, 'SO summary');
    assert.equal(summary.data.invoices.length, 1);
    assert.equal(summary.data.downPayments.length, 2);
    assert.equal(summary.data.invoicedAmount, '10000.00');
    assert.equal(summary.data.downPaymentUndeducted, '0.00');
  });

  await t.test('13. Multiple down payments with partial final deduction', async () => {
    const so = await api('POST', '/sales/orders', { ...A(), body: { customerId: ctx.partner, lines: [{ productId: ctx.service, quantity: 4, uomId: ctx.serviceUom, unitPrice: 2500 }] } });
    ok(await api('POST', `/sales/orders/${so.data.id}/confirm`, A()), 'confirm');
    const mk = (body) => api('POST', `/invoicing/integrations/sales-orders/${so.data.id}/invoice`, { ...A(), body: { requestKey: randomUUID(), ...body } });
    const a = await mk({ kind: 'DOWN_PAYMENT_PERCENT', percent: 20 });
    const b = await mk({ kind: 'DOWN_PAYMENT_FIXED', amount: 1500 });
    ok(await post(a.data.invoice.id), 'post dp a');
    ok(await post(b.data.invoice.id), 'post dp b');
    // Invoice only 1 of 4 units: 2500, deductions capped at 2500 (2000 from a + 500 from b)
    const fin = await mk({ kind: 'REGULAR' });
    const draft = (await get(fin.data.invoice.id)).data;
    const productLine = draft.lines.find((l) => l.lineKind === 'PRODUCT');
    const edited = await api('PUT', `/invoicing/invoices/${draft.id}`, {
      ...A(),
      body: { version: draft.version, lines: draft.lines.map((l) => ({ quantity: l === productLine ? 1 : Number(l.quantity), unitPrice: Math.max(0, Number(l.unitPrice)), discountPercent: Number(l.discountPercent) })) },
    });
    ok(edited, 'reduce quantity');
    // Deductions stay as generated (3500) and now exceed the product total: posting must refuse a negative invoice
    assert.equal((await post(draft.id)).status, 400, 'invoice total cannot be negative after deductions');
    ok(await api('POST', `/invoicing/invoices/${draft.id}/cancel`, { ...A(), body: { version: edited.data.version, reason: 'Ulang' } }), 'cancel');
    const fin2 = (await get((await mk({ kind: 'REGULAR' })).data.invoice.id)).data;
    assert.equal(fin2.lines.filter((l) => l.lineKind === 'DOWN_PAYMENT_DEDUCTION').length, 2, 'both down payments deducted');
    assert.equal(fin2.totalAmount, '6500.00', '10000 − 2000 − 1500');
    ok(await post(fin2.id), 'post final');
  });

  await t.test('14. Delivery-based invoicing uses real Inventory deliveries', async () => {
    const receipt = await api('POST', '/inventory/operations', { ...A(), body: { type: 'RECEIPT', lines: [{ productId: ctx.goods, uomId: ctx.pcs, plannedQuantity: 20 }] } });
    if (receipt.status === 400) {
      // The isolated DB needs a warehouse when this suite runs before the inventory suite
      ok(await api('POST', '/inventory/warehouses', { ...A(), body: { name: `Gudang Fin ${TAG}`, code: `F${TAG}` } }), 'warehouse');
    }
    const r = receipt.status === 400 ? await api('POST', '/inventory/operations', { ...A(), body: { type: 'RECEIPT', lines: [{ productId: ctx.goods, uomId: ctx.pcs, plannedQuantity: 20 }] } }) : receipt;
    ok(r, 'receipt');
    ok(await api('POST', `/inventory/operations/${r.data.id}/validate`, { ...A(), body: { version: r.data.version, lines: [{ lineId: r.data.lines[0].id, doneQuantity: 20 }] } }), 'validate receipt');

    const so = await api('POST', '/sales/orders', { ...A(), body: { customerId: ctx.partner, lines: [{ productId: ctx.goods, quantity: 5, uomId: ctx.pcs, unitPrice: 1000 }] } });
    ok(await api('POST', `/sales/orders/${so.data.id}/confirm`, A()), 'confirm');
    const none = await api('POST', `/invoicing/integrations/sales-orders/${so.data.id}/invoice`, { ...A(), body: { kind: 'REGULAR', basis: 'DELIVERED', requestKey: randomUUID() } });
    assert.equal(none.status, 400, 'nothing delivered yet → nothing to invoice');

    const delivery = (await api('GET', `/inventory/operations?salesOrderId=${so.data.id}`, A())).data.items[0];
    const d = (await api('GET', `/inventory/operations/${delivery.id}`, A())).data;
    ok(await api('POST', `/inventory/operations/${d.id}/validate`, { ...A(), body: { version: d.version, lines: [{ lineId: d.lines[0].id, doneQuantity: 2 }] } }), 'deliver 2');

    const inv = await api('POST', `/invoicing/integrations/sales-orders/${so.data.id}/invoice`, { ...A(), body: { kind: 'REGULAR', basis: 'DELIVERED', requestKey: randomUUID() } });
    ok(inv, 'invoice delivered');
    const draft = (await get(inv.data.invoice.id)).data;
    assert.equal(draft.lines[0].quantity, '2', 'only delivered quantity is invoiced');
    assert.equal(draft.invoicingBasis, 'DELIVERED');
    const more = await api('PUT', `/invoicing/invoices/${draft.id}`, { ...A(), body: { version: draft.version, lines: [{ quantity: 3, unitPrice: 1000 }] } });
    ok(more, 'raise quantity on draft');
    assert.equal((await post(draft.id)).status, 400, 'posting re-checks delivered quantity');
  });

  await t.test('15. Purchase bills: idempotent generation, partial billing by receipt, no double billing', async () => {
    const po = await api('POST', '/purchase/orders', { ...A(), body: { vendorId: ctx.partner, lines: [{ productId: ctx.goods, quantity: 10, uomId: ctx.pcs, unitPrice: 500 }] } });
    ok(po, 'PO');
    ok(await api('POST', `/purchase/orders/${po.data.id}/confirm`, A()), 'confirm PO');
    const key = randomUUID();
    const noneYet = await api('POST', `/invoicing/integrations/purchase-orders/${po.data.id}/bill`, { ...A(), body: { basis: 'RECEIVED', requestKey: key } });
    assert.equal(noneYet.status, 400, 'nothing received → nothing to bill on receipt basis');

    const receipt = (await api('GET', `/inventory/operations?purchaseOrderId=${po.data.id}`, A())).data.items[0];
    const r = (await api('GET', `/inventory/operations/${receipt.id}`, A())).data;
    ok(await api('POST', `/inventory/operations/${r.id}/validate`, { ...A(), body: { version: r.version, lines: [{ lineId: r.lines[0].id, doneQuantity: 6 }] } }), 'receive 6');

    const bill = await api('POST', `/invoicing/integrations/purchase-orders/${po.data.id}/bill`, { ...A(), body: { basis: 'RECEIVED', requestKey: key } });
    ok(bill, 'bill received');
    const replay = await api('POST', `/invoicing/integrations/purchase-orders/${po.data.id}/bill`, { ...A(), body: { basis: 'RECEIVED', requestKey: randomUUID() } });
    assert.equal(replay.data.invoice.id, bill.data.invoice.id, 'open draft bill returned, no duplicate');
    const draft = (await get(bill.data.invoice.id)).data;
    assert.equal(draft.lines[0].quantity, '6');
    assert.ok(draft.lines[0].purchaseOrderLineId, 'PO line relationship preserved');
    ok(await api('PUT', `/invoicing/invoices/${draft.id}`, { ...A(), body: { version: draft.version, vendorReference: `PO-INV-${TAG}` } }), 'set vendor reference');
    ok(await post(draft.id), 'post bill');

    const again = await api('POST', `/invoicing/integrations/purchase-orders/${po.data.id}/bill`, { ...A(), body: { basis: 'RECEIVED', requestKey: randomUUID() } });
    assert.equal(again.status, 400, 'already billed what was received');
    const rest = await api('POST', `/invoicing/integrations/purchase-orders/${po.data.id}/bill`, { ...A(), body: { basis: 'ORDERED', requestKey: randomUUID() } });
    ok(rest, 'bill the rest on ordered basis');
    assert.equal((await get(rest.data.invoice.id)).data.lines[0].quantity, '4');
    const summary = await api('GET', `/invoicing/integrations/purchase-orders/${po.data.id}`, A());
    assert.equal(summary.data.invoices.length, 2);
  });

  await t.test('16. Permissions: employee drafts but cannot post or register payments', async () => {
    const draft = await api('POST', '/invoicing/invoices', { token: ctx.staff, body: { documentType: 'CUSTOMER_INVOICE', partnerId: ctx.jktPartner, lines: [{ description: 'Jasa', quantity: 1, unitPrice: 100 }] } });
    ok(draft, 'employee creates draft');
    assert.equal((await post(draft.data.id, ctx.staff)).status, 403, 'employee lacks invoicing.post');
    ok(await post(draft.data.id, ctx.adminJkt), 'admin posts in JKT01');
    const journals = await api('GET', '/invoicing/journals', { token: ctx.staff });
    const payment = await api('POST', '/invoicing/payments', {
      token: ctx.staff,
      body: { idempotencyKey: randomUUID(), journalId: journals.data.find((j) => j.code === 'CSH').id, method: 'CASH', allocations: [{ invoiceId: draft.data.id, amount: 100 }] },
    });
    assert.equal(payment.status, 403, 'employee lacks invoicing.payments.register');
    assert.equal((await api('POST', '/invoicing/journals', { token: ctx.staff, body: { code: 'BCA', name: 'BCA', type: 'BANK', accountCode: '1021' } })).status, 403);
    assert.equal((await api('GET', '/invoicing/reports/partner-balances', { token: ctx.staff })).status, 403);
  });

  await t.test('17. PDFs are authenticated, scoped and rendered from snapshots', async () => {
    const pdf = await api('GET', `/invoicing/invoices/${ctx.inv1}/pdf`, A());
    assert.equal(pdf.status, 200);
    assert.match(pdf.type, /application\/pdf/);
    assert.equal(pdf.data.subarray(0, 4).toString(), '%PDF');
    assert.equal((await api('GET', `/invoicing/invoices/${ctx.inv1}/pdf`)).status, 401);
    assert.equal((await api('GET', `/invoicing/invoices/${ctx.inv1}/pdf`, { token: ctx.staff })).status, 404);
    const receipt = await api('GET', `/invoicing/payments/${ctx.payment1.id}/pdf`, A());
    assert.equal(receipt.status, 200);
    assert.equal(receipt.data.subarray(0, 4).toString(), '%PDF');
  });

  await t.test('18. Ledger integrity, reports, smart-button summaries and audit trail', async () => {
    const entries = await prisma.journalEntry.findMany({ where: { companyId: ctx.hqId }, include: { lines: true } });
    for (const e of entries) {
      const d = e.lines.reduce((s, l) => s + Math.round(Number(l.debit) * 100), 0);
      const c = e.lines.reduce((s, l) => s + Math.round(Number(l.credit) * 100), 0);
      assert.equal(d, c, `entry ${e.entryNumber}`);
      assert.ok(e.lines.every((l) => (Number(l.debit) > 0) !== (Number(l.credit) > 0)), 'one side per line');
    }
    // Stored amountPaid always equals active allocations
    const docs = await prisma.invoice.findMany({ where: { companyId: ctx.hqId, status: 'POSTED' }, include: { allocations: { where: { status: 'ACTIVE' } }, appliedCredits: { where: { status: 'ACTIVE' } } } });
    for (const d of docs) {
      const isCredit = d.documentType.endsWith('CREDIT_NOTE');
      const settled = d.allocations.reduce((s, a) => s + Number(a.amount), 0) + (isCredit ? d.appliedCredits.reduce((s, a) => s + Number(a.amount), 0) : 0);
      assert.equal(Math.round(settled * 100), Math.round(Number(d.amountPaid) * 100), `amountPaid of ${d.documentNumber}`);
    }

    const contact = await api('GET', `/invoicing/integrations/contacts/${ctx.partner}`, A());
    ok(contact, 'contact summary');
    assert.ok(contact.data.customerInvoices >= 5);
    assert.ok(contact.data.vendorBills >= 3);
    assert.ok(contact.data.payments >= 4);
    const balances = await api('GET', '/invoicing/reports/partner-balances?side=CUSTOMER', A());
    ok(balances, 'partner balances');
    const row = balances.data.find((r) => r.partnerId === ctx.partner);
    assert.ok(row && Number(row.amountDue) > 0);
    ok(await api('GET', '/invoicing/overview', A()), 'overview');

    const audits = await prisma.auditLog.findMany({ where: { tenantId: ctx.tenantId, entityId: ctx.inv1, action: { startsWith: 'invoicing.' } } });
    assert.ok(audits.some((a) => a.action === 'invoicing.document.posted'));
    assert.ok(audits.every((a) => a.userId), 'actor recorded');
  });

  await t.test('19. Disabled Invoicing module blocks access; Sales keeps working', async () => {
    // Accounting (Phase 12) depends on Invoicing and must be disabled first when installed
    const accounting = await prisma.moduleInstallation.findFirst({ where: { tenantId: ctx.tenantId, moduleId: 'accounting', status: 'INSTALLED' } });
    const pos = await prisma.moduleInstallation.findFirst({ where: { tenantId: ctx.tenantId, moduleId: 'pos', status: 'INSTALLED' } });
    if (pos) ok(await api('POST', '/modules/pos/disable', A()), 'disable POS (depends on this module)');
    if (accounting) ok(await api('POST', '/modules/accounting/disable', A()), 'disable accounting');
    ok(await api('POST', '/modules/invoicing/disable', A()), 'disable');
    assert.equal((await api('GET', '/invoicing/overview', A())).status, 403);
    const so = await api('POST', '/sales/orders', { ...A(), body: { customerId: ctx.partner, lines: [{ productId: ctx.service, quantity: 1, uomId: ctx.serviceUom, unitPrice: 10 }] } });
    ok(await api('POST', `/sales/orders/${so.data.id}/confirm`, A()), 'sales works without invoicing');
    ok(await api('POST', '/modules/invoicing/enable', A()), 'enable');
    ok(await api('GET', '/invoicing/overview', A()), 'restored');
    if (accounting) ok(await api('POST', '/modules/accounting/enable', A()), 'enable accounting');
    if (pos) ok(await api('POST', '/modules/pos/enable', A()), 'enable POS');
  });
});
