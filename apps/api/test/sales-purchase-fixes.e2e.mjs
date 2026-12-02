// Sales and Purchase fixes from the Odoo 19 parity audit: optional lines, units of measure, invoicing status, date ranges,
// subscriptions, template products, vendor prices, purchase edit conflicts, alternatives.
//
//   DATABASE_URL=...nusa_erp_test API_URL=http://127.0.0.1:4100/api/v1 node --test test/sales-purchase-fixes.e2e.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';

const BASE_URL = process.env.API_URL || 'http://127.0.0.1:4100/api/v1';
if (!/_test\b|_test\?/.test(process.env.DATABASE_URL || '')) {
  throw new Error('sales-purchase-fixes.e2e.mjs refuses to run: DATABASE_URL must point to an isolated *_test database.');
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

test('Sales and Purchase parity fixes', async (t) => {
  const ctx = { orders: [], invoices: [], purchaseOrders: [], contacts: [], products: [], uoms: [], templates: [], prices: [] };
  const A = () => ({ token: ctx.admin });

  t.after(async () => {
    try {
      const ops = await prisma.stockOperation.findMany({ where: { OR: [{ salesOrderId: { in: ctx.orders } }, { purchaseOrderId: { in: ctx.purchaseOrders } }] }, select: { id: true, journalEntryId: true } });
      const opIds = ops.map((o) => o.id);
      const entries = [...(await prisma.journalEntry.findMany({ where: { invoiceId: { in: ctx.invoices } }, select: { id: true } })).map((e) => e.id), ...ops.map((o) => o.journalEntryId).filter(Boolean)];
      await prisma.documentAllocation.deleteMany({ where: { OR: [{ invoiceId: { in: ctx.invoices } }, { creditNoteId: { in: ctx.invoices } }] } });
      await prisma.stockReservation.deleteMany({ where: { operationLine: { operationId: { in: opIds } } } });
      await prisma.stockValuationLayer.deleteMany({ where: { operationId: { in: opIds } } });
      await prisma.stockMovement.deleteMany({ where: { operationId: { in: opIds } } });
      await prisma.stockOperationLine.deleteMany({ where: { operationId: { in: opIds } } });
      await prisma.stockOperation.updateMany({ where: { id: { in: opIds } }, data: { journalEntryId: null, backorderOfId: null, chainedPredecessorId: null } });
      await prisma.stockOperation.deleteMany({ where: { id: { in: opIds } } });
      await prisma.journalEntryLine.deleteMany({ where: { entryId: { in: entries } } });
      await prisma.journalEntry.updateMany({ where: { id: { in: entries } }, data: { reversalOfId: null } });
      await prisma.journalEntry.deleteMany({ where: { id: { in: entries } } });
      await prisma.invoiceLine.deleteMany({ where: { invoiceId: { in: ctx.invoices } } });
      await prisma.invoice.updateMany({ where: { id: { in: ctx.invoices } }, data: { reversedInvoiceId: null } });
      await prisma.invoice.deleteMany({ where: { id: { in: ctx.invoices } } });
      await prisma.salesOrderLine.deleteMany({ where: { salesOrderId: { in: ctx.orders } } });
      await prisma.salesOrder.deleteMany({ where: { id: { in: ctx.orders } } });
      await prisma.purchaseOrderLine.deleteMany({ where: { purchaseOrderId: { in: ctx.purchaseOrders } } });
      await prisma.purchaseOrder.deleteMany({ where: { id: { in: ctx.purchaseOrders } } });
      await prisma.vendorProductPrice.deleteMany({ where: { productId: { in: ctx.products } } });
      await prisma.quotationTemplateLine.deleteMany({ where: { templateId: { in: ctx.templates } } });
      await prisma.quotationTemplate.deleteMany({ where: { id: { in: ctx.templates } } });
      await prisma.product.deleteMany({ where: { id: { in: ctx.products } } });
      await prisma.uom.deleteMany({ where: { id: { in: ctx.uoms } } });
      await prisma.contact.deleteMany({ where: { id: { in: ctx.contacts } } });
    } catch (e) {
      console.warn('Cleanup error:', e);
    }
    await prisma.$disconnect();
  });

  const so = async (customerId, lines, extra = {}) => {
    const r = await api('POST', '/sales/orders', { ...A(), body: { customerId, lines, ...extra } });
    ok(r, 'sales order');
    ctx.orders.push(r.data.id);
    return r.data;
  };
  const detail = async (id) => (await api('GET', `/sales/orders/${id}`, A())).data;
  const invoiceOf = (id) => api('POST', `/invoicing/integrations/sales-orders/${id}/invoice`, { ...A(), body: { kind: 'REGULAR', requestKey: randomUUID() } });

  await t.test('0. Setup', async () => {
    const login = (await api('POST', '/auth/login', { body: { email: 'admin@nusa.erp', password: 'Admin123!' } })).data;
    ctx.admin = login.token;
    ctx.tenantId = login.session.tenant.id;
    ctx.hq = login.session.activeCompany.id;
    ctx.jkt = login.session.companies.find((c) => c.companyCode === 'JKT01').companyId;
    for (const moduleId of ['products', 'sales', 'purchase', 'invoicing', 'inventory']) {
      await prisma.moduleInstallation.upsert({ where: { tenantId_moduleId: { tenantId: ctx.tenantId, moduleId } }, create: { tenantId: ctx.tenantId, moduleId, status: 'INSTALLED', installedVersion: '1.0.0' }, update: { status: 'INSTALLED' } });
    }
    const pcs = await prisma.uom.findFirstOrThrow({ where: { tenantId: ctx.tenantId, symbol: 'pcs' } });
    ctx.pcs = pcs.id;
    const dozen = await prisma.uom.create({ data: { tenantId: ctx.tenantId, categoryId: pcs.categoryId, name: `Lusin ${TAG}`, symbol: `ls${TAG}`.slice(0, 8), conversionFactor: 12, isBaseUnit: false } });
    ctx.dozen = dozen.id;
    ctx.uoms.push(dozen.id);
    ctx.otherUom = (await prisma.uom.findFirstOrThrow({ where: { tenantId: ctx.tenantId, categoryId: { not: pcs.categoryId }, isActive: true } })).id;
    const contact = (name, extra) => prisma.contact.create({ data: { tenantId: ctx.tenantId, companyId: ctx.hq, type: 'COMPANY', name: `${name} ${TAG}`, ...extra } });
    ctx.customer = (await contact('PT Pelanggan Uji', { isCustomer: true })).id;
    ctx.vendor = (await contact('PT Pemasok Uji', { isVendor: true })).id;
    ctx.vendor2 = (await contact('PT Pemasok Dua', { isVendor: true })).id;
    ctx.contacts.push(ctx.customer, ctx.vendor, ctx.vendor2);
    const product = await prisma.product.create({ data: { tenantId: ctx.tenantId, companyId: ctx.hq, name: `Barang Uji ${TAG}`, internalReference: `SPF-${TAG}-A`, productType: 'GOODS', baseUomId: pcs.id, salePrice: 1000, purchasePrice: 500 } });
    ctx.product = product.id;
    ctx.products.push(product.id);
  });

  await t.test('1. Optional lines are an offer: not delivered, not invoiced, not in the total', async () => {
    const order = await so(ctx.customer, [
      { productId: ctx.product, quantity: 2, uomId: ctx.pcs, unitPrice: 1000 },
      { productId: ctx.product, quantity: 1, uomId: ctx.pcs, unitPrice: 50000, isOptional: true },
    ]);
    assert.equal(order.totalAmount, '2000.00', 'the total leaves the optional line out');
    ok(await api('POST', `/sales/orders/${order.id}/confirm`, A()), 'confirm');
    const ops = await prisma.stockOperation.findMany({ where: { salesOrderId: order.id }, include: { lines: true } });
    assert.equal(ops.length, 1);
    assert.deepEqual(ops[0].lines.map((l) => Number(l.plannedQuantity)), [2], 'the delivery has only the line that was sold');
    const inv = await invoiceOf(order.id);
    ok(inv, 'draft invoice');
    ctx.invoices.push(inv.data.invoice.id);
    assert.equal(inv.data.invoice.totalAmount, '2000.00', 'the invoice does not bill the optional line');
    const lines = await prisma.invoiceLine.findMany({ where: { invoiceId: inv.data.invoice.id, lineKind: 'PRODUCT' } });
    assert.equal(lines.length, 1);
  });

  await t.test('2. The catalog price and cost follow the unit of the line; a typed price is left alone', async () => {
    const order = await so(ctx.customer, [
      { productId: ctx.product, quantity: 1, uomId: ctx.dozen },
      { productId: ctx.product, quantity: 1, uomId: ctx.dozen, unitPrice: 5000 },
      { productId: ctx.product, quantity: 3, uomId: ctx.pcs },
    ]);
    const rows = await prisma.salesOrderLine.findMany({ where: { salesOrderId: order.id }, orderBy: { sequence: 'asc' } });
    assert.deepEqual(rows.map((r) => r.unitPrice.toFixed(2)), ['12000.00', '5000.00', '1000.00'], 'a dozen of a product priced per piece is 12 pieces');
    assert.deepEqual(rows.map((r) => r.costPrice.toFixed(2)), ['6000.00', '6000.00', '500.00'], 'and costs 12 pieces');
    assert.equal(order.totalAmount, '20000.00', '12.000 + 5.000 + 3 x 1.000');
  });

  await t.test('3. The invoicing status of an order follows its invoices', async () => {
    const order = await so(ctx.customer, [{ productId: ctx.product, quantity: 3, uomId: ctx.pcs, unitPrice: 1000 }]);
    ok(await api('POST', `/sales/orders/${order.id}/confirm`, A()), 'confirm');
    assert.equal((await detail(order.id)).invoiceStatus, 'TO_INVOICE');
    const first = await invoiceOf(order.id);
    ok(first, 'draft invoice');
    ctx.invoices.push(first.data.invoice.id);
    assert.equal((await detail(order.id)).invoiceStatus, 'INVOICED', 'invoiced in full');

    const draft = (await api('GET', `/invoicing/invoices/${first.data.invoice.id}`, A())).data;
    ok(await api('POST', `/invoicing/invoices/${draft.id}/cancel`, { ...A(), body: { version: draft.version, reason: 'Salah buat' } }), 'cancel the draft');
    assert.equal((await detail(order.id)).invoiceStatus, 'TO_INVOICE', 'a cancelled draft invoices nothing: the order is to invoice again');

    const second = await invoiceOf(order.id);
    ok(second, 'second draft');
    ctx.invoices.push(second.data.invoice.id);
    const d2 = (await api('GET', `/invoicing/invoices/${second.data.invoice.id}`, A())).data;
    ok(await api('POST', `/invoicing/invoices/${d2.id}/post`, { ...A(), body: { version: d2.version } }), 'post');
    assert.equal((await detail(order.id)).invoiceStatus, 'INVOICED');

    const cn = await api('POST', `/invoicing/invoices/${d2.id}/credit-note`, A());
    ok(cn, 'credit note');
    ctx.invoices.push(cn.data.invoice.id);
    const cnDraft = (await api('GET', `/invoicing/invoices/${cn.data.invoice.id}`, A())).data;
    ok(await api('POST', `/invoicing/invoices/${cnDraft.id}/post`, { ...A(), body: { version: cnDraft.version } }), 'post the credit note');
    assert.equal((await detail(order.id)).invoiceStatus, 'TO_INVOICE', 'a posted credit note takes the invoice back');
  });

  await t.test('4. A date range covers its last day; a list keeps to its own statuses', async () => {
    const quotation = await so(ctx.customer, [{ productId: ctx.product, quantity: 1, uomId: ctx.pcs, unitPrice: 1000 }]);
    const confirmed = await so(ctx.customer, [{ productId: ctx.product, quantity: 1, uomId: ctx.pcs, unitPrice: 1000 }]);
    ok(await api('POST', `/sales/orders/${confirmed.id}/confirm`, A()), 'confirm');
    const range = `startDate=${TODAY}&endDate=${TODAY}&customerId=${ctx.customer}&limit=100`;
    const quotations = await api('GET', `/sales/quotations?${range}`, A());
    ok(quotations, 'quotations of today');
    assert.ok(quotations.data.data.some((q) => q.id === quotation.id), 'a quotation of the last day of the range is listed');
    const orders = await api('GET', `/sales/orders?${range}`, A());
    assert.ok(orders.data.data.some((o) => o.id === confirmed.id), 'so is an order');
    const wrong = await api('GET', `/sales/quotations?status=CONFIRMED&customerId=${ctx.customer}&limit=100`, A());
    ok(wrong, 'quotations asked for confirmed ones');
    assert.ok(wrong.data.data.every((q) => ['DRAFT', 'SENT'].includes(q.status)), 'the quotations list never shows confirmed orders');
  });

  await t.test('5. Cancelling a subscription order closes the subscription; closed or unconfirmed ones cannot be paused or closed', async () => {
    const plans = (await api('GET', '/sales/subscriptions/plans', A())).data;
    assert.ok(plans.length > 0, 'default plans exist');
    const order = await so(ctx.customer, [{ productId: ctx.product, quantity: 1, uomId: ctx.pcs, unitPrice: 1000 }], { isSubscription: true, subscriptionPlanId: plans[0].id });
    assert.equal((await api('POST', `/sales/subscriptions/${order.id}/pause`, A())).status, 400, 'a quotation has no running subscription');
    ok(await api('POST', `/sales/orders/${order.id}/confirm`, A()), 'confirm');
    ok(await api('POST', `/sales/subscriptions/${order.id}/pause`, A()), 'pause');
    ok(await api('POST', `/sales/subscriptions/${order.id}/resume`, A()), 'resume');
    ok(await api('POST', `/sales/orders/${order.id}/cancel`, { ...A(), body: { reason: 'Pelanggan batal' } }), 'cancel the order');
    const row = await prisma.salesOrder.findUniqueOrThrow({ where: { id: order.id } });
    assert.equal(row.subscriptionState, 'CLOSED', 'the subscription is closed with its order');
    assert.ok(row.subscriptionEndDate, 'with an end date');
    assert.equal((await api('POST', `/sales/subscriptions/${order.id}/pause`, A())).status, 400, 'nothing to pause on a cancelled order');
    const reason = await prisma.subscriptionCloseReason.findFirst({ where: { companyId: ctx.hq } });
    if (reason) assert.equal((await api('POST', `/sales/subscriptions/${order.id}/close`, { ...A(), body: { closeReasonId: reason.id } })).status, 400, 'a closed one keeps its end date');
    // and a cancelled document is not mailed to the customer
    const mail = await api('POST', `/sales/orders/${order.id}/send-email`, { ...A(), body: { recipientEmail: 'pelanggan@contoh.test', subject: 'Pesanan', bodyText: 'Halo', attachPdf: false } });
    assert.equal(mail.status, 400, 'a cancelled document is not sent');
  });

  await t.test('6. A quotation template only takes products of the company', async () => {
    const foreign = await prisma.product.create({ data: { tenantId: ctx.tenantId, companyId: ctx.jkt, name: `Barang Asing ${TAG}`, internalReference: `SPF-${TAG}-F`, productType: 'GOODS', baseUomId: ctx.pcs, salePrice: 1, purchasePrice: 1 } });
    ctx.products.push(foreign.id);
    const refused = await api('POST', '/sales/quotation-templates', { ...A(), body: { name: `Template Asing ${TAG}`, lines: [{ productId: foreign.id, name: 'x', quantity: 1, uomId: ctx.pcs, unitPrice: 1 }] } });
    assert.equal(refused.status, 400, JSON.stringify(refused.data));
    const own = await api('POST', '/sales/quotation-templates', { ...A(), body: { name: `Template Sendiri ${TAG}`, lines: [{ productId: ctx.product, name: 'Barang', quantity: 1, uomId: ctx.pcs, unitPrice: 1000 }] } });
    ok(own, 'a template with an own product');
    ctx.templates.push(own.data.id);
    const upd = await api('PUT', `/sales/quotation-templates/${own.data.id}`, { ...A(), body: { lines: [{ productId: foreign.id, name: 'x', quantity: 1, uomId: ctx.pcs, unitPrice: 1 }] } });
    assert.equal(upd.status, 400, 'nor can an update point at a foreign product');
  });

  // ---- Purchase ---------------------------------------------------------------------------------------------------------
  const price = async (extra) => {
    const r = await api('POST', '/purchase/pricelists', { ...A(), body: { vendorId: ctx.vendor, productId: ctx.product, minQuantity: 1, uomId: ctx.pcs, unitPrice: 800, ...extra } });
    if (r.status < 300) ctx.prices.push(r.data.id);
    return r;
  };
  const suggest = async (extra = '') => (await api('GET', `/purchase/pricelists/suggest?vendorId=${ctx.vendor}&productId=${ctx.product}&quantity=5&uomId=${ctx.pcs}${extra}`, A()));

  await t.test('7. A vendor price is valid through its last day, in its currency, with a sound unit', async () => {
    const lastDay = await price({ validTo: TODAY, unitPrice: 777 });
    ok(lastDay, 'price valid to today');
    const found = await suggest();
    assert.equal(found.data?.unitPrice, '777', 'the price is still valid on its last day');
    await prisma.vendorProductPrice.updateMany({ where: { id: lastDay.data.id }, data: { validTo: new Date(`${YESTERDAY}T00:00:00.000Z`) } });
    assert.ok(!(await suggest()).data, 'and no longer the day after');

    const zero = await price({ unitPrice: 600, leadTimeDays: 0, minQuantity: 2, currencyCode: 'USD' });
    ok(zero, 'price in USD with a lead time of 0 days');
    assert.equal(zero.data.leadTimeDays, 0, 'a lead time of 0 stays 0');
    assert.ok(!(await suggest()).data, 'the default currency does not see the USD price');
    assert.equal((await suggest('&currencyCode=USD')).data?.unitPrice, '600', 'the order currency does');

    const wrongUnit = await price({ uomId: ctx.otherUom, unitPrice: 10 });
    assert.equal(wrongUnit.status, 400, 'a unit of another category is refused');
    const good = await price({ unitPrice: 700, validTo: TODAY });
    ok(good, 'a normal price');
    const upd = await api('PUT', `/purchase/pricelists/${good.data.id}`, { ...A(), body: { uomId: ctx.otherUom } });
    assert.equal(upd.status, 400, 'nor can an update change the unit to one of another category');
    assert.equal((await suggest('&quantity=abc')).status, 400, 'a quantity that is not a number');
  });

  await t.test('8. An edit made on an older copy of a purchase order is refused', async () => {
    const make = async (extra = {}) => {
      const r = await api('POST', '/purchase/orders', { ...A(), body: { vendorId: ctx.vendor, lines: [{ productId: ctx.product, description: 'x', quantity: 2, uomId: ctx.pcs, unitPrice: 500 }], ...extra } });
      ok(r, 'purchase order');
      ctx.purchaseOrders.push(r.data.id);
      return r.data;
    };
    const po = await make();
    const first = await api('PUT', `/purchase/orders/${po.id}`, { ...A(), body: { version: po.version, notes: 'first editor' } });
    ok(first, 'edit on the current version');
    const stale = await api('PUT', `/purchase/orders/${po.id}`, { ...A(), body: { version: po.version, notes: 'older copy' } });
    assert.equal(stale.status, 409, JSON.stringify(stale.data));
    assert.equal((await api('GET', `/purchase/orders/${po.id}`, A())).data.notes, 'first editor', 'the first edit was not overwritten');
    ok(await api('PUT', `/purchase/orders/${po.id}`, { ...A(), body: { notes: 'no version sent' } }), 'a client that sends no version is accepted');

    ok(await api('POST', `/purchase/orders/${po.id}/confirm`, { ...A(), body: { version: (await api('GET', `/purchase/orders/${po.id}`, A())).data.version } }), 'confirm');
    const confirmed = (await api('GET', `/purchase/orders/${po.id}`, A())).data;
    const late = await api('PUT', `/purchase/orders/${po.id}`, { ...A(), body: { vendorId: ctx.vendor2, notes: 'after confirmation' } });
    assert.equal(late.status, 400, 'a confirmed order keeps its vendor');
    const foreignLine = await api('PUT', `/purchase/orders/${po.id}`, { ...A(), body: { lines: [{ id: randomUUID(), productId: ctx.product, description: 'x', quantity: 9, uomId: ctx.pcs, unitPrice: 500 }] } });
    assert.equal(foreignLine.status, 400, 'a line that is not of the order is refused');
    assert.equal((await prisma.purchaseOrderLine.findMany({ where: { purchaseOrderId: po.id } })).length, 1, 'and its line is still there');
    assert.equal(confirmed.lines.length, 1);

    // Alternatives: only from an open RFQ, and nothing is written when the vendor is wrong
    const rfq = await make();
    const bad = await api('POST', '/purchase/alternatives', { ...A(), body: { sourceRfqId: rfq.id, targetVendorId: randomUUID() } });
    assert.equal(bad.status, 404);
    assert.equal((await prisma.purchaseOrder.findUniqueOrThrow({ where: { id: rfq.id } })).alternativeGroupId, null, 'the RFQ was not put in a group of one');
    const fromConfirmed = await api('POST', '/purchase/alternatives', { ...A(), body: { sourceRfqId: po.id, targetVendorId: ctx.vendor2 } });
    assert.equal(fromConfirmed.status, 400, 'a confirmed order is not a source of alternatives');
    const alt = await api('POST', '/purchase/alternatives', { ...A(), body: { sourceRfqId: rfq.id, targetVendorId: ctx.vendor2 } });
    ok(alt, 'an alternative of an open RFQ');
    ctx.purchaseOrders.push(alt.data.id);
    assert.match(alt.data.notes ?? '', /^Alternative quotation for /, 'the note is in English');
  });
});
