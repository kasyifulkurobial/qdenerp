// Partial reservation, "waiting" drafts that reserve again when stock arrives, and per-lot reservation (Odoo "Check availability").
//
//   DATABASE_URL=...nusa_erp_test API_URL=http://127.0.0.1:4100/api/v1 node --test test/inventory-reservation.e2e.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { PrismaClient } from '@prisma/client';

const BASE_URL = process.env.API_URL || 'http://127.0.0.1:4100/api/v1';
if (!/_test\b|_test\?/.test(process.env.DATABASE_URL || '')) {
  throw new Error('inventory-reservation.e2e.mjs refuses to run: DATABASE_URL must point to an isolated *_test database.');
}

const prisma = new PrismaClient();
const TAG = Date.now().toString(36).slice(-5).toUpperCase();
let seq = 0;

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

test('Inventory reservation: partial, waiting and per lot', async (t) => {
  const ctx = { products: [], warehouses: [] };
  const A = () => ({ token: ctx.admin });

  t.after(async () => {
    try {
      const lines = await prisma.stockOperationLine.findMany({ where: { productId: { in: ctx.products } }, select: { operationId: true } });
      const opIds = Array.from(new Set(lines.map((l) => l.operationId)));
      const ops = await prisma.stockOperation.findMany({ where: { id: { in: opIds } }, select: { journalEntryId: true } });
      const entryIds = ops.map((o) => o.journalEntryId).filter(Boolean);
      await prisma.stockValuationLayer.deleteMany({ where: { productId: { in: ctx.products } } });
      await prisma.stockMovement.deleteMany({ where: { productId: { in: ctx.products } } });
      await prisma.stockReservation.deleteMany({ where: { productId: { in: ctx.products } } });
      await prisma.stockOperationLine.deleteMany({ where: { productId: { in: ctx.products } } });
      await prisma.stockOperation.updateMany({ where: { id: { in: opIds } }, data: { journalEntryId: null, backorderOfId: null } });
      await prisma.stockOperation.deleteMany({ where: { id: { in: opIds } } });
      await prisma.journalEntryLine.deleteMany({ where: { entryId: { in: entryIds } } });
      await prisma.journalEntry.deleteMany({ where: { id: { in: entryIds } } });
      await prisma.lotSerial.deleteMany({ where: { productId: { in: ctx.products } } });
      await prisma.product.deleteMany({ where: { id: { in: ctx.products } } });
    } catch (e) {
      console.warn('Cleanup error:', e);
    }
    await prisma.$disconnect();
  });

  const detail = async (id) => (await api('GET', `/inventory/operations/${id}`, A())).data;
  const product = async (name, trackingMethod = 'NONE') => {
    const r = await api('POST', '/products', { ...A(), body: { name: `${name} ${TAG}`, internalReference: `RS-${TAG}-${++seq}`, productType: 'GOODS', baseUomId: ctx.uom, salePrice: 1000, purchasePrice: 500, trackingMethod } });
    ok(r, `product ${name}`);
    ctx.products.push(r.data.id);
    return r.data.id;
  };
  /** A warehouse of its own keeps every test's stock numbers deterministic */
  const warehouse = async (label) => {
    const r = await api('POST', '/inventory/warehouses', { ...A(), body: { name: `Gudang ${label} ${TAG}`, code: `${label.slice(0, 2).toUpperCase()}${TAG}${++seq}`.slice(0, 10) } });
    ok(r, `warehouse ${label}`);
    ctx.warehouses.push(r.data.id);
    return r.data.stockLocationId;
  };
  const receive = async (location, productId, qty, lot) => {
    const c = await api('POST', '/inventory/operations', { ...A(), body: { type: 'RECEIPT', destinationLocationId: location, lines: [{ productId, uomId: ctx.uom, plannedQuantity: qty }] } });
    ok(c, 'create receipt');
    const v = await api('POST', `/inventory/operations/${c.data.id}/validate`, { ...A(), body: { version: c.data.version, lines: [{ lineId: c.data.lines[0].id, doneQuantity: qty, ...(lot ? { lotNumber: lot } : {}) }] } });
    ok(v, 'validate receipt');
  };
  const delivery = async (location, productId, qty) => {
    const d = await api('POST', '/inventory/operations', { ...A(), body: { type: 'DELIVERY', sourceLocationId: location, lines: [{ productId, uomId: ctx.uom, plannedQuantity: qty }] } });
    ok(d, 'create delivery');
    return d.data;
  };
  const reserve = async (op) => {
    const r = await api('POST', `/inventory/operations/${op.id}/ready`, { ...A(), body: { version: op.version } });
    ok(r, 'reserve');
    return r.data;
  };
  const reservedSum = async (operationId) =>
    Number((await prisma.stockReservation.aggregate({ where: { operationLine: { operationId }, status: 'ACTIVE' }, _sum: { baseQuantity: true } }))._sum.baseQuantity ?? 0);
  const lineLots = async (operationId) =>
    (await prisma.stockOperationLine.findMany({ where: { operationId }, orderBy: { sequence: 'asc' }, include: { reservation: true } })).map((l) => ({
      lot: l.lotNumberSnapshot,
      planned: Number(l.plannedQuantity),
      reserved: l.reservation?.status === 'ACTIVE' ? Number(l.reservation.baseQuantity) : 0,
      lotId: l.reservation?.lotId ?? null,
    }));

  await t.test('0. Setup', async () => {
    const login = (await api('POST', '/auth/login', { body: { email: 'admin@nusa.erp', password: 'Admin123!' } })).data;
    ctx.admin = login.token;
    ctx.tenantId = login.session.tenant.id;
    for (const moduleId of ['products', 'inventory']) {
      await prisma.moduleInstallation.upsert({
        where: { tenantId_moduleId: { tenantId: ctx.tenantId, moduleId } },
        update: { status: 'INSTALLED' },
        create: { tenantId: ctx.tenantId, moduleId, installedVersion: '1.0.0', status: 'INSTALLED' },
      });
    }
    ctx.uom = (await prisma.uom.findFirstOrThrow({ where: { tenantId: ctx.tenantId, symbol: 'pcs' } })).id;
  });

  await t.test('1. Short of stock: the draft keeps what is available and waits', async () => {
    const loc = await warehouse('Parsial');
    const p = await product('Barang Parsial');
    await receive(loc, p, 5);
    const first = await reserve(await delivery(loc, p, 8));
    assert.equal(first.status, 'DRAFT', 'not everything is reserved: still a draft');
    assert.equal(first.isWaiting, true);
    assert.equal(first.isReserved, true, 'but what is available is reserved');
    assert.equal(first.lines[0].reservedQuantity, '5');
    assert.equal(first.lines[0].plannedQuantity, '8', 'the demand is unchanged');

    // Everything is reserved, so the next delivery gets nothing and waits as well
    const second = await reserve(await delivery(loc, p, 2));
    assert.equal(second.status, 'DRAFT');
    assert.equal(second.isWaiting, true);
    assert.equal(second.isReserved, false);

    const list = await api('GET', `/inventory/operations?status=DRAFT&search=${second.documentNumber}`, A());
    ok(list, 'list');
    assert.equal(list.data.items.find((o) => o.id === second.id)?.isWaiting, true, 'the list tells which drafts wait');
    ctx.partial = { loc, p, first, second };
  });

  await t.test('2. Stock arrives: the oldest request reserves first, by itself', async () => {
    const { loc, p, first, second } = ctx.partial;
    await receive(loc, p, 3);
    const a = await detail(first.id);
    assert.equal(a.status, 'READY', 'the first delivery has its 8 now');
    assert.equal(a.isWaiting, false);
    assert.equal(a.lines[0].reservedQuantity, '8');
    const b = await detail(second.id);
    assert.equal(b.status, 'DRAFT', 'nothing is left for the second one');
    assert.equal(b.isWaiting, true);

    // Cancelling the first frees its stock: the waiting one takes it
    const cancel = await api('POST', `/inventory/operations/${first.id}/cancel`, { ...A(), body: { version: a.version, reason: 'Customer changed mind' } });
    ok(cancel, 'cancel');
    const b2 = await detail(second.id);
    assert.equal(b2.status, 'READY', 'freed stock reaches the waiting operation');
    assert.equal(b2.lines[0].reservedQuantity, '2');
    ctx.partial.ready = b2;
  });

  await t.test('3. Unreserve stops the waiting; a plain draft has nothing to unreserve', async () => {
    const loc = await warehouse('Tunggu');
    const p = await product('Barang Tunggu');
    const waiting = await reserve(await delivery(loc, p, 4));
    assert.equal(waiting.isWaiting, true);
    const un = await api('POST', `/inventory/operations/${waiting.id}/unreserve`, { ...A(), body: { version: waiting.version } });
    ok(un, 'stop waiting');
    assert.equal(un.data.status, 'DRAFT');
    assert.equal(un.data.isWaiting, false);
    await receive(loc, p, 10);
    assert.equal((await detail(waiting.id)).status, 'DRAFT', 'it no longer reserves by itself');
    const again = await api('POST', `/inventory/operations/${waiting.id}/unreserve`, { ...A(), body: { version: un.data.version } });
    assert.equal(again.status, 400, 'nothing is reserved');
    const ready = await reserve(await detail(waiting.id));
    assert.equal(ready.status, 'READY', 'reserving again works once there is stock');
  });

  await t.test('4. Editing a waiting draft drops its partial reservation', async () => {
    const loc = await warehouse('Ubah');
    const p = await product('Barang Ubah');
    await receive(loc, p, 2);
    const waiting = await reserve(await delivery(loc, p, 5));
    assert.equal(waiting.isReserved, true);
    const edit = await api('PUT', `/inventory/operations/${waiting.id}`, { ...A(), body: { version: waiting.version, notes: 'changed' } });
    ok(edit, 'edit a waiting draft');
    assert.equal(edit.data.isReserved, false);
    assert.equal(edit.data.isWaiting, false);
    assert.equal(await reservedSum(waiting.id), 0);
  });

  await t.test('5. Tracked products reserve per lot, earliest lot first, and split the line', async () => {
    const loc = await warehouse('Lot');
    const p = await product('Barang Lot', 'LOT');
    await receive(loc, p, 4, `LA-${TAG}`);
    await receive(loc, p, 6, `LB-${TAG}`);

    const d1 = await reserve(await delivery(loc, p, 7));
    assert.equal(d1.status, 'READY');
    const parts = await lineLots(d1.id);
    assert.deepEqual(
      parts.map((x) => [x.lot, x.planned, x.reserved]),
      [[`LA-${TAG}`, 4, 4], [`LB-${TAG}`, 3, 3]],
      'one line per lot, each reserved',
    );
    assert.ok(parts.every((x) => x.lotId), 'the reservations point at the lots');

    // 3 of lot B are left: another delivery of 5 gets 3 and waits for the other 2
    const d2 = await reserve(await delivery(loc, p, 5));
    assert.equal(d2.status, 'DRAFT');
    assert.equal(d2.isWaiting, true);
    assert.deepEqual(
      (await lineLots(d2.id)).map((x) => [x.lot, x.planned, x.reserved]),
      [[`LB-${TAG}`, 3, 3], [null, 2, 0]],
      'what no lot covers stays on a line without lot or reservation',
    );

    // A lot reserved by one operation cannot be taken by another through validation
    const lotA = await prisma.lotSerial.findFirstOrThrow({ where: { productId: p, lotNumber: `LA-${TAG}` } });
    const stolen = await api('POST', `/inventory/operations/${d2.id}/validate`, {
      ...A(),
      body: { version: d2.version, lines: [{ lineId: d2.lines[0].id, doneQuantity: 3, lotId: lotA.id }] },
    });
    assert.equal(stolen.status, 400, 'lot A is reserved by the first delivery');
    ctx.lot = { loc, p, d1, d2 };
  });

  await t.test('6. A validated delivery consumes its lots; the waiting one completes when a new lot arrives', async () => {
    const { loc, p, d1, d2 } = ctx.lot;
    const cur = await detail(d1.id);
    const v = await api('POST', `/inventory/operations/${d1.id}/validate`, {
      ...A(),
      body: { version: cur.version, lines: cur.lines.map((l) => ({ lineId: l.id, doneQuantity: Number(l.plannedQuantity) })) },
    });
    ok(v, 'validate first delivery');
    const still = await detail(d2.id);
    assert.equal(still.status, 'DRAFT', 'lot B has only 3 left and they are reserved, the other 2 are missing');
    assert.equal(still.isWaiting, true);
    assert.equal(await reservedSum(d2.id), 3);

    await receive(loc, p, 2, `LC-${TAG}`);
    const done = await detail(d2.id);
    assert.equal(done.status, 'READY', 'the new lot completes the reservation');
    assert.deepEqual(
      (await lineLots(d2.id)).map((x) => [x.lot, x.planned, x.reserved]),
      [[`LB-${TAG}`, 3, 3], [`LC-${TAG}`, 2, 2]],
    );
  });

  await t.test('7. Assigning lots on top of a reservation is refused', async () => {
    const loc = await warehouse('Assign');
    const p = await product('Barang Assign', 'LOT');
    await receive(loc, p, 5, `LD-${TAG}`);
    const d = await reserve(await delivery(loc, p, 6));
    assert.equal(d.isWaiting, true);
    const res = await api('POST', `/inventory/lots/assign-fefo/${d.id}`, A());
    assert.equal(res.status, 400, 'unreserve first');
  });
});
