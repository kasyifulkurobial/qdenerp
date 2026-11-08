// Cancelling orders (Odoo button_cancel / _action_cancel), per-lot counts, returns and scrap.
//
//   DATABASE_URL=...nusa_erp_test API_URL=http://127.0.0.1:4100/api/v1 node --test test/order-cancel-return-scrap.e2e.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';

const BASE_URL = process.env.API_URL || 'http://127.0.0.1:4100/api/v1';
if (!/_test\b|_test\?/.test(process.env.DATABASE_URL || '')) {
  throw new Error('order-cancel-return-scrap.e2e.mjs refuses to run: DATABASE_URL must point to an isolated *_test database.');
}

const prisma = new PrismaClient();
const TAG = Date.now().toString(36).slice(-5).toUpperCase();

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

test('Order cancellation, per-lot counts, returns and scrap E2E', async (t) => {
  const ctx = {};
  const A = () => ({ token: ctx.token });

  t.after(async () => {
    await prisma.$disconnect();
  });

  const goods = async (name, extra = {}) =>
    (await prisma.product.create({
      data: { tenantId: ctx.tenantId, companyId: ctx.companyId, name: `${name} ${TAG}`, internalReference: `OCR-${TAG}-${name.slice(0, 4).toUpperCase()}`, productType: 'GOODS', baseUomId: ctx.pcs, salePrice: 1000, purchasePrice: 100, ...extra },
    })).id;
  const onHand = async (productId) => Number((await api('GET', `/inventory/products/${productId}/stock-summary`, A())).data.onHand);
  const receive = async (productId, qty, lotNumber) => {
    const r = await api('POST', '/inventory/operations', { ...A(), body: { type: 'RECEIPT', sourceLocationId: ctx.supplierLoc, destinationLocationId: ctx.loc, lines: [{ productId, uomId: ctx.pcs, plannedQuantity: qty }] } });
    ok(r, 'create receipt');
    const v = await api('POST', `/inventory/operations/${r.data.id}/validate`, { ...A(), body: { version: r.data.version, lines: [{ lineId: r.data.lines[0].id, doneQuantity: qty, ...(lotNumber ? { lotNumber } : {}) }] } });
    ok(v, 'validate receipt');
    return r.data.id;
  };

  await t.test('0. Setup', async () => {
    const login = await api('POST', '/auth/login', { body: { email: 'admin@nusa.erp', password: 'Admin123!' } });
    ok(login, 'login');
    ctx.token = login.data.token;
    ctx.tenantId = login.data.session.tenant.id;
    ctx.companyId = login.data.session.activeCompany.id;
    const uoms = await prisma.uom.findMany({ where: { tenantId: ctx.tenantId } });
    ctx.pcs = uoms.find((u) => u.symbol === 'pcs').id;
    ctx.svcUom = uoms.find((u) => u.symbol === 'service').id;
    const loc = (type) => prisma.stockLocation.findFirst({ where: { companyId: ctx.companyId, type, isActive: true } });
    ctx.loc = (await loc('INTERNAL')).id;
    ctx.supplierLoc = (await loc('SUPPLIER')).id;
    ctx.customerLoc = (await loc('CUSTOMER')).id;
    ctx.service = (await prisma.product.create({ data: { tenantId: ctx.tenantId, companyId: ctx.companyId, name: `Jasa OCR ${TAG}`, internalReference: `OCR-${TAG}-SVC`, productType: 'SERVICE', baseUomId: ctx.svcUom, salePrice: 1000, purchasePrice: 500 } })).id;
    ctx.partner = (await prisma.contact.create({ data: { tenantId: ctx.tenantId, companyId: ctx.companyId, type: 'COMPANY', name: `Mitra OCR ${TAG}`, isCustomer: true, isVendor: true } })).id;
  });

  await t.test('B1. A purchase order with a posted vendor bill cannot be cancelled (Odoo button_cancel)', async () => {
    const mkPo = async () => {
      const po = await api('POST', '/purchase/orders', { ...A(), body: { vendorId: ctx.partner, lines: [{ productId: ctx.service, quantity: 1, uomId: ctx.svcUom, unitPrice: 1000 }] } });
      ok(po, 'create PO');
      ok(await api('POST', `/purchase/orders/${po.data.id}/confirm`, A()), 'confirm PO');
      return po.data.id;
    };
    const billOf = async (poId) => {
      const b = await api('POST', `/invoicing/integrations/purchase-orders/${poId}/bill`, { ...A(), body: { requestKey: randomUUID() } });
      ok(b, 'bill from PO');
      return b.data.invoice.id;
    };
    const status = async (id) => (await api('GET', `/purchase/orders/${id}`, A())).data.status;
    const invoice = async (id) => (await api('GET', `/invoicing/invoices/${id}`, A())).data;

    // a draft bill does not block, and is left alone
    const po1 = await mkPo();
    const draftBill = await billOf(po1);
    ok(await api('POST', `/purchase/orders/${po1}/cancel`, { ...A(), body: { reason: 'No longer needed' } }), 'cancel with a draft bill');
    assert.equal(await status(po1), 'CANCELLED');
    assert.equal((await invoice(draftBill)).status, 'DRAFT', 'the draft bill is untouched');

    // a posted bill blocks, and the status change is rolled back
    const po2 = await mkPo();
    const bill2 = await billOf(po2);
    ok(await api('POST', `/invoicing/invoices/${bill2}/post`, { ...A(), body: { version: (await invoice(bill2)).version } }), 'post the bill');
    const blocked = await api('POST', `/purchase/orders/${po2}/cancel`, { ...A(), body: { reason: 'Try to cancel' } });
    assert.equal(blocked.status, 400, JSON.stringify(blocked.data));
    assert.match(JSON.stringify(blocked.data), /vendor bill/i);
    assert.equal(await status(po2), 'CONFIRMED', 'refused: the order is still confirmed');

    // once the bill is cancelled the order can be cancelled
    ok(await api('POST', `/invoicing/invoices/${bill2}/cancel`, { ...A(), body: { reason: 'Wrong bill', version: (await invoice(bill2)).version } }), 'cancel the bill');
    ok(await api('POST', `/purchase/orders/${po2}/cancel`, { ...A(), body: { reason: 'Now allowed' } }), 'cancel the order');
    assert.equal(await status(po2), 'CANCELLED');
  });

  await t.test('B2. Cancelling a sales order: locked is refused, draft invoices are cancelled, posted ones stay (Odoo _action_cancel)', async () => {
    const mkSo = async () => {
      const so = await api('POST', '/sales/orders', { ...A(), body: { customerId: ctx.partner, lines: [{ productId: ctx.service, quantity: 10, uomId: ctx.svcUom, unitPrice: 1000 }] } });
      ok(so, 'create SO');
      ok(await api('POST', `/sales/orders/${so.data.id}/confirm`, A()), 'confirm SO');
      return so.data.id;
    };
    const dpInvoice = async (soId) => {
      const r = await api('POST', `/invoicing/integrations/sales-orders/${soId}/invoice`, { ...A(), body: { kind: 'DOWN_PAYMENT_PERCENT', percent: 30, requestKey: randomUUID() } });
      ok(r, 'down payment invoice');
      return r.data.invoice.id;
    };
    const soStatus = async (id) => (await api('GET', `/sales/orders/${id}`, A())).data;
    const invoice = async (id) => (await api('GET', `/invoicing/invoices/${id}`, A())).data;

    // draft invoices are cancelled with the order
    const so1 = await mkSo();
    const draft = await dpInvoice(so1);
    ok(await api('POST', `/sales/orders/${so1}/cancel`, { ...A(), body: { reason: 'Customer withdrew' } }), 'cancel');
    assert.equal((await soStatus(so1)).status, 'CANCELLED');
    assert.equal((await invoice(draft)).status, 'CANCELLED', 'the draft invoice was cancelled with the order');

    // a locked order must be unlocked first (it used to be unlocked silently)
    const so2 = await mkSo();
    ok(await api('POST', `/sales/orders/${so2}/lock`, A()), 'lock');
    const locked = await api('POST', `/sales/orders/${so2}/cancel`, { ...A(), body: { reason: 'Try to cancel' } });
    assert.equal(locked.status, 400, JSON.stringify(locked.data));
    assert.match(JSON.stringify(locked.data), /locked/i);
    const still = await soStatus(so2);
    assert.equal(still.status, 'CONFIRMED');
    assert.equal(still.isLocked, true, 'still locked');
    ok(await api('POST', `/sales/orders/${so2}/unlock`, A()), 'unlock');
    ok(await api('POST', `/sales/orders/${so2}/cancel`, { ...A(), body: { reason: 'Now allowed' } }), 'cancel after unlock');

    // a posted invoice is an accounting document: it stays
    const so3 = await mkSo();
    const posted = await dpInvoice(so3);
    ok(await api('POST', `/invoicing/invoices/${posted}/post`, { ...A(), body: { version: (await invoice(posted)).version } }), 'post');
    ok(await api('POST', `/sales/orders/${so3}/cancel`, { ...A(), body: { reason: 'Cancel with a posted invoice' } }), 'cancel');
    assert.equal((await invoice(posted)).status, 'POSTED', 'the posted invoice was not touched');
  });

  await t.test('B4. A tracked product is counted lot by lot', async () => {
    const product = await goods('Lot Hitung', { trackingMethod: 'LOT' });
    await receive(product, 5, `A-${TAG}`);
    await receive(product, 5, `B-${TAG}`);
    const lot = async (n) => (await prisma.lotSerial.findFirstOrThrow({ where: { productId: product, lotNumber: `${n}-${TAG}` } })).id;
    const [lotA, lotB] = [await lot('A'), await lot('B')];
    const lotQty = async (id) => (await sum({ lotId: id, destinationLocationId: ctx.loc })) - (await sum({ lotId: id, sourceLocationId: ctx.loc }));
    const count = async (lines) => {
      const adj = await api('POST', '/inventory/operations', { ...A(), body: { type: 'ADJUSTMENT', destinationLocationId: ctx.loc, adjustmentReason: 'COUNT_CORRECTION', lines: lines.map((l) => ({ productId: product, uomId: ctx.pcs, plannedQuantity: 0, ...l })) } });
      if (adj.status >= 300) return adj;
      const v = await api('POST', `/inventory/operations/${adj.data.id}/validate`, { ...A(), body: { version: adj.data.version } });
      ok(v, 'validate adjustment');
      return adj;
    };

    // counting lot A at its real quantity changes nothing (it used to remove 5 from lot A: 5 counted vs 10 of the product)
    await count([{ lotId: lotA, countedQuantity: 5 }]);
    assert.equal(await lotQty(lotA), 5);
    assert.equal(await lotQty(lotB), 5, 'the other lot is untouched');

    await count([{ lotId: lotA, countedQuantity: 3 }]);
    assert.equal(await lotQty(lotA), 3);
    assert.equal(await lotQty(lotB), 5);
    assert.equal(await onHand(product), 8);

    // several lots of one product in the same count
    await count([{ lotId: lotA, countedQuantity: 4 }, { lotId: lotB, countedQuantity: 6 }]);
    assert.equal(await lotQty(lotA), 4);
    assert.equal(await lotQty(lotB), 6);

    // the same lot twice is still a mistake
    const dup = await count([{ lotId: lotA, countedQuantity: 1 }, { lotId: lotA, countedQuantity: 2 }]);
    assert.equal(dup.status, 400, JSON.stringify(dup.data));
    assert.match(JSON.stringify(dup.data), /more than once/i);

    // a lot that does not exist yet is created by the count
    await count([{ lotNumber: `C-${TAG}`, countedQuantity: 2 }]);
    assert.equal(await lotQty(await lot('C')), 2);
    assert.equal(await lotQty(lotA), 4, 'existing lots are untouched');
    assert.equal(await onHand(product), 12);
  });

  await t.test('B5. The backorder of a return is still a return of the same line', async () => {
    const product = await goods('Retur Sisa');
    await receive(product, 10);
    const del = await api('POST', '/inventory/operations', { ...A(), body: { type: 'DELIVERY', sourceLocationId: ctx.loc, destinationLocationId: ctx.customerLoc, partnerId: ctx.partner, lines: [{ productId: product, uomId: ctx.pcs, plannedQuantity: 10, doneQuantity: 10 }] } });
    ok(del, 'create delivery');
    const delDone = await api('POST', `/inventory/operations/${del.data.id}/validate`, { ...A(), body: { version: del.data.version } });
    ok(delDone, 'validate delivery');
    const deliveryLine = delDone.data.operation.lines[0].id;

    const r1 = await api('POST', `/inventory/operations/${del.data.id}/return`, { ...A(), body: { lines: [{ lineId: deliveryLine, quantity: 6 }] } });
    ok(r1, 'return 6');
    // only 4 come back now: the other 2 become the backorder of the return
    ok(await api('POST', `/inventory/operations/${r1.data.id}/validate`, { ...A(), body: { version: r1.data.version, lines: [{ lineId: r1.data.lines[0].id, doneQuantity: 4 }] } }), 'validate partially');

    const backorder = await prisma.stockOperation.findFirstOrThrow({ where: { backorderOfId: r1.data.id }, include: { lines: true } });
    assert.equal(backorder.returnOfId, del.data.id, 'the backorder is a return of the delivery');
    assert.equal(backorder.lines[0].returnOfLineId, deliveryLine, 'and of the same line');
    assert.equal(Number(backorder.lines[0].plannedQuantity), 2);

    // delivered 10: 4 returned + 2 planned leave 4 returnable (counted once, not twice)
    const over = await api('POST', `/inventory/operations/${del.data.id}/return`, { ...A(), body: { lines: [{ lineId: deliveryLine, quantity: 5 }] } });
    assert.equal(over.status, 400, JSON.stringify(over.data));
    const rest = await api('POST', `/inventory/operations/${del.data.id}/return`, { ...A(), body: { lines: [{ lineId: deliveryLine, quantity: 4 }] } });
    ok(rest, 'the 4 that are really left can be returned');

    // and the backorder itself can be completed
    ok(await api('POST', `/inventory/operations/${backorder.id}/validate`, { ...A(), body: { version: backorder.version, lines: [{ lineId: backorder.lines[0].id, doneQuantity: 2 }] } }), 'validate the backorder');
  });

  await t.test('B6. A return is valued at the cost of the movement it returns, not at today\'s average', async () => {
    const product = await goods('Biaya Retur');
    const receiptId = await receive(product, 10); // 10 at the purchase price 100 => average 100
    const del = await api('POST', '/inventory/operations', { ...A(), body: { type: 'DELIVERY', sourceLocationId: ctx.loc, destinationLocationId: ctx.customerLoc, partnerId: ctx.partner, lines: [{ productId: product, uomId: ctx.pcs, plannedQuantity: 4, doneQuantity: 4 }] } });
    ok(del, 'delivery');
    const delDone = await api('POST', `/inventory/operations/${del.data.id}/validate`, { ...A(), body: { version: del.data.version } });
    ok(delDone, 'validate delivery');
    const unit = async (operationId) => Number((await prisma.stockMovement.findFirstOrThrow({ where: { operationId } })).unitCost);
    assert.equal(await unit(del.data.id), 100, 'delivered at cost 100');

    // the average moves on (e.g. later purchases) before the customer sends the goods back
    await prisma.product.update({ where: { id: product }, data: { averageCost: 150 } });
    const back = await api('POST', `/inventory/operations/${del.data.id}/return`, { ...A(), body: { lines: [{ lineId: delDone.data.operation.lines[0].id, quantity: 4 }] } });
    ok(back, 'customer return');
    ok(await api('POST', `/inventory/operations/${back.data.id}/validate`, { ...A(), body: { version: back.data.version } }), 'validate customer return');
    assert.equal(await unit(back.data.id), 100, 'returned goods come back at the 100 they left with, not at 150');
    const layer = await prisma.stockValuationLayer.findFirstOrThrow({ where: { operationId: back.data.id } });
    assert.equal(Number(layer.totalValue), 400);
    // (150 x 6 + 400) / 10
    assert.equal(Number((await prisma.product.findUniqueOrThrow({ where: { id: product } })).averageCost), 130);

    // a vendor return leaves at the cost of the receipt, and the average of what stays follows
    const receipt = await prisma.stockOperation.findUniqueOrThrow({ where: { id: receiptId }, include: { lines: true } });
    const vendorBack = await api('POST', `/inventory/operations/${receiptId}/return`, { ...A(), body: { lines: [{ lineId: receipt.lines[0].id, quantity: 2 }] } });
    ok(vendorBack, 'vendor return');
    assert.equal(vendorBack.data.type, 'DELIVERY');
    ok(await api('POST', `/inventory/operations/${vendorBack.data.id}/validate`, { ...A(), body: { version: vendorBack.data.version } }), 'validate vendor return');
    assert.equal(await unit(vendorBack.data.id), 100, 'returned to the vendor at the receipt cost');
    // (130 x 10 - 2 x 100) / 8
    assert.equal(Number((await prisma.product.findUniqueOrThrow({ where: { id: product } })).averageCost), 137.5);
  });

  await t.test('B7. A scrap order validated twice at once scraps the stock once; a validated one cannot be cancelled', async () => {
    const product = await goods('Scrap Ganda');
    await receive(product, 10);
    const scrap = await api('POST', '/inventory/scraps', { ...A(), body: { productId: product, sourceLocationId: ctx.loc, quantity: 6, reason: 'Broken', autoValidate: false } });
    ok(scrap, 'create scrap');

    const results = await Promise.all([
      api('POST', `/inventory/scraps/${scrap.data.id}/validate`, { ...A(), body: {} }),
      api('POST', `/inventory/scraps/${scrap.data.id}/validate`, { ...A(), body: {} }),
    ]);
    const statuses = results.map((r) => r.status).sort();
    assert.ok(statuses[0] >= 200 && statuses[0] < 300, `one validation succeeds: ${statuses}`);
    assert.ok(statuses[1] >= 400 && statuses[1] < 500, `the other is refused: ${statuses}`);
    assert.equal(await onHand(product), 4, 'stock was scrapped once (10 - 6), not twice');
    assert.equal(await prisma.stockOperation.count({ where: { notes: { contains: scrap.data.scrapNumber } } }), 1, 'one stock operation');

    const cancel = await api('POST', `/inventory/scraps/${scrap.data.id}/cancel`, A());
    assert.equal(cancel.status, 400, 'a validated scrap cannot be cancelled');
    assert.equal((await api('GET', `/inventory/scraps/${scrap.data.id}`, A())).data.status, 'VALIDATED', 'still validated');
  });
});
