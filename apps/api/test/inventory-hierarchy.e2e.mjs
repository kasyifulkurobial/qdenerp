// Location hierarchy and operation type settings (Odoo 19 stock): stock in sub-locations counts for availability and reservation and
// leaves from the sub-location that holds it; the reservation method, "create new lots" and "use existing lots" of an operation type
// are applied.
//
//   DATABASE_URL=...nusa_erp_test API_URL=http://127.0.0.1:4100/api/v1 node --test test/inventory-hierarchy.e2e.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { PrismaClient } from '@prisma/client';

const BASE_URL = process.env.API_URL || 'http://127.0.0.1:4100/api/v1';
if (!/_test\b|_test\?/.test(process.env.DATABASE_URL || '')) {
  throw new Error('inventory-hierarchy.e2e.mjs refuses to run: DATABASE_URL must point to an isolated *_test database.');
}

const prisma = new PrismaClient();
const TAG = Date.now().toString(36).slice(-5).toUpperCase();
const DAY = 86_400_000;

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

test('Location hierarchy and operation type settings', async (t) => {
  const ctx = { products: [], contacts: [], orders: [], locations: [], ops: [] };
  const A = () => ({ token: ctx.admin });

  t.after(async () => {
    try {
      const lines = await prisma.stockOperationLine.findMany({ where: { productId: { in: ctx.products } }, select: { operationId: true } });
      const opIds = Array.from(new Set([...lines.map((l) => l.operationId), ...ctx.ops]));
      const ops = await prisma.stockOperation.findMany({ where: { id: { in: opIds } }, select: { id: true, journalEntryId: true } });
      const entries = ops.map((o) => o.journalEntryId).filter(Boolean);
      await prisma.stockReservation.deleteMany({ where: { productId: { in: ctx.products } } });
      await prisma.stockValuationLayer.deleteMany({ where: { productId: { in: ctx.products } } });
      await prisma.stockMovement.deleteMany({ where: { productId: { in: ctx.products } } });
      await prisma.stockOperationLine.deleteMany({ where: { operationId: { in: opIds } } });
      await prisma.stockOperation.updateMany({ where: { id: { in: opIds } }, data: { journalEntryId: null, backorderOfId: null, chainedPredecessorId: null, returnOfId: null } });
      await prisma.stockOperation.deleteMany({ where: { id: { in: opIds } } });
      await prisma.journalEntryLine.deleteMany({ where: { entryId: { in: entries } } });
      await prisma.journalEntry.deleteMany({ where: { id: { in: entries } } });
      await prisma.lotSerial.deleteMany({ where: { productId: { in: ctx.products } } });
      await prisma.salesOrderLine.deleteMany({ where: { salesOrderId: { in: ctx.orders } } });
      await prisma.salesOrder.deleteMany({ where: { id: { in: ctx.orders } } });
      await prisma.product.deleteMany({ where: { id: { in: ctx.products } } });
      await prisma.contact.deleteMany({ where: { id: { in: ctx.contacts } } });
      if (ctx.wh) {
        await prisma.operationTypeConfig.deleteMany({ where: { warehouseId: ctx.wh } });
        await prisma.warehouse.update({ where: { id: ctx.wh }, data: { stockLocationId: null, inputLocationId: null, qualityLocationId: null, packingLocationId: null, outputLocationId: null } });
        await prisma.stockLocation.deleteMany({ where: { warehouseId: ctx.wh, parentId: { not: null } } });
        await prisma.stockLocation.deleteMany({ where: { warehouseId: ctx.wh } });
        await prisma.warehouse.deleteMany({ where: { id: ctx.wh } });
      }
    } catch (e) {
      console.warn('Cleanup error:', e);
    }
    await prisma.$disconnect();
  });

  const op = async (id) => (await api('GET', `/inventory/operations/${id}`, A())).data;
  const make = async (type, lines, extra = {}) => {
    const r = await api('POST', '/inventory/operations', { ...A(), body: { type, warehouseId: ctx.wh, lines: lines.map((l) => ({ uomId: ctx.pcs, ...l })), ...extra } });
    ok(r, `create ${type}`);
    ctx.ops.push(r.data.id);
    return r.data;
  };
  const validate = async (id, lines, extra = {}) => {
    const o = await op(id);
    return api('POST', `/inventory/operations/${id}/validate`, { ...A(), body: { version: o.version, lines: o.lines.map((l, i) => ({ lineId: l.id, doneQuantity: lines?.[i]?.doneQuantity ?? Number(l.plannedQuantity), ...(lines?.[i] ?? {}) })), ...extra } });
  };
  const ready = async (id) => {
    const o = await op(id);
    return api('POST', `/inventory/operations/${id}/ready`, { ...A(), body: { version: o.version } });
  };
  // Stock into one location through a validated receipt
  const stock = async (productId, quantity, locationId, extra = {}) => {
    const r = await make('RECEIPT', [{ productId, plannedQuantity: quantity }], { destinationLocationId: locationId });
    ok(await validate(r.id, [extra]), 'stock the location');
  };
  const onHand = async (productId, locationId, lotId) => {
    const rows = await prisma.stockMovement.findMany({ where: { productId, ...(lotId ? { lotId } : {}), OR: [{ destinationLocationId: locationId }, { sourceLocationId: locationId }] } });
    return rows.reduce((s, m) => s + (m.destinationLocationId === locationId ? Number(m.baseQuantity) : 0) - (m.sourceLocationId === locationId ? Number(m.baseQuantity) : 0), 0);
  };
  const movesOf = async (opId) => (await prisma.stockMovement.findMany({ where: { operationId: opId }, orderBy: { createdAt: 'asc' } })).map((m) => ({ from: m.sourceLocationId, qty: Number(m.baseQuantity), lotId: m.lotId }));
  const reservedBy = async (opId) => prisma.stockReservation.findMany({ where: { operationLine: { operationId: opId }, status: 'ACTIVE' }, orderBy: { createdAt: 'asc' } });

  await t.test('0. Setup', async () => {
    const login = (await api('POST', '/auth/login', { body: { email: 'admin@nusa.erp', password: 'Admin123!' } })).data;
    ctx.admin = login.token;
    ctx.tenantId = login.session.tenant.id;
    ctx.hq = login.session.activeCompany.id;
    for (const moduleId of ['products', 'sales', 'inventory']) {
      await prisma.moduleInstallation.upsert({ where: { tenantId_moduleId: { tenantId: ctx.tenantId, moduleId } }, create: { tenantId: ctx.tenantId, moduleId, status: 'INSTALLED', installedVersion: '1.0.0' }, update: { status: 'INSTALLED' } });
    }
    ctx.pcs = (await prisma.uom.findFirstOrThrow({ where: { tenantId: ctx.tenantId, symbol: 'pcs' } })).id;
    ctx.customer = (await prisma.contact.create({ data: { tenantId: ctx.tenantId, companyId: ctx.hq, type: 'COMPANY', name: `PT Pelanggan Hirarki ${TAG}`, isCustomer: true } })).id;
    ctx.contacts.push(ctx.customer);
    const mk = async (suffix, extra = {}) => {
      const p = await prisma.product.create({ data: { tenantId: ctx.tenantId, companyId: ctx.hq, name: `Barang Hirarki ${suffix} ${TAG}`, internalReference: `HIR-${TAG}-${suffix}`, productType: 'GOODS', baseUomId: ctx.pcs, salePrice: 2000, purchasePrice: 1000, ...extra } });
      ctx.products.push(p.id);
      return p.id;
    };
    ctx.plain = await mk('P');
    ctx.plain2 = await mk('Q');
    ctx.fefo = await mk('F', { trackingMethod: 'LOT', useExpirationDate: true, expirationTimeDays: 365 });
    ctx.lotted = await mk('L', { trackingMethod: 'LOT' });
    const wh = await api('POST', '/inventory/warehouses', { ...A(), body: { name: `Gudang Hirarki ${TAG}`, code: `H${TAG}`.slice(0, 6), receptionSteps: 'one_step', deliverySteps: 'ship_only' } });
    ok(wh, 'warehouse');
    ctx.wh = wh.data.id;
    const row = await prisma.warehouse.findUniqueOrThrow({ where: { id: ctx.wh } });
    ctx.parent = row.stockLocationId;
    for (const [type, name] of [['DELIVERY', 'Delivery'], ['RECEIPT', 'Receipt']]) {
      await prisma.operationTypeConfig.create({ data: { tenantId: ctx.tenantId, companyId: ctx.hq, warehouseId: ctx.wh, type, name: `${name} ${TAG}`, sequencePrefix: `${type.slice(0, 1)}${TAG}`.slice(0, 20) } });
    }
    for (const code of ['A', 'B']) {
      const loc = await api('POST', '/inventory/locations', { ...A(), body: { name: `Rak ${code} ${TAG}`, code: `${code}${TAG}-H`, type: 'INTERNAL', warehouseId: ctx.wh, parentId: ctx.parent } });
      ok(loc, `sub-location ${code}`);
      ctx[`loc${code}`] = loc.data.id;
    }
  });

  await t.test('1. A delivery reserves and leaves from the sub-locations that hold the stock', async () => {
    await stock(ctx.plain, 4, ctx.parent);
    await stock(ctx.plain, 8, ctx.locA);
    await stock(ctx.plain, 5, ctx.locB);
    const delivery = await make('DELIVERY', [{ productId: ctx.plain, plannedQuantity: 12 }]);
    const r = await ready(delivery.id);
    ok(r, 'check availability');
    assert.equal(r.data.status, 'READY', '12 is covered by 4 + 8 (+5) over the location and its sub-locations');
    const reservations = await reservedBy(delivery.id);
    assert.deepEqual(reservations.map((x) => [x.locationId, Number(x.baseQuantity)]), [[ctx.parent, 4], [ctx.locA, 8]], 'the location itself first, then its sub-locations');
    const lines = (await op(delivery.id)).lines;
    assert.equal(lines.length, 2, 'the line is split per location');
    assert.equal(lines.reduce((s, l) => s + Number(l.plannedQuantity), 0), 12);

    ok(await validate(delivery.id), 'validate');
    const moves = await movesOf(delivery.id);
    assert.deepEqual(moves.map((m) => [m.from, m.qty]).sort(), [[ctx.parent, 4], [ctx.locA, 8]].sort(), 'each movement leaves from its own location');
    assert.equal(await onHand(ctx.plain, ctx.parent), 0);
    assert.equal(await onHand(ctx.plain, ctx.locA), 0);
    assert.equal(await onHand(ctx.plain, ctx.locB), 5);
  });

  await t.test('2. Short of stock: what the sub-locations hold is reserved, the rest waits', async () => {
    const delivery = await make('DELIVERY', [{ productId: ctx.plain, plannedQuantity: 9 }]);
    const r = await ready(delivery.id);
    ok(r, 'check availability');
    assert.equal(r.data.status, 'DRAFT', '5 is all there is');
    const reservations = await reservedBy(delivery.id);
    assert.equal(reservations.reduce((s, x) => s + Number(x.baseQuantity), 0), 5);
    assert.equal(reservations[0].locationId, ctx.locB);
    // stock arriving in another sub-location completes the reservation by itself
    await stock(ctx.plain, 6, ctx.locA);
    const after = await op(delivery.id);
    assert.equal(after.status, 'READY');
    assert.equal((await reservedBy(delivery.id)).reduce((s, x) => s + Number(x.baseQuantity), 0), 9);
    // another delivery cannot take what is reserved
    const second = await make('DELIVERY', [{ productId: ctx.plain, plannedQuantity: 3 }]);
    ok(await ready(second.id), 'second check');
    assert.equal((await op(second.id)).status, 'DRAFT', 'only 2 is free');
    assert.equal((await reservedBy(second.id)).reduce((s, x) => s + Number(x.baseQuantity), 0), 2);
    ok(await api('POST', `/inventory/operations/${second.id}/cancel`, { ...A(), body: { version: (await op(second.id)).version, reason: 'test' } }), 'cancel');
    ok(await api('POST', `/inventory/operations/${delivery.id}/cancel`, { ...A(), body: { version: after.version, reason: 'test' } }), 'cancel the first');
  });

  await t.test('3. Lots are picked earliest expiry first across the sub-locations', async () => {
    const lotIn = async (lotNumber, expirationDate, locationId, quantity) => {
      const r = await make('RECEIPT', [{ productId: ctx.fefo, plannedQuantity: quantity }], { destinationLocationId: locationId });
      ok(await validate(r.id, [{ lotNumber, expirationDate }]), `receive ${lotNumber}`);
    };
    const soon = new Date(Date.now() + 30 * DAY).toISOString().slice(0, 10);
    const later = new Date(Date.now() + 90 * DAY).toISOString().slice(0, 10);
    await lotIn(`EARLY-${TAG}`, soon, ctx.locB, 3);
    await lotIn(`LATE-${TAG}`, later, ctx.locA, 3);
    const delivery = await make('DELIVERY', [{ productId: ctx.fefo, plannedQuantity: 4 }]);
    ok(await ready(delivery.id), 'check availability');
    const reservations = await reservedBy(delivery.id);
    const early = await prisma.lotSerial.findFirstOrThrow({ where: { productId: ctx.fefo, lotNumber: `EARLY-${TAG}` } });
    const late = await prisma.lotSerial.findFirstOrThrow({ where: { productId: ctx.fefo, lotNumber: `LATE-${TAG}` } });
    assert.deepEqual(reservations.map((x) => [x.lotId, x.locationId, Number(x.baseQuantity)]), [[early.id, ctx.locB, 3], [late.id, ctx.locA, 1]]);
    ok(await validate(delivery.id), 'validate');
    const moves = await movesOf(delivery.id);
    assert.deepEqual(moves.map((m) => [m.lotId, m.from, m.qty]), [[early.id, ctx.locB, 3], [late.id, ctx.locA, 1]]);
    assert.equal(await onHand(ctx.fefo, ctx.locB, early.id), 0);
    assert.equal(await onHand(ctx.fefo, ctx.locA, late.id), 2);
  });

  await t.test('4. Releasing a reservation frees the lines from their sub-location', async () => {
    const delivery = await make('DELIVERY', [{ productId: ctx.plain, plannedQuantity: 5 }]);
    ok(await ready(delivery.id), 'check availability');
    assert.ok((await op(delivery.id)).lines.length >= 1);
    assert.ok((await prisma.stockOperationLine.findMany({ where: { operationId: delivery.id } })).some((l) => l.sourceLocationId));
    const o = await op(delivery.id);
    ok(await api('POST', `/inventory/operations/${delivery.id}/unreserve`, { ...A(), body: { version: o.version } }), 'unreserve');
    assert.equal((await reservedBy(delivery.id)).length, 0);
    assert.ok((await prisma.stockOperationLine.findMany({ where: { operationId: delivery.id } })).every((l) => l.sourceLocationId === null), 'no line is pinned any more');
    // reserved again, the stock is found again
    ok(await ready(delivery.id), 'check availability again');
    assert.equal((await reservedBy(delivery.id)).reduce((s, x) => s + Number(x.baseQuantity), 0), 5);
    ok(await validate(delivery.id), 'validate');
  });

  await t.test('5. Validating a delivery that was never reserved takes the stock from the sub-locations', async () => {
    const before = { a: await onHand(ctx.plain, ctx.locA), b: await onHand(ctx.plain, ctx.locB), p: await onHand(ctx.plain, ctx.parent) };
    const total = before.a + before.b + before.p;
    const delivery = await make('DELIVERY', [{ productId: ctx.plain, plannedQuantity: total }]);
    const r = await validate(delivery.id);
    ok(r, 'validate straight away');
    const moves = await movesOf(delivery.id);
    assert.equal(moves.reduce((s, m) => s + m.qty, 0), total);
    assert.ok(moves.every((m) => [ctx.parent, ctx.locA, ctx.locB].includes(m.from)));
    assert.equal(await onHand(ctx.plain, ctx.parent) + (await onHand(ctx.plain, ctx.locA)) + (await onHand(ctx.plain, ctx.locB)), 0);
    for (const locationId of [ctx.parent, ctx.locA, ctx.locB]) assert.ok((await onHand(ctx.plain, locationId)) >= 0, 'no location goes negative');
    // and there is nothing left to deliver
    const over = await make('DELIVERY', [{ productId: ctx.plain, plannedQuantity: 1 }]);
    assert.equal((await validate(over.id)).status, 400);
  });

  await t.test('6. Reservation method MANUAL: nothing is reserved until availability is checked', async () => {
    await stock(ctx.plain2, 10, ctx.locA);
    await prisma.operationTypeConfig.updateMany({ where: { warehouseId: ctx.wh, type: 'DELIVERY' }, data: { reservationMethod: 'MANUAL' } });
    const order = await api('POST', '/sales/orders', { ...A(), body: { customerId: ctx.customer, warehouseId: ctx.wh, lines: [{ productId: ctx.plain2, description: 'x', quantity: 4, uomId: ctx.pcs, unitPrice: 2000 }] } });
    ok(order, 'sales order');
    ctx.orders.push(order.data.id);
    ok(await api('POST', `/sales/orders/${order.data.id}/confirm`, A()), 'confirm');
    const delivery = await prisma.stockOperation.findFirstOrThrow({ where: { salesOrderId: order.data.id, type: 'DELIVERY' } });
    assert.equal(delivery.status, 'DRAFT');
    assert.equal(delivery.reservationRequestedAt, null, 'nobody asked for it');
    assert.equal((await reservedBy(delivery.id)).length, 0, 'nothing reserved at confirmation');
    // the user checks availability (Odoo: Check availability)
    const r = await ready(delivery.id);
    ok(r, 'check availability');
    assert.equal(r.data.status, 'READY');
    assert.equal((await reservedBy(delivery.id)).reduce((s, x) => s + Number(x.baseQuantity), 0), 4);
    // at confirmation again once the type reserves at confirmation
    await prisma.operationTypeConfig.updateMany({ where: { warehouseId: ctx.wh, type: 'DELIVERY' }, data: { reservationMethod: 'AT_CONFIRM' } });
    const order2 = await api('POST', '/sales/orders', { ...A(), body: { customerId: ctx.customer, warehouseId: ctx.wh, lines: [{ productId: ctx.plain2, description: 'x', quantity: 3, uomId: ctx.pcs, unitPrice: 2000 }] } });
    ok(order2, 'sales order 2');
    ctx.orders.push(order2.data.id);
    ok(await api('POST', `/sales/orders/${order2.data.id}/confirm`, A()), 'confirm 2');
    const delivery2 = await prisma.stockOperation.findFirstOrThrow({ where: { salesOrderId: order2.data.id, type: 'DELIVERY' } });
    assert.equal(delivery2.status, 'READY');
    assert.equal((await reservedBy(delivery2.id)).reduce((s, x) => s + Number(x.baseQuantity), 0), 3);
  });

  await t.test('7. Reservation method BY_DATE: the scheduler reserves what is due', async () => {
    await prisma.operationTypeConfig.updateMany({ where: { warehouseId: ctx.wh, type: 'DELIVERY' }, data: { reservationMethod: 'BY_DATE', reservationDaysBefore: 2 } });
    await stock(ctx.plain, 6, ctx.locB);
    const delivery = await make('DELIVERY', [{ productId: ctx.plain, plannedQuantity: 2 }], { scheduledDate: new Date(Date.now() + 10 * DAY).toISOString() });
    let r = await api('POST', '/inventory/operations/reserve-due', A());
    ok(r, 'run the scheduler');
    assert.equal((await reservedBy(delivery.id)).length, 0, 'ten days away: not yet');
    await prisma.stockOperation.update({ where: { id: delivery.id }, data: { scheduledDate: new Date(Date.now() + 1 * DAY) } });
    r = await api('POST', '/inventory/operations/reserve-due', A());
    ok(r, 'run the scheduler again');
    assert.ok(r.data.reserved >= 1);
    assert.equal((await op(delivery.id)).status, 'READY');
    assert.equal((await reservedBy(delivery.id)).reduce((s, x) => s + Number(x.baseQuantity), 0), 2);
    await prisma.operationTypeConfig.updateMany({ where: { warehouseId: ctx.wh, type: 'DELIVERY' }, data: { reservationMethod: 'AT_CONFIRM', reservationDaysBefore: 0 } });
    ok(await validate(delivery.id), 'validate');
  });

  await t.test('8. Create new lots / use existing lots of a receipt type', async () => {
    const receive = async (lotNumber) => {
      const r = await make('RECEIPT', [{ productId: ctx.lotted, plannedQuantity: 2 }]);
      return validate(r.id, [{ lotNumber }]);
    };
    const set = (data) => prisma.operationTypeConfig.updateMany({ where: { warehouseId: ctx.wh, type: 'RECEIPT' }, data });
    ok(await receive(`NEW-${TAG}`), 'a new lot is made by default');

    await set({ useCreateLots: false });
    let r = await receive(`MADE-${TAG}`);
    assert.equal(r.status, 400, 'the type does not create lots');
    assert.match(JSON.stringify(r.data), /does not create lots/);
    ok(await receive(`NEW-${TAG}`), 'an existing lot is still accepted');
    assert.equal(await prisma.lotSerial.count({ where: { productId: ctx.lotted, lotNumber: `MADE-${TAG}` } }), 0, 'and the refused one was not made');

    await set({ useCreateLots: true, useExistingLots: false });
    r = await receive(`NEW-${TAG}`);
    assert.equal(r.status, 400, 'the type does not take existing lots');
    assert.match(JSON.stringify(r.data), /does not use existing lots/);
    ok(await receive(`FRESH-${TAG}`), 'a new lot number is fine');

    // two lines of one receipt may carry the same new lot
    const both = await make('RECEIPT', [{ productId: ctx.lotted, plannedQuantity: 1 }, { productId: ctx.lotted, plannedQuantity: 1 }]);
    ok(await validate(both.id, [{ lotNumber: `TWIN-${TAG}` }, { lotNumber: `TWIN-${TAG}` }]), 'a lot made by the first line is not "existing" for the second');
    await set({ useCreateLots: true, useExistingLots: true });
  });
});
