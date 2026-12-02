// Phase 10 — Inventory & Warehouse Management E2E suite.
//
// Runs against an API instance connected to an ISOLATED database, e.g.:
//   DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:5432/nusa_erp_test PORT=4100 node dist/main.js
//   DATABASE_URL=...nusa_erp_test API_URL=http://127.0.0.1:4100/api/v1 node --test test/inventory.e2e.mjs
// Every run creates its own products and warehouses (unique tag), so runs are repeatable without resets.
import test from 'node:test';
import assert from 'node:assert/strict';
import { moduleToggler } from './support/modules.mjs';
import { PrismaClient } from '@prisma/client';

const BASE_URL = process.env.API_URL || 'http://127.0.0.1:4100/api/v1';
if (!/_test\b|_test\?/.test(process.env.DATABASE_URL || '')) {
  throw new Error('inventory.e2e.mjs refuses to run: DATABASE_URL must point to an isolated *_test database.');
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
  let data = null;
  try {
    data = await res.json();
  } catch {}
  return { status: res.status, data };
}

async function login(email, password) {
  const r = await api('POST', '/auth/login', { body: { email, password } });
  assert.equal(r.status, 200, `login ${email} failed`);
  return r.data;
}

const ok = (r, msg) => assert.ok(r.status >= 200 && r.status < 300, `${msg}: HTTP ${r.status} ${JSON.stringify(r.data)}`);
const message = (r) => JSON.stringify(r.data);

test('Nusa ERP — Inventory & Warehouse Management E2E (Phase 10)', async (t) => {
  const ctx = {};
  t.after(async () => {
    // Leave the module enabled for the next run
    if (ctx.tenantId) {
      await prisma.moduleInstallation.updateMany({
        where: { tenantId: ctx.tenantId, moduleId: 'inventory' },
        data: { status: 'INSTALLED' },
      });
    }
    await prisma.$disconnect();
  });

  const summary = async (productId, token = ctx.admin) => {
    const r = await api('GET', `/inventory/products/${productId}/stock-summary`, { token });
    ok(r, 'stock summary');
    return r.data;
  };
  const createOp = (body, token = ctx.admin) => api('POST', '/inventory/operations', { token, body });
  const getOp = (id, token = ctx.admin) => api('GET', `/inventory/operations/${id}`, { token });
  const validateOp = async (id, lines, extra = {}, token = ctx.admin) => {
    const current = await getOp(id, token);
    return api('POST', `/inventory/operations/${id}/validate`, {
      token,
      body: { version: current.data?.version ?? 1, lines, ...extra },
    });
  };

  await t.test('01. Unauthenticated requests are rejected', async () => {
    for (const path of ['/inventory/overview', '/inventory/warehouses', '/inventory/operations', '/inventory/stock']) {
      const r = await api('GET', path);
      assert.equal(r.status, 401, path);
    }
  });

  await t.test('02. Sessions and fixtures', async () => {
    const admin = await login('admin@nusa.erp', 'Admin123!');
    ctx.admin = admin.token;
    ctx.tenantId = admin.session.tenant.id;
    ctx.hqId = admin.session.activeCompany.id;

    const staff = await login('staff@nusa.erp', 'Staff123!');
    ctx.staff = staff.token;
    ctx.jktId = staff.session.activeCompany.id;
    assert.notEqual(ctx.jktId, ctx.hqId);

    const adminJkt = await login('admin@nusa.erp', 'Admin123!');
    ctx.adminJkt = adminJkt.token;
    ok(await api('POST', '/auth/switch-company', { token: ctx.adminJkt, body: { companyId: ctx.jktId } }), 'switch company');

    await prisma.moduleInstallation.upsert({
      where: { tenantId_moduleId: { tenantId: ctx.tenantId, moduleId: 'inventory' } },
      update: { status: 'INSTALLED' },
      create: { tenantId: ctx.tenantId, moduleId: 'inventory', installedVersion: '1.0.0', status: 'INSTALLED' },
    });

    const uoms = await prisma.uom.findMany({ where: { tenantId: ctx.tenantId } });
    const uom = (symbol) => uoms.find((u) => u.symbol === symbol);
    ctx.pcs = uom('pcs').id;
    ctx.dozen = uom('dozen').id;
    // The seeded dozen counts whole dozens (Odoo rounds quantities to the unit); this suite receives half a dozen
    await prisma.uom.update({ where: { id: ctx.dozen }, data: { roundingPrecision: 0.1 } });
    ctx.kg = uom('kg').id;
    ctx.gram = uom('g').id;
    ctx.serviceUom = uom('service').id;

    const product = (companyId, name, baseUomId, productType = 'GOODS') =>
      prisma.product.create({
        data: {
          tenantId: ctx.tenantId,
          companyId,
          name: `${name} ${TAG}`,
          internalReference: `INV-${TAG}-${name.slice(0, 3).toUpperCase()}`,
          productType,
          baseUomId,
          salePrice: 1000,
          purchasePrice: 500,
        },
      });
    ctx.productP = (await product(ctx.hqId, 'Pcs Item', ctx.pcs)).id;
    ctx.productK = (await product(ctx.hqId, 'Kg Item', ctx.kg)).id;
    ctx.productS = (await product(ctx.hqId, 'Service Item', ctx.serviceUom, 'SERVICE')).id;
    ctx.productJ = (await product(ctx.jktId, 'Jkt Item', ctx.pcs)).id;

    const partner = await prisma.contact.create({
      data: { tenantId: ctx.tenantId, companyId: ctx.hqId, type: 'COMPANY', name: `Mitra Gudang ${TAG}`, isCustomer: true, isVendor: true },
    });
    ctx.partnerId = partner.id;
  });

  await t.test('03. Warehouse creation, validation and permissions', async () => {
    const r = await api('POST', '/inventory/warehouses', { token: ctx.admin, body: { name: `Gudang A ${TAG}`, code: `A${TAG}` } });
    ok(r, 'create warehouse A');
    assert.equal(r.data.code, `A${TAG}`);
    assert.equal(r.data.stockLocationCode, `A${TAG}/STOCK`);
    ctx.whA = r.data.id;
    ctx.locA = r.data.stockLocationId;

    const b = await api('POST', '/inventory/warehouses', { token: ctx.admin, body: { name: `Gudang B ${TAG}`, code: `b${TAG}` } });
    ok(b, 'create warehouse B');
    assert.equal(b.data.code, `B${TAG}`, 'codes are normalized to upper case');
    ctx.whB = b.data.id;
    ctx.locB = b.data.stockLocationId;

    const dup = await api('POST', '/inventory/warehouses', { token: ctx.admin, body: { name: 'Dup', code: `a${TAG}` } });
    assert.equal(dup.status, 409, 'duplicate code within company is rejected');

    const bad = await api('POST', '/inventory/warehouses', { token: ctx.admin, body: { name: 'Bad', code: 'WAY TOO LONG CODE' } });
    assert.equal(bad.status, 400);

    const staff = await api('POST', '/inventory/warehouses', { token: ctx.staff, body: { name: 'Staff WH', code: `S${TAG}` } });
    assert.equal(staff.status, 403, 'employee lacks inventory.warehouses.manage');

    const virtuals = await api('GET', '/inventory/locations?type=SUPPLIER', { token: ctx.admin });
    ok(virtuals, 'list virtual');
    assert.equal(virtuals.data.length, 1, 'one virtual supplier location per company');
  });

  await t.test('04. Location hierarchy rules', async () => {
    const shelf = await api('POST', '/inventory/locations', {
      token: ctx.admin,
      body: { name: 'Rak 1', code: 'R1', type: 'INTERNAL', warehouseId: ctx.whA, parentId: ctx.locA },
    });
    ok(shelf, 'create shelf');
    assert.equal(shelf.data.code, `A${TAG}/STOCK/R1`);
    const bin = await api('POST', '/inventory/locations', {
      token: ctx.admin,
      body: { name: 'Bin 1', code: 'B1', type: 'INTERNAL', warehouseId: ctx.whA, parentId: shelf.data.id },
    });
    ok(bin, 'create bin');
    ctx.locBin = bin.data.id;
    ctx.locShelf = shelf.data.id;

    const cycle = await api('PUT', `/inventory/locations/${shelf.data.id}`, { token: ctx.admin, body: { parentId: bin.data.id } });
    assert.equal(cycle.status, 400, `circular hierarchy rejected: ${message(cycle)}`);
    const self = await api('PUT', `/inventory/locations/${shelf.data.id}`, { token: ctx.admin, body: { parentId: shelf.data.id } });
    assert.equal(self.status, 400);

    const otherWarehouseParent = await api('POST', '/inventory/locations', {
      token: ctx.admin,
      body: { name: 'X', code: 'X1', type: 'INTERNAL', warehouseId: ctx.whB, parentId: ctx.locA },
    });
    assert.equal(otherWarehouseParent.status, 400, 'parent must be in the same warehouse');

    const virtual = await api('POST', '/inventory/locations', {
      token: ctx.admin,
      body: { name: 'Fake supplier', code: 'SUP', type: 'SUPPLIER' },
    });
    assert.equal(virtual.status, 400, 'virtual locations are system-managed');

    const noWarehouse = await api('POST', '/inventory/locations', { token: ctx.admin, body: { name: 'Lost', code: 'L1', type: 'INTERNAL' } });
    assert.equal(noWarehouse.status, 400, 'internal location requires a warehouse');
  });

  await t.test('05. Cross-company references are rejected', async () => {
    const cross = await api('POST', '/inventory/locations', {
      token: ctx.adminJkt,
      body: { name: 'Cross', code: 'C1', type: 'INTERNAL', warehouseId: ctx.whA },
    });
    assert.equal(cross.status, 400, 'JKT01 cannot attach locations to an HQ warehouse');
    assert.equal((await api('GET', `/inventory/warehouses/${ctx.whA}`, { token: ctx.adminJkt })).status, 404);
    assert.equal((await api('GET', `/inventory/locations/${ctx.locA}`, { token: ctx.staff })).status, 404);

    const op = await createOp(
      { type: 'RECEIPT', destinationLocationId: ctx.locA, lines: [{ productId: ctx.productJ, uomId: ctx.pcs, plannedQuantity: 1 }] },
      ctx.adminJkt,
    );
    assert.equal(op.status, 400, 'JKT01 cannot receive into an HQ location');
    const foreignProduct = await createOp({
      type: 'RECEIPT',
      destinationLocationId: ctx.locA,
      lines: [{ productId: ctx.productJ, uomId: ctx.pcs, plannedQuantity: 1 }],
    });
    assert.equal(foreignProduct.status, 400, 'HQ cannot move a JKT01 product');
  });

  await t.test('06. Service products and incompatible UoMs cannot be stocked', async () => {
    const service = await createOp({
      type: 'RECEIPT',
      destinationLocationId: ctx.locA,
      lines: [{ productId: ctx.productS, uomId: ctx.serviceUom, plannedQuantity: 1 }],
    });
    assert.equal(service.status, 400, message(service));
    const wrongUom = await createOp({
      type: 'RECEIPT',
      destinationLocationId: ctx.locA,
      lines: [{ productId: ctx.productP, uomId: ctx.kg, plannedQuantity: 1 }],
    });
    assert.equal(wrongUom.status, 400, message(wrongUom));
    const tooPrecise = await createOp({
      type: 'RECEIPT',
      destinationLocationId: ctx.locA,
      lines: [{ productId: ctx.productP, uomId: ctx.pcs, plannedQuantity: 1.23456 }],
    });
    assert.equal(tooPrecise.status, 400, 'more than 4 decimals rejected');
  });

  await t.test('07. Goods receipt: draft has no stock effect, validation posts once, decimals are exact', async () => {
    const r = await createOp({
      type: 'RECEIPT',
      destinationLocationId: ctx.locA,
      partnerId: ctx.partnerId,
      lines: [
        { productId: ctx.productP, uomId: ctx.pcs, plannedQuantity: 10 },
        { productId: ctx.productK, uomId: ctx.gram, plannedQuantity: 2500.5 },
      ],
    });
    ok(r, 'create receipt');
    assert.equal(r.data.status, 'DRAFT');
    assert.match(r.data.documentNumber, /^IN\/\d{4}\/\d{6}$/);
    ctx.receipt1 = r.data;
    assert.equal((await summary(ctx.productP)).onHand, '0', 'draft does not change stock');

    const v = await validateOp(r.data.id, r.data.lines.map((l) => ({ lineId: l.id, doneQuantity: Number(l.plannedQuantity) })));
    ok(v, 'validate receipt');
    assert.equal(v.data.operation.status, 'DONE');
    assert.equal(v.data.backorder, null);

    const p = await summary(ctx.productP);
    assert.equal(p.onHand, '10');
    assert.equal(p.movementCount, 1);
    const k = await summary(ctx.productK);
    assert.equal(k.onHand, '2.5005', '2500.5 g = 2.5005 kg exactly');
    assert.equal(k.baseUomSymbol, 'kg');

    const again = await api('POST', `/inventory/operations/${r.data.id}/validate`, { token: ctx.admin, body: { version: v.data.operation.version } });
    assert.equal(again.status, 409, 'posted operations cannot be posted again');
    const stale = await api('POST', `/inventory/operations/${r.data.id}/validate`, { token: ctx.admin, body: { version: 1 } });
    assert.equal(stale.status, 409);
    assert.equal((await summary(ctx.productP)).onHand, '10', 'no double posting');

    const edit = await api('PUT', `/inventory/operations/${r.data.id}`, { token: ctx.admin, body: { version: v.data.operation.version, notes: 'x' } });
    assert.equal(edit.status, 400, 'done operations are immutable');
    const del = await api('DELETE', `/inventory/movements/${r.data.id}`, { token: ctx.admin });
    assert.equal(del.status, 404, 'no endpoint can delete ledger rows');
  });

  await t.test('08. Insufficient stock and negative stock are rejected', async () => {
    const d = await createOp({ type: 'DELIVERY', sourceLocationId: ctx.locA, lines: [{ productId: ctx.productP, uomId: ctx.pcs, plannedQuantity: 11 }] });
    ok(d, 'create delivery');
    const v = await validateOp(d.data.id, [{ lineId: d.data.lines[0].id, doneQuantity: 11 }]);
    assert.equal(v.status, 400);
    assert.match(v.data.message, /Insufficient stock/);
    assert.match(v.data.message, /available 10 pcs, required 11 pcs/);
    assert.equal((await summary(ctx.productP)).onHand, '10');
    ctx.cancelMe = d.data.id;

    const empty = await validateOp(d.data.id, [{ lineId: d.data.lines[0].id, doneQuantity: 0 }]);
    assert.equal(empty.status, 400, 'validation requires a processed quantity');
  });

  await t.test('09. Concurrent stock deduction: only one of two competing deliveries posts', async () => {
    const mk = () => createOp({ type: 'DELIVERY', sourceLocationId: ctx.locA, lines: [{ productId: ctx.productP, uomId: ctx.pcs, plannedQuantity: 7 }] });
    const [a, b] = await Promise.all([mk(), mk()]);
    ok(a, 'delivery a');
    ok(b, 'delivery b');
    const results = await Promise.all(
      [a.data, b.data].map((op) =>
        api('POST', `/inventory/operations/${op.id}/validate`, {
          token: ctx.admin,
          body: { version: op.version, lines: [{ lineId: op.lines[0].id, doneQuantity: 7 }] },
        }),
      ),
    );
    const statuses = results.map((r) => r.status).sort();
    assert.deepEqual(statuses, [201, 400], `exactly one validation must win: ${JSON.stringify(results.map((r) => r.data?.message ?? r.status))}`);
    assert.equal((await summary(ctx.productP)).onHand, '3', 'stock never goes negative');

    // Same operation validated twice concurrently
    const c = await createOp({ type: 'RECEIPT', destinationLocationId: ctx.locA, lines: [{ productId: ctx.productK, uomId: ctx.kg, plannedQuantity: 1 }] });
    const twice = await Promise.all(
      [1, 2].map(() =>
        api('POST', `/inventory/operations/${c.data.id}/validate`, {
          token: ctx.admin,
          body: { version: c.data.version, lines: [{ lineId: c.data.lines[0].id, doneQuantity: 1 }] },
        }),
      ),
    );
    assert.deepEqual(twice.map((r) => r.status).sort(), [201, 409], 'duplicate concurrent posting rejected');
    assert.equal((await summary(ctx.productK)).onHand, '3.5005');
  });

  await t.test('10. Reservations block competing operations and are released', async () => {
    const d = await createOp({ type: 'DELIVERY', sourceLocationId: ctx.locA, lines: [{ productId: ctx.productP, uomId: ctx.pcs, plannedQuantity: 3 }] });
    ok(d, 'create delivery to reserve');
    const ready = await api('POST', `/inventory/operations/${d.data.id}/ready`, { token: ctx.admin, body: { version: d.data.version } });
    ok(ready, 'mark ready');
    assert.equal(ready.data.status, 'READY');
    assert.equal(ready.data.isReserved, true);
    assert.equal(ready.data.lines[0].reservedQuantity, '3');
    ctx.reservedDelivery = d.data.id;

    const s = await summary(ctx.productP);
    assert.deepEqual([s.onHand, s.reserved, s.available], ['3', '3', '0']);

    const tr = await createOp({
      type: 'INTERNAL_TRANSFER',
      sourceLocationId: ctx.locA,
      destinationLocationId: ctx.locB,
      lines: [{ productId: ctx.productP, uomId: ctx.pcs, plannedQuantity: 1 }],
    });
    ok(tr, 'create transfer');
    assert.match(tr.data.documentNumber, /^INT\//);
    // Asking for stock that is already reserved elsewhere does not fail: the draft waits (nothing is reserved for it)
    const reserveWait = await api('POST', `/inventory/operations/${tr.data.id}/ready`, { token: ctx.admin, body: { version: tr.data.version } });
    ok(reserveWait, 'reserve against reserved stock waits');
    assert.equal(reserveWait.data.status, 'DRAFT');
    assert.equal(reserveWait.data.isWaiting, true);
    assert.equal(reserveWait.data.isReserved, false);
    const validateConflict = await validateOp(tr.data.id, [{ lineId: tr.data.lines[0].id, doneQuantity: 1 }]);
    assert.equal(validateConflict.status, 400, 'reserved stock cannot be taken by another operation');

    const editReady = await api('PUT', `/inventory/operations/${d.data.id}`, { token: ctx.admin, body: { version: ready.data.version, notes: 'x' } });
    assert.equal(editReady.status, 400, 'reserved operation must be unreserved before editing');

    const un = await api('POST', `/inventory/operations/${d.data.id}/unreserve`, { token: ctx.admin, body: { version: ready.data.version } });
    ok(un, 'unreserve');
    assert.equal(un.data.status, 'DRAFT');
    // The freed stock goes to the waiting transfer by itself
    assert.equal((await summary(ctx.productP)).reserved, '1');
    assert.equal((await getOp(tr.data.id)).data.status, 'READY');
    ctx.transfer = tr.data.id;
  });

  await t.test('11. Internal transfer moves stock without changing company totals', async () => {
    const before = await summary(ctx.productP);
    const v = await validateOp(ctx.transfer, [{ lineId: (await getOp(ctx.transfer)).data.lines[0].id, doneQuantity: 1 }]);
    ok(v, 'validate transfer');
    const after = await summary(ctx.productP);
    assert.equal(after.onHand, before.onHand, 'transfers do not double count');

    const byLoc = await api('GET', `/inventory/stock?groupBy=location&productId=${ctx.productP}`, { token: ctx.admin });
    ok(byLoc, 'stock by location');
    const at = (loc) => byLoc.data.items.find((i) => i.locationId === loc)?.onHand;
    assert.equal(at(ctx.locA), '2');
    assert.equal(at(ctx.locB), '1');

    const byWh = await api('GET', `/inventory/stock?groupBy=warehouse&productId=${ctx.productP}`, { token: ctx.admin });
    ok(byWh, 'stock by warehouse');
    assert.equal(byWh.data.items.find((i) => i.warehouseId === ctx.whA)?.onHand, '2');
    assert.equal(byWh.data.items.find((i) => i.warehouseId === ctx.whB)?.onHand, '1');

    const same = await createOp({
      type: 'INTERNAL_TRANSFER',
      sourceLocationId: ctx.locA,
      destinationLocationId: ctx.locA,
      lines: [{ productId: ctx.productP, uomId: ctx.pcs, plannedQuantity: 1 }],
    });
    assert.equal(same.status, 400, 'source and destination must differ');
  });

  await t.test('12. Stock adjustments compute the difference server-side', async () => {
    const noReason = await createOp({ type: 'ADJUSTMENT', destinationLocationId: ctx.locA, lines: [{ productId: ctx.productP, uomId: ctx.pcs, plannedQuantity: 0, countedQuantity: 5 }] });
    assert.equal(noReason.status, 400, 'reason required');

    const staffAdj = await createOp(
      { type: 'ADJUSTMENT', adjustmentReason: 'COUNT_CORRECTION', lines: [{ productId: ctx.productJ, uomId: ctx.pcs, plannedQuantity: 0, countedQuantity: 1 }] },
      ctx.staff,
    );
    assert.equal(staffAdj.status, 403, 'employee lacks inventory.adjustments.manage');

    const adj = await createOp({
      type: 'ADJUSTMENT',
      adjustmentReason: 'COUNT_CORRECTION',
      destinationLocationId: ctx.locA,
      lines: [
        { productId: ctx.productP, uomId: ctx.pcs, plannedQuantity: 0, countedQuantity: 5 },
        { productId: ctx.productK, uomId: ctx.kg, plannedQuantity: 0, countedQuantity: 1 },
      ],
    });
    ok(adj, 'create adjustment');
    assert.match(adj.data.documentNumber, /^ADJ\//);

    // Stock changes between counting and posting: the difference must use the stock at posting time
    const extra = await createOp({ type: 'RECEIPT', destinationLocationId: ctx.locA, lines: [{ productId: ctx.productP, uomId: ctx.pcs, plannedQuantity: 1 }] });
    ok(await validateOp(extra.data.id, [{ lineId: extra.data.lines[0].id, doneQuantity: 1 }]), 'receipt before adjustment');

    const v = await validateOp(adj.data.id, []);
    ok(v, 'validate adjustment');
    const lines = v.data.operation.lines;
    assert.equal(lines.find((l) => l.productId === ctx.productP).postedBaseQuantity, '2', 'counted 5 − on hand 3 = +2');
    assert.equal(lines.find((l) => l.productId === ctx.productK).postedBaseQuantity, '-2.5005', 'counted 1 − on hand 3.5005 = −2.5005');

    const byLoc = await api('GET', `/inventory/stock?groupBy=location&productId=${ctx.productP}`, { token: ctx.admin });
    assert.equal(byLoc.data.items.find((i) => i.locationId === ctx.locA)?.onHand, '5');
    assert.equal((await summary(ctx.productK)).onHand, '1');

    const dup = await api('POST', `/inventory/operations/${adj.data.id}/validate`, { token: ctx.admin, body: { version: v.data.operation.version } });
    assert.equal(dup.status, 409, 'adjustments cannot be applied twice');

    const duplicateLines = await createOp({
      type: 'ADJUSTMENT',
      adjustmentReason: 'OTHER',
      destinationLocationId: ctx.locA,
      lines: [
        { productId: ctx.productP, uomId: ctx.pcs, plannedQuantity: 0, countedQuantity: 1 },
        { productId: ctx.productP, uomId: ctx.pcs, plannedQuantity: 0, countedQuantity: 2 },
      ],
    });
    assert.equal(duplicateLines.status, 400);
  });

  await t.test('13. Purchase integration: idempotent receipt, UoM conversion, partial receipts, over-receipt rejection', async () => {
    const po = await api('POST', '/purchase/orders', {
      token: ctx.admin,
      body: { vendorId: ctx.partnerId, lines: [{ productId: ctx.productP, quantity: 1, uomId: ctx.dozen, unitPrice: 6000 }] },
    });
    ok(po, 'create PO');
    ctx.poId = po.data.id;
    const before = Number((await summary(ctx.productP)).onHand);

    ok(await api('POST', `/purchase/orders/${ctx.poId}/confirm`, { token: ctx.admin }), 'confirm PO');
    assert.equal(Number((await summary(ctx.productP)).onHand), before, 'confirming a PO does not add stock');

    let linked = await api('GET', `/inventory/integrations/purchase-orders/${ctx.poId}`, { token: ctx.admin });
    ok(linked, 'PO summary');
    assert.equal(linked.data.count, 1, 'receipt generated on confirmation');
    const receiptId = linked.data.operations[0].id;

    const again = await api('POST', `/inventory/integrations/purchase-orders/${ctx.poId}/receipt`, { token: ctx.admin });
    ok(again, 'ensure receipt');
    assert.equal(again.data.created, false);
    assert.equal(again.data.operation.id, receiptId, 'repeated generation returns the same open receipt');
    assert.equal((await api('POST', `/purchase/orders/${ctx.poId}/confirm`, { token: ctx.admin })).status, 400, 'PO cannot be confirmed twice');
    linked = await api('GET', `/inventory/integrations/purchase-orders/${ctx.poId}`, { token: ctx.admin });
    assert.equal(linked.data.count, 1, 'no duplicate receipts');

    const receipt = (await getOp(receiptId)).data;
    assert.equal(receipt.partnerId, ctx.partnerId);
    assert.equal(receipt.lines[0].uomSymbol, 'dozen');
    assert.equal(receipt.lines[0].plannedQuantity, '1');
    assert.ok(receipt.lines[0].purchaseOrderLineId, 'line linked to the PO line');

    const over = await validateOp(receiptId, [{ lineId: receipt.lines[0].id, doneQuantity: 1.5 }]);
    assert.equal(over.status, 400, `over-receipt rejected: ${message(over)}`);

    const partial = await validateOp(receiptId, [{ lineId: receipt.lines[0].id, doneQuantity: 0.5 }]);
    ok(partial, 'partial receipt');
    assert.equal(Number((await summary(ctx.productP)).onHand), before + 6, '0.5 dozen = 6 pcs');
    assert.ok(partial.data.backorder, 'backorder created for the remainder');

    const bo = (await getOp(partial.data.backorder.id)).data;
    assert.equal(bo.lines[0].plannedQuantity, '0.5');
    assert.equal(bo.backorderOf.id, receiptId);
    const overBo = await validateOp(bo.id, [{ lineId: bo.lines[0].id, doneQuantity: 0.6 }]);
    assert.equal(overBo.status, 400, 'cumulative receipts may not exceed the ordered quantity');
    ok(await validateOp(bo.id, [{ lineId: bo.lines[0].id, doneQuantity: 0.5 }]), 'receive remainder');
    assert.equal(Number((await summary(ctx.productP)).onHand), before + 12);

    linked = await api('GET', `/inventory/integrations/purchase-orders/${ctx.poId}`, { token: ctx.admin });
    assert.deepEqual([linked.data.count, linked.data.done, linked.data.open], [2, 2, 0], 'multiple receipts per PO');
    const done = await api('POST', `/inventory/integrations/purchase-orders/${ctx.poId}/receipt`, { token: ctx.admin });
    ok(done, 'ensure on fully received PO');
    assert.equal(done.data.operation, null, 'nothing outstanding');
  });

  await t.test('14. Sales integration: service lines skipped, partial and multiple deliveries, over-delivery rejected', async () => {
    const so = await api('POST', '/sales/orders', {
      token: ctx.admin,
      body: {
        customerId: ctx.partnerId,
        lines: [
          { productId: ctx.productP, quantity: 4, uomId: ctx.pcs, unitPrice: 1000 },
          { productId: ctx.productS, quantity: 1, uomId: ctx.serviceUom, unitPrice: 5000 },
        ],
      },
    });
    ok(so, 'create SO');
    ctx.soId = so.data.id;
    const before = Number((await summary(ctx.productP)).onHand);
    ok(await api('POST', `/sales/orders/${ctx.soId}/confirm`, { token: ctx.admin }), 'confirm SO');
    assert.equal(Number((await summary(ctx.productP)).onHand), before, 'confirming an SO does not reduce stock');

    const linked = await api('GET', `/inventory/integrations/sales-orders/${ctx.soId}`, { token: ctx.admin });
    assert.equal(linked.data.count, 1);
    const delivery = (await getOp(linked.data.operations[0].id)).data;
    assert.equal(delivery.type, 'DELIVERY');
    assert.equal(delivery.lines.length, 1, 'service line is not delivered');
    assert.equal(delivery.originDocumentNumber, so.data.documentNumber);

    const partial = await validateOp(delivery.id, [{ lineId: delivery.lines[0].id, doneQuantity: 2 }], { createBackorder: false });
    ok(partial, 'partial delivery without backorder');
    assert.equal(partial.data.backorder, null);
    assert.equal(Number((await summary(ctx.productP)).onHand), before - 2);

    const second = await api('POST', `/inventory/integrations/sales-orders/${ctx.soId}/delivery`, { token: ctx.admin });
    ok(second, 'second delivery for remaining quantity');
    assert.equal(second.data.created, true);
    const d2 = (await getOp(second.data.operation.id)).data;
    assert.equal(d2.lines[0].plannedQuantity, '2');

    const over = await validateOp(d2.id, [{ lineId: d2.lines[0].id, doneQuantity: 3 }]);
    assert.equal(over.status, 400, `overshipping rejected: ${message(over)}`);
    ok(await validateOp(d2.id, [{ lineId: d2.lines[0].id, doneQuantity: 2 }]), 'deliver remainder');
    const final = await api('GET', `/inventory/integrations/sales-orders/${ctx.soId}`, { token: ctx.admin });
    assert.deepEqual([final.data.count, final.data.done], [2, 2]);

    const so2 = await api('POST', '/sales/orders', {
      token: ctx.admin,
      body: { customerId: ctx.partnerId, lines: [{ productId: ctx.productP, quantity: 1, uomId: ctx.pcs, unitPrice: 1000 }] },
    });
    ok(await api('POST', `/sales/orders/${so2.data.id}/confirm`, { token: ctx.admin }), 'confirm SO2');
    ok(await api('POST', `/sales/orders/${so2.data.id}/cancel`, { token: ctx.admin, body: { reason: 'Batal oleh pelanggan' } }), 'cancel SO2');
    const cancelled = await api('GET', `/inventory/integrations/sales-orders/${so2.data.id}`, { token: ctx.admin });
    assert.deepEqual([cancelled.data.count, cancelled.data.cancelled], [1, 1], 'open delivery cancelled with its order');
  });

  await t.test('15. Company and tenant isolation', async () => {
    const hqOp = await api('GET', `/inventory/operations/${ctx.receipt1.id}`, { token: ctx.staff });
    assert.equal(hqOp.status, 404, 'JKT01 user cannot read HQ operations');
    const list = await api('GET', '/inventory/operations?limit=200', { token: ctx.staff });
    ok(list, 'staff list');
    assert.ok(list.data.items.every((o) => o.id !== ctx.receipt1.id));
    assert.equal((await api('GET', `/inventory/products/${ctx.productP}/stock-summary`, { token: ctx.staff })).status, 404);
    assert.equal((await api('GET', `/inventory/integrations/sales-orders/${ctx.soId}`, { token: ctx.staff })).data.count, 0);
    const movements = await api('GET', `/inventory/movements?productId=${ctx.productP}`, { token: ctx.staff });
    assert.equal(movements.data.total, 0);

    const otherTenant = await prisma.tenant.create({ data: { slug: `inv-test-${TAG.toLowerCase()}`, name: `Tenant ${TAG}` } });
    const otherCompany = await prisma.company.create({ data: { tenantId: otherTenant.id, code: 'X', name: 'Other' } });
    const foreign = await prisma.warehouse.create({ data: { tenantId: otherTenant.id, companyId: otherCompany.id, name: 'Foreign', code: 'F' } });
    assert.equal((await api('GET', `/inventory/warehouses/${foreign.id}`, { token: ctx.admin })).status, 404, 'other tenant is invisible');
    await prisma.warehouse.delete({ where: { id: foreign.id } });
    await prisma.company.delete({ where: { id: otherCompany.id } });
    await prisma.tenant.delete({ where: { id: otherTenant.id } });
  });

  await t.test('16. Permission-aware operations', async () => {
    const receipt = await createOp({ type: 'RECEIPT', lines: [{ productId: ctx.productJ, uomId: ctx.pcs, plannedQuantity: 1 }] }, ctx.staff);
    // JKT01 has no warehouse yet: creation must explain the missing prerequisite
    if (receipt.status === 400) assert.match(receipt.data.message, /There is no active warehouse/);

    const wh = await api('POST', '/inventory/warehouses', { token: ctx.adminJkt, body: { name: `Gudang Jkt ${TAG}`, code: `J${TAG}` } });
    ok(wh, 'JKT01 warehouse');
    const wh2 = await api('POST', '/inventory/warehouses', { token: ctx.adminJkt, body: { name: `Gudang Jkt2 ${TAG}`, code: `K${TAG}` } });
    ok(wh2, 'JKT01 warehouse 2');

    const staffReceipt = await createOp(
      { type: 'RECEIPT', destinationLocationId: wh.data.stockLocationId, lines: [{ productId: ctx.productJ, uomId: ctx.pcs, plannedQuantity: 2 }] },
      ctx.staff,
    );
    ok(staffReceipt, 'employee can create receipts');
    ok(await validateOp(staffReceipt.data.id, [{ lineId: staffReceipt.data.lines[0].id, doneQuantity: 2 }], {}, ctx.staff), 'employee validates receipt');

    const tr = await createOp(
      {
        type: 'INTERNAL_TRANSFER',
        sourceLocationId: wh.data.stockLocationId,
        destinationLocationId: wh2.data.stockLocationId,
        lines: [{ productId: ctx.productJ, uomId: ctx.pcs, plannedQuantity: 1 }],
      },
      ctx.staff,
    );
    ok(tr, 'employee creates transfer draft');
    const v = await validateOp(tr.data.id, [{ lineId: tr.data.lines[0].id, doneQuantity: 1 }], {}, ctx.staff);
    assert.equal(v.status, 403, 'employee lacks inventory.transfers.validate');
    const c = await api('POST', `/inventory/operations/${tr.data.id}/cancel`, { token: ctx.staff, body: { version: tr.data.version, reason: 'Tidak jadi' } });
    assert.equal(c.status, 403, 'employee lacks inventory.manage');
    ok(await validateOp(tr.data.id, [{ lineId: tr.data.lines[0].id, doneQuantity: 1 }], {}, ctx.adminJkt), 'admin validates transfer');

    const cancel = await api('POST', `/inventory/operations/${ctx.cancelMe}/cancel`, {
      token: ctx.admin,
      body: { version: (await getOp(ctx.cancelMe)).data.version, reason: 'Stok tidak cukup' },
    });
    ok(cancel, 'admin cancels');
    assert.equal(cancel.data.status, 'CANCELLED');
    const afterCancel = await validateOp(ctx.cancelMe, [{ lineId: cancel.data.lines[0].id, doneQuantity: 1 }]);
    assert.equal(afterCancel.status, 409, 'cancelled operations cannot be posted');
  });

  await t.test('17. Audit trail records actor and stock movements are queryable', async () => {
    const audits = await prisma.auditLog.findMany({
      where: { tenantId: ctx.tenantId, entityId: ctx.receipt1.id, action: { startsWith: 'inventory.operation.' } },
      orderBy: { timestamp: 'asc' },
    });
    assert.deepEqual(audits.map((a) => a.action), ['inventory.operation.created', 'inventory.operation.validated']);
    assert.ok(audits.every((a) => a.userId), 'actor is recorded');
    assert.ok(audits.every((a) => a.companyId === ctx.hqId));

    const movements = await api('GET', `/inventory/movements?productId=${ctx.productP}&limit=2&page=1`, { token: ctx.admin });
    ok(movements, 'movements');
    assert.equal(movements.data.items.length, 2);
    assert.ok(movements.data.total >= 8);
    const all = await api('GET', `/inventory/movements?productId=${ctx.productP}&limit=200`, { token: ctx.admin });
    // Ledger consistency: summing movements over owned locations equals the reported on-hand
    const locs = await prisma.stockLocation.findMany({ where: { companyId: ctx.hqId }, select: { code: true, type: true } });
    const owned = new Set(locs.filter((l) => l.type === 'INTERNAL' || l.type === 'TRANSIT').map((l) => l.code));
    const net = all.data.items.reduce(
      (acc, m) => acc + (owned.has(m.destinationLocationCode) ? Number(m.baseQuantity) : 0) - (owned.has(m.sourceLocationCode) ? Number(m.baseQuantity) : 0),
      0,
    );
    assert.equal(net, Number((await summary(ctx.productP)).onHand));

    const dated = await api('GET', `/inventory/movements?productId=${ctx.productP}&dateFrom=2000-01-01&dateTo=2000-01-02`, { token: ctx.admin });
    assert.equal(dated.data.total, 0, 'date filter applied');

    const overview = await api('GET', '/inventory/overview', { token: ctx.admin });
    ok(overview, 'overview');
    assert.ok(overview.data.warehouseCount >= 2);
    assert.ok(overview.data.stockedProductCount >= 2);
  });

  await t.test('18. Archiving guards referenced locations', async () => {
    const blocked = await api('PUT', `/inventory/warehouses/${ctx.whA}`, { token: ctx.admin, body: { isActive: false } });
    assert.equal(blocked.status, 400, 'warehouse holding stock cannot be archived');
    const defaultLoc = await api('PUT', `/inventory/locations/${ctx.locA}`, { token: ctx.admin, body: { isActive: false } });
    assert.equal(defaultLoc.status, 400);
    const parentWithChild = await api('PUT', `/inventory/locations/${ctx.locShelf}`, { token: ctx.admin, body: { isActive: false } });
    assert.equal(parentWithChild.status, 400, 'location with active children cannot be archived');
    ok(await api('PUT', `/inventory/locations/${ctx.locBin}`, { token: ctx.admin, body: { isActive: false } }), 'empty location archived');
  });

  await t.test('19. Disabled Inventory module blocks access; Sales keeps working without it', async () => {
    const mods = moduleToggler((method, path) => api(method, path, { token: ctx.admin }));
    let so;
    try {
      ok(await mods.disableWithDependents('inventory'), 'disable inventory (and the modules that depend on it)');
      assert.equal((await api('GET', '/inventory/overview', { token: ctx.admin })).status, 403);

      so = await api('POST', '/sales/orders', {
        token: ctx.admin,
        body: { customerId: ctx.partnerId, lines: [{ productId: ctx.productP, quantity: 1, uomId: ctx.pcs, unitPrice: 1000 }] },
      });
      ok(so, 'create SO while inventory disabled');
      ok(await api('POST', `/sales/orders/${so.data.id}/confirm`, { token: ctx.admin }), 'confirm SO while inventory disabled');
      assert.equal(await prisma.stockOperation.count({ where: { salesOrderId: so.data.id } }), 0, 'no delivery generated');
    } finally {
      await mods.restore();
    }
    ok(await api('GET', '/inventory/overview', { token: ctx.admin }), 'access restored');
    const late = await api('POST', `/inventory/integrations/sales-orders/${so.data.id}/delivery`, { token: ctx.admin });
    ok(late, 'delivery can be generated after enabling');
    assert.equal(late.data.created, true);
  });
});
