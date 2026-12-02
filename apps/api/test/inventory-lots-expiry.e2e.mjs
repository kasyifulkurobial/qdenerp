// Phase 18.5a — Lots & Serial Numbers with Expiration & Traceability E2E suite.
//
// Runs against an API instance connected to an ISOLATED database:
//   DATABASE_URL=...nusa_erp_test PORT=4100 node dist/main.js
//   DATABASE_URL=...nusa_erp_test API_URL=http://127.0.0.1:4100/api/v1 node --test test/inventory-lots-expiry.e2e.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { PrismaClient } from '@prisma/client';

process.env.DATABASE_URL = 'postgresql://postgres:postgres@127.0.0.1:5432/nusa_erp_test?schema=public';
const BASE_URL = process.env.API_URL || 'http://127.0.0.1:4100/api/v1';
if (!/_test\b|_test\?/.test(process.env.DATABASE_URL || '')) {
  throw new Error(
    'inventory-lots-expiry.e2e.mjs refuses to run: DATABASE_URL must point to an isolated *_test database.',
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

test('Nusa ERP — Lots & Serial Numbers with Expiration & Traceability (Phase 18.5a)', async (t) => {
  const ctx = {
    contacts: [],
    products: [],
    operations: [],
    lots: [],
  };

  t.after(async () => {
    await prisma.stockValuationLayer.deleteMany({ where: { productId: { in: ctx.products } } });
    await prisma.stockMovement.deleteMany({ where: { productId: { in: ctx.products } } });
    await prisma.stockReservation.deleteMany({ where: { productId: { in: ctx.products } } });
    await prisma.stockOperationLine.deleteMany({ where: { productId: { in: ctx.products } } });
    await prisma.stockOperation.deleteMany({ where: { id: { in: ctx.operations } } });
    await prisma.lotSerial.deleteMany({ where: { productId: { in: ctx.products } } });
    await prisma.product.deleteMany({ where: { id: { in: ctx.products } } });
    await prisma.contact.deleteMany({ where: { id: { in: ctx.contacts } } });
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

  // Base UoM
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
        warehouseId: warehouse.id,
      },
    });
    assert.ok(internalLocation, 'Found internal stock location');
  });

  // 2. Create Tracked Products
  let productLotTracked;
  let productSerialTracked;
  let productUntracked;

  await t.test('Create Tracked & Untracked Products', async () => {
    // Product A: Lot tracked with expiry
    const resA = await api('POST', '/products', {
      token,
      body: {
        name: `Pharma Lot Product ${TAG}`,
        internalReference: `LOT-PRD-${TAG}`,
        productType: 'GOODS',
        baseUomId: baseUom.id,
        trackingMethod: 'LOT',
        useExpirationDate: true,
        expirationTimeDays: 60,
        useTimeDays: 45,
        removalTimeDays: 55,
        alertTimeDays: 15,
        salePrice: 50000,
        purchasePrice: 30000,
      },
    });
    ok(resA, 'Create lot tracked product');
    productLotTracked = resA.data;
    ctx.products.push(productLotTracked.id);
    assert.equal(productLotTracked.trackingMethod, 'LOT');
    assert.equal(productLotTracked.useExpirationDate, true);
    assert.equal(productLotTracked.expirationTimeDays, 60);

    // Product B: Serial tracked
    const resB = await api('POST', '/products', {
      token,
      body: {
        name: `Electronics Serial Product ${TAG}`,
        internalReference: `SER-PRD-${TAG}`,
        productType: 'GOODS',
        baseUomId: baseUom.id,
        trackingMethod: 'SERIAL',
        salePrice: 1200000,
        purchasePrice: 800000,
      },
    });
    ok(resB, 'Create serial tracked product');
    productSerialTracked = resB.data;
    ctx.products.push(productSerialTracked.id);
    assert.equal(productSerialTracked.trackingMethod, 'SERIAL');

    // Product C: Untracked
    const resC = await api('POST', '/products', {
      token,
      body: {
        name: `Regular Untracked Product ${TAG}`,
        internalReference: `REG-PRD-${TAG}`,
        productType: 'GOODS',
        baseUomId: baseUom.id,
        trackingMethod: 'NONE',
        salePrice: 20000,
        purchasePrice: 10000,
      },
    });
    ok(resC, 'Create untracked product');
    productUntracked = resC.data;
    ctx.products.push(productUntracked.id);
    assert.equal(productUntracked.trackingMethod, 'NONE');
  });

  // 3. Manual Lot Creation & Validation
  let manualLot;
  await t.test('Manual Lot Registration (/inventory/lots)', async () => {
    // Success creation
    const expDate = new Date(Date.now() + 90 * 86400000).toISOString();
    const res = await api('POST', '/inventory/lots', {
      token,
      body: {
        productId: productLotTracked.id,
        lotNumber: `LOT-MANUAL-${TAG}`,
        expirationDate: expDate,
        notes: 'Initial test lot',
      },
    });
    ok(res, 'Create manual lot');
    manualLot = res.data;
    ctx.lots.push(manualLot.id);
    assert.equal(manualLot.lotNumber, `LOT-MANUAL-${TAG}`);
    assert.equal(manualLot.expirationStatus, 'GOOD');
    assert.equal(manualLot.onHandQuantity, '0');

    // Duplicate rejection
    const dupRes = await api('POST', '/inventory/lots', {
      token,
      body: {
        productId: productLotTracked.id,
        lotNumber: `LOT-MANUAL-${TAG}`,
      },
    });
    assert.equal(dupRes.status, 409, 'Duplicate lot number returns 409 Conflict');

    // Rejection on untracked product
    const untrackedRes = await api('POST', '/inventory/lots', {
      token,
      body: {
        productId: productUntracked.id,
        lotNumber: `LOT-FAIL-${TAG}`,
      },
    });
    assert.equal(untrackedRes.status, 400, 'Untracked product cannot have lots');
  });

  // 4. Incoming Receipt with Auto-Lot Creation & Expiration Calculation
  let receiptOp;
  const autoLotNumber = `LOT-AUTO-${TAG}`;
  await t.test('Incoming Receipt with Auto-Lot Creation & Expiration Dates', async () => {
    const createRes = await api('POST', '/inventory/operations', {
      token,
      body: {
        type: 'RECEIPT',
        destinationLocationId: internalLocation.id,
        lines: [
          {
            productId: productLotTracked.id,
            uomId: baseUom.id,
            plannedQuantity: 10,
          },
        ],
      },
    });
    ok(createRes, 'Create receipt draft');
    receiptOp = createRes.data;
    ctx.operations.push(receiptOp.id);

    // Validate receipt specifying lotNumber
    const validateRes = await api('POST', `/inventory/operations/${receiptOp.id}/validate`, {
      token,
      body: {
        version: receiptOp.version,
        lines: [
          {
            lineId: receiptOp.lines[0].id,
            doneQuantity: 10,
            lotNumber: autoLotNumber,
          },
        ],
      },
    });
    ok(validateRes, 'Validate receipt with auto-lot creation');

    // Verify auto-created lot in database
    const createdLot = await prisma.lotSerial.findUnique({
      where: {
        companyId_productId_lotNumber: {
          companyId: user.activeCompanyId,
          productId: productLotTracked.id,
          lotNumber: autoLotNumber,
        },
      },
    });
    assert.ok(createdLot, 'Auto-created lot exists in db');
    ctx.lots.push(createdLot.id);

    // Verify shelf-life computed dates: ~60 days for expiration, ~15 days for alert
    assert.ok(createdLot.expirationDate, 'Has computed expiration date');
    assert.ok(createdLot.alertDate, 'Has computed alert date');
    assert.ok(createdLot.useDate, 'Has computed best-before date');
    assert.ok(createdLot.removalDate, 'Has computed removal date');

    const expTime = new Date(createdLot.expirationDate).getTime();
    const approxExp = Date.now() + 60 * 86400000;
    assert.ok(Math.abs(expTime - approxExp) < 120000, 'Expiration date matches expirationTimeDays');

    // Verify movements and line have lotId
    const lineAfter = await prisma.stockOperationLine.findUnique({
      where: { id: receiptOp.lines[0].id },
    });
    assert.equal(lineAfter.lotId, createdLot.id);
    assert.equal(lineAfter.lotNumberSnapshot, autoLotNumber);

    const movement = await prisma.stockMovement.findUnique({
      where: { operationLineId: receiptOp.lines[0].id },
    });
    assert.equal(movement.lotId, createdLot.id);
    assert.equal(movement.lotNumberSnapshot, autoLotNumber);

    // Verify lot details endpoint reports on-hand balance
    const lotRes = await api('GET', `/inventory/lots/${createdLot.id}`, { token });
    ok(lotRes, 'Get lot detail');
    assert.equal(lotRes.data.onHandQuantity, '10');
    assert.equal(lotRes.data.expirationStatus, 'GOOD');
    assert.equal(lotRes.data.locations.length, 1);
    assert.equal(lotRes.data.locations[0].quantity, '10');
  });

  // 5. Serial Tracking Enforcement
  await t.test('Serial Tracking Enforcement (doneQuantity === 1 rule)', async () => {
    const serialRes = await api('POST', '/inventory/operations', {
      token,
      body: {
        type: 'RECEIPT',
        destinationLocationId: internalLocation.id,
        lines: [
          {
            productId: productSerialTracked.id,
            uomId: baseUom.id,
            plannedQuantity: 2,
          },
        ],
      },
    });
    ok(serialRes, 'Create serial receipt draft');
    const op = serialRes.data;
    ctx.operations.push(op.id);

    // Trying doneQuantity: 2 on serial tracked product should fail
    const failValidate = await api('POST', `/inventory/operations/${op.id}/validate`, {
      token,
      body: {
        version: op.version,
        lines: [
          {
            lineId: op.lines[0].id,
            doneQuantity: 2,
            lotNumber: `SN-INVALID-${TAG}`,
          },
        ],
      },
    });
    assert.equal(failValidate.status, 400, 'Serial product rejects doneQuantity > 1');

    // Validating with doneQuantity: 1 succeeds
    const okValidate = await api('POST', `/inventory/operations/${op.id}/validate`, {
      token,
      body: {
        version: op.version,
        lines: [
          {
            lineId: op.lines[0].id,
            doneQuantity: 1,
            lotNumber: `SN-001-${TAG}`,
          },
        ],
        createBackorder: false,
      },
    });
    ok(okValidate, 'Validating 1 unit of serial product succeeds');
  });

  await t.test('Z20. One serial is one base unit: a larger unit or the same serial on two lines is refused', async () => {
    // a dozen is twelve base units: it cannot sit on one serial number
    let dozen = await prisma.uom.findFirst({ where: { tenantId: user.tenantId, categoryId: baseUom.categoryId, symbol: 'dz-z20' } });
    if (!dozen) dozen = await prisma.uom.create({ data: { tenantId: user.tenantId, categoryId: baseUom.categoryId, name: 'Lusin uji Z20', symbol: 'dz-z20', conversionFactor: 12, roundingPrecision: 1 } });
    const bigUnit = await api('POST', '/inventory/operations', { token, body: { type: 'RECEIPT', destinationLocationId: internalLocation.id, lines: [{ productId: productSerialTracked.id, uomId: dozen.id, plannedQuantity: 1 }] } });
    ok(bigUnit, 'receipt of one dozen');
    ctx.operations.push(bigUnit.data.id);
    const refusedDozen = await api('POST', `/inventory/operations/${bigUnit.data.id}/validate`, { token, body: { version: bigUnit.data.version, lines: [{ lineId: bigUnit.data.lines[0].id, doneQuantity: 1, lotNumber: `SN-DZ-${TAG}` }], createBackorder: false } });
    assert.equal(refusedDozen.status, 400, `a dozen on one serial: ${JSON.stringify(refusedDozen.data)}`);

    // the same serial on two lines of one receipt
    const twice = await api('POST', '/inventory/operations', { token, body: { type: 'RECEIPT', destinationLocationId: internalLocation.id, lines: [{ productId: productSerialTracked.id, uomId: baseUom.id, plannedQuantity: 1 }, { productId: productSerialTracked.id, uomId: baseUom.id, plannedQuantity: 1 }] } });
    ok(twice, 'receipt with two lines');
    ctx.operations.push(twice.data.id);
    const dup = `SN-DUP-${TAG}`;
    const refusedTwice = await api('POST', `/inventory/operations/${twice.data.id}/validate`, {
      token,
      body: { version: twice.data.version, lines: twice.data.lines.map((l) => ({ lineId: l.id, doneQuantity: 1, lotNumber: dup })), createBackorder: false },
    });
    assert.equal(refusedTwice.status, 400, `the same serial twice: ${JSON.stringify(refusedTwice.data)}`);
    assert.match(JSON.stringify(refusedTwice.data), /more than once/);
    assert.equal(await prisma.lotSerial.count({ where: { tenantId: user.tenantId, lotNumber: dup } }), 0, 'nothing was created');
  });

  // 6. Outgoing Moves (Delivery) & Lot Stock Validation
  let deliveryOp;
  await t.test('Outgoing Delivery with Lot Balance Check', async () => {
    const createDelivery = await api('POST', '/inventory/operations', {
      token,
      body: {
        type: 'DELIVERY',
        sourceLocationId: internalLocation.id,
        lines: [
          {
            productId: productLotTracked.id,
            uomId: baseUom.id,
            plannedQuantity: 4,
          },
        ],
      },
    });
    ok(createDelivery, 'Create delivery draft');
    deliveryOp = createDelivery.data;
    ctx.operations.push(deliveryOp.id);

    // 1. Deliver non-existent lot -> fails
    const failNonExistent = await api('POST', `/inventory/operations/${deliveryOp.id}/validate`, {
      token,
      body: {
        version: deliveryOp.version,
        lines: [
          {
            lineId: deliveryOp.lines[0].id,
            doneQuantity: 4,
            lotNumber: `NON-EXISTENT-LOT-${TAG}`,
          },
        ],
      },
    });
    assert.equal(failNonExistent.status, 400, 'Non-existent lot on delivery rejected');

    // 2. Deliver more than on-hand of autoLotNumber (available is 10, try 15) -> fails
    const failOverstock = await api('POST', `/inventory/operations/${deliveryOp.id}/validate`, {
      token,
      body: {
        version: deliveryOp.version,
        lines: [
          {
            lineId: deliveryOp.lines[0].id,
            doneQuantity: 15,
            lotNumber: autoLotNumber,
          },
        ],
      },
    });
    assert.equal(failOverstock.status, 400, 'Delivery exceeding lot on-hand rejected');

    // 3. Deliver 4 units of autoLotNumber -> succeeds
    const okDelivery = await api('POST', `/inventory/operations/${deliveryOp.id}/validate`, {
      token,
      body: {
        version: deliveryOp.version,
        lines: [
          {
            lineId: deliveryOp.lines[0].id,
            doneQuantity: 4,
            lotNumber: autoLotNumber,
          },
        ],
      },
    });
    ok(okDelivery, 'Delivery with valid lot quantity succeeds');

    // Check on-hand balance is now 6
    const lotRecord = await prisma.lotSerial.findFirst({
      where: { companyId: user.activeCompanyId, lotNumber: autoLotNumber },
    });
    const lotDetail = await api('GET', `/inventory/lots/${lotRecord.id}`, { token });
    ok(lotDetail, 'Get lot detail after delivery');
    assert.equal(lotDetail.data.onHandQuantity, '6', 'On hand reduced from 10 to 6');
  });

  // 7. Traceability Ledger Report
  await t.test('Lot Traceability Ledger Report (/inventory/lots/:id/traceability)', async () => {
    const lotRecord = await prisma.lotSerial.findFirst({
      where: { companyId: user.activeCompanyId, lotNumber: autoLotNumber },
    });
    const traceRes = await api('GET', `/inventory/lots/${lotRecord.id}/traceability`, { token });
    ok(traceRes, 'Fetch traceability ledger');

    const trace = traceRes.data;
    assert.equal(trace.lot.lotNumber, autoLotNumber);
    assert.equal(trace.movements.length, 2, 'Has receipt and delivery movements');

    const [receiptMove, deliveryMove] = trace.movements;
    assert.equal(receiptMove.operationType, 'RECEIPT');
    assert.equal(receiptMove.quantity, '10');

    assert.equal(deliveryMove.operationType, 'DELIVERY');
    assert.equal(deliveryMove.quantity, '4');
  });

  // 8. Lots List & Expiration Filtering
  await t.test('Lots List & Expiration Filtering (/inventory/lots)', async () => {
    // Create an expired lot in db
    const expiredLot = await prisma.lotSerial.create({
      data: {
        tenantId: user.tenantId,
        companyId: user.activeCompanyId,
        productId: productLotTracked.id,
        lotNumber: `EXPIRED-${TAG}`,
        expirationDate: new Date(Date.now() - 5 * 86400000), // 5 days ago
      },
    });
    ctx.lots.push(expiredLot.id);

    const listRes = await api('GET', `/inventory/lots?search=${TAG}`, { token });
    ok(listRes, 'Query lots by search tag');
    assert.ok(listRes.data.items.length >= 2, 'Found at least 2 tagged lots');

    const filterExpired = await api('GET', `/inventory/lots?search=${TAG}&expirationStatus=EXPIRED`, { token });
    ok(filterExpired, 'Query expired lots');
    assert.equal(filterExpired.data.items.length, 1);
    assert.equal(filterExpired.data.items[0].lotNumber, `EXPIRED-${TAG}`);
    assert.equal(filterExpired.data.items[0].expirationStatus, 'EXPIRED');

    const filterGood = await api('GET', `/inventory/lots?search=${TAG}&expirationStatus=GOOD`, { token });
    ok(filterGood, 'Query good lots');
    assert.ok(filterGood.data.items.some((i) => i.lotNumber === autoLotNumber));
  });
});
