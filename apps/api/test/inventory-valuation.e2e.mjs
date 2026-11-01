// Phase 18.4b — Inventory Valuation (AVCO, FIFO & Standard Cost) & Automatic Stock/COGS Journal Entries E2E suite.
//
// Runs against an API instance connected to an ISOLATED database:
//   DATABASE_URL=...nusa_erp_test PORT=4100 node dist/main.js
//   DATABASE_URL=...nusa_erp_test API_URL=http://127.0.0.1:4100/api/v1 node --test test/inventory-valuation.e2e.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { PrismaClient } from '@prisma/client';

const BASE_URL = process.env.API_URL || 'http://127.0.0.1:4100/api/v1';
if (!/_test\b|_test\?/.test(process.env.DATABASE_URL || '')) {
  throw new Error('inventory-valuation.e2e.mjs refuses to run: DATABASE_URL must point to an isolated *_test database.');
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

test('Nusa ERP — Inventory Valuation (AVCO, FIFO) & Perpetual Stock/COGS Journal Entries E2E (Phase 18.4b)', async (t) => {
  const ctx = {
    operations: [],
    purchaseOrders: [],
    products: [],
    categories: [],
    contacts: [],
    journalEntries: [],
  };

  t.after(async () => {
    await prisma.stockValuationLayer.deleteMany({ where: { productId: { in: ctx.products } } });
    await prisma.stockMovement.deleteMany({ where: { productId: { in: ctx.products } } });
    await prisma.stockReservation.deleteMany({ where: { productId: { in: ctx.products } } });
    await prisma.stockOperationLine.deleteMany({ where: { productId: { in: ctx.products } } });
    await prisma.stockOperation.updateMany({ where: { id: { in: ctx.operations } }, data: { journalEntryId: null, backorderOfId: null } });
    await prisma.stockOperation.deleteMany({ where: { id: { in: ctx.operations } } });
    await prisma.journalEntryLine.deleteMany({ where: { entryId: { in: ctx.journalEntries } } });
    await prisma.journalEntry.deleteMany({ where: { id: { in: ctx.journalEntries } } });
    await prisma.purchaseOrderLine.deleteMany({ where: { purchaseOrderId: { in: ctx.purchaseOrders } } });
    await prisma.purchaseOrder.deleteMany({ where: { id: { in: ctx.purchaseOrders } } });
    await prisma.product.deleteMany({ where: { id: { in: ctx.products } } });
    await prisma.productCategory.deleteMany({ where: { id: { in: ctx.categories } } });
    await prisma.contact.deleteMany({ where: { id: { in: ctx.contacts } } });
    await prisma.$disconnect();
  });

  const A = () => ({ token: ctx.admin });

  await t.test('1. Setup & create AVCO + FIFO product categories', async () => {
    const admin = (await api('POST', '/auth/login', { body: { email: 'admin@nusa.erp', password: 'Admin123!' } })).data;
    ctx.admin = admin.token;
    ctx.tenantId = admin.session.tenant.id;
    ctx.hq = admin.session.activeCompany.id;

    for (const moduleId of ['products', 'inventory', 'purchase', 'invoicing', 'accounting']) {
      await prisma.moduleInstallation.upsert({
        where: { tenantId_moduleId: { tenantId: ctx.tenantId, moduleId } },
        create: { tenantId: ctx.tenantId, moduleId, status: 'INSTALLED', installedVersion: '1.0.0' },
        update: { status: 'INSTALLED' },
      });
    }

    const uoms = await api('GET', '/uom', A());
    ok(uoms, 'list UoMs');
    ctx.pcsUomId = uoms.data.find((u) => u.isBaseUnit)?.id || uoms.data[0].id;

    const locs = await api('GET', '/inventory/locations?type=INTERNAL', A());
    ok(locs, 'list internal locations');
    ctx.stockLocationId = locs.data[0].id;

    const vendor = await prisma.contact.create({
      data: {
        tenantId: ctx.tenantId,
        companyId: ctx.hq,
        type: 'COMPANY',
        name: `PT Pemasok Valuasi ${TAG}`,
        isVendor: true,
        isCustomer: true,
      },
    });
    ctx.contacts.push(vendor.id);
    ctx.partnerId = vendor.id;

    // Create AVCO + AUTOMATED category
    const avcoCat = await api('POST', '/product-categories', {
      ...A(),
      body: {
        name: `Cat AVCO ${TAG}`,
        code: `AVCO-${TAG}`,
        costingMethod: 'AVCO',
        valuationMode: 'AUTOMATED',
      },
    });
    ok(avcoCat, 'create AVCO category');
    ctx.categories.push(avcoCat.data.id);
    ctx.avcoCategoryId = avcoCat.data.id;
    assert.equal(avcoCat.data.costingMethod, 'AVCO');
    assert.equal(avcoCat.data.valuationMode, 'AUTOMATED');

    // Create FIFO + AUTOMATED category
    const fifoCat = await api('POST', '/product-categories', {
      ...A(),
      body: {
        name: `Cat FIFO ${TAG}`,
        code: `FIFO-${TAG}`,
        costingMethod: 'FIFO',
        valuationMode: 'AUTOMATED',
      },
    });
    ok(fifoCat, 'create FIFO category');
    ctx.categories.push(fifoCat.data.id);
    ctx.fifoCategoryId = fifoCat.data.id;
    assert.equal(fifoCat.data.costingMethod, 'FIFO');
    assert.equal(fifoCat.data.valuationMode, 'AUTOMATED');

    // Create AVCO product
    const avcoProd = await api('POST', '/products', {
      ...A(),
      body: {
        name: `Kopi Arabica AVCO ${TAG}`,
        internalReference: `SKU-AVCO-${TAG}`,
        productType: 'GOODS',
        categoryId: ctx.avcoCategoryId,
        baseUomId: ctx.pcsUomId,
        salePrice: 200000,
        purchasePrice: 100000,
      },
    });
    ok(avcoProd, 'create AVCO product');
    ctx.products.push(avcoProd.data.id);
    ctx.avcoProductId = avcoProd.data.id;

    // Create FIFO product
    const fifoProd = await api('POST', '/products', {
      ...A(),
      body: {
        name: `Biji Kakao FIFO ${TAG}`,
        internalReference: `SKU-FIFO-${TAG}`,
        productType: 'GOODS',
        categoryId: ctx.fifoCategoryId,
        baseUomId: ctx.pcsUomId,
        salePrice: 150000,
        purchasePrice: 50000,
      },
    });
    ok(fifoProd, 'create FIFO product');
    ctx.products.push(fifoProd.data.id);
    ctx.fifoProductId = fifoProd.data.id;
  });

  await t.test('2. AVCO Costing: two PO receipts at Rp 100k & Rp 140k -> weighted average Rp 120k + STK Journal Entries', async () => {
    // PO #1: 10 units @ Rp 100,000
    const po1 = await api('POST', '/purchase/orders', {
      ...A(),
      body: {
        vendorId: ctx.partnerId,
        orderDate: TODAY,
        lines: [{ productId: ctx.avcoProductId, description: 'Batch 1', quantity: 10, uomId: ctx.pcsUomId, unitPrice: 100000 }],
      },
    });
    ok(po1, 'create PO 1');
    ctx.purchaseOrders.push(po1.data.id);
    ok(await api('POST', `/purchase/orders/${po1.data.id}/confirm`, { ...A(), body: { version: po1.data.version } }), 'confirm PO 1');

    const rec1Link = await api('POST', `/inventory/integrations/purchase-orders/${po1.data.id}/receipt`, A());
    ok(rec1Link, 'ensure receipt for PO 1');
    const rec1Id = rec1Link.data.operation.id;
    ctx.operations.push(rec1Id);
    const rec1Detail = (await api('GET', `/inventory/operations/${rec1Id}`, A())).data;
    ctx.stockLocationId = rec1Detail.destinationLocationId;

    const val1 = await api('POST', `/inventory/operations/${rec1Id}/validate`, {
      ...A(),
      body: {
        version: rec1Detail.version,
        lines: rec1Detail.lines.map((l) => ({ lineId: l.id, doneQuantity: 10 })),
      },
    });
    ok(val1, 'validate receipt 1');
    assert.equal(val1.data.operation.totalValuation, '1000000.00');
    assert.ok(val1.data.operation.journalEntryId, 'receipt 1 linked to STK journal entry');
    ctx.journalEntries.push(val1.data.operation.journalEntryId);

    // Check STK journal entry lines: Dr 1200 (1,000,000), Cr 1300 (1,000,000)
    const je1 = await prisma.journalEntry.findUniqueOrThrow({
      where: { id: val1.data.operation.journalEntryId },
      include: { lines: { include: { account: true } } },
    });
    assert.equal(je1.lines.find((l) => l.account.code === '1200')?.debit.toFixed(2), '1000000.00');
    assert.equal(je1.lines.find((l) => l.account.code === '1300')?.credit.toFixed(2), '1000000.00');

    // PO #2: 10 units @ Rp 140,000
    const po2 = await api('POST', '/purchase/orders', {
      ...A(),
      body: {
        vendorId: ctx.partnerId,
        orderDate: TODAY,
        lines: [{ productId: ctx.avcoProductId, description: 'Batch 2', quantity: 10, uomId: ctx.pcsUomId, unitPrice: 140000 }],
      },
    });
    ok(po2, 'create PO 2');
    ctx.purchaseOrders.push(po2.data.id);
    ok(await api('POST', `/purchase/orders/${po2.data.id}/confirm`, { ...A(), body: { version: po2.data.version } }), 'confirm PO 2');

    const rec2Link = await api('POST', `/inventory/integrations/purchase-orders/${po2.data.id}/receipt`, A());
    ok(rec2Link, 'ensure receipt for PO 2');
    const rec2Id = rec2Link.data.operation.id;
    ctx.operations.push(rec2Id);
    const rec2Detail = (await api('GET', `/inventory/operations/${rec2Id}`, A())).data;

    const val2 = await api('POST', `/inventory/operations/${rec2Id}/validate`, {
      ...A(),
      body: {
        version: rec2Detail.version,
        lines: rec2Detail.lines.map((l) => ({ lineId: l.id, doneQuantity: 10 })),
      },
    });
    ok(val2, 'validate receipt 2');
    assert.equal(val2.data.operation.totalValuation, '1400000.00');
    ctx.journalEntries.push(val2.data.operation.journalEntryId);

    // Product averageCost must now be (1,000,000 + 1,400,000) / 20 = 120,000.00
    const prodAfter = (await api('GET', `/products/${ctx.avcoProductId}`, A())).data;
    assert.equal(prodAfter.averageCost, '120000.00');
  });

  await t.test('3. AVCO Delivery (5 units) -> COGS valued at Rp 120,000/unit (Rp 600,000) & Dr 5000 HPP / Cr 1200 Persediaan', async () => {
    const deliv = await api('POST', '/inventory/operations', {
      ...A(),
      body: {
        type: 'DELIVERY',
        sourceLocationId: ctx.stockLocationId,
        partnerId: ctx.partnerId,
        lines: [{ productId: ctx.avcoProductId, uomId: ctx.pcsUomId, plannedQuantity: 5, doneQuantity: 5 }],
      },
    });
    ok(deliv, 'create AVCO delivery');
    ctx.operations.push(deliv.data.id);

    const valDeliv = await api('POST', `/inventory/operations/${deliv.data.id}/validate`, {
      ...A(),
      body: {
        version: deliv.data.version,
        lines: deliv.data.lines.map((l) => ({ lineId: l.id, doneQuantity: 5 })),
      },
    });
    ok(valDeliv, 'validate AVCO delivery');
    assert.equal(valDeliv.data.operation.totalValuation, '600000.00');
    assert.equal(valDeliv.data.operation.lines[0].unitCost, '120000.00');
    assert.equal(valDeliv.data.operation.lines[0].totalValue, '600000.00');
    assert.ok(valDeliv.data.operation.journalEntryId, 'COGS journal entry created');
    ctx.journalEntries.push(valDeliv.data.operation.journalEntryId);

    const cogsJe = await prisma.journalEntry.findUniqueOrThrow({
      where: { id: valDeliv.data.operation.journalEntryId },
      include: { lines: { include: { account: true } } },
    });
    assert.equal(cogsJe.lines.find((l) => l.account.code === '5000')?.debit.toFixed(2), '600000.00');
    assert.equal(cogsJe.lines.find((l) => l.account.code === '1200')?.credit.toFixed(2), '600000.00');
  });

  await t.test('4. FIFO Costing: 4 units @ Rp 50k + 6 units @ Rp 80k -> Delivery of 5 units consumes 4@50k + 1@80k = Rp 280,000', async () => {
    // Batch 1: 4 units @ Rp 50,000
    const poF1 = await api('POST', '/purchase/orders', {
      ...A(),
      body: {
        vendorId: ctx.partnerId,
        orderDate: TODAY,
        lines: [{ productId: ctx.fifoProductId, description: 'FIFO Batch 1', quantity: 4, uomId: ctx.pcsUomId, unitPrice: 50000 }],
      },
    });
    ok(poF1, 'create FIFO PO 1');
    ctx.purchaseOrders.push(poF1.data.id);
    ok(await api('POST', `/purchase/orders/${poF1.data.id}/confirm`, { ...A(), body: { version: poF1.data.version } }), 'confirm FIFO PO 1');
    const recF1 = (await api('POST', `/inventory/integrations/purchase-orders/${poF1.data.id}/receipt`, A())).data.operation;
    ctx.operations.push(recF1.id);
    const recF1Det = (await api('GET', `/inventory/operations/${recF1.id}`, A())).data;
    const valF1 = await api('POST', `/inventory/operations/${recF1.id}/validate`, {
      ...A(),
      body: { version: recF1Det.version, lines: recF1Det.lines.map((l) => ({ lineId: l.id, doneQuantity: 4 })) },
    });
    ok(valF1, 'validate FIFO receipt 1');
    ctx.journalEntries.push(valF1.data.operation.journalEntryId);

    // Batch 2: 6 units @ Rp 80,000
    const poF2 = await api('POST', '/purchase/orders', {
      ...A(),
      body: {
        vendorId: ctx.partnerId,
        orderDate: TODAY,
        lines: [{ productId: ctx.fifoProductId, description: 'FIFO Batch 2', quantity: 6, uomId: ctx.pcsUomId, unitPrice: 80000 }],
      },
    });
    ok(poF2, 'create FIFO PO 2');
    ctx.purchaseOrders.push(poF2.data.id);
    ok(await api('POST', `/purchase/orders/${poF2.data.id}/confirm`, { ...A(), body: { version: poF2.data.version } }), 'confirm FIFO PO 2');
    const recF2 = (await api('POST', `/inventory/integrations/purchase-orders/${poF2.data.id}/receipt`, A())).data.operation;
    ctx.operations.push(recF2.id);
    const recF2Det = (await api('GET', `/inventory/operations/${recF2.id}`, A())).data;
    const valF2 = await api('POST', `/inventory/operations/${recF2.id}/validate`, {
      ...A(),
      body: { version: recF2Det.version, lines: recF2Det.lines.map((l) => ({ lineId: l.id, doneQuantity: 6 })) },
    });
    ok(valF2, 'validate FIFO receipt 2');
    ctx.journalEntries.push(valF2.data.operation.journalEntryId);

    // Deliver 5 units -> must consume 4 @ 50,000 (200,000) + 1 @ 80,000 (80,000) = 280,000 (effective unit cost 56,000)
    const delivF = await api('POST', '/inventory/operations', {
      ...A(),
      body: {
        type: 'DELIVERY',
        sourceLocationId: ctx.stockLocationId,
        partnerId: ctx.partnerId,
        lines: [{ productId: ctx.fifoProductId, uomId: ctx.pcsUomId, plannedQuantity: 5, doneQuantity: 5 }],
      },
    });
    ok(delivF, 'create FIFO delivery');
    ctx.operations.push(delivF.data.id);
    const valDelivF = await api('POST', `/inventory/operations/${delivF.data.id}/validate`, {
      ...A(),
      body: { version: delivF.data.version, lines: delivF.data.lines.map((l) => ({ lineId: l.id, doneQuantity: 5 })) },
    });
    ok(valDelivF, 'validate FIFO delivery');
    assert.equal(valDelivF.data.operation.totalValuation, '280000.00');
    assert.equal(valDelivF.data.operation.lines[0].unitCost, '56000.00');
    assert.equal(valDelivF.data.operation.lines[0].totalValue, '280000.00');
    ctx.journalEntries.push(valDelivF.data.operation.journalEntryId);
  });

  await t.test('5. Inventory Adjustment Loss -> posts Dr 5300 Selisih Persediaan / Cr 1200 Persediaan & Valuation Report API', async () => {
    // AVCO product currently has 15 units on hand @ Rp 120,000. Adjust count to 14 units (-1 unit loss = Rp 120,000)
    const adj = await api('POST', '/inventory/operations', {
      ...A(),
      body: {
        type: 'ADJUSTMENT',
        destinationLocationId: ctx.stockLocationId,
        adjustmentReason: 'COUNT_CORRECTION',
        lines: [{ productId: ctx.avcoProductId, uomId: ctx.pcsUomId, plannedQuantity: 0, countedQuantity: 14 }],
      },
    });
    ok(adj, 'create inventory adjustment');
    ctx.operations.push(adj.data.id);

    const valAdj = await api('POST', `/inventory/operations/${adj.data.id}/validate`, {
      ...A(),
      body: { version: adj.data.version },
    });
    ok(valAdj, 'validate inventory adjustment');
    assert.equal(valAdj.data.operation.totalValuation, '120000.00');
    assert.ok(valAdj.data.operation.journalEntryId, 'adjustment journal entry created');
    ctx.journalEntries.push(valAdj.data.operation.journalEntryId);

    const adjJe = await prisma.journalEntry.findUniqueOrThrow({
      where: { id: valAdj.data.operation.journalEntryId },
      include: { lines: { include: { account: true } } },
    });
    assert.equal(adjJe.lines.find((l) => l.account.code === '5300')?.debit.toFixed(2), '120000.00');
    assert.equal(adjJe.lines.find((l) => l.account.code === '1200')?.credit.toFixed(2), '120000.00');

    // Verify Valuation Report API
    const report = await api('GET', `/inventory/valuation?search=${TAG}`, A());
    ok(report, 'get valuation report');
    const avcoRow = report.data.items.find((r) => r.productId === ctx.avcoProductId);
    const fifoRow = report.data.items.find((r) => r.productId === ctx.fifoProductId);
    assert.ok(avcoRow, 'AVCO product in valuation report');
    assert.equal(avcoRow.unitCost, '120000.00');
    assert.equal(avcoRow.totalValue, '1680000.00'); // 14 * 120,000

    assert.ok(fifoRow, 'FIFO product in valuation report');
    assert.equal(fifoRow.unitCost, '80000.00'); // 5 remaining from batch 2 @ 80,000
    assert.equal(fifoRow.totalValue, '400000.00'); // 5 * 80,000

    // Verify Valuation Layers API
    const layers = await api('GET', `/inventory/valuation/layers?productId=${ctx.fifoProductId}`, A());
    ok(layers, 'get FIFO valuation layers');
    assert.equal(layers.data.total, 3);
  });
});
