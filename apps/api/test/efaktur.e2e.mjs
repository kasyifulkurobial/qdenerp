// Phase 17.3 — e-Faktur Coretax export (TaxInvoiceBulk XML) E2E suite.
//
// Runs against an API instance connected to an ISOLATED database:
//   DATABASE_URL=...nusa_erp_test PORT=4100 node dist/main.js
//   DATABASE_URL=...nusa_erp_test API_URL=http://127.0.0.1:4100/api/v1 node --test test/efaktur.e2e.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { PrismaClient } from '@prisma/client';

const BASE_URL = process.env.API_URL || 'http://127.0.0.1:4100/api/v1';
if (!/_test\b|_test\?/.test(process.env.DATABASE_URL || '')) {
  throw new Error('efaktur.e2e.mjs refuses to run: DATABASE_URL must point to an isolated *_test database.');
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
const rejects = (r, status, pattern, msg) => {
  assert.equal(r.status, status, `${msg}: expected ${status}, got ${r.status} ${JSON.stringify(r.data)}`);
  if (pattern) assert.match(JSON.stringify(r.data), pattern, msg);
};

/** Minimal reader for the generated file: one object per TaxInvoice with its GoodService lines. */
function parseBulk(xml) {
  const text = (block, tag) => {
    const m = block.match(new RegExp(`<${tag}>([^<]*)</${tag}>|<${tag}/>`));
    return m ? (m[1] ?? '') : undefined;
  };
  const invoices = [...xml.matchAll(/<TaxInvoice>([\s\S]*?)<\/TaxInvoice>/g)].map(([, b]) => {
    const head = b.split('<ListOfGoodService>')[0];
    const fields = Object.fromEntries(
      ['TaxInvoiceDate', 'TaxInvoiceOpt', 'TrxCode', 'AddInfo', 'RefDesc', 'SellerIDTKU', 'BuyerTin', 'BuyerDocument', 'BuyerCountry', 'BuyerDocumentNumber', 'BuyerName', 'BuyerAdress', 'BuyerEmail', 'BuyerIDTKU'].map((k) => [k, text(head, k)]),
    );
    fields.lines = [...b.matchAll(/<GoodService>([\s\S]*?)<\/GoodService>/g)].map(([, g]) =>
      Object.fromEntries(['Opt', 'Code', 'Name', 'Unit', 'Price', 'Qty', 'TotalDiscount', 'TaxBase', 'OtherTaxBase', 'VATRate', 'VAT', 'STLGRate', 'STLG'].map((k) => [k, text(g, k)])),
    );
    return fields;
  });
  return { tin: text(xml, 'TIN'), invoices };
}
const cents = (v) => Math.round(Number(v) * 100);

test('Nusa ERP — e-Faktur Coretax export E2E (Phase 17.3)', async (t) => {
  const ctx = { invoices: [], contacts: [], taxCodes: [], uoms: [] };

  t.after(async () => {
    await prisma.journalEntryLine.deleteMany({ where: { entry: { invoiceId: { in: ctx.invoices } } } });
    await prisma.journalEntry.updateMany({ where: { invoiceId: { in: ctx.invoices } }, data: { reversalOfId: null } });
    await prisma.journalEntry.deleteMany({ where: { invoiceId: { in: ctx.invoices } } });
    await prisma.invoice.deleteMany({ where: { id: { in: ctx.invoices } } });
    await prisma.taxCode.deleteMany({ where: { id: { in: ctx.taxCodes } } });
    await prisma.uom.deleteMany({ where: { id: { in: ctx.uoms } } });
    await prisma.contactAddress.deleteMany({ where: { contactId: { in: ctx.contacts } } });
    await prisma.contact.deleteMany({ where: { id: { in: ctx.contacts } } });
    if (ctx.pcs) await prisma.uom.update({ where: { id: ctx.pcs }, data: { coretaxUnitCode: ctx.pcsCode } });
    if (ctx.hq && ctx.originalProfile) await prisma.company.update({ where: { id: ctx.hq }, data: ctx.originalProfile });
    await prisma.$disconnect();
  });

  const A = () => ({ token: ctx.admin });
  const get = (id) => api('GET', `/invoicing/invoices/${id}`, A());
  const list = (q = '') => api('GET', `/invoicing/efaktur${q}`, A());
  const rowOf = async (id) => (await list()).data.rows.find((r) => r.invoiceId === id);
  const code = (c) => ctx.codes.find((x) => x.code === c).id;
  const contact = async (name, tax, address) => {
    const c = await prisma.contact.create({ data: { tenantId: ctx.tenantId, companyId: ctx.hq, type: 'COMPANY', name, email: tax ? `pajak.${TAG.toLowerCase()}@contoh.test` : null, isCustomer: true, ...tax } });
    ctx.contacts.push(c.id);
    if (address) await prisma.contactAddress.create({ data: { tenantId: ctx.tenantId, contactId: c.id, street: address, city: 'Jakarta Selatan', province: 'DKI Jakarta', postalCode: '12940' } });
    return c.id;
  };
  const invoice = async (partnerId, lines) => {
    const r = await api('POST', '/invoicing/invoices', { ...A(), body: { documentType: 'CUSTOMER_INVOICE', partnerId, invoiceDate: TODAY, lines } });
    ok(r, 'create invoice');
    ctx.invoices.push(r.data.id);
    ok(await api('POST', `/invoicing/invoices/${r.data.id}/post`, { ...A(), body: { version: r.data.version } }), 'post invoice');
    return (await get(r.data.id)).data;
  };

  await t.test('setup: PKP company, buyers, units', async () => {
    const admin = (await api('POST', '/auth/login', { body: { email: 'admin@nusa.erp', password: 'Admin123!' } })).data;
    ctx.admin = admin.token;
    ctx.tenantId = admin.session.tenant.id;
    ctx.hq = admin.session.activeCompany.id;
    ctx.staff = (await api('POST', '/auth/login', { body: { email: 'staff@nusa.erp', password: 'Staff123!' } })).data.token;
    const hq = await prisma.company.findUniqueOrThrow({ where: { id: ctx.hq } });
    ctx.originalProfile = { npwp: hq.npwp, nitku: hq.nitku, isPkp: hq.isPkp };
    await prisma.moduleInstallation.updateMany({ where: { tenantId: ctx.tenantId, moduleId: 'invoicing' }, data: { status: 'INSTALLED' } });
    ok(await api('PATCH', `/companies/${ctx.hq}`, { ...A(), body: { npwp: '0012345678901000', nitku: '0012345678901000000001', isPkp: true } }), 'company is PKP');
    ctx.codes = (await api('GET', '/taxes', A())).data;
    const lux = await api('POST', '/taxes', { ...A(), body: { code: `LUX-${TAG}`, name: 'PPN 12% barang mewah', scope: 'SALE', rate: 12, dppNumerator: 1, dppDenominator: 1, priceIncluded: false } });
    ok(lux, 'luxury code');
    ctx.taxCodes.push(lux.data.id);
    ctx.lux = lux.data.id;

    ctx.npwpBuyer = await contact(`PT Mitra & Rekan ${TAG}`, { taxIdType: 'NPWP', taxIdNumber: '0098765432109000', nitku: '0098765432109000000123', isPkp: true }, 'Jl. Melati <7>');
    ctx.nikBuyer = await contact(`Budi ${TAG}`, { taxIdType: 'NIK', taxIdNumber: '3174061502560010' }, 'Jl. Kenanga 3');
    ctx.noIdBuyer = await contact(`Tanpa Identitas ${TAG}`, null, null);

    const pcs = await prisma.uom.findFirstOrThrow({ where: { tenantId: ctx.tenantId, symbol: 'pcs' } });
    ctx.pcs = pcs.id;
    ctx.pcsCode = pcs.coretaxUnitCode;
    const bare = await prisma.uom.create({ data: { tenantId: ctx.tenantId, categoryId: pcs.categoryId, name: `Ikat ${TAG}`, symbol: `ikat${TAG.toLowerCase()}`, conversionFactor: 1 } });
    ctx.uoms.push(bare.id);
    ctx.bare = bare.id;
  });

  await t.test('units: Coretax unit code is validated and stored', async () => {
    rejects(await api('PATCH', `/uom/${ctx.pcs}`, { ...A(), body: { coretaxUnitCode: 'UM.9999' } }), 400, /Coretax/, 'unknown unit code');
    const r = await api('PATCH', `/uom/${ctx.pcs}`, { ...A(), body: { coretaxUnitCode: 'UM.0021' } });
    ok(r, 'set unit code');
    assert.equal(r.data.coretaxUnitCode, 'UM.0021');
  });

  await t.test('list: readiness and issues per invoice', async () => {
    ctx.a = await invoice(ctx.npwpBuyer, [
      { description: 'Lampu LED', quantity: 2, unitPrice: 500000, discountPercent: 10, uomId: ctx.pcs, taxCodeId: code('PPN12-K') },
      { description: 'Paket termasuk PPN', quantity: 3, unitPrice: 12345, uomId: ctx.bare, taxCodeId: code('PPN12-KT') },
      { description: 'Ongkos kirim', quantity: 1, unitPrice: 25000 },
    ]);
    ctx.b = await invoice(ctx.nikBuyer, [{ description: 'Kursi', quantity: 1, unitPrice: 1000000, uomId: ctx.pcs, taxCodeId: code('PPN12-K') }]);
    ctx.c = await invoice(ctx.noIdBuyer, [{ description: 'Meja', quantity: 1, unitPrice: 100000, taxCodeId: code('PPN12-K') }]);
    ctx.d = await invoice(ctx.npwpBuyer, [{ description: 'Jam tangan mewah', quantity: 1, unitPrice: 10000000, uomId: ctx.pcs, taxCodeId: ctx.lux }]);
    ctx.untaxed = await invoice(ctx.npwpBuyer, [{ description: 'Tanpa PPN', quantity: 1, unitPrice: 5000 }]);

    const r = await list(`?from=${TODAY}&to=${TODAY}`);
    ok(r, 'list');
    const rows = Object.fromEntries(r.data.rows.map((x) => [x.invoiceId, x]));
    assert.equal(rows[ctx.untaxed.id], undefined, 'invoices without PPN are not listed');
    assert.equal(rows[ctx.a.id].state, 'READY');
    assert.equal(rows[ctx.a.id].transactionCode, '04', 'DPP nilai lain → 04');
    assert.equal(rows[ctx.a.id].taxTotal, ctx.a.taxTotal);
    assert.match(JSON.stringify(rows[ctx.a.id].issues), /without PPN are not included/);
    assert.match(JSON.stringify(rows[ctx.a.id].issues), /UM\.0033/, 'unit without code falls back');
    assert.equal(rows[ctx.b.id].state, 'READY');
    assert.match(JSON.stringify(rows[ctx.b.id].issues), /buyer NITKU is empty/);
    assert.equal(rows[ctx.c.id].state, 'BLOCKED');
    assert.match(JSON.stringify(rows[ctx.c.id].issues), /buyer tax identity/);
    assert.equal(rows[ctx.d.id].transactionCode, '01', 'full DPP → 01');
    const earlier = await list('?from=2025-01-01&to=2025-01-31');
    assert.equal(earlier.data.rows.some((x) => x.invoiceId === ctx.a.id), false, 'date range filters');
    rejects(await list(`?from=${TODAY}&to=2025-01-01`), 400, /end date/, 'reversed range');
  });

  await t.test('export: XML follows the Coretax TaxInvoiceBulk layout', async () => {
    rejects(await api('POST', '/invoicing/efaktur/export', { token: ctx.staff, body: { invoiceIds: [ctx.a.id] } }), 403, null, 'staff cannot export');
    rejects(await api('POST', '/invoicing/efaktur/export', { ...A(), body: { invoiceIds: [ctx.a.id, ctx.c.id] } }), 400, /buyer tax identity/, 'blocked invoice refuses the file');
    assert.equal((await get(ctx.a.id)).data.efakturExportedAt, null, 'refused export marks nothing');

    const r = await api('POST', '/invoicing/efaktur/export', { ...A(), body: { invoiceIds: [ctx.d.id, ctx.a.id, ctx.b.id] } });
    ok(r, 'export');
    assert.equal(r.data.count, 3);
    assert.match(r.data.filename, /^efaktur-coretax-0012345678901000-\d{12}\.xml$/);
    const xml = r.data.xml;
    assert.match(xml, /^<\?xml version="1.0" encoding="utf-8" \?>\n<TaxInvoiceBulk xmlns:xsi="http:\/\/www.w3.org\/2001\/XMLSchema-instance" xsi:noNamespaceSchemaLocation="TaxInvoice.xsd">/);
    assert.ok(xml.includes('PT Mitra &amp; Rekan') && xml.includes('Jl. Melati &lt;7&gt;'), 'text is escaped');
    const bulk = parseBulk(xml);
    assert.equal(bulk.tin, '0012345678901000');
    const byRef = Object.fromEntries(bulk.invoices.map((i) => [i.RefDesc, i]));

    const a = byRef[ctx.a.documentNumber];
    assert.deepEqual(
      [a.TaxInvoiceDate, a.TaxInvoiceOpt, a.TrxCode, a.AddInfo, a.SellerIDTKU, a.BuyerTin, a.BuyerDocument, a.BuyerCountry, a.BuyerDocumentNumber, a.BuyerIDTKU],
      [TODAY, 'Normal', '04', '', '0012345678901000000001', '0098765432109000', 'TIN', 'IND', '', '0098765432109000000123'],
    );
    assert.equal(a.BuyerEmail, `pajak.${TAG.toLowerCase()}@contoh.test`);
    assert.equal(a.lines.length, 2, 'untaxed line left out');
    assert.deepEqual(a.lines[0], {
      Opt: 'A', Code: '000000', Name: 'Lampu LED', Unit: 'UM.0021', Price: '500000', Qty: '2', TotalDiscount: '100000',
      TaxBase: '900000', OtherTaxBase: '825000', VATRate: '12', VAT: '99000', STLGRate: '0', STLG: '0',
    });
    // 3 × 12.345 incl. PPN = 37.035 → PPN 3.670, untaxed 33.365 restated as 3 × 11.121,67 − 0,01
    assert.deepEqual(
      [a.lines[1].Unit, a.lines[1].Price, a.lines[1].Qty, a.lines[1].TotalDiscount, a.lines[1].TaxBase, a.lines[1].OtherTaxBase, a.lines[1].VAT],
      ['UM.0033', '11121.67', '3', '0.01', '33365', '30585', '3670'],
    );
    for (const l of a.lines) assert.equal(cents(l.Price) * Number(l.Qty) - cents(l.TotalDiscount), cents(l.TaxBase), `${l.Name}: Price × Qty − discount = TaxBase`);
    assert.equal(a.lines.reduce((s, l) => s + Number(l.VAT), 0), Number(ctx.a.taxTotal), 'VAT sums to the invoice PPN');

    const b = byRef[ctx.b.documentNumber];
    assert.deepEqual([b.BuyerTin, b.BuyerDocument, b.BuyerIDTKU, b.BuyerAdress], ['3174061502560010', 'TIN', '3174061502560010000000', 'Jl. Kenanga 3, Jakarta Selatan, DKI Jakarta, 12940']);
    const d = byRef[ctx.d.documentNumber];
    assert.deepEqual([d.TrxCode, d.lines[0].TaxBase, d.lines[0].OtherTaxBase, d.lines[0].VAT], ['01', '10000000', '10000000', '1200000']);

    const row = await rowOf(ctx.a.id);
    assert.equal(row.state, 'EXPORTED');
    assert.match(JSON.stringify(row.issues), /Already exported/);
    const audit = await prisma.auditLog.findFirst({ where: { tenantId: ctx.tenantId, action: 'EFAKTUR_EXPORTED' }, orderBy: { timestamp: 'desc' } });
    assert.equal(audit.payload.count, 3);
  });

  await t.test('transaction code: must fit the DPP of the lines', async () => {
    rejects(await api('PATCH', `/invoicing/invoices/${ctx.a.id}/efaktur`, { ...A(), body: { transactionCode: '07' } }), 400, /Supported/, 'unsupported code');
    const r = await api('PATCH', `/invoicing/invoices/${ctx.a.id}/efaktur`, { ...A(), body: { transactionCode: '01' } });
    ok(r, 'store code');
    assert.equal(r.data.state, 'BLOCKED');
    assert.match(JSON.stringify(r.data.issues), /Code 01/);
    const g = await api('PATCH', `/invoicing/invoices/${ctx.a.id}/efaktur`, { ...A(), body: { transactionCode: '03' } });
    assert.equal(g.data.transactionCode, '03');
    assert.notEqual(g.data.state, 'BLOCKED', 'collector code accepts DPP nilai lain');
    assert.equal((await get(ctx.a.id)).data.taxTransactionCode, '03');
  });

  await t.test('NSFP: recorded once from Coretax, then the invoice is locked for export', async () => {
    const patch = (id, body, token = ctx.admin) => api('PATCH', `/invoicing/invoices/${id}/efaktur`, { token, body });
    rejects(await patch(ctx.a.id, { taxInvoiceNumber: '123' }), 400, /17 digit/, 'short NSFP');
    rejects(await patch(ctx.a.id, { taxInvoiceNumber: '04002500000000001' }, ctx.staff), 403, null, 'staff cannot record NSFP');
    const r = await patch(ctx.a.id, { taxInvoiceNumber: '03.0025-000000.00001' });
    ok(r, 'record NSFP');
    assert.equal(r.data.taxInvoiceNumber, '03002500000000001');
    assert.equal(r.data.state, 'NUMBERED');
    rejects(await patch(ctx.a.id, { transactionCode: '04' }), 400, /NSFP/, 'code locked after NSFP');
    rejects(await patch(ctx.d.id, { taxInvoiceNumber: '03002500000000001' }), 409, /another invoice/, 'NSFP unique per company');
    rejects(await api('POST', '/invoicing/efaktur/export', { ...A(), body: { invoiceIds: [ctx.a.id] } }), 400, /NSFP/, 'numbered invoice is not exported again');
    const audit = await prisma.auditLog.findFirst({ where: { tenantId: ctx.tenantId, action: 'INVOICE_EFAKTUR_UPDATED', entityId: ctx.a.id }, orderBy: { timestamp: 'desc' } });
    assert.equal(audit.payload.after.taxInvoiceNumber, '03002500000000001');
    assert.equal(audit.payload.before.taxInvoiceNumber, null, 'the number it replaced (none yet)');
    ok(await patch(ctx.a.id, { taxInvoiceNumber: null }), 'clear NSFP');
    const cleared = await prisma.auditLog.findFirst({ where: { tenantId: ctx.tenantId, action: 'INVOICE_EFAKTUR_UPDATED', entityId: ctx.a.id }, orderBy: { timestamp: 'desc' } });
    assert.equal(cleared.payload.before.taxInvoiceNumber, '03002500000000001', 'clearing an NSFP keeps the number that was cleared');
    assert.equal(cleared.payload.after.taxInvoiceNumber, null);
    assert.equal((await get(ctx.a.id)).data.taxInvoiceNumber, null);
  });

  await t.test('Y3. An NSFP is not recorded on an invoice that was cancelled while the request was waiting', async () => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    // a cancel holds the invoice and commits while the NSFP request (which already saw the invoice as POSTED) waits for the row
    const canceller = prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM mod_invoicing_invoices WHERE id = ${ctx.d.id} FOR UPDATE`;
      await sleep(1500);
      await tx.invoice.update({ where: { id: ctx.d.id }, data: { status: 'CANCELLED' } });
    }, { timeout: 20000 });
    await sleep(300);
    const res = await api('PATCH', `/invoicing/invoices/${ctx.d.id}/efaktur`, { ...A(), body: { taxInvoiceNumber: '04002500000000009' } });
    await canceller;
    try {
      assert.equal(res.status, 409, `the NSFP is refused for the cancelled invoice (got ${res.status})`);
      assert.equal((await prisma.invoice.findUniqueOrThrow({ where: { id: ctx.d.id } })).taxInvoiceNumber, null, 'and nothing was written');
    } finally {
      await prisma.invoice.update({ where: { id: ctx.d.id }, data: { status: 'POSTED' } });
    }
  });

  await t.test('Z16. An export refused because an invoice changed leaves the others unstamped (they stay cancellable)', async () => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const e1 = await invoice(ctx.npwpBuyer, [{ description: 'Z16 satu', quantity: 1, unitPrice: 200000, uomId: ctx.pcs, taxCodeId: code('PPN12-K') }]);
    const e2 = await invoice(ctx.npwpBuyer, [{ description: 'Z16 dua', quantity: 1, unitPrice: 300000, uomId: ctx.pcs, taxCodeId: code('PPN12-K') }]);
    // the second invoice is cancelled (row held, then committed) while the export, which already read both as posted, waits to stamp
    const canceller = prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM mod_invoicing_invoices WHERE id = ${e2.id} FOR UPDATE`;
      await sleep(1500);
      await tx.invoice.update({ where: { id: e2.id }, data: { status: 'CANCELLED' } });
    }, { timeout: 20000 });
    await sleep(300);
    const res = await api('POST', '/invoicing/efaktur/export', { ...A(), body: { invoiceIds: [e1.id, e2.id] } });
    await canceller;
    try {
      assert.equal(res.status, 409, `the export is refused (got ${res.status})`);
      assert.equal((await prisma.invoice.findUniqueOrThrow({ where: { id: e1.id } })).efakturExportedAt, null, 'the invoice that still matched was not stamped');
      ok(await api('POST', `/invoicing/invoices/${e1.id}/cancel`, { ...A(), body: { version: (await get(e1.id)).data.version, reason: 'Z16 uji' } }), 'so it can still be cancelled');
    } finally {
      await prisma.invoice.update({ where: { id: e2.id }, data: { status: 'POSTED' } });
    }
  });

  await t.test('scope: drafts, bills and other companies are out of reach', async () => {
    const draft = await api('POST', '/invoicing/invoices', { ...A(), body: { documentType: 'CUSTOMER_INVOICE', partnerId: ctx.npwpBuyer, lines: [{ description: 'Draf', quantity: 1, unitPrice: 1000, taxCodeId: code('PPN12-K') }] } });
    ok(draft, 'draft');
    ctx.invoices.push(draft.data.id);
    rejects(await api('PATCH', `/invoicing/invoices/${draft.data.id}/efaktur`, { ...A(), body: { transactionCode: '04' } }), 404, null, 'draft has no e-Faktur');
    rejects(await api('POST', '/invoicing/efaktur/export', { ...A(), body: { invoiceIds: [draft.data.id] } }), 404, null, 'draft cannot be exported');
    // Staff's active company (JKT01) never sees HQ invoices
    const staffList = await api('GET', `/invoicing/efaktur?from=${TODAY}&to=${TODAY}`, { token: ctx.staff });
    ok(staffList, 'staff reads its own company');
    assert.equal(staffList.data.rows.some((x) => x.invoiceId === ctx.a.id), false);
  });

  await t.test('company not PKP: every row is blocked', async () => {
    await prisma.company.update({ where: { id: ctx.hq }, data: { isPkp: false } });
    const row = await rowOf(ctx.b.id);
    assert.equal(row.state, 'BLOCKED');
    assert.match(JSON.stringify(row.issues), /PKP/);
    rejects(await api('POST', '/invoicing/efaktur/export', { ...A(), body: { invoiceIds: [ctx.b.id] } }), 400, /PKP/, 'no export');
  });
});
