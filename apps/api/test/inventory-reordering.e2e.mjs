// Phase 18.5b — Reordering Rules & Automated Min/Max Replenishment E2E suite.
//
// Runs against an API instance connected to an ISOLATED database:
//   DATABASE_URL=...nusa_erp_test PORT=4100 node dist/main.js
//   DATABASE_URL=...nusa_erp_test API_URL=http://127.0.0.1:4100/api/v1 node --test test/inventory-reordering.e2e.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { PrismaClient } from '@prisma/client';

const BASE_URL = process.env.API_URL || 'http://127.0.0.1:4100/api/v1';
process.env.DATABASE_URL = 'postgresql://postgres:postgres@127.0.0.1:5432/nusa_erp_test?schema=public';
if (!/_test\b|_test\?/.test(process.env.DATABASE_URL || '')) {
  throw new Error(
    'inventory-reordering.e2e.mjs refuses to run: DATABASE_URL must point to an isolated *_test database.',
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

test('Nusa ERP — Reordering Rules & Automated Min/Max Replenishment (Phase 18.5b)', async (t) => {
  const ctx = {
    contacts: [],
    products: [],
    reorderingRules: [],
    purchaseOrders: [],
    operations: [],
  };

  t.after(async () => {
    if (ctx.reorderingRules.length > 0) {
      await prisma.reorderingRule.deleteMany({ where: { id: { in: ctx.reorderingRules } } });
    }
    if (ctx.purchaseOrders.length > 0) {
      await prisma.purchaseOrderLine.deleteMany({ where: { purchaseOrderId: { in: ctx.purchaseOrders } } });
      await prisma.purchaseOrder.deleteMany({ where: { id: { in: ctx.purchaseOrders } } });
    }
    if (ctx.operations.length > 0) {
      await prisma.stockMovement.deleteMany({ where: { operationId: { in: ctx.operations } } });
      await prisma.stockOperationLine.deleteMany({ where: { operationId: { in: ctx.operations } } });
      await prisma.stockOperation.deleteMany({ where: { id: { in: ctx.operations } } });
    }
    if (ctx.products.length > 0) {
      await prisma.stockMovement.deleteMany({ where: { productId: { in: ctx.products } } });
      await prisma.stockOperationLine.deleteMany({ where: { productId: { in: ctx.products } } });
      await prisma.purchaseOrderLine.deleteMany({ where: { productId: { in: ctx.products } } });
      await prisma.reorderingRule.deleteMany({ where: { productId: { in: ctx.products } } });
      await prisma.product.deleteMany({ where: { id: { in: ctx.products } } });
    }
    if (ctx.contacts.length > 0) {
      await prisma.contact.deleteMany({ where: { id: { in: ctx.contacts } } });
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
  let vendor;
  await t.test('Fetch Master Lookups (UoM, Warehouse, Internal Location, Vendor)', async () => {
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

    // Create a preferred vendor
    vendor = await prisma.contact.create({
      data: {
        tenantId: user.tenantId,
        companyId: user.activeCompanyId,
        name: `Supplier MinMax ${TAG}`,
        isVendor: true,
        email: `vendor.${TAG.toLowerCase()}@nusa.test`,
      },
    });
    ctx.contacts.push(vendor.id);
    assert.ok(vendor.id, 'Created vendor');
  });

  // 2. Product Setup
  let product;
  await t.test('Create Goods Product', async () => {
    const res = await api('POST', '/products', {
      token,
      body: {
        name: `MinMax Coffee Beans ${TAG}`,
        internalReference: `SKU-MM-${TAG}`,
        productType: 'GOODS',
        baseUomId: baseUom.id,
        purchasePrice: 45000,
        salePrice: 75000,
      },
    });
    ok(res, 'Created product');
    product = res.data;
    ctx.products.push(product.id);
    assert.ok(product.id, 'Product created');
  });

  // 3. Reordering Rule Validation (min > max rejection)
  await t.test('Validation: Reject minQuantity > maxQuantity', async () => {
    const res = await api('POST', '/inventory/reordering-rules', {
      token,
      body: {
        productId: product.id,
        locationId: internalLocation.id,
        minQuantity: 50,
        maxQuantity: 20,
      },
    });
    assert.equal(res.status, 400, 'Expected HTTP 400 for minQuantity > maxQuantity');
  });

  // 4. Create Reordering Rule
  let createdRule;
  await t.test('Create Reordering Rule successfully', async () => {
    const res = await api('POST', '/inventory/reordering-rules', {
      token,
      body: {
        productId: product.id,
        locationId: internalLocation.id,
        warehouseId: warehouse.id,
        minQuantity: 10,
        maxQuantity: 50,
        multipleQuantity: 5,
        leadTimeDays: 3,
        vendorId: vendor.id,
      },
    });
    ok(res, 'Created reordering rule');
    createdRule = res.data;
    ctx.reorderingRules.push(createdRule.id);
    assert.equal(Number(createdRule.minQuantity), 10);
    assert.equal(Number(createdRule.maxQuantity), 50);
    assert.equal(Number(createdRule.multipleQuantity), 5);
    assert.equal(createdRule.vendorId, vendor.id);
  });

  // 5. Conflict Check: Duplicate rule for same product + location
  await t.test('Reject duplicate rule for same product & location', async () => {
    const res = await api('POST', '/inventory/reordering-rules', {
      token,
      body: {
        productId: product.id,
        locationId: internalLocation.id,
        minQuantity: 5,
        maxQuantity: 30,
      },
    });
    assert.equal(res.status, 409, 'Expected HTTP 409 Conflict for duplicate rule');
  });

  // 6. Query Reordering Rules List
  await t.test('List Reordering Rules with OnHand & Forecasted stock', async () => {
    const res = await api('GET', `/inventory/reordering-rules?productId=${product.id}`, { token });
    ok(res, 'Get reordering rules');
    assert.ok(Array.isArray(res.data.items), 'Returns array of items');
    assert.ok(res.data.items.length >= 1, 'Contains our created rule');
    const item = res.data.items.find((r) => r.id === createdRule.id);
    assert.ok(item, 'Found rule');
    assert.equal(Number(item.currentOnHand), 0, 'On hand quantity is 0');
    assert.equal(Number(item.currentForecasted), 0, 'Forecasted quantity is 0');
  });

  // 7. Replenishment Evaluation (Shortfall detection)
  let suggestion;
  await t.test('Get Replenishment suggestions (Deficit calculation)', async () => {
    const res = await api('GET', '/inventory/replenishment', { token });
    ok(res, 'Get replenishment list');
    assert.ok(Array.isArray(res.data), 'Returns suggestion list');
    suggestion = res.data.find((s) => s.ruleId === createdRule.id);
    assert.ok(suggestion, 'Found replenishment suggestion for product');
    assert.equal(Number(suggestion.minQuantity), 10);
    assert.equal(Number(suggestion.maxQuantity), 50);
    assert.equal(Number(suggestion.onHandQuantity), 0);
    assert.equal(Number(suggestion.forecastedQuantity), 0);
    assert.equal(Number(suggestion.toOrderQuantity), 50); // multiple of 5 => exactly 50
    assert.equal(suggestion.vendorId, vendor.id);
    assert.equal(suggestion.vendorName, vendor.name);
  });

  // 8. Run Replenishment -> Auto-generate Draft Purchase Order
  let generatedOrder;
  await t.test('Execute Replenishment order generation', async () => {
    const res = await api('POST', '/inventory/replenishment/order', {
      token,
      body: {
        items: [
          {
            ruleId: createdRule.id,
            quantity: 50,
          },
        ],
      },
    });
    ok(res, 'Executed replenishment');
    assert.ok(Array.isArray(res.data.generatedRfqs), 'Returns generatedRfqs');
    assert.equal(res.data.generatedRfqs.length, 1, 'Created exactly 1 purchase order');
    generatedOrder = res.data.generatedRfqs[0];
    ctx.purchaseOrders.push(generatedOrder.purchaseOrderId);
    assert.equal(generatedOrder.vendorName, vendor.name);

    // Verify PO in database
    const po = await prisma.purchaseOrder.findUnique({
      where: { id: generatedOrder.purchaseOrderId },
      include: { lines: true },
    });
    assert.ok(po, 'PO exists in database');
    assert.equal(po.status, 'DRAFT', 'PO is in DRAFT state');
    assert.equal(po.vendorId, vendor.id, 'PO is for preferred vendor');
    assert.equal(po.lines.length, 1, 'PO has 1 line');
    assert.equal(po.lines[0].productId, product.id);
    assert.equal(Number(po.lines[0].quantity), 50);
    assert.equal(Number(po.lines[0].unitPrice), 45000);
  });

  // 9. Incoming Stock simulation: When receipt is scheduled, forecasted stock increases
  await t.test('Forecasted stock considers incoming receipts', async () => {
    // Create an incoming draft RECEIPT operation for 50 units
    const receiptRes = await api('POST', '/inventory/operations', {
      token,
      body: {
        type: 'RECEIPT',
        destinationLocationId: internalLocation.id,
        lines: [
          {
            productId: product.id,
            uomId: baseUom.id,
            plannedQuantity: 50,
          },
        ],
      },
    });
    ok(receiptRes, 'Create incoming receipt draft');
    const receiptOp = receiptRes.data;
    ctx.operations.push(receiptOp.id);

    // Now re-fetch replenishment suggestions
    const res = await api('GET', '/inventory/replenishment', { token });
    ok(res, 'Get replenishment list after incoming receipt');
    const updatedSuggestion = res.data.find((s) => s.ruleId === createdRule.id);
    // Since incoming is 50, forecasted = 0 + 50 = 50, which is >= min (10) and >= max (50), so no deficit
    assert.equal(
      updatedSuggestion,
      undefined,
      'Product no longer appears in replenishment suggestions because forecasted stock covers min/max',
    );
  });

  // 10. Update & Delete Reordering Rule
  await t.test('Update and Delete Reordering Rule', async () => {
    const updateRes = await api('PUT', `/inventory/reordering-rules/${createdRule.id}`, {
      token,
      body: {
        minQuantity: 15,
        maxQuantity: 60,
      },
    });
    ok(updateRes, 'Updated reordering rule');
    assert.equal(Number(updateRes.data.minQuantity), 15);
    assert.equal(Number(updateRes.data.maxQuantity), 60);

    const deleteRes = await api('DELETE', `/inventory/reordering-rules/${createdRule.id}`, { token });
    ok(deleteRes, 'Deleted reordering rule');

    const check = await prisma.reorderingRule.findUnique({ where: { id: createdRule.id } });
    assert.equal(check, null, 'Rule is removed from database');
  });
});

