// Phase 18.13 — Manufacturing E2E suite: work centers, bills of materials, manufacturing orders, production costing.
//
// Runs against an API connected to an ISOLATED database:
//   DATABASE_URL=...nusa_erp_test API_URL=http://127.0.0.1:4100/api/v1 node --test test/manufacturing.e2e.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { PrismaClient } from '@prisma/client';

const BASE_URL = process.env.API_URL || 'http://127.0.0.1:4100/api/v1';
if (!/_test\b|_test\?/.test(process.env.DATABASE_URL || '')) {
  throw new Error('manufacturing.e2e.mjs refuses to run: DATABASE_URL must point to an isolated *_test database.');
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

test('Nusa ERP — Manufacturing E2E (18.13)', async (t) => {
  const ctx = {};
  t.after(async () => {
    if (ctx.tenantId) await prisma.moduleInstallation.updateMany({ where: { tenantId: ctx.tenantId, moduleId: 'manufacturing' }, data: { status: 'DISABLED' } });
    await prisma.$disconnect();
  });
  const A = () => ({ token: ctx.admin });
  const onHand = async (productId, locationId) => {
    const [inc, out] = await Promise.all([
      prisma.stockMovement.aggregate({ where: { productId, destinationLocationId: locationId }, _sum: { baseQuantity: true } }),
      prisma.stockMovement.aggregate({ where: { productId, sourceLocationId: locationId }, _sum: { baseQuantity: true } }),
    ]);
    return Number(inc._sum.baseQuantity ?? 0) - Number(out._sum.baseQuantity ?? 0);
  };
  const mo = (id) => api('GET', `/manufacturing/productions/${id}`, A());

  await t.test('01. Unauthenticated requests are rejected', async () => {
    for (const p of ['/manufacturing/boms', '/manufacturing/productions', '/manufacturing/work-centers']) assert.equal((await api('GET', p)).status, 401, p);
  });

  await t.test('02. Fixtures: module, products, stock', async () => {
    const admin = (await api('POST', '/auth/login', { body: { email: 'admin@nusa.erp', password: 'Admin123!' } })).data;
    ctx.admin = admin.token;
    ctx.tenantId = admin.session.tenant.id;
    ctx.hqId = admin.session.activeCompany.id;
    for (const moduleId of ['contacts', 'products', 'inventory', 'invoicing', 'accounting', 'manufacturing']) {
      await prisma.moduleInstallation.upsert({
        where: { tenantId_moduleId: { tenantId: ctx.tenantId, moduleId } },
        update: { status: 'INSTALLED' },
        create: { tenantId: ctx.tenantId, moduleId, installedVersion: '1.0.0', status: 'INSTALLED' },
      });
    }
    const uoms = await prisma.uom.findMany({ where: { tenantId: ctx.tenantId } });
    ctx.pcs = uoms.find((u) => u.symbol === 'pcs').id;
    ctx.svcUom = uoms.find((u) => u.symbol === 'service').id;
    const product = (name, price, extra = {}) => prisma.product.create({ data: { tenantId: ctx.tenantId, companyId: ctx.hqId, name: `${name} ${TAG}`, internalReference: `MR-${TAG}-${name.slice(0, 3).toUpperCase()}`, baseUomId: ctx.pcs, salePrice: price * 2, purchasePrice: price, ...extra } });
    ctx.flour = (await product('Tepung', 10000)).id;
    ctx.sugar = (await product('Gula', 4000)).id;
    ctx.bread = (await product('Roti', 5000)).id;
    ctx.service = (await product('Jasa', 1000, { productType: 'SERVICE', baseUomId: ctx.svcUom })).id;
    const raw = await api('POST', '/inventory/warehouses', { ...A(), body: { name: `Bahan ${TAG}`, code: `R${TAG}` } });
    const fin = await api('POST', '/inventory/warehouses', { ...A(), body: { name: `Jadi ${TAG}`, code: `F${TAG}` } });
    ok(raw, 'raw warehouse');
    ok(fin, 'finished warehouse');
    ctx.rawLoc = raw.data.stockLocationId;
    ctx.finLoc = fin.data.stockLocationId;
    const receipt = await api('POST', '/inventory/operations', { ...A(), body: { type: 'RECEIPT', destinationLocationId: ctx.rawLoc, lines: [{ productId: ctx.flour, uomId: ctx.pcs, plannedQuantity: 100, doneQuantity: 100 }, { productId: ctx.sugar, uomId: ctx.pcs, plannedQuantity: 50, doneQuantity: 50 }] } });
    ok(receipt, 'receipt');
    ok(await api('POST', `/inventory/operations/${receipt.data.id}/validate`, { ...A(), body: { version: receipt.data.version } }), 'validate receipt');
    assert.equal(await onHand(ctx.flour, ctx.rawLoc), 100);
  });

  await t.test('03. Work centers and bills of materials: validation, unique reference, cost', async () => {
    const wc = await api('POST', '/manufacturing/work-centers', { ...A(), body: { code: `OVN${TAG}`, name: `Oven ${TAG}`, costPerHour: 60000 } });
    ok(wc, 'work center');
    ctx.oven = wc.data.id;
    assert.equal((await api('POST', '/manufacturing/work-centers', { ...A(), body: { code: `ovn${TAG}`, name: 'Dup', costPerHour: 1 } })).status, 409, 'code unique');
    assert.equal((await api('POST', '/manufacturing/work-centers', { ...A(), body: { code: 'X', name: 'Neg', costPerHour: -5 } })).status, 400, 'no negative rate');

    const body = (over = {}) => ({ code: `BOM-${TAG}`, productId: ctx.bread, quantity: 10, uomId: ctx.pcs, lines: [{ componentId: ctx.flour, quantity: 2, uomId: ctx.pcs }, { componentId: ctx.sugar, quantity: 1, uomId: ctx.pcs }], operations: [{ name: 'Mix and bake', workCenterId: ctx.oven, minutes: 30 }], ...over });
    assert.equal((await api('POST', '/manufacturing/boms', { ...A(), body: body({ lines: [] }) })).status, 400, 'needs a component');
    assert.equal((await api('POST', '/manufacturing/boms', { ...A(), body: body({ lines: [{ componentId: ctx.bread, quantity: 1, uomId: ctx.pcs }] }) })).status, 400, 'not its own component');
    assert.equal((await api('POST', '/manufacturing/boms', { ...A(), body: body({ lines: [{ componentId: ctx.service, quantity: 1, uomId: ctx.svcUom }] }) })).status, 400, 'services are not consumed');
    assert.equal((await api('POST', '/manufacturing/boms', { ...A(), body: body({ lines: [{ componentId: ctx.flour, quantity: 1, uomId: ctx.pcs }, { componentId: ctx.flour, quantity: 1, uomId: ctx.pcs }] }) })).status, 400, 'no duplicate component');
    assert.equal((await api('POST', '/manufacturing/boms', { ...A(), body: body({ operations: [{ name: 'Ghost', workCenterId: '00000000-0000-4000-8000-000000000000', minutes: 5 }] }) })).status, 400, 'unknown work center');
    const bom = await api('POST', '/manufacturing/boms', { ...A(), body: body() });
    ok(bom, 'bom');
    ctx.bom = bom.data;
    assert.equal(bom.data.code, `BOM-${TAG}`);
    assert.deepEqual([bom.data.materialCost, bom.data.laborCost, bom.data.totalCost, bom.data.unitCost], ['24000.00', '30000.00', '54000.00', '5400.0000'], '2 x 10.000 + 1 x 4.000 + 30 min x 60.000/h, per 10 breads');
    assert.equal((await api('POST', '/manufacturing/boms', { ...A(), body: body() })).status, 409, 'reference unique');
    const upd = await api('PUT', `/manufacturing/boms/${bom.data.id}`, { ...A(), body: { ...body(), version: bom.data.version, notes: 'v2' } });
    ok(upd, 'update bom');
    assert.equal(upd.data.version, bom.data.version + 1);
    assert.equal((await api('PUT', `/manufacturing/boms/${bom.data.id}`, { ...A(), body: { ...body(), version: bom.data.version } })).status, 409, 'stale version');
    ctx.bom = upd.data;
    assert.ok((await api('GET', `/manufacturing/boms?productId=${ctx.bread}`, A())).data.some((b) => b.id === bom.data.id));
  });

  await t.test('04. Manufacturing order: plan, lifecycle guards, availability', async () => {
    const create = (over = {}) => api('POST', '/manufacturing/productions', { ...A(), body: { productId: ctx.bread, quantity: 20, componentLocationId: ctx.rawLoc, finishedLocationId: ctx.finLoc, ...over } });
    assert.equal((await create({ productId: ctx.flour })).status, 400, 'product without a bill of materials');
    assert.equal((await create({ componentLocationId: '00000000-0000-4000-8000-000000000000' })).status, 400, 'unknown location');
    const r = await create();
    ok(r, 'create');
    ctx.mo = r.data;
    assert.match(r.data.number, /^MO\/\d{4}\/\d{6}$/);
    assert.equal(r.data.status, 'DRAFT');
    assert.deepEqual(r.data.components.map((c) => [c.productName.split(' ')[0], c.plannedQuantity]), [['Tepung', '4.0000'], ['Gula', '2.0000']], 'recipe scaled to 20');
    assert.equal(r.data.workOrders[0].plannedMinutes, '60.00');
    assert.equal(r.data.componentsAvailable, true);
    assert.equal((await api('POST', `/manufacturing/productions/${r.data.id}/done`, { ...A(), body: { version: r.data.version } })).status, 400, 'a draft cannot be done');
    assert.equal((await api('POST', `/manufacturing/productions/${r.data.id}/confirm`, { ...A(), body: { version: r.data.version - 1 } })).status, 409, 'stale version');
    const upd = await api('PUT', `/manufacturing/productions/${r.data.id}`, { ...A(), body: { productId: ctx.bread, quantity: 30, componentLocationId: ctx.rawLoc, finishedLocationId: ctx.finLoc, version: r.data.version } });
    ok(upd, 'edit draft');
    assert.equal(upd.data.components[0].plannedQuantity, '6.0000', 'plan follows the new quantity');
    const back = await api('PUT', `/manufacturing/productions/${r.data.id}`, { ...A(), body: { productId: ctx.bread, quantity: 20, componentLocationId: ctx.rawLoc, finishedLocationId: ctx.finLoc, version: upd.data.version } });
    ctx.mo = back.data;
    const big = await create({ quantity: 1000 });
    ok(big, 'large order');
    assert.equal(big.data.componentsAvailable, false, 'not enough flour for 1000 breads');
    ctx.bigMo = big.data;
  });

  await t.test('05. Done: consumption, work orders, costing, stock and ledger', async () => {
    let o = ctx.mo;
    o = (await api('POST', `/manufacturing/productions/${o.id}/confirm`, { ...A(), body: { version: o.version } })).data;
    assert.equal(o.status, 'CONFIRMED');
    assert.equal((await api('PUT', `/manufacturing/productions/${o.id}`, { ...A(), body: { productId: ctx.bread, quantity: 1, componentLocationId: ctx.rawLoc, finishedLocationId: ctx.finLoc, version: o.version } })).status, 400, 'only drafts are edited');
    assert.equal((await api('POST', `/manufacturing/productions/${o.id}/done`, { ...A(), body: { version: o.version } })).status, 400, 'work orders must be finished first');
    const wo = o.workOrders[0];
    o = (await api('POST', `/manufacturing/productions/${o.id}/work-orders/${wo.id}/start`, { ...A(), body: { version: o.version } })).data;
    assert.equal(o.status, 'IN_PROGRESS');
    assert.equal((await api('POST', `/manufacturing/productions/${o.id}/work-orders/${wo.id}/start`, { ...A(), body: { version: o.version } })).status, 400, 'already started');
    o = (await api('POST', `/manufacturing/productions/${o.id}/work-orders/${wo.id}/finish`, { ...A(), body: { version: o.version, actualMinutes: 90 } })).data;
    assert.equal(o.workOrders[0].status, 'DONE');
    assert.equal(o.workOrders[0].actualMinutes, '90.00');

    const done = await api('POST', `/manufacturing/productions/${o.id}/done`, { ...A(), body: { version: o.version } });
    ok(done, 'done');
    o = done.data;
    assert.equal(o.status, 'DONE');
    assert.equal(o.producedQuantity, '20.0000');
    // components 4 x 10.000 + 2 x 4.000 = 48.000; work order 90 min x 60.000/h = 90.000; total 138.000 -> 6.900 each
    assert.deepEqual([o.materialCost, o.laborCost, o.totalCost, o.unitCost], ['48000.00', '90000.00', '138000.00', '6900.0000']);
    assert.deepEqual(o.components.map((c) => [c.consumedQuantity, c.totalCost, c.unitCost]), [['4.0000', '40000.00', '10000.0000'], ['2.0000', '8000.00', '4000.0000']]);
    assert.ok(o.consumeOperationNumber && o.produceOperationNumber, 'both stock documents are linked');

    assert.equal(await onHand(ctx.flour, ctx.rawLoc), 96);
    assert.equal(await onHand(ctx.sugar, ctx.rawLoc), 48);
    assert.equal(await onHand(ctx.bread, ctx.finLoc), 20);
    assert.equal(Number((await prisma.product.findUnique({ where: { id: ctx.bread } })).averageCost), 6900, 'average cost of the finished goods');
    const layer = await prisma.stockValuationLayer.findFirst({ where: { operationId: o.produceOperationId, productId: ctx.bread } });
    assert.equal(Number(layer.totalValue), 138000);
    assert.equal(Number(layer.quantity), 20);
    const consumed = await prisma.stockValuationLayer.findMany({ where: { operationId: o.consumeOperationId } });
    assert.equal(consumed.reduce((s, l) => s + Number(l.totalValue), 0), -48000, 'components leave inventory at cost');

    // Work in Process nets to zero for the order: consumption (Dr), labor (Dr), finished goods (Cr)
    const wip = await prisma.financialAccount.findFirst({ where: { companyId: ctx.hqId, role: 'WIP' } });
    const entries = await prisma.journalEntry.findMany({ where: { companyId: ctx.hqId, sourceKey: { in: [`stock-op:${o.consumeOperationId}`, `mrp:labor:${o.consumeOperationId}`, `stock-op:${o.produceOperationId}`] } }, include: { lines: true } });
    assert.equal(entries.length, 3, 'consumption, labor and production entries');
    const wipNet = entries.flatMap((e) => e.lines).filter((l) => l.accountId === wip.id).reduce((s, l) => s + cents(l.debit) - cents(l.credit), 0);
    assert.equal(wipNet, 0, 'WIP is cleared');
    for (const e of entries) assert.equal(e.lines.reduce((s, l) => s + cents(l.debit), 0), e.lines.reduce((s, l) => s + cents(l.credit), 0), 'entry balanced');
    const absorbed = await prisma.financialAccount.findFirst({ where: { companyId: ctx.hqId, role: 'PRODUCTION_ABSORBED' } });
    const labor = entries.find((e) => e.sourceKey.startsWith('mrp:labor')).lines;
    assert.deepEqual([labor.find((l) => l.accountId === absorbed.id)?.credit.toString(), labor.find((l) => l.accountId === wip.id)?.debit.toString()], ['90000', '90000']);

    assert.equal((await api('POST', `/manufacturing/productions/${o.id}/done`, { ...A(), body: { version: o.version } })).status, 400, 'cannot be done twice');
    assert.equal((await api('POST', `/manufacturing/productions/${o.id}/cancel`, { ...A(), body: { version: o.version, reason: 'too late' } })).status, 400, 'a done order cannot be cancelled');
    ctx.done = o;
  });

  await t.test('06. Not enough components, partial production and explicit consumption', async () => {
    let o = ctx.bigMo;
    o = (await api('POST', `/manufacturing/productions/${o.id}/confirm`, { ...A(), body: { version: o.version } })).data;
    const wo = o.workOrders[0];
    o = (await api('POST', `/manufacturing/productions/${o.id}/work-orders/${wo.id}/finish`, { ...A(), body: { version: o.version, actualMinutes: 1 } })).data;
    const fail = await api('POST', `/manufacturing/productions/${o.id}/done`, { ...A(), body: { version: o.version } });
    assert.equal(fail.status, 400, 'only 96 flour on hand for 200');
    assert.equal(await onHand(ctx.flour, ctx.rawLoc), 96, 'nothing was consumed');
    assert.equal((await mo(o.id)).data.status, 'IN_PROGRESS', 'the order stays open');
    ok(await api('POST', `/manufacturing/productions/${o.id}/cancel`, { ...A(), body: { version: o.version, reason: 'Not enough flour' } }), 'cancel');

    // 10 breads planned, only 8 produced: consumption scales to 80%, the cost follows what was used
    const r = await api('POST', '/manufacturing/productions', { ...A(), body: { productId: ctx.bread, quantity: 10, componentLocationId: ctx.rawLoc, finishedLocationId: ctx.finLoc } });
    ok(r, 'second order');
    let p = (await api('POST', `/manufacturing/productions/${r.data.id}/confirm`, { ...A(), body: { version: r.data.version } })).data;
    p = (await api('POST', `/manufacturing/productions/${p.id}/work-orders/${p.workOrders[0].id}/finish`, { ...A(), body: { version: p.version, actualMinutes: 30 } })).data;
    const done = await api('POST', `/manufacturing/productions/${p.id}/done`, { ...A(), body: { version: p.version, producedQuantity: 8 } });
    ok(done, 'partial done');
    assert.deepEqual(done.data.components.map((c) => c.consumedQuantity), ['1.6000', '0.8000']);
    // 1,6 x 10.000 + 0,8 x 4.000 = 19.200; labor 30 min = 30.000; 49.200 / 8 = 6.150
    assert.deepEqual([done.data.materialCost, done.data.totalCost, done.data.unitCost], ['19200.00', '49200.00', '6150.0000']);

    // explicit consumption: the baker used more flour than planned
    const r2 = await api('POST', '/manufacturing/productions', { ...A(), body: { productId: ctx.bread, quantity: 10, componentLocationId: ctx.rawLoc, finishedLocationId: ctx.finLoc } });
    let q = (await api('POST', `/manufacturing/productions/${r2.data.id}/confirm`, { ...A(), body: { version: r2.data.version } })).data;
    q = (await api('POST', `/manufacturing/productions/${q.id}/work-orders/${q.workOrders[0].id}/finish`, { ...A(), body: { version: q.version, actualMinutes: 0 } })).data;
    assert.equal((await api('POST', `/manufacturing/productions/${q.id}/done`, { ...A(), body: { version: q.version, components: [{ id: '00000000-0000-4000-8000-000000000000', consumedQuantity: 1 }] } })).status, 400, 'unknown component');
    assert.equal((await api('POST', `/manufacturing/productions/${q.id}/done`, { ...A(), body: { version: q.version, components: q.components.map((c) => ({ id: c.id, consumedQuantity: 0 })) } })).status, 400, 'nothing consumed');
    const used = await api('POST', `/manufacturing/productions/${q.id}/done`, { ...A(), body: { version: q.version, components: [{ id: q.components[0].id, consumedQuantity: 3 }, { id: q.components[1].id, consumedQuantity: 1 }] } });
    ok(used, 'explicit consumption');
    assert.equal(used.data.materialCost, '34000.00', '3 x 10.000 + 1 x 4.000 (planned 2 + 1)');
    // minutes 0 falls back to the planned 30 minutes (30.000)
    assert.equal(used.data.laborCost, '30000.00');
  });

  await t.test('07. Cost analysis, listing and permissions', async () => {
    const rows = (await api('GET', `/manufacturing/productions/cost-analysis/${ctx.bread}`, A())).data;
    assert.equal(rows.length, 3);
    assert.ok(rows.some((r) => r.unitCost === '6900.0000'));
    const list = await api('GET', `/manufacturing/productions?status=DONE&productId=${ctx.bread}`, A());
    assert.equal(list.data.total, 3);
    assert.equal((await api('GET', '/manufacturing/productions?status=CANCELLED', A())).data.items.some((x) => x.id === ctx.bigMo.id), true);
    const staff = (await api('POST', '/auth/login', { body: { email: 'staff@nusa.erp', password: 'Staff123!' } })).data.token;
    // Another company's data is invisible
    assert.equal((await api('GET', `/manufacturing/productions/${ctx.done.id}`, { token: staff })).status, 404, 'other company');
    assert.equal((await api('POST', '/manufacturing/work-centers', { token: staff, body: { code: 'ZZ', name: 'Nope', costPerHour: 1 } })).status, 403, 'configuration needs its permission');
  });

  await t.test('08. The module switch: an app that is off answers 403', async () => {
    await prisma.moduleInstallation.updateMany({ where: { tenantId: ctx.tenantId, moduleId: 'manufacturing' }, data: { status: 'DISABLED' } });
    assert.equal((await api('GET', '/manufacturing/boms', A())).status, 403);
    await prisma.moduleInstallation.updateMany({ where: { tenantId: ctx.tenantId, moduleId: 'manufacturing' }, data: { status: 'INSTALLED' } });
    assert.equal((await api('GET', '/manufacturing/boms', A())).status, 200);
  });

  const produce = async (productId, quantity, { minutes = 30, body = {} } = {}) => {
    const r = await api('POST', '/manufacturing/productions', { ...A(), body: { productId, quantity, componentLocationId: ctx.rawLoc, finishedLocationId: ctx.finLoc } });
    ok(r, 'order');
    let o = (await api('POST', `/manufacturing/productions/${r.data.id}/confirm`, { ...A(), body: { version: r.data.version } })).data;
    for (const w of o.workOrders) o = (await api('POST', `/manufacturing/productions/${o.id}/work-orders/${w.id}/finish`, { ...A(), body: { version: o.version, actualMinutes: minutes } })).data;
    return api('POST', `/manufacturing/productions/${o.id}/done`, { ...A(), body: { version: o.version, ...body } });
  };
  const wipNet = async (o) => {
    const wip = await prisma.financialAccount.findFirst({ where: { companyId: ctx.hqId, role: 'WIP' } });
    const entries = await prisma.journalEntry.findMany({ where: { companyId: ctx.hqId, sourceKey: { in: [`stock-op:${o.consumeOperationId}`, `mrp:labor:${o.consumeOperationId}`, `stock-op:${o.produceOperationId}`] } }, include: { lines: true } });
    for (const e of entries) assert.equal(e.lines.reduce((s, l) => s + cents(l.debit), 0), e.lines.reduce((s, l) => s + cents(l.credit), 0), 'entry balanced');
    return entries.flatMap((e) => e.lines).filter((l) => l.accountId === wip.id).reduce((s, l) => s + cents(l.debit) - cents(l.credit), 0);
  };

  await t.test('09. By-products take a share of the cost; the finished product keeps the rest', async () => {
    ctx.bran = (await prisma.product.create({ data: { tenantId: ctx.tenantId, companyId: ctx.hqId, name: `Dedak ${TAG}`, internalReference: `MR-${TAG}-DED`, baseUomId: ctx.pcs, salePrice: 2000, purchasePrice: 500 } })).id;
    ctx.cake = (await prisma.product.create({ data: { tenantId: ctx.tenantId, companyId: ctx.hqId, name: `Kue ${TAG}`, internalReference: `MR-${TAG}-KUE`, baseUomId: ctx.pcs, salePrice: 9000, purchasePrice: 3000 } })).id;
    const body = (over = {}) => ({ code: `BOM-KUE-${TAG}`, productId: ctx.cake, quantity: 10, uomId: ctx.pcs, lines: [{ componentId: ctx.flour, quantity: 2, uomId: ctx.pcs }, { componentId: ctx.sugar, quantity: 1, uomId: ctx.pcs }], byProducts: [{ productId: ctx.bran, quantity: 2, uomId: ctx.pcs, costShare: 10 }], ...over });
    assert.equal((await api('POST', '/manufacturing/boms', { ...A(), body: body({ byProducts: [{ productId: ctx.cake, quantity: 1, uomId: ctx.pcs, costShare: 5 }] }) })).status, 400, 'not its own by-product');
    assert.equal((await api('POST', '/manufacturing/boms', { ...A(), body: body({ byProducts: [{ productId: ctx.bran, quantity: 1, uomId: ctx.pcs, costShare: 100 }] }) })).status, 400, 'share must stay below 100');
    assert.equal((await api('POST', '/manufacturing/boms', { ...A(), body: body({ byProducts: [{ productId: ctx.bran, quantity: 1, uomId: ctx.pcs, costShare: 60 }, { productId: ctx.service, quantity: 1, uomId: ctx.svcUom, costShare: 50 }] }) })).status, 400, 'services and shares above 100');
    const bom = await api('POST', '/manufacturing/boms', { ...A(), body: body() });
    ok(bom, 'bom with by-product');
    assert.equal(bom.data.byProducts.length, 1);
    assert.equal(bom.data.unitCost, '2160.0000', '24.000 less 10% = 21.600 over 10 cakes');

    const done = await produce(ctx.cake, 10);
    ok(done, 'done');
    const o = done.data;
    assert.deepEqual([o.materialCost, o.totalCost, o.unitCost], ['24000.00', '24000.00', '2160.0000']);
    assert.deepEqual([o.byProducts[0].producedQuantity, o.byProducts[0].totalCost, o.byProducts[0].unitCost], ['2.0000', '2400.00', '1200.0000']);
    assert.equal(await onHand(ctx.bran, ctx.finLoc), 2);
    assert.equal(await onHand(ctx.cake, ctx.finLoc), 10);
    const layers = await prisma.stockValuationLayer.findMany({ where: { operationId: o.produceOperationId } });
    assert.deepEqual(layers.map((l) => Number(l.totalValue)).sort((a, b) => a - b), [2400, 21600]);
    assert.equal(await wipNet(o), 0, 'WIP is cleared');
  });

  await t.test('10. Backorder for a partly produced order', async () => {
    const plain = await produce(ctx.bread, 10, { body: { producedQuantity: 6 } });
    ok(plain, 'partial without backorder');
    assert.deepEqual(plain.data.backorders, [], 'no backorder unless asked for');
    const done = await produce(ctx.bread, 10, { body: { producedQuantity: 6, createBackorder: true } });
    ok(done, 'partial with backorder');
    assert.equal(done.data.backorders.length, 1);
    const next = (await mo(done.data.backorders[0].id)).data;
    assert.equal(next.status, 'CONFIRMED');
    assert.equal(next.quantity, '4.0000', '10 planned - 6 produced');
    assert.equal(next.backorderOfId, done.data.id);
    assert.equal(next.backorderOfNumber, done.data.number);
    assert.deepEqual(next.components.map((c) => c.plannedQuantity), ['0.8000', '0.4000'], 'recipe scaled to the rest');
    assert.equal(next.workOrders.length, 1);
    // a full run asks for no backorder even when requested
    const full = await produce(ctx.bread, 10, { body: { createBackorder: true } });
    assert.deepEqual(full.data.backorders, []);
    // the backorder is a normal order: finish it
    let b = next;
    b = (await api('POST', `/manufacturing/productions/${b.id}/work-orders/${b.workOrders[0].id}/finish`, { ...A(), body: { version: b.version, actualMinutes: 10 } })).data;
    ok(await api('POST', `/manufacturing/productions/${b.id}/done`, { ...A(), body: { version: b.version } }), 'backorder done');
  });

  await t.test('11. Work in Process clears even when the finished goods use manual valuation', async () => {
    const cat = await prisma.productCategory.create({ data: { tenantId: ctx.tenantId, companyId: ctx.hqId, name: `Manual ${TAG}`, valuationMode: 'MANUAL' } });
    const man = (await prisma.product.create({ data: { tenantId: ctx.tenantId, companyId: ctx.hqId, name: `Kering ${TAG}`, internalReference: `MR-${TAG}-KER`, baseUomId: ctx.pcs, salePrice: 9000, purchasePrice: 3000, categoryId: cat.id } })).id;
    ok(await api('POST', '/manufacturing/boms', { ...A(), body: { code: `BOM-KER-${TAG}`, productId: man, quantity: 10, uomId: ctx.pcs, lines: [{ componentId: ctx.flour, quantity: 1, uomId: ctx.pcs }], operations: [{ name: 'Bake', workCenterId: ctx.oven, minutes: 60 }] } }), 'bom');
    const done = await produce(man, 10, { minutes: 60 });
    ok(done, 'done');
    // 10.000 components + 60 min x 60.000/h = 70.000
    assert.deepEqual([done.data.materialCost, done.data.laborCost, done.data.totalCost], ['10000.00', '60000.00', '70000.00']);
    assert.equal(await wipNet(done.data), 0, 'WIP is cleared');
    const layer = await prisma.stockValuationLayer.findFirst({ where: { operationId: done.data.produceOperationId } });
    assert.equal(Number(layer.totalValue), 70000);
  });
});
