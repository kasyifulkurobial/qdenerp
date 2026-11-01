// Phase 17.2a — PPN tax codes and taxed invoices/bills E2E suite.
//
// Runs against an API instance connected to an ISOLATED database:
//   DATABASE_URL=...nusa_erp_test PORT=4100 node dist/main.js
//   DATABASE_URL=...nusa_erp_test API_URL=http://127.0.0.1:4100/api/v1 node --test test/vat.e2e.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';

const BASE_URL = process.env.API_URL || 'http://127.0.0.1:4100/api/v1';
if (!/_test\b|_test\?/.test(process.env.DATABASE_URL || '')) {
  throw new Error('vat.e2e.mjs refuses to run: DATABASE_URL must point to an isolated *_test database.');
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
  const data = type.includes('application/json') ? await res.json() : Buffer.from(await res.arrayBuffer());
  return { status: res.status, data, type };
}
const ok = (r, msg) => assert.ok(r.status >= 200 && r.status < 300, `${msg}: HTTP ${r.status} ${JSON.stringify(r.data)}`);
const rejects = (r, status, pattern, msg) => {
  assert.equal(r.status, status, `${msg}: expected ${status}, got ${r.status} ${JSON.stringify(r.data)}`);
  if (pattern) assert.match(JSON.stringify(r.data), pattern, msg);
};
const sumOf = (entry, code) => entry.lines.filter((l) => l.accountCode === code).reduce((a, l) => a + Number(l.debit) - Number(l.credit), 0);
const balanced = (entry) => {
  const d = entry.lines.reduce((s, l) => s + Math.round(Number(l.debit) * 100), 0);
  const c = entry.lines.reduce((s, l) => s + Math.round(Number(l.credit) * 100), 0);
  assert.equal(d, c, `entry ${entry.entryNumber} balanced`);
};

test('Nusa ERP — PPN tax codes and taxed documents E2E (Phase 17.2a)', async (t) => {
  const ctx = { invoices: [], payments: [], contacts: [], products: [], taxCodes: [] };

  t.after(async () => {
    const entryWhere = { OR: [{ invoiceId: { in: ctx.invoices } }, { paymentId: { in: ctx.payments } }] };
    await prisma.journalEntryLine.deleteMany({ where: { entry: entryWhere } });
    await prisma.journalEntry.updateMany({ where: entryWhere, data: { reversalOfId: null } });
    await prisma.journalEntry.deleteMany({ where: entryWhere });
    await prisma.documentAllocation.deleteMany({ where: { OR: [{ invoiceId: { in: ctx.invoices } }, { creditNoteId: { in: ctx.invoices } }, { paymentId: { in: ctx.payments } }] } });
    await prisma.payment.deleteMany({ where: { id: { in: ctx.payments } } });
    await prisma.invoice.updateMany({ where: { id: { in: ctx.invoices } }, data: { reversedInvoiceId: null } });
    await prisma.invoice.deleteMany({ where: { id: { in: ctx.invoices } } });
    await prisma.taxCode.deleteMany({ where: { id: { in: ctx.taxCodes } } });
    if (ctx.hadNoCodes) await prisma.taxCode.deleteMany({ where: { companyId: ctx.hq, invoiceLines: { none: {} } } });
    await prisma.product.deleteMany({ where: { id: { in: ctx.products } } });
    await prisma.contact.deleteMany({ where: { id: { in: ctx.contacts } } });
    if (ctx.hq && ctx.originalProfile) await prisma.company.update({ where: { id: ctx.hq }, data: ctx.originalProfile });
    await prisma.$disconnect();
  });

  const A = () => ({ token: ctx.admin });
  const get = (id) => api('GET', `/invoicing/invoices/${id}`, A());
  const post = async (id) => api('POST', `/invoicing/invoices/${id}/post`, { ...A(), body: { version: (await get(id)).data.version } });
  const code = (c) => ctx.codes.find((x) => x.code === c).id;

  await t.test('setup: sessions, non-PKP company, fixtures', async () => {
    const admin = (await api('POST', '/auth/login', { body: { email: 'admin@nusa.erp', password: 'Admin123!' } })).data;
    ctx.admin = admin.token;
    ctx.tenantId = admin.session.tenant.id;
    ctx.hq = admin.session.activeCompany.id;
    ctx.staff = (await api('POST', '/auth/login', { body: { email: 'staff@nusa.erp', password: 'Staff123!' } })).data.token;
    const hq = await prisma.company.findUniqueOrThrow({ where: { id: ctx.hq } });
    ctx.originalProfile = { npwp: hq.npwp, nitku: hq.nitku, isPkp: hq.isPkp };
    ctx.hadNoCodes = (await prisma.taxCode.count({ where: { companyId: ctx.hq } })) === 0;
    await prisma.company.update({ where: { id: ctx.hq }, data: { isPkp: false } });
    await prisma.moduleInstallation.updateMany({ where: { tenantId: ctx.tenantId, moduleId: 'invoicing' }, data: { status: 'INSTALLED' } });

    const c = await prisma.contact.create({ data: { tenantId: ctx.tenantId, companyId: ctx.hq, type: 'COMPANY', name: `Mitra PPN ${TAG}`, isCustomer: true, isVendor: true } });
    ctx.partner = c.id;
    ctx.contacts.push(c.id);
    const journals = await api('GET', '/invoicing/journals', A());
    ctx.bank = journals.data.find((j) => j.code === 'BNK').id;
  });

  await t.test('tax codes: standard PPN codes are seeded once', async () => {
    const r = await api('GET', '/taxes', A());
    ok(r, 'list');
    ctx.codes = r.data;
    const k = r.data.find((x) => x.code === 'PPN12-K');
    assert.ok(k, 'PPN Keluaran 12% seeded');
    assert.deepEqual([k.scope, k.rate, k.dppNumerator, k.dppDenominator, k.priceIncluded], ['SALE', '12.00', 11, 12, false]);
    assert.ok(r.data.find((x) => x.code === 'PPN12-M' && x.scope === 'PURCHASE'));
    assert.ok(r.data.find((x) => x.code === 'PPN12-KT' && x.priceIncluded));
    const again = await api('GET', '/taxes', A());
    assert.equal(again.data.length, r.data.length, 'not seeded twice');
    ok(await api('GET', '/taxes?scope=PURCHASE', { token: ctx.staff }), 'members read tax codes');
  });

  await t.test('tax codes: management rules', async () => {
    const body = { code: `LUX-${TAG}`, name: 'PPN 12% barang mewah', scope: 'SALE', rate: 12, dppNumerator: 1, dppDenominator: 1, priceIncluded: false };
    assert.equal((await api('POST', '/taxes', { token: ctx.staff, body })).status, 403, 'staff cannot create');
    rejects(await api('POST', '/taxes', { ...A(), body: { ...body, dppNumerator: 13, dppDenominator: 12 } }), 400, /DPP/, 'DPP factor above 1');
    rejects(await api('POST', '/taxes', { ...A(), body: { ...body, rate: 120 } }), 400, null, 'rate above 100');
    const c = await api('POST', '/taxes', { ...A(), body });
    ok(c, 'create luxury code');
    ctx.taxCodes.push(c.data.id);
    ctx.lux = c.data.id;
    rejects(await api('POST', '/taxes', { ...A(), body }), 409, /already in use/, 'duplicate code');
    const u = await api('PATCH', `/taxes/${ctx.lux}`, { ...A(), body: { name: 'PPN barang mewah 12%' } });
    ok(u, 'rename');
    assert.equal(u.data.name, 'PPN barang mewah 12%');
  });

  await t.test('only PKP companies may charge or credit PPN', async () => {
    const r = await api('POST', '/invoicing/invoices', {
      ...A(),
      body: { documentType: 'CUSTOMER_INVOICE', partnerId: ctx.partner, lines: [{ description: 'Jasa', quantity: 1, unitPrice: 1000, taxCodeId: code('PPN12-K') }] },
    });
    rejects(r, 400, /PKP/, 'non-PKP company');
    ok(await api('PATCH', `/companies/${ctx.hq}`, { ...A(), body: { npwp: '0012345678901000', isPkp: true } }), 'company becomes PKP');
  });

  await t.test('customer invoice: excluded, included and untaxed lines', async () => {
    rejects(
      await api('POST', '/invoicing/invoices', { ...A(), body: { documentType: 'CUSTOMER_INVOICE', partnerId: ctx.partner, lines: [{ description: 'X', quantity: 1, unitPrice: 1, taxCodeId: code('PPN12-M') }] } }),
      400,
      /purchases/,
      'purchase tax on a customer invoice',
    );
    const r = await api('POST', '/invoicing/invoices', {
      ...A(),
      body: {
        documentType: 'CUSTOMER_INVOICE',
        partnerId: ctx.partner,
        lines: [
          { description: `Lisensi ${TAG}`, quantity: 1, unitPrice: 1000000, taxCodeId: code('PPN12-K') },
          { description: 'Paket termasuk PPN', quantity: 1, unitPrice: 111000, taxCodeId: code('PPN12-KT') },
          { description: 'Ongkos kirim', quantity: 2, unitPrice: 25000 },
        ],
      },
    });
    ok(r, 'create');
    ctx.invoices.push(r.data.id);
    ctx.inv = r.data.id;
    const [a, b, c] = r.data.lines;
    assert.deepEqual([a.untaxedAmount, a.taxBase, a.taxAmount, a.taxName], ['1000000.00', '916667.00', '110000.00', 'PPN Keluaran 12% (DPP 11/12)']);
    assert.deepEqual([b.totalAmount, b.untaxedAmount, b.taxAmount], ['111000.00', '100000.00', '11000.00']);
    assert.deepEqual([c.untaxedAmount, c.taxAmount, c.taxCodeId], ['50000.00', '0.00', null]);
    assert.equal(r.data.untaxedTotal, '1150000.00');
    assert.equal(r.data.taxTotal, '121000.00');
    assert.equal(r.data.totalAmount, '1271000.00', 'partner owes untaxed + PPN');
  });

  await t.test('posting: PPN Keluaran (2310) credited, receivable carries the total', async () => {
    const p = await post(ctx.inv);
    ok(p, 'post');
    const e = p.data.journalEntries[0];
    balanced(e);
    assert.equal(sumOf(e, '1100'), 1271000, 'receivable debit');
    assert.equal(sumOf(e, '4100'), -1150000, 'revenue: untaxed amounts only');
    assert.equal(sumOf(e, '2310'), -121000, 'PPN Keluaran credit');

    const pay = await api('POST', '/invoicing/payments', { ...A(), body: { idempotencyKey: randomUUID(), journalId: ctx.bank, method: 'BANK_TRANSFER', allocations: [{ invoiceId: ctx.inv, amount: 1271000 }] } });
    ok(pay, 'full payment incl. PPN');
    ctx.payments.push(pay.data.id);
    assert.equal((await get(ctx.inv)).data.paymentState, 'PAID');
    const pdf = await api('GET', `/invoicing/invoices/${ctx.inv}/pdf`, A());
    assert.equal(pdf.status, 200);
    assert.equal(pdf.data.subarray(0, 5).toString(), '%PDF-');
  });

  await t.test('credit note reverses the PPN from the snapshot, even after the code is archived', async () => {
    ok(await api('PATCH', `/taxes/${code('PPN12-KT')}`, { ...A(), body: { isActive: false } }), 'archive the included code');
    rejects(await api('PATCH', `/taxes/${code('PPN12-K')}`, { ...A(), body: { rate: 11 } }), 400, /already used on documents/, 'rate of a used code is frozen');
    const cn = await api('POST', `/invoicing/invoices/${ctx.inv}/credit-note`, A());
    ok(cn, 'credit note');
    ctx.invoices.push(cn.data.invoice.id);
    const draft = (await get(cn.data.invoice.id)).data;
    assert.equal(draft.taxTotal, '121000.00');
    assert.equal(draft.lines[1].taxCodeId, code('PPN12-KT'), 'archived code kept on the copy');
    // Editing quantities keeps the unchanged (archived) code without re-validating it
    const edit = await api('PUT', `/invoicing/invoices/${draft.id}`, {
      ...A(),
      body: {
        version: draft.version,
        lines: draft.lines.map((l, i) => ({ description: l.description, quantity: i === 0 ? 1 : Number(l.quantity), unitPrice: Number(l.unitPrice), taxCodeId: l.taxCodeId })),
      },
    });
    ok(edit, 'edit credit note');
    assert.equal(edit.data.taxTotal, '121000.00');
    const p = await post(draft.id);
    ok(p, 'post credit note');
    const e = p.data.journalEntries[0];
    balanced(e);
    assert.equal(sumOf(e, '2310'), 121000, 'PPN Keluaran debited back');
    assert.equal(sumOf(e, '1100'), -1271000);
    ok(await api('PATCH', `/taxes/${code('PPN12-KT')}`, { ...A(), body: { isActive: true } }), 'restore');
  });

  await t.test('vendor bill: PPN Masukan (1410) debited', async () => {
    const r = await api('POST', '/invoicing/invoices', {
      ...A(),
      body: { documentType: 'VENDOR_BILL', partnerId: ctx.partner, vendorReference: `PPN-${TAG}`, lines: [{ description: 'Jasa konsultan', quantity: 2, unitPrice: 1000000, taxCodeId: code('PPN12-M') }] },
    });
    ok(r, 'bill');
    ctx.invoices.push(r.data.id);
    assert.equal(r.data.taxTotal, '220000.00');
    assert.equal(r.data.totalAmount, '2220000.00');
    const p = await post(r.data.id);
    ok(p, 'post bill');
    const e = p.data.journalEntries[0];
    balanced(e);
    assert.equal(sumOf(e, '1410'), 220000, 'PPN Masukan debit');
    assert.equal(sumOf(e, '2100'), -2220000, 'payable credit incl. PPN');
    assert.equal(sumOf(e, '5100'), 2000000, 'expense: untaxed');
  });

  await t.test('a company that lost PKP status cannot post new taxed documents', async () => {
    const r = await api('POST', '/invoicing/invoices', {
      ...A(),
      body: { documentType: 'CUSTOMER_INVOICE', partnerId: ctx.partner, lines: [{ description: 'Jasa', quantity: 1, unitPrice: 100000, taxCodeId: code('PPN12-K') }] },
    });
    ok(r, 'draft while PKP');
    ctx.invoices.push(r.data.id);
    ok(await api('PATCH', `/companies/${ctx.hq}`, { ...A(), body: { isPkp: false } }), 'no longer PKP');
    rejects(await post(r.data.id), 400, /PKP/, 'posting blocked');
    // Untaxed documents keep working
    const plain = await api('POST', '/invoicing/invoices', { ...A(), body: { documentType: 'CUSTOMER_INVOICE', partnerId: ctx.partner, lines: [{ description: 'Jasa', quantity: 1, unitPrice: 5000 }] } });
    ok(plain, 'untaxed draft');
    ctx.invoices.push(plain.data.id);
    assert.equal(plain.data.taxTotal, '0.00');
    assert.equal(plain.data.totalAmount, '5000.00');
  });
});
