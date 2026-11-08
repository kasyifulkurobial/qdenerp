// Audit round 3: any-of permissions, sort keys, concurrent purchase transitions, ids of another company,
// product / unit guards, barcode clashes, and returns (permission and concurrency).
//
//   DATABASE_URL=...nusa_erp_test API_URL=http://127.0.0.1:4100/api/v1 node --test test/hardening-round3.e2e.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';

const BASE_URL = process.env.API_URL || 'http://127.0.0.1:4100/api/v1';
if (!/_test\b|_test\?/.test(process.env.DATABASE_URL || '')) {
  throw new Error('hardening-round3.e2e.mjs refuses to run: DATABASE_URL must point to an isolated *_test database.');
}

const prisma = new PrismaClient();
const TAG = Date.now().toString(36).slice(-5).toUpperCase();
let skuSeq = 0;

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

test('Hardening round 3 E2E', async (t) => {
  const ctx = {};
  const A = () => ({ token: ctx.admin });

  t.after(async () => {
    await prisma.$disconnect();
  });

  /** A user whose role holds exactly these permissions, signed in. */
  const userWith = async (name, permissionCodes) => {
    const role = await prisma.role.create({ data: { tenantId: ctx.tenantId, code: `${name}-${TAG}`.toLowerCase(), name: `${name} ${TAG}`, isSystem: false } });
    const perms = await prisma.permission.findMany({ where: { code: { in: permissionCodes } } });
    assert.equal(perms.length, permissionCodes.length, `permissions exist: ${permissionCodes}`);
    await prisma.rolePermission.createMany({ data: perms.map((p) => ({ roleId: role.id, permissionId: p.id })) });
    const email = `r3.${name}.${TAG}@nusa.erp`.toLowerCase();
    ok(await api('POST', '/users', { ...A(), body: { email, fullName: `R3 ${name}`, password: 'Round3Pass!', companyIds: [ctx.hq], roleCodes: [role.code] } }), `create ${name}`);
    const login = await api('POST', '/auth/login', { body: { email, password: 'Round3Pass!' } });
    ok(login, `login ${name}`);
    return login.data.token;
  };
  const goods = async (name, extra = {}) =>
    (await prisma.product.create({ data: { tenantId: ctx.tenantId, companyId: ctx.hq, name: `${name} ${TAG}`, internalReference: `R3-${TAG}-${++skuSeq}`, productType: 'GOODS', baseUomId: ctx.pcs, salePrice: 1000, purchasePrice: 500, ...extra } })).id;

  await t.test('0. Setup', async () => {
    const admin = (await api('POST', '/auth/login', { body: { email: 'admin@nusa.erp', password: 'Admin123!' } })).data;
    ctx.admin = admin.token;
    ctx.tenantId = admin.session.tenant.id;
    ctx.hq = admin.session.activeCompany.id;
    ctx.jkt = admin.session.companies.find((c) => c.companyCode === 'JKT01').companyId;
    for (const moduleId of ['contacts', 'products', 'sales', 'purchase', 'crm', 'inventory']) {
      await prisma.moduleInstallation.upsert({
        where: { tenantId_moduleId: { tenantId: ctx.tenantId, moduleId } },
        update: { status: 'INSTALLED' },
        create: { tenantId: ctx.tenantId, moduleId, installedVersion: '1.0.0', status: 'INSTALLED' },
      });
    }
    const pcs = await prisma.uom.findFirstOrThrow({ where: { tenantId: ctx.tenantId, symbol: 'pcs' } });
    ctx.pcs = pcs.id;
    ctx.pcsCategory = pcs.categoryId;
    ctx.partner = (await prisma.contact.create({ data: { tenantId: ctx.tenantId, companyId: ctx.hq, type: 'COMPANY', name: `Mitra R3 ${TAG}`, isCustomer: true, isVendor: true } })).id;
  });

  await t.test('1. Configuration shared by CRM and Sales is managed by whoever manages either of them', async () => {
    const crmManager = await userWith('crmmgr', ['crm.manage', 'crm.read']);
    const outsider = await userWith('outsider', ['contacts.read']);
    // crm.manage alone is enough for a tag, a utm source and a sales team (it used to need sales.manage too)
    ok(await api('POST', '/tags', { token: crmManager, body: { name: `Tag ${TAG}` } }), 'tag by a CRM manager');
    ok(await api('POST', '/sales-teams', { token: crmManager, body: { name: `Tim ${TAG}` } }), 'team by a CRM manager');
    assert.equal((await api('POST', '/tags', { token: outsider, body: { name: `Nope ${TAG}` } })).status, 403, 'neither permission: refused');
    // reading teams (members' names and emails) is for people who work with sales or CRM
    assert.equal((await api('GET', '/sales-teams', { token: outsider })).status, 403);
    assert.equal((await api('GET', '/sales-teams/users', { token: outsider })).status, 403);
    assert.equal((await api('GET', '/sales-teams', { token: crmManager })).status, 200, 'crm.read reads');
  });

  await t.test('2. Lists sort by the keys the screens send, and refuse any other', async () => {
    const get = (path) => api('GET', path, A());
    assert.equal((await get('/sales/orders?sortBy=customerName&sortOrder=asc')).status, 200, 'sorting by customer used to be a server error');
    assert.equal((await get('/sales/orders?sortBy=totalAmount')).status, 200);
    assert.equal((await get('/sales/orders?sortBy=passwordHash')).status, 400, 'an unknown key is refused');
    assert.equal((await get('/crm/leads?sortBy=expectedRevenue&sortOrder=asc')).status, 200);
    assert.equal((await get('/crm/leads?sortBy=nope')).status, 400);
    assert.equal((await get('/crm/opportunities?sortBy=title')).status, 200);
    assert.equal((await get('/contacts?sortBy=type')).status, 200);
    assert.equal((await get('/contacts?sortBy=nope')).status, 400);
    assert.equal((await get('/products?sortBy=nope')).status, 400);
    assert.equal((await get('/purchase/orders?sortBy=vendorName&sortOrder=asc')).status, 200);
    assert.equal((await get('/purchase/orders?sortBy=nope')).status, 400);
    assert.equal((await get('/purchase/orders?status=NOPE')).status, 400, 'an unknown status used to be a server error');
    assert.equal((await get('/purchase/orders?page=abc&limit=-3')).status, 200, 'bad numbers fall back to the defaults');
  });

  await t.test('3. Two confirm / cancel calls at once: one wins, the document is never flipped back', async () => {
    const product = await goods('Barang Balap');
    const mk = async () => {
      const po = await api('POST', '/purchase/orders', { ...A(), body: { vendorId: ctx.partner, lines: [{ productId: product, quantity: 1, uomId: ctx.pcs, unitPrice: 500 }] } });
      ok(po, 'create PO');
      return po.data.id;
    };
    const status = async (id) => (await api('GET', `/purchase/orders/${id}`, A())).data.status;

    const a = await mk();
    const twice = await Promise.all([api('POST', `/purchase/orders/${a}/confirm`, A()), api('POST', `/purchase/orders/${a}/confirm`, A())]);
    assert.equal(twice.filter((r) => r.status < 300).length, 1, `exactly one confirmation: ${twice.map((r) => r.status)}`);
    assert.equal(await status(a), 'CONFIRMED');

    const b = await mk();
    const race = await Promise.all([api('POST', `/purchase/orders/${b}/confirm`, A()), api('POST', `/purchase/orders/${b}/cancel`, { ...A(), body: { reason: 'Cancel race' } })]);
    // A confirmed order may be cancelled, so "confirm then cancel" and "cancel, confirm refused" are both fine; what must never
    // happen is the confirm landing after the cancel and flipping CANCELLED back to CONFIRMED
    assert.ok(race[1].status < 300, `the cancellation always succeeds: ${race.map((r) => r.status)}`);
    assert.equal(await status(b), 'CANCELLED', 'a cancelled order stays cancelled');
  });

  await t.test('4. An id of another company is refused, not connected', async () => {
    const foreignTag = await prisma.tag.create({ data: { tenantId: ctx.tenantId, companyId: ctx.jkt, name: `Tag Asing ${TAG}` } });
    const foreignCampaign = await prisma.utmCampaign.create({ data: { tenantId: ctx.tenantId, companyId: ctx.jkt, name: `Kampanye Asing ${TAG}` } });
    const foreignReason = await prisma.crmLostReason.create({ data: { tenantId: ctx.tenantId, companyId: ctx.jkt, name: `Alasan Asing ${TAG}` } });
    const product = await goods('Barang Asing');

    const line = [{ productId: product, quantity: 1, uomId: ctx.pcs, unitPrice: 1000 }];
    const create = await api('POST', '/sales/orders', { ...A(), body: { customerId: ctx.partner, tagIds: [foreignTag.id], lines: line } });
    assert.equal(create.status, 400, JSON.stringify(create.data));
    assert.match(JSON.stringify(create.data), /not found in the active company/);
    const own = await api('POST', '/sales/orders', { ...A(), body: { customerId: ctx.partner, lines: line } });
    ok(own, 'own order');
    const update = await api('PATCH', `/sales/orders/${own.data.id}`, { ...A(), body: { utmCampaignId: foreignCampaign.id } });
    assert.equal(update.status, 400, 'a foreign campaign on an order update');

    assert.equal((await api('POST', '/crm/leads', { ...A(), body: { title: `Lead ${TAG}`, utmCampaignId: foreignCampaign.id } })).status, 400, 'a foreign campaign on a lead');
    const opp = await api('POST', '/crm/opportunities', { ...A(), body: { title: `Opp ${TAG}`, expectedRevenue: 1000 } });
    ok(opp, 'opportunity');
    const lost = await api('POST', `/crm/opportunities/${opp.data.id}/lost`, { ...A(), body: { lostReasonId: foreignReason.id, lostReason: 'x' } });
    assert.equal(lost.status, 400, 'a foreign lost reason');
    assert.equal((await api('GET', `/crm/opportunities/${opp.data.id}`, A())).data.status, 'ACTIVE', 'the opportunity was not marked lost');
  });

  await t.test('5. A product with stock moves keeps its unit, tracking and type; a unit in use keeps its factor', async () => {
    const product = await goods('Barang Stok');
    const rec = await api('POST', '/inventory/operations', { ...A(), body: { type: 'RECEIPT', lines: [{ productId: product, uomId: ctx.pcs, plannedQuantity: 3 }] } });
    ok(rec, 'receipt');
    ok(await api('POST', `/inventory/operations/${rec.data.id}/validate`, { ...A(), body: { version: rec.data.version, lines: [{ lineId: rec.data.lines[0].id, doneQuantity: 3 }] } }), 'validate');
    const blocked = await api('PATCH', `/products/${product}`, { ...A(), body: { trackingMethod: 'LOT' } });
    assert.equal(blocked.status, 400, JSON.stringify(blocked.data));
    assert.match(JSON.stringify(blocked.data), /stock moves/);
    assert.equal((await api('PATCH', `/products/${product}`, { ...A(), body: { productType: 'SERVICE' } })).status, 400);
    ok(await api('PATCH', `/products/${product}`, { ...A(), body: { salePrice: 1500 } }), 'a price is not structural');
    const fresh = await goods('Barang Baru');
    ok(await api('PATCH', `/products/${fresh}`, { ...A(), body: { trackingMethod: 'LOT' } }), 'no stock moves yet: allowed');

    // a unit used on an order line cannot change its factor
    const dozen = await prisma.uom.create({ data: { tenantId: ctx.tenantId, categoryId: ctx.pcsCategory, name: `Lusin ${TAG}`, symbol: `ls${TAG}`.slice(0, 8), conversionFactor: 12, isBaseUnit: false } });
    const unused = await prisma.uom.create({ data: { tenantId: ctx.tenantId, categoryId: ctx.pcsCategory, name: `Gross ${TAG}`, symbol: `gr${TAG}`.slice(0, 8), conversionFactor: 144, isBaseUnit: false } });
    ok(await api('POST', '/purchase/orders', { ...A(), body: { vendorId: ctx.partner, lines: [{ productId: product, quantity: 1, uomId: dozen.id, unitPrice: 6000 }] } }), 'PO in dozens');
    const factor = await api('PATCH', `/uom/${dozen.id}`, { ...A(), body: { conversionFactor: 10 } });
    assert.equal(factor.status, 400, JSON.stringify(factor.data));
    assert.match(JSON.stringify(factor.data), /conversion factor/i);
    ok(await api('PATCH', `/uom/${unused.id}`, { ...A(), body: { conversionFactor: 100 } }), 'an unused unit may change');
  });

  await t.test('6. A product and a packaging cannot share a barcode; packagings follow products.update', async () => {
    const product = await goods('Barang Kemasan');
    const code = `BC${TAG}${Date.now() % 1000}`;
    ok(await api('POST', `/products/${product}/packagings`, { ...A(), body: { name: 'Dus', quantity: 6, barcode: code } }), 'packaging with a barcode');
    const other = await api('POST', '/products', { ...A(), body: { name: `Produk Kembar ${TAG}`, internalReference: `R3-DUP-${TAG}`, productType: 'GOODS', baseUomId: ctx.pcs, barcode: code } });
    assert.equal(other.status, 400, JSON.stringify(other.data));
    assert.match(JSON.stringify(other.data), /packaging/i);
    const plain = await goods('Barang Polos');
    assert.equal((await api('PATCH', `/products/${plain}`, { ...A(), body: { barcode: code } })).status, 400, 'the same on update');

    // products.update (the employee has it) is enough to manage packagings; products.manage never existed
    const staff = (await api('POST', '/auth/login', { body: { email: 'staff@nusa.erp', password: 'Staff123!' } })).data;
    const jktProduct = await prisma.product.create({ data: { tenantId: ctx.tenantId, companyId: staff.session.activeCompany.id, name: `Produk Staff ${TAG}`, internalReference: `R3-STF-${TAG}`, productType: 'GOODS', baseUomId: ctx.pcs, salePrice: 1, purchasePrice: 1 } });
    ok(await api('POST', `/products/${jktProduct.id}/packagings`, { token: staff.token, body: { name: 'Pak', quantity: 2 } }), 'an employee manages packagings');
  });

  await t.test('7. A return needs the permission of the document it creates, and two returns at once cannot over-return', async () => {
    const product = await goods('Barang Retur R3');
    const wh = await prisma.stockLocation.findFirstOrThrow({ where: { companyId: ctx.hq, type: 'INTERNAL', isActive: true } });
    const customer = await prisma.stockLocation.findFirstOrThrow({ where: { companyId: ctx.hq, type: 'CUSTOMER' } });
    const rec = await api('POST', '/inventory/operations', { ...A(), body: { type: 'RECEIPT', destinationLocationId: wh.id, lines: [{ productId: product, uomId: ctx.pcs, plannedQuantity: 10 }] } });
    ok(await api('POST', `/inventory/operations/${rec.data.id}/validate`, { ...A(), body: { version: rec.data.version, lines: [{ lineId: rec.data.lines[0].id, doneQuantity: 10 }] } }), 'stock');
    const del = await api('POST', '/inventory/operations', { ...A(), body: { type: 'DELIVERY', sourceLocationId: wh.id, destinationLocationId: customer.id, partnerId: ctx.partner, lines: [{ productId: product, uomId: ctx.pcs, plannedQuantity: 10, doneQuantity: 10 }] } });
    ok(del, 'delivery');
    const done = await api('POST', `/inventory/operations/${del.data.id}/validate`, { ...A(), body: { version: del.data.version } });
    ok(done, 'validate delivery');
    const lineId = done.data.operation.lines[0].id;

    const reader = await userWith('invreader', ['inventory.read']);
    const denied = await api('POST', `/inventory/operations/${del.data.id}/return`, { token: reader, body: { lines: [{ lineId, quantity: 1 }] } });
    assert.equal(denied.status, 403, 'inventory.read alone cannot create documents through a return');

    const both = await Promise.all([1, 2].map(() => api('POST', `/inventory/operations/${del.data.id}/return`, { ...A(), body: { lines: [{ lineId, quantity: 8 }] } })));
    assert.equal(both.filter((r) => r.status < 300).length, 1, `only one of two returns of 8 out of 10: ${both.map((r) => r.status)}`);
    const created = both.find((r) => r.status < 300);
    // validating a return cannot return more than it was created for
    const over = await api('POST', `/inventory/operations/${created.data.id}/validate`, { ...A(), body: { version: created.data.version, lines: [{ lineId: created.data.lines[0].id, doneQuantity: 9 }] } });
    assert.equal(over.status, 400, JSON.stringify(over.data));
    ok(await api('POST', `/inventory/operations/${created.data.id}/validate`, { ...A(), body: { version: created.data.version, lines: [{ lineId: created.data.lines[0].id, doneQuantity: 8 }] } }), 'validate within the quantity');
  });

  await t.test('8. The replenishment forecast counts RFQs already asked for; the moves analysis keeps both dates; lot filters page correctly', async () => {
    const product = await goods('Barang Reorder');
    const receiptType = await prisma.operationTypeConfig.findFirstOrThrow({ where: { companyId: ctx.hq, type: 'RECEIPT', isActive: true }, orderBy: { sequence: 'asc' } });
    const rule = await api('POST', '/inventory/reordering-rules', { ...A(), body: { productId: product, locationId: receiptType.defaultDestinationLocationId, vendorId: ctx.partner, minQuantity: 10, maxQuantity: 30, multipleQuantity: 1 } });
    ok(rule, 'reordering rule');
    const mine = async () => ((await api('GET', '/inventory/replenishment', A())).data ?? []).find((s) => s.ruleId === rule.data.id);
    const before = await mine();
    assert.ok(before, 'with no stock the rule asks for goods');
    assert.equal(Number(before.toOrderQuantity), 30);
    ok(await api('POST', '/inventory/replenishment/order', { ...A(), body: { items: [{ ruleId: rule.data.id }] } }), 'run the replenishment');
    // the RFQ is not confirmed yet: it still counts as stock on its way, so running it again must not ask for the goods twice
    assert.equal(await mine(), undefined, 'the quotation already covers the need');

    // both dates of a range are applied (the start date used to be lost)
    const future = await api('GET', '/inventory/reports/moves-analysis?startDate=2099-01-01&endDate=2099-12-31', A());
    ok(future, 'moves analysis');
    assert.equal(future.data.productBreakdown.length, 0, 'nothing moved in 2099, even though the end date alone would have matched everything');
    const today = new Date().toISOString().slice(0, 10);
    const day = await api('GET', `/inventory/reports/moves-analysis?startDate=${today}&endDate=${today}`, A());
    ok(day, 'moves analysis of today');
    assert.ok(day.data.productBreakdown.length > 0, 'a date without a time covers its whole day');

    // an expiry status filters the query, not the page: every row of the page has the status and the total matches
    const soon = await api('GET', '/inventory/lots?expirationStatus=EXPIRING_SOON&limit=5', A());
    ok(soon, 'lots');
    assert.ok(soon.data.items.every((l) => l.expirationStatus === 'EXPIRING_SOON'));
    assert.ok(soon.data.items.length <= soon.data.total);
  });

  await t.test('9. A sales order edit made on an older copy is refused; without a version the old behaviour stays', async () => {
    const product = await goods('Barang Versi');
    const create = await api('POST', '/sales/orders', { ...A(), body: { customerId: ctx.partner, lines: [{ productId: product, quantity: 1, uomId: ctx.pcs, unitPrice: 1000 }] } });
    ok(create, 'order');
    const id = create.data.id;
    const v1 = create.data.version;
    const first = await api('PATCH', `/sales/orders/${id}`, { ...A(), body: { version: v1, customerReference: 'first editor' } });
    ok(first, 'edit on the current version');
    assert.ok(first.data.version > v1, 'saving moves the version');
    const stale = await api('PATCH', `/sales/orders/${id}`, { ...A(), body: { version: v1, customerReference: 'second editor, older copy' } });
    assert.equal(stale.status, 409, JSON.stringify(stale.data));
    assert.equal((await api('GET', `/sales/orders/${id}`, A())).data.customerReference, 'first editor', 'the first edit was not overwritten');
    const current = await api('PATCH', `/sales/orders/${id}`, { ...A(), body: { version: first.data.version, customerReference: 'second editor, reloaded' } });
    ok(current, 'edit after reloading');
    ok(await api('PATCH', `/sales/orders/${id}`, { ...A(), body: { customerReference: 'no version sent' } }), 'a client that sends no version is accepted');
  });

  await t.test('10. A purchase order receives into the warehouse chosen on it (Deliver To)', async () => {
    const wh = await api('POST', '/inventory/warehouses', { ...A(), body: { name: `Gudang Beli ${TAG}`, code: `GB${TAG}`.slice(0, 10) } });
    ok(wh, 'warehouse');
    const product = await goods('Barang Tujuan');
    const order = (extra = {}) => api('POST', '/purchase/orders', { ...A(), body: { vendorId: ctx.partner, lines: [{ productId: product, description: 'x', quantity: 3, uomId: ctx.pcs, unitPrice: 1000 }], ...extra } });
    const receiptOf = async (po) => {
      ok(await api('POST', `/purchase/orders/${po.id}/confirm`, { ...A(), body: { version: po.version } }), 'confirm');
      const link = await api('POST', `/inventory/integrations/purchase-orders/${po.id}/receipt`, A());
      ok(link, 'receipt');
      return (await api('GET', `/inventory/operations/${link.data.operation.id}`, A())).data;
    };

    const foreign = await prisma.warehouse.create({ data: { tenantId: ctx.tenantId, companyId: ctx.jkt, name: `Gudang Asing ${TAG}`, code: `GA${TAG}`.slice(0, 10) } });
    const refused = await order({ warehouseId: foreign.id });
    assert.equal(refused.status, 400, 'a warehouse of another company is refused');
    await prisma.warehouse.delete({ where: { id: foreign.id } });

    const chosen = await order({ warehouseId: wh.data.id });
    ok(chosen, 'order with a warehouse');
    assert.equal(chosen.data.warehouseId, wh.data.id);
    assert.equal(chosen.data.warehouseName, `Gudang Beli ${TAG}`);
    const receipt = await receiptOf(chosen.data);
    assert.equal(receipt.destinationLocationId, wh.data.stockLocationId, 'the goods are received into the warehouse of the order');

    const plain = await order();
    ok(plain, 'order without a warehouse');
    assert.equal(plain.data.warehouseId, null);
    const defaultReceipt = await receiptOf(plain.data);
    assert.notEqual(defaultReceipt.destinationLocationId, wh.data.stockLocationId, 'without a warehouse the default receiving warehouse is used');

    // The warehouse can be changed while the order is a draft, and cleared
    const draft = await order({ warehouseId: wh.data.id });
    const moved = await api('PUT', `/purchase/orders/${draft.data.id}`, { ...A(), body: { warehouseId: null } });
    ok(moved, 'clear the warehouse');
    assert.equal(moved.data.warehouseId, null);
  });

  await t.test('11. A vendor price is chosen by unit, currency, date and tier, and comes back per the unit asked for', async () => {
    const product = await goods('Barang Harga Vendor');
    const dozen = await prisma.uom.create({ data: { tenantId: ctx.tenantId, categoryId: ctx.pcsCategory, name: `Lusin V ${TAG}`, symbol: `lv${TAG}`.slice(0, 8), conversionFactor: 12, isBaseUnit: false } });
    const day = 86_400_000;
    const price = (extra) => api('POST', '/purchase/pricelists', { ...A(), body: { vendorId: ctx.partner, productId: product, minQuantity: 1, uomId: ctx.pcs, unitPrice: 1, currencyCode: 'IDR', ...extra } });
    const created = [];
    for (const body of [
      { uomId: dozen.id, minQuantity: 1, unitPrice: 12000 },
      { uomId: ctx.pcs, minQuantity: 10, unitPrice: 900 },
      { uomId: ctx.pcs, minQuantity: 1, unitPrice: 1, currencyCode: 'USD' },
      { uomId: ctx.pcs, minQuantity: 1, unitPrice: 500, validTo: new Date(Date.now() - day).toISOString() },
    ]) {
      const r = await price(body);
      ok(r, 'vendor price');
      created.push(r.data.id);
    }
    const suggest = async (quantity, extra = '') => {
      const r = await api('GET', `/purchase/pricelists/suggest?vendorId=${ctx.partner}&productId=${product}&quantity=${quantity}${extra}`, A());
      ok(r, 'suggest');
      return r.data;
    };
    const none = await api('GET', `/purchase/pricelists/suggest?vendorId=${ctx.partner}&productId=${product}&quantity=5&uomId=${ctx.pcs}`, A());
    assert.ok(!none.data, '5 pieces reach no tier: not a dozen, not 10 pieces; the expired and the foreign-currency prices are ignored');

    const tier = await suggest(12, `&uomId=${ctx.pcs}`);
    assert.equal(tier.unitPrice, '900', '12 pieces: the best tier is the 10-piece one');
    assert.equal(tier.uomId, ctx.pcs);

    const perDozen = await suggest(1, `&uomId=${dozen.id}`);
    assert.equal(perDozen.unitPrice, '10800', '900 per piece comes back as 10.800 per dozen');
    assert.equal(perDozen.uomId, dozen.id);

    const past = new Date(Date.now() - 2 * day).toISOString().slice(0, 10);
    const old = await suggest(5, `&uomId=${ctx.pcs}&date=${past}`);
    assert.equal(old.unitPrice, '500', 'two days ago the price that has since expired applied');

    assert.equal((await api('GET', `/purchase/pricelists/suggest?vendorId=${ctx.partner}&productId=${product}&uomId=not-a-uuid`, A())).status, 400);
    assert.equal((await api('GET', `/purchase/pricelists/suggest?vendorId=${ctx.partner}&productId=${product}&date=nonsense`, A())).status, 400);

    await prisma.vendorProductPrice.deleteMany({ where: { id: { in: created } } });
    await prisma.uom.delete({ where: { id: dozen.id } });
  });
});
