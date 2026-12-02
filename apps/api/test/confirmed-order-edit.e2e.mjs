// Editing a confirmed sales or purchase order (Odoo 19: an order can be changed after confirmation): quantities, new and removed
// lines, within what was delivered, received and invoiced already; open stock documents and statuses follow.
//
//   DATABASE_URL=...nusa_erp_test API_URL=http://127.0.0.1:4100/api/v1 node --test test/confirmed-order-edit.e2e.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';

const BASE_URL = process.env.API_URL || 'http://127.0.0.1:4100/api/v1';
if (!/_test\b|_test\?/.test(process.env.DATABASE_URL || '')) {
  throw new Error('confirmed-order-edit.e2e.mjs refuses to run: DATABASE_URL must point to an isolated *_test database.');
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

test('Editing confirmed orders', async (t) => {
  const ctx = { sos: [], pos: [], invoices: [], contacts: [], products: [] };
  const A = () => ({ token: ctx.admin });

  t.after(async () => {
    try {
      const ops = await prisma.stockOperation.findMany({ where: { OR: [{ salesOrderId: { in: ctx.sos } }, { purchaseOrderId: { in: ctx.pos } }] }, select: { id: true, journalEntryId: true } });
      const opIds = ops.map((o) => o.id);
      const entries = [...(await prisma.journalEntry.findMany({ where: { invoiceId: { in: ctx.invoices } }, select: { id: true } })).map((e) => e.id), ...ops.map((o) => o.journalEntryId).filter(Boolean)];
      await prisma.documentAllocation.deleteMany({ where: { OR: [{ invoiceId: { in: ctx.invoices } }, { creditNoteId: { in: ctx.invoices } }] } });
      await prisma.stockReservation.deleteMany({ where: { productId: { in: ctx.products } } });
      await prisma.stockValuationLayer.deleteMany({ where: { productId: { in: ctx.products } } });
      await prisma.stockMovement.deleteMany({ where: { productId: { in: ctx.products } } });
      await prisma.stockOperationLine.deleteMany({ where: { operationId: { in: opIds } } });
      await prisma.stockOperation.updateMany({ where: { id: { in: opIds } }, data: { journalEntryId: null, backorderOfId: null, chainedPredecessorId: null } });
      await prisma.stockOperation.deleteMany({ where: { id: { in: opIds } } });
      await prisma.journalEntryLine.deleteMany({ where: { entryId: { in: entries } } });
      await prisma.journalEntry.updateMany({ where: { id: { in: entries } }, data: { reversalOfId: null } });
      await prisma.journalEntry.deleteMany({ where: { id: { in: entries } } });
      await prisma.invoiceLine.deleteMany({ where: { invoiceId: { in: ctx.invoices } } });
      await prisma.invoice.updateMany({ where: { id: { in: ctx.invoices } }, data: { reversedInvoiceId: null } });
      await prisma.invoice.deleteMany({ where: { id: { in: ctx.invoices } } });
      await prisma.salesOrderLine.deleteMany({ where: { salesOrderId: { in: ctx.sos } } });
      await prisma.salesOrder.deleteMany({ where: { id: { in: ctx.sos } } });
      await prisma.purchaseOrderLine.deleteMany({ where: { purchaseOrderId: { in: ctx.pos } } });
      await prisma.purchaseOrder.deleteMany({ where: { id: { in: ctx.pos } } });
      await prisma.product.deleteMany({ where: { id: { in: ctx.products } } });
      await prisma.contact.deleteMany({ where: { id: { in: ctx.contacts } } });
    } catch (e) {
      console.warn('Cleanup error:', e);
    }
    await prisma.$disconnect();
  });

  const lineBody = (l) => ({ id: l.id, productId: l.productId, quantity: Number(l.quantity), uomId: l.uomId, unitPrice: Number(l.unitPrice), discountPercent: Number(l.discountPercent ?? 0), ...(l.description ? { description: l.description } : {}) });
  const getSo = async (id) => (await api('GET', `/sales/orders/${id}`, A())).data;
  const getPo = async (id) => (await api('GET', `/purchase/orders/${id}`, A())).data;
  const openOpLines = async (where) => {
    const ops = await prisma.stockOperation.findMany({ where: { ...where, status: { in: ['DRAFT', 'READY'] } }, include: { lines: { orderBy: { sequence: 'asc' } } }, orderBy: { createdAt: 'asc' } });
    return ops.flatMap((o) => o.lines.map((l) => ({ opId: o.id, productId: l.productId, planned: Number(l.plannedQuantity), salesOrderLineId: l.salesOrderLineId, purchaseOrderLineId: l.purchaseOrderLineId })));
  };
  const makeSo = async (lines) => {
    const r = await api('POST', '/sales/orders', { ...A(), body: { customerId: ctx.customer, lines } });
    ok(r, 'sales order');
    ctx.sos.push(r.data.id);
    ok(await api('POST', `/sales/orders/${r.data.id}/confirm`, A()), 'confirm');
    return getSo(r.data.id);
  };
  const makePo = async (lines) => {
    const r = await api('POST', '/purchase/orders', { ...A(), body: { vendorId: ctx.vendor, lines } });
    ok(r, 'purchase order');
    ctx.pos.push(r.data.id);
    ok(await api('POST', `/purchase/orders/${r.data.id}/confirm`, A()), 'confirm');
    return getPo(r.data.id);
  };
  const edit = (so, lines, extra = {}) => api('PATCH', `/sales/orders/${so.id}`, { ...A(), body: { version: so.version, lines, ...extra } });
  const editPo = (po, lines, extra = {}) => api('PUT', `/purchase/orders/${po.id}`, { ...A(), body: { version: po.version, lines, ...extra } });
  const validateFull = async (opId, quantities, extra = {}) => {
    const op = (await api('GET', `/inventory/operations/${opId}`, A())).data;
    if (op.status === 'DRAFT') {
      const ready = await api('POST', `/inventory/operations/${opId}/ready`, { ...A(), body: { version: op.version } });
      ok(ready, 'mark ready');
    }
    const cur = (await api('GET', `/inventory/operations/${opId}`, A())).data;
    const r = await api('POST', `/inventory/operations/${opId}/validate`, { ...A(), body: { version: cur.version, lines: cur.lines.map((l, i) => ({ lineId: l.id, doneQuantity: quantities?.[i] ?? Number(l.plannedQuantity) })), ...extra } });
    ok(r, 'validate');
    return r.data;
  };
  const stockUp = async (productId, quantity) => {
    const po = await makePo([{ productId, description: 'stock', quantity, uomId: ctx.pcs, unitPrice: 100 }]);
    const op = (await openOpLines({ purchaseOrderId: po.id }))[0];
    await validateFull(op.opId);
  };

  await t.test('0. Setup', async () => {
    const login = (await api('POST', '/auth/login', { body: { email: 'admin@nusa.erp', password: 'Admin123!' } })).data;
    ctx.admin = login.token;
    ctx.tenantId = login.session.tenant.id;
    ctx.hq = login.session.activeCompany.id;
    for (const moduleId of ['products', 'sales', 'purchase', 'invoicing', 'inventory']) {
      await prisma.moduleInstallation.upsert({ where: { tenantId_moduleId: { tenantId: ctx.tenantId, moduleId } }, create: { tenantId: ctx.tenantId, moduleId, status: 'INSTALLED', installedVersion: '1.0.0' }, update: { status: 'INSTALLED' } });
    }
    const pcs = await prisma.uom.findFirstOrThrow({ where: { tenantId: ctx.tenantId, symbol: 'pcs' } });
    ctx.pcs = pcs.id;
    const contact = (name, extra) => prisma.contact.create({ data: { tenantId: ctx.tenantId, companyId: ctx.hq, type: 'COMPANY', name: `${name} ${TAG}`, ...extra } });
    ctx.customer = (await contact('PT Pelanggan Edit', { isCustomer: true })).id;
    ctx.vendor = (await contact('PT Pemasok Edit', { isVendor: true })).id;
    ctx.vendor2 = (await contact('PT Pemasok Dua', { isVendor: true })).id;
    ctx.contacts.push(ctx.customer, ctx.vendor, ctx.vendor2);
    const mk = async (suffix) => {
      const p = await prisma.product.create({ data: { tenantId: ctx.tenantId, companyId: ctx.hq, name: `Barang Edit ${suffix} ${TAG}`, internalReference: `CED-${TAG}-${suffix}`, productType: 'GOODS', baseUomId: pcs.id, salePrice: 1000, purchasePrice: 500 } });
      ctx.products.push(p.id);
      return p.id;
    };
    ctx.prodA = await mk('A');
    ctx.prodB = await mk('B');
    ctx.prodC = await mk('C');
    for (const p of [ctx.prodA, ctx.prodB, ctx.prodC]) await stockUp(p, 50);
  });

  await t.test('1. A confirmed sales order is edited: quantities, a new line, a removed line; the delivery follows', async () => {
    const so = await makeSo([
      { productId: ctx.prodA, quantity: 5, uomId: ctx.pcs, unitPrice: 1000 },
      { productId: ctx.prodB, quantity: 3, uomId: ctx.pcs, unitPrice: 1000 },
    ]);
    ctx.so1 = so.id;
    const [a, b] = so.lines;
    assert.deepEqual((await openOpLines({ salesOrderId: so.id })).map((l) => l.planned), [5, 3]);

    // quantity up, a new line
    const up = await edit(so, [{ ...lineBody(a), quantity: 8 }, lineBody(b), { productId: ctx.prodC, quantity: 2, uomId: ctx.pcs, unitPrice: 1000 }]);
    ok(up, 'edit');
    assert.equal(Number(up.data.totalAmount), 13000, '8 + 3 + 2 pieces at 1.000');
    assert.equal(up.data.version, so.version + 1);
    const lines = await openOpLines({ salesOrderId: so.id });
    assert.deepEqual(lines.map((l) => l.planned), [8, 3, 2], 'the open delivery asks for what the order asks for');
    assert.equal(lines.find((l) => l.productId === ctx.prodA).salesOrderLineId, a.id, 'and the line keeps its link');

    // quantity down, a line removed
    const now = await getSo(so.id);
    const c = now.lines.find((l) => l.productId === ctx.prodC);
    const down = await edit(now, [{ ...lineBody(now.lines.find((l) => l.id === a.id)), quantity: 4 }, lineBody(now.lines.find((l) => l.id === b.id))]);
    ok(down, 'edit down');
    assert.equal(Number(down.data.totalAmount), 7000);
    assert.deepEqual((await openOpLines({ salesOrderId: so.id })).map((l) => l.planned), [4, 3]);
    assert.equal(await prisma.salesOrderLine.count({ where: { id: c.id } }), 0, 'the removed line is gone');
    assert.equal((await getSo(so.id)).invoiceStatus, 'TO_INVOICE');
  });

  await t.test('2. Fixed fields, stale versions and subscriptions', async () => {
    const so = await getSo(ctx.so1);
    const lines = so.lines.map(lineBody);
    assert.equal((await edit(so, lines, { customerId: randomUUID() })).status, 400, 'the customer is fixed');
    assert.equal((await edit(so, lines, { currencyCode: 'USD' })).status, 400, 'so is the currency');
    const stale = await api('PATCH', `/sales/orders/${so.id}`, { ...A(), body: { version: so.version - 1, lines } });
    assert.equal(stale.status, 409);
    assert.equal((await edit(so, [{ ...lines[0], id: randomUUID() }])).status, 400, 'a line of another order');
    ok(await edit(so, lines, { notes: 'Catatan setelah konfirmasi' }), 'notes on a confirmed order');
  });

  await t.test('3. Invoiced lines: nothing below what is invoiced, no removal, no new price', async () => {
    const so = await getSo(ctx.so1);
    const [a, b] = so.lines;
    const bill = await api('POST', `/invoicing/integrations/sales-orders/${so.id}/invoice`, { ...A(), body: { kind: 'REGULAR', requestKey: randomUUID() } });
    ok(bill, 'invoice');
    ctx.invoices.push(bill.data.invoice.id);
    assert.equal((await getSo(so.id)).invoiceStatus, 'INVOICED');
    const cur = await getSo(so.id);
    assert.equal((await edit(cur, [{ ...lineBody(a), quantity: 3 }, lineBody(b)])).status, 400, 'below what is invoiced');
    assert.equal((await edit(cur, [lineBody(a)])).status, 400, 'an invoiced line cannot be removed');
    assert.equal((await edit(cur, [{ ...lineBody(a), unitPrice: 1500 }, lineBody(b)])).status, 400, 'nor repriced');
    const more = await edit(cur, [{ ...lineBody(a), quantity: 6 }, lineBody(b)]);
    ok(more, 'more than invoiced is fine');
    assert.equal((await getSo(so.id)).invoiceStatus, 'TO_INVOICE', 'the extra pieces are still to invoice');
    assert.deepEqual((await openOpLines({ salesOrderId: so.id })).map((l) => l.planned), [6, 3]);
    // a cancelled invoice no longer holds the line
    const draft = (await api('GET', `/invoicing/invoices/${bill.data.invoice.id}`, A())).data;
    ok(await api('POST', `/invoicing/invoices/${draft.id}/cancel`, { ...A(), body: { version: draft.version, reason: 'Salah buat' } }), 'cancel the draft');
    const fresh = await getSo(so.id);
    ok(await edit(fresh, [{ ...lineBody(fresh.lines.find((l) => l.id === a.id)) }]), 'a line that only a cancelled invoice knew can go');
    assert.equal(await prisma.salesOrderLine.count({ where: { id: b.id } }), 0);
  });

  await t.test('4. Delivered lines: nothing below what was delivered; more than ordered opens a new delivery', async () => {
    const so = await makeSo([{ productId: ctx.prodA, quantity: 4, uomId: ctx.pcs, unitPrice: 1000 }, { productId: ctx.prodB, quantity: 2, uomId: ctx.pcs, unitPrice: 1000 }]);
    const [a, b] = so.lines;
    const first = (await openOpLines({ salesOrderId: so.id }))[0];
    await validateFull(first.opId);
    assert.equal((await openOpLines({ salesOrderId: so.id })).length, 0, 'delivered in full');
    const cur = await getSo(so.id);
    assert.equal((await edit(cur, [{ ...lineBody(a), quantity: 3 }, lineBody(b)])).status, 400, 'below what was delivered');
    assert.equal((await edit(cur, [lineBody(a)])).status, 400, 'a delivered line cannot be removed');
    ok(await edit(cur, [{ ...lineBody(a), quantity: 6 }, lineBody(b)]), 'more than was delivered');
    const open = await openOpLines({ salesOrderId: so.id });
    assert.deepEqual(open.map((l) => l.planned), [2], 'a new delivery for the 2 that are left');
    // and brought down again, the open delivery goes
    const again = await getSo(so.id);
    ok(await edit(again, [{ ...lineBody(again.lines.find((l) => l.id === a.id)), quantity: 4 }, lineBody(again.lines.find((l) => l.id === b.id))]), 'back to what was delivered');
    assert.equal((await openOpLines({ salesOrderId: so.id })).length, 0, 'nothing left to deliver, the open delivery is cancelled');
    assert.equal(await prisma.stockOperation.count({ where: { salesOrderId: so.id, status: 'CANCELLED' } }), 1);
  });

  await t.test('W3. A delivered line of a confirmed order cannot be made optional (it would leave the total and every guard)', async () => {
    const so = await makeSo([{ productId: ctx.prodA, quantity: 4, uomId: ctx.pcs, unitPrice: 1000 }, { productId: ctx.prodB, quantity: 2, uomId: ctx.pcs, unitPrice: 1000 }]);
    const [a, b] = so.lines;
    const first = (await openOpLines({ salesOrderId: so.id }))[0];
    await validateFull(first.opId);
    const cur = await getSo(so.id);
    const total = cur.totalAmount;
    const flipped = await edit(cur, [{ ...lineBody(a), isOptional: true }, lineBody(b)]);
    assert.equal(flipped.status, 400, 'a delivered line cannot become optional');
    assert.match(JSON.stringify(flipped.data), /optional/i);
    assert.equal((await getSo(so.id)).totalAmount, total, 'the total did not change');
  });

  await t.test('Z18. An order edit leaves a stock document alone that was finished while the edit waited for it', async () => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const so = await makeSo([{ productId: ctx.prodA, quantity: 4, uomId: ctx.pcs, unitPrice: 1000 }]);
    const [a] = so.lines;
    const first = (await openOpLines({ salesOrderId: so.id }))[0];
    const reservedBefore = await prisma.stockReservation.count({ where: { operationLine: { operationId: first.opId }, status: 'ACTIVE' } });
    // the warehouse holds the delivery and finishes it (here: marks it done) while the order edit is waiting for it
    const finisher = prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM mod_inventory_operations WHERE id = ${first.opId} FOR UPDATE`;
      await sleep(1500);
      await tx.stockOperation.update({ where: { id: first.opId }, data: { status: 'DONE' } });
    }, { timeout: 20000 });
    await sleep(300);
    const res = await edit(so, [{ ...lineBody(a), quantity: 6 }]);
    await finisher;
    try {
      assert.ok(res.status < 500, `the edit answers (got ${res.status})`);
      const op = await prisma.stockOperation.findUniqueOrThrow({ where: { id: first.opId }, include: { lines: true } });
      assert.equal(op.status, 'DONE', 'the finished document is not set back to open');
      assert.equal(Number(op.lines[0].plannedQuantity), 4, 'and its lines are not rewritten');
      assert.equal(await prisma.stockReservation.count({ where: { operationLine: { operationId: first.opId }, status: 'ACTIVE' } }), reservedBefore, 'its reservations are not released and re-made');
    } finally {
      await prisma.stockOperation.update({ where: { id: first.opId }, data: { status: 'CANCELLED' } }).catch(() => {});
    }
  });

  await t.test('5. A confirmed purchase order: the receipt, the bill and the status follow', async () => {
    const po = await makePo([
      { productId: ctx.prodA, description: 'A', quantity: 6, uomId: ctx.pcs, unitPrice: 500 },
      { productId: ctx.prodB, description: 'B', quantity: 4, uomId: ctx.pcs, unitPrice: 500 },
    ]);
    const [a, b] = po.lines;
    const body = (l, extra = {}) => ({ id: l.id, productId: l.productId, description: l.description || 'x', quantity: Number(l.quantity), uomId: l.uomId, unitPrice: Number(l.unitPrice), ...extra });
    const up = await editPo(po, [body(a, { quantity: 9 }), body(b), { productId: ctx.prodC, description: 'C', quantity: 3, uomId: ctx.pcs, unitPrice: 500 }]);
    ok(up, 'edit');
    assert.equal(Number(up.data.totalAmount), 8000, '16 pieces at 500');
    assert.deepEqual((await openOpLines({ purchaseOrderId: po.id })).map((l) => l.planned), [9, 4, 3]);

    // receive part of it: validate the receipt for 5 + 4 + 0 and keep the rest as a backorder
    const op = (await openOpLines({ purchaseOrderId: po.id }))[0];
    await validateFull(op.opId, [5, 4, 0], { createBackorder: true });
    const cur = await getPo(po.id);
    assert.equal((await editPo(cur, [body(cur.lines.find((l) => l.id === a.id), { quantity: 4 }), body(cur.lines.find((l) => l.id === b.id))])).status, 400, 'below what was received');
    assert.equal((await editPo(cur, [body(cur.lines.find((l) => l.id === a.id))])).status, 400, 'a received line cannot be removed');
    const rest = await editPo(cur, [body(cur.lines.find((l) => l.id === a.id), { quantity: 7 }), body(cur.lines.find((l) => l.id === b.id))]);
    ok(rest, 'down to 7 (5 received)');
    assert.deepEqual((await openOpLines({ purchaseOrderId: po.id })).map((l) => l.planned), [2], 'the backorder asks for what is left; the removed line left it');
    assert.equal((await api('PUT', `/purchase/orders/${po.id}`, { ...A(), body: { version: rest.data.version, vendorId: ctx.vendor2 } })).status, 400, 'the vendor is fixed');
    assert.equal((await api('PUT', `/purchase/orders/${po.id}`, { ...A(), body: { version: 1, notes: 'x' } })).status, 409, 'a stale version');
    const listed = (await api('GET', `/purchase/orders?search=${encodeURIComponent(po.documentNumber)}`, A())).data.items[0];
    assert.equal(`${listed.receiptStatus}/${listed.invoiceStatus}`, 'PARTIAL/TO_INVOICE');
  });
});
