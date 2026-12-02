// Receipt and billing status of purchase orders (Odoo 19 purchase receipt_status / invoice_status).
//
//   DATABASE_URL=...nusa_erp_test API_URL=http://127.0.0.1:4100/api/v1 node --test test/purchase-status.e2e.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';

const BASE_URL = process.env.API_URL || 'http://127.0.0.1:4100/api/v1';
if (!/_test\b|_test\?/.test(process.env.DATABASE_URL || '')) {
  throw new Error('purchase-status.e2e.mjs refuses to run: DATABASE_URL must point to an isolated *_test database.');
}

const prisma = new PrismaClient();
const TAG = Date.now().toString(36).slice(-5).toUpperCase();
const TODAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date());
const YESTERDAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date(Date.now() - 86_400_000));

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


test('Purchase order receipt and billing status', async (t) => {
  const ctx = { pos: [], invoices: [], contacts: [], products: [], docNo: {} };
  const A = () => ({ token: ctx.admin });

  t.after(async () => {
    try {
      const ops = await prisma.stockOperation.findMany({ where: { purchaseOrderId: { in: ctx.pos } }, select: { id: true, journalEntryId: true } });
      const opIds = ops.map((o) => o.id);
      const entries = [...(await prisma.journalEntry.findMany({ where: { invoiceId: { in: ctx.invoices } }, select: { id: true } })).map((e) => e.id), ...ops.map((o) => o.journalEntryId).filter(Boolean)];
      await prisma.documentAllocation.deleteMany({ where: { OR: [{ invoiceId: { in: ctx.invoices } }, { creditNoteId: { in: ctx.invoices } }] } });
      await prisma.stockReservation.deleteMany({ where: { operationLine: { operationId: { in: opIds } } } });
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
      await prisma.purchaseOrderLine.deleteMany({ where: { purchaseOrderId: { in: ctx.pos } } });
      await prisma.purchaseOrder.deleteMany({ where: { id: { in: ctx.pos } } });
      await prisma.product.deleteMany({ where: { id: { in: ctx.products } } });
      await prisma.contact.deleteMany({ where: { id: { in: ctx.contacts } } });
    } catch (e) {
      console.warn('Cleanup error:', e);
    }
    await prisma.$disconnect();
  });

  const statusOf = async (id) => {
    const r = await api('GET', `/purchase/orders?search=${encodeURIComponent(ctx.docNo[id])}&limit=5`, A());
    ok(r, 'list');
    const row = r.data.items.find((o) => o.id === id);
    assert.ok(row, 'the order is in the list');
    return `${row.receiptStatus}/${row.invoiceStatus}`;
  };
  const makePo = async (lines) => {
    const r = await api('POST', '/purchase/orders', { ...A(), body: { vendorId: ctx.vendor, lines } });
    ok(r, 'purchase order');
    ctx.pos.push(r.data.id);
    ctx.docNo[r.data.id] = r.data.documentNumber;
    return r.data;
  };
  const receipt = async (poId) => {
    const ops = await prisma.stockOperation.findMany({ where: { purchaseOrderId: poId, type: 'RECEIPT', status: { in: ['DRAFT', 'READY'] } }, orderBy: { createdAt: 'asc' } });
    assert.ok(ops.length > 0, 'an open receipt exists');
    return (await api('GET', `/inventory/operations/${ops[0].id}`, A())).data;
  };
  const validate = async (op, quantities, extra = {}) => {
    const r = await api('POST', `/inventory/operations/${op.id}/validate`, { ...A(), body: { version: op.version, lines: op.lines.map((l, i) => ({ lineId: l.id, doneQuantity: quantities[i] })), ...extra } });
    ok(r, 'validate receipt');
    return r.data;
  };
  const bill = async (poId) => {
    const r = await api('POST', `/invoicing/integrations/purchase-orders/${poId}/bill`, { ...A(), body: { requestKey: randomUUID() } });
    ok(r, 'vendor bill');
    ctx.invoices.push(r.data.invoice.id);
    return (await api('GET', `/invoicing/invoices/${r.data.invoice.id}`, A())).data;
  };

  await t.test('0. Setup', async () => {
    const login = (await api('POST', '/auth/login', { body: { email: 'admin@nusa.erp', password: 'Admin123!' } })).data;
    ctx.admin = login.token;
    ctx.tenantId = login.session.tenant.id;
    ctx.hq = login.session.activeCompany.id;
    for (const moduleId of ['products', 'purchase', 'invoicing', 'inventory']) {
      await prisma.moduleInstallation.upsert({ where: { tenantId_moduleId: { tenantId: ctx.tenantId, moduleId } }, create: { tenantId: ctx.tenantId, moduleId, status: 'INSTALLED', installedVersion: '1.0.0' }, update: { status: 'INSTALLED' } });
    }
    const pcs = await prisma.uom.findFirstOrThrow({ where: { tenantId: ctx.tenantId, symbol: 'pcs' } });
    ctx.pcs = pcs.id;
    ctx.vendor = (await prisma.contact.create({ data: { tenantId: ctx.tenantId, companyId: ctx.hq, type: 'COMPANY', name: `PT Pemasok Status ${TAG}`, isVendor: true } })).id;
    ctx.contacts.push(ctx.vendor);
    const mk = async (suffix, extra = {}) => {
      const p = await prisma.product.create({ data: { tenantId: ctx.tenantId, companyId: ctx.hq, name: `Barang Status ${suffix} ${TAG}`, internalReference: `PST-${TAG}-${suffix}`, productType: 'GOODS', baseUomId: pcs.id, salePrice: 2000, purchasePrice: 1000, ...extra } });
      ctx.products.push(p.id);
      return p.id;
    };
    ctx.prodA = await mk('A');
    ctx.prodB = await mk('B');
    ctx.prodR = await mk('R', { purchasePolicy: 'RECEIVED' });
  });

  await t.test('1. A draft order has no status; confirming it waits for the goods and for the bill', async () => {
    const po = await makePo([
      { productId: ctx.prodA, description: 'A', quantity: 5, uomId: ctx.pcs, unitPrice: 1000 },
      { productId: ctx.prodB, description: 'B', quantity: 3, uomId: ctx.pcs, unitPrice: 1000 },
    ]);
    ctx.po1 = po.id;
    assert.equal(await statusOf(po.id), 'NOTHING/NOTHING');
    ok(await api('POST', `/purchase/orders/${po.id}/confirm`, A()), 'confirm');
    assert.equal(await statusOf(po.id), 'PENDING/TO_INVOICE');
  });

  await t.test('2. A partial receipt makes it partially received; the rest makes it received', async () => {
    const op = await receipt(ctx.po1);
    const done = await validate(op, [5, 1]);
    assert.equal(await statusOf(ctx.po1), 'PARTIAL/TO_INVOICE', 'one line is short');
    assert.ok(done.backorder, 'the rest is a backorder');
    const rest = (await api('GET', `/inventory/operations/${done.backorder.id}`, A())).data;
    await validate(rest, [2]);
    assert.equal(await statusOf(ctx.po1), 'FULL/TO_INVOICE');
  });

  await t.test('3. Bills: a draft bill covers the order; cancelling it, posting another and crediting it move the status back and forth', async () => {
    const draft = await bill(ctx.po1);
    assert.equal(await statusOf(ctx.po1), 'FULL/INVOICED', 'a draft bill for everything');
    ok(await api('POST', `/invoicing/invoices/${draft.id}/cancel`, { ...A(), body: { version: draft.version, reason: 'Salah buat' } }), 'cancel the draft');
    assert.equal(await statusOf(ctx.po1), 'FULL/TO_INVOICE', 'nothing is billed any more');
    const second = await bill(ctx.po1);
    ok(await api('POST', `/invoicing/invoices/${second.id}/post`, { ...A(), body: { version: second.version } }), 'post the bill');
    assert.equal(await statusOf(ctx.po1), 'FULL/INVOICED');
    const cn = await api('POST', `/invoicing/invoices/${second.id}/credit-note`, A());
    ok(cn, 'credit note');
    ctx.invoices.push(cn.data.invoice.id);
    const cnDraft = (await api('GET', `/invoicing/invoices/${cn.data.invoice.id}`, A())).data;
    ok(await api('POST', `/invoicing/invoices/${cnDraft.id}/post`, { ...A(), body: { version: cnDraft.version } }), 'post the credit note');
    assert.equal(await statusOf(ctx.po1), 'FULL/TO_INVOICE', 'a posted credit note takes the bill back');
  });

  await t.test('4. A product billed on receipt has nothing to bill until it is received', async () => {
    const po = await makePo([{ productId: ctx.prodR, description: 'R', quantity: 4, uomId: ctx.pcs, unitPrice: 1000 }]);
    ok(await api('POST', `/purchase/orders/${po.id}/confirm`, A()), 'confirm');
    assert.equal(await statusOf(po.id), 'PENDING/NOTHING', 'nothing received, nothing to bill');
    const op = await receipt(po.id);
    await validate(op, [2], { createBackorder: false });
    assert.equal(await statusOf(po.id), 'PARTIAL/TO_INVOICE', 'what was received can be billed');
    const draft = await bill(po.id);
    assert.equal(draft.lines.filter((l) => l.lineKind === 'PRODUCT').reduce((s, l) => s + Number(l.quantity), 0), 2, 'the bill covers what was received');
    assert.equal(await statusOf(po.id), 'PARTIAL/INVOICED', 'received and billed in full so far');
  });

  await t.test('5. A cancelled order has no status', async () => {
    const po = await makePo([{ productId: ctx.prodA, description: 'A', quantity: 1, uomId: ctx.pcs, unitPrice: 1000 }]);
    ok(await api('POST', `/purchase/orders/${po.id}/confirm`, A()), 'confirm');
    assert.equal(await statusOf(po.id), 'PENDING/TO_INVOICE');
    ok(await api('POST', `/purchase/orders/${po.id}/cancel`, { ...A(), body: { reason: 'Batal' } }), 'cancel');
    assert.equal(await statusOf(po.id), 'NOTHING/NOTHING');
  });

  await t.test('6. The list filters on both statuses and the order itself carries them', async () => {
    const list = async (qs) => {
      const r = await api('GET', `/purchase/orders?vendorId=${ctx.vendor}&limit=100&${qs}`, A());
      ok(r, qs);
      return new Set(r.data.items.map((o) => o.id));
    };
    const [po1, poR, poC] = ctx.pos; // received in full but to bill; partly received and billed; cancelled
    const toReceive = await list('receiptStatus=PENDING,PARTIAL');
    assert.ok(toReceive.has(poR), 'a partly received order is to receive');
    assert.ok(!toReceive.has(po1) && !toReceive.has(poC), 'a fully received one and a cancelled one are not');
    const toBill = await list('invoiceStatus=TO_INVOICE');
    assert.ok(toBill.has(po1), 'an order waiting for a bill is listed');
    assert.ok(!toBill.has(poR) && !toBill.has(poC), 'a billed one and a cancelled one are not');
    const billed = await list('invoiceStatus=INVOICED');
    assert.ok(billed.has(poR) && !billed.has(po1), 'billed orders are the ones with nothing left to bill');
    assert.equal((await api('GET', '/purchase/orders?receiptStatus=NOPE', A())).status, 400, 'an unknown receipt status');
    assert.equal((await api('GET', '/purchase/orders?invoiceStatus=NOPE', A())).status, 400, 'an unknown billing status');
    const detail = (await api('GET', `/purchase/orders/${po1}`, A())).data;
    assert.equal(`${detail.receiptStatus}/${detail.invoiceStatus}`, 'FULL/TO_INVOICE', 'the order carries its statuses');
  });
});
