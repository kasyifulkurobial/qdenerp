// Inventory parity round 3 (Odoo 19 stock / stock_account): quantities rounded to the unit, Validate fills the done quantity from the
// reservation, a backorder keeps its reservation, putaway rules, revaluation when the standard price or the costing method changes,
// cost data hidden from users who may only read, and lots on POS sales.
//
//   DATABASE_URL=...nusa_erp_test API_URL=http://127.0.0.1:4100/api/v1 node --test test/inventory-costs-putaway.e2e.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, pbkdf2Sync, randomBytes } from 'node:crypto';
import { PrismaClient } from '@prisma/client';

const BASE_URL = process.env.API_URL || 'http://127.0.0.1:4100/api/v1';
if (!/_test\b|_test\?/.test(process.env.DATABASE_URL || '')) {
  throw new Error('inventory-costs-putaway.e2e.mjs refuses to run: DATABASE_URL must point to an isolated *_test database.');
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
const hashPassword = (password) => {
  const salt = randomBytes(16).toString('hex');
  return `${salt}:${pbkdf2Sync(password, salt, 100_000, 64, 'sha512').toString('hex')}`;
};

test('Inventory costs, putaway, rounding and POS lots', async (t) => {
  const ctx = { products: [], contacts: [], ops: [], uoms: [], categories: [], rules: [] };
  const A = () => ({ token: ctx.admin });

  t.after(async () => {
    const step = async (fn) => { try { await fn(); } catch (e) { console.warn('Cleanup:', String(e.message).split('\n').pop()); } };
    await step(() => prisma.putawayRule.deleteMany({ where: { companyId: ctx.hq, OR: [{ id: { in: ctx.rules } }, { locationInId: ctx.parent }] } }));
    await step(async () => {
      const registers = await prisma.posRegister.findMany({ where: { warehouseId: ctx.wh }, select: { id: true } });
      const rid = registers.map((r) => r.id);
      const orders = await prisma.posOrder.findMany({ where: { registerId: { in: rid } }, select: { id: true } });
      const oid = orders.map((o) => o.id);
      await prisma.posRefundLine.deleteMany({ where: { refund: { orderId: { in: oid } } } });
      await prisma.posRefund.deleteMany({ where: { orderId: { in: oid } } });
      await prisma.posPayment.deleteMany({ where: { orderId: { in: oid } } });
      await prisma.posOrderLine.deleteMany({ where: { orderId: { in: oid } } });
      await prisma.posOrder.deleteMany({ where: { id: { in: oid } } });
      await prisma.posSession.deleteMany({ where: { registerId: { in: rid } } });
      await prisma.posRegister.deleteMany({ where: { id: { in: rid } } });
    });
    await step(async () => {
      const lines = await prisma.stockOperationLine.findMany({ where: { productId: { in: ctx.products } }, select: { operationId: true } });
      const opIds = Array.from(new Set([...lines.map((l) => l.operationId), ...ctx.ops]));
      const ops = await prisma.stockOperation.findMany({ where: { id: { in: opIds } }, select: { id: true, journalEntryId: true } });
      await prisma.scrapOrder.deleteMany({ where: { productId: { in: ctx.products } } });
      await prisma.stockReservation.deleteMany({ where: { productId: { in: ctx.products } } });
      await prisma.stockValuationLayer.deleteMany({ where: { productId: { in: ctx.products } } });
      await prisma.stockMovement.deleteMany({ where: { productId: { in: ctx.products } } });
      await prisma.stockOperationLine.deleteMany({ where: { operationId: { in: opIds } } });
      await prisma.stockOperation.updateMany({ where: { id: { in: opIds } }, data: { journalEntryId: null, backorderOfId: null, chainedPredecessorId: null, returnOfId: null } });
      await prisma.stockOperation.deleteMany({ where: { id: { in: opIds } } });
      const reval = await prisma.stockRevaluation.findMany({ where: { productId: { in: ctx.products } }, select: { journalEntryId: true } });
      const entries = [...ops.map((o) => o.journalEntryId), ...reval.map((r) => r.journalEntryId)].filter(Boolean);
      await prisma.stockRevaluation.deleteMany({ where: { productId: { in: ctx.products } } });
      await prisma.journalEntryLine.deleteMany({ where: { entryId: { in: entries } } });
      await prisma.journalEntry.deleteMany({ where: { id: { in: entries } } });
      await prisma.lotSerial.deleteMany({ where: { productId: { in: ctx.products } } });
      await prisma.product.deleteMany({ where: { id: { in: ctx.products } } });
    });
    await step(() => prisma.uom.deleteMany({ where: { id: { in: ctx.uoms } } }));
    await step(async () => {
      await prisma.stockLocation.updateMany({ where: { warehouseId: ctx.wh }, data: { storageCategoryId: null } });
      await prisma.storageCapacity.deleteMany({ where: { storageCategoryId: { in: ctx.storage ?? [] } } });
      await prisma.storageCategory.deleteMany({ where: { id: { in: ctx.storage ?? [] } } });
    });
    await step(() => prisma.productCategory.deleteMany({ where: { id: { in: ctx.categories } } }));
    await step(() => prisma.contact.deleteMany({ where: { id: { in: ctx.contacts } } }));
    await step(async () => {
      if (ctx.reader) {
        await prisma.membershipRole.deleteMany({ where: { membership: { userId: ctx.reader.userId } } });
        await prisma.membership.deleteMany({ where: { userId: ctx.reader.userId } });
        await prisma.user.deleteMany({ where: { id: ctx.reader.userId } });
        await prisma.rolePermission.deleteMany({ where: { roleId: ctx.reader.roleId } });
        await prisma.role.deleteMany({ where: { id: ctx.reader.roleId } });
      }
    });
    await prisma.$disconnect();
  });

  const op = async (id, token = ctx.admin) => (await api('GET', `/inventory/operations/${id}`, { token })).data;
  const make = async (type, lines, extra = {}) => {
    const r = await api('POST', '/inventory/operations', { ...A(), body: { type, warehouseId: ctx.wh, lines: lines.map((l) => ({ uomId: ctx.pcs, ...l })), ...extra } });
    ok(r, `create ${type}`);
    ctx.ops.push(r.data.id);
    return r.data;
  };
  const validate = async (id, body = {}) => api('POST', `/inventory/operations/${id}/validate`, { ...A(), body: { version: (await op(id)).version, ...body } });
  const ready = async (id) => api('POST', `/inventory/operations/${id}/ready`, { ...A(), body: { version: (await op(id)).version } });
  const receive = async (productId, quantity, locationId, line = {}) => {
    const r = await make('RECEIPT', [{ productId, plannedQuantity: quantity, ...line }], { destinationLocationId: locationId });
    ok(await validate(r.id, { lines: [{ lineId: (await op(r.id)).lines[0].id, doneQuantity: quantity, ...(line.lotNumber ? { lotNumber: line.lotNumber } : {}), ...(line.expirationDate ? { expirationDate: line.expirationDate } : {}) }] }), 'receive');
    return r.id;
  };
  const moves = async (opId) => (await prisma.stockMovement.findMany({ where: { operationId: opId }, orderBy: { operationLine: { sequence: 'asc' } } })).map((m) => ({ from: m.sourceLocationId, to: m.destinationLocationId, qty: Number(m.baseQuantity), lotId: m.lotId }));
  const reserved = async (opId) => (await prisma.stockReservation.findMany({ where: { operationLine: { operationId: opId }, status: 'ACTIVE' } })).reduce((s, r) => s + Number(r.baseQuantity), 0);
  const onHand = async (productId, locationId) => {
    const rows = await prisma.stockMovement.findMany({ where: { productId, OR: [{ destinationLocationId: locationId }, { sourceLocationId: locationId }] } });
    return rows.reduce((s, m) => s + (m.destinationLocationId === locationId ? Number(m.baseQuantity) : 0) - (m.sourceLocationId === locationId ? Number(m.baseQuantity) : 0), 0);
  };

  await t.test('0. Setup', async () => {
    const login = (await api('POST', '/auth/login', { body: { email: 'admin@nusa.erp', password: 'Admin123!' } })).data;
    ctx.admin = login.token;
    ctx.tenantId = login.session.tenant.id;
    ctx.hq = login.session.activeCompany.id;
    for (const moduleId of ['products', 'inventory', 'invoicing', 'accounting', 'pos']) {
      await prisma.moduleInstallation.upsert({ where: { tenantId_moduleId: { tenantId: ctx.tenantId, moduleId } }, create: { tenantId: ctx.tenantId, moduleId, status: 'INSTALLED', installedVersion: '1.0.0' }, update: { status: 'INSTALLED' } });
    }
    const pcs = await prisma.uom.findFirstOrThrow({ where: { tenantId: ctx.tenantId, symbol: 'pcs' } });
    ctx.pcs = pcs.id;
    const whole = await prisma.uom.create({ data: { tenantId: ctx.tenantId, categoryId: pcs.categoryId, name: `Lusin ${TAG}`, symbol: `ls${TAG}`.slice(0, 8), conversionFactor: 12, roundingPrecision: 1, isBaseUnit: false } });
    ctx.whole = whole.id;
    ctx.uoms.push(whole.id);
    const mkCategory = async (name, extra = {}) => {
      const c = await prisma.productCategory.create({ data: { tenantId: ctx.tenantId, companyId: ctx.hq, name: `${name} ${TAG}`, ...extra } });
      ctx.categories.push(c.id);
      return c.id;
    };
    ctx.catPlain = await mkCategory('Kategori Putaway');
    ctx.catStd = await mkCategory('Kategori Standard', { costingMethod: 'STANDARD' });
    const mk = async (suffix, extra = {}) => {
      const p = await prisma.product.create({ data: { tenantId: ctx.tenantId, companyId: ctx.hq, name: `Barang Biaya ${suffix} ${TAG}`, internalReference: `CPW-${TAG}-${suffix}`, productType: 'GOODS', baseUomId: ctx.pcs, salePrice: 2000, purchasePrice: 1000, ...extra } });
      ctx.products.push(p.id);
      return p.id;
    };
    ctx.plain = await mk('P');
    ctx.pAny = await mk('A');
    ctx.pCat = await mk('C', { categoryId: ctx.catPlain });
    ctx.pProd = await mk('R', { categoryId: ctx.catPlain });
    ctx.std = await mk('S', { categoryId: ctx.catStd, purchasePrice: 1000 });
    ctx.lotted = await mk('L', { trackingMethod: 'LOT', useExpirationDate: true, expirationTimeDays: 365, salePrice: 1000 });
    const wh = await api('POST', '/inventory/warehouses', { ...A(), body: { name: `Gudang Biaya ${TAG}`, code: `C${TAG}`.slice(0, 6), receptionSteps: 'one_step', deliverySteps: 'ship_only' } });
    ok(wh, 'warehouse');
    ctx.wh = wh.data.id;
    ctx.parent = (await prisma.warehouse.findUniqueOrThrow({ where: { id: ctx.wh } })).stockLocationId;
    for (const code of ['A', 'B']) {
      const loc = await api('POST', '/inventory/locations', { ...A(), body: { name: `Rak ${code} ${TAG}`, code: `${code}${TAG}-C`, type: 'INTERNAL', warehouseId: ctx.wh, parentId: ctx.parent } });
      ok(loc, `sub-location ${code}`);
      ctx[`loc${code}`] = loc.data.id;
    }
    // A user who can only read the inventory
    const permission = await prisma.permission.findFirstOrThrow({ where: { tenantId: ctx.tenantId, code: 'inventory.read' } });
    const role = await prisma.role.create({ data: { tenantId: ctx.tenantId, code: `iread${TAG.toLowerCase()}`, name: `Inventory read ${TAG}` } });
    await prisma.rolePermission.create({ data: { roleId: role.id, permissionId: permission.id } });
    const user = await prisma.user.create({ data: { tenantId: ctx.tenantId, email: `baca${TAG.toLowerCase()}@contoh.test`, fullName: `Pembaca Stok ${TAG}`, passwordHash: hashPassword('Baca123!'), isActive: true } });
    const membership = await prisma.membership.create({ data: { tenantId: ctx.tenantId, userId: user.id, companyId: ctx.hq, isActive: true } });
    await prisma.membershipRole.create({ data: { membershipId: membership.id, roleId: role.id } });
    ctx.reader = { userId: user.id, roleId: role.id, email: user.email };
  });

  await t.test('1. Quantities are kept to the precision of the unit', async () => {
    const r = await make('RECEIPT', [{ productId: ctx.plain, plannedQuantity: 2.4, uomId: ctx.whole }], { destinationLocationId: ctx.parent });
    assert.equal(Number(r.lines[0].plannedQuantity), 2, '2.4 dozen is 2 whole dozen');
    const tiny = await api('POST', '/inventory/operations', { ...A(), body: { type: 'RECEIPT', warehouseId: ctx.wh, destinationLocationId: ctx.parent, lines: [{ productId: ctx.plain, uomId: ctx.whole, plannedQuantity: 0.4 }] } });
    assert.equal(tiny.status, 400, '0.4 dozen is less than the unit can count');
    assert.match(JSON.stringify(tiny.data), /can count/);
    // what is typed when validating is rounded the same way, and the base quantity follows
    ok(await validate(r.id, { lines: [{ lineId: r.lines[0].id, doneQuantity: 2.6 }] }), 'validate 2.6 dozen');
    assert.deepEqual((await moves(r.id)).map((m) => m.qty), [36], '3 dozen = 36 pieces');
  });

  await t.test('2. Validate fills the done quantity: the reservation of a delivery, the plan of a receipt', async () => {
    const incoming = await make('RECEIPT', [{ productId: ctx.plain, plannedQuantity: 10 }], { destinationLocationId: ctx.parent });
    ok(await validate(incoming.id), 'a receipt validated without typing anything receives what was planned');
    assert.deepEqual((await moves(incoming.id)).map((m) => m.qty), [10]);

    const delivery = await make('DELIVERY', [{ productId: ctx.plain, plannedQuantity: 6 }]);
    assert.equal((await ready(delivery.id)).data.status, 'READY');
    ok(await validate(delivery.id), 'a delivery validated without typing anything delivers what is reserved');
    assert.equal((await moves(delivery.id)).reduce((s, m) => s + m.qty, 0), 6);
    assert.equal((await op(delivery.id)).status, 'DONE');

    // what is on hand now is 36 + 10 - 6 = 40: draw it down to 4 and ask for 6, so only 4 can be reserved
    const drain = await make('DELIVERY', [{ productId: ctx.plain, plannedQuantity: 36 }]);
    ok(await validate(drain.id), 'drain');
    const partial = await make('DELIVERY', [{ productId: ctx.plain, plannedQuantity: 6 }]);
    ok(await ready(partial.id), 'check availability');
    assert.equal(await reserved(partial.id), 4);
    const r = await validate(partial.id);
    ok(r, 'validate the part that is reserved');
    assert.equal((await moves(partial.id)).reduce((s, m) => s + m.qty, 0), 4, 'only the reserved 4 leaves');
    assert.ok((await op(partial.id)).backorders.length === 1, 'the rest is a backorder');
    // the backorder cannot be reserved (nothing left), and a delivery that holds nothing cannot be validated on its own
    const empty = (await op(partial.id)).backorders[0];
    assert.equal((await validate(empty.id)).status, 400, 'nothing reserved and nothing typed');
    ok(await api('POST', `/inventory/operations/${empty.id}/cancel`, { ...A(), body: { version: (await op(empty.id)).version, reason: 'test' } }), 'cancel the backorder');
  });

  await t.test('3. A backorder keeps the reservation of what was not delivered', async () => {
    await receive(ctx.plain, 10, ctx.parent);
    const delivery = await make('DELIVERY', [{ productId: ctx.plain, plannedQuantity: 6 }]);
    ok(await ready(delivery.id), 'reserve all 6');
    assert.equal(await reserved(delivery.id), 6);
    const line = (await op(delivery.id)).lines[0];
    ok(await validate(delivery.id, { lines: [{ lineId: line.id, doneQuantity: 4 }] }), 'deliver 4 of the 6');
    const backorder = (await op(delivery.id)).backorders[0];
    const detail = await op(backorder.id);
    assert.equal(Number(detail.lines[0].plannedQuantity), 2);
    assert.equal(detail.status, 'READY', 'the backorder is ready: its 2 stayed reserved');
    assert.equal(await reserved(backorder.id), 2);
    // nobody else can take them
    const other = await make('DELIVERY', [{ productId: ctx.plain, plannedQuantity: 5 }]);
    ok(await ready(other.id), 'other check');
    assert.equal(await reserved(other.id), 4, 'of the 6 left on hand, 2 are the backorder\'s');
    ok(await api('POST', `/inventory/operations/${other.id}/cancel`, { ...A(), body: { version: (await op(other.id)).version, reason: 'test' } }), 'cancel');
    ok(await validate(backorder.id), 'the backorder goes out without typing');
  });

  await t.test('4. Putaway rules: the goods are stored where the most specific rule says', async () => {
    const rule = (body) => api('POST', '/inventory/putaway-rules', { ...A(), body });
    assert.equal((await rule({ locationInId: ctx.locA, locationOutId: ctx.locB })).status, 400, 'a rule cannot send the goods out of the location they arrive at');
    assert.equal((await rule({ locationInId: ctx.parent, locationOutId: ctx.parent })).status, 400, 'nor to the same location');
    const any = await rule({ locationInId: ctx.parent, locationOutId: ctx.locB, sequence: 50 });
    ok(any, 'rule for any product');
    const byCategory = await rule({ locationInId: ctx.parent, locationOutId: ctx.locA, categoryId: ctx.catPlain, sequence: 40 });
    ok(byCategory, 'rule for a category');
    const byProduct = await rule({ locationInId: ctx.parent, locationOutId: ctx.locB, productId: ctx.pProd, sequence: 30 });
    ok(byProduct, 'rule for a product');
    ctx.rules.push(any.data.id, byCategory.data.id, byProduct.data.id);
    assert.equal(byProduct.data.locationOutCode.endsWith('-C'), true);
    const listed = await api('GET', `/inventory/putaway-rules?locationInId=${ctx.parent}`, A());
    ok(listed, 'list');
    assert.equal(listed.data.items.length, 3);
    assert.equal((await api('POST', '/inventory/putaway-rules', { token: ctx.admin, body: { locationInId: 'x', locationOutId: 'y' } })).status, 400);

    const receipt = await make('RECEIPT', [{ productId: ctx.pAny, plannedQuantity: 3 }, { productId: ctx.pCat, plannedQuantity: 4 }, { productId: ctx.pProd, plannedQuantity: 5 }], { destinationLocationId: ctx.parent });
    ok(await validate(receipt.id), 'validate the receipt');
    assert.equal(await onHand(ctx.pAny, ctx.locB), 3, 'no product, no category: the rule for any product');
    assert.equal(await onHand(ctx.pCat, ctx.locA), 4, 'the category rule');
    assert.equal(await onHand(ctx.pProd, ctx.locB), 5, 'the product rule beats the category rule');
    assert.equal(await onHand(ctx.pAny, ctx.parent), 0, 'nothing stays at the location they arrived at');
    const lines = (await op(receipt.id)).lines;
    assert.deepEqual(lines.map((l) => l.destinationLocationId), [ctx.locB, ctx.locA, ctx.locB]);

    // the rules are not for a delivery, and an inactive one is ignored
    ok(await api('PUT', `/inventory/putaway-rules/${byCategory.data.id}`, { ...A(), body: { isActive: false } }), 'deactivate the category rule');
    const second = await make('RECEIPT', [{ productId: ctx.pCat, plannedQuantity: 2 }], { destinationLocationId: ctx.parent });
    ok(await validate(second.id), 'validate');
    assert.equal(await onHand(ctx.pCat, ctx.locB), 2, 'without the category rule it falls to the rule for any product');
    ok(await api('DELETE', `/inventory/putaway-rules/${any.data.id}`, A()), 'delete');
    ok(await api('DELETE', `/inventory/putaway-rules/${byProduct.data.id}`, A()), 'delete');
    ok(await api('DELETE', `/inventory/putaway-rules/${byCategory.data.id}`, A()), 'delete');
    const third = await make('RECEIPT', [{ productId: ctx.pCat, plannedQuantity: 1 }], { destinationLocationId: ctx.parent });
    ok(await validate(third.id), 'validate');
    assert.equal(await onHand(ctx.pCat, ctx.parent), 1, 'no rule: it stays where the receipt sends it');
  });

  await t.test('5. A new standard price or costing method revalues the stock on hand', async () => {
    await receive(ctx.std, 10, ctx.parent);
    const revaluations = async () => (await api('GET', `/inventory/valuation/revaluations?productId=${ctx.std}`, A())).data.items;
    const book = async () => {
      const [layers, rev] = await Promise.all([prisma.stockValuationLayer.aggregate({ where: { productId: ctx.std }, _sum: { totalValue: true } }), prisma.stockRevaluation.aggregate({ where: { productId: ctx.std }, _sum: { difference: true } })]);
      return Number(layers._sum.totalValue ?? 0) + Number(rev._sum.difference ?? 0);
    };
    assert.equal(await book(), 10000);
    assert.equal((await revaluations()).length, 0);

    // standard price up: the stock is worth more and the books follow (Dr Inventory / Cr Revaluation)
    ok(await api('PATCH', `/products/${ctx.std}`, { ...A(), body: { purchasePrice: 1500 } }), 'new standard price');
    let list = await revaluations();
    assert.equal(list.length, 1);
    assert.equal(list[0].trigger, 'STANDARD_PRICE');
    assert.equal(list[0].difference, '5000.00');
    assert.equal(list[0].quantity, '10');
    assert.ok(list[0].journalEntryNumber, 'a journal entry was posted');
    const entry = await prisma.journalEntryLine.findMany({ where: { entryId: list[0].journalEntryId }, include: { account: true } });
    assert.equal(entry.reduce((s, l) => s + Number(l.debit), 0), 5000);
    assert.equal(entry.find((l) => Number(l.debit) > 0).account.code, '1200', 'debit: inventory');
    assert.equal(entry.find((l) => Number(l.credit) > 0).account.code, '5310', 'credit: revaluation');
    assert.equal(await book(), 15000, 'the books carry the stock at the new price');
    const report = (await api('GET', `/inventory/valuation?search=${encodeURIComponent('Barang Biaya S ' + TAG)}`, A())).data.items[0];
    assert.equal(report.totalValue, '15000.00', 'and the valuation report agrees');

    // a price change that does not change the value posts nothing, and a lower price revalues down
    ok(await api('PATCH', `/products/${ctx.std}`, { ...A(), body: { name: `Barang Biaya S ${TAG}` } }), 'rename');
    assert.equal((await revaluations()).length, 1);
    ok(await api('PATCH', `/products/${ctx.std}`, { ...A(), body: { purchasePrice: 1200 } }), 'lower price');
    list = await revaluations();
    assert.equal(list[0].difference, '-3000.00');
    assert.equal(await book(), 12000);

    // costing method of the category: average cost carries on from what the stock is worth, no entry
    ok(await api('PATCH', `/product-categories/${ctx.catStd}`, { ...A(), body: { costingMethod: 'AVCO' } }), 'to average cost');
    assert.equal((await revaluations()).length, 2, 'average cost posts nothing');
    assert.equal(Number((await prisma.product.findUniqueOrThrow({ where: { id: ctx.std } })).averageCost), 1200, 'the average cost is what the stock is worth per unit');
    // FIFO values the stock at its layers (10 at 1000): the books follow
    ok(await api('PATCH', `/product-categories/${ctx.catStd}`, { ...A(), body: { costingMethod: 'FIFO' } }), 'to FIFO');
    list = await revaluations();
    assert.equal(list.length, 3);
    assert.equal(list[0].trigger, 'COSTING_METHOD');
    assert.equal(list[0].difference, '-2000.00');
    assert.equal(await book(), 10000, 'the books carry the FIFO layers');
    // and back to standard cost at 1200
    ok(await api('PATCH', `/product-categories/${ctx.catStd}`, { ...A(), body: { costingMethod: 'STANDARD' } }), 'to standard');
    assert.equal(await book(), 12000);
    assert.equal((await revaluations()).length, 4);
    // a product without stock is left alone
    const empty = await prisma.product.create({ data: { tenantId: ctx.tenantId, companyId: ctx.hq, name: `Barang Kosong ${TAG}`, productType: 'GOODS', baseUomId: ctx.pcs, categoryId: ctx.catStd, purchasePrice: 10 } });
    ctx.products.push(empty.id);
    ok(await api('PATCH', `/products/${empty.id}`, { ...A(), body: { purchasePrice: 20 } }), 'price of a product without stock');
    assert.equal((await api('GET', `/inventory/valuation/revaluations?productId=${empty.id}`, A())).data.items.length, 0);
  });

  await t.test('6. A user who can only read the inventory sees no costs', async () => {
    const receiptId = ctx.ops.find(Boolean);
    const costOp = (await prisma.stockOperation.findFirstOrThrow({ where: { lines: { some: { productId: ctx.std } }, type: 'RECEIPT' } })).id;
    const login = await api('POST', '/auth/login', { body: { email: ctx.reader.email, password: 'Baca123!' } });
    ok(login, 'login of the reader');
    const reader = { token: login.data.token };
    const asAdmin = await op(costOp);
    assert.ok(asAdmin.lines[0].unitCost !== null && asAdmin.totalValuation !== null, 'a manager sees the cost');
    assert.equal(asAdmin.totalValuation, '10000.00');
    const asReader = (await api('GET', `/inventory/operations/${costOp}`, reader)).data;
    assert.equal(asReader.documentNumber, asAdmin.documentNumber, 'the reader still sees the document');
    assert.equal(asReader.lines[0].doneQuantity, asAdmin.lines[0].doneQuantity, 'and its quantities');
    assert.equal(asReader.lines[0].unitCost, null);
    assert.equal(asReader.lines[0].totalValue, null);
    assert.equal(asReader.totalValuation, null);
    const movements = (await api('GET', `/inventory/movements?productId=${ctx.std}`, reader)).data.items;
    assert.ok(movements.length > 0);
    assert.ok(movements.every((m) => m.unitCost === null && m.totalValue === null), 'the movement list has no costs either');
    const managerMovements = (await api('GET', `/inventory/movements?productId=${ctx.std}`, A())).data.items;
    assert.ok(managerMovements.some((m) => m.totalValue !== null && m.totalValue !== undefined));
    assert.equal((await api('GET', '/inventory/valuation', reader)).status, 403, 'the valuation is for those who read the reports');
    assert.equal((await api('GET', '/inventory/valuation/revaluations', reader)).status, 403);
    void receiptId;
  });

  await t.test('7. POS: a tracked product is sold from its lots, the cashier may choose one, a return goes back into them', async () => {
    const soon = new Date(Date.now() + 30 * DAY).toISOString().slice(0, 10);
    const later = new Date(Date.now() + 90 * DAY).toISOString().slice(0, 10);
    await receive(ctx.lotted, 5, ctx.parent, { lotNumber: `LATE-${TAG}`, expirationDate: later });
    await receive(ctx.lotted, 3, ctx.parent, { lotNumber: `EARLY-${TAG}`, expirationDate: soon });
    const early = await prisma.lotSerial.findFirstOrThrow({ where: { productId: ctx.lotted, lotNumber: `EARLY-${TAG}` } });
    const late = await prisma.lotSerial.findFirstOrThrow({ where: { productId: ctx.lotted, lotNumber: `LATE-${TAG}` } });

    const journals = (await api('GET', '/accounting/journals', A())).data;
    const cashJournal = journals.find((j) => j.code === 'CSH');
    const register = await api('POST', '/pos/registers', { ...A(), body: { code: `Z${TAG}`, name: `Kasir Lot ${TAG}`, warehouseId: ctx.wh, stockLocationId: ctx.parent, cashJournalId: cashJournal.id, maxDiscountPercent: 10 } });
    ok(register, 'register');
    const session = await api('POST', '/pos/sessions', { ...A(), body: { registerId: register.data.id, openingCash: 0 } });
    ok(session, 'session');
    const cash = (await api('GET', '/pos/payment-methods', A())).data.find((m) => m.type === 'CASH' && m.isActive).id;
    const sell = (lines) => api('POST', '/pos/orders', { ...A(), body: { idempotencyKey: randomUUID(), sessionId: session.data.id, lines, payments: [{ paymentMethodId: cash, amount: 100000 }] } });

    const catalog = await api('GET', `/pos/registers/${register.data.id}/catalog?search=${encodeURIComponent('Barang Biaya L ' + TAG)}`, A());
    assert.equal(catalog.data.items[0].trackingMethod, 'LOT');
    const lots = (await api('GET', `/pos/registers/${register.data.id}/lots?productId=${ctx.lotted}`, A())).data;
    assert.deepEqual(lots.map((l) => [l.lotNumber, l.quantity]), [[`EARLY-${TAG}`, '3'], [`LATE-${TAG}`, '5']], 'the register offers the lots, earliest expiry first');

    const first = await sell([{ productId: ctx.lotted, quantity: 4 }]);
    ok(first, 'a sale without a lot');
    const firstOp = (await prisma.posOrder.findUniqueOrThrow({ where: { id: first.data.id } })).stockOperationId;
    assert.deepEqual((await moves(firstOp)).map((m) => [m.lotId, m.qty]), [[early.id, 3], [late.id, 1]], 'the earliest-expiring lots are sold first');

    const chosen = await sell([{ productId: ctx.lotted, quantity: 2, lotId: late.id }]);
    ok(chosen, 'a sale of a chosen lot');
    const chosenOp = (await prisma.posOrder.findUniqueOrThrow({ where: { id: chosen.data.id } })).stockOperationId;
    assert.deepEqual((await moves(chosenOp)).map((m) => [m.lotId, m.qty]), [[late.id, 2]]);
    const tooMuch = await sell([{ productId: ctx.lotted, quantity: 3, lotId: late.id }]);
    assert.equal(tooMuch.status, 400, 'the lot has 2 left');

    // the return goes back into the lots of the sale
    const order = (await api('GET', `/pos/orders/${first.data.id}`, A())).data;
    const refund = await api('POST', `/pos/orders/${first.data.id}/refunds`, { ...A(), body: { idempotencyKey: randomUUID(), paymentMethodId: cash, sessionId: session.data.id, reason: 'Pelanggan mengembalikan', confirmed: true, lines: [{ orderLineId: order.lines[0].id, quantity: 4, restock: true }] } });
    ok(refund, 'refund');
    const refundOp = (await prisma.posRefund.findFirstOrThrow({ where: { orderId: first.data.id } })).stockOperationId;
    assert.deepEqual((await moves(refundOp)).map((m) => [m.lotId, m.qty]), [[early.id, 3], [late.id, 1]], 'back into the lots it came from');
  });

  await t.test('8. Storage categories: a putaway rule skips a location that is full or holds another product', async () => {
    const locC = await api('POST', '/inventory/locations', { ...A(), body: { name: `Rak C ${TAG}`, code: `C${TAG}-S`, type: 'INTERNAL', warehouseId: ctx.wh, parentId: ctx.parent } });
    ok(locC, 'location C');
    ctx.locC = locC.data.id;
    const category = await api('POST', '/inventory/storage-categories', { ...A(), body: { name: `Rak kecil ${TAG}`, allowNewProduct: 'SAME', capacities: [{ productId: ctx.pAny, quantity: 5 }] } });
    ok(category, 'storage category');
    ctx.storage = [category.data.id];
    assert.equal(category.data.capacities.length, 1);
    assert.equal((await api('POST', '/inventory/storage-categories', { ...A(), body: { name: `Rak kecil ${TAG}` } })).status, 409, 'unique name');
    ok(await api('PUT', `/inventory/locations/${ctx.locC}`, { ...A(), body: { storageCategoryId: category.data.id } }), 'give the location the category');
    assert.equal((await api('GET', `/inventory/locations/${ctx.locC}`, A())).data.storageCategoryId, category.data.id);
    assert.equal((await api('DELETE', `/inventory/storage-categories/${category.data.id}`, A())).status, 400, 'a category in use cannot be deleted');
    const first = await api('POST', '/inventory/putaway-rules', { ...A(), body: { locationInId: ctx.parent, locationOutId: ctx.locC, sequence: 10 } });
    const second = await api('POST', '/inventory/putaway-rules', { ...A(), body: { locationInId: ctx.parent, locationOutId: ctx.locB, sequence: 20 } });
    ok(first, 'rule to C');
    ok(second, 'rule to B');
    ctx.rules.push(first.data.id, second.data.id);
    const stockC = async (productId) => onHand(productId, ctx.locC);

    const one = await make('RECEIPT', [{ productId: ctx.pAny, plannedQuantity: 4 }], { destinationLocationId: ctx.parent });
    ok(await validate(one.id), 'receive 4');
    assert.equal(await stockC(ctx.pAny), 4, 'it fits the capacity of 5');
    const two = await make('RECEIPT', [{ productId: ctx.pAny, plannedQuantity: 3 }], { destinationLocationId: ctx.parent });
    ok(await validate(two.id), 'receive 3');
    assert.equal(await stockC(ctx.pAny), 4, '4 + 3 is over 5: C is full');
    assert.equal((await op(two.id)).lines[0].destinationLocationId, ctx.locB, 'the next rule takes it');
    const other = await make('RECEIPT', [{ productId: ctx.pCat, plannedQuantity: 1 }], { destinationLocationId: ctx.parent });
    ok(await validate(other.id), 'another product');
    assert.equal(await stockC(ctx.pCat), 0, 'C only takes the product it holds');
    // two lines of one document count against the capacity together
    ok(await api('DELETE', `/inventory/putaway-rules/${first.data.id}`, A()), 'remove');
    ok(await api('PUT', `/inventory/putaway-rules/${second.data.id}`, { ...A(), body: { locationOutId: ctx.locC } }), 'rule to C only');
    const both = await make('RECEIPT', [{ productId: ctx.pAny, plannedQuantity: 1 }, { productId: ctx.pAny, plannedQuantity: 2 }], { destinationLocationId: ctx.parent });
    ok(await validate(both.id), 'receive 1 + 2');
    assert.deepEqual((await op(both.id)).lines.map((l) => l.destinationLocationId), [ctx.locC, null], '4 + 1 fits, the other 2 does not: it stays at the destination');
  });

  await t.test('9. POS: partial refunds take back the lots in order, less what earlier refunds returned', async () => {
    const register = await prisma.posRegister.findFirstOrThrow({ where: { code: `Z${TAG}` } });
    const session = await prisma.posSession.findFirstOrThrow({ where: { registerId: register.id, status: 'OPEN' } });
    const cash = (await api('GET', '/pos/payment-methods', A())).data.find((m) => m.type === 'CASH' && m.isActive).id;
    const early = await prisma.lotSerial.findFirstOrThrow({ where: { productId: ctx.lotted, lotNumber: `EARLY-${TAG}` } });
    const late = await prisma.lotSerial.findFirstOrThrow({ where: { productId: ctx.lotted, lotNumber: `LATE-${TAG}` } });
    const sale = await api('POST', '/pos/orders', { ...A(), body: { idempotencyKey: randomUUID(), sessionId: session.id, lines: [{ productId: ctx.lotted, quantity: 5 }], payments: [{ paymentMethodId: cash, amount: 100000 }] } });
    ok(sale, 'sale of 5');
    const saleOp = (await prisma.posOrder.findUniqueOrThrow({ where: { id: sale.data.id } })).stockOperationId;
    assert.deepEqual((await moves(saleOp)).map((m) => [m.lotId, m.qty]), [[early.id, 3], [late.id, 2]]);
    const order = (await api('GET', `/pos/orders/${sale.data.id}`, A())).data;
    const refund = async (quantity) => {
      const r = await api('POST', `/pos/orders/${sale.data.id}/refunds`, { ...A(), body: { idempotencyKey: randomUUID(), paymentMethodId: cash, sessionId: session.id, reason: 'Retur sebagian', confirmed: true, lines: [{ orderLineId: order.lines[0].id, quantity, restock: true }] } });
      ok(r, `refund ${quantity}`);
      const refunds = await prisma.posRefund.findMany({ where: { orderId: sale.data.id }, orderBy: { createdAt: 'desc' } });
      return moves(refunds[0].stockOperationId);
    };
    assert.deepEqual((await refund(1)).map((m) => [m.lotId, m.qty]), [[early.id, 1]]);
    assert.deepEqual((await refund(3)).map((m) => [m.lotId, m.qty]), [[early.id, 2], [late.id, 1]], 'the first lot only has 2 left to take back');
  });

  await t.test('10. A stock revaluation by hand sets what the stock is worth', async () => {
    const qty = (await Promise.all([ctx.parent, ctx.locA, ctx.locB, ctx.locC].map((l) => onHand(ctx.pAny, l)))).reduce((a, b) => a + b, 0);
    assert.ok(qty > 0);
    const book = async () => Number((await prisma.stockValuationLayer.aggregate({ where: { productId: ctx.pAny }, _sum: { totalValue: true } }))._sum.totalValue ?? 0) + Number((await prisma.stockRevaluation.aggregate({ where: { productId: ctx.pAny }, _sum: { difference: true } }))._sum.difference ?? 0);
    const before = await book();
    const login = await api('POST', '/auth/login', { body: { email: ctx.reader.email, password: 'Baca123!' } });
    assert.equal((await api('POST', '/inventory/valuation/revaluations', { token: login.data.token, body: { productId: ctx.pAny, newValue: before + 100, reason: 'Tanpa izin' } })).status, 403);
    const r = await api('POST', '/inventory/valuation/revaluations', { ...A(), body: { productId: ctx.pAny, newValue: before + 2500, reason: 'Nilai pasar naik' } });
    ok(r, 'revalue');
    assert.equal(r.data.trigger, 'MANUAL');
    assert.equal(r.data.difference, '2500.00');
    assert.ok(r.data.journalEntryNumber);
    assert.equal(await book(), before + 2500);
    assert.equal(Number((await prisma.product.findUniqueOrThrow({ where: { id: ctx.pAny } })).averageCost), Math.round(((before + 2500) / qty) * 100) / 100, 'the average cost follows');
    assert.equal((await api('POST', '/inventory/valuation/revaluations', { ...A(), body: { productId: ctx.pAny, newValue: before + 2500, reason: 'Sama saja' } })).status, 400, 'already that value');
    assert.equal((await api('POST', '/inventory/valuation/revaluations', { ...A(), body: { productId: ctx.std, newValue: 100, reason: 'Standard cost' } })).status, 400, 'a standard-cost product changes its standard price');
    const bare = await prisma.product.create({ data: { tenantId: ctx.tenantId, companyId: ctx.hq, name: `Barang Tanpa Stok ${TAG}`, productType: 'GOODS', baseUomId: ctx.pcs } });
    ctx.products.push(bare.id);
    assert.equal((await api('POST', '/inventory/valuation/revaluations', { ...A(), body: { productId: bare.id, newValue: 100, reason: 'Tanpa stok' } })).status, 400, 'no stock');
  });

  // Security audit run-3: I1 (a split return line keeps its share), I2 (a return cannot be returned again), I3 (scrap and lot reservations)
  const mk = async (suffix, extra = {}) => {
    const p = await prisma.product.create({ data: { tenantId: ctx.tenantId, companyId: ctx.hq, name: `Barang Audit ${suffix} ${TAG}`, internalReference: `CPW-${TAG}-${suffix}`, productType: 'GOODS', baseUomId: ctx.pcs, salePrice: 2000, purchasePrice: 1000, ...extra } });
    ctx.products.push(p.id);
    return p.id;
  };
  const ret = (sourceId, lineId, quantity) => api('POST', `/inventory/operations/${sourceId}/return`, { ...A(), body: { lines: [{ lineId, quantity }] } });

  await t.test('I1. A return whose stock sits in several locations moves exactly what is returned', async () => {
    const p = await mk('I1');
    const r1 = await receive(p, 10, ctx.parent);
    await receive(p, 6, ctx.parent);
    // 16 on hand: 12 go to rack A, 4 stay at the warehouse location
    const move = await make('INTERNAL_TRANSFER', [{ productId: p, plannedQuantity: 12 }], { sourceLocationId: ctx.parent, destinationLocationId: ctx.locA });
    ok(await validate(move.id), 'move 12 to rack A');
    assert.equal(await onHand(p, ctx.locA), 12);
    assert.equal(await onHand(p, ctx.parent), 4);

    const source = await op(r1);
    const back = await ret(r1, source.lines[0].id, 10);
    ok(back, 'return 10');
    ctx.ops.push(back.data.id);
    ok(await validate(back.data.id), 'validate the return without typing quantities');
    const done = await op(back.data.id);
    assert.equal(done.status, 'DONE');
    const moved = await moves(back.data.id);
    assert.ok(moved.length >= 2, 'the stock came from two locations');
    assert.equal(moved.reduce((s, m) => s + m.qty, 0), 10, 'exactly the 10 that were returned left, not the old done quantity on top of the split part');
    assert.equal((await onHand(p, ctx.parent)) + (await onHand(p, ctx.locA)), 6, 'and 6 of the 16 are still there');
    // every part of the return counts against the line it returns
    const parts = await prisma.stockOperationLine.findMany({ where: { operationId: back.data.id } });
    assert.ok(parts.every((l) => l.returnOfLineId === source.lines[0].id), 'each part still points at the returned line');
    // the whole quantity was returned: nothing is left to return
    assert.equal((await ret(r1, source.lines[0].id, 1)).status, 400, 'a second return of the same line is refused');
  });

  await t.test('I2. A return cannot be returned again', async () => {
    const p = await mk('I2');
    await receive(p, 10, ctx.parent);
    const delivery = await make('DELIVERY', [{ productId: p, plannedQuantity: 5 }]);
    ok(await validate(delivery.id), 'deliver 5');
    const line = (await op(delivery.id)).lines[0];
    const back = await ret(delivery.id, line.id, 5);
    ok(back, 'a customer return of the delivery');
    ctx.ops.push(back.data.id);
    ok(await validate(back.data.id), 'validate the return');
    const again = await ret(back.data.id, (await op(back.data.id)).lines[0].id, 5);
    assert.equal(again.status, 400, 'the return itself cannot be returned');
    assert.match(JSON.stringify(again.data), /cannot be returned again/i);
  });

  await t.test('I3. A lot that a delivery reserved cannot be scrapped', async () => {
    const p = await mk('I3', { trackingMethod: 'LOT', useExpirationDate: true, expirationTimeDays: 365, salePrice: 1000 });
    const lotA = `IA-${TAG}`;
    const lotB = `IB-${TAG}`;
    await receive(p, 5, ctx.parent, { lotNumber: lotA, expirationDate: new Date(Date.now() + 30 * DAY).toISOString() });
    await receive(p, 10, ctx.parent, { lotNumber: lotB, expirationDate: new Date(Date.now() + 90 * DAY).toISOString() });
    const delivery = await make('DELIVERY', [{ productId: p, plannedQuantity: 5 }]);
    assert.equal((await ready(delivery.id)).data.status, 'READY');
    const held = await prisma.stockReservation.findMany({ where: { operationLine: { operationId: delivery.id }, status: 'ACTIVE' }, include: { lot: true } });
    assert.deepEqual(held.map((h) => h.lot?.lotNumber), [lotA], 'the delivery reserved the lot that expires first');

    const lot = await prisma.lotSerial.findFirstOrThrow({ where: { productId: p, lotNumber: lotA } });
    const scrap = await api('POST', '/inventory/scraps', { ...A(), body: { productId: p, lotId: lot.id, sourceLocationId: ctx.parent, quantity: 5, reason: 'Rusak', autoValidate: true } });
    assert.equal(scrap.status, 400, 'a reserved lot is not free to scrap');
    assert.equal(await prisma.stockMovement.count({ where: { productId: p, lotId: lot.id, destinationLocation: { type: 'INVENTORY_ADJUSTMENT' } } }), 0, 'nothing was written off');
    ok(await validate(delivery.id), 'the delivery can still be validated');
    assert.equal((await moves(delivery.id)).reduce((s, m) => s + m.qty, 0), 5);
    // the other lot is free and can be scrapped
    const free = await prisma.lotSerial.findFirstOrThrow({ where: { productId: p, lotNumber: lotB } });
    const scrapFree = await api('POST', '/inventory/scraps', { ...A(), body: { productId: p, lotId: free.id, sourceLocationId: ctx.parent, quantity: 2, reason: 'Rusak', autoValidate: true } });
    ok(scrapFree, 'a free lot is scrapped');
    ctx.scrapOps = [...(ctx.scrapOps ?? []), scrapFree.data.id];
  });
  await t.test('X1. A revaluation waits for the stock lock: it cannot interleave with a stock movement of the product', async () => {
    const p = await mk('X1');
    await receive(p, 10, ctx.parent);
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    // another transaction holds the lock every stock posting takes for this product (company + product) for ~2.5 s
    const holder = prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`stock:${ctx.hq}:${p}`}, 0))::text AS locked`;
      await sleep(2500);
    }, { timeout: 20000 });
    await sleep(400);
    const started = Date.now();
    const revalued = await api('POST', '/inventory/valuation/revaluations', { ...A(), body: { productId: p, newValue: 25000, reason: 'Uji kunci stok' } });
    const waited = Date.now() - started;
    await holder;
    ok(revalued, 'the revaluation runs once the lock is free');
    assert.ok(waited >= 1500, `it waited for the stock lock (waited ${waited} ms)`);
  });

  await t.test('Z21. Changing tracking, unit or type checks the stock moves under the stock lock, in the transaction of the update', async () => {
    const p = await mk('Z21');
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const holder = prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`stock:${ctx.hq}:${p}`}, 0))::text AS locked`;
      await sleep(2500);
    }, { timeout: 20000 });
    await sleep(400);
    const started = Date.now();
    const changed = await api('PATCH', `/products/${p}`, { ...A(), body: { trackingMethod: 'LOT' } });
    const waited = Date.now() - started;
    await holder;
    ok(changed, 'the change goes through once the lock is free');
    assert.ok(waited >= 1500, `it waited for the stock lock (waited ${waited} ms)`);
    assert.equal(changed.data.trackingMethod, 'LOT');
    // and the guard still refuses once the product has stock moves
    const moved = await mk('Z21b');
    await receive(moved, 1, ctx.parent);
    assert.equal((await api('PATCH', `/products/${moved}`, { ...A(), body: { trackingMethod: 'LOT' } })).status, 400, 'a product with stock moves keeps its tracking');
  });
});
