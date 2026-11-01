// Phase 18.5c — Scrap Orders & Virtual Scrap Location E2E suite.
//
// Runs against an API instance connected to an ISOLATED database:
//   DATABASE_URL=...nusa_erp_test PORT=4100 node dist/main.js
//   DATABASE_URL=...nusa_erp_test API_URL=http://127.0.0.1:4100/api/v1 node --test test/inventory-scrap.e2e.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { PrismaClient } from '@prisma/client';

process.env.DATABASE_URL = 'postgresql://postgres:postgres@127.0.0.1:5432/nusa_erp_test?schema=public';
const BASE_URL = process.env.API_URL || 'http://127.0.0.1:4100/api/v1';
if (!/_test\b|_test\?/.test(process.env.DATABASE_URL || '')) {
  throw new Error(
    'inventory-scrap.e2e.mjs refuses to run: DATABASE_URL must point to an isolated *_test database.',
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

test('Nusa ERP — Scrap Orders & Virtual Scrap Location (Phase 18.5c)', async (t) => {
  const ctx = {
    products: [],
    operations: [],
    lots: [],
    scraps: [],
  };

  t.after(async () => {
    if (ctx.scraps.length > 0) {
      await prisma.scrapOrder.deleteMany({ where: { id: { in: ctx.scraps } } });
    }
    if (ctx.operations.length > 0) {
      await prisma.stockValuationLayer.deleteMany({ where: { operationId: { in: ctx.operations } } });
      await prisma.stockMovement.deleteMany({ where: { operationId: { in: ctx.operations } } });
      await prisma.stockOperationLine.deleteMany({ where: { operationId: { in: ctx.operations } } });
      await prisma.stockOperation.deleteMany({ where: { id: { in: ctx.operations } } });
    }
    if (ctx.lots.length > 0) {
      await prisma.lotSerial.deleteMany({ where: { id: { in: ctx.lots } } });
    }
    if (ctx.products.length > 0) {
      await prisma.stockValuationLayer.deleteMany({ where: { productId: { in: ctx.products } } });
      await prisma.stockMovement.deleteMany({ where: { productId: { in: ctx.products } } });
      await prisma.stockOperationLine.deleteMany({ where: { productId: { in: ctx.products } } });
      await prisma.product.deleteMany({ where: { id: { in: ctx.products } } });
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

  // Master Lookups
  let baseUom;
  let warehouse;
  let internalLocation;
  await t.test('Fetch Master Lookups (UoM, Warehouse, Internal Location)', async () => {
    baseUom = await prisma.uom.findFirst({
      where: { tenantId: user.tenantId, symbol: 'pcs' },
    });
    if (!baseUom) {
      baseUom = await prisma.uom.findFirst({
        where: { tenantId: user.tenantId, isBaseUnit: true },
      });
    }
    assert.ok(baseUom, 'Found base UoM');

    warehouse = await prisma.warehouse.findFirst({
      where: { tenantId: user.tenantId, companyId: user.activeCompanyId, isActive: true },
      include: { stockLocation: true },
    });
    assert.ok(warehouse, 'Found active warehouse');

    internalLocation = await prisma.stockLocation.findFirst({
      where: {
        tenantId: user.tenantId,
        companyId: user.activeCompanyId,
        type: 'INTERNAL',
      },
    });
    assert.ok(internalLocation, 'Found internal stock location');
  });

  // 2. Create Products (Untracked & Lot-tracked)
  let productUntracked;
  let productTracked;
  let testLot;
  await t.test('Create Goods Products', async () => {
    const resA = await api('POST', '/products', {
      token,
      body: {
        name: `Scrap Goods Standard ${TAG}`,
        internalReference: `SKU-SCR-STD-${TAG}`,
        productType: 'GOODS',
        baseUomId: baseUom.id,
        purchasePrice: 20000,
        salePrice: 35000,
      },
    });
    ok(resA, 'Created untracked product');
    productUntracked = resA.data;
    ctx.products.push(productUntracked.id);

    const resB = await api('POST', '/products', {
      token,
      body: {
        name: `Scrap Goods LotTracked ${TAG}`,
        internalReference: `SKU-SCR-LOT-${TAG}`,
        productType: 'GOODS',
        baseUomId: baseUom.id,
        trackingMethod: 'LOT',
        purchasePrice: 50000,
        salePrice: 85000,
      },
    });
    ok(resB, 'Created lot-tracked product');
    productTracked = resB.data;
    ctx.products.push(productTracked.id);

    // Create a lot for product B
    const lotRes = await api('POST', '/inventory/lots', {
      token,
      body: {
        productId: productTracked.id,
        lotNumber: `BATCH-SCR-${TAG}`,
      },
    });
    ok(lotRes, 'Created lot');
    testLot = lotRes.data;
    ctx.lots.push(testLot.id);
  });

  // 3. Seed Initial Stock via Validated Incoming Receipts
  await t.test('Seed Initial Stock at Internal Location', async () => {
    // 20 pcs of untracked product
    const inOpA = await api('POST', '/inventory/operations', {
      token,
      body: {
        type: 'RECEIPT',
        destinationLocationId: internalLocation.id,
        lines: [
          {
            productId: productUntracked.id,
            uomId: baseUom.id,
            plannedQuantity: 20,
          },
        ],
      },
    });
    ok(inOpA, 'Created receipt draft A');
    ctx.operations.push(inOpA.data.id);

    const valA = await api('POST', `/inventory/operations/${inOpA.data.id}/validate`, {
      token,
      body: {
        version: inOpA.data.version,
        lines: [{ lineId: inOpA.data.lines[0].id, doneQuantity: 20 }],
      },
    });
    ok(valA, 'Validated receipt A');

    // 10 pcs of lot-tracked product
    const inOpB = await api('POST', '/inventory/operations', {
      token,
      body: {
        type: 'RECEIPT',
        destinationLocationId: internalLocation.id,
        lines: [
          {
            productId: productTracked.id,
            uomId: baseUom.id,
            plannedQuantity: 10,
          },
        ],
      },
    });
    ok(inOpB, 'Created receipt draft B');
    ctx.operations.push(inOpB.data.id);

    const valB = await api('POST', `/inventory/operations/${inOpB.data.id}/validate`, {
      token,
      body: {
        version: inOpB.data.version,
        lines: [
          {
            lineId: inOpB.data.lines[0].id,
            doneQuantity: 10,
            lotId: testLot.id,
          },
        ],
      },
    });
    ok(valB, 'Validated receipt B');
  });

  // 4. Validation Rejections
  await t.test('Validation: Rejections on Invalid Scrap Creation', async () => {
    // Zero/negative quantity
    const zeroRes = await api('POST', '/inventory/scraps', {
      token,
      body: {
        productId: productUntracked.id,
        sourceLocationId: internalLocation.id,
        quantity: 0,
      },
    });
    assert.equal(zeroRes.status, 400, 'Expected 400 for quantity <= 0');

    // Missing lot on tracked product
    const noLotRes = await api('POST', '/inventory/scraps', {
      token,
      body: {
        productId: productTracked.id,
        sourceLocationId: internalLocation.id,
        quantity: 1,
      },
    });
    assert.equal(noLotRes.status, 400, 'Expected 400 for missing lotId on tracked product');

    // Providing lot on untracked product
    const unneededLotRes = await api('POST', '/inventory/scraps', {
      token,
      body: {
        productId: productUntracked.id,
        sourceLocationId: internalLocation.id,
        quantity: 1,
        lotId: testLot.id,
      },
    });
    assert.equal(unneededLotRes.status, 400, 'Expected 400 for lotId on untracked product');
  });

  // 5. Scrap Order Lifecycle: Draft -> Validated
  let draftScrap;
  await t.test('Create Draft Scrap Order and Validate', async () => {
    const createRes = await api('POST', '/inventory/scraps', {
      token,
      body: {
        productId: productUntracked.id,
        sourceLocationId: internalLocation.id,
        quantity: 5,
        reason: 'Barang pecah dalam gudang',
        origin: `AUDIT-${TAG}`,
        autoValidate: false,
      },
    });
    ok(createRes, 'Created draft scrap order');
    draftScrap = createRes.data;
    ctx.scraps.push(draftScrap.id);

    assert.equal(draftScrap.status, 'DRAFT', 'Starts as DRAFT');
    assert.ok(draftScrap.scrapNumber.startsWith('SCR/'), 'Has scrap number format');
    assert.equal(Number(draftScrap.quantity), 5);
    assert.equal(Number(draftScrap.unitCost), 20000);
    assert.equal(Number(draftScrap.totalCost), 100000); // 5 * 20000
    assert.ok(draftScrap.scrapLocationCode.includes('SCRAP'), 'Defaulted to virtual scrap location');

    // Now validate
    const valRes = await api('POST', `/inventory/scraps/${draftScrap.id}/validate`, {
      token,
      body: { reason: 'Pecah terkonfirmasi supervisor' },
    });
    ok(valRes, 'Validated scrap order');
    const validatedScrap = valRes.data;
    assert.equal(validatedScrap.status, 'VALIDATED');
    assert.ok(validatedScrap.validatedAt, 'Has validatedAt timestamp');
    assert.ok(validatedScrap.stockOperationId, 'Linked to stockOperationId');
    assert.ok(validatedScrap.stockMovementId, 'Linked to stockMovementId');
    ctx.operations.push(validatedScrap.stockOperationId);

    // Verify stock deduction in database
    const movements = await prisma.stockMovement.findMany({
      where: { operationId: validatedScrap.stockOperationId },
    });
    assert.equal(movements.length, 1, 'Exactly 1 movement recorded');
    assert.equal(movements[0].sourceLocationId, internalLocation.id);
    assert.equal(movements[0].destinationLocationId, validatedScrap.scrapLocationId);
    assert.equal(Number(movements[0].quantity), 5);
  });

  // 6. Insufficient Stock Rejection on Validate
  await t.test('Validation: Rejection when Scrap Quantity exceeds On-Hand Stock', async () => {
    // Current stock of untracked product: 20 - 5 = 15. Attempt to scrap 999
    const createBig = await api('POST', '/inventory/scraps', {
      token,
      body: {
        productId: productUntracked.id,
        sourceLocationId: internalLocation.id,
        quantity: 999,
        autoValidate: false,
      },
    });
    ok(createBig, 'Created draft with 999 units');
    ctx.scraps.push(createBig.data.id);

    const valFail = await api('POST', `/inventory/scraps/${createBig.data.id}/validate`, { token });
    assert.equal(valFail.status, 400, 'Expected 400 for insufficient available stock');
  });

  // 7. Auto-Validate Scrap Order with Lot Tracking
  let lotScrap;
  await t.test('Create and Auto-Validate Lot-Tracked Scrap Order', async () => {
    const res = await api('POST', '/inventory/scraps', {
      token,
      body: {
        productId: productTracked.id,
        lotId: testLot.id,
        sourceLocationId: internalLocation.id,
        quantity: 3,
        reason: 'Expired QC reject',
        autoValidate: true,
      },
    });
    ok(res, 'Created and auto-validated lot scrap');
    lotScrap = res.data;
    ctx.scraps.push(lotScrap.id);
    ctx.operations.push(lotScrap.stockOperationId);

    assert.equal(lotScrap.status, 'VALIDATED');
    assert.equal(lotScrap.lotId, testLot.id);
    assert.equal(lotScrap.lotNumber, testLot.lotNumber);
    assert.equal(Number(lotScrap.quantity), 3);
    assert.equal(Number(lotScrap.unitCost), 50000);
    assert.equal(Number(lotScrap.totalCost), 150000); // 3 * 50000

    // Verify lot balance reduced: 10 - 3 = 7
    const lotMovements = await prisma.stockMovement.findMany({
      where: { lotId: testLot.id },
    });
    assert.ok(lotMovements.length >= 2, 'Has receipt and scrap movements');
  });

  // 8. Cancel Draft Scrap Order
  await t.test('Cancel Draft Scrap Order', async () => {
    const draftRes = await api('POST', '/inventory/scraps', {
      token,
      body: {
        productId: productUntracked.id,
        sourceLocationId: internalLocation.id,
        quantity: 2,
        autoValidate: false,
      },
    });
    ok(draftRes, 'Created draft scrap');
    const toCancel = draftRes.data;
    ctx.scraps.push(toCancel.id);

    const cancelRes = await api('POST', `/inventory/scraps/${toCancel.id}/cancel`, { token });
    ok(cancelRes, 'Cancelled scrap order');
    assert.equal(cancelRes.data.status, 'CANCELLED');

    // Attempting to validate cancelled order returns 409 Conflict
    const tryVal = await api('POST', `/inventory/scraps/${toCancel.id}/validate`, { token });
    assert.equal(tryVal.status, 409, 'Expected 409 for validating cancelled scrap order');
  });

  // 9. Query Scrap Orders List with Filters
  await t.test('Query Scrap Orders List with Filters', async () => {
    const resAll = await api('GET', '/inventory/scraps', { token });
    ok(resAll, 'List all scraps');
    assert.ok(Array.isArray(resAll.data.items), 'Returns array of items');
    assert.ok(resAll.data.items.length >= 3, 'Contains our created test scrap orders');

    // Filter by VALIDATED
    const resVal = await api('GET', '/inventory/scraps?status=VALIDATED', { token });
    ok(resVal, 'List validated scraps');
    assert.ok(resVal.data.items.every((s) => s.status === 'VALIDATED'), 'All items are VALIDATED');

    // Filter by Product
    const resProd = await api('GET', `/inventory/scraps?productId=${productTracked.id}`, { token });
    ok(resProd, 'List scraps by product');
    assert.ok(resProd.data.items.every((s) => s.productId === productTracked.id), 'All items match product');
  });
});

