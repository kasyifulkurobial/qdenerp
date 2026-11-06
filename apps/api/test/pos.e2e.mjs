// Phase 13 — Point of Sale E2E suite (registers, sessions, checkout, payments, stock, ledger, refunds, reports).
//
// Runs against an API connected to an ISOLATED database (see Run.md §9):
//   DATABASE_URL=...nusa_erp_test API_URL=http://127.0.0.1:4100/api/v1 node --test test/pos.e2e.mjs
// Every fixture (warehouse, location, products, registers) is created fresh with a run tag, so stock and
// report assertions are exact even though the shared test database holds data from other suites.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { moduleToggler } from './support/modules.mjs';
import { PrismaClient } from '@prisma/client';

const BASE_URL = process.env.API_URL || 'http://127.0.0.1:4100/api/v1';
if (!/_test\b|_test\?/.test(process.env.DATABASE_URL || '')) {
  throw new Error('pos.e2e.mjs refuses to run: DATABASE_URL must point to an isolated *_test database.');
}
const prisma = new PrismaClient();
const TAG = Date.now().toString(36).slice(-5).toUpperCase();
const DIGITS = String(Date.now()).slice(-8);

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

test('Nusa ERP — Point of Sale E2E (Phase 13)', async (t) => {
  const ctx = {};
  t.after(async () => {
    if (ctx.tenantId) {
      await prisma.moduleInstallation.updateMany({ where: { tenantId: ctx.tenantId, moduleId: 'pos' }, data: { status: 'INSTALLED' } });
    }
    await prisma.$disconnect();
  });

  const A = () => ({ token: ctx.admin });
  const onHand = async (productId, locationId = ctx.loc) => {
    const [inc, out] = await Promise.all([
      prisma.stockMovement.aggregate({ where: { productId, destinationLocationId: locationId }, _sum: { baseQuantity: true } }),
      prisma.stockMovement.aggregate({ where: { productId, sourceLocationId: locationId }, _sum: { baseQuantity: true } }),
    ]);
    return Number(inc._sum.baseQuantity ?? 0) - Number(out._sum.baseQuantity ?? 0);
  };
  const cash = (amount) => ({ paymentMethodId: ctx.methods.cash, amount });
  const checkout = (body, token = ctx.admin) =>
    api('POST', '/pos/orders', { token, body: { idempotencyKey: randomUUID(), sessionId: ctx.session, ...body } });
  const sessionVersion = async (id) => (await api('GET', `/pos/sessions/${id}`, A())).data.version;
  const assertBalanced = async (entryId) => {
    const lines = await prisma.journalEntryLine.findMany({ where: { entryId } });
    const d = lines.reduce((s, l) => s + cents(l.debit), 0);
    const c = lines.reduce((s, l) => s + cents(l.credit), 0);
    assert.equal(d, c, 'journal entry is balanced');
    return { lines, total: d };
  };

  await t.test('01. Unauthenticated requests are rejected', async () => {
    for (const p of ['/pos/overview', '/pos/registers', '/pos/orders', '/pos/sessions', '/pos/reports/summary']) {
      assert.equal((await api('GET', p)).status, 401, p);
    }
  });

  await t.test('02. Sessions, modules and fixtures', async () => {
    const admin = (await api('POST', '/auth/login', { body: { email: 'admin@nusa.erp', password: 'Admin123!' } })).data;
    ctx.admin = admin.token;
    ctx.tenantId = admin.session.tenant.id;
    ctx.hqId = admin.session.activeCompany.id;
    const staff = (await api('POST', '/auth/login', { body: { email: 'staff@nusa.erp', password: 'Staff123!' } })).data;
    ctx.staff = staff.token;
    ctx.jktId = staff.session.activeCompany.id;
    const adminJkt = (await api('POST', '/auth/login', { body: { email: 'admin@nusa.erp', password: 'Admin123!' } })).data;
    ctx.adminJkt = adminJkt.token;
    ok(await api('POST', '/auth/switch-company', { token: ctx.adminJkt, body: { companyId: ctx.jktId } }), 'switch');
    for (const moduleId of ['products', 'inventory', 'invoicing', 'accounting', 'pos']) {
      await prisma.moduleInstallation.upsert({
        where: { tenantId_moduleId: { tenantId: ctx.tenantId, moduleId } },
        update: { status: 'INSTALLED' },
        create: { tenantId: ctx.tenantId, moduleId, installedVersion: '1.0.0', status: 'INSTALLED' },
      });
    }

    const wh = await api('POST', '/inventory/warehouses', { ...A(), body: { name: `Toko ${TAG}`, code: `P${TAG}` } });
    ok(wh, 'warehouse');
    ctx.warehouse = wh.data.id;
    ctx.loc = wh.data.stockLocationId;
    const otherWh = await api('POST', '/inventory/warehouses', { ...A(), body: { name: `Toko Lain ${TAG}`, code: `Q${TAG}` } });
    ctx.otherLoc = otherWh.data.stockLocationId;

    const journals = (await api('GET', '/accounting/journals', A())).data;
    ctx.cashJournal = journals.find((j) => j.code === 'CSH');
    ctx.bankJournal = journals.find((j) => j.code === 'BNK');
    assert.ok(ctx.cashJournal?.defaultAccountId && ctx.bankJournal?.defaultAccountId, 'cash and bank journals exist');
    const accounts = (await api('GET', '/accounting/accounts', A())).data;
    ctx.revenue = accounts.find((a) => a.role === 'SALES_REVENUE').id;
    const diff = await api('POST', '/accounting/accounts', { ...A(), body: { code: `69${DIGITS.slice(-6)}`, name: `Selisih Kas ${TAG}`, type: 'EXPENSE', reportGroup: 'OTHER_EXPENSE' } });
    ok(diff, 'difference account');
    ctx.diffAccount = diff.data.id;

    const uoms = await prisma.uom.findMany({ where: { tenantId: ctx.tenantId } });
    const pcs = uoms.find((u) => u.symbol === 'pcs');
    ctx.pcs = pcs.id;
    ctx.svcUom = uoms.find((u) => u.symbol === 'service').id;
    const category = await prisma.productCategory.create({ data: { tenantId: ctx.tenantId, companyId: ctx.hqId, name: `Minuman ${TAG}` } });
    ctx.category = category.id;
    const product = (name, data) =>
      prisma.product.create({ data: { tenantId: ctx.tenantId, companyId: ctx.hqId, name: `${name} ${TAG}`, baseUomId: ctx.pcs, purchasePrice: 0, ...data } });
    ctx.kopi = (await product('Kopi Susu', { internalReference: `POS-${TAG}-K`, barcode: `899${DIGITS}`, salePrice: 15000, categoryId: ctx.category })).id;
    ctx.roti = (await product('Roti Manis', { internalReference: `POS-${TAG}-R`, salePrice: 2500.5 })).id;
    ctx.terakhir = (await product('Stok Terakhir', { internalReference: `POS-${TAG}-T`, salePrice: 1000 })).id;
    ctx.jasa = (await product('Jasa Bungkus', { internalReference: `POS-${TAG}-J`, salePrice: 2000, productType: 'SERVICE', baseUomId: ctx.svcUom })).id;
    ctx.notForSale = (await product('Bahan Baku', { internalReference: `POS-${TAG}-B`, salePrice: 100, canBeSold: false })).id;
    ctx.jktProduct = (await prisma.product.create({ data: { tenantId: ctx.tenantId, companyId: ctx.jktId, name: `Produk JKT ${TAG}`, baseUomId: ctx.pcs, salePrice: 500 } })).id;
    ctx.customer = (await prisma.contact.create({ data: { tenantId: ctx.tenantId, companyId: ctx.hqId, type: 'PERSON', name: `Pelanggan POS ${TAG}`, isCustomer: true } })).id;

    // Opening stock through an Inventory receipt: Kopi 10, Roti 5, Stok Terakhir 3
    const receipt = await api('POST', '/inventory/operations', {
      ...A(),
      body: {
        type: 'RECEIPT',
        destinationLocationId: ctx.loc,
        lines: [
          { productId: ctx.kopi, uomId: ctx.pcs, plannedQuantity: 10, doneQuantity: 10 },
          { productId: ctx.roti, uomId: ctx.pcs, plannedQuantity: 5, doneQuantity: 5 },
          { productId: ctx.terakhir, uomId: ctx.pcs, plannedQuantity: 3, doneQuantity: 3 },
        ],
      },
    });
    ok(receipt, 'receipt');
    ok(await api('POST', `/inventory/operations/${receipt.data.id}/validate`, { ...A(), body: { version: receipt.data.version } }), 'validate receipt');
    assert.equal(await onHand(ctx.kopi), 10);
  });

  await t.test('03. Register configuration and payment methods', async () => {
    const base = { name: `Kasir Depan ${TAG}`, warehouseId: ctx.warehouse, stockLocationId: ctx.loc, cashJournalId: ctx.cashJournal.id, maxDiscountPercent: 10 };
    assert.equal((await api('POST', '/pos/registers', { ...A(), body: { ...base, code: `K${TAG}`, stockLocationId: ctx.otherLoc } })).status, 400, 'location of another warehouse');
    assert.equal((await api('POST', '/pos/registers', { ...A(), body: { ...base, code: `K${TAG}`, cashJournalId: ctx.bankJournal.id } })).status, 400, 'cash journal must be type CASH');
    assert.equal((await api('POST', '/pos/registers', { ...A(), body: { ...base, code: `K${TAG}`, differenceAccountId: ctx.revenue } })).status, 400, 'system accounts cannot take cash differences');
    assert.equal((await api('POST', '/pos/registers', { token: ctx.staff, body: { ...base, code: `K${TAG}` } })).status, 403, 'staff cannot configure');
    const reg = await api('POST', '/pos/registers', { ...A(), body: { ...base, code: `K${TAG}`, differenceAccountId: ctx.diffAccount } });
    ok(reg, 'create register');
    ctx.register = reg.data.id;
    assert.equal(reg.data.code, `K${TAG}`);
    assert.equal((await api('POST', '/pos/registers', { ...A(), body: { ...base, code: `k${TAG}` } })).status, 409, 'code unique per company');
    const reg2 = await api('POST', '/pos/registers', { ...A(), body: { ...base, code: `L${TAG}`, name: `Kasir Belakang ${TAG}` } });
    ok(reg2, 'second register without difference account');
    ctx.register2 = reg2.data.id;
    assert.equal((await api('GET', `/pos/registers/${ctx.register}`, { token: ctx.adminJkt })).status, 404, 'other company cannot see it');

    const methods = await api('GET', '/pos/payment-methods', A());
    ok(methods, 'methods');
    const byType = (type) => methods.data.find((m) => m.type === type && m.isActive);
    ctx.methods = { cash: byType('CASH').id, transfer: byType('BANK_TRANSFER').id, qris: byType('QRIS').id };
    assert.equal(byType('QRIS').journalCode, 'BNK', 'defaults post transfers and QRIS to the bank journal');
    assert.equal((await api('POST', '/pos/payment-methods', { ...A(), body: { name: `Tunai ${TAG}`, type: 'CASH', journalId: ctx.bankJournal.id } })).status, 400, 'cash uses the register journal');
    assert.equal((await api('POST', '/pos/payment-methods', { ...A(), body: { name: `EDC ${TAG}`, type: 'BANK_TRANSFER' } })).status, 400, 'non-cash needs a journal');
  });

  await t.test('04. Session opening: one active session per register, concurrency-safe', async () => {
    const open = await api('POST', '/pos/sessions', { ...A(), body: { registerId: ctx.register, openingCash: 100000 } });
    ok(open, 'open');
    ctx.session = open.data.id;
    assert.equal(open.data.status, 'OPEN');
    assert.equal(open.data.currentExpectedCash, '100000.00');
    assert.equal((await api('POST', '/pos/sessions', { ...A(), body: { registerId: ctx.register, openingCash: 0 } })).status, 409, 'second open rejected');
    const race = await Promise.all([1, 2, 3, 4].map(() => api('POST', '/pos/sessions', { ...A(), body: { registerId: ctx.register2, openingCash: 50000 } })));
    assert.equal(race.filter((r) => r.status === 201 || r.status === 200).length, 1, 'exactly one concurrent open wins');
    assert.ok(race.filter((r) => r.status === 409).length === 3);
    ctx.session2 = race.find((r) => r.status < 300).data.id;
    assert.equal((await api('POST', '/pos/sessions', { token: ctx.staff, body: { registerId: ctx.register, openingCash: 0 } })).status, 404, 'staff in JKT01 cannot reach HQ register');
  });

  await t.test('05. Catalog: name / SKU / barcode, category, availability, company scope', async () => {
    const byName = await api('GET', `/pos/registers/${ctx.register}/catalog?search=${encodeURIComponent('Kopi Susu ' + TAG)}`, A());
    ok(byName, 'catalog');
    assert.equal(byName.data.items.length, 1);
    assert.equal(byName.data.items[0].available, '10.0000');
    const bySku = await api('GET', `/pos/registers/${ctx.register}/catalog?search=POS-${TAG}-R`, A());
    assert.equal(bySku.data.items[0].id, ctx.roti);
    const cat = await api('GET', `/pos/registers/${ctx.register}/catalog?categoryId=${ctx.category}`, A());
    assert.deepEqual(cat.data.items.map((i) => i.id), [ctx.kopi]);
    const scan = await api('GET', `/pos/registers/${ctx.register}/lookup?code=899${DIGITS}`, A());
    ok(scan, 'barcode lookup');
    assert.equal(scan.data.id, ctx.kopi);
    assert.equal((await api('GET', `/pos/registers/${ctx.register}/lookup?code=000${DIGITS}`, A())).status, 404);
    const all = await api('GET', `/pos/registers/${ctx.register}/catalog?search=${TAG}`, A());
    assert.ok(!all.data.items.some((i) => i.id === ctx.jktProduct || i.id === ctx.notForSale), 'other company and not-for-sale excluded');
    assert.equal(all.data.items.find((i) => i.id === ctx.jasa).available, null, 'services have no stock figure');
  });

  await t.test('06. Checkout validation: products, discounts, payments, server-side totals', async () => {
    assert.equal((await checkout({ lines: [{ productId: ctx.jktProduct, quantity: 1 }], payments: [cash(1000)] })).status, 400, 'foreign product');
    assert.equal((await checkout({ lines: [{ productId: ctx.notForSale, quantity: 1 }], payments: [cash(1000)] })).status, 400, 'not for sale');
    assert.equal((await checkout({ lines: [{ productId: ctx.kopi, quantity: 1, uomId: ctx.svcUom }], payments: [cash(100000)] })).status, 400, 'UoM of another category');
    assert.equal((await checkout({ lines: [{ productId: ctx.kopi, quantity: 1, discountPercent: 15 }], payments: [cash(100000)] })).status, 400, 'discount above register cap');
    assert.equal((await checkout({ lines: [{ productId: ctx.kopi, quantity: 0 }], payments: [cash(100000)] })).status, 400, 'zero quantity');
    assert.equal((await checkout({ lines: [{ productId: ctx.kopi, quantity: 1 }], payments: [cash(14999)] })).status, 400, 'not enough cash');
    assert.equal((await checkout({ lines: [{ productId: ctx.kopi, quantity: 1 }], payments: [{ paymentMethodId: ctx.methods.transfer, amount: 15001, reference: 'TRF-1', verified: true }] })).status, 400, 'non-cash above total');
    assert.equal((await checkout({ lines: [{ productId: ctx.kopi, quantity: 1 }], payments: [{ paymentMethodId: ctx.methods.transfer, amount: 14000, reference: 'TRF-1', verified: true }] })).status, 400, 'non-cash below total without cash');
    const tampered = await checkout({ lines: [{ productId: ctx.kopi, quantity: 1, unitPrice: 1 }], payments: [cash(1)], totalAmount: 1 });
    assert.equal(tampered.status, 400, 'client prices/totals are not accepted');
    assert.equal(await onHand(ctx.kopi), 10, 'nothing posted by rejected checkouts');
  });

  await t.test('07. Cash sale: decimals, discount, change, stock out once, balanced entry', async () => {
    const key = randomUUID();
    ctx.saleKey = key;
    const body = {
      idempotencyKey: key,
      sessionId: ctx.session,
      customerId: ctx.customer,
      lines: [
        { productId: ctx.kopi, quantity: 2, discountPercent: 10 },
        { productId: ctx.roti, quantity: 1.5 },
      ],
      payments: [cash(50000)],
    };
    ctx.saleBody = body;
    const r = await api('POST', '/pos/orders', { ...A(), body });
    ok(r, 'checkout');
    const o = r.data;
    ctx.sale = o;
    assert.equal(o.status, 'COMPLETED');
    assert.match(o.orderNumber, /^POS\/\d{4}\/\d{6}$/);
    // 2 × 15000 − 10% = 27000; 1.5 × 2500.50 = 3750.75
    assert.deepEqual([o.subtotal, o.discountTotal, o.totalAmount, o.changeAmount], ['33750.75', '3000.00', '30750.75', '19249.25']);
    const cashPay = o.payments[0];
    assert.deepEqual([cashPay.amount, cashPay.tenderedAmount, cashPay.changeAmount, cashPay.verificationStatus], ['30750.75', '50000.00', '19249.25', 'VERIFIED']);
    assert.equal(await onHand(ctx.kopi), 8);
    assert.equal(await onHand(ctx.roti), 3.5);
    const moves = await prisma.stockMovement.count({ where: { operationId: o.stockOperationId } });
    assert.equal(moves, 2, 'one movement per goods line');
    const lines = await prisma.posOrderLine.findMany({ where: { orderId: o.id } });
    assert.ok(lines.every((l) => l.stockOperationLineId), 'lines trace to Inventory');
    const entry = await prisma.journalEntry.findFirst({ where: { sourceKey: `pos:order:${o.id}` } });
    const { lines: jl, total } = await assertBalanced(entry.id);
    assert.equal(total, cents('30750.75'));
    assert.equal(cents(jl.find((l) => l.accountId === ctx.cashJournal.defaultAccountId).debit), cents('30750.75'), 'net proceeds, not tendered cash');
    assert.equal(cents(jl.find((l) => l.accountId === ctx.revenue).credit), cents('30750.75'));
    assert.equal(jl.find((l) => l.accountId === ctx.revenue).partnerId, ctx.customer);
    assert.equal(o.journalEntries.length, 1);
  });

  await t.test('08. Idempotency: replay, conflicting reuse, concurrent duplicates', async () => {
    const replay = await api('POST', '/pos/orders', { ...A(), body: ctx.saleBody });
    ok(replay, 'replay');
    assert.equal(replay.data.id, ctx.sale.id, 'same order returned');
    assert.equal(await onHand(ctx.kopi), 8, 'no second stock movement');
    assert.equal(await prisma.journalEntry.count({ where: { sourceKey: `pos:order:${ctx.sale.id}` } }), 1);
    const reused = await api('POST', '/pos/orders', { ...A(), body: { ...ctx.saleBody, lines: [{ productId: ctx.kopi, quantity: 1 }] } });
    assert.equal(reused.status, 409, 'same key with another cart');

    const key = randomUUID();
    const body = { idempotencyKey: key, sessionId: ctx.session, lines: [{ productId: ctx.kopi, quantity: 1 }], payments: [cash(15000)] };
    const burst = await Promise.all([1, 2, 3, 4, 5].map(() => api('POST', '/pos/orders', { ...A(), body })));
    burst.forEach((r) => ok(r, 'every duplicate gets the committed result'));
    assert.equal(new Set(burst.map((r) => r.data.id)).size, 1, 'one order');
    assert.equal(await prisma.posOrder.count({ where: { idempotencyKey: key } }), 1);
    assert.equal(await onHand(ctx.kopi), 7, 'stock moved once');
  });

  await t.test('09. Services create no stock movement; mixed baskets move goods only', async () => {
    const svc = await checkout({ lines: [{ productId: ctx.jasa, quantity: 1 }], payments: [cash(2000)] });
    ok(svc, 'service sale');
    assert.equal(svc.data.status, 'COMPLETED');
    assert.equal(svc.data.stockOperationId, null);
    const mixed = await checkout({ lines: [{ productId: ctx.jasa, quantity: 2 }, { productId: ctx.kopi, quantity: 1 }], payments: [cash(19000)] });
    ok(mixed, 'mixed');
    assert.equal(await prisma.stockMovement.count({ where: { operationId: mixed.data.stockOperationId } }), 1);
    assert.equal(await onHand(ctx.kopi), 6);
  });

  await t.test('10. Manual bank transfer: draft until verified, then completes once', async () => {
    const before = await onHand(ctx.kopi);
    const r = await checkout({ lines: [{ productId: ctx.kopi, quantity: 1 }], payments: [{ paymentMethodId: ctx.methods.transfer, amount: 15000 }] });
    ok(r, 'pending checkout');
    const o = r.data;
    assert.equal(o.status, 'DRAFT', 'not completed before verification');
    assert.equal(o.orderNumber, null);
    assert.equal(o.payments[0].verificationStatus, 'PENDING');
    assert.equal(o.stockOperationId, null);
    assert.equal(await prisma.journalEntry.count({ where: { sourceKey: `pos:order:${o.id}` } }), 0);
    assert.equal(await onHand(ctx.kopi), before);
    const path = `/pos/orders/${o.id}/payments/${o.payments[0].id}/verify`;
    assert.equal((await api('POST', path, { ...A(), body: { version: o.version, reference: 'x' } })).status, 400, 'reference required');
    assert.equal((await api('POST', path, { token: ctx.adminJkt, body: { version: o.version, reference: 'BCA-123' } })).status, 404, 'other company');
    const v = await api('POST', path, { ...A(), body: { version: o.version, reference: 'BCA-123' } });
    ok(v, 'verify');
    assert.equal(v.data.status, 'COMPLETED');
    assert.equal(v.data.payments[0].verificationStatus, 'VERIFIED');
    assert.equal(v.data.payments[0].reference, 'BCA-123');
    assert.equal(await onHand(ctx.kopi), before - 1);
    const entry = await prisma.journalEntry.findFirst({ where: { sourceKey: `pos:order:${o.id}` } });
    const { lines } = await assertBalanced(entry.id);
    assert.equal(cents(lines.find((l) => l.accountId === ctx.bankJournal.defaultAccountId).debit), 1500000, 'transfer debits the bank account');
    assert.equal((await api('POST', path, { ...A(), body: { version: v.data.version, reference: 'BCA-123' } })).status, 409, 'cannot verify twice');
  });

  await t.test('11. QRIS: confirmation needs a reference; split QRIS + cash', async () => {
    const noRef = await checkout({ lines: [{ productId: ctx.roti, quantity: 1 }], payments: [{ paymentMethodId: ctx.methods.qris, amount: 2500.5, verified: true }] });
    assert.equal(noRef.status, 400, 'no claim of payment without a reference');
    const split = await checkout({
      lines: [{ productId: ctx.roti, quantity: 2 }],
      payments: [{ paymentMethodId: ctx.methods.qris, amount: 3000, reference: 'QRIS-889', verified: true }, cash(5000)],
    });
    ok(split, 'split');
    assert.equal(split.data.status, 'COMPLETED');
    assert.equal(split.data.changeAmount, '2999.00', 'change only on cash: 5000 − (5001 − 3000)');
    const entry = await prisma.journalEntry.findFirst({ where: { sourceKey: `pos:order:${split.data.id}` } });
    const { lines } = await assertBalanced(entry.id);
    assert.equal(cents(lines.find((l) => l.accountId === ctx.bankJournal.defaultAccountId).debit), 300000);
    assert.equal(cents(lines.find((l) => l.accountId === ctx.cashJournal.defaultAccountId).debit), 200100);
    const staffVerify = await api('POST', '/pos/orders', { token: ctx.staff, body: { idempotencyKey: randomUUID(), sessionId: ctx.session, lines: [{ productId: ctx.roti, quantity: 1 }], payments: [cash(3000)] } });
    assert.equal(staffVerify.status, 404, 'staff cannot sell in another company session');
  });

  await t.test('12. Insufficient stock rolls the whole checkout back', async () => {
    const key = randomUUID();
    const r = await api('POST', '/pos/orders', { ...A(), body: { idempotencyKey: key, sessionId: ctx.session, lines: [{ productId: ctx.roti, quantity: 100 }], payments: [cash(1000000)] } });
    assert.equal(r.status, 400);
    assert.match(r.data.message, /Insufficient stock/);
    assert.equal(await prisma.posOrder.count({ where: { idempotencyKey: key } }), 0, 'no order left behind');
    assert.equal((await api('GET', `/pos/orders/by-key/${key}`, A())).status, 404);
  });

  await t.test('13. Concurrent checkouts on the last units never oversell', async () => {
    assert.equal(await onHand(ctx.terakhir), 3);
    const attempts = [1, 2, 3, 4, 5, 6].map((i) =>
      api('POST', '/pos/orders', {
        ...A(),
        body: { idempotencyKey: randomUUID(), sessionId: i % 2 ? ctx.session : ctx.session2, lines: [{ productId: ctx.terakhir, quantity: 1 }], payments: [cash(1000)] },
      }),
    );
    const results = await Promise.all(attempts);
    assert.equal(results.filter((r) => r.status < 300).length, 3, `exactly the available quantity is sold: ${results.map((r) => r.status)}`);
    assert.ok(results.filter((r) => r.status >= 300).every((r) => r.status === 400));
    assert.equal(await onHand(ctx.terakhir), 0, 'stock never negative');
  });

  await t.test('14. Cancelling: drafts only', async () => {
    const draft = await checkout({ lines: [{ productId: ctx.roti, quantity: 1 }], payments: [{ paymentMethodId: ctx.methods.transfer, amount: 2500.5 }] });
    ok(draft, 'draft');
    const c = await api('POST', `/pos/orders/${draft.data.id}/cancel`, { ...A(), body: { version: draft.data.version, reason: 'Pelanggan batal transfer' } });
    ok(c, 'cancel');
    assert.equal(c.data.status, 'CANCELLED');
    assert.equal((await api('POST', `/pos/orders/${ctx.sale.id}/cancel`, { ...A(), body: { version: ctx.sale.version, reason: 'Tidak boleh' } })).status, 409, 'completed orders use refunds');
  });

  await t.test('15. Refunds: partial, restock vs damaged, over-refund, duplicates, races', async () => {
    const kopiLine = ctx.sale.lines.find((l) => l.productId === ctx.kopi);
    const rotiLine = ctx.sale.lines.find((l) => l.productId === ctx.roti);
    const stockBefore = await onHand(ctx.kopi);
    const body = { idempotencyKey: randomUUID(), paymentMethodId: ctx.methods.cash, sessionId: ctx.session, reason: 'Salah pesan rasa', confirmed: true, lines: [{ orderLineId: kopiLine.id, quantity: 1, restock: true }] };
    assert.equal((await api('POST', `/pos/orders/${ctx.sale.id}/refunds`, { ...A(), body: { ...body, confirmed: false } })).status, 400, 'money handover must be confirmed');
    assert.equal((await api('POST', `/pos/orders/${ctx.sale.id}/refunds`, { token: ctx.staff, body })).status, 403, 'cashier role cannot refund');
    const r1 = await api('POST', `/pos/orders/${ctx.sale.id}/refunds`, { ...A(), body });
    ok(r1, 'partial refund');
    assert.equal(r1.data.status, 'PARTIALLY_REFUNDED');
    assert.equal(r1.data.refunds[0].amount, '13500.00', 'half of the discounted line total');
    assert.equal(await onHand(ctx.kopi), stockBefore + 1, 'accepted goods back in stock');
    const refundRow = await prisma.posRefund.findFirst({ where: { orderId: ctx.sale.id } });
    const { lines } = await assertBalanced(refundRow.journalEntryId);
    assert.equal(cents(lines.find((l) => l.accountId === ctx.revenue).debit), 1350000);
    assert.equal(cents(lines.find((l) => l.accountId === ctx.cashJournal.defaultAccountId).credit), 1350000);

    const again = await api('POST', `/pos/orders/${ctx.sale.id}/refunds`, { ...A(), body });
    ok(again, 'replay');
    assert.equal(await prisma.posRefund.count({ where: { orderId: ctx.sale.id } }), 1, 'duplicate refund prevented by key');
    assert.equal((await api('POST', `/pos/orders/${ctx.sale.id}/refunds`, { ...A(), body: { ...body, idempotencyKey: randomUUID(), lines: [{ orderLineId: kopiLine.id, quantity: 2, restock: true }] } })).status, 400, 'over-refund');

    const race = await Promise.all([1, 2, 3].map(() =>
      api('POST', `/pos/orders/${ctx.sale.id}/refunds`, { ...A(), body: { ...body, idempotencyKey: randomUUID(), reason: 'Retur bersamaan', lines: [{ orderLineId: kopiLine.id, quantity: 1, restock: false }] } }),
    ));
    assert.equal(race.filter((r) => r.status < 300).length, 1, 'only one concurrent refund of the last unit succeeds');
    const rotiStock = await onHand(ctx.roti);
    const damaged = await api('POST', `/pos/orders/${ctx.sale.id}/refunds`, {
      ...A(),
      body: { idempotencyKey: randomUUID(), paymentMethodId: ctx.methods.transfer, reason: 'Roti rusak', reference: 'TRF-BALIK-1', confirmed: true, lines: [{ orderLineId: rotiLine.id, quantity: 1.5, restock: false }] },
    });
    ok(damaged, 'damaged goods refund by transfer');
    assert.equal(damaged.data.status, 'REFUNDED', 'every line fully returned');
    assert.equal(await onHand(ctx.roti), rotiStock, 'damaged goods do not return to sellable stock');
    assert.equal(cents(damaged.data.refundedAmount), cents('30750.75'), 'refunds sum to the order total exactly');
    assert.equal((await api('POST', `/pos/orders/${ctx.sale.id}/refunds`, { ...A(), body: { ...body, idempotencyKey: randomUUID() } })).status, 400, 'nothing left to refund');
  });

  await t.test('16. Session closing: blocks sales, needs terminal orders, recomputes cash, posts difference', async () => {
    // Session 2 has a pending transfer draft: closing must wait for it
    const pending = await api('POST', '/pos/orders', { ...A(), body: { idempotencyKey: randomUUID(), sessionId: ctx.session2, lines: [{ productId: ctx.jasa, quantity: 1 }], payments: [{ paymentMethodId: ctx.methods.transfer, amount: 2000 }] } });
    ok(pending, 'pending draft');
    assert.equal((await api('POST', `/pos/sessions/${ctx.session2}/close`, { ...A(), body: { version: await sessionVersion(ctx.session2), countedCash: 0, differenceReason: 'tes' } })).status, 400, 'drafts block closing');
    ok(await api('POST', `/pos/orders/${pending.data.id}/cancel`, { ...A(), body: { version: pending.data.version, reason: 'Batal' } }), 'cancel draft');
    const s2 = await api('GET', `/pos/sessions/${ctx.session2}`, A());
    const wrong = await api('POST', `/pos/sessions/${ctx.session2}/close`, { ...A(), body: { version: s2.data.version, countedCash: 1, differenceReason: 'Uang hilang di laci' } });
    assert.equal(wrong.status, 400, 'register without difference account cannot close with a difference');
    const exact2 = await api('POST', `/pos/sessions/${ctx.session2}/close`, { ...A(), body: { version: s2.data.version, countedCash: Number(s2.data.currentExpectedCash) } });
    ok(exact2, 'exact close');
    assert.equal(exact2.data.cashDifference, '0.00');

    // Session 1: expected cash recomputed independently from stored rows
    const orders = await prisma.posOrder.findMany({ where: { sessionId: ctx.session, status: { in: ['COMPLETED', 'PARTIALLY_REFUNDED', 'REFUNDED'] } }, include: { payments: true } });
    const cashIn = orders.flatMap((o) => o.payments).filter((p) => p.methodType === 'CASH' && p.verificationStatus === 'VERIFIED').reduce((s, p) => s + cents(p.amount), 0);
    const cashOut = (await prisma.posRefund.findMany({ where: { sessionId: ctx.session, methodType: 'CASH' } })).reduce((s, r) => s + cents(r.amount), 0);
    const expected = 10000000 + cashIn - cashOut;
    const closing = await api('POST', `/pos/sessions/${ctx.session}/closing`, { ...A(), body: { version: await sessionVersion(ctx.session) } });
    ok(closing, 'start closing');
    assert.equal(cents(closing.data.currentExpectedCash), expected);
    assert.equal((await checkout({ lines: [{ productId: ctx.jasa, quantity: 1 }], payments: [cash(2000)] })).status, 400, 'no sales while closing');
    const counted = (expected - 50000) / 100; // Rp 500 short
    assert.equal((await api('POST', `/pos/sessions/${ctx.session}/close`, { ...A(), body: { version: closing.data.version, countedCash: counted } })).status, 400, 'difference needs a reason');
    const [c1, c2] = await Promise.all([
      api('POST', `/pos/sessions/${ctx.session}/close`, { ...A(), body: { version: closing.data.version, countedCash: counted, differenceReason: 'Kurang kembalian pagi hari' } }),
      api('POST', `/pos/sessions/${ctx.session}/close`, { ...A(), body: { version: closing.data.version, countedCash: counted, differenceReason: 'Kurang kembalian pagi hari' } }),
    ]);
    assert.equal([c1, c2].filter((r) => r.status < 300).length, 1, 'concurrent close: one wins');
    const closed = (c1.status < 300 ? c1 : c2).data;
    assert.equal(closed.status, 'CLOSED');
    assert.equal(cents(closed.expectedCash), expected);
    assert.equal(closed.cashDifference, '-500.00');
    const { lines } = await assertBalanced(closed.differenceEntry.id);
    assert.equal(cents(lines.find((l) => l.accountId === ctx.diffAccount).debit), 50000, 'shortage debits the difference account');
    assert.equal(cents(lines.find((l) => l.accountId === ctx.cashJournal.defaultAccountId).credit), 50000);
    assert.equal((await api('POST', `/pos/sessions/${ctx.session}/close`, { ...A(), body: { version: closed.version, countedCash: counted, differenceReason: 'Lagi' } })).status, 409, 'cannot close twice');
    assert.equal((await checkout({ lines: [{ productId: ctx.jasa, quantity: 1 }], payments: [cash(2000)] })).status, 400, 'no sales after close');
    const reopened = await api('POST', '/pos/sessions', { ...A(), body: { registerId: ctx.register, openingCash: 0 } });
    ok(reopened, 'register can open a new session after closing');
    ctx.session3 = reopened.data.id;
  });

  await t.test('17. Cross-company isolation', async () => {
    assert.equal((await api('GET', `/pos/orders/${ctx.sale.id}`, { token: ctx.adminJkt })).status, 404);
    assert.equal((await api('GET', `/pos/sessions/${ctx.session}`, { token: ctx.adminJkt })).status, 404);
    assert.equal((await api('POST', '/pos/orders', { token: ctx.adminJkt, body: { idempotencyKey: randomUUID(), sessionId: ctx.session3, lines: [{ productId: ctx.jasa, quantity: 1 }], payments: [cash(2000)] } })).status, 404);
    const jktList = await api('GET', '/pos/orders', { token: ctx.adminJkt });
    assert.ok(!jktList.data.items.some((o) => o.id === ctx.sale.id));
    assert.equal((await api('GET', `/pos/registers/${ctx.register}/catalog`, { token: ctx.adminJkt })).status, 404);
  });

  await t.test('18. RBAC: cashier role sells in own session only, no refund/config/reports', async () => {
    // JKT01 register for the staff user (employee role)
    const wh = await api('POST', '/inventory/warehouses', { token: ctx.adminJkt, body: { name: `Toko JKT ${TAG}`, code: `J${TAG}` } });
    ok(wh, 'jkt warehouse');
    const journals = (await api('GET', '/accounting/journals', { token: ctx.adminJkt })).data;
    const reg = await api('POST', '/pos/registers', { token: ctx.adminJkt, body: { code: `J${TAG}`, name: `Kasir JKT ${TAG}`, warehouseId: wh.data.id, stockLocationId: wh.data.stockLocationId, cashJournalId: journals.find((j) => j.code === 'CSH').id, maxDiscountPercent: 0 } });
    ok(reg, 'jkt register');
    const jktMethods = (await api('GET', '/pos/payment-methods', { token: ctx.staff })).data;
    const jktCash = jktMethods.find((m) => m.type === 'CASH').id;
    const service = await prisma.product.create({ data: { tenantId: ctx.tenantId, companyId: ctx.jktId, name: `Jasa JKT ${TAG}`, baseUomId: ctx.svcUom, productType: 'SERVICE', salePrice: 5000 } });

    const adminSession = await api('POST', '/pos/sessions', { token: ctx.adminJkt, body: { registerId: reg.data.id, openingCash: 0 } });
    ok(adminSession, 'admin opens');
    const intruder = await api('POST', '/pos/orders', { token: ctx.staff, body: { idempotencyKey: randomUUID(), sessionId: adminSession.data.id, lines: [{ productId: service.id, quantity: 1 }], payments: [{ paymentMethodId: jktCash, amount: 5000 }] } });
    assert.equal(intruder.status, 403, 'cashier cannot sell in another cashier session');
    assert.equal((await api('POST', `/pos/sessions/${adminSession.data.id}/close`, { token: ctx.staff, body: { version: adminSession.data.version, countedCash: 0 } })).status, 403, 'nor close it');
    ok(await api('POST', `/pos/sessions/${adminSession.data.id}/close`, { token: ctx.adminJkt, body: { version: adminSession.data.version, countedCash: 0 } }), 'admin closes');

    const own = await api('POST', '/pos/sessions', { token: ctx.staff, body: { registerId: reg.data.id, openingCash: 20000 } });
    ok(own, 'cashier opens own session');
    const sale = await api('POST', '/pos/orders', { token: ctx.staff, body: { idempotencyKey: randomUUID(), sessionId: own.data.id, lines: [{ productId: service.id, quantity: 1 }], payments: [{ paymentMethodId: jktCash, amount: 10000 }] } });
    ok(sale, 'cashier sells');
    assert.equal(sale.data.changeAmount, '5000.00');
    assert.equal((await api('POST', '/pos/orders', { token: ctx.staff, body: { idempotencyKey: randomUUID(), sessionId: own.data.id, lines: [{ productId: service.id, quantity: 1, discountPercent: 5 }], payments: [{ paymentMethodId: jktCash, amount: 5000 }] } })).status, 400, 'register with 0% cap rejects discounts');
    assert.equal((await api('POST', `/pos/orders/${sale.data.id}/refunds`, { token: ctx.staff, body: { idempotencyKey: randomUUID(), paymentMethodId: jktCash, sessionId: own.data.id, reason: 'Tidak jadi', confirmed: true, lines: [{ orderLineId: sale.data.lines[0].id, quantity: 1, restock: false }] } })).status, 403);
    assert.equal((await api('GET', '/pos/reports/summary', { token: ctx.staff })).status, 403);
    assert.equal((await api('PUT', `/pos/registers/${reg.data.id}`, { token: ctx.staff, body: { code: `J${TAG}`, name: 'x', warehouseId: wh.data.id, stockLocationId: wh.data.stockLocationId, cashJournalId: journals.find((j) => j.code === 'CSH').id, maxDiscountPercent: 100 } })).status, 403);
    const close = await api('POST', `/pos/sessions/${own.data.id}/close`, { token: ctx.staff, body: { version: own.data.version, countedCash: 25000 } });
    ok(close, 'cashier closes own session with exact cash');
    assert.equal(close.data.expectedCash, '25000.00');
  });

  await t.test('19. Disabled module blocks POS endpoints; dependencies are enforced', async () => {
    const dep = await api('POST', '/modules/inventory/disable', A());
    assert.equal(dep.status, 400, 'Inventory cannot be disabled while POS depends on it');
    const mods = moduleToggler((method, path) => api(method, path, A()));
    try {
      ok(await mods.disableWithDependents('pos'), 'disable POS (Retail and Restaurant first, when installed)');
      assert.equal((await api('GET', '/pos/overview', A())).status, 403);
      assert.equal((await api('POST', '/pos/orders', { ...A(), body: { idempotencyKey: randomUUID(), sessionId: ctx.session3, lines: [{ productId: ctx.jasa, quantity: 1 }], payments: [cash(2000)] } })).status, 403);
    } finally {
      await mods.restore();
    }
    ok(await api('GET', '/pos/overview', A()), 'restored');
  });

  await t.test('20. Recovery after a lost response: query by idempotency key', async () => {
    const found = await api('GET', `/pos/orders/by-key/${ctx.saleKey}`, A());
    ok(found, 'by key');
    assert.equal(found.data.id, ctx.sale.id);
    assert.equal((await api('GET', `/pos/orders/by-key/${randomUUID()}`, A())).status, 404, 'unknown key: safe to retry');
    assert.equal((await api('GET', `/pos/orders/by-key/${ctx.saleKey}`, { token: ctx.adminJkt })).status, 404, 'keys are company scoped');
  });

  await t.test('21. Reporting aggregates equal independently summed rows', async () => {
    const report = await api('GET', `/pos/reports/summary?registerId=${ctx.register}`, A());
    ok(report, 'report');
    const today = report.data.dateTo;
    const from = new Date(`${report.data.dateFrom}T00:00:00+07:00`);
    const to = new Date(new Date(`${today}T00:00:00+07:00`).getTime() + 864e5);
    const orders = await prisma.posOrder.findMany({ where: { registerId: ctx.register, status: { in: ['COMPLETED', 'PARTIALLY_REFUNDED', 'REFUNDED'] }, completedAt: { gte: from, lt: to } }, include: { payments: true } });
    const refunds = await prisma.posRefund.findMany({ where: { order: { registerId: ctx.register }, createdAt: { gte: from, lt: to } } });
    const total = (rows, f) => rows.reduce((s, r) => s + cents(r[f]), 0);
    assert.equal(report.data.totals.orderCount, orders.length);
    assert.equal(cents(report.data.totals.grossSales), total(orders, 'subtotal'));
    assert.equal(cents(report.data.totals.discounts), total(orders, 'discountTotal'));
    assert.equal(cents(report.data.totals.netSales), total(orders, 'totalAmount'));
    assert.equal(cents(report.data.totals.refunds), total(refunds, 'amount'));
    assert.equal(cents(report.data.totals.netAfterRefunds), total(orders, 'totalAmount') - total(refunds, 'amount'));
    const verified = orders.flatMap((o) => o.payments).filter((p) => p.verificationStatus === 'VERIFIED');
    assert.equal(report.data.byPaymentMethod.reduce((s, m) => s + cents(m.amount), 0), total(verified, 'amount'), 'payments by method sum to net sales');
    assert.equal(report.data.byDay.reduce((s, d) => s + cents(d.netSales), 0), total(orders, 'totalAmount'));
    const kopi = report.data.byProduct.find((p) => p.productId === ctx.kopi);
    assert.ok(kopi && Number(kopi.refundedQuantity) === 2, 'refunded quantity per product');
    assert.ok(report.data.sessions.some((s) => s.sessionId === ctx.session && s.cashDifference === '-500.00'), 'session differences listed');
    assert.equal(report.data.timezone, 'Asia/Jakarta');
  });

  await t.test('22. Smart Button counts, receipt PDF, audit trail, ledger integrity', async () => {
    const product = await api('GET', `/pos/integrations/products/${ctx.kopi}`, A());
    assert.equal(product.data.count, await prisma.posOrder.count({ where: { status: { not: 'CANCELLED' }, lines: { some: { productId: ctx.kopi } } } }));
    const contact = await api('GET', `/pos/integrations/contacts/${ctx.customer}`, A());
    assert.equal(contact.data.count, 1);
    assert.equal((await api('GET', `/pos/integrations/contacts/${ctx.customer}`, { token: ctx.adminJkt })).data.count, 0, 'scoped to the company');
    const pdf = await fetch(`${BASE_URL}/pos/orders/${ctx.sale.id}/pdf`, { headers: { Authorization: `Bearer ${ctx.admin}` } });
    assert.equal(pdf.status, 200);
    assert.equal(pdf.headers.get('content-type'), 'application/pdf');
    assert.equal((await fetch(`${BASE_URL}/pos/orders/${ctx.sale.id}/pdf`, { headers: { Authorization: `Bearer ${ctx.adminJkt}` } })).status, 404);

    const actions = (await prisma.auditLog.findMany({ where: { tenantId: ctx.tenantId, action: { startsWith: 'pos.' }, timestamp: { gte: new Date(Date.now() - 3600e3) } }, select: { action: true } })).map((a) => a.action);
    for (const a of ['pos.register.created', 'pos.session.opened', 'pos.order.completed', 'pos.order.awaiting_verification', 'pos.order.refunded', 'pos.order.cancelled', 'pos.session.closing_started', 'pos.session.closed']) {
      assert.ok(actions.includes(a), `audit ${a}`);
    }
    const entries = await prisma.journalEntry.findMany({ where: { sourceKey: { startsWith: 'pos:' } }, include: { lines: true } });
    for (const e of entries) {
      assert.equal(e.lines.reduce((s, l) => s + cents(l.debit) - cents(l.credit), 0), 0, `${e.entryNumber} balanced`);
    }
    const completed = await prisma.posOrder.findMany({ where: { companyId: ctx.hqId, status: { in: ['COMPLETED', 'PARTIALLY_REFUNDED', 'REFUNDED'] }, registerId: { in: [ctx.register, ctx.register2] } } });
    for (const o of completed) assert.equal(entries.filter((e) => e.sourceKey === `pos:order:${o.id}`).length, 1, 'exactly one revenue entry per completed order');
    const drafts = await prisma.posOrder.findMany({ where: { registerId: { in: [ctx.register, ctx.register2] }, status: { in: ['DRAFT', 'CANCELLED'] } } });
    for (const o of drafts) assert.equal(o.journalEntryId, null, 'no ledger effect for drafts/cancelled');
  });
});
