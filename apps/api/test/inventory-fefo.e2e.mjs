// Phase 18.11 — FEFO lot picking, expiry confirmation and two-way traceability (Odoo 19 stock_lot + product_expiry)
// Run against an isolated API and database:
//   DATABASE_URL=...nusa_erp_test PORT=4100 node dist-test/main.js
//   DATABASE_URL=...nusa_erp_test API_URL=http://127.0.0.1:4100/api/v1 node --test apps/api/test/inventory-fefo.e2e.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { PrismaClient } from '@prisma/client';

const BASE_URL = process.env.API_URL || 'http://127.0.0.1:4100/api/v1';
if (!/_test\b|_test\?/.test(process.env.DATABASE_URL || '')) {
  throw new Error('inventory-fefo.e2e.mjs refuses to run: DATABASE_URL must point to an isolated *_test database.');
}
const prisma = new PrismaClient();
const TAG = Date.now().toString(36).slice(-5).toUpperCase();
const DAY = 86400000;
const iso = (days) => new Date(Date.now() + days * DAY).toISOString();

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

test('Phase 18.11 — FEFO, expiry confirmation and traceability', async (t) => {
  const ctx = { products: [], operations: [], contacts: [], purchaseOrders: [] };

  t.after(async () => {
    try {
      const opIds = (await prisma.stockOperation.findMany({ where: { OR: [{ id: { in: ctx.operations } }, { purchaseOrderId: { in: ctx.purchaseOrders } }] }, select: { id: true, journalEntryId: true } }));
      const entryIds = opIds.map((o) => o.journalEntryId).filter(Boolean);
      await prisma.stockValuationLayer.deleteMany({ where: { productId: { in: ctx.products } } });
      await prisma.stockMovement.deleteMany({ where: { productId: { in: ctx.products } } });
      await prisma.stockReservation.deleteMany({ where: { productId: { in: ctx.products } } });
      await prisma.stockOperationLine.deleteMany({ where: { productId: { in: ctx.products } } });
      await prisma.stockOperation.updateMany({ where: { id: { in: ctx.operations } }, data: { journalEntryId: null, backorderOfId: null } });
      const ids = (await prisma.stockOperation.findMany({ where: { OR: [{ id: { in: ctx.operations } }, { purchaseOrderId: { in: ctx.purchaseOrders } }] }, select: { id: true } })).map((o) => o.id);
      await prisma.stockOperation.updateMany({ where: { id: { in: ids } }, data: { journalEntryId: null } });
      await prisma.stockOperation.deleteMany({ where: { id: { in: ids } } });
      await prisma.journalEntryLine.deleteMany({ where: { entryId: { in: entryIds } } });
      await prisma.journalEntry.deleteMany({ where: { id: { in: entryIds } } });
      await prisma.lotSerial.deleteMany({ where: { productId: { in: ctx.products } } });
      await prisma.purchaseOrderLine.deleteMany({ where: { purchaseOrderId: { in: ctx.purchaseOrders } } });
      await prisma.purchaseOrder.deleteMany({ where: { id: { in: ctx.purchaseOrders } } });
      await prisma.product.deleteMany({ where: { id: { in: ctx.products } } });
      await prisma.contact.deleteMany({ where: { id: { in: ctx.contacts } } });
    } catch (e) {
      console.warn('Cleanup error:', e);
    }
    await prisma.$disconnect();
  });

  const A = () => ({ token: ctx.admin });

  async function receive(productId, lines, extra = {}) {
    const created = await api('POST', '/inventory/operations', {
      ...A(),
      body: { type: 'RECEIPT', destinationLocationId: ctx.location, lines: lines.map((l) => ({ productId, uomId: ctx.uom, plannedQuantity: l.qty })), ...extra },
    });
    ok(created, 'create receipt');
    ctx.operations.push(created.data.id);
    const done = await api('POST', `/inventory/operations/${created.data.id}/validate`, {
      ...A(),
      body: { version: created.data.version, lines: created.data.lines.map((l, i) => ({ lineId: l.id, doneQuantity: lines[i].qty, lotNumber: lines[i].lot })) },
    });
    ok(done, 'validate receipt');
  }

  const lotId = async (productId, lotNumber) => (await prisma.lotSerial.findFirstOrThrow({ where: { productId, lotNumber } })).id;
  const setDates = (id, expirationDays, removalDays) =>
    api('PATCH', `/inventory/lots/${id}`, { ...A(), body: { expirationDate: iso(expirationDays), removalDate: iso(removalDays) } });
  const fefo = (productId, quantity, extra = '') => api('GET', `/inventory/lots/fefo?productId=${productId}&locationId=${ctx.location}&quantity=${quantity}${extra}`, A());
  const newDelivery = async (productId, qty, extra = {}) => {
    const d = await api('POST', '/inventory/operations', { ...A(), body: { type: 'DELIVERY', sourceLocationId: ctx.location, lines: [{ productId, uomId: ctx.uom, plannedQuantity: qty }], ...extra } });
    ok(d, 'create delivery');
    ctx.operations.push(d.data.id);
    return d.data;
  };
  const lotsOf = async (operationId) =>
    (await prisma.stockOperationLine.findMany({ where: { operationId }, orderBy: { sequence: 'asc' } })).map((l) => ({ lot: l.lotNumberSnapshot, planned: Number(l.plannedQuantity) }));

  await t.test('01. Fixtures: tracked products, vendor, customer, location', async () => {
    const login = (await api('POST', '/auth/login', { body: { email: 'admin@nusa.erp', password: 'Admin123!' } })).data;
    ctx.admin = login.token;
    ctx.tenantId = login.session.tenant.id;
    ctx.hq = login.session.activeCompany.id;
    for (const moduleId of ['products', 'inventory', 'purchase']) {
      await prisma.moduleInstallation.upsert({
        where: { tenantId_moduleId: { tenantId: ctx.tenantId, moduleId } },
        create: { tenantId: ctx.tenantId, moduleId, status: 'INSTALLED', installedVersion: '1.0.0' },
        update: { status: 'INSTALLED' },
      });
    }
    ctx.uom = (await prisma.uom.findFirst({ where: { tenantId: ctx.tenantId, symbol: 'pcs' } }) ?? (await prisma.uom.findFirstOrThrow({ where: { tenantId: ctx.tenantId, isBaseUnit: true } }))).id;
    const warehouse = await prisma.warehouse.findFirstOrThrow({ where: { tenantId: ctx.tenantId, companyId: ctx.hq, isActive: true } });
    ctx.location = (await prisma.stockLocation.findFirstOrThrow({ where: { tenantId: ctx.tenantId, companyId: ctx.hq, type: 'INTERNAL', warehouseId: warehouse.id } })).id;
    const vendor = await prisma.contact.create({ data: { tenantId: ctx.tenantId, companyId: ctx.hq, type: 'COMPANY', name: `PT Farmasi Pemasok ${TAG}`, isVendor: true } });
    const customer = await prisma.contact.create({ data: { tenantId: ctx.tenantId, companyId: ctx.hq, type: 'COMPANY', name: `Apotek Pelanggan ${TAG}`, isCustomer: true } });
    ctx.contacts.push(vendor.id, customer.id);
    ctx.vendor = vendor.id;
    ctx.customer = customer.id;
    const product = async (name, body) => {
      const r = await api('POST', '/products', { ...A(), body: { name: `${name} ${TAG}`, internalReference: `FEFO-${name.slice(0, 4).toUpperCase()}-${TAG}`, productType: 'GOODS', baseUomId: ctx.uom, salePrice: 1000, purchasePrice: 500, ...body } });
      ok(r, `product ${name}`);
      ctx.products.push(r.data.id);
      return r.data.id;
    };
    ctx.lotProduct = await product('Obat Lot', { trackingMethod: 'LOT', useExpirationDate: true, expirationTimeDays: 100, removalTimeDays: 90, alertTimeDays: 30 });
    ctx.serialProduct = await product('Alat Serial', { trackingMethod: 'SERIAL' });
    ctx.plain = await product('Barang Biasa', { trackingMethod: 'NONE' });
  });

  await t.test('02. Receive four lots and set their dates', async () => {
    await receive(ctx.lotProduct, [{ qty: 10, lot: `L1-${TAG}` }]);
    await receive(ctx.lotProduct, [{ qty: 10, lot: `L2-${TAG}` }]);
    await receive(ctx.lotProduct, [{ qty: 7, lot: `L4-${TAG}` }]);
    ctx.l1 = await lotId(ctx.lotProduct, `L1-${TAG}`);
    ctx.l2 = await lotId(ctx.lotProduct, `L2-${TAG}`);
    ctx.l4 = await lotId(ctx.lotProduct, `L4-${TAG}`);
    ok(await setDates(ctx.l1, 40, 35), 'L1 dates');
    ok(await setDates(ctx.l2, 20, 15), 'L2 dates');
    ok(await setDates(ctx.l4, -5, -10), 'L4 is already expired');
  });

  await t.test('03. FEFO suggestion: earliest removal first, expired lots skipped unless asked', async () => {
    const s = await fefo(ctx.lotProduct, 12);
    ok(s, 'suggest');
    assert.deepEqual(s.data.picks.map((p) => [p.lotNumber, p.take]), [[`L2-${TAG}`, '10'], [`L1-${TAG}`, '2']]);
    assert.equal(s.data.shortage, '0');
    assert.equal(s.data.skippedExpired, 1);
    assert.equal(s.data.picks[0].status, 'EXPIRING_SOON');

    const more = await fefo(ctx.lotProduct, 30);
    assert.equal(more.data.shortage, '10', 'the valid lots cover 20 of 30');

    const withExpired = await fefo(ctx.lotProduct, 30, '&includeExpired=true');
    assert.deepEqual(withExpired.data.picks.map((p) => p.lotNumber), [`L4-${TAG}`, `L2-${TAG}`, `L1-${TAG}`], 'the expired lot is the oldest');
    assert.equal(withExpired.data.shortage, '3');

    assert.equal((await fefo(ctx.plain, 1)).status, 400, 'an untracked product has no lots');
    assert.equal((await api('GET', `/inventory/lots/fefo?productId=${ctx.lotProduct}&locationId=00000000-0000-4000-8000-000000000000&quantity=1`, A())).status, 404);
    assert.equal((await api('GET', `/inventory/lots/fefo?productId=${ctx.lotProduct}&locationId=${ctx.location}&quantity=0`, A())).status, 400);
  });

  await t.test('04. Assign lots (FEFO) splits a delivery line, once', async () => {
    const d = await newDelivery(ctx.lotProduct, 15, { partnerId: ctx.customer });
    const res = await api('POST', `/inventory/lots/assign-fefo/${d.id}`, A());
    ok(res, 'assign');
    assert.equal(res.data.assignedLines, 1);
    assert.deepEqual(res.data.lines[0].picks, [{ lotNumber: `L2-${TAG}`, quantity: '10' }, { lotNumber: `L1-${TAG}`, quantity: '5' }]);
    assert.equal(res.data.lines[0].shortage, '0');
    assert.deepEqual(await lotsOf(d.id), [{ lot: `L2-${TAG}`, planned: 10 }, { lot: `L1-${TAG}`, planned: 5 }]);

    const again = await api('POST', `/inventory/lots/assign-fefo/${d.id}`, A());
    ok(again, 'assign again');
    assert.equal(again.data.assignedLines, 0, 'lines that already have a lot are left alone');

    const fresh = (await api('GET', `/inventory/operations/${d.id}`, A())).data;
    const done = await api('POST', `/inventory/operations/${d.id}/validate`, { ...A(), body: { version: fresh.version, lines: fresh.lines.map((l) => ({ lineId: l.id, doneQuantity: Number(l.plannedQuantity) })) } });
    ok(done, 'validate the delivery');
    assert.equal((await api('GET', `/inventory/lots/${ctx.l2}`, A())).data.onHandQuantity, '0');
    assert.equal((await api('GET', `/inventory/lots/${ctx.l1}`, A())).data.onHandQuantity, '5');
    assert.equal((await api('POST', `/inventory/lots/assign-fefo/${d.id}`, A())).status, 400, 'a done operation cannot be changed');
  });

  await t.test('05. Assign lots reports a shortage and rejects receipts and ready operations', async () => {
    const d = await newDelivery(ctx.lotProduct, 9);
    const res = await api('POST', `/inventory/lots/assign-fefo/${d.id}`, A());
    ok(res, 'assign');
    assert.deepEqual(res.data.lines[0].picks, [{ lotNumber: `L1-${TAG}`, quantity: '5' }]);
    assert.equal(res.data.lines[0].shortage, '4', 'the expired lot is not offered: 4 units stay without a lot');
    assert.deepEqual(await lotsOf(d.id), [{ lot: `L1-${TAG}`, planned: 5 }, { lot: null, planned: 4 }]);

    const receipt = await api('POST', '/inventory/operations', { ...A(), body: { type: 'RECEIPT', destinationLocationId: ctx.location, lines: [{ productId: ctx.lotProduct, uomId: ctx.uom, plannedQuantity: 1 }] } });
    ok(receipt, 'receipt');
    ctx.operations.push(receipt.data.id);
    assert.equal((await api('POST', `/inventory/lots/assign-fefo/${receipt.data.id}`, A())).status, 400);

    const ready = await newDelivery(ctx.lotProduct, 1);
    ok(await api('POST', `/inventory/operations/${ready.id}/ready`, { ...A(), body: { version: ready.version } }), 'mark ready');
    assert.equal((await api('POST', `/inventory/lots/assign-fefo/${ready.id}`, A())).status, 400, 'set it back to draft first');
    assert.equal((await api('POST', '/inventory/lots/assign-fefo/00000000-0000-4000-8000-000000000000', A())).status, 404);
  });

  await t.test('Z18b. Assigning lots waits for the operation and refuses one that was finished meanwhile', async () => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const d = await newDelivery(ctx.lotProduct, 2);
    const holder = prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM mod_inventory_operations WHERE id = ${d.id} FOR UPDATE`;
      await sleep(1500);
      await tx.stockOperation.update({ where: { id: d.id }, data: { status: 'CANCELLED' } });
    }, { timeout: 20000 });
    await sleep(300);
    const res = await api('POST', `/inventory/lots/assign-fefo/${d.id}`, A());
    await holder;
    assert.equal(res.status, 400, `the assignment is refused for the finished operation (got ${res.status} ${JSON.stringify(res.data)})`);
    assert.deepEqual(await lotsOf(d.id), [{ lot: null, planned: 2 }], 'and its lines were not rewritten');
  });

  await t.test('06. Delivering an expired lot needs a confirmation', async () => {
    const d = await newDelivery(ctx.lotProduct, 3);
    const body = (confirmExpired) => ({ version: d.version, ...(confirmExpired ? { confirmExpired: true } : {}), lines: d.lines.map((l) => ({ lineId: l.id, doneQuantity: 3, lotNumber: `L4-${TAG}` })) });
    const blocked = await api('POST', `/inventory/operations/${d.id}/validate`, { ...A(), body: body(false) });
    assert.equal(blocked.status, 409);
    assert.equal(blocked.data.error.code, 'EXPIRED_LOTS');
    assert.match(blocked.data.message, new RegExp(`L4-${TAG}`));
    assert.equal((await api('GET', `/inventory/lots/${ctx.l4}`, A())).data.onHandQuantity, '7', 'nothing moved');

    const confirmed = await api('POST', `/inventory/operations/${d.id}/validate`, { ...A(), body: body(true) });
    ok(confirmed, 'confirmed delivery');
    assert.equal((await api('GET', `/inventory/lots/${ctx.l4}`, A())).data.onHandQuantity, '4');

    // a receipt of expired goods is not blocked, nor is a good lot
    const good = await newDelivery(ctx.lotProduct, 1);
    ok(await api('POST', `/inventory/operations/${good.id}/validate`, { ...A(), body: { version: good.version, lines: good.lines.map((l) => ({ lineId: l.id, doneQuantity: 1, lotNumber: `L1-${TAG}` })) } }), 'a good lot needs no confirmation');
  });

  await t.test('07. Serial numbers: one per line, FEFO picks one unit each', async () => {
    await receive(ctx.serialProduct, [{ qty: 1, lot: `SN1-${TAG}` }, { qty: 1, lot: `SN2-${TAG}` }, { qty: 1, lot: `SN3-${TAG}` }]);
    const s = await fefo(ctx.serialProduct, 2);
    ok(s, 'suggest serials');
    assert.equal(s.data.picks.length, 2);
    assert.ok(s.data.picks.every((p) => p.take === '1'));
    const d = await newDelivery(ctx.serialProduct, 2);
    const res = await api('POST', `/inventory/lots/assign-fefo/${d.id}`, A());
    ok(res, 'assign serials');
    assert.equal((await lotsOf(d.id)).length, 2, 'one line per serial number');
    assert.ok((await lotsOf(d.id)).every((l) => l.planned === 1 && l.lot));
  });

  await t.test('08. Traceability: vendor and purchase order upstream, customer downstream', async () => {
    const po = await api('POST', '/purchase/orders', {
      ...A(),
      body: { vendorId: ctx.vendor, orderDate: new Date().toISOString().slice(0, 10), lines: [{ productId: ctx.lotProduct, description: 'Obat', quantity: 6, uomId: ctx.uom, unitPrice: 500 }] },
    });
    ok(po, 'create PO');
    ctx.purchaseOrders.push(po.data.id);
    ok(await api('POST', `/purchase/orders/${po.data.id}/confirm`, { ...A(), body: { version: po.data.version } }), 'confirm PO');
    const link = await api('POST', `/inventory/integrations/purchase-orders/${po.data.id}/receipt`, A());
    ok(link, 'receipt for the PO');
    ctx.operations.push(link.data.operation.id);
    const detail = (await api('GET', `/inventory/operations/${link.data.operation.id}`, A())).data;
    ok(await api('POST', `/inventory/operations/${detail.id}/validate`, { ...A(), body: { version: detail.version, lines: detail.lines.map((l) => ({ lineId: l.id, doneQuantity: 6, lotNumber: `L5-${TAG}` })) } }), 'receive lot L5');
    const l5 = await lotId(ctx.lotProduct, `L5-${TAG}`);

    const out = await newDelivery(ctx.lotProduct, 2, { partnerId: ctx.customer, sourceLocationId: detail.destinationLocationId });
    ok(await api('POST', `/inventory/operations/${out.id}/validate`, { ...A(), body: { version: out.version, lines: out.lines.map((l) => ({ lineId: l.id, doneQuantity: 2, lotNumber: `L5-${TAG}` })) } }), 'deliver 2 of L5');

    const report = await api('GET', `/inventory/lots/${l5}/traceability`, A());
    ok(report, 'traceability');
    assert.equal(report.data.upstream.length, 1);
    assert.equal(report.data.upstream[0].partnerName, `PT Farmasi Pemasok ${TAG}`);
    assert.equal(report.data.upstream[0].originDocumentNumber, po.data.documentNumber);
    assert.equal(report.data.upstream[0].quantity, '6');
    assert.ok(report.data.upstream[0].locationCode, 'where it was put away');
    assert.equal(report.data.downstream.length, 1);
    assert.equal(report.data.downstream[0].partnerName, `Apotek Pelanggan ${TAG}`);
    assert.equal(report.data.downstream[0].quantity, '2');
    assert.deepEqual(report.data.movements.map((m) => m.direction), ['IN', 'OUT']);
    assert.equal(report.data.lot.onHandQuantity, '4');
    assert.equal(report.data.lot.locations.length, 1, 'where the remaining stock is');
  });
});
