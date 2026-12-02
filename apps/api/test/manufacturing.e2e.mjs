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
  const mo2 = mo;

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

  const goods = (name, extra = {}) => prisma.product.create({ data: { tenantId: ctx.tenantId, companyId: ctx.hqId, name: `${name} ${TAG}`, internalReference: `MR-${TAG}-${name.slice(0, 3).toUpperCase()}${Math.floor(Math.random() * 90 + 10)}`, baseUomId: ctx.pcs, salePrice: 2000, purchasePrice: 1000, ...extra } });
  const receive = async (productId, qty, lotNumber) => {
    const r = await api('POST', '/inventory/operations', { ...A(), body: { type: 'RECEIPT', destinationLocationId: ctx.rawLoc, lines: [{ productId, uomId: ctx.pcs, plannedQuantity: qty }] } });
    ok(r, 'receipt');
    ok(await api('POST', `/inventory/operations/${r.data.id}/validate`, { ...A(), body: { version: r.data.version, lines: r.data.lines.map((l) => ({ lineId: l.id, doneQuantity: qty, ...(lotNumber ? { lotNumber } : {}) })) } }), 'validate receipt');
  };
  const bomFor = (code, productId, componentId, qty = 1, per = 1) => api('POST', '/manufacturing/boms', { ...A(), body: { code: `${code}-${TAG}`, productId, quantity: per, uomId: ctx.pcs, lines: [{ componentId, quantity: qty, uomId: ctx.pcs }] } });
  const order = async (productId, quantity) => {
    const r = await api('POST', '/manufacturing/productions', { ...A(), body: { productId, quantity, componentLocationId: ctx.rawLoc, finishedLocationId: ctx.finLoc } });
    ok(r, 'order');
    return r.data;
  };
  const confirm = async (o) => (await api('POST', `/manufacturing/productions/${o.id}/confirm`, { ...A(), body: { version: o.version } })).data;
  const days = (n) => new Date(Date.now() + n * 86400000).toISOString();

  await t.test('12. Confirming holds the components: nobody else can take them', async () => {
    const egg = (await goods('Telur')).id;
    const omelet = (await goods('Omelet')).id;
    await receive(egg, 10);
    ok(await bomFor('BOM-OML', omelet, egg, 2), 'bom');
    let a = await confirm(await order(omelet, 4)); // needs 8
    assert.equal(a.components[0].reservedQuantity, '8.0000', 'all 8 are held');
    let b = await confirm(await order(omelet, 4)); // needs 8, only 2 are free
    assert.equal(b.components[0].reservedQuantity, '2.0000', 'only what is left is held');
    assert.equal(b.components[0].availableQuantity, '2.0000');
    assert.equal(b.componentsAvailable, false);

    // a delivery cannot take held stock
    const del = await api('POST', '/inventory/operations', { ...A(), body: { type: 'DELIVERY', sourceLocationId: ctx.rawLoc, lines: [{ productId: egg, uomId: ctx.pcs, plannedQuantity: 3, doneQuantity: 3 }] } });
    ok(del, 'delivery');
    const blocked = await api('POST', `/inventory/operations/${del.data.id}/validate`, { ...A(), body: { version: del.data.version } });
    assert.equal(blocked.status, 400, 'held eggs are not available to a delivery');
    assert.match(JSON.stringify(blocked.data), /Insufficient stock/);
    assert.equal((await api('POST', `/manufacturing/productions/${b.id}/done`, { ...A(), body: { version: b.version } })).status, 400, 'the second order lacks components');

    // cancelling frees the hold; checking availability picks it up
    ok(await api('POST', `/manufacturing/productions/${a.id}/cancel`, { ...A(), body: { version: a.version, reason: 'Changed plan' } }), 'cancel');
    b = (await api('POST', `/manufacturing/productions/${b.id}/reserve`, A())).data;
    assert.equal(b.components[0].reservedQuantity, '8.0000', 'now all 8 are held for the second order');
    assert.equal(b.componentsAvailable, true);
    assert.equal(await prisma.stockHold.count({ where: { sourceId: a.id } }), 0, 'the cancelled order holds nothing');
    const done = await api('POST', `/manufacturing/productions/${b.id}/done`, { ...A(), body: { version: b.version } });
    ok(done, 'done with its own hold');
    assert.equal(done.data.components[0].reservedQuantity, '0.0000', 'the hold ends with the order');
    assert.equal(await prisma.stockHold.count({ where: { sourceId: b.id } }), 0);
    assert.equal(await onHand(egg, ctx.rawLoc), 2);
  });

  await t.test('13. Lots: FEFO consumption, expiry on the finished lot, genealogy', async () => {
    const milk = (await goods('Susu', { trackingMethod: 'LOT', useExpirationDate: true, expirationTimeDays: 30 })).id;
    const yogurt = (await goods('Yogurt', { trackingMethod: 'LOT', useExpirationDate: true, expirationTimeDays: 14, removalTimeDays: 10 })).id;
    for (const lot of ['A', 'B', 'C']) await receive(milk, 10, `${lot}-${TAG}`);
    const lotId = async (n) => (await prisma.lotSerial.findFirstOrThrow({ where: { productId: milk, lotNumber: `${n}-${TAG}` } })).id;
    const [la, lb, lc] = [await lotId('A'), await lotId('B'), await lotId('C')];
    await api('PATCH', `/inventory/lots/${la}`, { ...A(), body: { expirationDate: days(200), removalDate: days(170) } });
    await api('PATCH', `/inventory/lots/${lb}`, { ...A(), body: { expirationDate: days(25), removalDate: days(10) } });
    await api('PATCH', `/inventory/lots/${lc}`, { ...A(), body: { expirationDate: days(-3), removalDate: days(-20) } });
    ok(await bomFor('BOM-YOG', yogurt, milk, 1), 'bom');

    // 15 needed: the expired lot C is skipped, B (earlier expiry) goes first, then A
    let o = await confirm(await order(yogurt, 15));
    assert.equal(o.components[0].tracking, 'LOT');
    const done = await api('POST', `/manufacturing/productions/${o.id}/done`, { ...A(), body: { version: o.version } });
    ok(done, 'done');
    o = done.data;
    assert.deepEqual(o.components[0].lots.map((l) => [l.lotNumber, l.quantity]).sort(), [[`A-${TAG}`, '5.0000'], [`B-${TAG}`, '10.0000']]);
    assert.equal(o.components[0].consumedQuantity, '15.0000');
    const lotBalance = async (id, loc) => {
      const [i, x] = await Promise.all([prisma.stockMovement.aggregate({ where: { lotId: id, destinationLocationId: loc }, _sum: { baseQuantity: true } }), prisma.stockMovement.aggregate({ where: { lotId: id, sourceLocationId: loc }, _sum: { baseQuantity: true } })]);
      return Number(i._sum.baseQuantity ?? 0) - Number(x._sum.baseQuantity ?? 0);
    };
    assert.deepEqual([await lotBalance(la, ctx.rawLoc), await lotBalance(lb, ctx.rawLoc), await lotBalance(lc, ctx.rawLoc)], [5, 0, 10]);
    // the finished goods got a lot named after the order, with expiry dates from the product
    assert.ok(o.finishedLotNumber, 'finished lot');
    const fin = await prisma.lotSerial.findFirstOrThrow({ where: { productId: yogurt, lotNumber: o.finishedLotNumber } });
    assert.equal(await lotBalance(fin.id, ctx.finLoc), 15);
    const days14 = (fin.expirationDate.getTime() - Date.now()) / 86400000;
    assert.ok(days14 > 13 && days14 < 14.1, 'expires 14 days after production');
    assert.ok(fin.removalDate && fin.removalDate < fin.expirationDate, 'removal date before expiry');
    ctx.yogurtLot = fin.id;
    ctx.lotA = la;
    ctx.milk = milk;
    ctx.yogurt = yogurt;
    ctx.yogurtMo = o;

    // genealogy both ways
    const up = (await api('GET', `/manufacturing/productions/lot-genealogy/${fin.id}`, A())).data;
    assert.equal(up.producedBy.number, o.number);
    assert.deepEqual(up.producedBy.components.map((c) => [c.lotNumber, c.quantity]).sort(), [[`A-${TAG}`, '5.0000'], [`B-${TAG}`, '10.0000']]);
    const down = (await api('GET', `/manufacturing/productions/lot-genealogy/${la}`, A())).data;
    assert.equal(down.producedBy, null);
    assert.deepEqual(down.consumedIn.map((u) => [u.number, u.finishedLotNumber, u.quantity]), [[o.number, o.finishedLotNumber, '5.0000']]);
  });

  await t.test('14. Lots: shortages, explicit lots, own finished lot, serial numbers', async () => {
    // only 5 non-expired milk is left (lot A); lot C is expired and never used
    const big = await confirm(await order(ctx.yogurt, 8));
    const fail = await api('POST', `/manufacturing/productions/${big.id}/done`, { ...A(), body: { version: big.version } });
    assert.equal(fail.status, 400);
    assert.match(JSON.stringify(fail.data), /not expired|expired lot/);
    // the order that could not finish holds the last lot A; cancelling it frees the lot for the next orders
    ok(await api('POST', `/manufacturing/productions/${big.id}/cancel`, { ...A(), body: { version: big.version, reason: 'Not enough milk' } }), 'cancel the large order');

    // explicit lots: the sum must match, the lot must belong to the product
    const small = await confirm(await order(ctx.yogurt, 4));
    const comp = small.components[0];
    const lotOfOther = (await prisma.lotSerial.create({ data: { tenantId: ctx.tenantId, companyId: ctx.hqId, productId: ctx.flour, lotNumber: `X-${TAG}` } })).id;
    const run = (lots, extra = {}) => api('POST', `/manufacturing/productions/${small.id}/done`, { ...A(), body: { version: small.version, ...extra, lots: [{ componentId: comp.id, lots }] } });
    assert.equal((await run([{ lotId: ctx.lotA, quantity: 3 }])).status, 400, 'lots must add up to the quantity consumed');
    assert.equal((await run([{ lotId: lotOfOther, quantity: 4 }])).status, 400, 'a lot of another product');
    assert.equal((await api('POST', `/manufacturing/productions/${small.id}/done`, { ...A(), body: { version: small.version, lots: [{ componentId: '00000000-0000-4000-8000-000000000000', lots: [{ lotId: ctx.lotA, quantity: 4 }] }] } })).status, 400, 'unknown component');
    const ok1 = await run([{ lotId: ctx.lotA, quantity: 4 }], { finishedLotNumber: `YG-${TAG}` });
    ok(ok1, 'explicit lot and own finished lot');
    assert.equal(ok1.data.finishedLotNumber, `YG-${TAG}`);
    assert.deepEqual(ok1.data.components[0].lots.map((l) => [l.lotNumber, l.quantity]), [[`A-${TAG}`, '4.0000']]);
    assert.ok(await prisma.lotSerial.findFirst({ where: { productId: ctx.yogurt, lotNumber: `YG-${TAG}` } }));

    // serial numbers: one lot per unit, whole units only
    const phone = (await goods('Ponsel', { trackingMethod: 'SERIAL' })).id;
    const battery = (await goods('Baterai')).id;
    await receive(battery, 10);
    ok(await bomFor('BOM-PHN', phone, battery, 1), 'bom');
    const frac = await confirm(await order(phone, 2.5));
    assert.equal((await api('POST', `/manufacturing/productions/${frac.id}/done`, { ...A(), body: { version: frac.version } })).status, 400, 'serial goods come in whole units');
    const three = await confirm(await order(phone, 3));
    const made = await api('POST', `/manufacturing/productions/${three.id}/done`, { ...A(), body: { version: three.version } });
    ok(made, 'serials');
    const serials = await prisma.lotSerial.findMany({ where: { productId: phone }, orderBy: { lotNumber: 'asc' } });
    assert.equal(serials.length, 3);
    assert.ok(serials.every((x, i) => x.lotNumber === `${made.data.finishedLotNumber}-${String(i + 1).padStart(3, '0')}`));
    const gen = (await api('GET', `/manufacturing/productions/lot-genealogy/${serials[1].id}`, A())).data;
    assert.equal(gen.producedBy.number, made.data.number, 'a serial finds its order by the prefix');
    // an order whose product is tracked but whose recipe is not: the plain flour order still works
    assert.equal((await mo(ctx.done.id)).data.status, 'DONE');
  });

  await t.test('15. Kits: a phantom bill of materials is exploded into real components', async () => {
    const kit = (await goods('Paket')).id;
    const hamper = (await goods('Hampers')).id;
    const kitBom = await api('POST', '/manufacturing/boms', { ...A(), body: { code: `KIT-${TAG}`, type: 'PHANTOM', productId: kit, quantity: 1, uomId: ctx.pcs, lines: [{ componentId: ctx.flour, quantity: 1, uomId: ctx.pcs }, { componentId: ctx.sugar, quantity: 2, uomId: ctx.pcs }] } });
    ok(kitBom, 'kit');
    assert.equal(kitBom.data.type, 'PHANTOM');
    assert.equal((await api('POST', '/manufacturing/boms', { ...A(), body: { code: `KIT2-${TAG}`, type: 'PHANTOM', productId: kit, quantity: 1, uomId: ctx.pcs, lines: [{ componentId: ctx.flour, quantity: 1, uomId: ctx.pcs }], operations: [{ name: 'x', workCenterId: ctx.oven, minutes: 5 }] } })).status, 400, 'a kit has no operations');
    assert.equal((await api('POST', '/manufacturing/boms', { ...A(), body: { code: `NRM-${TAG}`, productId: kit, quantity: 1, uomId: ctx.pcs, lines: [{ componentId: ctx.flour, quantity: 1, uomId: ctx.pcs }] } })).status, 400, 'a product is either built or a kit');

    // The hamper uses 2 kits and 1 flour: the kit line costs what its components cost (10.000 + 2 x 4.000 each)
    const bom = await api('POST', '/manufacturing/boms', { ...A(), body: { code: `HMP-${TAG}`, productId: hamper, quantity: 1, uomId: ctx.pcs, lines: [{ componentId: kit, quantity: 2, uomId: ctx.pcs }, { componentId: ctx.flour, quantity: 1, uomId: ctx.pcs }] } });
    ok(bom, 'hamper bom');
    const kitLine = bom.data.lines.find((l) => l.componentId === kit);
    assert.equal(kitLine.isKit, true);
    assert.equal(kitLine.lineCost, '36000.00');
    assert.equal(bom.data.materialCost, '46000.00');

    // An order for 3 hampers consumes 9 flour (6 from the kits + 3) and 12 sugar; the kit itself is never stocked
    let o = await order(hamper, 3);
    assert.deepEqual(o.components.map((c) => [c.productName.split(' ')[0], c.plannedQuantity]), [['Tepung', '9.0000'], ['Gula', '12.0000']]);
    assert.ok(!o.components.some((c) => c.productId === kit));
    o = await confirm(o);
    const done = await api('POST', `/manufacturing/productions/${o.id}/done`, { ...A(), body: { version: o.version } });
    ok(done, 'done');
    assert.equal(done.data.materialCost, '138000.00', '3 x 46.000');
    assert.equal(await onHand(hamper, ctx.finLoc), 3);

    // A kit that would end up inside itself is refused when it is saved, so nothing broken is stored
    const loopA = (await goods('LoopA')).id;
    const loopB = (await goods('LoopB')).id;
    ok(await api('POST', '/manufacturing/boms', { ...A(), body: { code: `LA-${TAG}`, type: 'PHANTOM', productId: loopA, quantity: 1, uomId: ctx.pcs, lines: [{ componentId: loopB, quantity: 1, uomId: ctx.pcs }] } }), 'loop a');
    const loop = await api('POST', '/manufacturing/boms', { ...A(), body: { code: `LB-${TAG}`, type: 'PHANTOM', productId: loopB, quantity: 1, uomId: ctx.pcs, lines: [{ componentId: loopA, quantity: 1, uomId: ctx.pcs }] } });
    assert.equal(loop.status, 400, 'the loop is refused');
    assert.match(JSON.stringify(loop.data), /cannot contain itself/);
    assert.equal(await prisma.mrpBom.count({ where: { code: `LB-${TAG}` } }), 0, 'the refused kit was not stored');
  });

  await t.test('16. Recipe revisions: history, restore, and orders keep the revision they were planned with', async () => {
    const item = (await goods('Rotiku')).id;
    const base = (over = {}) => ({ code: `REV-${TAG}`, productId: item, quantity: 10, uomId: ctx.pcs, lines: [{ componentId: ctx.flour, quantity: 2, uomId: ctx.pcs }], ...over });
    let bom = (await api('POST', '/manufacturing/boms', { ...A(), body: base() })).data;
    assert.equal(bom.revision, 1);
    const early = await order(item, 10);
    assert.equal(early.bomRevision, 1);
    bom = (await api('PUT', `/manufacturing/boms/${bom.id}`, { ...A(), body: { ...base({ lines: [{ componentId: ctx.flour, quantity: 3, uomId: ctx.pcs }] }), version: bom.version } })).data;
    bom = (await api('PUT', `/manufacturing/boms/${bom.id}`, { ...A(), body: { ...base({ lines: [{ componentId: ctx.flour, quantity: 4, uomId: ctx.pcs }, { componentId: ctx.sugar, quantity: 1, uomId: ctx.pcs }] }), version: bom.version } })).data;
    assert.equal(bom.revision, 3);
    const revs = (await api('GET', `/manufacturing/boms/${bom.id}/revisions`, A())).data;
    assert.deepEqual(revs.map((r) => [r.revision, r.componentCount]), [[2, 1], [1, 1]], 'what each earlier version looked like');
    // an open order does not follow later edits
    assert.deepEqual((await mo(early.id)).data.components.map((c) => c.plannedQuantity), ['2.0000']);
    const late = await order(item, 10);
    assert.equal(late.bomRevision, 3);
    assert.deepEqual(late.components.map((c) => c.plannedQuantity), ['4.0000', '1.0000']);
    // restore revision 1: back to 2 flour, saved as revision 4
    const restored = await api('POST', `/manufacturing/boms/${bom.id}/revisions/${revs[1].id}/restore`, { ...A() });
    ok(restored, 'restore');
    assert.equal(restored.data.revision, 4);
    assert.deepEqual(restored.data.lines.map((l) => [l.componentName.split(' ')[0], l.quantity]), [['Tepung', '2.0000']]);
    assert.equal((await api('GET', `/manufacturing/boms/${bom.id}/revisions`, A())).data.length, 3, 'the history keeps everything');
    assert.equal((await api('POST', `/manufacturing/boms/${bom.id}/revisions/00000000-0000-4000-8000-000000000000/restore`, A())).status, 404);
    // a stale save keeps no revision
    const before = (await api('GET', `/manufacturing/boms/${bom.id}/revisions`, A())).data.length;
    assert.equal((await api('PUT', `/manufacturing/boms/${bom.id}`, { ...A(), body: { ...base(), version: 1 } })).status, 409);
    assert.equal((await api('GET', `/manufacturing/boms/${bom.id}/revisions`, A())).data.length, before);
  });

  await t.test('17. Scrap during an order: posted by Inventory, outside the finished goods cost', async () => {
    const item = (await goods('Kuenya')).id;
    ok(await bomFor('BOM-SCR', item, ctx.flour, 2, 1), 'bom');
    let o = await confirm(await order(item, 3)); // 6 flour held
    assert.equal(o.components[0].reservedQuantity, '6.0000');
    const flourBefore = await onHand(ctx.flour, ctx.rawLoc);
    assert.equal((await api('POST', `/manufacturing/productions/${o.id}/scrap`, { ...A(), body: { productId: ctx.bread, quantity: 1 } })).status, 400, 'only a component of the order');
    assert.equal((await api('POST', `/manufacturing/productions/${o.id}/scrap`, { ...A(), body: { productId: ctx.flour, quantity: 100000 } })).status, 400, 'more than there is');
    const res = await api('POST', `/manufacturing/productions/${o.id}/scrap`, { ...A(), body: { productId: ctx.flour, quantity: 2, reason: 'Spilled' } });
    ok(res, 'scrap');
    o = res.data;
    assert.equal(await onHand(ctx.flour, ctx.rawLoc), flourBefore - 2);
    assert.equal(o.scraps.length, 1);
    assert.deepEqual([o.scraps[0].quantity, o.scraps[0].reason, o.scraps[0].totalCost], ['2.0000', 'Spilled', '20000.00'], '2 x 10.000');
    assert.match(o.scraps[0].scrapNumber, /^SCRAP|^SCR/);
    assert.equal(o.components[0].reservedQuantity, '6.0000', 'the hold is taken again after the scrap');
    assert.equal(await prisma.stockHold.count({ where: { sourceId: o.id } }), 1);
    const done = await api('POST', `/manufacturing/productions/${o.id}/done`, { ...A(), body: { version: o.version } });
    ok(done, 'done');
    assert.equal(done.data.materialCost, '60000.00', 'only the 6 flour that went into the cakes: the scrap is a loss, not product cost');
    assert.equal(done.data.scraps.length, 1);
    assert.equal((await api('POST', `/manufacturing/productions/${o.id}/scrap`, { ...A(), body: { productId: ctx.flour, quantity: 1 } })).status, 400, 'a done order cannot scrap');
  });

  await t.test('18. Worker time: clock in and out per worker; the minutes set the labor cost', async () => {
    const item = (await goods('Roti Kerja')).id;
    ok(await api('POST', '/manufacturing/boms', { ...A(), body: { code: `WRK-${TAG}`, productId: item, quantity: 1, uomId: ctx.pcs, lines: [{ componentId: ctx.flour, quantity: 1, uomId: ctx.pcs }], operations: [{ name: 'Bake', workCenterId: ctx.oven, minutes: 10 }] } }), 'bom');
    let o = await confirm(await order(item, 1));
    const wo = o.workOrders[0];
    const clock = (action) => api('POST', `/manufacturing/productions/${o.id}/work-orders/${wo.id}/clock-${action}`, A());
    assert.equal((await clock('out')).status, 400, 'not clocked in');
    const inn = await clock('in');
    ok(inn, 'clock in');
    assert.equal(inn.data.status, 'IN_PROGRESS');
    assert.equal(inn.data.workOrders[0].status, 'IN_PROGRESS');
    assert.equal(inn.data.workOrders[0].times.length, 1);
    assert.equal(inn.data.workOrders[0].times[0].finishedAt, null);
    assert.equal((await clock('in')).status, 400, 'already clocked in');
    // 90 minutes ago, plus 30 minutes by another worker
    await prisma.mrpWorkOrderTime.updateMany({ where: { workOrderId: wo.id }, data: { startedAt: new Date(Date.now() - 90 * 60000) } });
    const staff = await prisma.user.findFirstOrThrow({ where: { email: 'staff@nusa.erp' } });
    await prisma.mrpWorkOrderTime.create({ data: { workOrderId: wo.id, userId: staff.id, startedAt: new Date(Date.now() - 200 * 60000), finishedAt: new Date(Date.now() - 170 * 60000), minutes: 30 } });
    const out = await clock('out');
    ok(out, 'clock out');
    const mine = out.data.workOrders[0].times.find((x) => x.finishedAt && x.userName !== staff.fullName);
    assert.ok(Number(mine.minutes) >= 89.9 && Number(mine.minutes) < 91, 'about 90 minutes');
    assert.ok(out.data.workOrders[0].times.some((x) => x.userName === staff.fullName), 'both workers are listed by name');
    o = (await mo(o.id)).data;
    const fin = await api('POST', `/manufacturing/productions/${o.id}/work-orders/${wo.id}/finish`, { ...A(), body: { version: o.version } });
    ok(fin, 'finish');
    const minutes = Number(fin.data.workOrders[0].actualMinutes);
    assert.ok(minutes >= 119.9 && minutes < 121, 'the actual minutes are the workers\' time together');
    const done = await api('POST', `/manufacturing/productions/${o.id}/done`, { ...A(), body: { version: fin.data.version } });
    ok(done, 'done');
    // ~120 minutes at 60.000/h
    assert.ok(Math.abs(Number(done.data.laborCost) - 120000) < 1500, `labor follows the logged time, got ${done.data.laborCost}`);
  });

  await t.test('19. Make to order: confirming a sales order opens a manufacturing order, cancelling it cancels the order', async () => {
    const item = (await goods('Pesanan Khusus')).id;
    const plain = (await goods('Biasa')).id;
    ok(await api('POST', '/manufacturing/boms', { ...A(), body: { code: `MTO-${TAG}`, productId: item, quantity: 10, uomId: ctx.pcs, makeToOrder: true, lines: [{ componentId: ctx.flour, quantity: 2, uomId: ctx.pcs }] } }), 'mto bom');
    ok(await bomFor('NOMTO', plain, ctx.flour, 1), 'plain bom');
    await prisma.moduleInstallation.upsert({ where: { tenantId_moduleId: { tenantId: ctx.tenantId, moduleId: 'sales' } }, update: { status: 'INSTALLED' }, create: { tenantId: ctx.tenantId, moduleId: 'sales', installedVersion: '1.0.0', status: 'INSTALLED' } });
    const customer = (await prisma.contact.create({ data: { tenantId: ctx.tenantId, companyId: ctx.hqId, type: 'COMPANY', name: `Pembeli ${TAG}`, isCustomer: true } })).id;
    const so = await api('POST', '/sales/orders', { ...A(), body: { customerId: customer, quotationDate: new Date().toISOString(), lines: [{ productId: item, quantity: 25, uomId: ctx.pcs, unitPrice: 5000 }, { productId: plain, quantity: 4, uomId: ctx.pcs, unitPrice: 1000 }] } });
    ok(so, 'sales order');
    ok(await api('POST', `/sales/orders/${so.data.id}/confirm`, A()), 'confirm');
    const made = await prisma.mrpProduction.findMany({ where: { companyId: ctx.hqId, origin: so.data.documentNumber } });
    assert.equal(made.length, 1, 'one order, only for the make-to-order product');
    assert.equal(made[0].status, 'DRAFT');
    assert.equal(Number(made[0].quantity), 25);
    assert.equal(made[0].productId, item);
    const detail = (await mo(made[0].id)).data;
    assert.equal(detail.origin, so.data.documentNumber);
    assert.deepEqual(detail.components.map((c) => c.plannedQuantity), ['5.0000'], '25 breads from a recipe of 10: 2 x 2.5 flour');
    assert.match(detail.notes, /sales order/);
    // cancelling the sales order cancels the order that has not started
    ok(await api('POST', `/sales/orders/${so.data.id}/cancel`, { ...A(), body: { reason: 'Customer withdrew' } }), 'cancel sales order');
    const after = (await mo(made[0].id)).data;
    assert.equal(after.status, 'CANCELLED');
    assert.match(after.cancelReason, /sales order was cancelled/i);
  });

  await t.test('20. Subcontract recipes: vendors, rules, and the Subcontracting location', async () => {
    for (const moduleId of ['purchase', 'sales']) await prisma.moduleInstallation.upsert({ where: { tenantId_moduleId: { tenantId: ctx.tenantId, moduleId } }, update: { status: 'INSTALLED' }, create: { tenantId: ctx.tenantId, moduleId, installedVersion: '1.0.0', status: 'INSTALLED' } });
    ctx.shirt = (await goods('Kemeja', { purchasePrice: 0 })).id;
    ctx.cloth = (await goods('Kain', { purchasePrice: 5000 })).id;
    ctx.button = (await goods('Kancing', { purchasePrice: 100 })).id;
    ctx.tailor = (await prisma.contact.create({ data: { tenantId: ctx.tenantId, companyId: ctx.hqId, type: 'COMPANY', name: `Penjahit ${TAG}`, isVendor: true } })).id;
    ctx.otherVendor = (await prisma.contact.create({ data: { tenantId: ctx.tenantId, companyId: ctx.hqId, type: 'COMPANY', name: `Vendor Lain ${TAG}`, isVendor: true } })).id;
    const notVendor = (await prisma.contact.create({ data: { tenantId: ctx.tenantId, companyId: ctx.hqId, type: 'PERSON', name: `Bukan Vendor ${TAG}`, isCustomer: true } })).id;
    await receive(ctx.cloth, 100);
    await receive(ctx.button, 200);
    const body = (over = {}) => ({ code: `SUB-${TAG}`, type: 'SUBCONTRACT', productId: ctx.shirt, quantity: 1, uomId: ctx.pcs, subcontractorIds: [ctx.tailor], lines: [{ componentId: ctx.cloth, quantity: 2, uomId: ctx.pcs }, { componentId: ctx.button, quantity: 5, uomId: ctx.pcs }], ...over });
    assert.equal((await api('POST', '/manufacturing/boms', { ...A(), body: body({ subcontractorIds: [] }) })).status, 400, 'a subcontractor is needed');
    assert.equal((await api('POST', '/manufacturing/boms', { ...A(), body: body({ subcontractorIds: [notVendor] }) })).status, 400, 'must be a vendor');
    assert.equal((await api('POST', '/manufacturing/boms', { ...A(), body: body({ operations: [{ name: 'Sew', workCenterId: ctx.oven, minutes: 5 }] }) })).status, 400, 'no operations: the vendor does the work');
    assert.equal((await api('POST', '/manufacturing/boms', { ...A(), body: body({ makeToOrder: true }) })).status, 400);
    assert.equal((await api('POST', '/manufacturing/boms', { ...A(), body: { ...body(), type: 'NORMAL', code: `NRM2-${TAG}` } })).status, 400, 'subcontractors belong to subcontract recipes');
    const std = await prisma.productCategory.create({ data: { tenantId: ctx.tenantId, companyId: ctx.hqId, name: `Standar ${TAG}`, costingMethod: 'STANDARD' } });
    const stdProduct = (await goods('Baku Standar', { categoryId: std.id })).id;
    assert.equal((await api('POST', '/manufacturing/boms', { ...A(), body: body({ code: `STD-${TAG}`, productId: stdProduct }) })).status, 400, 'standard costing cannot take the components into the receipt value');
    const bom = await api('POST', '/manufacturing/boms', { ...A(), body: body() });
    ok(bom, 'subcontract bom');
    assert.equal(bom.data.type, 'SUBCONTRACT');
    assert.deepEqual(bom.data.subcontractors.map((x) => x.partnerName), [`Penjahit ${TAG}`]);
    ctx.subBom = bom.data;
    // a built recipe may coexist with the subcontract one, but an in-house order never uses the subcontract recipe
    ok(await bomFor('NRM-SHIRT', ctx.shirt, ctx.cloth, 3, 1), 'normal recipe next to it');
    const inHouse = await order(ctx.shirt, 1);
    assert.equal(inHouse.components[0].plannedQuantity, '3.0000', 'the built recipe is used in house');
    // revision history keeps the vendors
    const upd = await api('PUT', `/manufacturing/boms/${bom.data.id}`, { ...A(), body: { ...body({ subcontractorIds: [ctx.tailor, ctx.otherVendor] }), version: bom.data.version } });
    ok(upd, 'update');
    assert.equal(upd.data.subcontractors.length, 2);
    const revs = (await api('GET', `/manufacturing/boms/${bom.data.id}/revisions`, A())).data;
    const restored = await api('POST', `/manufacturing/boms/${bom.data.id}/revisions/${revs[0].id}/restore`, A());
    ok(restored, 'restore');
    assert.deepEqual(restored.data.subcontractors.map((x) => x.partnerName), [`Penjahit ${TAG}`], 'the restored recipe has the vendors of that revision');
    ctx.subBom = restored.data;
    const ov = (await api('GET', '/manufacturing/subcontracting/overview', A())).data;
    assert.ok(ov.vendors.some((v) => v.partnerId === ctx.tailor), 'the recipe vendor is listed, with nothing held yet');
    assert.equal(ov.vendors.find((v) => v.partnerId === ctx.tailor).locationId, null, 'its location is created by the first resupply');
    assert.ok(ov.recipes.some((r) => r.bomId === bom.data.id && r.components.length === 2));
    assert.deepEqual(ov.recipes.find((r) => r.bomId === bom.data.id).subcontractors.map((x) => x.name), [`Penjahit ${TAG}`]);
  });

  await t.test('21. Resupply: components move to the subcontractor and stay owned stock', async () => {
    const cloth0 = await onHand(ctx.cloth, ctx.rawLoc);
    assert.equal((await api('POST', '/manufacturing/subcontracting/resupply', { ...A(), body: { bomId: ctx.subBom.id, subcontractorId: ctx.tailor, quantity: 1000, sourceLocationId: ctx.rawLoc } })).status, 400, 'not enough to send');
    assert.equal((await api('POST', '/manufacturing/subcontracting/resupply', { ...A(), body: { bomId: ctx.subBom.id, subcontractorId: ctx.otherVendor, quantity: 5, sourceLocationId: ctx.rawLoc } })).status, 400, 'not a subcontractor of the recipe');
    assert.equal((await api('POST', '/manufacturing/subcontracting/resupply', { ...A(), body: { bomId: ctx.bom.id, subcontractorId: ctx.tailor, quantity: 5, sourceLocationId: ctx.rawLoc } })).status, 404, 'only subcontract recipes');
    const res = await api('POST', '/manufacturing/subcontracting/resupply', { ...A(), body: { bomId: ctx.subBom.id, subcontractorId: ctx.tailor, quantity: 10, sourceLocationId: ctx.rawLoc } });
    ok(res, 'resupply');
    const vendorLoc = await prisma.stockLocation.findFirstOrThrow({ where: { companyId: ctx.hqId, code: { startsWith: 'SUBCON/' }, name: { contains: `Penjahit ${TAG}` } } });
    assert.equal(vendorLoc.type, 'INTERNAL', 'owned stock, like in Odoo');
    ctx.subLoc = vendorLoc.id;
    assert.equal((await api('POST', '/manufacturing/subcontracting/resupply', { ...A(), body: { bomId: ctx.subBom.id, subcontractorId: ctx.tailor, quantity: 5, sourceLocationId: ctx.subLoc } })).status, 400, 'not from the vendor itself');
    assert.deepEqual(res.data.lines.map((l) => [l.productName.split(' ')[0], l.quantity]), [['Kain', '20.0000'], ['Kancing', '50.0000']]);
    assert.equal(await onHand(ctx.cloth, ctx.rawLoc), cloth0 - 20);
    assert.equal(await onHand(ctx.cloth, ctx.subLoc), 20);
    assert.equal(await onHand(ctx.button, ctx.subLoc), 50);
    const op = await prisma.stockOperation.findUniqueOrThrow({ where: { id: res.data.operationId } });
    assert.deepEqual([op.type, op.status], ['INTERNAL_TRANSFER', 'DONE']);
    // the stock is still the company's: no valuation entry for a move between owned locations
    assert.equal(await prisma.stockValuationLayer.count({ where: { operationId: op.id } }), 0);
    const ov = (await api('GET', '/manufacturing/subcontracting/overview', A())).data;
    const held = ov.vendors.find((v) => v.partnerId === ctx.tailor);
    assert.equal(held.locationId, ctx.subLoc);
    assert.deepEqual(held.held.map((h) => [h.productName.split(' ')[0], h.quantity]).sort(), [['Kain', '20.0000'], ['Kancing', '50.0000']]);
    assert.equal((await api('GET', '/manufacturing/subcontracting/overview', A())).data.vendors.find((v) => v.partnerId === ctx.otherVendor)?.held.length ?? 0, 0, 'another vendor holds nothing');
  });

  await t.test('22. A validated receipt from the subcontractor completes the order and costs the goods: service + components', async () => {
    const poFor = async (vendorId, qty, price) => {
      const po = await api('POST', '/purchase/orders', { ...A(), body: { vendorId, lines: [{ productId: ctx.shirt, quantity: qty, uomId: ctx.pcs, unitPrice: price }] } });
      ok(po, 'po');
      ok(await api('POST', `/purchase/orders/${po.data.id}/confirm`, A()), 'confirm po');
      const receipt = await prisma.stockOperation.findFirstOrThrow({ where: { purchaseOrderId: po.data.id, type: 'RECEIPT' }, orderBy: { createdAt: 'asc' } });
      return { po: po.data, receipt };
    };
    const validate = async (r, qty) => {
      const d = (await api('GET', `/inventory/operations/${r.id}`, A())).data;
      return api('POST', `/inventory/operations/${r.id}/validate`, { ...A(), body: { version: d.version, lines: d.lines.map((l) => ({ lineId: l.id, doneQuantity: qty })) } });
    };
    const a = await poFor(ctx.tailor, 8, 12000);
    const req = (await api('GET', `/manufacturing/subcontracting/purchase-orders/${a.po.id}`, A())).data;
    assert.equal(req.lines.length, 1);
    assert.deepEqual([req.lines[0].ordered, req.lines[0].received, req.lines[0].remaining], ['8.0000', '0.0000', '8.0000']);
    assert.deepEqual(req.lines[0].components.map((c) => [c.needed, c.atSubcontractor, c.toSend]), [['16.0000', '20.0000', '0.0000'], ['40.0000', '50.0000', '0.0000']], 'already enough at the subcontractor');

    const done = await validate(a.receipt, 8);
    ok(done, 'validate receipt');
    // the components for 8 shirts were consumed there: 16 cloth x 5.000 + 40 buttons x 100
    assert.equal(await onHand(ctx.cloth, ctx.subLoc), 4);
    assert.equal(await onHand(ctx.button, ctx.subLoc), 10);
    assert.ok((await onHand(ctx.shirt, a.receipt.destinationLocationId)) >= 8, 'the shirts arrived');
    const layer = await prisma.stockValuationLayer.findFirstOrThrow({ where: { operationId: a.receipt.id, productId: ctx.shirt } });
    assert.equal(Number(layer.totalValue), 8 * 12000 + 84000, 'service 96.000 + components 84.000');
    assert.equal(Number(layer.unitCost), 22500);
    assert.equal(Number((await prisma.product.findUnique({ where: { id: ctx.shirt } })).averageCost), 22500, 'average cost of the shirt');

    const mo = await prisma.mrpProduction.findFirstOrThrow({ where: { companyId: ctx.hqId, origin: a.receipt.documentNumber } });
    const detail = (await mo2(mo.id)).data;
    assert.equal(detail.status, 'DONE');
    assert.equal(detail.isSubcontract, true);
    assert.equal(detail.subcontractorName, `Penjahit ${TAG}`);
    assert.deepEqual([detail.materialCost, detail.serviceCost, detail.totalCost, detail.unitCost], ['84000.00', '96000.00', '180000.00', '22500.0000']);
    assert.deepEqual(detail.components.map((c) => [c.consumedQuantity, c.totalCost]), [['16.0000', '80000.00'], ['40.0000', '4000.00']]);

    // WIP: consumption debits it, the components added to the receipt credit it
    const wip = await prisma.financialAccount.findFirstOrThrow({ where: { companyId: ctx.hqId, role: 'WIP' } });
    const entries = await prisma.journalEntry.findMany({ where: { companyId: ctx.hqId, OR: [{ sourceKey: `stock-op:${mo.consumeOperationId}` }, { sourceKey: { startsWith: `mrp:subcontract:${mo.consumeOperationId}` } }] }, include: { lines: true } });
    assert.equal(entries.length, 2);
    for (const e of entries) assert.equal(e.lines.reduce((x, l) => x + cents(l.debit), 0), e.lines.reduce((x, l) => x + cents(l.credit), 0));
    assert.equal(entries.flatMap((e) => e.lines).filter((l) => l.accountId === wip.id).reduce((x, l) => x + cents(l.debit) - cents(l.credit), 0), 0, 'WIP is cleared');

    // a second receipt from the same vendor completes the rest (4 cloth, 10 buttons left = 2 shirts)
    const b = await poFor(ctx.tailor, 2, 12000);
    ok(await validate(b.receipt, 2), 'second receipt');
    assert.equal(await onHand(ctx.cloth, ctx.subLoc), 0);
    assert.equal(await prisma.mrpProduction.count({ where: { companyId: ctx.hqId, subcontractorId: ctx.tailor } }), 2);

    // nothing left at the vendor: the receipt is refused and nothing is created
    const c = await poFor(ctx.tailor, 5, 12000);
    const refused = await validate(c.receipt, 5);
    assert.equal(refused.status, 400);
    assert.match(JSON.stringify(refused.data), /does not hold the components/);
    assert.equal((await prisma.stockOperation.findUniqueOrThrow({ where: { id: c.receipt.id } })).status !== 'DONE', true, 'the receipt stays open');
    assert.equal(await prisma.mrpProduction.count({ where: { companyId: ctx.hqId, origin: c.receipt.documentNumber } }), 0);

    // the PO page shows what to send
    const need = (await api('GET', `/manufacturing/subcontracting/purchase-orders/${c.po.id}`, A())).data;
    assert.deepEqual(need.lines[0].components.map((x) => [x.needed, x.atSubcontractor, x.toSend]), [['10.0000', '0.0000', '10.0000'], ['25.0000', '0.0000', '25.0000']]);

    // a vendor that is not a subcontractor of the recipe gets a plain receipt: no consumption, no order
    const d = await poFor(ctx.otherVendor, 3, 9000);
    ok(await validate(d.receipt, 3), 'plain receipt');
    assert.equal(await prisma.mrpProduction.count({ where: { companyId: ctx.hqId, origin: d.receipt.documentNumber } }), 0);
    const plain = await prisma.stockValuationLayer.findFirstOrThrow({ where: { operationId: d.receipt.id, productId: ctx.shirt } });
    assert.equal(Number(plain.totalValue), 27000, 'valued at the purchase price only');
    ctx.refusedReceipt = c.receipt.id;
    ctx.refusedPo = c.po.id;
  });

  await t.test('23. Resupply after a refusal lets the same receipt through; tracked components use the earliest-expiring lots', async () => {
    // send what the 5 shirts need (10 cloth, 25 buttons), then the refused receipt validates
    ok(await api('POST', '/manufacturing/subcontracting/resupply', { ...A(), body: { bomId: ctx.subBom.id, subcontractorId: ctx.tailor, quantity: 5, sourceLocationId: ctx.rawLoc } }), 'resupply');
    const d = (await api('GET', `/inventory/operations/${ctx.refusedReceipt}`, A())).data;
    ok(await api('POST', `/inventory/operations/${ctx.refusedReceipt}/validate`, { ...A(), body: { version: d.version, lines: d.lines.map((l) => ({ lineId: l.id, doneQuantity: 5 })) } }), 'now it validates');
    assert.equal(await onHand(ctx.cloth, ctx.subLoc), 0);

    // lot-tracked component: resupply and consumption both take lots, earliest expiry first, expired lots never
    const dye = (await goods('Pewarna', { trackingMethod: 'LOT', useExpirationDate: true, expirationTimeDays: 365 })).id;
    const coat = (await goods('Mantel')).id;
    for (const lot of ['D1', 'D2']) await receive(dye, 10, `${lot}-${TAG}`);
    const lotId = async (n) => (await prisma.lotSerial.findFirstOrThrow({ where: { productId: dye, lotNumber: `${n}-${TAG}` } })).id;
    const [d1, d2] = [await lotId('D1'), await lotId('D2')];
    await api('PATCH', `/inventory/lots/${d1}`, { ...A(), body: { expirationDate: days(200), removalDate: days(170) } });
    await api('PATCH', `/inventory/lots/${d2}`, { ...A(), body: { expirationDate: days(20), removalDate: days(10) } });
    const bom = await api('POST', '/manufacturing/boms', { ...A(), body: { code: `COAT-${TAG}`, type: 'SUBCONTRACT', productId: coat, quantity: 1, uomId: ctx.pcs, subcontractorIds: [ctx.tailor], lines: [{ componentId: dye, quantity: 2, uomId: ctx.pcs }] } });
    ok(bom, 'coat bom');
    const sent = await api('POST', '/manufacturing/subcontracting/resupply', { ...A(), body: { bomId: bom.data.id, subcontractorId: ctx.tailor, quantity: 7, sourceLocationId: ctx.rawLoc } }); // 14 dye: D2 (10) then D1 (4)
    ok(sent, 'resupply lots');
    assert.deepEqual(sent.data.lines.map((l) => [l.lotNumber, l.quantity]), [[`D2-${TAG}`, '10.0000'], [`D1-${TAG}`, '4.0000']]);
    const po = await api('POST', '/purchase/orders', { ...A(), body: { vendorId: ctx.tailor, lines: [{ productId: coat, quantity: 7, uomId: ctx.pcs, unitPrice: 30000 }] } });
    ok(po, 'po');
    ok(await api('POST', `/purchase/orders/${po.data.id}/confirm`, A()), 'confirm');
    const receipt = await prisma.stockOperation.findFirstOrThrow({ where: { purchaseOrderId: po.data.id, type: 'RECEIPT' } });
    const rd = (await api('GET', `/inventory/operations/${receipt.id}`, A())).data;
    ok(await api('POST', `/inventory/operations/${receipt.id}/validate`, { ...A(), body: { version: rd.version, lines: rd.lines.map((l) => ({ lineId: l.id, doneQuantity: 7 })) } }), 'validate');
    const mo = await prisma.mrpProduction.findFirstOrThrow({ where: { companyId: ctx.hqId, origin: receipt.documentNumber }, include: { components: { include: { lots: true } } } });
    assert.deepEqual(mo.components[0].lots.map((x) => Number(x.quantity)).sort((a, b) => a - b), [4, 10], 'the lots that were consumed are recorded');
    // the lot of the dye now shows where it went
    const gen = (await api('GET', `/manufacturing/productions/lot-genealogy/${d2}`, A())).data;
    assert.equal(gen.consumedIn[0].number, mo.number);
  });

  await t.test('24. The subcontract recipe cost includes the cheapest valid vendor price of its subcontractors', async () => {
    const price = (vendorId, unitPrice, extra = {}) => prisma.vendorProductPrice.create({ data: { tenantId: ctx.tenantId, companyId: ctx.hqId, vendorId, productId: ctx.shirt, uomId: ctx.pcs, minQuantity: 1, unitPrice, ...extra } });
    const bomCost = async () => (await api('GET', `/manufacturing/boms/${ctx.subBom.id}`, A())).data;
    assert.equal((await bomCost()).serviceCost, '0.00', 'no price yet: components only');
    await price(ctx.tailor, 12000);
    await price(ctx.otherVendor, 5000); // not a subcontractor of the recipe: ignored
    await price(ctx.tailor, 3000, { minQuantity: 50 }); // the tier needs 50 per run: ignored
    await price(ctx.tailor, 2000, { validTo: new Date(Date.now() - 86400000) }); // expired: ignored
    await price(ctx.tailor, 1000, { isActive: false }); // inactive: ignored
    const detail = await bomCost();
    assert.equal(detail.serviceCost, '12000.00');
    assert.equal(detail.materialCost, '10500.00', '2 x 5.000 + 5 x 100');
    assert.equal(detail.totalCost, '22500.00', 'components + the vendor price');
    assert.equal(detail.unitCost, '22500.0000');
    assert.equal((await api('GET', `/manufacturing/boms?productId=${ctx.shirt}`, A())).data.find((b) => b.id === ctx.subBom.id).totalCost, '22500.00');
    // a cheaper valid price wins
    await price(ctx.tailor, 11000);
    assert.equal((await bomCost()).serviceCost, '11000.00');
  });

  await t.test('25. Automatic resupply: confirming a purchase order sends the components that are missing', async () => {
    const vest = (await goods('Rompi')).id;
    const thread = (await goods('Benang')).id;
    const wh = await prisma.warehouse.findFirstOrThrow({ where: { tenantId: ctx.tenantId, companyId: ctx.hqId, isActive: true, stockLocationId: { not: null } }, orderBy: { createdAt: 'asc' } });
    const r = await api('POST', '/inventory/operations', { ...A(), body: { type: 'RECEIPT', destinationLocationId: wh.stockLocationId, lines: [{ productId: thread, uomId: ctx.pcs, plannedQuantity: 30, doneQuantity: 30 }] } });
    ok(r, 'stock of thread');
    ok(await api('POST', `/inventory/operations/${r.data.id}/validate`, { ...A(), body: { version: r.data.version } }), 'validate');
    const mk = (code, auto) => api('POST', '/manufacturing/boms', { ...A(), body: { code: `${code}-${TAG}`, type: 'SUBCONTRACT', productId: vest, quantity: 1, uomId: ctx.pcs, subcontractorIds: [ctx.tailor], autoResupply: auto, lines: [{ componentId: thread, quantity: 3, uomId: ctx.pcs }] } });
    assert.equal((await api('POST', '/manufacturing/boms', { ...A(), body: { code: `NOAUTO-${TAG}`, productId: vest, quantity: 1, uomId: ctx.pcs, autoResupply: true, lines: [{ componentId: thread, quantity: 1, uomId: ctx.pcs }] } })).status, 400, 'automatic resupply belongs to subcontract recipes');
    const bom = await mk('VEST', true);
    ok(bom, 'recipe with automatic resupply');
    assert.equal(bom.data.autoResupply, true);
    const confirmPo = async (qty) => {
      const po = await api('POST', '/purchase/orders', { ...A(), body: { vendorId: ctx.tailor, lines: [{ productId: vest, quantity: qty, uomId: ctx.pcs, unitPrice: 7000 }] } });
      ok(po, 'po');
      const c = await api('POST', `/purchase/orders/${po.data.id}/confirm`, A());
      ok(c, 'the order is confirmed whatever happens to the resupply');
      return po.data;
    };
    const vendorLoc = (await prisma.stockLocation.findFirstOrThrow({ where: { companyId: ctx.hqId, code: { startsWith: 'SUBCON/' }, name: { contains: `Penjahit ${TAG}` } } })).id;
    const heldBefore = await onHand(thread, vendorLoc);
    const sentBefore = await prisma.stockOperation.count({ where: { companyId: ctx.hqId, notes: { startsWith: 'Resupply PO/' } } });
    const po1 = await confirmPo(4);
    assert.equal(await onHand(thread, vendorLoc), heldBefore + 12, '3 per vest x 4 vests were sent');
    assert.equal(await prisma.stockOperation.count({ where: { companyId: ctx.hqId, notes: { startsWith: 'Resupply PO/' } } }), sentBefore + 1);
    const req = (await api('GET', `/manufacturing/subcontracting/purchase-orders/${po1.id}`, A())).data;
    assert.equal(req.vendorId, ctx.tailor);
    assert.deepEqual(req.lines[0].components.map((c) => [c.needed, c.atSubcontractor, c.toSend]), [['12.0000', '12.0000', '0.0000']], 'nothing left to send');

    // a second order: only what is missing is sent (the vendor already holds 12, 6 vests need 18)
    await confirmPo(6);
    assert.equal(await onHand(thread, vendorLoc), heldBefore + 12 + 18 - 12, 'only the shortfall of 6 was sent, on top of the 12 held');
    // not enough stock: the order is confirmed, nothing more is sent
    const before = await onHand(thread, vendorLoc);
    const big = await confirmPo(100000);
    assert.equal(await onHand(thread, vendorLoc), before, 'nothing could be sent');
    const need = (await api('GET', `/manufacturing/subcontracting/purchase-orders/${big.id}`, A())).data;
    assert.ok(Number(need.lines[0].components[0].toSend) > 0, 'the screen shows what is still to be sent');
    // a recipe without the flag sends nothing
    ok(await api('PUT', `/manufacturing/boms/${bom.data.id}`, { ...A(), body: { code: `VEST-${TAG}`, type: 'SUBCONTRACT', productId: vest, quantity: 1, uomId: ctx.pcs, subcontractorIds: [ctx.tailor], autoResupply: false, version: bom.data.version, lines: [{ componentId: thread, quantity: 3, uomId: ctx.pcs }] } }), 'switch it off');
    const heldNow = await onHand(thread, vendorLoc);
    await confirmPo(2);
    assert.equal(await onHand(thread, vendorLoc), heldNow, 'no automatic resupply for this recipe any more');
  });

  await t.test('26. Returning subcontracted goods sends them back to the subcontractor, not out of the company', async () => {
    const done = await prisma.mrpProduction.findFirstOrThrow({ where: { companyId: ctx.hqId, subcontractorId: ctx.tailor, origin: { startsWith: 'IN/' }, productId: ctx.shirt }, orderBy: { createdAt: 'asc' } });
    const receipt = await prisma.stockOperation.findUniqueOrThrow({ where: { id: done.produceOperationId }, include: { lines: true } });
    const poLineId = receipt.lines[0].purchaseOrderLineId;
    const received = async () => {
      const po = (await api('GET', `/purchase/orders/${receipt.purchaseOrderId}`, A())).data;
      return Number(po.lines.find((l) => l.id === poLineId).receivedQuantity);
    };
    const shirtsAt = (loc) => onHand(ctx.shirt, loc);
    const before = { goods: await shirtsAt(receipt.destinationLocationId), vendor: await shirtsAt(ctx.subLoc), received: await received() };
    assert.equal(before.received, 8, 'the order received 8 shirts');
    const valueBefore = await prisma.stockValuationLayer.aggregate({ where: { companyId: ctx.hqId, productId: ctx.shirt }, _sum: { totalValue: true } });

    const ret = await api('POST', `/inventory/operations/${receipt.id}/return`, { ...A(), body: { lines: [{ lineId: receipt.lines[0].id, quantity: 3 }] } });
    ok(ret, 'return');
    // an internal transfer to the subcontractor's own location (Odoo: the return wizard of mrp_subcontracting)
    assert.equal(ret.data.type, 'INTERNAL_TRANSFER');
    assert.equal(ret.data.destinationLocationId, ctx.subLoc);
    assert.equal(ret.data.sourceLocationId, receipt.destinationLocationId);
    assert.equal((await api('POST', `/inventory/operations/${receipt.id}/return`, { ...A(), body: { lines: [{ lineId: receipt.lines[0].id, quantity: 6 }] } })).status, 400, 'only 5 are left to return');
    const done2 = await api('POST', `/inventory/operations/${ret.data.id}/validate`, { ...A(), body: { version: ret.data.version, lines: ret.data.lines.map((l) => ({ lineId: l.id, doneQuantity: 3 })) } });
    ok(done2, 'validate the return');

    assert.equal(await shirtsAt(receipt.destinationLocationId), before.goods - 3, 'the goods left the warehouse');
    assert.equal(await shirtsAt(ctx.subLoc), before.vendor + 3, 'and are at the subcontractor, still ours');
    const valueAfter = await prisma.stockValuationLayer.aggregate({ where: { companyId: ctx.hqId, productId: ctx.shirt }, _sum: { totalValue: true } });
    assert.equal(Number(valueAfter._sum.totalValue), Number(valueBefore._sum.totalValue), 'nothing left the company: no value moved, no entry');
    assert.equal(await prisma.stockValuationLayer.count({ where: { operationId: ret.data.id } }), 0);
    assert.equal(await received(), 5, 'the quantity received on the order went down by the return');
    const req = (await api('GET', `/manufacturing/subcontracting/purchase-orders/${receipt.purchaseOrderId}`, A())).data;
    assert.equal(req.lines[0].received, '5.0000', 'the subcontracting screen agrees');
    assert.equal(req.lines[0].remaining, '3.0000');

    // a plain vendor return still leaves the company, and it also lowers what was received (it used to raise it)
    const plain = await prisma.stockOperation.findFirstOrThrow({ where: { companyId: ctx.hqId, type: 'RECEIPT', status: 'DONE', partnerId: ctx.otherVendor }, include: { lines: true }, orderBy: { createdAt: 'desc' } });
    const plainLine = plain.lines[0].purchaseOrderLineId;
    const receivedPlain = async () => Number((await api('GET', `/purchase/orders/${plain.purchaseOrderId}`, A())).data.lines.find((l) => l.id === plainLine).receivedQuantity);
    assert.equal(await receivedPlain(), 3);
    const back = await api('POST', `/inventory/operations/${plain.id}/return`, { ...A(), body: { lines: [{ lineId: plain.lines[0].id, quantity: 1 }] } });
    ok(back, 'a plain receipt is returned');
    assert.equal(back.data.type, 'DELIVERY', 'back to the vendor as a seller');
    ok(await api('POST', `/inventory/operations/${back.data.id}/validate`, { ...A(), body: { version: back.data.version, lines: back.data.lines.map((l) => ({ lineId: l.id, doneQuantity: 1 })) } }), 'validate the vendor return');
    assert.equal(await receivedPlain(), 2, 'received 3, returned 1: 2 are received');
  });

  await t.test('27. Holds are per lot: the lots held for an order are its lots, and nobody else can take them', async () => {
    const milk = (await goods('Susu Lot', { trackingMethod: 'LOT', useExpirationDate: true, expirationTimeDays: 30 })).id;
    const cheese = (await goods('Keju')).id;
    for (const l of ['L1', 'L2']) await receive(milk, 10, `${l}-${TAG}`);
    const lotId = async (n) => (await prisma.lotSerial.findFirstOrThrow({ where: { productId: milk, lotNumber: `${n}-${TAG}` } })).id;
    const [l1, l2] = [await lotId('L1'), await lotId('L2')];
    await api('PATCH', `/inventory/lots/${l1}`, { ...A(), body: { expirationDate: days(10), removalDate: days(5) } });
    await api('PATCH', `/inventory/lots/${l2}`, { ...A(), body: { expirationDate: days(100), removalDate: days(90) } });
    ok(await bomFor('BOM-CHE', cheese, milk, 1), 'bom');
    const lots = (c) => c.reservedLots.map((x) => [x.lotNumber, x.quantity]);

    // 8 are held from the lot that expires first; the next order gets the rest of it, then the next lot
    const mo1 = await confirm(await order(cheese, 8));
    assert.deepEqual(lots(mo1.components[0]), [[`L1-${TAG}`, '8.0000']]);
    const mo2 = await confirm(await order(cheese, 8));
    assert.deepEqual(lots(mo2.components[0]), [[`L1-${TAG}`, '2.0000'], [`L2-${TAG}`, '6.0000']]);
    assert.equal(mo2.components[0].reservedQuantity, '8.0000');
    assert.equal(await prisma.stockHold.count({ where: { sourceId: { in: [mo1.id, mo2.id] }, NOT: { lotId: null } } }), 3, 'one hold per lot');

    // a delivery of a held lot is refused, what is free on a lot is not
    const deliver = async (lotId, qty) => {
      const d = await api('POST', '/inventory/operations', { ...A(), body: { type: 'DELIVERY', sourceLocationId: ctx.rawLoc, lines: [{ productId: milk, uomId: ctx.pcs, plannedQuantity: qty, doneQuantity: qty }] } });
      ok(d, 'delivery');
      return api('POST', `/inventory/operations/${d.data.id}/validate`, { ...A(), body: { version: d.data.version, lines: d.data.lines.map((l) => ({ lineId: l.id, doneQuantity: qty, lotId })) } });
    };
    const refused = await deliver(l1, 1);
    assert.equal(refused.status, 400, 'lot L1 is held in full');
    assert.match(JSON.stringify(refused.data), /Insufficient stock for Lot/);
    assert.equal((await deliver(l2, 5)).status, 400, 'only 4 of L2 are free');
    ok(await deliver(l2, 4), 'the free part of L2 is delivered');

    // the free-lot suggestion leaves out what is held
    const sug = (await api('GET', `/inventory/lots/fefo?productId=${milk}&locationId=${ctx.rawLoc}&quantity=1`, A())).data;
    assert.equal(sug.picks.length, 0, 'nothing is free: all of L1 and the rest of L2 are held');
    assert.equal(sug.shortage, '1');

    // a lot that arrives later and expires earlier does not take over what was held
    await receive(milk, 10, `L0-${TAG}`);
    const l0 = await lotId('L0');
    await api('PATCH', `/inventory/lots/${l0}`, { ...A(), body: { expirationDate: days(3), removalDate: days(2) } });
    const sug2 = (await api('GET', `/inventory/lots/fefo?productId=${milk}&locationId=${ctx.rawLoc}&quantity=5`, A())).data;
    assert.deepEqual(sug2.picks.map((x) => [x.lotNumber, x.take]), [[`L0-${TAG}`, '5']], 'the free lot is suggested, not the held ones');
    const done1 = await api('POST', `/manufacturing/productions/${mo1.id}/done`, { ...A(), body: { version: mo1.version } });
    ok(done1, 'done');
    assert.deepEqual(done1.data.components[0].lots.map((x) => [x.lotNumber, x.quantity]), [[`L1-${TAG}`, '8.0000']], 'the held lot is consumed, not the newer lot that expires earlier');
    assert.deepEqual(done1.data.components[0].reservedLots, [], 'the holds end with the order');

    // an explicit lot that another order holds cannot be chosen
    const bad = await api('POST', `/manufacturing/productions/${mo2.id}/done`, { ...A(), body: { version: mo2.version, lots: [{ componentId: mo2.components[0].id, lots: [{ lotId: l0, quantity: 8 }] }] } });
    ok(bad, 'its own choice of a free lot is allowed');
    assert.deepEqual(bad.data.components[0].lots.map((x) => [x.lotNumber, x.quantity]), [[`L0-${TAG}`, '8.0000']]);

    // another order cannot choose a lot that is held for an open order
    const mo3 = await confirm(await order(cheese, 2));
    const mo4 = await confirm(await order(cheese, 1));
    const held4 = lots(mo4.components[0]);
    assert.ok(held4.length > 0);
    const stolen = await api('POST', `/manufacturing/productions/${mo3.id}/done`, { ...A(), body: { version: mo3.version, lots: [{ componentId: mo3.components[0].id, lots: [{ lotId: await lotId(held4[0][0].split('-')[0]), quantity: 2 }] }] } });
    assert.equal(stolen.status, 400, 'the lot held for the other order is not free');
    assert.match(JSON.stringify(stolen.data), /Insufficient stock for lot/);
    // cancelling frees the lots
    ok(await api('POST', `/manufacturing/productions/${mo4.id}/cancel`, { ...A(), body: { version: mo4.version, reason: 'test' } }), 'cancel');
    assert.equal(await prisma.stockHold.count({ where: { sourceId: mo4.id } }), 0);
  });

  await t.test('28. Planned labor of a partly produced order covers what was made; the backorder plans the rest', async () => {
    // 10 breads plan 30 minutes (60.000/h). The work order is finished without minutes (nothing was clocked), only 4 are made.
    const r = await api('POST', '/manufacturing/productions', { ...A(), body: { productId: ctx.bread, quantity: 10, componentLocationId: ctx.rawLoc, finishedLocationId: ctx.finLoc } });
    ok(r, 'order');
    let o = (await api('POST', `/manufacturing/productions/${r.data.id}/confirm`, { ...A(), body: { version: r.data.version } })).data;
    o = (await api('POST', `/manufacturing/productions/${o.id}/work-orders/${o.workOrders[0].id}/finish`, { ...A(), body: { version: o.version } })).data;
    assert.equal(o.workOrders[0].actualMinutes, '0.00', 'no minutes were invented for a work order nobody worked on');
    const done = await api('POST', `/manufacturing/productions/${o.id}/done`, { ...A(), body: { version: o.version, producedQuantity: 4, createBackorder: true } });
    ok(done, 'partial done');
    // 4 of 10 breads: 40% of 30 minutes = 12 minutes = 12.000 (it used to charge all 30 minutes = 30.000)
    assert.equal(done.data.laborCost, '12000.00');
    const next = (await api('GET', `/manufacturing/productions/${done.data.backorders[0].id}`, A())).data;
    assert.equal(next.workOrders[0].plannedMinutes, '18.00', 'the backorder plans the remaining 60%');
    assert.equal(Number(done.data.workOrders[0].plannedMinutes) * 0.4 + Number(next.workOrders[0].plannedMinutes), 30, 'the plan is charged once in total, not 1.5 times');
  });

  await t.test('29. Finished goods reach a delivery that waits for them', async () => {
    const reserved = async (opId) => Number((await prisma.stockReservation.aggregate({ where: { operationLine: { operationId: opId }, status: 'ACTIVE' }, _sum: { baseQuantity: true } }))._sum.baseQuantity ?? 0);
    const d = await api('POST', '/inventory/operations', { ...A(), body: { type: 'DELIVERY', sourceLocationId: ctx.finLoc, lines: [{ productId: ctx.bread, uomId: ctx.pcs, plannedQuantity: 100000 }] } });
    ok(d, 'delivery of far more bread than exists');
    const waiting = await api('POST', `/inventory/operations/${d.data.id}/ready`, { ...A(), body: { version: d.data.version } });
    ok(waiting, 'reserve');
    assert.equal(waiting.data.isWaiting, true);
    const before = await reserved(d.data.id);

    const r = await api('POST', '/manufacturing/productions', { ...A(), body: { productId: ctx.bread, quantity: 2, componentLocationId: ctx.rawLoc, finishedLocationId: ctx.finLoc } });
    ok(r, 'order');
    let o = (await api('POST', `/manufacturing/productions/${r.data.id}/confirm`, { ...A(), body: { version: r.data.version } })).data;
    o = (await api('POST', `/manufacturing/productions/${o.id}/work-orders/${o.workOrders[0].id}/finish`, { ...A(), body: { version: o.version } })).data;
    ok(await api('POST', `/manufacturing/productions/${o.id}/done`, { ...A(), body: { version: o.version } }), 'done');
    assert.equal(await reserved(d.data.id), before + 2, 'the 2 breads that were made are reserved by the waiting delivery');
    await api('POST', `/inventory/operations/${d.data.id}/cancel`, { ...A(), body: { version: (await api('GET', `/inventory/operations/${d.data.id}`, A())).data.version, reason: 'test' } });
  });

  // Security audit run-3: K1 (the expansion of nested kits is bounded) and K2 (the scrap cap of an order is one unit with the write-off)
  await t.test('K1. A kit tree that expands into too many lines is refused, and the BOM list stays readable', async () => {
    // 101 kits of 200 lines each, all under one finished product: 101 x 200 = 20,200 kit lines, above the allowance of 20,000
    const plain = [];
    for (let i = 0; i < 200; i++) plain.push((await goods(`KP${i}`, { internalReference: `MR-${TAG}-KP${i}` })).id);
    const kits = [];
    for (let i = 0; i < 101; i++) {
      const kit = await goods(`KT${i}`, { internalReference: `MR-${TAG}-KT${i}` });
      kits.push(kit.id);
      const res = await api('POST', '/manufacturing/boms', { ...A(), body: { code: `KIT-${i}-${TAG}`, productId: kit.id, quantity: 1, uomId: ctx.pcs, type: 'PHANTOM', lines: plain.map((componentId) => ({ componentId, quantity: 1, uomId: ctx.pcs })) } });
      ok(res, `kit ${i}`);
    }
    const top = await goods('KTOP', { internalReference: `MR-${TAG}-KTOP` });
    ok(await api('POST', '/manufacturing/boms', { ...A(), body: { code: `KTOP-${TAG}`, productId: top.id, quantity: 1, uomId: ctx.pcs, lines: kits.map((componentId) => ({ componentId, quantity: 1, uomId: ctx.pcs })) } }), 'finished bom');
    const started = Date.now();
    const refused = await api('POST', '/manufacturing/productions', { ...A(), body: { productId: top.id, quantity: 1, componentLocationId: ctx.rawLoc, finishedLocationId: ctx.finLoc } });
    assert.equal(refused.status, 400, 'an order whose kits expand beyond the allowance is refused');
    assert.match(JSON.stringify(refused.data), /too many lines/i);
    const list = await api('GET', '/manufacturing/boms', A());
    ok(list, 'the BOM list is still readable');
    assert.ok(Date.now() - started < 60_000, 'and it does not stall');
  });

  await t.test('K2. Parallel scrap requests cannot exceed what the order plans to use', async () => {
    const comp = await goods('SCRAPC', { internalReference: `MR-${TAG}-SCRC` });
    const fin = await goods('SCRAPF', { internalReference: `MR-${TAG}-SCRF` });
    await receive(comp.id, 100);
    ok(await bomFor('SCRAP', fin.id, comp.id, 10, 1), 'bom: 10 of the component per finished unit');
    const o = await confirm(await order(fin.id, 1));
    assert.equal(Number(o.components.find((c) => c.productId === comp.id).plannedQuantity), 10, 'the order plans 10');
    // eight requests for the whole planned quantity at once: only one may write it off
    const results = await Promise.all(Array.from({ length: 8 }, () => api('POST', `/manufacturing/productions/${o.id}/scrap`, { ...A(), body: { productId: comp.id, quantity: 10, reason: 'Tumpah' } })));
    const okCount = results.filter((r) => r.status >= 200 && r.status < 300).length;
    assert.equal(okCount, 1, `exactly one scrap request passes (got ${results.map((r) => r.status).join(',')})`);
    assert.ok(results.filter((r) => r.status < 200 || r.status >= 300).every((r) => r.status === 400), `the others are refused by the cap, not by an error (got ${results.map((r) => r.status).join(',')})`);
    const scrapped = await prisma.mrpProductionScrap.aggregate({ where: { productionId: o.id, productId: comp.id }, _sum: { quantity: true } });
    assert.equal(Number(scrapped._sum.quantity), 10, 'the recorded scrap is the cap, not 80');
    const stock = await onHand(comp.id, ctx.rawLoc);
    assert.equal(stock, 90, 'and only 10 units left the stock');
  });
  await t.test('X4. A scrap that finishes after the order was cancelled does not hold the components again', async () => {
    const comp = await goods('HOLDC', { internalReference: `MR-${TAG}-HLC` });
    const fin = await goods('HOLDF', { internalReference: `MR-${TAG}-HLF` });
    await receive(comp.id, 100);
    ok(await bomFor('HOLD', fin.id, comp.id, 10, 1), 'bom');
    const o = await confirm(await order(fin.id, 1));
    assert.equal(await prisma.stockHold.count({ where: { sourceType: 'MRP_PRODUCTION', sourceId: o.id } }) > 0, true, 'the confirmed order holds its components');
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    // a cancel holds the order and commits while the scrap is still running (its write-off takes about a second)
    const canceller = prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM mod_mrp_productions WHERE id = ${o.id} FOR UPDATE`;
      await tx.mrpProduction.update({ where: { id: o.id }, data: { status: 'CANCELLED' } });
      await sleep(3500);
    }, { timeout: 30000 });
    await sleep(300);
    const res = await api('POST', `/manufacturing/productions/${o.id}/scrap`, { ...A(), body: { productId: comp.id, quantity: 1, reason: 'Tumpah' } });
    await canceller;
    ok(res, 'the scrap itself went through');
    assert.equal(await prisma.stockHold.count({ where: { sourceType: 'MRP_PRODUCTION', sourceId: o.id } }), 0, 'a cancelled order holds nothing');
  });

  await t.test('Z28. A scrap claim left by a request that stopped does not hold scrap room for good, and a claim of a real write-off is linked to it', async () => {
    const comp = await goods('GHOSTC', { internalReference: `MR-${TAG}-GHC` });
    const fin = await goods('GHOSTF', { internalReference: `MR-${TAG}-GHF` });
    await receive(comp.id, 100);
    ok(await bomFor('GHOST', fin.id, comp.id, 10, 1), 'bom');
    const o = await confirm(await order(fin.id, 1));
    const uomId = (await prisma.mrpProductionComponent.findFirstOrThrow({ where: { productionId: o.id, productId: comp.id } })).uomId;
    const old = new Date(Date.now() - 20 * 60_000);
    const claim = (quantity, createdAt, tag) => prisma.mrpProductionScrap.create({ data: { productionId: o.id, productId: comp.id, quantity, uomId, scrapOrderId: `pending:${tag}-${TAG}`, totalCost: 0, createdAt } });

    // a claim that was left behind for the whole planned quantity (nothing was written off for it)
    const ghost = await claim(10, old, 'ghost');
    const scrap = (quantity) => api('POST', `/manufacturing/productions/${o.id}/scrap`, { ...A(), body: { productId: comp.id, quantity, reason: 'Tumpah' } });
    ok(await scrap(3), 'the room of the ghost claim is free again');
    assert.equal(await prisma.mrpProductionScrap.count({ where: { id: ghost.id } }), 0, 'the stale claim was dropped');

    // a claim in flight (fresh) is not shown as a scrap line
    const fresh = await claim(1, new Date(), 'fresh');
    const detail = (await api('GET', `/manufacturing/productions/${o.id}`, A())).data;
    assert.ok(detail.scraps.every((x) => x.scrapNumber !== ''), 'a pending claim is not listed as a scrap line');
    await prisma.mrpProductionScrap.delete({ where: { id: fresh.id } });

    // a stale claim whose write-off was posted (the link was lost): it is linked to that write-off, not dropped
    const real = await prisma.mrpProductionScrap.findFirstOrThrow({ where: { productionId: o.id, productId: comp.id, NOT: { scrapOrderId: { startsWith: 'pending:' } } } });
    await prisma.mrpProductionScrap.delete({ where: { id: real.id } });
    const lost = await claim(3, old, 'lost');
    ok(await scrap(1), 'the next scrap settles the claim');
    const settled = await prisma.mrpProductionScrap.findUniqueOrThrow({ where: { id: lost.id } });
    assert.equal(settled.scrapOrderId, real.scrapOrderId, 'the claim now points at the write-off that was posted for it');
  });
});
