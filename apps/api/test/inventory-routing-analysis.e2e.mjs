import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';

const BASE_URL = process.env.API_URL || 'http://127.0.0.1:4000/api/v1';
const prisma = new PrismaClient();

test('Phase 18 — Inventory Multi-Step Routing & Moves Analysis E2E Suite', async (t) => {
  let adminToken = '';
  let tenantId = '';
  let companyId = '';
  let customerId = '';
  let productId = '';
  let uomId = '';
  let testWarehouseId = '';
  let testWarehouseCode = `WHR${Date.now().toString().slice(-4)}`;
  let testSalesOrderId = '';
  let pickOpId = '';
  let outOpId = '';

  let adminHeaders = {};

  const headers = () => adminHeaders;

  t.after(async () => {
    try {
      if (testSalesOrderId) {
        const ops = await prisma.stockOperation.findMany({
          where: { salesOrderId: testSalesOrderId },
          select: { id: true },
        });
        const opIds = ops.map((o) => o.id);
        if (opIds.length > 0) {
          await prisma.stockMovement.deleteMany({ where: { operationId: { in: opIds } } });
          await prisma.stockOperationLine.deleteMany({ where: { operationId: { in: opIds } } });
          await prisma.stockOperation.deleteMany({ where: { id: { in: opIds } } });
        }
        await prisma.salesOrderLine.deleteMany({ where: { salesOrderId: testSalesOrderId } });
        await prisma.salesOrder.deleteMany({ where: { id: testSalesOrderId } });
      }

      if (testWarehouseId) {
        const locs = await prisma.stockLocation.findMany({
          where: { warehouseId: testWarehouseId },
          select: { id: true },
        });
        const locIds = locs.map((l) => l.id);
        if (locIds.length > 0) {
          await prisma.stockMovement.deleteMany({
            where: { OR: [{ sourceLocationId: { in: locIds } }, { destinationLocationId: { in: locIds } }] },
          });
          await prisma.stockOperationLine.deleteMany({
            where: { operation: { warehouseId: testWarehouseId } },
          });
          await prisma.stockOperation.deleteMany({ where: { warehouseId: testWarehouseId } });

          await prisma.warehouse.update({
            where: { id: testWarehouseId },
            data: {
              stockLocationId: null,
              inputLocationId: null,
              qualityLocationId: null,
              packingLocationId: null,
              outputLocationId: null,
            },
          });
          await prisma.stockLocation.deleteMany({ where: { id: { in: locIds } } });
        }
        await prisma.warehouse.deleteMany({ where: { id: testWarehouseId } });
      }
    } catch (err) {
      console.warn('Cleanup error (non-fatal):', err.message);
    } finally {
      await prisma.$disconnect();
    }
  });

  await t.test('1. Admin authenticates', async () => {
    const res = await fetch(`${BASE_URL}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'admin@nusa.erp', password: 'Admin123!' }),
    });
    assert.strictEqual(res.status, 200, 'Admin login should succeed');
    const data = await res.json();
    adminToken = data.token || data.accessToken || data.access_token || (data.data && data.data.token);
    assert.ok(adminToken, 'JWT token must be returned');

    const meRes = await fetch(`${BASE_URL}/auth/me`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.strictEqual(meRes.status, 200);
    const me = await meRes.json();
    tenantId = me.tenant?.id || me.user?.tenantId || me.tenantId;
    companyId = me.activeCompany?.id || me.user?.companyId || me.companyId;

    adminHeaders = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminToken}`,
      'X-Company-Id': companyId,
    };

    assert.ok(tenantId && companyId, 'Tenant and company context must be present');
  });

  await t.test('2. Resolve prerequisite customer, product, and UoM', async () => {
    const customer = await prisma.contact.findFirst({
      where: { companyId, isActive: true },
    });
    assert.ok(customer, 'A contact must exist in the database');
    customerId = customer.id;

    const product = await prisma.product.findFirst({
      where: { companyId, productType: 'GOODS', isActive: true },
    });
    assert.ok(product, 'A GOODS product must exist');
    productId = product.id;
    uomId = product.baseUomId;
  });

  await t.test('3. Create warehouse with multi-step routing (two_steps in, pick_ship out)', async () => {
    const res = await fetch(`${BASE_URL}/inventory/warehouses`, {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify({
        name: `Multi-Step Warehouse ${testWarehouseCode}`,
        code: testWarehouseCode,
        receptionSteps: 'two_steps',
        deliverySteps: 'pick_ship',
      }),
    });
    assert.ok(res.status === 200 || res.status === 201, `Create warehouse failed: ${await res.clone().text()}`);
    const wh = await res.json();
    testWarehouseId = wh.id;
    assert.strictEqual(wh.code, testWarehouseCode);
    assert.strictEqual(wh.receptionSteps, 'two_steps');
    assert.strictEqual(wh.deliverySteps, 'pick_ship');
    assert.ok(wh.inputLocationId, 'inputLocationId must be auto-provisioned');
    assert.ok(wh.outputLocationId, 'outputLocationId must be auto-provisioned');
    assert.ok(wh.inputLocationCode?.includes('INPUT'), 'inputLocationCode must contain INPUT');
    assert.ok(wh.outputLocationCode?.includes('OUTPUT'), 'outputLocationCode must contain OUTPUT');
  });

  await t.test('4. Fetch warehouse detail and verify routing info', async () => {
    const res = await fetch(`${BASE_URL}/inventory/warehouses/${testWarehouseId}`, {
      headers: headers(),
    });
    assert.strictEqual(res.status, 200);
    const wh = await res.json();
    assert.strictEqual(wh.receptionSteps, 'two_steps');
    assert.strictEqual(wh.deliverySteps, 'pick_ship');
    assert.ok(wh.stockLocationId);
    assert.ok(wh.inputLocationId);
    assert.ok(wh.outputLocationId);
  });

  await t.test('5. Create and confirm Sales Order to trigger 2-step delivery routing', async () => {
    // A pick is ready when its stock can be reserved, so the warehouse holds stock before the order is confirmed
    const seedWh = await prisma.warehouse.findUniqueOrThrow({ where: { id: testWarehouseId } });
    const seedSupplier = await prisma.stockLocation.findFirstOrThrow({ where: { companyId, type: 'SUPPLIER' } });
    const seedOp0 = await prisma.stockOperation.create({
      data: {
        tenantId,
        companyId,
        documentNumber: `ADJ-PRE-${Date.now().toString().slice(-6)}`,
        type: 'RECEIPT',
        status: 'DONE',
        warehouseId: testWarehouseId,
        sourceLocationId: seedSupplier.id,
        destinationLocationId: seedWh.stockLocationId,
        validatedAt: new Date(),
        lines: { create: [{ tenantId, companyId, productId, uomId, plannedQuantity: 20, doneQuantity: 20 }] },
      },
      include: { lines: true },
    });
    await prisma.stockMovement.create({
      data: { tenantId, companyId, operationId: seedOp0.id, operationLineId: seedOp0.lines[0].id, productId, sourceLocationId: seedSupplier.id, destinationLocationId: seedWh.stockLocationId, quantity: 20, baseQuantity: 20, uomId, effectiveAt: new Date() },
    });

    const soRes = await fetch(`${BASE_URL}/sales/orders`, {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify({
        customerId,
        warehouseId: testWarehouseId,
        quotationDate: new Date().toISOString().substring(0, 10),
        lines: [
          {
            productId,
            quantity: 5,
            unitPrice: 150000,
            uomId,
          },
        ],
      }),
    });
    assert.ok(soRes.status === 200 || soRes.status === 201, `Create SO failed: ${await soRes.clone().text()}`);
    const so = await soRes.json();
    testSalesOrderId = so.id;

    // Confirm the sales order
    const confirmRes = await fetch(`${BASE_URL}/sales/orders/${testSalesOrderId}/confirm`, {
      method: 'POST',
      headers: headers(),
    });
    assert.ok(confirmRes.status === 200 || confirmRes.status === 201, `Confirm SO failed: ${await confirmRes.clone().text()}`);

    // Verify 2 operations created: PICK and OUT
    const ops = await prisma.stockOperation.findMany({
      where: { salesOrderId: testSalesOrderId },
      orderBy: { stepNumber: 'asc' },
    });
    assert.strictEqual(ops.length, 2, '2 operations must be created for pick_ship delivery routing');

    const [pick, out] = ops;
    pickOpId = pick.id;
    outOpId = out.id;

    // Step 1: PICK
    assert.strictEqual(pick.type, 'INTERNAL_TRANSFER');
    assert.strictEqual(pick.status, 'READY', 'Step 1 PICK should be READY');
    assert.strictEqual(pick.stepNumber, 1);
    assert.strictEqual(pick.totalSteps, 2);

    // Step 2: OUT
    assert.strictEqual(out.type, 'DELIVERY');
    assert.strictEqual(out.status, 'DRAFT', 'Step 2 OUT should be waiting (DRAFT)');
    assert.strictEqual(out.stepNumber, 2);
    assert.strictEqual(out.totalSteps, 2);
    assert.strictEqual(out.chainedPredecessorId, pick.id, 'Step 2 must chain from Step 1');
  });

  await t.test('6. Validate Step 1 (PICK) and verify Step 2 (OUT) auto-advances to READY', async () => {
    // 6a. First ensure stock exists in testWarehouse stockLocation so validation passes
    const wh = await prisma.warehouse.findUniqueOrThrow({
      where: { id: testWarehouseId },
    });
    const virtualLoc = await prisma.stockLocation.findFirstOrThrow({
      where: { companyId, type: 'SUPPLIER' },
    });

    // Seed stock movement into testWarehouse stock location
    const adjDocNum = `ADJ-SEED-${Date.now().toString().slice(-4)}`;
    const seedOp = await prisma.stockOperation.create({
      data: {
        tenantId,
        companyId,
        documentNumber: adjDocNum,
        type: 'RECEIPT',
        status: 'DONE',
        warehouseId: testWarehouseId,
        sourceLocationId: virtualLoc.id,
        destinationLocationId: wh.stockLocationId,
        validatedAt: new Date(),
        lines: {
          create: [
            {
              tenantId,
              companyId,
              productId,
              uomId,
              plannedQuantity: 20,
              doneQuantity: 20,
            },
          ],
        },
      },
      include: { lines: true },
    });

    await prisma.stockMovement.create({
      data: {
        tenantId,
        companyId,
        operationId: seedOp.id,
        operationLineId: seedOp.lines[0].id,
        productId,
        sourceLocationId: virtualLoc.id,
        destinationLocationId: wh.stockLocationId,
        quantity: 20,
        baseQuantity: 20,
        uomId,
        effectiveAt: new Date(),
      },
    });

    // 6b. Validate Pick Operation
    const pickDetailRes = await fetch(`${BASE_URL}/inventory/operations/${pickOpId}`, { headers: headers() });
    assert.strictEqual(pickDetailRes.status, 200);
    const pickDetail = await pickDetailRes.json();

    const valRes = await fetch(`${BASE_URL}/inventory/operations/${pickOpId}/validate`, {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify({
        version: pickDetail.version,
        lines: [{ lineId: pickDetail.lines[0].id, doneQuantity: 5 }],
      }),
    });
    assert.ok(valRes.status === 200 || valRes.status === 201, `Validate pick failed: ${await valRes.clone().text()}`);

    // Verify pick is now DONE
    const updatedPick = await prisma.stockOperation.findUniqueOrThrow({ where: { id: pickOpId } });
    assert.strictEqual(updatedPick.status, 'DONE');

    // Verify outOp automatically transitioned to READY!
    const updatedOut = await prisma.stockOperation.findUniqueOrThrow({ where: { id: outOpId } });
    assert.strictEqual(updatedOut.status, 'READY', 'Chained Step 2 OUT must automatically become READY');
  });

  await t.test('7. Validate Step 2 (OUT) to complete 2-step customer delivery', async () => {
    const outDetailRes = await fetch(`${BASE_URL}/inventory/operations/${outOpId}`, { headers: headers() });
    assert.strictEqual(outDetailRes.status, 200);
    const outDetail = await outDetailRes.json();

    const valRes = await fetch(`${BASE_URL}/inventory/operations/${outOpId}/validate`, {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify({
        version: outDetail.version,
        lines: [{ lineId: outDetail.lines[0].id, doneQuantity: 5 }],
      }),
    });
    assert.ok(valRes.status === 200 || valRes.status === 201, `Validate out failed: ${await valRes.clone().text()}`);

    const finishedOut = await prisma.stockOperation.findUniqueOrThrow({ where: { id: outOpId } });
    assert.strictEqual(finishedOut.status, 'DONE', 'Step 2 OUT must be DONE');
  });

  await t.test('9. A delivered-basis invoice counts the goods once, not once per step of the route (pick, then ship)', async () => {
    for (const moduleId of ['invoicing', 'accounting']) {
      await prisma.moduleInstallation.upsert({ where: { tenantId_moduleId: { tenantId, moduleId } }, create: { tenantId, moduleId, status: 'INSTALLED', installedVersion: '1.0.0' }, update: { status: 'INSTALLED' } });
    }
    const ops = await prisma.stockOperation.findMany({ where: { salesOrderId: testSalesOrderId } });
    assert.ok(ops.length === 2 && ops.every((o) => o.status === 'DONE'), 'both steps (pick and delivery) are done');
    const res = await fetch(`${BASE_URL}/invoicing/integrations/sales-orders/${testSalesOrderId}/invoice`, {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify({ kind: 'REGULAR', basis: 'DELIVERED', requestKey: randomUUID() }),
    });
    const body = await res.json();
    assert.ok(res.status === 200 || res.status === 201, `invoice delivered: ${res.status} ${JSON.stringify(body)}`);
    const draft = await prisma.invoice.findFirstOrThrow({ where: { salesOrderId: testSalesOrderId }, include: { lines: true } });
    // the order sold 5 and delivered 5: the pick step moved the same 5 inside the warehouse and is not a delivery
    assert.equal(draft.lines.reduce((sum, l) => sum + Number(l.quantity), 0), 5, 'the draft bills 5, not 10');
    await prisma.invoiceLine.deleteMany({ where: { invoiceId: draft.id } });
    await prisma.invoice.delete({ where: { id: draft.id } });
  });

  await t.test('Z7. A step of the route (pick) cannot be returned: it would count as goods coming back from the customer', async () => {
    const pick = await (await fetch(`${BASE_URL}/inventory/operations/${pickOpId}`, { headers: headers() })).json();
    assert.equal(pick.status, 'DONE');
    const res = await fetch(`${BASE_URL}/inventory/operations/${pickOpId}/return`, {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify({ lines: [{ lineId: pick.lines[0].id, quantity: 1 }] }),
    });
    const body = await res.json().catch(() => ({}));
    assert.equal(res.status, 400, `return of a pick: ${res.status} ${JSON.stringify(body)}`);
    assert.match(JSON.stringify(body), /pick, pack or storage step/);
    assert.equal(await prisma.stockOperation.count({ where: { returnOfId: pickOpId } }), 0, 'no return document was made');
  });

  await t.test('8. Query Stock Moves Analysis reporting API', async () => {
    const res = await fetch(`${BASE_URL}/inventory/reports/moves-analysis`, {
      headers: headers(),
    });
    assert.strictEqual(res.status, 200, `Moves analysis failed: ${await res.clone().text()}`);
    const data = await res.json();

    assert.ok(data.kpis, 'KPIs object must exist');
    assert.ok(typeof data.kpis.totalMovements === 'number');
    assert.ok(typeof data.kpis.totalInQty === 'number');
    assert.ok(typeof data.kpis.totalOutQty === 'number');
    assert.ok(typeof data.kpis.turnoverRate === 'number');

    assert.ok(Array.isArray(data.monthlyTrajectory), 'monthlyTrajectory must be an array');
    assert.ok(Array.isArray(data.categoryBreakdown), 'categoryBreakdown must be an array');
    assert.ok(Array.isArray(data.productBreakdown), 'productBreakdown must be an array');
    assert.ok(Array.isArray(data.warehouseBreakdown), 'warehouseBreakdown must be an array');
  });
});

