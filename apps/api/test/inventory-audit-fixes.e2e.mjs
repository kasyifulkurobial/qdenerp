// Inventory fixes from the Odoo 19 parity audit: editing a confirmed order with a multi-step route, lot dates counted back from the
// expiration date, receipts valued without included PPN, a lot or serial on two lines, duplicate return lines, the returns list.
//
//   DATABASE_URL=...nusa_erp_test API_URL=http://127.0.0.1:4100/api/v1 node --test test/inventory-audit-fixes.e2e.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { PrismaClient } from '@prisma/client';

const BASE_URL = process.env.API_URL || 'http://127.0.0.1:4100/api/v1';
if (!/_test\b|_test\?/.test(process.env.DATABASE_URL || '')) {
  throw new Error('inventory-audit-fixes.e2e.mjs refuses to run: DATABASE_URL must point to an isolated *_test database.');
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

test('Inventory audit fixes', async (t) => {
  const ctx = { pos: [], contacts: [], products: [], ops: [] };
  const A = () => ({ token: ctx.admin });

  t.after(async () => {
    try {
      const ops = await prisma.stockOperation.findMany({ where: { OR: [{ purchaseOrderId: { in: ctx.pos } }, { id: { in: ctx.ops } }] }, select: { id: true, journalEntryId: true } });
      const opIds = ops.map((o) => o.id);
      const ret = await prisma.stockOperation.findMany({ where: { returnOfId: { in: opIds } }, select: { id: true, journalEntryId: true } });
      const all = [...opIds, ...ret.map((o) => o.id)];
      const entries = [...ops, ...ret].map((o) => o.journalEntryId).filter(Boolean);
      await prisma.stockReservation.deleteMany({ where: { productId: { in: ctx.products } } });
      await prisma.stockValuationLayer.deleteMany({ where: { productId: { in: ctx.products } } });
      await prisma.stockMovement.deleteMany({ where: { productId: { in: ctx.products } } });
      await prisma.stockOperationLine.deleteMany({ where: { operationId: { in: all } } });
      await prisma.stockOperation.updateMany({ where: { id: { in: all } }, data: { journalEntryId: null, backorderOfId: null, chainedPredecessorId: null, returnOfId: null } });
      await prisma.stockOperation.deleteMany({ where: { id: { in: all } } });
      await prisma.journalEntryLine.deleteMany({ where: { entryId: { in: entries } } });
      await prisma.journalEntry.deleteMany({ where: { id: { in: entries } } });
      await prisma.lotSerial.deleteMany({ where: { productId: { in: ctx.products } } });
      await prisma.purchaseOrderLine.deleteMany({ where: { purchaseOrderId: { in: ctx.pos } } });
      await prisma.purchaseOrder.deleteMany({ where: { id: { in: ctx.pos } } });
      await prisma.product.deleteMany({ where: { id: { in: ctx.products } } });
      await prisma.contact.deleteMany({ where: { id: { in: ctx.contacts } } });
      if (ctx.originalProfile) await prisma.company.update({ where: { id: ctx.hq }, data: ctx.originalProfile });
    } catch (e) {
      console.warn('Cleanup error:', e);
    }
    await prisma.$disconnect();
  });

  const makePo = async (lines, extra = {}) => {
    const r = await api('POST', '/purchase/orders', { ...A(), body: { vendorId: ctx.vendor, lines, ...extra } });
    ok(r, 'purchase order');
    ctx.pos.push(r.data.id);
    ok(await api('POST', `/purchase/orders/${r.data.id}/confirm`, A()), 'confirm');
    return (await api('GET', `/purchase/orders/${r.data.id}`, A())).data;
  };
  const editPo = (po, lines) => api('PUT', `/purchase/orders/${po.id}`, { ...A(), body: { version: po.version, lines } });
  const poLine = (l, extra = {}) => ({ id: l.id, productId: l.productId, description: l.description || 'x', quantity: Number(l.quantity), uomId: l.uomId, unitPrice: Number(l.unitPrice), ...extra });
  const openOps = (poId) => prisma.stockOperation.findMany({ where: { purchaseOrderId: poId, status: { in: ['DRAFT', 'READY'] } }, include: { lines: true }, orderBy: { createdAt: 'asc' } });
  const planned = (ops, type) => ops.filter((o) => o.type === type).reduce((s, o) => s + o.lines.reduce((x, l) => x + Number(l.plannedQuantity), 0), 0);
  const validate = async (opId, lines, extra = {}) => {
    const op = (await api('GET', `/inventory/operations/${opId}`, A())).data;
    return api('POST', `/inventory/operations/${opId}/validate`, { ...A(), body: { version: op.version, lines: op.lines.map((l, i) => ({ lineId: l.id, doneQuantity: lines?.[i]?.doneQuantity ?? Number(l.plannedQuantity), ...(lines?.[i] ?? {}) })), ...extra } });
  };
  const receiptOf = async (poId) => (await prisma.stockOperation.findFirstOrThrow({ where: { purchaseOrderId: poId, type: 'RECEIPT' }, orderBy: { createdAt: 'asc' } })).id;

  await t.test('0. Setup', async () => {
    const login = (await api('POST', '/auth/login', { body: { email: 'admin@nusa.erp', password: 'Admin123!' } })).data;
    ctx.admin = login.token;
    ctx.tenantId = login.session.tenant.id;
    ctx.hq = login.session.activeCompany.id;
    for (const moduleId of ['products', 'purchase', 'invoicing', 'inventory', 'accounting']) {
      await prisma.moduleInstallation.upsert({ where: { tenantId_moduleId: { tenantId: ctx.tenantId, moduleId } }, create: { tenantId: ctx.tenantId, moduleId, status: 'INSTALLED', installedVersion: '1.0.0' }, update: { status: 'INSTALLED' } });
    }
    const hq = await prisma.company.findUniqueOrThrow({ where: { id: ctx.hq } });
    ctx.originalProfile = { npwp: hq.npwp, nitku: hq.nitku, isPkp: hq.isPkp };
    await prisma.company.update({ where: { id: ctx.hq }, data: { npwp: '0012345678901000', isPkp: true } });
    ctx.ppnIncluded = (await api('GET', '/taxes', A())).data.find((c) => c.code === 'PPN12-MT')?.id;
    const pcs = await prisma.uom.findFirstOrThrow({ where: { tenantId: ctx.tenantId, symbol: 'pcs' } });
    ctx.pcs = pcs.id;
    ctx.vendor = (await prisma.contact.create({ data: { tenantId: ctx.tenantId, companyId: ctx.hq, type: 'COMPANY', name: `PT Pemasok Stok ${TAG}`, isVendor: true } })).id;
    ctx.contacts.push(ctx.vendor);
    const mk = async (suffix, extra = {}) => {
      const p = await prisma.product.create({ data: { tenantId: ctx.tenantId, companyId: ctx.hq, name: `Barang Stok ${suffix} ${TAG}`, internalReference: `IAF-${TAG}-${suffix}`, productType: 'GOODS', baseUomId: pcs.id, salePrice: 2000, purchasePrice: 1000, ...extra } });
      ctx.products.push(p.id);
      return p.id;
    };
    ctx.plain = await mk('P');
    ctx.taxed = await mk('T');
    ctx.expiring = await mk('E', { trackingMethod: 'LOT', useExpirationDate: true, expirationTimeDays: 365, removalTimeDays: 30, alertTimeDays: 60 });
    ctx.serial = await mk('S', { trackingMethod: 'SERIAL' });
    ctx.lotted = await mk('L', { trackingMethod: 'LOT' });
    const wh = await api('POST', '/inventory/warehouses', { ...A(), body: { name: `Gudang 2 Langkah ${TAG}`, code: `T${TAG}`.slice(0, 6), receptionSteps: 'two_steps', deliverySteps: 'ship_only' } });
    ok(wh, 'two-step warehouse');
    ctx.whTwo = wh.data.id;
  });

  await t.test('1. Editing a confirmed order never strands goods between the steps of a route', async () => {
    const po = await makePo([{ productId: ctx.plain, description: 'x', quantity: 10, uomId: ctx.pcs, unitPrice: 500 }], { warehouseId: ctx.whTwo });
    const [line] = po.lines;
    const before = await openOps(po.id);
    assert.equal(planned(before, 'RECEIPT'), 10);
    assert.equal(planned(before, 'INTERNAL_TRANSFER'), 10, 'the receipt is followed by a put-away step');
    ok(await validate(before.find((o) => o.type === 'RECEIPT').id), 'receive all 10 into the input location');
    assert.equal(planned(await openOps(po.id), 'INTERNAL_TRANSFER'), 10, 'only the put-away is left open');

    // a price edit changes nothing in stock
    const priced = await editPo(po, [poLine(line, { unitPrice: 600 })]);
    ok(priced, 'price edit');
    assert.equal(planned(await openOps(po.id), 'INTERNAL_TRANSFER'), 10, 'the put-away of the goods that arrived stays');

    // more ordered: a receipt for the extra 5, and a put-away for them as well
    const more = await editPo(priced.data, [poLine(priced.data.lines[0], { quantity: 15 })]);
    ok(more, 'quantity up');
    const raised = await openOps(po.id);
    assert.equal(planned(raised, 'RECEIPT'), 5, 'a receipt for what is still to arrive');
    assert.equal(planned(raised, 'INTERNAL_TRANSFER'), 15, 'the put-away covers the 10 that arrived and the 5 to come');

    // less ordered than before: the receipt shrinks, the put-away follows, nothing already moved is cut
    const less = await editPo(more.data, [poLine(more.data.lines[0], { quantity: 12 })]);
    ok(less, 'quantity down');
    const lowered = await openOps(po.id);
    assert.equal(planned(lowered, 'RECEIPT'), 2);
    assert.equal(planned(lowered, 'INTERNAL_TRANSFER'), 12);
  });

  await t.test('2. Use, removal and alert dates are counted back from the expiration date of the lot', async () => {
    const po = await makePo([{ productId: ctx.expiring, description: 'x', quantity: 5, uomId: ctx.pcs, unitPrice: 500 }]);
    const op = await receiptOf(po.id);
    ok(await validate(op, [{ lotNumber: `E-${TAG}` }]), 'receive with a lot number');
    const lot = await prisma.lotSerial.findFirstOrThrow({ where: { productId: ctx.expiring, lotNumber: `E-${TAG}` } });
    assert.ok(Math.abs(lot.expirationDate.getTime() - (Date.now() + 365 * DAY)) < 2 * DAY, 'expires in a year');
    assert.equal(lot.expirationDate.getTime() - lot.removalDate.getTime(), 30 * DAY, 'removal 30 days before the expiration date');
    assert.equal(lot.expirationDate.getTime() - lot.alertDate.getTime(), 60 * DAY, 'alert 60 days before it');
    const detail = (await api('GET', `/inventory/lots/${lot.id}`, A())).data;
    assert.equal(detail.expirationStatus, 'GOOD', 'a lot that is good for a year is not expired after 30 days');
    // the list reads a past removal date the way FEFO does
    await prisma.lotSerial.update({ where: { id: lot.id }, data: { removalDate: new Date(Date.now() - DAY) } });
    assert.equal((await api('GET', `/inventory/lots/${lot.id}`, A())).data.expirationStatus, 'EXPIRED', 'past its removal date: expired');
    const filtered = await api('GET', `/inventory/lots?expirationStatus=EXPIRED&search=E-${TAG}`, A());
    ok(filtered, 'expired filter');
    assert.ok(filtered.data.items.some((l) => l.id === lot.id), 'and found by the expired filter');
  });

  await t.test('3. A receipt is valued without the PPN that the price includes', async () => {
    assert.ok(ctx.ppnIncluded, 'the price-included purchase tax exists');
    const po = await makePo([{ productId: ctx.taxed, description: 'x', quantity: 10, uomId: ctx.pcs, unitPrice: 1110, taxCodeId: ctx.ppnIncluded }]);
    ok(await validate(await receiptOf(po.id)), 'receive');
    const layer = await prisma.stockValuationLayer.findFirstOrThrow({ where: { productId: ctx.taxed }, orderBy: { createdAt: 'desc' } });
    assert.equal(Number(layer.totalValue), 10000, '10 pieces at 1.000 without the 110 of PPN each');
    assert.equal(Number(layer.unitCost), 1000);
  });

  await t.test('4. A serial that is already in stock is not received again; a lot cannot leave twice on two lines', async () => {
    const first = await makePo([{ productId: ctx.serial, description: 'x', quantity: 1, uomId: ctx.pcs, unitPrice: 500 }]);
    ok(await validate(await receiptOf(first.id), [{ lotNumber: `SN-${TAG}` }]), 'receive the serial');
    const second = await makePo([{ productId: ctx.serial, description: 'x', quantity: 1, uomId: ctx.pcs, unitPrice: 500 }]);
    const again = await validate(await receiptOf(second.id), [{ lotNumber: `SN-${TAG}` }]);
    assert.equal(again.status, 400, JSON.stringify(again.data));
    assert.match(JSON.stringify(again.data), /already in stock/);

    const stock = await makePo([{ productId: ctx.lotted, description: 'x', quantity: 10, uomId: ctx.pcs, unitPrice: 500 }]);
    const receipt = await prisma.stockOperation.findFirstOrThrow({ where: { purchaseOrderId: stock.id, type: 'RECEIPT' } });
    ok(await validate(receipt.id, [{ lotNumber: `L-${TAG}` }]), 'receive 10 of the lot');
    const delivery = await api('POST', '/inventory/operations', {
      ...A(),
      body: {
        type: 'DELIVERY',
        sourceLocationId: receipt.destinationLocationId,
        lines: [
          { productId: ctx.lotted, uomId: ctx.pcs, plannedQuantity: 6, lotNumber: `L-${TAG}` },
          { productId: ctx.lotted, uomId: ctx.pcs, plannedQuantity: 6, lotNumber: `L-${TAG}` },
        ],
      },
    });
    ok(delivery, 'a delivery with the same lot on two lines');
    ctx.ops.push(delivery.data.id);
    const refused = await validate(delivery.data.id, [{ doneQuantity: 6 }, { doneQuantity: 6 }]);
    assert.equal(refused.status, 400, JSON.stringify(refused.data));
    assert.match(JSON.stringify(refused.data), /Insufficient stock for Lot/);
    ctx.stockReceipt = receipt.id;
  });

  await t.test('5. A line of the original operation is returned once per return; the returns have their own list', async () => {
    const op = (await api('GET', `/inventory/operations/${ctx.stockReceipt}`, A())).data;
    const lineId = op.lines[0].id;
    const twice = await api('POST', `/inventory/operations/${op.id}/return`, { ...A(), body: { lines: [{ lineId, quantity: 6 }, { lineId, quantity: 6 }] } });
    assert.equal(twice.status, 400, 'twelve cannot be returned of ten by repeating the row');
    const once = await api('POST', `/inventory/operations/${op.id}/return`, { ...A(), body: { lines: [{ lineId, quantity: 4 }] } });
    ok(once, 'a return of 4');
    const listed = await api('GET', `/inventory/operations?returnOfId=${op.id}`, A());
    ok(listed, 'the returns of the receipt');
    assert.equal(listed.data.items.length, 1, 'only the returns of this operation, not every operation');
    assert.equal(listed.data.items[0].id, once.data.id);
  });
});
