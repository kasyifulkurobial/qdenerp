// Standard cost price difference (Odoo purchase_stock "Price Difference Account"): a vendor bill for goods of a STANDARD
// cost category posts the goods at the standard price and the difference to 5110, so the purchase clearing (1300) nets to zero.
//
//   DATABASE_URL=...nusa_erp_test API_URL=http://127.0.0.1:4100/api/v1 node --test test/inventory-standard-price-difference.e2e.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { PrismaClient } from '@prisma/client';

const BASE_URL = process.env.API_URL || 'http://127.0.0.1:4100/api/v1';
if (!/_test\b|_test\?/.test(process.env.DATABASE_URL || '')) {
  throw new Error('inventory-standard-price-difference.e2e.mjs refuses to run: DATABASE_URL must point to an isolated *_test database.');
}

const prisma = new PrismaClient();
const TAG = Date.now().toString(36).slice(-5).toUpperCase();
const TODAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date());
let seq = 0;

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

test('Standard cost price difference', async (t) => {
  const ctx = { products: [], categories: [], operations: [], purchaseOrders: [], invoices: [] };
  const A = () => ({ token: ctx.admin });

  t.after(async () => {
    try {
      const invEntries = (await prisma.journalEntry.findMany({ where: { invoiceId: { in: ctx.invoices } }, select: { id: true } })).map((e) => e.id);
      const opEntries = (await prisma.stockOperation.findMany({ where: { id: { in: ctx.operations } }, select: { journalEntryId: true } })).map((o) => o.journalEntryId).filter(Boolean);
      await prisma.stockValuationLayer.deleteMany({ where: { productId: { in: ctx.products } } });
      await prisma.stockMovement.deleteMany({ where: { productId: { in: ctx.products } } });
      await prisma.stockReservation.deleteMany({ where: { productId: { in: ctx.products } } });
      await prisma.stockOperationLine.deleteMany({ where: { productId: { in: ctx.products } } });
      await prisma.stockOperation.updateMany({ where: { id: { in: ctx.operations } }, data: { journalEntryId: null, backorderOfId: null } });
      await prisma.stockOperation.deleteMany({ where: { id: { in: ctx.operations } } });
      const all = [...invEntries, ...opEntries];
      await prisma.journalEntryLine.deleteMany({ where: { entryId: { in: all } } });
      await prisma.journalEntry.updateMany({ where: { id: { in: all } }, data: { reversalOfId: null } });
      await prisma.journalEntry.deleteMany({ where: { id: { in: all } } });
      await prisma.documentAllocation.deleteMany({ where: { OR: [{ creditNoteId: { in: ctx.invoices } }, { invoiceId: { in: ctx.invoices } }] } });
      await prisma.invoiceLine.deleteMany({ where: { invoiceId: { in: ctx.invoices } } });
      await prisma.invoice.updateMany({ where: { id: { in: ctx.invoices } }, data: { reversedInvoiceId: null } });
      await prisma.invoice.deleteMany({ where: { id: { in: ctx.invoices } } });
      await prisma.purchaseOrderLine.deleteMany({ where: { purchaseOrderId: { in: ctx.purchaseOrders } } });
      await prisma.purchaseOrder.deleteMany({ where: { id: { in: ctx.purchaseOrders } } });
      await prisma.product.deleteMany({ where: { id: { in: ctx.products } } });
      await prisma.productCategory.deleteMany({ where: { id: { in: ctx.categories } } });
      await prisma.contact.deleteMany({ where: { id: ctx.vendor } });
    } catch (e) {
      console.warn('Cleanup error:', e);
    }
    await prisma.$disconnect();
  });

  const category = async (name, costingMethod, valuationMode = 'AUTOMATED') => {
    const r = await api('POST', '/product-categories', { ...A(), body: { name: `${name} ${TAG}`, code: `${name.slice(0, 3).toUpperCase()}-${TAG}`, costingMethod, valuationMode } });
    ok(r, `category ${name}`);
    ctx.categories.push(r.data.id);
    return r.data.id;
  };
  const goods = async (name, categoryId, purchasePrice) => {
    const r = await api('POST', '/products', { ...A(), body: { name: `${name} ${TAG}`, internalReference: `SPD-${TAG}-${++seq}`, productType: 'GOODS', categoryId, baseUomId: ctx.uom, salePrice: 1, purchasePrice } });
    ok(r, `product ${name}`);
    ctx.products.push(r.data.id);
    return r.data.id;
  };
  /** PO -> confirm -> receipt -> validate */
  const receive = async (productId, qty, price) => {
    const po = await api('POST', '/purchase/orders', { ...A(), body: { vendorId: ctx.vendor, orderDate: TODAY, lines: [{ productId, description: 'Batch', quantity: qty, uomId: ctx.uom, unitPrice: price }] } });
    ok(po, 'PO');
    ctx.purchaseOrders.push(po.data.id);
    ok(await api('POST', `/purchase/orders/${po.data.id}/confirm`, { ...A(), body: { version: po.data.version } }), 'confirm PO');
    const link = await api('POST', `/inventory/integrations/purchase-orders/${po.data.id}/receipt`, A());
    ok(link, 'receipt');
    const id = link.data.operation.id;
    ctx.operations.push(id);
    const detail = (await api('GET', `/inventory/operations/${id}`, A())).data;
    ok(await api('POST', `/inventory/operations/${id}/validate`, { ...A(), body: { version: detail.version, lines: detail.lines.map((l) => ({ lineId: l.id, doneQuantity: qty })) } }), 'validate receipt');
    return id;
  };
  const bill = async (lines) => {
    const b = await api('POST', '/invoicing/invoices', { ...A(), body: { documentType: 'VENDOR_BILL', partnerId: ctx.vendor, vendorReference: `SPD-${TAG}-${++seq}`, lines } });
    ok(b, 'vendor bill');
    ctx.invoices.push(b.data.id);
    ok(await api('POST', `/invoicing/invoices/${b.data.id}/post`, { ...A(), body: { version: b.data.version } }), 'post bill');
    return b.data.id;
  };
  const entryOf = (invoiceId) => prisma.journalEntry.findFirstOrThrow({ where: { invoiceId }, include: { lines: { include: { account: true } } } });
  const side = (je, code, s) => je.lines.filter((l) => l.account.code === code).reduce((sum, l) => sum + cents(l[s]), 0);

  await t.test('0. Fixtures', async () => {
    const login = (await api('POST', '/auth/login', { body: { email: 'admin@nusa.erp', password: 'Admin123!' } })).data;
    ctx.admin = login.token;
    ctx.tenantId = login.session.tenant.id;
    ctx.hq = login.session.activeCompany.id;
    for (const moduleId of ['products', 'inventory', 'purchase', 'invoicing', 'accounting']) {
      await prisma.moduleInstallation.upsert({
        where: { tenantId_moduleId: { tenantId: ctx.tenantId, moduleId } },
        create: { tenantId: ctx.tenantId, moduleId, status: 'INSTALLED', installedVersion: '1.0.0' },
        update: { status: 'INSTALLED' },
      });
    }
    const uoms = await api('GET', '/uom', A());
    ctx.uom = uoms.data.find((u) => u.isBaseUnit)?.id || uoms.data[0].id;
    ctx.vendor = (await prisma.contact.create({ data: { tenantId: ctx.tenantId, companyId: ctx.hq, type: 'COMPANY', name: `PT Pemasok Std ${TAG}`, isVendor: true } })).id;
    ctx.std = await goods('Barang Standar', await category('Std', 'STANDARD'), 10000);
    ctx.avco = await goods('Barang Rata', await category('Avc', 'AVCO'), 10000);
    ctx.manual = await goods('Barang Manual', await category('Man', 'STANDARD', 'MANUAL'), 10000);
  });

  await t.test('1. A bill dearer than the standard price: the difference goes to 5110 and the clearing nets to zero', async () => {
    const receipt = await receive(ctx.std, 10, 12000);
    const receiptEntry = await prisma.journalEntry.findFirstOrThrow({ where: { stockOperations: { some: { id: receipt } } }, include: { lines: { include: { account: true } } } });
    assert.equal(side(receiptEntry, '1300', 'credit'), 10000000, 'the receipt is valued at the standard price (10 x 10.000), not the PO price');

    const id = await bill([{ productId: ctx.std, description: 'Barang standar', quantity: 10, unitPrice: 12000 }]);
    const e = await entryOf(id);
    assert.equal(side(e, '1300', 'debit'), 10000000, 'the clearing takes the goods at the standard price');
    assert.equal(side(e, '5110', 'debit'), 2000000, 'the price difference: 10 x (12.000 - 10.000)');
    assert.equal(side(e, '2100', 'credit'), 12000000, 'the payable is what the vendor billed');
    const clearing = side(receiptEntry, '1300', 'credit') - side(e, '1300', 'debit');
    assert.equal(clearing, 0, 'receipt and bill leave nothing on the purchase clearing');
  });

  await t.test('2. A bill cheaper than standard credits the difference account', async () => {
    const id = await bill([{ productId: ctx.std, description: 'Barang standar', quantity: 5, unitPrice: 9000 }]);
    const e = await entryOf(id);
    assert.equal(side(e, '1300', 'debit'), 5000000, '5 x 10.000');
    assert.equal(side(e, '5110', 'credit'), 500000, '5 x (9.000 - 10.000) comes back');
    assert.equal(side(e, '2100', 'credit'), 4500000);
  });

  await t.test('3. A bill at exactly the standard price has no difference line', async () => {
    const e = await entryOf(await bill([{ productId: ctx.std, description: 'Barang standar', quantity: 2, unitPrice: 10000 }]));
    assert.equal(side(e, '5110', 'debit') + side(e, '5110', 'credit'), 0);
    assert.equal(side(e, '1300', 'debit'), 2000000);
  });

  await t.test('4. Average cost, manual valuation and services are untouched', async () => {
    const e = await entryOf(await bill([
      { productId: ctx.avco, description: 'Rata-rata', quantity: 3, unitPrice: 13000 },
      { productId: ctx.manual, description: 'Standar manual', quantity: 2, unitPrice: 11000 },
    ]));
    assert.equal(side(e, '5110', 'debit') + side(e, '5110', 'credit'), 0, 'no difference line');
    assert.equal(side(e, '1300', 'debit'), 3900000 + 2200000, 'both go to the clearing at the billed price');
  });

  await t.test('5. A vendor credit note gives the difference back', async () => {
    const id = await bill([{ productId: ctx.std, description: 'Barang standar', quantity: 4, unitPrice: 12500 }]);
    const e0 = await entryOf(id);
    assert.equal(side(e0, '5110', 'debit'), 1000000, '4 x (12.500 - 10.000)');
    const cn = await api('POST', `/invoicing/invoices/${id}/credit-note`, A());
    ok(cn, 'credit note');
    ctx.invoices.push(cn.data.invoice.id);
    ok(await api('POST', `/invoicing/invoices/${cn.data.invoice.id}/post`, { ...A(), body: { version: (await api('GET', `/invoicing/invoices/${cn.data.invoice.id}`, A())).data.version } }), 'post credit note');
    const e1 = await entryOf(cn.data.invoice.id);
    assert.equal(side(e1, '5110', 'credit'), 1000000, 'the credit note reverses the difference');
    assert.equal(side(e1, '1300', 'credit'), 4000000);
  });

  await t.test('6. Without an active difference account the bill posts as before', async () => {
    const account = await prisma.financialAccount.findUniqueOrThrow({ where: { companyId_role: { companyId: ctx.hq, role: 'PURCHASE_PRICE_DIFFERENCE' } } });
    await prisma.financialAccount.update({ where: { id: account.id }, data: { isActive: false } });
    try {
      const e = await entryOf(await bill([{ productId: ctx.std, description: 'Barang standar', quantity: 1, unitPrice: 15000 }]));
      assert.equal(side(e, '1300', 'debit'), 1500000, 'the whole billed amount stays on the clearing');
      assert.equal(side(e, '5110', 'debit'), 0);
    } finally {
      await prisma.financialAccount.update({ where: { id: account.id }, data: { isActive: true } });
    }
  });
});
