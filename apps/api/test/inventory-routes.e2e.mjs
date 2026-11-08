// Multi-step warehouse routes (Odoo): pick -> pack -> ship deliveries and receive -> store receptions, chained documents,
// reservations along the chain, cancellation of the rest of a chain, backorders that keep travelling the route.
//
//   DATABASE_URL=...nusa_erp_test API_URL=http://127.0.0.1:4100/api/v1 node --test test/inventory-routes.e2e.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { PrismaClient } from '@prisma/client';

const BASE_URL = process.env.API_URL || 'http://127.0.0.1:4100/api/v1';
if (!/_test\b|_test\?/.test(process.env.DATABASE_URL || '')) {
  throw new Error('inventory-routes.e2e.mjs refuses to run: DATABASE_URL must point to an isolated *_test database.');
}

const prisma = new PrismaClient();
const TAG = Date.now().toString(36).slice(-5).toUpperCase();
let skuSeq = 0;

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
const sum = async (where) => Number((await prisma.stockMovement.aggregate({ where, _sum: { baseQuantity: true } }))._sum.baseQuantity ?? 0);

test('Warehouse routes E2E', async (t) => {
  const ctx = {};
  const A = () => ({ token: ctx.admin });
  const restore = [];

  t.after(async () => {
    try {
      for (const fn of restore.reverse()) await fn();
    } finally {
      await prisma.$disconnect();
    }
  });

  const onHand = async (productId, locationId) =>
    (await sum({ productId, destinationLocationId: locationId })) - (await sum({ productId, sourceLocationId: locationId }));
  const detail = async (id) => (await api('GET', `/inventory/operations/${id}`, A())).data;
  const validate = async (id, done) => {
    const o = await detail(id);
    return api('POST', `/inventory/operations/${id}/validate`, { ...A(), body: { version: o.version, lines: o.lines.map((l) => ({ lineId: l.id, doneQuantity: done ?? Number(l.plannedQuantity) })) } });
  };
  const steps = (where) => prisma.stockOperation.findMany({ where: { companyId: ctx.hq, ...where }, orderBy: [{ stepNumber: 'asc' }, { createdAt: 'asc' }], include: { lines: true } });
  const reservations = (operationId) => prisma.stockReservation.count({ where: { operationLine: { operationId }, status: 'ACTIVE' } });
  const goods = async (name) =>
    (await prisma.product.create({ data: { tenantId: ctx.tenantId, companyId: ctx.hq, name: `${name} ${TAG}`, internalReference: `RT-${TAG}-${++skuSeq}`, productType: 'GOODS', baseUomId: ctx.pcs, salePrice: 1000, purchasePrice: 500 } })).id;
  const receiveInto = async (productId, locationId, qty) => {
    const r = await api('POST', '/inventory/operations', { ...A(), body: { type: 'RECEIPT', destinationLocationId: locationId, lines: [{ productId, uomId: ctx.pcs, plannedQuantity: qty }] } });
    ok(r, 'stock receipt');
    ok(await validate(r.data.id, qty), 'validate stock receipt');
  };
  const sellFrom = async (warehouseId, productId, qty) => {
    const so = await api('POST', '/sales/orders', { ...A(), body: { customerId: ctx.partner, warehouseId, lines: [{ productId, quantity: qty, uomId: ctx.pcs, unitPrice: 1000 }] } });
    ok(so, 'create SO');
    ok(await api('POST', `/sales/orders/${so.data.id}/confirm`, A()), 'confirm SO');
    return so.data.id;
  };

  await t.test('0. Setup', async () => {
    const admin = (await api('POST', '/auth/login', { body: { email: 'admin@nusa.erp', password: 'Admin123!' } })).data;
    ctx.admin = admin.token;
    ctx.tenantId = admin.session.tenant.id;
    ctx.hq = admin.session.activeCompany.id;
    for (const moduleId of ['contacts', 'products', 'sales', 'purchase', 'inventory']) {
      await prisma.moduleInstallation.upsert({
        where: { tenantId_moduleId: { tenantId: ctx.tenantId, moduleId } },
        update: { status: 'INSTALLED' },
        create: { tenantId: ctx.tenantId, moduleId, installedVersion: '1.0.0', status: 'INSTALLED' },
      });
    }
    ctx.pcs = (await prisma.uom.findFirstOrThrow({ where: { tenantId: ctx.tenantId, symbol: 'pcs' } })).id;
    ctx.partner = (await prisma.contact.create({ data: { tenantId: ctx.tenantId, companyId: ctx.hq, type: 'COMPANY', name: `Mitra Rute ${TAG}`, isCustomer: true, isVendor: true } })).id;
  });

  await t.test('1. Pick -> pack -> ship: three documents, each one waits for the one before it', async () => {
    const wh = await api('POST', '/inventory/warehouses', { ...A(), body: { name: `Rute PPS ${TAG}`, code: `P${TAG}`, deliverySteps: 'pick_pack_ship' } });
    ok(wh, 'warehouse');
    ctx.pps = wh.data;
    const product = await goods('Barang PPS');
    await receiveInto(product, wh.data.stockLocationId, 10);
    const so = await sellFrom(wh.data.id, product, 4);

    const [pick, pack, ship] = await steps({ salesOrderId: so });
    assert.deepEqual([pick.type, pack.type, ship.type], ['INTERNAL_TRANSFER', 'INTERNAL_TRANSFER', 'DELIVERY']);
    assert.deepEqual([pick.status, pack.status, ship.status], ['READY', 'DRAFT', 'DRAFT'], 'only the first step is ready, with its stock reserved');
    assert.deepEqual([pick.stepNumber, pack.stepNumber, ship.stepNumber], [1, 2, 3]);
    assert.deepEqual([pick.destinationLocationId, pack.sourceLocationId, pack.destinationLocationId, ship.sourceLocationId], [wh.data.packingLocationId, wh.data.packingLocationId, wh.data.outputLocationId, wh.data.outputLocationId]);
    assert.equal(pack.chainedPredecessorId, pick.id);
    assert.equal(ship.chainedPredecessorId, pack.id);
    assert.equal(await reservations(pick.id), 1, 'the pick holds the stock');
    assert.equal(await reservations(pack.id), 0, 'the pack holds nothing yet');

    ok(await validate(pick.id), 'validate pick');
    assert.equal((await prisma.stockOperation.findUniqueOrThrow({ where: { id: pack.id } })).status, 'READY', 'the pack is ready once the pick is done');
    assert.equal(await reservations(pack.id), 1, 'and holds what was picked');
    assert.equal((await prisma.stockOperation.findUniqueOrThrow({ where: { id: ship.id } })).status, 'DRAFT');
    ok(await validate(pack.id), 'validate pack');
    assert.equal((await prisma.stockOperation.findUniqueOrThrow({ where: { id: ship.id } })).status, 'READY');
    assert.equal(await onHand(product, wh.data.outputLocationId), 4, 'the goods are in the output zone');
    ok(await validate(ship.id), 'validate ship');
    assert.equal(await onHand(product, wh.data.stockLocationId), 6, '10 received - 4 delivered');
    assert.equal(await onHand(product, wh.data.outputLocationId), 0);
  });

  await t.test('2. Cancelling a step cancels the steps that wait for it', async () => {
    const product = await goods('Barang Batal');
    await receiveInto(product, ctx.pps.stockLocationId, 5);
    const so = await sellFrom(ctx.pps.id, product, 2);
    const [pick, pack, ship] = await steps({ salesOrderId: so });
    assert.equal(await reservations(pick.id), 1);
    const o = await detail(pick.id);
    ok(await api('POST', `/inventory/operations/${pick.id}/cancel`, { ...A(), body: { version: o.version, reason: 'Pesanan dibatalkan pelanggan' } }), 'cancel the pick');
    const after = await steps({ salesOrderId: so });
    assert.deepEqual(after.map((s) => s.status), ['CANCELLED', 'CANCELLED', 'CANCELLED'], 'pack and ship do not stay draft for good');
    assert.equal(await reservations(pick.id), 0, 'the reservation is released');
    void pack;
    void ship;
  });

  await t.test('3. Without enough stock the first step waits as a draft and keeps what is available', async () => {
    const product = await goods('Barang Habis');
    await receiveInto(product, ctx.pps.stockLocationId, 3);
    const so = await sellFrom(ctx.pps.id, product, 100);
    const [pick, pack, ship] = await steps({ salesOrderId: so });
    assert.deepEqual([pick.status, pack.status, ship.status], ['DRAFT', 'DRAFT', 'DRAFT']);
    assert.equal(await reservations(pick.id), 1, 'the 3 pieces in stock are reserved, the rest is awaited');
    assert.ok((await prisma.stockOperation.findUniqueOrThrow({ where: { id: pick.id } })).reservationRequestedAt, 'the pick is marked as waiting');
    assert.equal((await detail(pick.id)).isWaiting, true);
  });

  await t.test('4. Receive -> store: a partial receipt, and its backorder, travel the whole route', async () => {
    // The warehouse a purchase order receives into is the one of the first active receipt operation type (by sequence)
    const receiptType = await prisma.operationTypeConfig.findFirstOrThrow({ where: { companyId: ctx.hq, type: 'RECEIPT', isActive: true }, orderBy: { sequence: 'asc' } });
    const wh = await prisma.warehouse.findUniqueOrThrow({ where: { id: receiptType.warehouseId } });
    const before = { receptionSteps: wh.receptionSteps };
    restore.push(async () => {
      await api('PUT', `/inventory/warehouses/${wh.id}`, { ...A(), body: { receptionSteps: before.receptionSteps } });
    });
    ok(await api('PUT', `/inventory/warehouses/${wh.id}`, { ...A(), body: { receptionSteps: 'two_steps' } }), 'two-step reception');
    const fresh = await prisma.warehouse.findUniqueOrThrow({ where: { id: wh.id } });
    assert.ok(fresh.inputLocationId, 'the input location exists');

    const product = await goods('Barang Masuk');
    const po = await api('POST', '/purchase/orders', { ...A(), body: { vendorId: ctx.partner, lines: [{ productId: product, quantity: 10, uomId: ctx.pcs, unitPrice: 500 }] } });
    ok(po, 'create PO');
    ok(await api('POST', `/purchase/orders/${po.data.id}/confirm`, A()), 'confirm PO');

    const [receipt, store] = await steps({ purchaseOrderId: po.data.id });
    assert.deepEqual([receipt.type, store.type], ['RECEIPT', 'INTERNAL_TRANSFER']);
    assert.equal(receipt.destinationLocationId, fresh.inputLocationId, 'goods arrive in the input location');
    assert.equal(store.sourceLocationId, fresh.inputLocationId);
    assert.equal(store.destinationLocationId, fresh.stockLocationId);
    assert.equal(store.chainedPredecessorId, receipt.id);

    // only 6 of 10 arrive: the storing step takes 6, and the backorder gets its own storing step for the other 4
    ok(await validate(receipt.id, 6), 'validate a partial receipt');
    const [storeNow] = await steps({ id: store.id });
    assert.equal(storeNow.status, 'READY');
    assert.equal(Number(storeNow.lines[0].plannedQuantity), 6, 'the storing step follows what arrived');
    const backorder = await prisma.stockOperation.findFirstOrThrow({ where: { backorderOfId: receipt.id }, include: { lines: true } });
    const backorderStore = await prisma.stockOperation.findFirstOrThrow({ where: { chainedPredecessorId: backorder.id }, include: { lines: true } });
    assert.equal(backorderStore.type, 'INTERNAL_TRANSFER', 'the backorder keeps travelling the route');
    assert.equal(backorderStore.status, 'DRAFT');
    assert.equal(Number(backorderStore.lines[0].plannedQuantity), 4);

    assert.equal(await onHand(product, fresh.stockLocationId), 0, 'still in the input location');
    ok(await validate(store.id), 'store the first 6');
    assert.equal(await onHand(product, fresh.stockLocationId), 6);
    ok(await validate(backorder.id, 4), 'receive the rest');
    ok(await validate(backorderStore.id), 'store the rest');
    assert.equal(await onHand(product, fresh.stockLocationId), 10);
    assert.equal(await onHand(product, fresh.inputLocationId), 0, 'nothing is left in the input location');
  });
});
