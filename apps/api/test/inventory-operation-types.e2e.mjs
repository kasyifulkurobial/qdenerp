// Inventory Operation Types Configuration E2E suite (Odoo 19 Parity: stock.picking.type)
//
// Runs against an API instance connected to an ISOLATED database:
//   DATABASE_URL=...nusa_erp_test PORT=4100 node dist/main.js
//   DATABASE_URL=...nusa_erp_test API_URL=http://127.0.0.1:4100/api/v1 node --test test/inventory-operation-types.e2e.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { PrismaClient } from '@prisma/client';

process.env.DATABASE_URL = 'postgresql://postgres:postgres@127.0.0.1:5432/nusa_erp_test?schema=public';
const BASE_URL = process.env.API_URL || 'http://127.0.0.1:4100/api/v1';
if (!/_test\b|_test\?/.test(process.env.DATABASE_URL || '')) {
  throw new Error(
    'inventory-operation-types.e2e.mjs refuses to run: DATABASE_URL must point to an isolated *_test database.',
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

test('Nusa ERP — Inventory Operation Types Configuration (Odoo 19 Parity)', async (t) => {
  const ctx = {
    products: [],
    operations: [],
    operationTypes: [],
    locations: [],
  };

  t.after(async () => {
    if (ctx.operations.length > 0) {
      await prisma.stockValuationLayer.deleteMany({ where: { operationId: { in: ctx.operations } } });
      await prisma.stockMovement.deleteMany({ where: { operationId: { in: ctx.operations } } });
      await prisma.stockOperationLine.deleteMany({ where: { operationId: { in: ctx.operations } } });
      await prisma.stockOperation.deleteMany({ where: { id: { in: ctx.operations } } });
    }
    if (ctx.operationTypes.length > 0) {
      await prisma.operationTypeConfig.deleteMany({ where: { id: { in: ctx.operationTypes } } });
    }
    if (ctx.products.length > 0) {
      await prisma.stockValuationLayer.deleteMany({ where: { productId: { in: ctx.products } } });
      await prisma.stockMovement.deleteMany({ where: { productId: { in: ctx.products } } });
      await prisma.stockOperationLine.deleteMany({ where: { productId: { in: ctx.products } } });
      await prisma.product.deleteMany({ where: { id: { in: ctx.products } } });
    }
    if (ctx.locations.length > 0) {
      await prisma.stockLocation.deleteMany({ where: { id: { in: ctx.locations } } });
    }
    await prisma.$disconnect();
  });

  // 1. Auth Setup
  let token;
  let user;
  await t.test('Auth Setup', async () => {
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

    warehouse = await prisma.warehouse.findFirst({
      where: { companyId: user.activeCompanyId, isActive: true },
    });
    assert.ok(warehouse, 'Warehouse found');

    internalLoc = await prisma.stockLocation.findFirst({
      where: { companyId: user.activeCompanyId, type: 'INTERNAL', isActive: true },
    });
    assert.ok(internalLoc, 'Internal location found');

    supplierLoc = await prisma.stockLocation.findFirst({
      where: { companyId: user.activeCompanyId, type: 'SUPPLIER' },
    });
    assert.ok(supplierLoc, 'Supplier location found');

    customerLoc = await prisma.stockLocation.findFirst({
      where: { companyId: user.activeCompanyId, type: 'CUSTOMER' },
    });
    assert.ok(customerLoc, 'Customer location found');

    // Create a product for operation tests
    testProduct = await prisma.product.create({
      data: {
        tenantId: user.tenantId,
        companyId: user.activeCompanyId,
        name: `Test Product Types ${TAG}`,
        internalReference: `PRD-OPT-${TAG}`,
        productType: 'GOODS',
        baseUomId: baseUom.id,
        purchasePrice: 50000,
        salePrice: 75000,
      },
    });
    ctx.products.push(testProduct.id);
  });

  // 3. GET /inventory/operation-types: Auto-seeds default configs
  let defaultReceiptType;
  let defaultDeliveryType;

  await t.test('GET /inventory/operation-types: Auto-seeded defaults', async () => {
    const res = await api('GET', `/inventory/operation-types?warehouseId=${warehouse.id}`, { token });
    ok(res, 'Fetch operation types');
    assert.ok(Array.isArray(res.data), 'Returns an array of operation types');
    assert.ok(res.data.length >= 4, 'Has at least 4 default types (Receipt, Delivery, Transfer, Adjustment)');

    defaultReceiptType = res.data.find((t) => t.type === 'RECEIPT');
    defaultDeliveryType = res.data.find((t) => t.type === 'DELIVERY');
    const transferType = res.data.find((t) => t.type === 'INTERNAL_TRANSFER');
    const adjType = res.data.find((t) => t.type === 'ADJUSTMENT');

    assert.ok(defaultReceiptType, 'Has default Receipt type');
    assert.ok(defaultDeliveryType, 'Has default Delivery type');
    assert.ok(transferType, 'Has default Internal Transfer type');
    assert.ok(adjType, 'Has default Adjustment type');

    assert.equal(defaultReceiptType.sequencePrefix, `${warehouse.code}/IN`);
    assert.equal(defaultDeliveryType.sequencePrefix, `${warehouse.code}/OUT`);
    assert.equal(defaultReceiptType.createBackorder, 'ASK');
    assert.equal(defaultReceiptType.showOnDashboard, true);
  });

  // 4. POST /inventory/operation-types: Create custom operation type
  let customReturnsType;
  await t.test('POST /inventory/operation-types: Create custom operation type', async () => {
    const payload = {
      name: `Customer Returns ${TAG}`,
      type: 'RECEIPT',
      warehouseId: warehouse.id,
      sequencePrefix: `RET/${TAG}`,
      defaultSourceLocationId: customerLoc.id,
      defaultDestinationLocationId: internalLoc.id,
      createBackorder: 'NEVER',
      reservationMethod: 'AT_CONFIRM',
      showOnDashboard: true,
      sequence: 5,
      isActive: true,
    };

    const res = await api('POST', '/inventory/operation-types', { token, body: payload });
    ok(res, 'Create custom operation type');
    customReturnsType = res.data;
    ctx.operationTypes.push(customReturnsType.id);

    assert.equal(customReturnsType.name, payload.name);
    assert.equal(customReturnsType.sequencePrefix, `RET/${TAG}`);
    assert.equal(customReturnsType.createBackorder, 'NEVER');
    assert.equal(customReturnsType.defaultSourceLocationId, customerLoc.id);
    assert.equal(customReturnsType.defaultDestinationLocationId, internalLoc.id);
  });

  // 5. Custom sequence prefix used on operation creation
  let createdReturnOp;
  await t.test('Operation creation uses custom type prefix when matched or configured', async () => {
    // When creating a RECEIPT specifying customerLoc -> internalLoc (which matches our customReturnsType default routes)
    const createRes = await api('POST', '/inventory/operations', {
      token,
      body: {
        type: 'RECEIPT',
        warehouseId: warehouse.id,
        sourceLocationId: customerLoc.id,
        destinationLocationId: internalLoc.id,
        scheduledDate: new Date().toISOString(),
        lines: [
          {
            productId: testProduct.id,
            requestedQuantity: 10,
            uomId: baseUom.id,
          },
        ],
      },
    });
    ok(createRes, 'Create receipt operation matching return routes');
    createdReturnOp = createRes.data;
    ctx.operations.push(createdReturnOp.id);

    // Verify document number starts with custom sequence prefix RET/{TAG}
    assert.ok(
      createdReturnOp.documentNumber.startsWith(`RET/${TAG}`),
      `Expected document number to start with RET/${TAG}, got: ${createdReturnOp.documentNumber}`,
    );
  });

  // 6. Backorder Policy: 'NEVER' suppresses backorders on partial validation
  await t.test('BackorderPolicy: NEVER suppresses backorder creation on partial validation', async () => {
    // Update line with doneQuantity = 6 (4 units unfulfilled out of 10)
    const lineId = createdReturnOp.lines[0].id;
    const updateRes = await api('PUT', `/inventory/operations/${createdReturnOp.id}`, {
      token,
      body: {
        lines: [
          {
            id: lineId,
            productId: testProduct.id,
            requestedQuantity: 10,
            doneQuantity: 6,
            uomId: baseUom.id,
          },
        ],
      },
    });
    ok(updateRes, 'Update operation doneQuantity');

    // Validate with createBackorder: true in the DTO
    // Because the custom type has createBackorder = 'NEVER', no backorder document should be created!
    const validateRes = await api('POST', `/inventory/operations/${createdReturnOp.id}/validate`, {
      token,
      body: { createBackorder: true },
    });
    ok(validateRes, 'Validate return operation');
    assert.equal(validateRes.data.status, 'DONE');
    assert.equal(
      validateRes.data.backorderOperationId,
      null,
      'Backorder must not be created when policy is NEVER, even if DTO flag was true',
    );
  });

  // 7. PUT /inventory/operation-types/:id: Update configuration & policy to 'ALWAYS'
  await t.test('PUT /inventory/operation-types/:id: Update to ALWAYS policy', async () => {
    const updateRes = await api('PUT', `/inventory/operation-types/${customReturnsType.id}`, {
      token,
      body: {
        name: `Customer Returns Always BO ${TAG}`,
        createBackorder: 'ALWAYS',
        showOnDashboard: false,
      },
    });
    ok(updateRes, 'Update operation type');
    assert.equal(updateRes.data.createBackorder, 'ALWAYS');
    assert.equal(updateRes.data.showOnDashboard, false);
    assert.equal(updateRes.data.name, `Customer Returns Always BO ${TAG}`);
  });

  // 8. Backorder Policy: 'ALWAYS' creates backorder even when DTO flag is false
  await t.test('BackorderPolicy: ALWAYS forces backorder creation on partial validation', async () => {
    // Create another operation matching this custom type
    const createRes = await api('POST', '/inventory/operations', {
      token,
      body: {
        type: 'RECEIPT',
        warehouseId: warehouse.id,
        sourceLocationId: customerLoc.id,
        destinationLocationId: internalLoc.id,
        scheduledDate: new Date().toISOString(),
        lines: [
          {
            productId: testProduct.id,
            requestedQuantity: 8,
            uomId: baseUom.id,
          },
        ],
      },
    });
    ok(createRes, 'Create second return operation');
    const op2 = createRes.data;
    ctx.operations.push(op2.id);

    // Set doneQuantity = 5 (3 units unfulfilled)
    const lineId = op2.lines[0].id;
    await api('PUT', `/inventory/operations/${op2.id}`, {
      token,
      body: {
        lines: [
          {
            id: lineId,
            productId: testProduct.id,
            requestedQuantity: 8,
            doneQuantity: 5,
            uomId: baseUom.id,
          },
        ],
      },
    });

    // Validate with createBackorder: false in the DTO
    // Because the operation type config is ALWAYS, a backorder MUST be created!
    const validateRes = await api('POST', `/inventory/operations/${op2.id}/validate`, {
      token,
      body: { createBackorder: false },
    });
    ok(validateRes, 'Validate second return operation');
    assert.equal(validateRes.data.status, 'DONE');
    assert.ok(
      validateRes.data.backorderOperationId,
      'Backorder MUST be created when policy is ALWAYS, even when DTO flag was false',
    );
    ctx.operations.push(validateRes.data.backorderOperationId);
  });

  // 9. Overview Kanban reflects active OperationTypeConfig IDs
  await t.test('Overview Kanban populates operationTypeId from OperationTypeConfig', async () => {
    const overviewRes = await api('GET', '/inventory/overview', { token });
    ok(overviewRes, 'Fetch inventory overview');
    const cards = overviewRes.data.operationCards;
    assert.ok(cards.length > 0, 'Overview has operation cards');

    for (const card of cards) {
      assert.ok(card.operationTypeId, `Card ${card.title} has populated operationTypeId`);
    }
  });
});
