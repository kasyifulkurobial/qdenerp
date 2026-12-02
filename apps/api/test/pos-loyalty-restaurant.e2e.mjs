// Phase 18.12 — POS loyalty at the till (server-side rewards) and restaurant split bill / table transfer.
//
// Runs against an API connected to an ISOLATED database:
//   DATABASE_URL=...nusa_erp_test API_URL=http://127.0.0.1:4100/api/v1 node --test test/pos-loyalty-restaurant.e2e.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';

const BASE_URL = process.env.API_URL || 'http://127.0.0.1:4100/api/v1';
if (!/_test\b|_test\?/.test(process.env.DATABASE_URL || '')) {
  throw new Error('pos-loyalty-restaurant.e2e.mjs refuses to run: DATABASE_URL must point to an isolated *_test database.');
}
const prisma = new PrismaClient();
const TAG = Date.now().toString(36).slice(-5).toUpperCase();

async function api(method, path, { token, body } = {}) {
  const res = await fetch(`${BASE_URL}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  let data = null;
  try {
    data = await res.json();
  } catch {}
  return { status: res.status, data };
}
const ok = (r, m) => assert.ok(r.status >= 200 && r.status < 300, `${m}: HTTP ${r.status} ${JSON.stringify(r.data)}`);
const cents = (v) => Math.round(Number(v) * 100);

test('Nusa ERP — POS loyalty and restaurant split bill E2E (18.12)', async (t) => {
  const ctx = {};
  t.after(async () => {
    if (ctx.tenantId) {
      await prisma.loyaltyProgram.updateMany({ where: { tenantId: ctx.tenantId, name: { endsWith: TAG } }, data: { isActive: false } });
      await prisma.moduleInstallation.updateMany({ where: { tenantId: ctx.tenantId, moduleId: 'restaurant' }, data: { status: 'DISABLED' } });
    }
    await prisma.$disconnect();
  });
  const A = () => ({ token: ctx.admin });
  const checkout = (body) => api('POST', '/pos/orders', { ...A(), body: { idempotencyKey: randomUUID(), sessionId: ctx.session, ...body } });
  const balanced = async (entryId) => {
    const lines = await prisma.journalEntryLine.findMany({ where: { entryId } });
    assert.equal(lines.reduce((s, l) => s + cents(l.debit), 0), lines.reduce((s, l) => s + cents(l.credit), 0), 'journal entry is balanced');
  };

  await t.test('01. Fixtures', async () => {
    const admin = (await api('POST', '/auth/login', { body: { email: 'admin@nusa.erp', password: 'Admin123!' } })).data;
    ctx.admin = admin.token;
    ctx.tenantId = admin.session.tenant.id;
    ctx.hqId = admin.session.activeCompany.id;
    for (const moduleId of ['contacts', 'products', 'inventory', 'invoicing', 'accounting', 'pos', 'restaurant']) {
      await prisma.moduleInstallation.upsert({
        where: { tenantId_moduleId: { tenantId: ctx.tenantId, moduleId } },
        update: { status: 'INSTALLED' },
        create: { tenantId: ctx.tenantId, moduleId, installedVersion: '1.0.0', status: 'INSTALLED' },
      });
    }
    const uoms = await prisma.uom.findMany({ where: { tenantId: ctx.tenantId } });
    ctx.pcs = uoms.find((u) => u.symbol === 'pcs').id;
    ctx.svcUom = uoms.find((u) => u.symbol === 'service').id;
    const product = (name, price, extra = {}) => prisma.product.create({ data: { tenantId: ctx.tenantId, companyId: ctx.hqId, name: `${name} ${TAG}`, internalReference: `LY-${TAG}-${name.slice(0, 3).toUpperCase()}`, baseUomId: ctx.svcUom, salePrice: price, productType: 'SERVICE', ...extra } });
    ctx.nasi = (await product('Nasi Goreng', 100000)).id;
    ctx.teh = (await product('Teh Manis', 20000)).id;
    ctx.member = (await prisma.contact.create({ data: { tenantId: ctx.tenantId, companyId: ctx.hqId, type: 'PERSON', name: `Member ${TAG}`, isCustomer: true, loyaltyPoints: 5 } })).id;
    const wh = await api('POST', '/inventory/warehouses', { ...A(), body: { name: `Loyal ${TAG}`, code: `L${TAG}` } });
    ok(wh, 'warehouse');
    const journals = (await api('GET', '/accounting/journals', A())).data;
    const reg = await api('POST', '/pos/registers', { ...A(), body: { code: `Y${TAG}`, name: `Kasir Loyal ${TAG}`, warehouseId: wh.data.id, stockLocationId: wh.data.stockLocationId, cashJournalId: journals.find((j) => j.code === 'CSH').id, maxDiscountPercent: 0 } });
    ok(reg, 'register');
    ctx.register = reg.data.id;
    const session = await api('POST', '/pos/sessions', { ...A(), body: { registerId: ctx.register, openingCash: 0 } });
    ok(session, 'session');
    ctx.session = session.data.id;
    ctx.cash = (await api('GET', '/pos/payment-methods', A())).data.find((m) => m.type === 'CASH').id;
    await prisma.loyaltyProgram.createMany({
      data: [
        { tenantId: ctx.tenantId, companyId: ctx.hqId, name: `Voucher 10 ${TAG}`, programType: 'COUPON', rewardType: 'PERCENT', rewardValue: 10, minPurchase: 50000, promoCode: `HEMAT${TAG}` },
        { tenantId: ctx.tenantId, companyId: ctx.hqId, name: `Voucher lama ${TAG}`, programType: 'COUPON', rewardType: 'FIXED', rewardValue: 5000, endDate: new Date(Date.now() - 864e5), promoCode: `LAMA${TAG}` },
      ],
    });
    ctx.programId = (await prisma.loyaltyProgram.findFirst({ where: { tenantId: ctx.tenantId, name: `Voucher 10 ${TAG}` } })).id;
  });

  await t.test('02. Rewards preview: voucher, expired voucher, points redemption', async () => {
    const preview = (body) => api('POST', '/pos/loyalty/calculate-rewards', { ...A(), body });
    let r = await preview({ subtotal: 100000, promoCode: `HEMAT${TAG}`, customerId: ctx.member, pointsToRedeem: 3 });
    ok(r, 'calculate');
    assert.equal(r.data.appliedCoupon.discountAmount, 10000, '10% voucher');
    assert.equal(r.data.pointsToRedeem, 3);
    assert.equal(r.data.pointsRedemptionValue, 3000, '1 point = Rp 1.000');
    assert.equal(r.data.customerPoints, 5, 'the balance is returned for the cashier screen');
    r = await preview({ subtotal: 100000, promoCode: `LAMA${TAG}` });
    assert.equal(r.data.appliedCoupon, null);
    assert.match(r.data.couponMessage, /expired/i, 'the reason is shown in English');
    r = await preview({ subtotal: 30000, promoCode: `HEMAT${TAG}` });
    assert.equal(r.data.appliedCoupon, null, 'below the minimum purchase');
  });

  await t.test('03. Checkout recomputes the reward on the server; the client amount is ignored', async () => {
    // A client claiming a huge discount gets nothing: only the voucher and the points the member holds count
    const forged = await checkout({ customerId: ctx.member, lines: [{ productId: ctx.nasi, quantity: 1 }], loyaltyDiscountAmount: 99000, payments: [{ paymentMethodId: ctx.cash, amount: 100000 }] });
    ok(forged, 'checkout without a reward');
    assert.equal(forged.data.totalAmount, '100000.00', 'forged discount ignored');
    assert.equal(forged.data.loyaltyDiscountAmount, '0.00');
    assert.equal(forged.data.loyaltyPointsEarned, 10, 'one point per Rp 10.000');
    assert.equal((await prisma.contact.findUnique({ where: { id: ctx.member } })).loyaltyPoints, 15, '5 + 10 earned');

    // Voucher (10%) plus 4 points (Rp 4.000): 100.000 − 10.000 − 4.000 = 86.000, earns 8 points
    const sale = await checkout({ customerId: ctx.member, couponCode: `hemat${TAG}`, loyaltyPointsSpent: 4, lines: [{ productId: ctx.nasi, quantity: 1 }], payments: [{ paymentMethodId: ctx.cash, amount: 86000 }] });
    ok(sale, 'checkout with voucher and points');
    assert.equal(sale.data.status, 'COMPLETED');
    assert.equal(sale.data.totalAmount, '86000.00');
    assert.equal(sale.data.loyaltyDiscountAmount, '14000.00');
    assert.equal(sale.data.loyaltyPointsSpent, 4);
    assert.equal(sale.data.loyaltyPointsEarned, 8);
    assert.equal(sale.data.couponCode, `HEMAT${TAG}`);
    assert.equal(sale.data.loyaltyProgramId, ctx.programId);
    assert.equal(sale.data.customerLoyaltyPoints, 15 - 4 + 8, 'remaining points shown on the receipt');
    assert.equal((await prisma.contact.findUnique({ where: { id: ctx.member } })).loyaltyPoints, 19);
    await balanced((await prisma.posOrder.findUnique({ where: { id: sale.data.id } })).journalEntryId);
  });

  await t.test('04. Checkout rejects an invalid voucher, too many points and points without a member', async () => {
    const line = [{ productId: ctx.nasi, quantity: 1 }];
    assert.equal((await checkout({ customerId: ctx.member, couponCode: `LAMA${TAG}`, lines: line, payments: [{ paymentMethodId: ctx.cash, amount: 100000 }] })).status, 400, 'expired voucher');
    assert.equal((await checkout({ customerId: ctx.member, couponCode: 'NOPE', lines: line, payments: [{ paymentMethodId: ctx.cash, amount: 100000 }] })).status, 400, 'unknown voucher');
    assert.equal((await checkout({ customerId: ctx.member, loyaltyPointsSpent: 999, lines: line, payments: [{ paymentMethodId: ctx.cash, amount: 100000 }] })).status, 400, 'not enough points');
    assert.equal((await checkout({ loyaltyPointsSpent: 1, lines: line, payments: [{ paymentMethodId: ctx.cash, amount: 100000 }] })).status, 400, 'points need a member');
    assert.equal((await prisma.contact.findUnique({ where: { id: ctx.member } })).loyaltyPoints, 19, 'balance untouched by rejected sales');
  });

  await t.test('05. Restaurant: transfer table', async () => {
    const area = await api('POST', '/restaurant/areas', { ...A(), body: { name: `Hall ${TAG}` } });
    ok(area, 'area');
    const areaId = area.data.find((a) => a.name === `Hall ${TAG}`).id;
    let tables;
    for (const n of ['A', 'B', 'C']) tables = (await api('POST', '/restaurant/tables', { ...A(), body: { areaId, name: `${n}-${TAG}`, capacity: 4 } })).data;
    ctx.tables = Object.fromEntries(['A', 'B', 'C'].map((n) => [n, tables.find((x) => x.name === `${n}-${TAG}`).id]));
    let o = (await api('POST', '/restaurant/orders', { ...A(), body: { type: 'DINE_IN', registerId: ctx.register, tableId: ctx.tables.A, guestCount: 4 } })).data;
    o = (await api('PUT', `/restaurant/orders/${o.id}/lines`, { ...A(), body: { version: o.version, lines: [{ productId: ctx.nasi, quantity: 4 }, { productId: ctx.teh, quantity: 2 }] } })).data;
    ctx.order = o.id;

    const take = await api('POST', '/restaurant/orders', { ...A(), body: { type: 'DINE_IN', registerId: ctx.register, tableId: ctx.tables.C } });
    assert.equal((await api('POST', `/restaurant/orders/${o.id}/transfer`, { ...A(), body: { version: o.version, tableId: ctx.tables.C } })).status, 409, 'occupied table');
    assert.equal((await api('POST', `/restaurant/orders/${o.id}/transfer`, { ...A(), body: { version: o.version, tableId: ctx.tables.A } })).status, 400, 'same table');
    assert.equal((await api('POST', `/restaurant/orders/${o.id}/transfer`, { ...A(), body: { version: o.version - 1, tableId: ctx.tables.B } })).status, 409, 'stale version');
    const moved = await api('POST', `/restaurant/orders/${o.id}/transfer`, { ...A(), body: { version: o.version, tableId: ctx.tables.B } });
    ok(moved, 'transfer');
    assert.equal(moved.data.tableId, ctx.tables.B);
    assert.equal((await prisma.restaurantTable.findUnique({ where: { id: ctx.tables.A } })).activeOrderId, null, 'old table freed');
    assert.equal((await prisma.restaurantTable.findUnique({ where: { id: ctx.tables.B } })).activeOrderId, o.id, 'new table seated');
    await api('POST', `/restaurant/orders/${take.data.id}/cancel`, { ...A(), body: { version: take.data.version, reason: 'test cleanup' } });
  });

  await t.test('06. Restaurant: split bill by item and in equal parts', async () => {
    let o = (await api('GET', `/restaurant/orders/${ctx.order}`, A())).data;
    const nasiLine = o.lines.find((l) => l.productId === ctx.nasi);
    // Send first so the split has to carry kitchen quantities along
    ok(await api('POST', `/restaurant/orders/${o.id}/send`, { ...A(), body: { version: o.version, sendKey: randomUUID() } }), 'send');
    o = (await api('GET', `/restaurant/orders/${o.id}`, A())).data;

    assert.equal((await api('POST', `/restaurant/orders/${o.id}/split`, { ...A(), body: { version: o.version, mode: 'LINES', lines: [{ lineId: nasiLine.id, quantity: 9 }] } })).status, 400, 'more than ordered');
    assert.equal((await api('POST', `/restaurant/orders/${o.id}/split`, { ...A(), body: { version: o.version, mode: 'LINES', lines: [] } })).status, 400, 'nothing chosen');
    const all = o.lines.map((l) => ({ lineId: l.id, quantity: Number(l.quantity) }));
    assert.equal((await api('POST', `/restaurant/orders/${o.id}/split`, { ...A(), body: { version: o.version, mode: 'LINES', lines: all } })).status, 400, 'the first bill must keep an item');

    const res = await api('POST', `/restaurant/orders/${o.id}/split`, { ...A(), body: { version: o.version, mode: 'LINES', lines: [{ lineId: nasiLine.id, quantity: 1 }] } });
    ok(res, 'split by item');
    assert.equal(res.data.created.length, 1);
    const child = (await api('GET', `/restaurant/orders/${res.data.created[0].id}`, A())).data;
    assert.equal(child.tableId, ctx.tables.B, 'same table');
    assert.deepEqual(child.lines.map((l) => [l.productName.startsWith('Nasi'), Number(l.quantity), Number(l.sentQuantity)]), [[true, 1, 1]], 'the sent quantity moves with the item');
    const rest = res.data.order;
    assert.equal(Number(rest.lines.find((l) => l.productId === ctx.nasi).quantity), 3);
    assert.equal(Number(rest.lines.find((l) => l.productId === ctx.nasi).sentQuantity), 3);
    assert.equal(cents(rest.estimatedTotal) + cents(child.estimatedTotal), (4 * 100000 + 2 * 20000) * 100, 'nothing is lost or added by the split');
    assert.equal(cents(child.estimatedTotal), 100000 * 100);

    // Equal parts: the remaining order (3 nasi, 2 teh) into 2 bills
    const eq = await api('POST', `/restaurant/orders/${o.id}/split`, { ...A(), body: { version: rest.version, mode: 'EQUAL', parts: 2 } });
    ok(eq, 'equal split');
    assert.equal(eq.data.created.length, 1);
    const half = (await api('GET', `/restaurant/orders/${eq.data.created[0].id}`, A())).data;
    assert.deepEqual(half.lines.map((l) => Number(l.quantity)).sort(), [1, 1.5], 'half of every item (rounded down to 4 decimals)');
    ctx.child = child;
    ctx.half = half;
  });

  await t.test('07. Each split bill is charged on its own; the table stays seated until the last one closes', async () => {
    const pay = async (id) => {
      const o = (await api('GET', `/restaurant/orders/${id}`, A())).data;
      return api('POST', `/restaurant/orders/${id}/pay`, { ...A(), body: { version: o.version, sessionId: ctx.session, payments: [{ paymentMethodId: ctx.cash, amount: cents(o.estimatedTotal) / 100 }] } });
    };
    const tableOwner = async () => (await prisma.restaurantTable.findUnique({ where: { id: ctx.tables.B } })).activeOrderId;
    assert.equal(await tableOwner(), ctx.order, 'seated by the original order');

    const first = await pay(ctx.order);
    ok(first, 'pay the original');
    assert.equal(first.data.status, 'PAID');
    const owner = await tableOwner();
    assert.ok(owner && owner !== ctx.order, 'the table is handed to a split bill that is still open');
    assert.equal((await pay(ctx.child.id)).data.status, 'PAID');
    assert.equal((await pay(ctx.half.id)).data.status, 'PAID');
    assert.equal(await tableOwner(), null, 'free once every bill is paid');
    // each bill produced its own POS order and balanced journal entry
    for (const id of [ctx.order, ctx.child.id, ctx.half.id]) {
      const order = await prisma.restaurantOrder.findUnique({ where: { id } });
      const pos = await prisma.posOrder.findUnique({ where: { id: order.posOrderId } });
      assert.equal(pos.status, 'COMPLETED');
      await balanced(pos.journalEntryId);
    }
    // closed orders can no longer be split or transferred
    assert.equal((await api('POST', `/restaurant/orders/${ctx.order}/split`, { ...A(), body: { version: 1, mode: 'EQUAL', parts: 2 } })).status, 400);
    assert.equal((await api('POST', `/restaurant/orders/${ctx.order}/transfer`, { ...A(), body: { version: 1, tableId: ctx.tables.A } })).status, 400);
  });

  await t.test('08. Two pending sales cannot spend the same points', async () => {
    const m = (await prisma.contact.create({ data: { tenantId: ctx.tenantId, companyId: ctx.hqId, type: 'PERSON', name: `Poin ${TAG}`, isCustomer: true, loyaltyPoints: 5 } })).id;
    const transfer = (await api('GET', '/pos/payment-methods', A())).data.find((x) => x.type === 'BANK_TRANSFER').id;
    const pending = async () => {
      const r = await checkout({ customerId: m, loyaltyPointsSpent: 4, lines: [{ productId: ctx.nasi, quantity: 1 }], payments: [{ paymentMethodId: transfer, amount: 96000, reference: `TRF-${randomUUID().slice(0, 6)}` }] });
      ok(r, 'pending sale');
      assert.equal(r.data.status, 'DRAFT');
      return r.data;
    };
    const [a, b] = [await pending(), await pending()];
    const verify = (o) => api('POST', `/pos/orders/${o.id}/payments/${o.payments[0].id}/verify`, { ...A(), body: { version: o.version, reference: 'BCA-1' } });
    ok(await verify(a), 'first confirmation');
    assert.equal((await prisma.contact.findUnique({ where: { id: m } })).loyaltyPoints, 5 - 4 + 9);
    // 10 points are left (1 + 9 earned): the second sale needs 4 and still fits, so spend until it cannot
    await prisma.contact.update({ where: { id: m }, data: { loyaltyPoints: 2 } });
    assert.equal((await verify(b)).status, 409, 'not enough points any more');
    assert.equal((await prisma.contact.findUnique({ where: { id: m } })).loyaltyPoints, 2, 'balance untouched');
    assert.equal((await prisma.posOrder.findUnique({ where: { id: b.id } })).status, 'DRAFT', 'the sale stays pending');
  });

  await t.test('09. Split by item can move a whole line that was sent to the kitchen', async () => {
    const tbl = (await api('POST', '/restaurant/tables', { ...A(), body: { areaId: (await prisma.diningArea.findFirst({ where: { name: `Hall ${TAG}` } })).id, name: `D-${TAG}`, capacity: 2 } })).data.find((x) => x.name === `D-${TAG}`).id;
    let o = (await api('POST', '/restaurant/orders', { ...A(), body: { type: 'DINE_IN', registerId: ctx.register, tableId: tbl } })).data;
    o = (await api('PUT', `/restaurant/orders/${o.id}/lines`, { ...A(), body: { version: o.version, lines: [{ productId: ctx.nasi, quantity: 2 }, { productId: ctx.teh, quantity: 1 }] } })).data;
    ok(await api('POST', `/restaurant/orders/${o.id}/send`, { ...A(), body: { version: o.version, sendKey: randomUUID() } }), 'send');
    o = (await api('GET', `/restaurant/orders/${o.id}`, A())).data;
    const teh = o.lines.find((l) => l.productId === ctx.teh);
    const res = await api('POST', `/restaurant/orders/${o.id}/split`, { ...A(), body: { version: o.version, mode: 'LINES', lines: [{ lineId: teh.id, quantity: 1 }] } });
    ok(res, 'whole line moved');
    const child = (await api('GET', `/restaurant/orders/${res.data.created[0].id}`, A())).data;
    assert.deepEqual(child.lines.map((l) => [l.productId, Number(l.quantity), Number(l.sentQuantity)]), [[ctx.teh, 1, 1]]);
    assert.deepEqual(res.data.order.lines.map((l) => l.productId), [ctx.nasi]);
    assert.equal((await api('POST', `/restaurant/orders/${o.id}/cancel`, { ...A(), body: { version: res.data.order.version, reason: 'test cleanup' } })).status, 201);
    await api('POST', `/restaurant/orders/${child.id}/cancel`, { ...A(), body: { version: child.version, reason: 'test cleanup' } });
  });

  await t.test('10. A restaurant bill is charged with member, voucher and points', async () => {
    const tbl = (await api('POST', '/restaurant/tables', { ...A(), body: { areaId: (await prisma.diningArea.findFirst({ where: { name: `Hall ${TAG}` } })).id, name: `E-${TAG}`, capacity: 2 } })).data.find((x) => x.name === `E-${TAG}`).id;
    let o = (await api('POST', '/restaurant/orders', { ...A(), body: { type: 'DINE_IN', registerId: ctx.register, tableId: tbl } })).data;
    o = (await api('PUT', `/restaurant/orders/${o.id}/lines`, { ...A(), body: { version: o.version, lines: [{ productId: ctx.nasi, quantity: 1 }] } })).data;
    const before = (await prisma.contact.findUnique({ where: { id: ctx.member } })).loyaltyPoints;
    const paid = await api('POST', `/restaurant/orders/${o.id}/pay`, { ...A(), body: { version: o.version, sessionId: ctx.session, customerId: ctx.member, couponCode: `HEMAT${TAG}`, loyaltyPointsSpent: 4, payments: [{ paymentMethodId: ctx.cash, amount: 86000 }] } });
    ok(paid, 'pay with loyalty');
    assert.equal(paid.data.status, 'PAID');
    const pos = await prisma.posOrder.findUnique({ where: { id: paid.data.posOrderId } });
    assert.equal(Number(pos.totalAmount), 86000);
    assert.equal(pos.customerId, ctx.member);
    assert.equal((await prisma.contact.findUnique({ where: { id: ctx.member } })).loyaltyPoints, before - 4 + 8);
  });

  await t.test('Y2. From the moment a payment is claimed the items cannot change; a failed charge gives the order back', async () => {
    const tbl = (await api('POST', '/restaurant/tables', { ...A(), body: { areaId: (await prisma.diningArea.findFirst({ where: { name: `Hall ${TAG}` } })).id, name: `Y-${TAG}`, capacity: 2 } })).data.find((x) => x.name === `Y-${TAG}`).id;
    let o = (await api('POST', '/restaurant/orders', { ...A(), body: { type: 'DINE_IN', registerId: ctx.register, tableId: tbl } })).data;
    o = (await api('PUT', `/restaurant/orders/${o.id}/lines`, { ...A(), body: { version: o.version, lines: [{ productId: ctx.nasi, quantity: 1 }] } })).data;
    // a payment is under way: the claim is on the order, the POS order is not stored yet (the window of the checkout)
    await prisma.restaurantOrder.update({ where: { id: o.id }, data: { paymentKey: randomUUID() } });
    const edit = await api('PUT', `/restaurant/orders/${o.id}/lines`, { ...A(), body: { version: o.version, lines: [{ productId: ctx.nasi, quantity: 1 }, { productId: ctx.teh, quantity: 5 }] } });
    assert.equal(edit.status, 400, 'items cannot be added while the payment is claimed');
    assert.match(JSON.stringify(edit.data), /Payment has started/);
    const split = await api('POST', `/restaurant/orders/${o.id}/split`, { ...A(), body: { version: o.version, mode: 'LINES', lines: [{ lineId: o.lines[0].id, quantity: 1 }] } });
    assert.equal(split.status, 400, 'nor split');
    assert.match(JSON.stringify(split.data), /Payment has started/);
    const cancel = await api('POST', `/restaurant/orders/${o.id}/cancel`, { ...A(), body: { version: o.version, reason: 'uji pembatalan' } });
    assert.equal(cancel.status, 400, 'nor cancelled');
    assert.match(JSON.stringify(cancel.data), /being paid/);
    await prisma.restaurantOrder.update({ where: { id: o.id }, data: { paymentKey: null } });

    // a charge that fails (too little cash) leaves no claim behind: the order can be edited again
    const failed = await api('POST', `/restaurant/orders/${o.id}/pay`, { ...A(), body: { version: o.version, sessionId: ctx.session, payments: [{ paymentMethodId: ctx.cash, amount: 1 }] } });
    assert.ok(failed.status >= 400 && failed.status < 500, `the charge is refused (got ${failed.status})`);
    assert.equal((await prisma.restaurantOrder.findUniqueOrThrow({ where: { id: o.id } })).paymentKey, null, 'the failed charge gave the claim back');
    ok(await api('PUT', `/restaurant/orders/${o.id}/lines`, { ...A(), body: { version: o.version, lines: [{ productId: ctx.nasi, quantity: 2 }] } }), 'the items can change again');
    const fresh = (await api('GET', `/restaurant/orders/${o.id}`, A())).data;
    await api('POST', `/restaurant/orders/${o.id}/cancel`, { ...A(), body: { version: fresh.version, reason: 'uji selesai' } });
  });

  await t.test('11. Loyalty programs can be managed: validation, unique code, permission', async () => {
    const body = { name: `Promo Admin ${TAG}`, programType: 'COUPON', rewardType: 'FIXED', rewardValue: 7000, minPurchase: 0, promoCode: `adm${TAG}`, isActive: true };
    const staff = (await api('POST', '/auth/login', { body: { email: 'staff@nusa.erp', password: 'Staff123!' } })).data.token;
    assert.equal((await api('GET', '/pos/loyalty/manage', { token: staff })).status, 403, 'cashiers cannot manage programs');
    assert.equal((await api('POST', '/pos/loyalty/manage', { ...A(), body: { ...body, promoCode: null } })).status, 400, 'a voucher needs a code');
    assert.equal((await api('POST', '/pos/loyalty/manage', { ...A(), body: { ...body, rewardType: 'PERCENT', rewardValue: 120 } })).status, 400, 'percent above 100');
    const created = await api('POST', '/pos/loyalty/manage', { ...A(), body });
    ok(created, 'create');
    assert.equal(created.data.promoCode, `ADM${TAG}`, 'code is stored in upper case');
    assert.equal((await api('POST', '/pos/loyalty/manage', { ...A(), body: { ...body, name: 'Dup' } })).status, 409, 'code is unique');
    const upd = await api('PUT', `/pos/loyalty/manage/${created.data.id}`, { ...A(), body: { ...body, rewardValue: 8000 } });
    ok(upd, 'update');
    assert.equal(upd.data.rewardValue, 8000);
    const list = await api('GET', '/pos/loyalty/manage', A());
    assert.ok(list.data.some((p) => p.id === created.data.id && p.uses === 0), 'listed with its use count');
    ctx.adminProgram = created.data.id;
  });

  await t.test('12. Voucher usage limits: in total and per member', async () => {
    const mk = async (extra) => {
      const r = await api('POST', '/pos/loyalty/manage', { ...A(), body: { name: `Limit ${extra.promoCode} ${TAG}`, programType: 'COUPON', rewardType: 'FIXED', rewardValue: 1000, minPurchase: 0, isActive: true, ...extra } });
      ok(r, 'program');
    };
    await mk({ promoCode: `ONCE${TAG}`, usageLimit: 1 });
    await mk({ promoCode: `EACH${TAG}`, perCustomerLimit: 1 });
    const sell = (code, customerId) => checkout({ customerId, couponCode: code, lines: [{ productId: ctx.teh, quantity: 1 }], payments: [{ paymentMethodId: ctx.cash, amount: 19000 }] });
    const other = (await prisma.contact.create({ data: { tenantId: ctx.tenantId, companyId: ctx.hqId, type: 'PERSON', name: `Lain ${TAG}`, isCustomer: true } })).id;
    const first = await sell(`ONCE${TAG}`, ctx.member);
    ok(first, 'first use');
    assert.equal((await sell(`ONCE${TAG}`, other)).status, 400, 'total limit reached');
    ok(await sell(`EACH${TAG}`, ctx.member), 'first use by the member');
    assert.equal((await sell(`EACH${TAG}`, ctx.member)).status, 400, 'per-member limit reached');
    ok(await sell(`EACH${TAG}`, other), 'another member can still use it');
    // a cancelled sale frees the code again
    const pend = await checkout({ customerId: other, couponCode: `ONCE${TAG}`.replace('ONCE', 'EACH'), lines: [{ productId: ctx.teh, quantity: 1 }], payments: [{ paymentMethodId: ctx.cash, amount: 19000 }] });
    assert.equal(pend.status, 400, 'the member used it already');
  });

  await t.test('13. Refund hands points back in proportion; the receipt keeps the balance of the sale', async () => {
    const m = (await prisma.contact.create({ data: { tenantId: ctx.tenantId, companyId: ctx.hqId, type: 'PERSON', name: `Refund ${TAG}`, isCustomer: true, loyaltyPoints: 10 } })).id;
    // 2 x Nasi = 200.000, spends 5 points (-5.000) = 195.000, earns 19
    const sale = await checkout({ customerId: m, loyaltyPointsSpent: 5, lines: [{ productId: ctx.nasi, quantity: 2 }], payments: [{ paymentMethodId: ctx.cash, amount: 195000 }] });
    ok(sale, 'sale');
    assert.equal(sale.data.loyaltyPointsEarned, 19);
    assert.equal(sale.data.customerLoyaltyPoints, 10 - 5 + 19);
    await prisma.contact.update({ where: { id: m }, data: { loyaltyPoints: 100 } });
    const again = await api('GET', `/pos/orders/${sale.data.id}`, A());
    assert.equal(again.data.customerLoyaltyPoints, 24, 'the printed balance is the one at the time of the sale');
    const refund = (qty) => api('POST', `/pos/orders/${sale.data.id}/refunds`, { ...A(), body: { idempotencyKey: randomUUID(), paymentMethodId: ctx.cash, sessionId: ctx.session, reason: 'Tidak jadi makan', confirmed: true, lines: [{ orderLineId: sale.data.lines[0].id, quantity: qty, restock: false }] } });
    ok(await refund(1), 'half refund');
    // half of the 19 earned (10 rounded) is taken back, half of the 5 spent (3 rounded) is handed back
    assert.equal((await prisma.contact.findUnique({ where: { id: m } })).loyaltyPoints, 100 - 10 + 3);
    ok(await refund(1), 'rest refunded');
    assert.equal((await prisma.contact.findUnique({ where: { id: m } })).loyaltyPoints, 100 - 19 + 5, 'all earned points taken back, all spent points returned');
    const order = await prisma.posOrder.findUnique({ where: { id: sale.data.id } });
    assert.deepEqual([order.loyaltyPointsReversed, order.loyaltyPointsRestored], [19, 5]);
  });

  await t.test('X3. A refund changes the balance relative to the current one: points that arrive meanwhile are not lost', async () => {
    const m = (await prisma.contact.create({ data: { tenantId: ctx.tenantId, companyId: ctx.hqId, type: 'PERSON', name: `Refund paralel ${TAG}`, isCustomer: true, loyaltyPoints: 10 } })).id;
    const sale = await checkout({ customerId: m, loyaltyPointsSpent: 5, lines: [{ productId: ctx.nasi, quantity: 2 }], payments: [{ paymentMethodId: ctx.cash, amount: 195000 }] });
    ok(sale, 'sale');
    await prisma.contact.update({ where: { id: m }, data: { loyaltyPoints: 100 } });
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    // another sale of the same member commits +30 points while the refund waits for the contact row
    const arriving = prisma.$transaction(async (tx) => {
      await tx.$executeRaw`UPDATE mod_contacts SET "loyaltyPoints" = "loyaltyPoints" + 30 WHERE id = ${m}`;
      await sleep(1500);
    }, { timeout: 20000 });
    await sleep(300);
    const refund = await api('POST', `/pos/orders/${sale.data.id}/refunds`, { ...A(), body: { idempotencyKey: randomUUID(), paymentMethodId: ctx.cash, sessionId: ctx.session, reason: 'Tidak jadi makan', confirmed: true, lines: [{ orderLineId: sale.data.lines[0].id, quantity: 1, restock: false }] } });
    await arriving;
    ok(refund, 'half refund');
    // half of the 19 earned (10 rounded) is taken back, half of the 5 spent (3 rounded) is handed back, on top of the 30 that arrived
    assert.equal((await prisma.contact.findUnique({ where: { id: m } })).loyaltyPoints, 100 + 30 - 10 + 3, 'the 30 points are still there');
  });

  await t.test('14. Earn and redeem rates come from the loyalty card', async () => {
    const card = await api('POST', '/pos/loyalty/manage', { ...A(), body: { name: `Kartu ${TAG}`, programType: 'LOYALTY_CARD', rewardType: 'POINTS', rewardValue: 0, minPurchase: 0, spendPerPoint: 5000, pointValue: 500, isActive: true } });
    ok(card, 'card');
    try {
      const r = await api('POST', '/pos/loyalty/calculate-rewards', { ...A(), body: { subtotal: 100000, customerId: ctx.member, pointsToRedeem: 10 } });
      assert.equal(r.data.pointsRedemptionValue, 5000, '10 points x Rp 500');
      assert.equal(r.data.pointsEarnable, 19, '95.000 / 5.000');
      assert.equal(r.data.spendPerPoint, 5000);
      const sale = await checkout({ customerId: ctx.member, loyaltyPointsSpent: 10, lines: [{ productId: ctx.nasi, quantity: 1 }], payments: [{ paymentMethodId: ctx.cash, amount: 95000 }] });
      ok(sale, 'sale with card rates');
      assert.equal(sale.data.loyaltyDiscountAmount, '5000.00');
      assert.equal(sale.data.loyaltyPointsEarned, 19);
    } finally {
      await api('PUT', `/pos/loyalty/manage/${card.data.id}`, { ...A(), body: { name: `Kartu ${TAG}`, programType: 'LOYALTY_CARD', rewardType: 'POINTS', rewardValue: 0, minPurchase: 0, isActive: false } });
    }
  });

  await t.test('15. Merge bills: items and kitchen tickets move, the other order closes', async () => {
    const area = await prisma.diningArea.findFirst({ where: { name: `Hall ${TAG}` } });
    const seat = async (name) => {
      const tbl = (await api('POST', '/restaurant/tables', { ...A(), body: { areaId: area.id, name: `${name}-${TAG}`, capacity: 2 } })).data.find((x) => x.name === `${name}-${TAG}`).id;
      let o = (await api('POST', '/restaurant/orders', { ...A(), body: { type: 'DINE_IN', registerId: ctx.register, tableId: tbl, guestCount: 2 } })).data;
      return { tbl, o };
    };
    const a = await seat('M1');
    const b = await seat('M2');
    const lines = async (o, items) => (await api('PUT', `/restaurant/orders/${o.id}/lines`, { ...A(), body: { version: o.version, lines: items } })).data;
    let target = await lines(a.o, [{ productId: ctx.nasi, quantity: 1 }]);
    let source = await lines(b.o, [{ productId: ctx.teh, quantity: 2 }]);
    ok(await api('POST', `/restaurant/orders/${source.id}/send`, { ...A(), body: { version: source.version, sendKey: randomUUID() } }), 'send source');
    assert.equal((await api('POST', `/restaurant/orders/${target.id}/merge`, { ...A(), body: { version: target.version, sourceId: target.id } })).status, 400, 'not itself');
    assert.equal((await api('POST', `/restaurant/orders/${target.id}/merge`, { ...A(), body: { version: target.version - 1, sourceId: source.id } })).status, 409, 'stale version');
    const merged = await api('POST', `/restaurant/orders/${target.id}/merge`, { ...A(), body: { version: target.version, sourceId: source.id } });
    ok(merged, 'merge');
    assert.deepEqual(merged.data.lines.map((l) => [l.productId, Number(l.quantity), Number(l.sentQuantity)]), [[ctx.nasi, 1, 0], [ctx.teh, 2, 2]]);
    assert.equal(merged.data.guestCount, 4);
    assert.equal(merged.data.tickets.length, 1, 'the kitchen ticket followed the items');
    const closed = (await api('GET', `/restaurant/orders/${source.id}`, A())).data;
    assert.equal(closed.status, 'CANCELLED');
    assert.match(closed.cancelReason, /Merged into/);
    assert.equal((await prisma.restaurantTable.findUnique({ where: { id: b.tbl } })).activeOrderId, null, 'the other table is free');
    assert.equal((await api('POST', `/restaurant/orders/${target.id}/merge`, { ...A(), body: { version: merged.data.version, sourceId: source.id } })).status, 400, 'a closed order cannot be merged');
    await api('POST', `/restaurant/orders/${target.id}/cancel`, { ...A(), body: { version: merged.data.version, reason: 'test cleanup' } });
  });

  await t.test('16. The last use of a limited voucher goes to one of two simultaneous sales', async () => {
    ok(await api('POST', '/pos/loyalty/manage', { ...A(), body: { name: `Race ${TAG}`, programType: 'COUPON', rewardType: 'FIXED', rewardValue: 1000, minPurchase: 0, promoCode: `RACE${TAG}`, usageLimit: 1, isActive: true } }), 'program');
    const sell = () => checkout({ couponCode: `RACE${TAG}`, lines: [{ productId: ctx.teh, quantity: 1 }], payments: [{ paymentMethodId: ctx.cash, amount: 19000 }] });
    const results = await Promise.all([sell(), sell(), sell()]);
    assert.equal(results.filter((r) => r.status >= 200 && r.status < 300).length, 1, 'exactly one sale gets the voucher');
    assert.equal(await prisma.posOrder.count({ where: { couponCode: `RACE${TAG}`, status: { not: 'CANCELLED' } } }), 1, 'the others left no order behind');
  });

  await t.test('17. The register\'s walk-in customer is not a member: no points earned, no shared voucher limit', async () => {
    const walkIn = await prisma.contact.create({ data: { tenantId: ctx.tenantId, companyId: ctx.hqId, type: 'PERSON', name: `Walk-in ${TAG}`, isCustomer: true } });
    await prisma.posRegister.update({ where: { id: ctx.register }, data: { defaultCustomerId: walkIn.id } });
    try {
      const sale = await checkout({ lines: [{ productId: ctx.nasi, quantity: 1 }], payments: [{ paymentMethodId: ctx.cash, amount: 100000 }] });
      ok(sale, 'anonymous sale');
      assert.equal((await prisma.posOrder.findUniqueOrThrow({ where: { id: sale.data.id } })).customerId, walkIn.id, 'the walk-in customer is still the customer of the document');
      assert.equal(sale.data.loyaltyPointsEarned, 0, 'but earns nothing');
      assert.equal((await prisma.contact.findUniqueOrThrow({ where: { id: walkIn.id } })).loyaltyPoints, 0, 'no points pile up on the shared contact');
      // nobody can spend points through it either
      await prisma.contact.update({ where: { id: walkIn.id }, data: { loyaltyPoints: 50 } });
      const spend = await checkout({ loyaltyPointsSpent: 5, lines: [{ productId: ctx.nasi, quantity: 1 }], payments: [{ paymentMethodId: ctx.cash, amount: 100000 }] });
      assert.equal(spend.status, 400, 'points need a member chosen by the cashier');
      // a chosen member still earns
      const member = await checkout({ customerId: ctx.member, lines: [{ productId: ctx.nasi, quantity: 1 }], payments: [{ paymentMethodId: ctx.cash, amount: 100000 }] });
      ok(member, 'member sale');
      assert.equal(member.data.loyaltyPointsEarned, 10);
    } finally {
      await prisma.posRegister.update({ where: { id: ctx.register }, data: { defaultCustomerId: null } });
    }
  });

  await t.test('18. A POINTS voucher gives its bonus points to the member', async () => {
    ok(await api('POST', '/pos/loyalty/manage', { ...A(), body: { name: `Bonus ${TAG}`, programType: 'COUPON', rewardType: 'POINTS', rewardValue: 7, minPurchase: 0, promoCode: `BONUS${TAG}`, isActive: true } }), 'create program');
    const preview = (body) => api('POST', '/pos/loyalty/calculate-rewards', { ...A(), body });
    const withMember = await preview({ subtotal: 100000, promoCode: `BONUS${TAG}`, customerId: ctx.member });
    ok(withMember, 'preview');
    assert.equal(withMember.data.appliedCoupon.bonusPoints, 7);
    assert.equal(withMember.data.appliedCoupon.discountAmount, 0, 'no discount');
    assert.equal(withMember.data.pointsEarnable, 10 + 7, 'spending points plus the bonus');
    const without = await preview({ subtotal: 100000, promoCode: `BONUS${TAG}` });
    assert.equal(without.data.appliedCoupon, null, 'bonus points need a member');
    assert.match(without.data.couponMessage, /member/i);

    const before = (await prisma.contact.findUniqueOrThrow({ where: { id: ctx.member } })).loyaltyPoints;
    const sale = await checkout({ customerId: ctx.member, couponCode: `bonus${TAG}`, lines: [{ productId: ctx.nasi, quantity: 1 }], payments: [{ paymentMethodId: ctx.cash, amount: 100000 }] });
    ok(sale, 'checkout with a POINTS voucher');
    assert.equal(sale.data.totalAmount, '100000.00', 'the price is unchanged');
    assert.equal(sale.data.loyaltyPointsEarned, 17);
    assert.equal(sale.data.couponCode, `BONUS${TAG}`);
    assert.equal((await prisma.contact.findUniqueOrThrow({ where: { id: ctx.member } })).loyaltyPoints, before + 17);
    assert.equal((await checkout({ couponCode: `BONUS${TAG}`, lines: [{ productId: ctx.nasi, quantity: 1 }], payments: [{ paymentMethodId: ctx.cash, amount: 100000 }] })).status, 400, 'a voucher of bonus points without a member is refused');
  });

  await t.test('19. A bill paid by transfer: confirming the money in POS closes the restaurant order and frees the table by itself', async () => {
    const area = await prisma.diningArea.findFirstOrThrow({ where: { name: `Hall ${TAG}` } });
    const table = (await api('POST', '/restaurant/tables', { ...A(), body: { areaId: area.id, name: `T19-${TAG}`, capacity: 2 } })).data.find((x) => x.name === `T19-${TAG}`).id;
    const transfer = (await api('GET', '/pos/payment-methods', A())).data.find((x) => x.type === 'BANK_TRANSFER').id;
    const owner = async () => (await prisma.restaurantTable.findUnique({ where: { id: table } })).activeOrderId;
    const seat = async () => {
      let o = (await api('POST', '/restaurant/orders', { ...A(), body: { type: 'DINE_IN', registerId: ctx.register, tableId: table, guestCount: 2 } })).data;
      o = (await api('PUT', `/restaurant/orders/${o.id}/lines`, { ...A(), body: { version: o.version, lines: [{ productId: ctx.nasi, quantity: 1 }] } })).data;
      const pending = await api('POST', `/restaurant/orders/${o.id}/pay`, { ...A(), body: { version: o.version, sessionId: ctx.session, payments: [{ paymentMethodId: transfer, amount: 100000, reference: `TRF-${randomUUID().slice(0, 6)}` }] } });
      ok(pending, 'pay by transfer');
      assert.deepEqual([pending.data.status, pending.data.posOrderStatus], ['OPEN', 'DRAFT']);
      return { id: o.id, posOrderId: pending.data.posOrderId };
    };

    const a = await seat();
    assert.equal(await owner(), a.id, 'the table stays taken while the transfer is unconfirmed');
    const pos = (await api('GET', `/pos/orders/${a.posOrderId}`, A())).data;
    ok(await api('POST', `/pos/orders/${pos.id}/payments/${pos.payments[0].id}/verify`, { ...A(), body: { version: pos.version, reference: 'BCA-19' } }), 'confirm the transfer in POS');
    assert.equal((await api('GET', `/restaurant/orders/${a.id}`, A())).data.status, 'PAID', 'closed without anybody pressing "check payment"');
    assert.equal(await owner(), null, 'the table is free again');

    // A draft that is cancelled in POS frees the bill for a new attempt; the guests are still seated
    const b = await seat();
    assert.equal(await owner(), b.id);
    const draft = (await api('GET', `/pos/orders/${b.posOrderId}`, A())).data;
    ok(await api('POST', `/pos/orders/${draft.id}/cancel`, { ...A(), body: { version: draft.version, reason: 'Transfer tidak masuk' } }), 'cancel the POS draft');
    const reopened = (await api('GET', `/restaurant/orders/${b.id}`, A())).data;
    assert.equal(reopened.status, 'OPEN');
    assert.equal(reopened.posOrderId ?? null, null, 'the bill can be paid again');
    assert.equal(await owner(), b.id, 'the table stays seated');
  });

  await t.test('20. Goods a POS refund takes back reach a delivery that waits for them', async () => {
    const reg = await prisma.posRegister.findUniqueOrThrow({ where: { id: ctx.register } });
    const product = (await prisma.product.create({ data: { tenantId: ctx.tenantId, companyId: ctx.hqId, name: `Barang Retur ${TAG}`, internalReference: `LY-${TAG}-RET`, productType: 'GOODS', baseUomId: ctx.pcs, salePrice: 10000, purchasePrice: 5000 } })).id;
    const receipt = await api('POST', '/inventory/operations', { ...A(), body: { type: 'RECEIPT', destinationLocationId: reg.stockLocationId, lines: [{ productId: product, uomId: ctx.pcs, plannedQuantity: 3 }] } });
    ok(receipt, 'receipt');
    ok(await api('POST', `/inventory/operations/${receipt.data.id}/validate`, { ...A(), body: { version: receipt.data.version, lines: [{ lineId: receipt.data.lines[0].id, doneQuantity: 3 }] } }), 'validate receipt');
    const sale = await checkout({ lines: [{ productId: product, quantity: 2 }], payments: [{ paymentMethodId: ctx.cash, amount: 20000 }] });
    ok(sale, 'sale of 2');

    const delivery = await api('POST', '/inventory/operations', { ...A(), body: { type: 'DELIVERY', sourceLocationId: reg.stockLocationId, lines: [{ productId: product, uomId: ctx.pcs, plannedQuantity: 100 }] } });
    ok(delivery, 'delivery');
    const waiting = await api('POST', `/inventory/operations/${delivery.data.id}/ready`, { ...A(), body: { version: delivery.data.version } });
    ok(waiting, 'reserve');
    assert.equal(waiting.data.isWaiting, true);
    const reserved = async () => Number((await prisma.stockReservation.aggregate({ where: { operationLine: { operationId: delivery.data.id }, status: 'ACTIVE' }, _sum: { baseQuantity: true } }))._sum.baseQuantity ?? 0);
    assert.equal(await reserved(), 1, 'only the 1 piece left is reserved');

    const refund = await api('POST', `/pos/orders/${sale.data.id}/refunds`, { ...A(), body: { idempotencyKey: randomUUID(), paymentMethodId: ctx.cash, sessionId: ctx.session, reason: 'Barang dikembalikan', confirmed: true, lines: [{ orderLineId: sale.data.lines[0].id, quantity: 2, restock: true }] } });
    ok(refund, 'refund with restock');
    assert.equal(await reserved(), 3, 'the 2 pieces that came back are reserved by the waiting delivery');
    await api('POST', `/inventory/operations/${delivery.data.id}/cancel`, { ...A(), body: { version: (await api('GET', `/inventory/operations/${delivery.data.id}`, A())).data.version, reason: 'test' } });
  });

  await t.test('Z25. A refund of two lines of one lot-tracked product returns each line to the lot it was sold from', async () => {
    const reg = await prisma.posRegister.findUniqueOrThrow({ where: { id: ctx.register } });
    const product = (await prisma.product.create({ data: { tenantId: ctx.tenantId, companyId: ctx.hqId, name: `Barang Lot ${TAG}`, internalReference: `LY-${TAG}-LOT`, productType: 'GOODS', trackingMethod: 'LOT', baseUomId: ctx.pcs, salePrice: 10000, purchasePrice: 5000 } })).id;
    const receipt = await api('POST', '/inventory/operations', { ...A(), body: { type: 'RECEIPT', destinationLocationId: reg.stockLocationId, lines: [{ productId: product, uomId: ctx.pcs, plannedQuantity: 1 }, { productId: product, uomId: ctx.pcs, plannedQuantity: 1 }] } });
    ok(receipt, 'receipt');
    ok(await api('POST', `/inventory/operations/${receipt.data.id}/validate`, { ...A(), body: { version: receipt.data.version, lines: receipt.data.lines.map((l, i) => ({ lineId: l.id, doneQuantity: 1, lotNumber: `Z25${i === 0 ? 'A' : 'B'}-${TAG}` })) } }), 'validate receipt');
    const lotA = await prisma.lotSerial.findFirstOrThrow({ where: { productId: product, lotNumber: `Z25A-${TAG}` } });
    const lotB = await prisma.lotSerial.findFirstOrThrow({ where: { productId: product, lotNumber: `Z25B-${TAG}` } });
    const sale = await checkout({ lines: [{ productId: product, quantity: 1, lotId: lotA.id }, { productId: product, quantity: 1, lotId: lotB.id }], payments: [{ paymentMethodId: ctx.cash, amount: 20000 }] });
    ok(sale, 'sale of one piece from each lot');
    const refund = await api('POST', `/pos/orders/${sale.data.id}/refunds`, { ...A(), body: { idempotencyKey: randomUUID(), paymentMethodId: ctx.cash, sessionId: ctx.session, reason: 'Retur dua lot', confirmed: true, lines: sale.data.lines.map((l) => ({ orderLineId: l.id, quantity: 1, restock: true })) } });
    ok(refund, 'refund of both lines');
    const posted = await prisma.posRefund.findFirstOrThrow({ where: { orderId: sale.data.id }, select: { stockOperationId: true } });
    const back = await prisma.stockMovement.groupBy({ by: ['lotId'], where: { operationId: posted.stockOperationId }, _sum: { baseQuantity: true } });
    const byLot = Object.fromEntries(back.map((r) => [r.lotId, Number(r._sum.baseQuantity)]));
    assert.deepEqual(byLot, { [lotA.id]: 1, [lotB.id]: 1 }, 'one piece back into each lot, not two into the first');
  });

  await t.test('Z26. Cancelling a kitchen ticket after a split never leaves a negative sent quantity', async () => {
    const area = await prisma.diningArea.findFirstOrThrow({ where: { tenantId: ctx.tenantId, name: `Hall ${TAG}` } });
    const table = (await api('POST', '/restaurant/tables', { ...A(), body: { areaId: area.id, name: `Z-${TAG}`, capacity: 4 } })).data.find((x) => x.name === `Z-${TAG}`);
    let o = (await api('POST', '/restaurant/orders', { ...A(), body: { type: 'DINE_IN', registerId: ctx.register, tableId: table.id, guestCount: 2 } })).data;
    o = (await api('PUT', `/restaurant/orders/${o.id}/lines`, { ...A(), body: { version: o.version, lines: [{ productId: ctx.nasi, quantity: 4 }] } })).data;
    const sent = await api('POST', `/restaurant/orders/${o.id}/send`, { ...A(), body: { version: o.version, sendKey: randomUUID() } });
    ok(sent, 'send');
    const ticket = sent.data.tickets[0];
    const line = sent.data.lines[0];
    ok(await api('POST', `/restaurant/orders/${o.id}/split`, { ...A(), body: { version: sent.data.version, mode: 'LINES', lines: [{ lineId: line.id, quantity: 2 }] } }), 'split two to another bill');
    ok(await api('POST', `/restaurant/tickets/${ticket.id}/status`, { ...A(), body: { version: ticket.version, status: 'CANCELLED' } }), 'cancel the ticket');
    const kept = await prisma.restaurantOrderLine.findUniqueOrThrow({ where: { id: line.id } });
    assert.ok(Number(kept.sentQuantity) >= 0, `sent quantity ${kept.sentQuantity} is not negative`);
    assert.ok(Number(kept.sentQuantity) <= Number(kept.quantity), 'and not above what the line holds');
    // the next send asks the kitchen for what the bill holds, not more
    const again = await api('POST', `/restaurant/orders/${o.id}/send`, { ...A(), body: { version: (await api('GET', `/restaurant/orders/${o.id}`, A())).data.version, sendKey: randomUUID() } });
    ok(again, 'send again');
    const newest = again.data.tickets.filter((x) => x.status === 'QUEUED').flatMap((x) => x.lines).reduce((a, l) => a + Number(l.quantity), 0);
    assert.equal(newest, 2, 'the kitchen is asked for the 2 that are still on the bill');
  });

  await t.test('Z14. A loyalty program that discounted sales is not deleted (it is deactivated); creating and deleting one leaves a trace', async () => {
    // the voucher used in test 03 sits on a completed sale
    const used = await api('DELETE', `/sales/loyalty-programs/${ctx.programId}`, A());
    assert.equal(used.status, 400, `a used program is kept: ${JSON.stringify(used.data)}`);
    assert.match(JSON.stringify(used.data), /Deactivate it/);
    const sales = await prisma.posOrder.count({ where: { loyaltyProgramId: ctx.programId } });
    assert.ok(sales > 0, 'the sale keeps its link to the program');

    const admin = await prisma.user.findFirstOrThrow({ where: { tenantId: ctx.tenantId, email: 'admin@nusa.erp' } });
    const code = `Z14${TAG}`;
    const created = await api('POST', '/sales/loyalty-programs', { ...A(), body: { name: `Program Z14 ${TAG}`, programType: 'COUPON', rewardType: 'PERCENT', rewardValue: 5, minPurchase: 0, promoCode: code } });
    ok(created, 'create an unused program');
    const createdRow = await prisma.auditLog.findFirstOrThrow({ where: { tenantId: ctx.tenantId, action: 'sales.loyalty_program.created', entityId: created.data.id } });
    assert.equal(createdRow.userId, admin.id);
    ok(await api('DELETE', `/sales/loyalty-programs/${created.data.id}`, A()), 'an unused program can be deleted');
    const deletedRow = await prisma.auditLog.findFirstOrThrow({ where: { tenantId: ctx.tenantId, action: 'sales.loyalty_program.deleted', entityId: created.data.id } });
    assert.equal(deletedRow.payload.promoCode, code, 'the delete says what went');
    assert.equal(await prisma.loyaltyProgram.count({ where: { id: created.data.id } }), 0);
  });
});
