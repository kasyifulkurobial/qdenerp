// Inventory Operation Types Kanban Overview E2E suite (Odoo 19 Parity: stock.picking.type)
//
// Runs against an API instance connected to an ISOLATED database:
//   DATABASE_URL=...nusa_erp_test PORT=4100 node dist/main.js
//   DATABASE_URL=...nusa_erp_test API_URL=http://127.0.0.1:4100/api/v1 node --test test/inventory-overview-kanban.e2e.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { PrismaClient } from '@prisma/client';

process.env.DATABASE_URL = 'postgresql://postgres:postgres@127.0.0.1:5432/nusa_erp_test?schema=public';
const BASE_URL = process.env.API_URL || 'http://127.0.0.1:4100/api/v1';
if (!/_test\b|_test\?/.test(process.env.DATABASE_URL || '')) {
  throw new Error(
    'inventory-overview-kanban.e2e.mjs refuses to run: DATABASE_URL must point to an isolated *_test database.',
  );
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
  return {
    status: res.status,
    data: type.includes('application/json') ? await res.json() : await res.text(),
  };
}

const ok = (r, msg) =>
  assert.ok(
    r.status >= 200 && r.status < 300,
    `${msg}: HTTP ${r.status} ${JSON.stringify(r.data)}`,
  );

test('Nusa ERP — Inventory Operation Types Kanban Overview (Odoo 19 Parity)', async (t) => {
  const ctx = {
    products: [],
    operations: [],
    contacts: [],
    locations: [],
  };

  t.after(async () => {
    if (ctx.operations.length > 0) {
      await prisma.stockValuationLayer.deleteMany({ where: { operationId: { in: ctx.operations } } });
      await prisma.stockMovement.deleteMany({ where: { operationId: { in: ctx.operations } } });
      await prisma.stockOperationLine.deleteMany({ where: { operationId: { in: ctx.operations } } });
      await prisma.stockOperation.deleteMany({ where: { id: { in: ctx.operations } } });
    }
    if (ctx.products.length > 0) {
      await prisma.stockValuationLayer.deleteMany({ where: { productId: { in: ctx.products } } });
      await prisma.stockMovement.deleteMany({ where: { productId: { in: ctx.products } } });
      await prisma.stockOperationLine.deleteMany({ where: { productId: { in: ctx.products } } });
      await prisma.product.deleteMany({ where: { id: { in: ctx.products } } });
    }
    if (ctx.contacts.length > 0) {
      await prisma.journalEntryLine.deleteMany({ where: { partnerId: { in: ctx.contacts } } });
      await prisma.contact.deleteMany({ where: { id: { in: ctx.contacts } } });
    }
    if (ctx.locations.length > 0) {
      await prisma.stockLocation.deleteMany({ where: { id: { in: ctx.locations } } });
    }
    await prisma.$disconnect();
  });

  // 1. Auth Setup
  let token;
  let user;
  await t.test('Auth & Company Setup', async () => {
    const login = await api('POST', '/auth/login', {
      body: { email: 'admin@nusa.erp', password: 'Admin123!' },
    });
    ok(login, 'Admin login');
    token = login.data.token;
    user = {
      tenantId: login.data.session.tenant.id,
      activeCompanyId: login.data.session.activeCompany.id,
    };
    assert.ok(token, 'Has JWT token');
    assert.ok(user.activeCompanyId, 'Has active company ID');
  });

  // 2. Lookups
  let baseUom;
  let warehouse;
  let internalLoc;
  let internalLoc2;
  let supplierLoc;
  let customerLoc;
  let testProduct;

  await t.test('Fetch Master Lookups', async () => {
    baseUom = await prisma.uom.findFirst({
      where: { tenantId: user.tenantId, symbol: 'pcs' },
    });
    if (!baseUom) {
      baseUom = await prisma.uom.findFirst({
        where: { tenantId: user.tenantId, isBaseUnit: true },
      });
    }
    assert.ok(baseUom, 'Base UoM found');

    // The default warehouse is the one of the first active receipt type (findFirst without an order follows the physical row order,
    // which any update of a warehouse row changes)
    const firstReceiptType = await prisma.operationTypeConfig.findFirstOrThrow({ where: { companyId: user.activeCompanyId, type: 'RECEIPT', isActive: true }, orderBy: { sequence: 'asc' } });
    warehouse = await prisma.warehouse.findUniqueOrThrow({ where: { id: firstReceiptType.warehouseId } });
    assert.ok(warehouse, 'Warehouse found');

    internalLoc = await prisma.stockLocation.findUniqueOrThrow({ where: { id: warehouse.stockLocationId } });
    assert.ok(internalLoc, 'Internal location found');

    supplierLoc = await prisma.stockLocation.findFirst({
      where: { companyId: user.activeCompanyId, type: 'SUPPLIER' },
    });
    assert.ok(supplierLoc, 'Supplier location found');

    customerLoc = await prisma.stockLocation.findFirst({
      where: { companyId: user.activeCompanyId, type: 'CUSTOMER' },
    });
    assert.ok(customerLoc, 'Customer location found');

    // Create a secondary internal location for transfer destination
    internalLoc2 = await prisma.stockLocation.create({
      data: {
        tenantId: user.tenantId,
        companyId: user.activeCompanyId,
        warehouseId: warehouse.id,
        name: `Secondary Rack ${TAG}`,
        code: `${warehouse.code}/RCK-${TAG}`,
        type: 'INTERNAL',
      },
    });
    ctx.locations.push(internalLoc2.id);

    // Create a product
    testProduct = await prisma.product.create({
      data: {
        tenantId: user.tenantId,
        companyId: user.activeCompanyId,
        name: `Kanban Overview Item ${TAG}`,
        internalReference: `KNB-${TAG}`,
        productType: 'GOODS',
        baseUomId: baseUom.id,
        salePrice: 25000,
        purchasePrice: 15000,
      },
    });
    ctx.products.push(testProduct.id);
  });

  // 3. Initial Overview Structure Test
  await t.test('GET /inventory/overview returns operationCards array with expected card metadata', async () => {
    const res = await api('GET', '/inventory/overview', { token });
    ok(res, 'Fetch inventory overview');

    assert.ok(Array.isArray(res.data.operationCards), 'operationCards must be an array');
    assert.ok(res.data.operationCards.length >= 4, 'Must have at least Receipts, Deliveries, Transfers, Adjustments');

    const receiptCard = res.data.operationCards.find((c) => c.type === 'RECEIPT');
    assert.ok(receiptCard, 'Has RECEIPT card');
    assert.equal(receiptCard.title, 'Receipts');
    assert.equal(receiptCard.actionLabel, 'To Receive');
    assert.ok(receiptCard.code.endsWith('/IN'));

    const deliveryCard = res.data.operationCards.find((c) => c.type === 'DELIVERY');
    assert.ok(deliveryCard, 'Has DELIVERY card');
    assert.equal(deliveryCard.title, 'Delivery Orders');
    assert.equal(deliveryCard.actionLabel, 'To Deliver');
    assert.ok(deliveryCard.code.endsWith('/OUT'));

    const transferCard = res.data.operationCards.find((c) => c.type === 'INTERNAL_TRANSFER');
    assert.ok(transferCard, 'Has INTERNAL_TRANSFER card');
    assert.equal(transferCard.title, 'Internal Transfers');
    assert.equal(transferCard.actionLabel, 'To Process');
    assert.ok(transferCard.code.endsWith('/INT'));

    const adjCard = res.data.operationCards.find((c) => c.type === 'ADJUSTMENT');
    assert.ok(adjCard, 'Has ADJUSTMENT card');
    assert.equal(adjCard.title, 'Inventory Adjustments');
    assert.equal(adjCard.code, 'INV/ADJ');
    assert.equal(adjCard.actionLabel, 'To Process');
  });

  // 4. Create Open Operations with specific states
  let draftReceiptId;
  let lateReceiptId;
  let readyDeliveryId;
  let backorderTransferId;

  await t.test('Create sample operations: Waiting, Late, Ready, Backorder', async () => {
    const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

    // 1. Waiting Receipt (DRAFT, scheduled tomorrow)
    const r1 = await api('POST', '/inventory/operations', {
      token,
      body: {
        type: 'RECEIPT',
        sourceLocationId: supplierLoc.id,
        destinationLocationId: internalLoc.id,
        scheduledDate: tomorrow,
        lines: [
          {
            productId: testProduct.id,
            uomId: baseUom.id,
            plannedQuantity: 10,
          },
        ],
      },
    });
    ok(r1, 'Create draft receipt');
    draftReceiptId = r1.data.id;
    ctx.operations.push(draftReceiptId);

    // 2. Late Receipt (DRAFT, scheduled yesterday)
    const r2 = await api('POST', '/inventory/operations', {
      token,
      body: {
        type: 'RECEIPT',
        sourceLocationId: supplierLoc.id,
        destinationLocationId: internalLoc.id,
        scheduledDate: yesterday,
        lines: [
          {
            productId: testProduct.id,
            uomId: baseUom.id,
            plannedQuantity: 5,
          },
        ],
      },
    });
    ok(r2, 'Create late receipt');
    lateReceiptId = r2.data.id;
    ctx.operations.push(lateReceiptId);

    // 3. Ready Delivery (READY status via status update)
    const r3 = await api('POST', '/inventory/operations', {
      token,
      body: {
        type: 'DELIVERY',
        sourceLocationId: internalLoc.id,
        destinationLocationId: customerLoc.id,
        lines: [
          {
            productId: testProduct.id,
            uomId: baseUom.id,
            plannedQuantity: 2,
          },
        ],
      },
    });
    ok(r3, 'Create delivery');
    readyDeliveryId = r3.data.id;
    ctx.operations.push(readyDeliveryId);

    // Mark delivery as READY
    await prisma.stockOperation.update({
      where: { id: readyDeliveryId },
      data: { status: 'READY' },
    });

    // 4. Backorder Transfer (simulate backorder by setting backorderOfId)
    const r4 = await api('POST', '/inventory/operations', {
      token,
      body: {
        type: 'INTERNAL_TRANSFER',
        sourceLocationId: internalLoc.id,
        destinationLocationId: internalLoc2.id,
        lines: [
          {
            productId: testProduct.id,
            uomId: baseUom.id,
            plannedQuantity: 3,
          },
        ],
      },
    });
    ok(r4, 'Create transfer');
    backorderTransferId = r4.data.id;
    ctx.operations.push(backorderTransferId);

    // Update backorderOfId via prisma directly to link backorder
    await prisma.stockOperation.update({
      where: { id: backorderTransferId },
      data: { backorderOfId: draftReceiptId },
    });
  });

  // 5. Verify Overview Counts Reflect Operations
  await t.test('GET /inventory/overview metrics accurately aggregate Waiting, Late, Ready, Backorders', async () => {
    const res = await api('GET', '/inventory/overview', { token });
    ok(res, 'Fetch overview');

    const receiptCard = res.data.operationCards.find(
      (c) => c.type === 'RECEIPT' && c.warehouseId === warehouse.id,
    );
    assert.ok(receiptCard, 'Found receipt card for warehouse');
    assert.ok(receiptCard.toProcessCount >= 2, `toProcessCount >= 2 (actual: ${receiptCard.toProcessCount})`);
    assert.ok(receiptCard.waitingCount >= 2, `waitingCount >= 2 (actual: ${receiptCard.waitingCount})`);
    assert.ok(receiptCard.lateCount >= 1, `lateCount >= 1 (actual: ${receiptCard.lateCount})`);
    assert.ok(Array.isArray(receiptCard.graph), 'receiptCard.graph is an array');
    assert.deepEqual(
      receiptCard.graph.map((p) => p.bucket),
      ['before', 'yesterday', 'today', 'day_1', 'day_2', 'after'],
      'graph has the 6 Odoo schedule buckets in order',
    );
    const yesterdayBucket = receiptCard.graph.find((p) => p.bucket === 'yesterday');
    const tomorrowBucket = receiptCard.graph.find((p) => p.bucket === 'day_1');
    assert.equal(yesterdayBucket.kind, 'past');
    assert.ok(yesterdayBucket.count >= 1, `yesterday bucket count >= 1 (actual: ${yesterdayBucket.count})`);
    assert.equal(tomorrowBucket.kind, 'future');
    assert.ok(tomorrowBucket.count >= 1, `day_1 bucket count >= 1 (actual: ${tomorrowBucket.count})`);

    const deliveryCard = res.data.operationCards.find(
      (c) => c.type === 'DELIVERY' && c.warehouseId === warehouse.id,
    );
    assert.ok(deliveryCard, 'Found delivery card for warehouse');
    assert.ok(deliveryCard.toProcessCount >= 1, `toProcessCount >= 1 (actual: ${deliveryCard.toProcessCount})`);
    assert.ok(deliveryCard.readyCount >= 1, `readyCount >= 1 (actual: ${deliveryCard.readyCount})`);

    const transferCard = res.data.operationCards.find(
      (c) => c.type === 'INTERNAL_TRANSFER' && c.warehouseId === warehouse.id,
    );
    assert.ok(transferCard, 'Found transfer card for warehouse');
    assert.ok(transferCard.toProcessCount >= 1, `toProcessCount >= 1 (actual: ${transferCard.toProcessCount})`);
    assert.ok(transferCard.backordersCount >= 1, `backordersCount >= 1 (actual: ${transferCard.backordersCount})`);
  });

  // 6. Verify Operations List Filtering (warehouseId, late, backorders)
  await t.test('GET /inventory/operations supports query filtering for late, backorders, and warehouseId', async () => {
    // 1. Late filter
    // Every page: earlier runs leave their own late receipts open, so the one made here may not be on page 1
    const lateIds = [];
    for (let page = 1; ; page++) {
      const lateRes = await api('GET', `/inventory/operations?late=true&type=RECEIPT&limit=50&page=${page}`, { token });
      ok(lateRes, 'Fetch late receipts');
      lateIds.push(...lateRes.data.items.map((o) => o.id));
      if (page >= lateRes.data.totalPages) break;
    }
    assert.ok(lateIds.includes(lateReceiptId), 'Late query includes lateReceiptId');
    assert.ok(!lateIds.includes(draftReceiptId), 'Late query does not include future draftReceiptId');

    // 2. Backorders filter
    const boRes = await api('GET', `/inventory/operations?backorders=true&type=INTERNAL_TRANSFER`, { token });
    ok(boRes, 'Fetch backordered transfers');
    const boIds = boRes.data.items.map((o) => o.id);
    assert.ok(boIds.includes(backorderTransferId), 'Backorders query includes backorderTransferId');

    // 3. Warehouse filter
    const whRes = await api('GET', `/inventory/operations?warehouseId=${warehouse.id}`, { token });
    ok(whRes, 'Fetch operations by warehouse');
    assert.ok(whRes.data.items.length >= 3, 'Warehouse query returns operations for this warehouse');

    // 4. Schedule bucket filter (from clicking a bar in the dashboard graph)
    // Every page, for the same reason as the late filter above
    const idsOf = async (query) => {
      const ids = [];
      for (let page = 1; ; page++) {
        const r = await api('GET', `/inventory/operations?${query}&limit=50&page=${page}`, { token });
        ok(r, `Fetch ${query}`);
        ids.push(...r.data.items.map((o) => o.id));
        if (page >= r.data.totalPages) return ids;
      }
    };
    const yestIds = await idsOf('type=RECEIPT&scheduleBucket=yesterday');
    assert.ok(yestIds.includes(lateReceiptId), 'yesterday bucket includes lateReceiptId');
    assert.ok(!yestIds.includes(draftReceiptId), 'yesterday bucket excludes tomorrow draftReceiptId');

    const tmrwIds = await idsOf('type=RECEIPT&scheduleBucket=day_1');
    assert.ok(tmrwIds.includes(draftReceiptId), 'day_1 bucket includes tomorrow draftReceiptId');
    assert.ok(!tmrwIds.includes(lateReceiptId), 'day_1 bucket excludes yesterday lateReceiptId');
  });
});

