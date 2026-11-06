// Phase 18.10 — Landed costs (Odoo 19 stock_landed_costs) E2E suite
// Run against an isolated API and database:
//   DATABASE_URL=...nusa_erp_test PORT=4100 node dist-test/main.js
//   DATABASE_URL=...nusa_erp_test API_URL=http://127.0.0.1:4100/api/v1 node --test apps/api/test/landed-costs.e2e.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { PrismaClient } from '@prisma/client';

const BASE_URL = process.env.API_URL || 'http://127.0.0.1:4100/api/v1';
if (!/_test\b|_test\?/.test(process.env.DATABASE_URL || '')) {
  throw new Error('landed-costs.e2e.mjs refuses to run: DATABASE_URL must point to an isolated *_test database.');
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

test('Phase 18.10 — Landed costs', async (t) => {
  const ctx = { products: [], categories: [], contacts: [], operations: [], purchaseOrders: [], landedCosts: [], invoices: [] };

  t.after(async () => {
    try {
      const lcs = await prisma.landedCost.findMany({ where: { id: { in: ctx.landedCosts } }, select: { journalEntryId: true } });
      const entryIds = lcs.map((l) => l.journalEntryId).filter(Boolean);
      await prisma.landedCostAdjustment.deleteMany({ where: { costId: { in: ctx.landedCosts } } });
      await prisma.landedCostLine.deleteMany({ where: { costId: { in: ctx.landedCosts } } });
      await prisma.landedCostOperation.deleteMany({ where: { costId: { in: ctx.landedCosts } } });
      await prisma.landedCost.deleteMany({ where: { id: { in: ctx.landedCosts } } });
      const invEntries = (await prisma.journalEntry.findMany({ where: { invoiceId: { in: ctx.invoices } }, select: { id: true } })).map((e) => e.id);
      const opEntries = (await prisma.stockOperation.findMany({ where: { id: { in: ctx.operations } }, select: { journalEntryId: true } })).map((o) => o.journalEntryId).filter(Boolean);
      await prisma.stockValuationLayer.deleteMany({ where: { productId: { in: ctx.products } } });
      await prisma.stockMovement.deleteMany({ where: { productId: { in: ctx.products } } });
      await prisma.stockReservation.deleteMany({ where: { productId: { in: ctx.products } } });
      await prisma.stockOperationLine.deleteMany({ where: { productId: { in: ctx.products } } });
      await prisma.stockOperation.updateMany({ where: { id: { in: ctx.operations } }, data: { journalEntryId: null, backorderOfId: null } });
      await prisma.stockOperation.deleteMany({ where: { id: { in: ctx.operations } } });
      const all = [...entryIds, ...invEntries, ...opEntries];
      await prisma.journalEntryLine.deleteMany({ where: { entryId: { in: all } } });
      await prisma.journalEntry.updateMany({ where: { id: { in: all } }, data: { reversalOfId: null } });
      await prisma.journalEntry.deleteMany({ where: { id: { in: all } } });
      await prisma.invoiceLine.deleteMany({ where: { invoiceId: { in: ctx.invoices } } });
      await prisma.invoice.deleteMany({ where: { id: { in: ctx.invoices } } });
      await prisma.purchaseOrderLine.deleteMany({ where: { purchaseOrderId: { in: ctx.purchaseOrders } } });
      await prisma.purchaseOrder.deleteMany({ where: { id: { in: ctx.purchaseOrders } } });
      await prisma.product.deleteMany({ where: { id: { in: ctx.products } } });
      await prisma.productCategory.deleteMany({ where: { id: { in: ctx.categories } } });
      await prisma.contact.deleteMany({ where: { id: { in: ctx.contacts } } });
    } catch (e) {
      console.warn('Cleanup error:', e);
    }
    await prisma.$disconnect();
  });

  const A = () => ({ token: ctx.admin });

  /** PO -> confirm -> receipt -> validate; returns the receipt operation id. */
  async function receive(lines) {
    const po = await api('POST', '/purchase/orders', {
      ...A(),
      body: { vendorId: ctx.vendor, orderDate: TODAY, lines: lines.map((l) => ({ productId: l.productId, description: 'Batch', quantity: l.qty, uomId: ctx.uom, unitPrice: l.price })) },
    });
    ok(po, 'create PO');
    ctx.purchaseOrders.push(po.data.id);
    ok(await api('POST', `/purchase/orders/${po.data.id}/confirm`, { ...A(), body: { version: po.data.version } }), 'confirm PO');
    const link = await api('POST', `/inventory/integrations/purchase-orders/${po.data.id}/receipt`, A());
    ok(link, 'receipt');
    const id = link.data.operation.id;
    ctx.operations.push(id);
    const detail = (await api('GET', `/inventory/operations/${id}`, A())).data;
    ctx.stockLocation = detail.destinationLocationId;
    const done = await api('POST', `/inventory/operations/${id}/validate`, {
      ...A(),
      body: { version: detail.version, lines: detail.lines.map((l) => ({ lineId: l.id, doneQuantity: lines.find((x) => x.productId === l.productId).qty })) },
    });
    ok(done, 'validate receipt');
    return id;
  }

  async function deliver(productId, qty) {
    const d = await api('POST', '/inventory/operations', {
      ...A(),
      body: { type: 'DELIVERY', sourceLocationId: ctx.stockLocation, partnerId: ctx.vendor, lines: [{ productId, uomId: ctx.uom, plannedQuantity: qty, doneQuantity: qty }] },
    });
    ok(d, 'create delivery');
    ctx.operations.push(d.data.id);
    ok(await api('POST', `/inventory/operations/${d.data.id}/validate`, { ...A(), body: { version: d.data.version, lines: d.data.lines.map((l) => ({ lineId: l.id, doneQuantity: qty })) } }), 'validate delivery');
  }

  const newCost = (operationIds, lines, extra = {}) => api('POST', '/inventory/landed-costs', { ...A(), body: { date: TODAY, operationIds, lines, ...extra } });
  const line = (productId, name, amount, splitMethod, extra = {}) => ({ productId, name, amount, splitMethod, ...extra });
  const cost = async (id) => (await api('GET', `/inventory/landed-costs/${id}`, A())).data;
  const entryOf = (id) => prisma.journalEntry.findUniqueOrThrow({ where: { id }, include: { lines: { include: { account: true } } } });
  const amount = (je, code, side) => je.lines.filter((l) => l.account.code === code).reduce((s, l) => s + cents(l[side]), 0);

  await t.test('01. Fixtures: categories, goods, landed cost products, vendor', async () => {
    const login = (await api('POST', '/auth/login', { body: { email: 'admin@nusa.erp', password: 'Admin123!' } })).data;
    ctx.admin = login.token;
    ctx.tenantId = login.session.tenant.id;
    ctx.hq = login.session.activeCompany.id;
    ctx.staff = (await api('POST', '/auth/login', { body: { email: 'staff@nusa.erp', password: 'Staff123!' } })).data.token;
    for (const moduleId of ['products', 'inventory', 'purchase', 'invoicing', 'accounting']) {
      await prisma.moduleInstallation.upsert({
        where: { tenantId_moduleId: { tenantId: ctx.tenantId, moduleId } },
        create: { tenantId: ctx.tenantId, moduleId, status: 'INSTALLED', installedVersion: '1.0.0' },
        update: { status: 'INSTALLED' },
      });
    }
    const uoms = await api('GET', '/uom', A());
    ctx.uom = uoms.data.find((u) => u.isBaseUnit)?.id || uoms.data[0].id;
    const vendor = await prisma.contact.create({ data: { tenantId: ctx.tenantId, companyId: ctx.hq, type: 'COMPANY', name: `PT Impor ${TAG}`, isVendor: true, isCustomer: true } });
    ctx.contacts.push(vendor.id);
    ctx.vendor = vendor.id;

    const category = async (name, costingMethod) => {
      const r = await api('POST', '/product-categories', { ...A(), body: { name: `${name} ${TAG}`, code: `${name.slice(0, 3).toUpperCase()}-${TAG}`, costingMethod, valuationMode: 'AUTOMATED' } });
      ok(r, `category ${name}`);
      ctx.categories.push(r.data.id);
      return r.data.id;
    };
    ctx.avcoCat = await category('Avco', 'AVCO');
    ctx.fifoCat = await category('Fifo', 'FIFO');
    ctx.stdCat = await category('Std', 'STANDARD');

    const product = async (name, body) => {
      const r = await api('POST', '/products', { ...A(), body: { name: `${name} ${TAG}`, internalReference: `LC-${name.slice(0, 4).toUpperCase()}-${TAG}`, baseUomId: ctx.uom, salePrice: 1, purchasePrice: 1, ...body } });
      ok(r, `product ${name}`);
      ctx.products.push(r.data.id);
      return r.data;
    };
    ctx.a = (await product('Kopi A', { productType: 'GOODS', categoryId: ctx.avcoCat, purchasePrice: 100000, weight: 2, volume: 0.01 })).id;
    ctx.b = (await product('Teh B', { productType: 'GOODS', categoryId: ctx.avcoCat, purchasePrice: 50000, weight: 1, volume: 0.04 })).id;
    ctx.c = (await product('Kakao C', { productType: 'GOODS', categoryId: ctx.fifoCat, purchasePrice: 40000 })).id;
    ctx.s = (await product('Barang Std', { productType: 'GOODS', categoryId: ctx.stdCat, purchasePrice: 10000 })).id;
    const freight = await product('Ongkos Kirim', { productType: 'SERVICE', landedCostOk: true, landedCostSplitMethod: 'BY_QUANTITY' });
    assert.equal(freight.landedCostOk, true);
    assert.equal(freight.landedCostSplitMethod, 'BY_QUANTITY');
    ctx.freight = freight.id;
    ctx.duty = (await product('Bea Masuk', { productType: 'SERVICE', landedCostOk: true })).id;
    ctx.plain = (await product('Jasa Biasa', { productType: 'SERVICE' })).id;

    const goods = (await api('GET', `/products/${ctx.a}`, A())).data;
    assert.equal(Number(goods.weight), 2);
    assert.equal(Number(goods.volume), 0.01);
    const off = await api('PATCH', `/products/${ctx.duty}`, { ...A(), body: { landedCostOk: false } });
    ok(off, 'switch the flag off');
    assert.equal(off.data.landedCostOk, false);
    assert.equal(off.data.landedCostSplitMethod, null);
    ok(await api('PATCH', `/products/${ctx.duty}`, { ...A(), body: { landedCostOk: true, landedCostSplitMethod: 'BY_WEIGHT' } }), 'switch it on again');
  });

  await t.test('02. Receipt R1 (A: 10 x 100,000; B: 10 x 50,000) and the new account 1310', async () => {
    ctx.r1 = await receive([{ productId: ctx.a, qty: 10, price: 100000 }, { productId: ctx.b, qty: 10, price: 50000 }]);
    const accounts = (await api('GET', '/accounting/accounts', A())).data;
    const clearing = accounts.find((a) => a.role === 'LANDED_COST_CLEARING');
    assert.ok(clearing, 'landed cost clearing account exists');
    assert.equal(clearing.code, '1310');
    assert.equal(clearing.name, 'Akrual Biaya Masuk (Clearing)');
    ctx.clearingId = clearing.id;
    const layers = await prisma.stockValuationLayer.findMany({ where: { operationId: ctx.r1 } });
    assert.equal(layers.length, 2);
  });

  await t.test('03. Validation: zero cost, wrong product, wrong transfer, permissions', async () => {
    const zero = await newCost([ctx.r1], [line(ctx.freight, 'Freight', 0, 'EQUAL')]);
    assert.equal(zero.status, 400);
    const plain = await newCost([ctx.r1], [line(ctx.plain, 'Not a landed cost product', 1000, 'EQUAL')]);
    assert.equal(plain.status, 400);
    const ghost = await newCost(['00000000-0000-4000-8000-000000000000'], [line(ctx.freight, 'Freight', 1000, 'EQUAL')]);
    assert.equal(ghost.status, 400);
    const none = await api('POST', '/inventory/landed-costs', { ...A(), body: { date: TODAY, operationIds: [ctx.r1], lines: [] } });
    assert.equal(none.status, 400);
    const staff = await api('POST', '/inventory/landed-costs', { token: ctx.staff, body: { date: TODAY, operationIds: [ctx.r1], lines: [line(ctx.freight, 'Freight', 1000, 'EQUAL')] } });
    assert.ok([401, 403].includes(staff.status), `staff cannot manage landed costs, got ${staff.status}`);
    const eligible = await api('GET', '/inventory/landed-costs/eligible-operations', A());
    ok(eligible, 'eligible receipts');
    assert.ok(eligible.data.some((o) => o.id === ctx.r1), 'the receipt is offered');
  });

  await t.test('04. Compute: quantity, current cost and weight splits add up exactly', async () => {
    const created = await newCost(
      [ctx.r1],
      [line(ctx.freight, 'Ongkos kirim', 300000, 'BY_QUANTITY'), line(null, 'Asuransi', 150000, 'BY_CURRENT_COST'), line(ctx.duty, 'Bea masuk', 90000, 'BY_WEIGHT')],
    );
    ok(created, 'create landed cost');
    ctx.lc1 = created.data.id;
    ctx.landedCosts.push(ctx.lc1);
    assert.match(created.data.documentNumber, /^LC\/\d{4}\/\d{6}$/);
    assert.equal(created.data.status, 'DRAFT');
    assert.equal(created.data.amountTotal, '540000.00');
    assert.equal(created.data.lines[0].accountLabel, '1310 Akrual Biaya Masuk (Clearing)');
    assert.equal(created.data.adjustments.length, 0);

    const computed = await api('POST', `/inventory/landed-costs/${ctx.lc1}/compute`, A());
    ok(computed, 'compute');
    const adj = (lineName, productId) => computed.data.adjustments.find((a) => a.costLineName === lineName && a.productId === productId);
    assert.equal(adj('Ongkos kirim', ctx.a).additionalCost, '150000.00', 'equal quantity: 10 of 20 units');
    assert.equal(adj('Ongkos kirim', ctx.b).additionalCost, '150000.00');
    assert.equal(adj('Asuransi', ctx.a).additionalCost, '100000.00', 'by cost: 1,000,000 of 1,500,000');
    assert.equal(adj('Asuransi', ctx.b).additionalCost, '50000.00');
    assert.equal(adj('Bea masuk', ctx.a).additionalCost, '60000.00', 'by weight: 20 of 30');
    assert.equal(adj('Bea masuk', ctx.b).additionalCost, '30000.00');
    assert.equal(adj('Ongkos kirim', ctx.a).formerCost, '1000000.00');
    assert.equal(adj('Ongkos kirim', ctx.a).finalCost, '1150000.00');
    assert.equal(computed.data.adjustments.length, 6);
  });

  await t.test('05. Draft edits recompute; a landed cost needs transfers', async () => {
    const d = await cost(ctx.lc1);
    const bad = await api('PATCH', `/inventory/landed-costs/${ctx.lc1}`, { ...A(), body: { version: d.version + 5, description: 'stale' } });
    assert.equal(bad.status, 409);
    const upd = await api('PATCH', `/inventory/landed-costs/${ctx.lc1}`, { ...A(), body: { version: d.version, description: 'Import Q4' } });
    ok(upd, 'update');
    assert.equal(upd.data.description, 'Import Q4');
    assert.equal(upd.data.adjustments.length, 6, 'a description change keeps the computed rows');
    const lines = upd.data.lines.map((l) => ({ productId: l.productId, name: l.name, amount: Number(l.amount), splitMethod: l.splitMethod }));
    const changed = await api('PATCH', `/inventory/landed-costs/${ctx.lc1}`, { ...A(), body: { version: upd.data.version, lines } });
    ok(changed, 'same lines again');
    assert.equal(changed.data.adjustments.length, 0, 'changing the lines clears the computed rows');
    const noOps = await newCost([], [line(ctx.freight, 'Freight', 1000, 'EQUAL')]);
    ok(noOps, 'a draft may be saved without transfers');
    ctx.landedCosts.push(noOps.data.id);
    const v = await api('POST', `/inventory/landed-costs/${noOps.data.id}/validate`, { ...A(), body: { version: noOps.data.version } });
    assert.equal(v.status, 400);
    ok(await api('DELETE', `/inventory/landed-costs/${noOps.data.id}`, A()), 'delete a draft');
    ctx.landedCosts.pop();
  });

  await t.test('06. Validate: layers, average cost and the journal Dr 1200 / Cr 1310', async () => {
    const d = await cost(ctx.lc1);
    const res = await api('POST', `/inventory/landed-costs/${ctx.lc1}/validate`, { ...A(), body: { version: d.version } });
    ok(res, 'validate (computes first when needed)');
    assert.equal(res.data.status, 'POSTED');
    assert.ok(res.data.journalEntryId && res.data.journalEntryNumber);

    const layers = await prisma.stockValuationLayer.findMany({ where: { operationId: ctx.r1 } });
    const layerA = layers.find((l) => l.productId === ctx.a);
    const layerB = layers.find((l) => l.productId === ctx.b);
    assert.equal(layerA.totalValue.toFixed(2), '1310000.00', '1,000,000 + 150,000 + 100,000 + 60,000');
    assert.equal(layerA.unitCost.toFixed(2), '131000.00');
    assert.equal(layerA.landedCostAmount.toFixed(2), '310000.00');
    assert.equal(layerB.totalValue.toFixed(2), '730000.00');
    assert.equal(layerB.unitCost.toFixed(2), '73000.00');
    const avgA = (await prisma.product.findUniqueOrThrow({ where: { id: ctx.a } })).averageCost.toFixed(2);
    assert.equal(avgA, '131000.00', 'everything is still in stock: the average follows the layer');

    const je = await entryOf(res.data.journalEntryId);
    assert.equal(amount(je, '1200', 'debit'), 54000000);
    assert.equal(amount(je, '1310', 'credit'), 54000000);
    assert.equal(je.lines.length, 2, 'one inventory line and one clearing line');
    assert.equal(cents(je.totalDebit), cents(je.totalCredit));

    // Posted costs are final
    assert.equal((await api('POST', `/inventory/landed-costs/${ctx.lc1}/validate`, { ...A(), body: { version: res.data.version } })).status, 400);
    const cancel = await api('POST', `/inventory/landed-costs/${ctx.lc1}/cancel`, { ...A(), body: { version: res.data.version } });
    assert.equal(cancel.status, 400);
    assert.match(JSON.stringify(cancel.data), /negative landed cost/);
    assert.equal((await api('PATCH', `/inventory/landed-costs/${ctx.lc1}`, { ...A(), body: { version: res.data.version, description: 'x' } })).status, 400);
    assert.equal((await api('DELETE', `/inventory/landed-costs/${ctx.lc1}`, A())).status, 400);
  });

  await t.test('07. Goods already sold: only the share in stock goes to inventory, the rest to cost of sales', async () => {
    ctx.r2 = await receive([{ productId: ctx.a, qty: 10, price: 100000 }]);
    // on hand 20 units: 10 @ 131,000 + 10 @ 100,000 -> average 115,500
    assert.equal((await prisma.product.findUniqueOrThrow({ where: { id: ctx.a } })).averageCost.toFixed(2), '115500.00');
    await deliver(ctx.a, 15); // 5 units remain, all of them from the newest receipt
    const created = await newCost([ctx.r2], [line(ctx.freight, 'Ongkos kirim R2', 200000, 'EQUAL')]);
    ok(created, 'create');
    ctx.landedCosts.push(created.data.id);
    const res = await api('POST', `/inventory/landed-costs/${created.data.id}/validate`, { ...A(), body: { version: created.data.version } });
    ok(res, 'validate');
    const je = await entryOf(res.data.journalEntryId);
    assert.equal(amount(je, '1200', 'debit'), 10000000, '5 of the 10 received units are still in stock');
    assert.equal(amount(je, '5000', 'debit'), 10000000, 'the 5 sold units take their share into cost of sales');
    assert.equal(amount(je, '1310', 'credit'), 20000000);
    const layer = await prisma.stockValuationLayer.findFirstOrThrow({ where: { operationId: ctx.r2 } });
    assert.equal(layer.totalValue.toFixed(2), '1200000.00');
    // the average rises by the stock share over the units on hand: 100,000 / 5
    const avg = (await prisma.product.findUniqueOrThrow({ where: { id: ctx.a } })).averageCost.toFixed(2);
    assert.equal(avg, '135500.00');
    const adj = await prisma.landedCostAdjustment.findFirstOrThrow({ where: { costId: created.data.id } });
    assert.equal(adj.remainingQty.toFixed(0), '5', 'the remaining quantity at posting is kept');
  });

  await t.test('08. A negative landed cost reverses an earlier one', async () => {
    const created = await newCost([ctx.r1], [line(ctx.freight, 'Koreksi ongkos', -100000, 'EQUAL')]);
    ok(created, 'create negative cost');
    ctx.landedCosts.push(created.data.id);
    assert.equal(created.data.amountTotal, '-100000.00');
    const res = await api('POST', `/inventory/landed-costs/${created.data.id}/validate`, { ...A(), body: { version: created.data.version } });
    ok(res, 'validate');
    const je = await entryOf(res.data.journalEntryId);
    assert.equal(cents(je.totalDebit), cents(je.totalCredit));
    // The 5 units of A on hand belong to R2, so R1's share of A is fully sold (cost of sales); all of B is still in stock
    assert.equal(amount(je, '1310', 'debit'), 10000000);
    assert.equal(amount(je, '5000', 'credit'), 5000000);
    assert.equal(amount(je, '1200', 'credit'), 5000000);
    const layers = await prisma.stockValuationLayer.findMany({ where: { operationId: ctx.r1 } });
    assert.equal(layers.reduce((s, l) => s + cents(l.landedCostAmount), 0), 54000000 - 10000000);
  });

  await t.test('09. Rounding: an uneven cost is spread to the cent, equal and by volume', async () => {
    const created = await newCost(
      [ctx.r1],
      [line(ctx.freight, 'Selisih kecil', 100.01, 'EQUAL'), line(ctx.duty, 'Volume', 1000, 'BY_VOLUME')],
    );
    ok(created, 'create');
    ctx.landedCosts.push(created.data.id);
    const computed = await api('POST', `/inventory/landed-costs/${created.data.id}/compute`, A());
    ok(computed, 'compute');
    const part = (name) => computed.data.adjustments.filter((a) => a.costLineName === name).map((a) => cents(a.additionalCost));
    assert.deepEqual(part('Selisih kecil').reduce((s, v) => s + v, 0), 10001, 'the shares add up to 100.01');
    assert.deepEqual(part('Volume').reduce((s, v) => s + v, 0), 100000);
    // volume A = 10 x 0.01 = 0.1, B = 10 x 0.04 = 0.4 -> 20% / 80%
    assert.equal(computed.data.adjustments.find((a) => a.costLineName === 'Volume' && a.productId === ctx.a).additionalCost, '200.00');
    assert.equal(computed.data.adjustments.find((a) => a.costLineName === 'Volume' && a.productId === ctx.b).additionalCost, '800.00');
    ok(await api('POST', `/inventory/landed-costs/${created.data.id}/cancel`, { ...A(), body: { version: computed.data.version } }), 'a draft can be cancelled');
    const cancelled = await cost(created.data.id);
    assert.equal(cancelled.status, 'CANCELLED');
    assert.equal((await api('POST', `/inventory/landed-costs/${created.data.id}/validate`, { ...A(), body: { version: cancelled.version } })).status, 400);
  });

  await t.test('10. FIFO: the receipt layer grows and later deliveries use the new cost', async () => {
    const r = await receive([{ productId: ctx.c, qty: 10, price: 40000 }]);
    const created = await newCost([r], [line(ctx.freight, 'Freight FIFO', 100000, 'BY_QUANTITY')]);
    ok(created, 'create');
    ctx.landedCosts.push(created.data.id);
    ok(await api('POST', `/inventory/landed-costs/${created.data.id}/validate`, { ...A(), body: { version: created.data.version } }), 'validate');
    const layer = await prisma.stockValuationLayer.findFirstOrThrow({ where: { operationId: r } });
    assert.equal(layer.totalValue.toFixed(2), '500000.00');
    assert.equal(layer.unitCost.toFixed(4), '50000.0000');
    assert.equal(layer.remainingQty.toFixed(0), '10');
    assert.equal((await prisma.product.findUniqueOrThrow({ where: { id: ctx.c } })).averageCost.toFixed(2), '50000.00');
    await deliver(ctx.c, 4);
    const issued = await prisma.stockValuationLayer.findFirstOrThrow({ where: { productId: ctx.c, quantity: { lt: 0 } } });
    assert.equal(issued.unitCost.toFixed(2), '50000.00', 'the delivery is valued with the landed cost included');
    assert.equal(issued.totalValue.toFixed(2), '-200000.00');
  });

  await t.test('11. Standard cost products cannot take landed costs', async () => {
    const r = await receive([{ productId: ctx.s, qty: 5, price: 10000 }]);
    const created = await newCost([r], [line(ctx.freight, 'Freight', 5000, 'EQUAL')]);
    ok(created, 'create');
    ctx.landedCosts.push(created.data.id);
    const computed = await api('POST', `/inventory/landed-costs/${created.data.id}/compute`, A());
    assert.equal(computed.status, 400);
    assert.match(JSON.stringify(computed.data), /average or FIFO/);
    const eligible = (await api('GET', '/inventory/landed-costs/eligible-operations', A())).data;
    assert.equal(eligible.some((o) => o.id === r), false, 'a receipt of standard cost products is not offered');
  });

  await t.test('12. Vendor bill: landed cost lines wait on 1310, "Create Landed Costs" mirrors them', async () => {
    const bill = await api('POST', '/invoicing/invoices', {
      ...A(),
      body: {
        documentType: 'VENDOR_BILL',
        partnerId: ctx.vendor,
        vendorReference: `LC-${TAG}`,
        lines: [
          { productId: ctx.freight, description: 'Freight Jakarta - Surabaya', quantity: 1, unitPrice: 250000 },
          { productId: ctx.plain, description: 'Handling', quantity: 1, unitPrice: 30000 },
        ],
      },
    });
    ok(bill, 'create vendor bill');
    ctx.invoices.push(bill.data.id);
    const status0 = (await api('GET', `/inventory/landed-costs/bill-status/${bill.data.id}`, A())).data;
    assert.equal(status0.eligibleLineCount, 1);
    assert.equal(status0.landedCosts.length, 0);
    ok(await api('POST', `/invoicing/invoices/${bill.data.id}/post`, { ...A(), body: { version: bill.data.version } }), 'post bill');
    const entry = await prisma.journalEntry.findFirstOrThrow({ where: { invoiceId: bill.data.id }, include: { lines: { include: { account: true } } } });
    assert.equal(amount(entry, '1310', 'debit'), 25000000, 'the freight line is debited to 1310');
    assert.equal(amount(entry, '5100', 'debit'), 3000000, 'a normal service line still goes to the purchase expense');

    const fromBill = await api('POST', `/inventory/landed-costs/from-bill/${bill.data.id}`, A());
    ok(fromBill, 'create from bill');
    ctx.landedCosts.push(fromBill.data.id);
    assert.equal(fromBill.data.vendorBillId, bill.data.id);
    assert.equal(fromBill.data.lines.length, 1);
    assert.equal(fromBill.data.lines[0].amount, '250000.00');
    assert.equal(fromBill.data.lines[0].splitMethod, 'BY_QUANTITY', 'the product default split method is used');
    assert.equal((await api('POST', `/inventory/landed-costs/from-bill/${bill.data.id}`, A())).status, 409, 'only one landed cost per bill');
    const status1 = (await api('GET', `/inventory/landed-costs/bill-status/${bill.data.id}`, A())).data;
    assert.equal(status1.landedCosts.length, 1);
    const listed = await api('GET', `/inventory/landed-costs?vendorBillId=${bill.data.id}`, A());
    assert.equal(listed.data.total, 1);

    // Spread the bill over R1 and post: the clearing account nets to zero for this bill
    const d = await cost(fromBill.data.id);
    const withOps = await api('PATCH', `/inventory/landed-costs/${d.id}`, { ...A(), body: { version: d.version, operationIds: [ctx.r1] } });
    ok(withOps, 'choose the transfers');
    const posted = await api('POST', `/inventory/landed-costs/${d.id}/validate`, { ...A(), body: { version: withOps.data.version } });
    ok(posted, 'validate');
    const je = await entryOf(posted.data.journalEntryId);
    assert.equal(amount(je, '1310', 'credit'), 25000000);
    assert.equal(amount(entry, '1310', 'debit') - amount(je, '1310', 'credit'), 0, 'bill and landed cost cancel out on 1310');

    const noBill = await api('POST', `/inventory/landed-costs/from-bill/${ctx.invoices[0]}`, A());
    assert.equal(noBill.status, 409);
    const missing = await api('POST', '/inventory/landed-costs/from-bill/00000000-0000-4000-8000-000000000000', A());
    assert.equal(missing.status, 404);
  });

  await t.test('13. List, filters and detail', async () => {
    const all = await api('GET', '/inventory/landed-costs?limit=100', A());
    ok(all, 'list');
    assert.ok(all.data.items.some((c) => c.id === ctx.lc1));
    const posted = await api('GET', '/inventory/landed-costs?status=POSTED&limit=100', A());
    assert.ok(posted.data.items.every((c) => c.status === 'POSTED'));
    const search = await api('GET', `/inventory/landed-costs?search=${encodeURIComponent((await cost(ctx.lc1)).documentNumber)}`, A());
    assert.equal(search.data.total, 1);
    const detail = await cost(ctx.lc1);
    assert.equal(detail.operations.length, 1);
    assert.equal(detail.adjustments.length, 6);
    assert.equal(detail.status, 'POSTED');
    assert.equal((await api('GET', '/inventory/landed-costs/00000000-0000-4000-8000-000000000000', A())).status, 404);
  });
});
