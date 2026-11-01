// Phase 17.2b — PPN on sales/purchase orders, product default taxes and order-to-invoice tax carry-over E2E suite.
//
//   DATABASE_URL=...nusa_erp_test PORT=4100 node dist/main.js
//   DATABASE_URL=...nusa_erp_test API_URL=http://127.0.0.1:4100/api/v1 node --test test/vat-orders.e2e.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';

const BASE_URL = process.env.API_URL || 'http://127.0.0.1:4100/api/v1';
if (!/_test\b|_test\?/.test(process.env.DATABASE_URL || '')) {
  throw new Error('vat-orders.e2e.mjs refuses to run: DATABASE_URL must point to an isolated *_test database.');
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
const rejects = (r, pattern, msg) => {
  assert.equal(r.status, 400, `${msg}: expected 400, got ${r.status} ${JSON.stringify(r.data)}`);
  if (pattern) assert.match(JSON.stringify(r.data), pattern, msg);
};
const sumOf = (entry, code) => entry.lines.filter((l) => l.accountCode === code).reduce((a, l) => a + Number(l.debit) - Number(l.credit), 0);

test('Nusa ERP — PPN on orders and order invoicing E2E (Phase 17.2b)', async (t) => {
  const ctx = { invoices: [], salesOrders: [], purchaseOrders: [], products: [], contacts: [] };

  t.after(async () => {
    const entryWhere = { invoiceId: { in: ctx.invoices } };
    await prisma.journalEntryLine.deleteMany({ where: { entry: entryWhere } });
    await prisma.journalEntry.deleteMany({ where: entryWhere });
    await prisma.documentAllocation.deleteMany({ where: { OR: [{ invoiceId: { in: ctx.invoices } }, { creditNoteId: { in: ctx.invoices } }] } });
    await prisma.invoiceLine.deleteMany({ where: { invoiceId: { in: ctx.invoices } } });
    await prisma.invoice.deleteMany({ where: { id: { in: ctx.invoices } } });
    const ops = await prisma.stockOperation.findMany({ where: { OR: [{ salesOrderId: { in: ctx.salesOrders } }, { purchaseOrderId: { in: ctx.purchaseOrders } }] }, select: { id: true } });
    await prisma.stockOperation.deleteMany({ where: { id: { in: ops.map((o) => o.id) } } });
    await prisma.salesOrder.deleteMany({ where: { id: { in: ctx.salesOrders } } });
    await prisma.purchaseOrder.deleteMany({ where: { id: { in: ctx.purchaseOrders } } });
    await prisma.product.deleteMany({ where: { id: { in: ctx.products } } });
    await prisma.contact.deleteMany({ where: { id: { in: ctx.contacts } } });
    if (ctx.hadNoCodes) await prisma.taxCode.deleteMany({ where: { companyId: ctx.hq, invoiceLines: { none: {} }, salesOrderLines: { none: {} }, purchaseOrderLines: { none: {} } } });
    if (ctx.hq && ctx.originalProfile) await prisma.company.update({ where: { id: ctx.hq }, data: ctx.originalProfile });
    await prisma.$disconnect();
  });

  const A = () => ({ token: ctx.admin });
  const code = (c) => ctx.codes.find((x) => x.code === c).id;
  const invoiceFromSo = (soId, body) => api('POST', `/invoicing/integrations/sales-orders/${soId}/invoice`, { ...A(), body: { requestKey: randomUUID(), ...body } });
  const post = async (id) => {
    const cur = await api('GET', `/invoicing/invoices/${id}`, A());
    return api('POST', `/invoicing/invoices/${id}/post`, { ...A(), body: { version: cur.data.version } });
  };
  const newSo = async (lines) => {
    const r = await api('POST', '/sales/orders', { ...A(), body: { customerId: ctx.partner, lines } });
    ok(r, 'create SO');
    ctx.salesOrders.push(r.data.id);
    return r.data;
  };

  await t.test('setup: PKP company, codes, partner, service product', async () => {
    const admin = (await api('POST', '/auth/login', { body: { email: 'admin@nusa.erp', password: 'Admin123!' } })).data;
    ctx.admin = admin.token;
    ctx.tenantId = admin.session.tenant.id;
    ctx.hq = admin.session.activeCompany.id;
    const hq = await prisma.company.findUniqueOrThrow({ where: { id: ctx.hq } });
    ctx.originalProfile = { npwp: hq.npwp, nitku: hq.nitku, isPkp: hq.isPkp };
    ctx.hadNoCodes = (await prisma.taxCode.count({ where: { companyId: ctx.hq } })) === 0;
    await prisma.company.update({ where: { id: ctx.hq }, data: { npwp: '0012345678901000', isPkp: true } });
    for (const moduleId of ['invoicing', 'sales', 'purchase']) {
      await prisma.moduleInstallation.updateMany({ where: { tenantId: ctx.tenantId, moduleId }, data: { status: 'INSTALLED' } });
    }
    ctx.codes = (await api('GET', '/taxes', A())).data;
    const c = await prisma.contact.create({ data: { tenantId: ctx.tenantId, companyId: ctx.hq, type: 'COMPANY', name: `Mitra PPN Pesanan ${TAG}`, isCustomer: true, isVendor: true } });
    ctx.partner = c.id;
    ctx.contacts.push(c.id);
    const v2 = await prisma.contact.create({ data: { tenantId: ctx.tenantId, companyId: ctx.hq, type: 'COMPANY', name: `Vendor Alternatif ${TAG}`, isVendor: true } });
    ctx.vendor2 = v2.id;
    ctx.contacts.push(v2.id);
    const uom = await prisma.uom.findFirst({ where: { tenantId: ctx.tenantId, symbol: 'service' } });
    ctx.uom = uom.id;
  });

  await t.test('product default taxes: scope checked, returned on the product', async () => {
    const base = { name: `Jasa PPN ${TAG}`, productType: 'SERVICE', baseUomId: ctx.uom, salePrice: 1000000, purchasePrice: 600000 };
    rejects(await api('POST', '/products', { ...A(), body: { ...base, saleTaxCodeId: code('PPN12-M') } }), /is not for sales/, 'purchase code as sale default');
    const r = await api('POST', '/products', { ...A(), body: { ...base, saleTaxCodeId: code('PPN12-K'), purchaseTaxCodeId: code('PPN12-M') } });
    ok(r, 'product with defaults');
    ctx.products.push(r.data.id);
    ctx.product = r.data.id;
    const got = await api('GET', `/products/${ctx.product}`, A());
    assert.equal(got.data.saleTaxCodeId, code('PPN12-K'));
    assert.equal(got.data.purchaseTaxCodeId, code('PPN12-M'));
  });

  await t.test('sales order: taxed lines, totals, untaxed turnover KPI', async () => {
    rejects(await api('POST', '/sales/orders', { ...A(), body: { customerId: ctx.partner, lines: [{ productId: ctx.product, quantity: 1, uomId: ctx.uom, unitPrice: 1, taxCodeId: code('PPN12-M') }] } }), /purchases/, 'purchase code on a sales order');
    const so = await newSo([
      { productId: ctx.product, quantity: 1, uomId: ctx.uom, unitPrice: 1000000, taxCodeId: code('PPN12-K') },
      { productId: ctx.product, quantity: 1, uomId: ctx.uom, unitPrice: 500000, taxCodeId: code('PPN12-K') },
    ]);
    ctx.so = so.id;
    assert.equal(so.taxTotal, '165000.00');
    assert.equal(so.untaxedTotal, '1500000.00');
    assert.equal(so.totalAmount, '1665000.00');
    assert.equal(so.lines[0].taxAmount, '110000.00');
    assert.equal(so.lines[0].taxBase, '916667.00');

    const before = Number((await api('GET', '/sales/dashboard', A())).data.totalConfirmedAmount);
    ok(await api('POST', `/sales/orders/${ctx.so}/confirm`, A()), 'confirm');
    const after = Number((await api('GET', '/sales/dashboard', A())).data.totalConfirmedAmount);
    assert.equal(after - before, 1500000, 'confirmed turnover excludes PPN');
    const pdf = await api('GET', `/sales/orders/${ctx.so}/pdf`, A());
    assert.equal(pdf.status, 200, 'sales PDF with tax rows');
  });

  await t.test('invoice from the order inherits the line taxes', async () => {
    const r = await invoiceFromSo(ctx.so, { kind: 'REGULAR' });
    ok(r, 'invoice from SO');
    ctx.invoices.push(r.data.invoice.id);
    const inv = (await api('GET', `/invoicing/invoices/${r.data.invoice.id}`, A())).data;
    assert.equal(inv.taxTotal, '165000.00');
    assert.equal(inv.totalAmount, '1665000.00');
    assert.ok(inv.lines.every((l) => l.taxCodeId === code('PPN12-K')));
    const p = await post(inv.id);
    ok(p, 'post');
    assert.equal(sumOf(p.data.journalEntries[0], '2310'), -165000);
  });

  await t.test('down payment carries the order PPN and the final invoice reverses it', async () => {
    const so = await newSo([{ productId: ctx.product, quantity: 1, uomId: ctx.uom, unitPrice: 1000000, taxCodeId: code('PPN12-K') }]);
    ok(await api('POST', `/sales/orders/${so.id}/confirm`, A()), 'confirm');
    assert.equal(so.totalAmount, '1110000.00');

    const dp = await invoiceFromSo(so.id, { kind: 'DOWN_PAYMENT_PERCENT', percent: 50 });
    ok(dp, 'dp 50%');
    ctx.invoices.push(dp.data.invoice.id);
    const dpDoc = (await api('GET', `/invoicing/invoices/${dp.data.invoice.id}`, A())).data;
    assert.equal(dpDoc.totalAmount, '555000.00', '50% of the total incl. PPN');
    assert.equal(dpDoc.taxTotal, '55000.00', 'PPN inside the down payment');
    assert.equal(dpDoc.lines[0].taxPriceIncluded, true);
    const dpPosted = await post(dpDoc.id);
    ok(dpPosted, 'post dp');
    const e1 = dpPosted.data.journalEntries[0];
    assert.equal(sumOf(e1, '2200'), -500000, 'down-payment liability: untaxed part');
    assert.equal(sumOf(e1, '2310'), -55000, 'PPN of the down payment');

    const fin = await invoiceFromSo(so.id, { kind: 'REGULAR' });
    ok(fin, 'final invoice');
    ctx.invoices.push(fin.data.invoice.id);
    const finDoc = (await api('GET', `/invoicing/invoices/${fin.data.invoice.id}`, A())).data;
    const deduction = finDoc.lines.find((l) => l.lineKind === 'DOWN_PAYMENT_DEDUCTION');
    assert.equal(deduction.taxAmount, '-55000.00', 'deduction reverses the down payment PPN');
    assert.equal(finDoc.totalAmount, '555000.00');
    assert.equal(finDoc.taxTotal, '55000.00', '110.000 on the goods − 55.000 already invoiced');

    // Editing the final draft keeps the server-set tax of the deduction
    const edit = await api('PUT', `/invoicing/invoices/${finDoc.id}`, {
      ...A(),
      // as the web sends it: deduction amounts are server-controlled
      body: { version: finDoc.version, lines: finDoc.lines.map((l) => (l.lineKind === 'DOWN_PAYMENT_DEDUCTION' ? { quantity: 1, unitPrice: 0 } : { description: l.description, quantity: Number(l.quantity), unitPrice: Number(l.unitPrice), taxCodeId: l.taxCodeId })) },
    });
    ok(edit, 'edit final draft');
    assert.equal(edit.data.taxTotal, '55000.00');

    const p = await post(finDoc.id);
    ok(p, 'post final');
    const e2 = p.data.journalEntries[0];
    assert.equal(sumOf(e2, '2310'), -55000, 'net PPN on the final invoice');
    assert.equal(sumOf(e2, '2200'), 500000, 'down-payment liability released');
    assert.equal(sumOf(e2, '4100'), -1000000, 'revenue once, untaxed');
  });

  await t.test('down payment refused for orders with different taxes per line', async () => {
    const so = await newSo([
      { productId: ctx.product, quantity: 1, uomId: ctx.uom, unitPrice: 100000, taxCodeId: code('PPN12-K') },
      { productId: ctx.product, quantity: 1, uomId: ctx.uom, unitPrice: 100000 },
    ]);
    ok(await api('POST', `/sales/orders/${so.id}/confirm`, A()), 'confirm');
    rejects(await invoiceFromSo(so.id, { kind: 'DOWN_PAYMENT_FIXED', amount: 50000 }), /different taxes/, 'mixed taxes');
  });

  await t.test('purchase order: input PPN carried to the bill and to alternative RFQs', async () => {
    rejects(await api('POST', '/purchase/orders', { ...A(), body: { vendorId: ctx.partner, lines: [{ productId: ctx.product, quantity: 1, uomId: ctx.uom, unitPrice: 1, taxCodeId: code('PPN12-K') }] } }), /is for sales/, 'sale code on a PO');
    const po = await api('POST', '/purchase/orders', {
      ...A(),
      body: { vendorId: ctx.partner, lines: [{ productId: ctx.product, quantity: 3, uomId: ctx.uom, unitPrice: 600000, discountPercent: 2.5, taxCodeId: code('PPN12-M') }] },
    });
    ok(po, 'create PO');
    ctx.purchaseOrders.push(po.data.id);
    const line = po.data.lines[0];
    assert.equal(Number(line.totalAmount), 1755000, '3 × 600.000 − 2,5%');
    assert.equal(Number(line.taxBase), 1608750, 'DPP nilai lain 11/12');
    assert.equal(Number(line.taxAmount), 193050);
    assert.equal(Number(po.data.taxTotal), 193050);
    assert.equal(Number(po.data.totalAmount), 1948050);

    const alt = await api('POST', '/purchase/alternatives', { ...A(), body: { sourceRfqId: po.data.id, targetVendorId: ctx.vendor2 } });
    ok(alt, 'alternative RFQ');
    ctx.purchaseOrders.push(alt.data.id);
    assert.equal(alt.data.lines[0].taxCodeId, code('PPN12-M'), 'alternative keeps the purchase tax');
    assert.equal(Number(alt.data.taxTotal), 193050);

    ok(await api('POST', `/purchase/orders/${po.data.id}/confirm`, A()), 'confirm PO');
    const bill = await api('POST', `/invoicing/integrations/purchase-orders/${po.data.id}/bill`, { ...A(), body: { requestKey: randomUUID(), basis: 'ORDERED' } });
    ok(bill, 'bill from PO');
    ctx.invoices.push(bill.data.invoice.id);
    const billDoc = (await api('GET', `/invoicing/invoices/${bill.data.invoice.id}`, A())).data;
    assert.equal(Number(billDoc.taxTotal), 193050);
    const p = await post(billDoc.id);
    ok(p, 'post bill');
    assert.equal(sumOf(p.data.journalEntries[0], '1410'), 193050, 'PPN Masukan');
    const kpi = (await api('GET', '/purchase/kpis', A())).data;
    assert.ok(Number(kpi.totalConfirmedAmount) >= 1755000, 'purchase KPI available');
  });
});
