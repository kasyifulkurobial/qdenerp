// Inventory Odoo 19 Parity Audit Fixes E2E Suite (Tahap 3 — P0 & P1)
//
// Runs against an isolated *_test database:
//   DATABASE_URL=...nusa_erp_test API_URL=http://127.0.0.1:4100/api/v1 node --test test/inventory-audit-fixes-p2.e2e.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { PrismaClient } from '@prisma/client';

const BASE_URL = process.env.API_URL || 'http://127.0.0.1:4100/api/v1';
if (!/_test\b|_test\?/.test(process.env.DATABASE_URL || '')) {
  throw new Error('inventory-audit-fixes-p2.e2e.mjs refuses to run: DATABASE_URL must point to an isolated *_test database.');
}

const prisma = new PrismaClient();
const TAG = Date.now().toString(36).slice(-5).toUpperCase();

async function api(method, path, { token, body } = {}) {
  const res = await fetch(`${BASE_URL}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const type = res.headers.get('content-type') || '';
  if (type.includes('application/pdf')) {
    const buf = Buffer.from(await res.arrayBuffer());
    return { status: res.status, contentType: type, buffer: buf };
  }
  return {
    status: res.status,
    contentType: type,
    data: type.includes('application/json') ? await res.json() : await res.text(),
  };
}

const ok = (r, msg) => assert.ok(r.status >= 200 && r.status < 300, `${msg}: HTTP ${r.status} ${JSON.stringify(r.data)}`);

test('Inventory Odoo 19 Audit Fixes (P0 & P1)', async (t) => {
  const ctx = {
    products: [],
    categories: [],
    operations: [],
    scraps: [],
    lots: [],
    locations: [],
    warehouses: [],
    opTypes: [],
    rules: [],
    contacts: [],
    pos: [],
  };
  const A = () => ({ token: ctx.token });

  t.after(async () => {
    try {
      const opsByProd = await prisma.stockOperation.findMany({
        where: {
          OR: [
            { id: { in: ctx.operations } },
            { purchaseOrderId: { in: ctx.pos } },
            { lines: { some: { productId: { in: ctx.products } } } },
          ],
        },
        select: { id: true, journalEntryId: true },
      });
      const opIds = Array.from(new Set([...ctx.operations, ...opsByProd.map((o) => o.id)]));
      const retOps = opIds.length
        ? await prisma.stockOperation.findMany({ where: { returnOfId: { in: opIds } }, select: { id: true, journalEntryId: true } })
        : [];
      const allOpIds = Array.from(new Set([...opIds, ...retOps.map((o) => o.id)]));
      const entryIds = Array.from(new Set([...opsByProd, ...retOps].map((o) => o.journalEntryId).filter(Boolean)));

      await prisma.scrapOrder.deleteMany({ where: { OR: [{ id: { in: ctx.scraps } }, { productId: { in: ctx.products } }] } });
      await prisma.reorderingRule.deleteMany({ where: { OR: [{ id: { in: ctx.rules } }, { productId: { in: ctx.products } }] } });
      await prisma.stockReservation.deleteMany({ where: { productId: { in: ctx.products } } });
      await prisma.stockValuationLayer.deleteMany({ where: { productId: { in: ctx.products } } });
      await prisma.stockMovement.deleteMany({ where: { OR: [{ operationId: { in: allOpIds } }, { productId: { in: ctx.products } }] } });
      await prisma.stockOperationLine.deleteMany({ where: { operationId: { in: allOpIds } } });
      await prisma.stockOperation.updateMany({
        where: { id: { in: allOpIds } },
        data: { journalEntryId: null, backorderOfId: null, chainedPredecessorId: null, returnOfId: null, operationTypeId: null },
      });
      await prisma.stockOperation.deleteMany({ where: { id: { in: allOpIds } } });
      if (entryIds.length) {
        await prisma.journalEntryLine.deleteMany({ where: { entryId: { in: entryIds } } });
        await prisma.journalEntry.deleteMany({ where: { id: { in: entryIds } } });
      }
      await prisma.lotSerial.deleteMany({ where: { OR: [{ id: { in: ctx.lots } }, { productId: { in: ctx.products } }] } });
      await prisma.purchaseOrderLine.deleteMany({ where: { purchaseOrderId: { in: ctx.pos } } });
      await prisma.purchaseOrder.deleteMany({ where: { id: { in: ctx.pos } } });
      await prisma.operationTypeConfig.deleteMany({ where: { id: { in: ctx.opTypes } } });
      await prisma.product.deleteMany({ where: { id: { in: ctx.products } } });
      await prisma.productCategory.deleteMany({ where: { id: { in: ctx.categories } } });
      await prisma.contact.deleteMany({ where: { id: { in: ctx.contacts } } });
      await prisma.stockLocation.deleteMany({ where: { id: { in: ctx.locations } } });
      if (ctx.warehouses.length) {
        await prisma.operationTypeConfig.deleteMany({ where: { warehouseId: { in: ctx.warehouses } } });
        await prisma.warehouse.updateMany({ where: { id: { in: ctx.warehouses } }, data: { stockLocationId: null, inputLocationId: null, qualityLocationId: null, packingLocationId: null, outputLocationId: null } });
        await prisma.stockLocation.deleteMany({ where: { warehouseId: { in: ctx.warehouses } } });
        await prisma.warehouse.deleteMany({ where: { id: { in: ctx.warehouses } } });
      }
    } catch (e) {
      console.warn('Cleanup error:', e);
    }
    await prisma.$disconnect();
  });

  await t.test('0. Setup auth, categories, products, warehouses & transit location', async () => {
    const login = await api('POST', '/auth/login', { body: { email: 'admin@nusa.erp', password: 'Admin123!' } });
    ok(login, 'login');
    ctx.token = login.data.token;
    ctx.tenantId = login.data.session.tenant.id;
    ctx.companyId = login.data.session.activeCompany.id;

    for (const moduleId of ['products', 'purchase', 'invoicing', 'inventory', 'accounting']) {
      await prisma.moduleInstallation.upsert({
        where: { tenantId_moduleId: { tenantId: ctx.tenantId, moduleId } },
        create: { tenantId: ctx.tenantId, moduleId, status: 'INSTALLED', installedVersion: '1.0.0' },
        update: { status: 'INSTALLED' },
      });
    }

    ctx.pcs = (await prisma.uom.findFirstOrThrow({ where: { tenantId: ctx.tenantId, symbol: 'pcs' } })).id;
    ctx.vendor = (await prisma.contact.create({ data: { tenantId: ctx.tenantId, companyId: ctx.companyId, type: 'COMPANY', name: `Vendor Audit ${TAG}`, isVendor: true } })).id;
    ctx.contacts.push(ctx.vendor);

    const fifoCat = await prisma.productCategory.create({
      data: { tenantId: ctx.tenantId, companyId: ctx.companyId, name: `FIFO Cat ${TAG}`, costingMethod: 'FIFO', valuationMode: 'AUTOMATED' },
    });
    const catB = await prisma.productCategory.create({
      data: { tenantId: ctx.tenantId, companyId: ctx.companyId, name: `Other Cat ${TAG}`, costingMethod: 'AVCO', valuationMode: 'MANUAL' },
    });
    ctx.categories.push(fifoCat.id, catB.id);

    const pFifo = await prisma.product.create({
      data: { tenantId: ctx.tenantId, companyId: ctx.companyId, name: `FIFO Widget ${TAG}`, internalReference: `FF-${TAG}`, productType: 'GOODS', baseUomId: ctx.pcs, categoryId: fifoCat.id, purchasePrice: 1000, salePrice: 5000 },
    });
    const pLot = await prisma.product.create({
      data: { tenantId: ctx.tenantId, companyId: ctx.companyId, name: `Perishable Lot ${TAG}`, internalReference: `PL-${TAG}`, productType: 'GOODS', baseUomId: ctx.pcs, categoryId: catB.id, trackingMethod: 'LOT', useExpirationDate: true, purchasePrice: 500, salePrice: 1200 },
    });
    ctx.products.push(pFifo.id, pLot.id);
    ctx.pFifo = pFifo.id;
    ctx.pLot = pLot.id;
    ctx.catFifo = fifoCat.id;
    ctx.catB = catB.id;

    const wh1 = await api('POST', '/inventory/warehouses', { ...A(), body: { name: `WH Audit A ${TAG}`, code: `WA${TAG}`.slice(0, 8) } });
    const wh2 = await api('POST', '/inventory/warehouses', { ...A(), body: { name: `WH Audit B ${TAG}`, code: `WB${TAG}`.slice(0, 8) } });
    ok(wh1, 'wh1');
    ok(wh2, 'wh2');
    ctx.warehouses.push(wh1.data.id, wh2.data.id);
    ctx.wh1 = wh1.data;
    ctx.wh2 = wh2.data;

    const transitLoc = await api('POST', '/inventory/locations', {
      ...A(),
      body: { name: `Transit ${TAG}`, code: `TR${TAG}`.slice(0, 12), type: 'TRANSIT' },
    });
    ok(transitLoc, 'transit location');
    ctx.locations.push(transitLoc.data.id);
    ctx.transitLoc = transitLoc.data;
  });

  await t.test('1. INV-P0-03: FIFO Scrap Order stores actual FIFO valuation cost & warehouseId', async () => {
    // Receive batch 1 via PO @ 1,000 x 10
    const po1 = await api('POST', '/purchase/orders', { ...A(), body: { vendorId: ctx.vendor, warehouseId: ctx.wh1.id, lines: [{ productId: ctx.pFifo, description: 'Batch 1', quantity: 10, uomId: ctx.pcs, unitPrice: 1000 }] } });
    ok(po1, 'po1');
    ctx.pos.push(po1.data.id);
    ok(await api('POST', `/purchase/orders/${po1.data.id}/confirm`, A()), 'confirm po1');
    const r1 = await prisma.stockOperation.findFirstOrThrow({ where: { purchaseOrderId: po1.data.id, type: 'RECEIPT' } });
    const r1Detail = (await api('GET', `/inventory/operations/${r1.id}`, A())).data;
    ok(await api('POST', `/inventory/operations/${r1.id}/validate`, { ...A(), body: { version: r1Detail.version, lines: [{ lineId: r1Detail.lines[0].id, doneQuantity: 10 }] } }), 'validate r1');

    // Receive batch 2 via PO @ 3,000 x 10 (latest valuation layer is 3,000!)
    const po2 = await api('POST', '/purchase/orders', { ...A(), body: { vendorId: ctx.vendor, warehouseId: ctx.wh1.id, lines: [{ productId: ctx.pFifo, description: 'Batch 2', quantity: 10, uomId: ctx.pcs, unitPrice: 3000 }] } });
    ok(po2, 'po2');
    ctx.pos.push(po2.data.id);
    ok(await api('POST', `/purchase/orders/${po2.data.id}/confirm`, A()), 'confirm po2');
    const r2 = await prisma.stockOperation.findFirstOrThrow({ where: { purchaseOrderId: po2.data.id, type: 'RECEIPT' } });
    const r2Detail = (await api('GET', `/inventory/operations/${r2.id}`, A())).data;
    ok(await api('POST', `/inventory/operations/${r2.id}/validate`, { ...A(), body: { version: r2Detail.version, lines: [{ lineId: r2Detail.lines[0].id, doneQuantity: 10 }] } }), 'validate r2');

    // Scrap 5 units: FIFO must consume from oldest layer @ 1,000 (totalCost = 5,000), NOT latest layer @ 3,000 (15,000)!
    const scrap = await api('POST', '/inventory/scraps', {
      ...A(),
      body: { productId: ctx.pFifo, sourceLocationId: ctx.wh1.stockLocationId, quantity: 5, uomId: ctx.pcs, reason: 'FIFO cost check', autoValidate: true },
    });
    ok(scrap, 'create & validate FIFO scrap');
    ctx.scraps.push(scrap.data.id);
    assert.equal(Number(scrap.data.unitCost), 1000, 'ScrapOrder.unitCost must match oldest FIFO layer (1000)');
    assert.equal(Number(scrap.data.totalCost), 5000, 'ScrapOrder.totalCost must match oldest FIFO layer (5000)');

    const scrapOp = await prisma.stockOperation.findUniqueOrThrow({ where: { id: scrap.data.stockOperationId }, select: { warehouseId: true } });
    assert.equal(scrapOp.warehouseId, ctx.wh1.id, 'Scrap StockOperation must inherit sourceLocation.warehouseId');
  });

  await t.test('2. INV-P1-03: DELETE draft scrap & draft operation work; validated/done refused', async () => {
    const draftScrap = await api('POST', '/inventory/scraps', {
      ...A(),
      body: { productId: ctx.pFifo, sourceLocationId: ctx.wh1.stockLocationId, quantity: 1, uomId: ctx.pcs, reason: 'Delete me', autoValidate: false },
    });
    ok(draftScrap, 'draft scrap');
    const delScrap = await api('DELETE', `/inventory/scraps/${draftScrap.data.id}`, A());
    assert.equal(delScrap.status, 204, 'DELETE draft scrap returns 204');
    assert.equal((await api('DELETE', `/inventory/scraps/${ctx.scraps[0]}`, A())).status, 400, 'DELETE validated scrap returns 400');

    const draftOp = await api('POST', '/inventory/operations', {
      ...A(),
      body: { type: 'INTERNAL_TRANSFER', sourceLocationId: ctx.wh1.stockLocationId, destinationLocationId: ctx.wh2.stockLocationId, lines: [{ productId: ctx.pFifo, uomId: ctx.pcs, plannedQuantity: 2 }] },
    });
    ok(draftOp, 'draft op');
    assert.equal((await api('DELETE', `/inventory/operations/${draftOp.data.id}`, A())).status, 204, 'DELETE draft op returns 204');
  });

  await t.test('3. INV-P0-01 & INV-P0-05: OperationTypes query & PRODUCTION read-only filter', async () => {
    ok(await api('GET', '/inventory/operation-types?includeInactive=true', A()), 'operation-types includeInactive');
    const prodFilter = await api('GET', '/inventory/operations?type=PRODUCTION', A());
    ok(prodFilter, 'operations?type=PRODUCTION returns 200');
    const prodCreate = await api('POST', '/inventory/operations', {
      ...A(),
      body: { type: 'PRODUCTION', lines: [{ productId: ctx.pFifo, uomId: ctx.pcs, plannedQuantity: 1 }] },
    });
    assert.equal(prodCreate.status, 400, 'POST PRODUCTION operation rejected with 400');
  });

  await t.test('4. INV-P0-06, INV-P1-01 & INV-P1-04: PDF Delivery/Picking Slip + returnedQuantity & tracking metadata', async () => {
    const rec = await api('POST', '/inventory/operations', {
      ...A(),
      body: { type: 'RECEIPT', destinationLocationId: ctx.wh1.stockLocationId, partnerId: ctx.vendor, lines: [{ productId: ctx.pLot, uomId: ctx.pcs, plannedQuantity: 10 }] },
    });
    ok(rec, 'create lot receipt');
    ctx.operations.push(rec.data.id);
    assert.equal(rec.data.lines[0].trackingMethod, 'LOT', 'line exposes trackingMethod');
    assert.equal(rec.data.lines[0].useExpirationDate, true, 'line exposes useExpirationDate');
    assert.ok(['ASK', 'ALWAYS', 'NEVER'].includes(rec.data.backorderPolicy), 'detail exposes backorderPolicy');

    const pdfDelivery = await api('GET', `/inventory/operations/${rec.data.id}/pdf?format=delivery`, A());
    assert.equal(pdfDelivery.status, 200, 'Delivery PDF returns 200');
    assert.match(pdfDelivery.contentType, /application\/pdf/);
    assert.equal(pdfDelivery.buffer.subarray(0, 5).toString('utf8'), '%PDF-', 'Valid PDF magic bytes');
    assert.ok(pdfDelivery.buffer.length > 1000, 'PDF buffer non-empty');

    const pdfPicking = await api('GET', `/inventory/operations/${rec.data.id}/pdf?format=picking`, A());
    assert.equal(pdfPicking.status, 200, 'Picking PDF returns 200');
    assert.equal(pdfPicking.buffer.subarray(0, 5).toString('utf8'), '%PDF-');

    const val = await api('POST', `/inventory/operations/${rec.data.id}/validate`, {
      ...A(),
      body: { version: rec.data.version, lines: [{ lineId: rec.data.lines[0].id, doneQuantity: 10, lotNumber: `LOT-${TAG}`, expirationDate: '2028-12-31' }] },
    });
    ok(val, 'validate lot receipt');
    ctx.lotId = val.data.operation.lines[0].lotId;
    ctx.lots.push(ctx.lotId);

    // Partial return of 4 pcs -> returnedQuantity on original op line must be "4"
    const ret = await api('POST', `/inventory/operations/${rec.data.id}/return`, {
      ...A(),
      body: { lines: [{ lineId: rec.data.lines[0].id, quantity: 4, lotNumber: `LOT-${TAG}` }], notes: 'Partial return' },
    });
    ok(ret, 'create partial return');
    ctx.operations.push(ret.data.id);

    const refreshed = (await api('GET', `/inventory/operations/${rec.data.id}`, A())).data;
    assert.equal(Number(refreshed.lines[0].returnedQuantity), 4, 'returnedQuantity reflects partial return');
  });

  await t.test('5. INV-P1-05: TRANSIT location stock included in Lots onHandQuantity', async () => {
    const tr = await api('POST', '/inventory/operations', {
      ...A(),
      body: {
        type: 'INTERNAL_TRANSFER',
        sourceLocationId: ctx.wh1.stockLocationId,
        destinationLocationId: ctx.transitLoc.id,
        lines: [{ productId: ctx.pLot, uomId: ctx.pcs, plannedQuantity: 3, lotId: ctx.lotId }],
      },
    });
    ok(tr, 'transfer to transit');
    ctx.operations.push(tr.data.id);
    ok(await api('POST', `/inventory/operations/${tr.data.id}/validate`, { ...A(), body: { version: tr.data.version, lines: [{ lineId: tr.data.lines[0].id, doneQuantity: 3, lotId: ctx.lotId }] } }), 'validate transit transfer');

    const lotDetail = (await api('GET', `/inventory/lots/${ctx.lotId}`, A())).data;
    assert.equal(Number(lotDetail.onHandQuantity), 10, 'Lot onHandQuantity includes both INTERNAL (7) and TRANSIT (3)');
    assert.ok(lotDetail.locations.some((l) => l.locationId === ctx.transitLoc.id && Number(l.quantity) === 3), 'Lot breakdown includes TRANSIT location');
  });

  await t.test('6. INV-P1-06 & INV-P1-07: Stock Report incoming/outgoing/forecasted & Moves Analysis accuracy', async () => {
    // Open incoming receipt of 6 pcs + open delivery of 2 pcs for pFifo (currently onHand = 15)
    const openRec = await api('POST', '/inventory/operations', {
      ...A(),
      body: { type: 'RECEIPT', destinationLocationId: ctx.wh1.stockLocationId, lines: [{ productId: ctx.pFifo, uomId: ctx.pcs, plannedQuantity: 6 }] },
    });
    ok(openRec, 'open receipt');
    ctx.operations.push(openRec.data.id);

    const openDel = await api('POST', '/inventory/operations', {
      ...A(),
      body: { type: 'DELIVERY', sourceLocationId: ctx.wh1.stockLocationId, lines: [{ productId: ctx.pFifo, uomId: ctx.pcs, plannedQuantity: 2 }] },
    });
    ok(openDel, 'open delivery');
    ctx.operations.push(openDel.data.id);

    const stockRes = (await api('GET', `/inventory/stock?groupBy=product&productId=${ctx.pFifo}`, A())).data;
    assert.equal(stockRes.items.length, 1);
    const row = stockRes.items[0];
    assert.equal(Number(row.onHand), 15);
    assert.equal(Number(row.incoming), 6, 'incoming includes open receipt');
    assert.equal(Number(row.outgoing), 2, 'outgoing includes open delivery');
    assert.equal(Number(row.forecasted), 19, 'forecasted = 15 + 6 - 2');

    // Inter-warehouse transfer of 4 pcs from WH1 -> WH2
    const iwh = await api('POST', '/inventory/operations', {
      ...A(),
      body: { type: 'INTERNAL_TRANSFER', sourceLocationId: ctx.wh1.stockLocationId, destinationLocationId: ctx.wh2.stockLocationId, lines: [{ productId: ctx.pFifo, uomId: ctx.pcs, plannedQuantity: 4 }] },
    });
    ok(iwh, 'inter-wh transfer');
    ctx.operations.push(iwh.data.id);
    ok(await api('POST', `/inventory/operations/${iwh.data.id}/validate`, { ...A(), body: { version: iwh.data.version, lines: [{ lineId: iwh.data.lines[0].id, doneQuantity: 4 }] } }), 'validate inter-wh');

    const analysis = (await api('GET', `/inventory/reports/moves-analysis?categoryId=${ctx.catFifo}`, A())).data;
    // Movements for catFifo: r1 (10 IN), r2 (10 IN), scrap (5 OUT), iwh (4 INTERNAL) -> totalMovements = 4, totalInQty = 20, totalOutQty = 5
    assert.equal(analysis.kpis.totalMovements, 4, 'totalMovements filtered by categoryId');
    assert.equal(analysis.kpis.totalInQty, 20, 'totalInQty excludes internal transfer');
    assert.equal(analysis.kpis.totalOutQty, 5, 'totalOutQty excludes internal transfer');
    const sumMonIn = analysis.monthlyTrajectory.reduce((s, m) => s + m.inQty, 0);
    assert.equal(sumMonIn, 20, 'monthlyTrajectory inQty not inflated by internal transfer');
    const wh2Entry = analysis.warehouseBreakdown.find((w) => w.warehouseId === ctx.wh2.id);
    assert.ok(wh2Entry && wh2Entry.inQty === 4, 'destination warehouse receives inter-warehouse inQty');
  });

  await t.test('7. INV-P1-08 & INV-P1-09: OperationTypeId card isolation & batched Reordering Rules', async () => {
    const customType = await api('POST', '/inventory/operation-types', {
      ...A(),
      body: { warehouseId: ctx.wh2.id, type: 'RECEIPT', name: `Urgent Receipts ${TAG}`, sequencePrefix: `URG${TAG}`.slice(0, 10), showOnDashboard: true },
    });
    ok(customType, 'custom operation type');
    ctx.opTypes.push(customType.data.id);

    const urgentOp = await api('POST', '/inventory/operations', {
      ...A(),
      body: { type: 'RECEIPT', warehouseId: ctx.wh2.id, operationTypeId: customType.data.id, destinationLocationId: ctx.wh2.stockLocationId, lines: [{ productId: ctx.pFifo, uomId: ctx.pcs, plannedQuantity: 1 }] },
    });
    ok(urgentOp, 'urgent receipt op');
    ctx.operations.push(urgentOp.data.id);
    assert.equal(urgentOp.data.operationTypeId, customType.data.id);
    assert.ok(urgentOp.data.documentNumber.startsWith(`URG${TAG}`.slice(0, 10)), 'uses custom sequence prefix');

    const overview = (await api('GET', '/inventory/overview', A())).data;
    const customCard = overview.operationCards.find((c) => c.operationTypeId === customType.data.id);
    const defaultWh2Receipts = overview.operationCards.find((c) => c.warehouseId === ctx.wh2.id && c.type === 'RECEIPT' && c.operationTypeId !== customType.data.id);
    assert.equal(customCard?.toProcessCount, 1, 'custom operation type card counts only its own operation');
    if (defaultWh2Receipts) {
      assert.equal(defaultWh2Receipts.toProcessCount, 0, 'default WH2 receipt card does not double-count custom operation');
    }

    // Batched Reordering Rules check
    const rule = await api('POST', '/inventory/reordering-rules', {
      ...A(),
      body: { productId: ctx.pFifo, locationId: ctx.wh2.stockLocationId, vendorId: ctx.vendor, minQuantity: 10, maxQuantity: 25, multipleQuantity: 5 },
    });
    ok(rule, 'reordering rule');
    ctx.rules.push(rule.data.id);

    const listRes = (await api('GET', `/inventory/reordering-rules?productId=${ctx.pFifo}`, A())).data;
    const found = listRes.items.find((r) => r.id === rule.data.id);
    assert.ok(found, 'batched findAll returns rule');
    // At WH2: onHand = 4 (from iwh), incoming = 1 (from urgentOp) -> forecasted = 5
    assert.equal(Number(found.currentOnHand), 4);
    assert.equal(Number(found.currentForecasted), 5);

    const suggRes = (await api('GET', '/inventory/replenishment', A())).data;
    const s = suggRes.find((x) => x.ruleId === rule.data.id);
    assert.ok(s, 'batched replenishment suggestion detected');
    assert.equal(Number(s.toOrderQuantity), 20, '25 max - 5 forecasted = 20');
  });
});
