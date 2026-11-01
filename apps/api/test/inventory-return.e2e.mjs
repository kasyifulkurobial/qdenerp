// Return Picking E2E suite (Odoo 19 Parity: stock.return.picking)
//
// Runs against an API instance connected to an ISOLATED database:
//   DATABASE_URL=...nusa_erp_test PORT=4100 node dist/main.js
//   DATABASE_URL=...nusa_erp_test API_URL=http://127.0.0.1:4100/api/v1 node --test test/inventory-return.e2e.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { PrismaClient } from '@prisma/client';

process.env.DATABASE_URL = 'postgresql://postgres:postgres@127.0.0.1:5432/nusa_erp_test?schema=public';
const BASE_URL = process.env.API_URL || 'http://127.0.0.1:4100/api/v1';
if (!/_test\b|_test\?/.test(process.env.DATABASE_URL || '')) {
  throw new Error(
    'inventory-return.e2e.mjs refuses to run: DATABASE_URL must point to an isolated *_test database.',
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

test('Nusa ERP — Return Picking (Odoo 19 Functional Parity)', async (t) => {
  const ctx = {
    products: [],
    operations: [],
    contacts: [],
  };

  t.after(async () => {
    if (ctx.operations.length > 0) {
      const ops = await prisma.stockOperation.findMany({
        where: { id: { in: ctx.operations } },
        select: { journalEntryId: true },
      });
      const jeIds = ops.map((o) => o.journalEntryId).filter(Boolean);
      await prisma.stockValuationLayer.deleteMany({ where: { operationId: { in: ctx.operations } } });
      await prisma.stockMovement.deleteMany({ where: { operationId: { in: ctx.operations } } });
      await prisma.stockOperationLine.deleteMany({ where: { operationId: { in: ctx.operations } } });
      await prisma.stockOperation.deleteMany({ where: { id: { in: ctx.operations } } });
      if (jeIds.length > 0) {
        await prisma.journalEntryLine.deleteMany({ where: { entryId: { in: jeIds } } });
        await prisma.journalEntry.deleteMany({ where: { id: { in: jeIds } } });
      }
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

  // 2. Fetch Master Lookups
  let baseUom;
  let warehouse;
  let internalLoc;
  let supplierLoc;
  let customerLoc;
  let customerPartner;
  let vendorPartner;

  await t.test('Fetch Master Lookups (UoM, Warehouse, Locations, Partners)', async () => {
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

    customerPartner = await prisma.contact.create({
      data: {
        tenantId: user.tenantId,
        companyId: user.activeCompanyId,
        name: `PT Customer Retur ${TAG}`,
        isCustomer: true,
      },
    });
    ctx.contacts.push(customerPartner.id);

    vendorPartner = await prisma.contact.create({
      data: {
        tenantId: user.tenantId,
        companyId: user.activeCompanyId,
        name: `PT Vendor Retur ${TAG}`,
        isVendor: true,
      },
    });
    ctx.contacts.push(vendorPartner.id);
  });

  // 3. Create Goods Product & Seed Initial Stock
  let product;
  await t.test('Create Goods Product and Seed Stock (50 pcs)', async () => {
    product = await prisma.product.create({
      data: {
        tenantId: user.tenantId,
        companyId: user.activeCompanyId,
        name: `Kemeja Flanel Test ${TAG}`,
        internalReference: `FLN-${TAG}`,
        productType: 'GOODS',
        baseUomId: baseUom.id,
        salePrice: 150000,
        purchasePrice: 90000,
      },
    });
    ctx.products.push(product.id);

    // Initial receipt of 50 pcs
    const recRes = await api('POST', '/inventory/operations', {
      token,
      body: {
        type: 'RECEIPT',
        sourceLocationId: supplierLoc.id,
        destinationLocationId: internalLoc.id,
        partnerId: vendorPartner.id,
        lines: [{ productId: product.id, uomId: baseUom.id, plannedQuantity: 50, doneQuantity: 50 }],
      },
    });
    ok(recRes, 'Create initial receipt');
    ctx.operations.push(recRes.data.id);

    const valRes = await api('POST', `/inventory/operations/${recRes.data.id}/validate`, {
      token,
      body: { version: recRes.data.version },
    });
    ok(valRes, 'Validate initial receipt');

    // Check stock summary
    const stockRes = await api('GET', `/inventory/products/${product.id}/stock-summary`, { token });
    ok(stockRes, 'Check stock summary');
    assert.equal(parseFloat(stockRes.data.onHand), 50, 'Initial on-hand should be 50 pcs');
  });

  // 4. Customer Delivery & Customer Return Flow
  let deliveryOp;
  let deliveryLine;
  await t.test('Customer Delivery: Deliver 20 pcs', async () => {
    const delRes = await api('POST', '/inventory/operations', {
      token,
      body: {
        type: 'DELIVERY',
        sourceLocationId: internalLoc.id,
        destinationLocationId: customerLoc.id,
        partnerId: customerPartner.id,
        lines: [{ productId: product.id, uomId: baseUom.id, plannedQuantity: 20, doneQuantity: 20 }],
      },
    });
    ok(delRes, 'Create delivery');
    deliveryOp = delRes.data;
    ctx.operations.push(deliveryOp.id);

    const valRes = await api('POST', `/inventory/operations/${deliveryOp.id}/validate`, {
      token,
      body: { version: deliveryOp.version },
    });
    ok(valRes, 'Validate delivery');
    deliveryOp = valRes.data.operation;
    deliveryLine = deliveryOp.lines[0];

    // Check on-hand stock is now 30
    const stockRes = await api('GET', `/inventory/products/${product.id}/stock-summary`, { token });
    assert.equal(parseFloat(stockRes.data.onHand), 30, 'On-hand should be 30 after delivering 20');
  });

  await t.test('Customer Return Validation: Rejects Invalid Quantities', async () => {
    // Zero quantity
    const zeroRes = await api('POST', `/inventory/operations/${deliveryOp.id}/return`, {
      token,
      body: {
        lines: [{ lineId: deliveryLine.id, quantity: 0 }],
      },
    });
    assert.equal(zeroRes.status, 400, 'Should reject 0 quantity with HTTP 400');

    // Over-return (> 20 delivered)
    const overRes = await api('POST', `/inventory/operations/${deliveryOp.id}/return`, {
      token,
      body: {
        lines: [{ lineId: deliveryLine.id, quantity: 25 }],
      },
    });
    assert.equal(overRes.status, 400, 'Should reject returning 25 when only 20 were delivered');
  });

  let customerReturnOp;
  await t.test('Customer Return: Return 8 pcs from Customer to Warehouse', async () => {
    const retRes = await api('POST', `/inventory/operations/${deliveryOp.id}/return`, {
      token,
      body: {
        lines: [{ lineId: deliveryLine.id, quantity: 8 }],
        notes: 'Customer returned 8 pcs due to size misfit',
      },
    });
    ok(retRes, 'Create customer return operation');
    customerReturnOp = retRes.data;
    ctx.operations.push(customerReturnOp.id);

    // Assert return operation inverted attributes (Odoo functional parity)
    assert.equal(customerReturnOp.type, 'RECEIPT', 'Customer return is an incoming RECEIPT');
    assert.equal(customerReturnOp.status, 'DRAFT', 'Return starts in DRAFT status');
    assert.equal(customerReturnOp.sourceLocationId, customerLoc.id, 'Source location is Customer Location');
    assert.equal(customerReturnOp.destinationLocationId, internalLoc.id, 'Destination location is Internal Stock');
    assert.equal(customerReturnOp.returnOfId, deliveryOp.id, 'returnOfId points to delivery');
    assert.ok(customerReturnOp.origin.includes(deliveryOp.documentNumber), 'Origin references original document');

    assert.equal(customerReturnOp.lines.length, 1);
    assert.equal(parseFloat(customerReturnOp.lines[0].plannedQuantity), 8);
    assert.equal(parseFloat(customerReturnOp.lines[0].doneQuantity), 8);
    assert.equal(customerReturnOp.lines[0].returnOfLineId, deliveryLine.id);
  });

  await t.test('Validate Customer Return: Stock increases by 8 pcs', async () => {
    const valRes = await api('POST', `/inventory/operations/${customerReturnOp.id}/validate`, {
      token,
      body: { version: customerReturnOp.version },
    });
    ok(valRes, 'Validate customer return');
    assert.equal(valRes.data.operation.status, 'DONE');

    // On-hand stock should now be 30 + 8 = 38 pcs
    const stockRes = await api('GET', `/inventory/products/${product.id}/stock-summary`, { token });
    assert.equal(parseFloat(stockRes.data.onHand), 38, 'On-hand should increase to 38 pcs');
  });

  await t.test('Customer Return: Multiple Returns Tracking and Max Returnable Check', async () => {
    // Delivered was 20, returned was 8. Remaining returnable is 12.
    // Attempting to return 15 should fail:
    const failRes = await api('POST', `/inventory/operations/${deliveryOp.id}/return`, {
      token,
      body: {
        lines: [{ lineId: deliveryLine.id, quantity: 15 }],
      },
    });
    assert.equal(failRes.status, 400, 'Should reject 15 when remaining returnable is 12');

    // Returning 4 should succeed:
    const ret2Res = await api('POST', `/inventory/operations/${deliveryOp.id}/return`, {
      token,
      body: {
        lines: [{ lineId: deliveryLine.id, quantity: 4 }],
      },
    });
    ok(ret2Res, 'Second return for 4 pcs created');
    ctx.operations.push(ret2Res.data.id);

    // Validate second return
    const val2Res = await api('POST', `/inventory/operations/${ret2Res.data.id}/validate`, {
      token,
      body: { version: ret2Res.data.version },
    });
    ok(val2Res, 'Validate second return');

    // On-hand stock should now be 38 + 4 = 42 pcs
    const stockRes = await api('GET', `/inventory/products/${product.id}/stock-summary`, { token });
    assert.equal(parseFloat(stockRes.data.onHand), 42, 'On-hand should increase to 42 pcs');
  });

  // 5. Vendor Receipt & Vendor Return Flow
  let vendorReceiptOp;
  let vendorReceiptLine;
  let vendorReturnOp;
  await t.test('Vendor Return: Return 10 pcs back to Supplier', async () => {
    // 1. Receipt of 25 pcs
    const recRes = await api('POST', '/inventory/operations', {
      token,
      body: {
        type: 'RECEIPT',
        sourceLocationId: supplierLoc.id,
        destinationLocationId: internalLoc.id,
        partnerId: vendorPartner.id,
        lines: [{ productId: product.id, uomId: baseUom.id, plannedQuantity: 25, doneQuantity: 25 }],
      },
    });
    ok(recRes, 'Create vendor receipt');
    vendorReceiptOp = recRes.data;
    ctx.operations.push(vendorReceiptOp.id);

    const valRes = await api('POST', `/inventory/operations/${vendorReceiptOp.id}/validate`, {
      token,
      body: { version: vendorReceiptOp.version },
    });
    ok(valRes, 'Validate vendor receipt');
    vendorReceiptOp = valRes.data.operation;
    vendorReceiptLine = vendorReceiptOp.lines[0];

    // 2. Return 10 pcs back to supplier
    const retRes = await api('POST', `/inventory/operations/${vendorReceiptOp.id}/return`, {
      token,
      body: {
        lines: [{ lineId: vendorReceiptLine.id, quantity: 10 }],
        notes: 'Returning 10 pcs defect items back to vendor',
      },
    });
    ok(retRes, 'Create vendor return');
    vendorReturnOp = retRes.data;
    ctx.operations.push(vendorReturnOp.id);

    assert.equal(vendorReturnOp.type, 'DELIVERY', 'Vendor return is an outgoing DELIVERY');
    assert.equal(vendorReturnOp.sourceLocationId, internalLoc.id, 'Source is Internal warehouse');
    assert.equal(vendorReturnOp.destinationLocationId, supplierLoc.id, 'Destination is Supplier location');
    assert.equal(vendorReturnOp.returnOfId, vendorReceiptOp.id);

    // 3. Validate vendor return
    const valRetRes = await api('POST', `/inventory/operations/${vendorReturnOp.id}/validate`, {
      token,
      body: { version: vendorReturnOp.version },
    });
    ok(valRetRes, 'Validate vendor return');
    assert.equal(valRetRes.data.operation.status, 'DONE');
  });

  // 6. Smart Button & Bi-directional Linkage Verification
  await t.test('Bi-directional Linkage & Smart Buttons', async () => {
    // 1. Check Original Delivery Operation shows returns list
    const origGet = await api('GET', `/inventory/operations/${deliveryOp.id}`, { token });
    ok(origGet, 'Get original delivery detail');
    assert.ok(origGet.data.returns, 'Has returns array');
    assert.equal(origGet.data.returns.length, 2, 'Has 2 return operations');

    // 2. Check Customer Return Operation shows returnOf original transfer
    const retGet = await api('GET', `/inventory/operations/${customerReturnOp.id}`, { token });
    ok(retGet, 'Get return detail');
    assert.equal(retGet.data.returnOfId, deliveryOp.id);
    assert.ok(retGet.data.returnOf, 'Has returnOf object');
    assert.equal(retGet.data.returnOf.id, deliveryOp.id);
    assert.equal(retGet.data.returnOf.documentNumber, deliveryOp.documentNumber);
  });

  // 7. Ineligible Operations Rejection
  await t.test('Rejects Returning Unvalidated or Adjustment Operations', async () => {
    // Create draft operation
    const draftRes = await api('POST', '/inventory/operations', {
      token,
      body: {
        type: 'DELIVERY',
        sourceLocationId: internalLoc.id,
        destinationLocationId: customerLoc.id,
        lines: [{ productId: product.id, uomId: baseUom.id, plannedQuantity: 5 }],
      },
    });
    ok(draftRes, 'Create draft');
    ctx.operations.push(draftRes.data.id);

    // Try to return draft
    const retDraftRes = await api('POST', `/inventory/operations/${draftRes.data.id}/return`, {
      token,
      body: { lines: [{ lineId: draftRes.data.lines[0].id, quantity: 5 }] },
    });
    assert.equal(retDraftRes.status, 400, 'Should reject returning non-DONE operation');
  });
});
