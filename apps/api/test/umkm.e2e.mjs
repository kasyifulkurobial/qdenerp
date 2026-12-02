// Phase 14 — UMKM business applications E2E suite: product variants, retail price lists (+ POS), restaurant
// (tables, kitchen tickets, payment via POS), garment (size matrix → Sales, production), service projects.
//
//   DATABASE_URL=...nusa_erp_test API_URL=http://127.0.0.1:4100/api/v1 node --test test/umkm.e2e.mjs
// The four optional modules are installed for this run and disabled again afterwards, so other suites that
// disable their dependencies keep working.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';

const BASE_URL = process.env.API_URL || 'http://127.0.0.1:4100/api/v1';
if (!/_test\b|_test\?/.test(process.env.DATABASE_URL || '')) {
  throw new Error('umkm.e2e.mjs refuses to run: DATABASE_URL must point to an isolated *_test database.');
}
const prisma = new PrismaClient();
const TAG = Date.now().toString(36).slice(-5).toUpperCase();
const UMKM = ['retail', 'restaurant', 'garment', 'service-projects'];
// A past day unique to this run, so daily timesheet totals do not accumulate across reruns
const DAY = new Date(Date.UTC(2024, 0, 1) + (Math.floor(Date.now() / 1000) % 700) * 864e5).toISOString().slice(0, 10);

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
const success = (rs) => rs.filter((r) => r.status >= 200 && r.status < 300);

test('Nusa ERP — UMKM applications E2E (Phase 14)', async (t) => {
  const ctx = {};
  t.after(async () => {
    if (ctx.tenantId) {
      // Leave the optional apps off again: other suites disable their dependencies
      await prisma.priceList.updateMany({ where: { companyId: ctx.hqId, name: { endsWith: TAG } }, data: { isActive: false } });
      // JKT01 fixtures are removed: other suites expect that company to start without contacts
      if (ctx.jktCustomer) {
        await prisma.project.deleteMany({ where: { customerId: ctx.jktCustomer } });
        await prisma.contact.deleteMany({ where: { id: ctx.jktCustomer } });
      }
      await prisma.moduleInstallation.updateMany({ where: { tenantId: ctx.tenantId, moduleId: { in: UMKM } }, data: { status: 'DISABLED' } });
      await prisma.moduleInstallation.updateMany({ where: { tenantId: ctx.tenantId, moduleId: { in: ['pos', 'sales', 'contacts', 'products', 'inventory'] } }, data: { status: 'INSTALLED' } });
    }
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
  const receive = async (lines) => {
    const r = await api('POST', '/inventory/operations', { ...A(), body: { type: 'RECEIPT', destinationLocationId: ctx.loc, lines: lines.map(([productId, qty]) => ({ productId, uomId: ctx.pcs, plannedQuantity: qty, doneQuantity: qty })) } });
    ok(r, 'receipt');
    ok(await api('POST', `/inventory/operations/${r.data.id}/validate`, { ...A(), body: { version: r.data.version } }), 'validate receipt');
  };

  await t.test('01. Unauthenticated requests are rejected', async () => {
    for (const p of ['/product-variants/templates', '/retail/catalog', '/restaurant/orders', '/garment/models', '/projects']) {
      assert.equal((await api('GET', p)).status, 401, p);
    }
  });

  await t.test('02. Sessions, modules and fixtures', async () => {
    const admin = (await api('POST', '/auth/login', { body: { email: 'admin@nusa.erp', password: 'Admin123!' } })).data;
    ctx.admin = admin.token;
    ctx.tenantId = admin.session.tenant.id;
    ctx.hqId = admin.session.activeCompany.id;
    ctx.adminId = admin.session.user.id;
    const staff = (await api('POST', '/auth/login', { body: { email: 'staff@nusa.erp', password: 'Staff123!' } })).data;
    ctx.staff = staff.token;
    ctx.staffId = staff.session.user.id;
    ctx.jktId = staff.session.activeCompany.id;
    const adminJkt = (await api('POST', '/auth/login', { body: { email: 'admin@nusa.erp', password: 'Admin123!' } })).data;
    ctx.adminJkt = adminJkt.token;
    ok(await api('POST', '/auth/switch-company', { token: ctx.adminJkt, body: { companyId: ctx.jktId } }), 'switch');
    for (const moduleId of ['contacts', 'products', 'sales', 'inventory', 'invoicing', 'accounting', 'pos', ...UMKM]) {
      await prisma.moduleInstallation.upsert({
        where: { tenantId_moduleId: { tenantId: ctx.tenantId, moduleId } },
        update: { status: 'INSTALLED' },
        create: { tenantId: ctx.tenantId, moduleId, installedVersion: '1.0.0', status: 'INSTALLED' },
      });
    }
    // Price lists are company-wide state: start every run from none active (isolated test database only)
    await prisma.priceList.updateMany({ where: { companyId: ctx.hqId }, data: { isActive: false } });
    const uoms = await prisma.uom.findMany({ where: { tenantId: ctx.tenantId } });
    ctx.pcs = uoms.find((u) => u.symbol === 'pcs').id;
    ctx.svcUom = uoms.find((u) => u.symbol === 'service').id;
    ctx.customer = (await prisma.contact.create({ data: { tenantId: ctx.tenantId, companyId: ctx.hqId, type: 'COMPANY', name: `CV Seragam ${TAG}`, isCustomer: true } })).id;
    ctx.otherCustomer = (await prisma.contact.create({ data: { tenantId: ctx.tenantId, companyId: ctx.hqId, type: 'PERSON', name: `Lain ${TAG}`, isCustomer: true } })).id;
    ctx.jktCustomer = (await prisma.contact.create({ data: { tenantId: ctx.tenantId, companyId: ctx.jktId, type: 'PERSON', name: `JKT ${TAG}`, isCustomer: true } })).id;
    ctx.simple = (await prisma.product.create({ data: { tenantId: ctx.tenantId, companyId: ctx.hqId, name: `Produk Lama ${TAG}`, internalReference: `OLD-${TAG}`, baseUomId: ctx.pcs, salePrice: 5000 } })).id;

    const wh = await api('POST', '/inventory/warehouses', { ...A(), body: { name: `UMKM ${TAG}`, code: `U${TAG}` } });
    ok(wh, 'warehouse');
    ctx.warehouse = wh.data.id;
    ctx.loc = wh.data.stockLocationId;
    const journals = (await api('GET', '/accounting/journals', A())).data;
    const reg = await api('POST', '/pos/registers', { ...A(), body: { code: `R${TAG}`, name: `Kasir UMKM ${TAG}`, warehouseId: ctx.warehouse, stockLocationId: ctx.loc, cashJournalId: journals.find((j) => j.code === 'CSH').id, maxDiscountPercent: 0 } });
    ok(reg, 'register');
    ctx.register = reg.data.id;
    const reg2 = await api('POST', '/pos/registers', { ...A(), body: { code: `S${TAG}`, name: `Kasir Kedua ${TAG}`, warehouseId: ctx.warehouse, stockLocationId: ctx.loc, cashJournalId: journals.find((j) => j.code === 'CSH').id, maxDiscountPercent: 0 } });
    ctx.register2 = reg2.data.id;
    const session = await api('POST', '/pos/sessions', { ...A(), body: { registerId: ctx.register, openingCash: 0 } });
    ok(session, 'session');
    ctx.session = session.data.id;
    const methods = (await api('GET', '/pos/payment-methods', A())).data;
    ctx.cash = methods.find((m) => m.type === 'CASH').id;
    ctx.transfer = methods.find((m) => m.type === 'BANK_TRANSFER').id;
  });

  await t.test('03. Product variants: attributes, templates, bounded generation, uniqueness', async () => {
    const attr = (name, values) => api('POST', '/product-variants/attributes', { ...A(), body: { name, values } });
    let r = await attr(`Ukuran ${TAG}`, [{ name: 'S', code: 'S' }, { name: 'M', code: 'M' }, { name: 'L', code: 'L' }, { name: 'XL', code: 'XL' }]);
    ok(r, 'size attribute');
    const size = r.data.find((a) => a.name === `Ukuran ${TAG}`);
    ctx.size = size;
    r = await attr(`Warna ${TAG}`, [{ name: 'Merah', code: 'MRH' }, { name: 'Biru', code: 'BRU' }]);
    const color = r.data.find((a) => a.name === `Warna ${TAG}`);
    ctx.color = color;
    assert.equal((await attr(`Ukuran ${TAG}`, [{ name: 'X', code: 'X' }])).status, 409, 'attribute name unique');
    assert.equal((await attr(`Dup ${TAG}`, [{ name: 'A', code: 'A' }, { name: 'B', code: 'A' }])).status, 400, 'value codes unique');
    assert.equal((await api('POST', `/product-variants/attributes/${size.id}/values`, { ...A(), body: { name: 'M', code: 'MM' } })).status, 409, 'value name unique per attribute');
    ok(await api('POST', `/product-variants/attributes/${color.id}/values`, { ...A(), body: { name: 'Hitam', code: 'HTM' } }), 'add value');

    const tpl = await api('POST', '/product-variants/templates', { ...A(), body: { name: `Kaos Polo ${TAG}`, skuPrefix: `KP${TAG}`, productType: 'GOODS', baseUomId: ctx.pcs, salePrice: 85000, purchasePrice: 40000, attributeIds: [size.id, color.id] } });
    ok(tpl, 'template');
    ctx.template = tpl.data.id;
    assert.equal((await api('POST', '/product-variants/templates', { ...A(), body: { name: 'Duplikat', skuPrefix: `kp${TAG}`, productType: 'GOODS', baseUomId: ctx.pcs, salePrice: 1, purchasePrice: 1, attributeIds: [size.id] } })).status, 409, 'SKU prefix unique');

    const v = (s, c) => ({ selections: [{ attributeId: size.id, valueIds: s }, { attributeId: color.id, valueIds: c }] });
    const ids = (attrDto, names) => names.map((n) => attrDto.values.find((x) => x.name === n).id);
    assert.equal((await api('POST', `/product-variants/templates/${ctx.template}/variants`, { ...A(), body: { selections: [{ attributeId: size.id, valueIds: ids(size, ['S']) }] } })).status, 400, 'every attribute must be selected');
    assert.equal((await api('POST', `/product-variants/templates/${ctx.template}/variants`, { ...A(), body: v(ids(color, ['Merah']), ids(color, ['Biru'])) })).status, 400, 'values must belong to the attribute');

    const g1 = await api('POST', `/product-variants/templates/${ctx.template}/variants`, { ...A(), body: v(ids(size, ['S', 'M', 'L']), ids(color, ['Merah', 'Biru'])) });
    ok(g1, 'generate');
    assert.deepEqual([g1.data.created, g1.data.skipped], [6, 0]);
    const g2 = await api('POST', `/product-variants/templates/${ctx.template}/variants`, { ...A(), body: v(ids(size, ['S', 'M', 'L', 'XL']), ids(color, ['Merah', 'Biru'])) });
    assert.deepEqual([g2.data.created, g2.data.skipped], [2, 6], 'existing combinations skipped');
    const variants = g2.data.template.variants;
    assert.equal(variants.length, 8);
    ctx.variant = (s, c) => variants.find((x) => x.values.some((y) => y.valueName === s) && x.values.some((y) => y.valueName === c));
    assert.equal(ctx.variant('M', 'Merah').sku, `KP${TAG}-M-MRH`);
    assert.equal(await prisma.product.count({ where: { templateId: ctx.template } }), 8);

    // Bounded: 11 × 10 = 110 > 100 combinations is refused
    const big1 = (await attr(`N1 ${TAG}`, Array.from({ length: 11 }, (_, i) => ({ name: `A${i}`, code: `A${i}` })))).data.find((a) => a.name === `N1 ${TAG}`);
    const big2 = (await attr(`N2 ${TAG}`, Array.from({ length: 10 }, (_, i) => ({ name: `B${i}`, code: `B${i}` })))).data.find((a) => a.name === `N2 ${TAG}`);
    const bigTpl = await api('POST', '/product-variants/templates', { ...A(), body: { name: `Besar ${TAG}`, skuPrefix: `BG${TAG}`, productType: 'GOODS', baseUomId: ctx.pcs, salePrice: 1, purchasePrice: 1, attributeIds: [big1.id, big2.id] } });
    const tooMany = await api('POST', `/product-variants/templates/${bigTpl.data.id}/variants`, { ...A(), body: { selections: [{ attributeId: big1.id, valueIds: big1.values.map((x) => x.id) }, { attributeId: big2.id, valueIds: big2.values.map((x) => x.id) }] } });
    assert.equal(tooMany.status, 400, 'combination limit');
    // Concurrent generation of the same combinations never duplicates a variant
    const race = await Promise.all([1, 2, 3].map(() => api('POST', `/product-variants/templates/${bigTpl.data.id}/variants`, { ...A(), body: { selections: [{ attributeId: big1.id, valueIds: big1.values.slice(0, 3).map((x) => x.id) }, { attributeId: big2.id, valueIds: big2.values.slice(0, 2).map((x) => x.id) }] } })));
    assert.ok(success(race).length >= 1);
    assert.equal(await prisma.product.count({ where: { templateId: bigTpl.data.id } }), 6, 'exactly one variant per combination');

    // Existing simple products are untouched and variants are ordinary products
    const simple = await api('GET', `/products/${ctx.simple}`, A());
    ok(simple, 'simple product still readable');
    assert.equal((await api('GET', `/product-variants/products/${ctx.simple}`, A())).data.templateId, null);
    const info = await api('GET', `/product-variants/products/${ctx.variant('M', 'Merah').productId}`, A());
    assert.equal(info.data.siblingCount, 8);
    ok(await api('GET', `/products/${ctx.variant('M', 'Merah').productId}`, A()), 'variant is a product');
    assert.equal((await api('POST', '/product-variants/templates', { token: ctx.staff, body: { name: 'Staff', skuPrefix: `ST${TAG}`, productType: 'GOODS', baseUomId: ctx.pcs, salePrice: 1, purchasePrice: 1, attributeIds: [size.id] } })).status, 400, 'staff in JKT01 cannot use HQ attributes');
  });

  await t.test('04. Retail price lists: deterministic precedence, ambiguity, POS integration', async () => {
    const A1 = ctx.variant('S', 'Merah').productId; // product fixed in company list
    const B1 = ctx.variant('M', 'Merah').productId; // register list beats company list
    const C1 = ctx.variant('L', 'Biru').productId; // template discount only
    const list = (body) => api('POST', '/retail/price-lists', { ...A(), body: { isActive: true, ...body } });
    const company = await list({ name: `Umum ${TAG}`, priority: 10, items: [{ templateId: ctx.template, discountPercent: 10 }, { productId: A1, fixedPrice: 70000 }] });
    ok(company, 'company list');
    assert.equal((await list({ name: `Bentrok ${TAG}`, priority: 10, items: [] })).status, 409, 'same scope + priority + overlapping dates is ambiguous');
    ok(await list({ name: `Q1 ${TAG}`, priority: 20, startDate: '2020-01-01', endDate: '2020-03-31', items: [{ productId: B1, fixedPrice: 1 }] }), 'dated list');
    ok(await list({ name: `Q2 ${TAG}`, priority: 20, startDate: '2020-04-01', endDate: '2020-06-30', items: [] }), 'same priority, non-overlapping period allowed');
    assert.equal((await list({ name: `Q1b ${TAG}`, priority: 20, startDate: '2020-03-15', endDate: '2020-04-15', items: [] })).status, 409, 'overlapping dated lists rejected');
    ok(await list({ name: `Kedaluwarsa ${TAG}`, priority: 99, startDate: '2021-01-01', endDate: '2021-01-31', items: [{ productId: B1, fixedPrice: 2 }] }), 'expired list');
    ok(await list({ name: `Kasir ${TAG}`, priority: 1, registerId: ctx.register, items: [{ productId: B1, fixedPrice: 60000 }] }), 'register list');
    assert.equal((await list({ name: `Ganda ${TAG}`, priority: 3, items: [{ productId: A1, fixedPrice: 1 }, { productId: A1, discountPercent: 5 }] })).status, 400, 'duplicate target');
    assert.equal((await list({ name: `Dua ${TAG}`, priority: 4, items: [{ productId: A1, fixedPrice: 1, discountPercent: 5 }] })).status, 400, 'fixed xor discount');
    assert.equal((await api('POST', '/retail/price-lists', { token: ctx.staff, body: { name: 'X', priority: 1, isActive: true, items: [] } })).status, 403, 'employee cannot manage price lists');

    const preview = async (productId, registerId) => (await api('GET', `/retail/price-preview?productId=${productId}${registerId ? `&registerId=${registerId}` : ''}`, A())).data;
    assert.deepEqual([(await preview(A1)).price, (await preview(A1)).rule], ['70000.00', 'PRODUCT_FIXED'], 'product item beats template item');
    assert.deepEqual([(await preview(B1, ctx.register)).price, (await preview(B1, ctx.register)).priceListName], ['60000.00', `Kasir ${TAG}`], 'register-scoped list first');
    assert.equal((await preview(B1, ctx.register2)).price, '76500.00', 'other register: company template discount (85000 − 10%)');
    assert.equal((await preview(C1)).rule, 'TEMPLATE_DISCOUNT');
    assert.equal((await preview(ctx.simple)).rule, 'MASTER', 'unlisted product keeps the master price');

    // POS charges the resolved price, never a client price
    await receive([[B1, 5]]);
    const cat = await api('GET', `/pos/registers/${ctx.register}/catalog?search=KP${TAG}-M-MRH`, A());
    assert.equal(cat.data.items[0].salePrice, '60000.00');
    const sale = await api('POST', '/pos/orders', { ...A(), body: { idempotencyKey: randomUUID(), sessionId: ctx.session, lines: [{ productId: B1, quantity: 2 }], payments: [{ paymentMethodId: ctx.cash, amount: 120000 }] } });
    ok(sale, 'POS sale');
    assert.equal(sale.data.totalAmount, '120000.00');
    assert.equal(sale.data.lines[0].priceListName, `Kasir ${TAG}`);
    const retail = await api('GET', `/retail/catalog?templateId=${ctx.template}&registerId=${ctx.register}`, A());
    const row = retail.data.find((x) => x.productId === B1);
    assert.deepEqual([row.price, row.onHand, row.variantLabel], ['60000.00', '3.0000', 'M / Merah']);
    const scan = await api('GET', `/retail/lookup?code=KP${TAG}-M-MRH`, A());
    assert.equal(scan.data.productId, B1);
  });

  await t.test('04b. A price-list minimum quantity is a condition of the price (below it the master price applies)', async () => {
    const master = Number((await prisma.product.findUniqueOrThrow({ where: { id: ctx.simple } })).salePrice);
    const created = await api('POST', '/retail/price-lists', { ...A(), body: { name: `Grosir ${TAG}`, priority: 55, isActive: true, items: [{ productId: ctx.simple, fixedPrice: 1, minQuantity: 10 }] } });
    ok(created, 'bulk list');
    try {
      await receive([[ctx.simple, 30]]);
      const sell = (quantity) => api('POST', '/pos/orders', { ...A(), body: { idempotencyKey: randomUUID(), sessionId: ctx.session, lines: [{ productId: ctx.simple, quantity }], payments: [{ paymentMethodId: ctx.cash, amount: 100000000 }] } });
      const one = await sell(1);
      ok(one, 'sale of one');
      assert.equal(Number(one.data.lines[0].unitPrice), master, 'one piece is not sold at the bulk price');
      assert.equal(one.data.lines[0].priceListName, null);
      const ten = await sell(10);
      ok(ten, 'sale of ten');
      assert.equal(Number(ten.data.lines[0].unitPrice), 1, 'from the minimum quantity the list price applies');
      // two lines of the same product add up to the minimum
      const split = await api('POST', '/pos/orders', { ...A(), body: { idempotencyKey: randomUUID(), sessionId: ctx.session, lines: [{ productId: ctx.simple, quantity: 6 }, { productId: ctx.simple, quantity: 5 }], payments: [{ paymentMethodId: ctx.cash, amount: 100000000 }] } });
      ok(split, 'two lines');
      assert.equal(Number(split.data.lines[0].unitPrice), 1);
    } finally {
      await prisma.priceListItem.deleteMany({ where: { priceListId: created.data.id } }).catch(() => {});
      await prisma.priceList.updateMany({ where: { id: created.data.id }, data: { isActive: false } }).catch(() => {});
    }
  });

  await t.test('05. Restaurant: tables, concurrent seating, kitchen tickets, payment via POS', async () => {
    const area = await api('POST', '/restaurant/areas', { ...A(), body: { name: `Indoor ${TAG}` } });
    ok(area, 'area');
    const areaId = area.data.find((a) => a.name === `Indoor ${TAG}`).id;
    let tables = await api('POST', '/restaurant/tables', { ...A(), body: { areaId, name: `T1-${TAG}`, capacity: 4 } });
    tables = await api('POST', '/restaurant/tables', { ...A(), body: { areaId, name: `T2-${TAG}`, capacity: 2 } });
    const t1 = tables.data.find((x) => x.name === `T1-${TAG}`).id;
    const t2 = tables.data.find((x) => x.name === `T2-${TAG}`).id;
    assert.equal((await api('POST', '/restaurant/tables', { ...A(), body: { areaId, name: `T1-${TAG}`, capacity: 4 } })).status, 409);
    ctx.nasi = (await prisma.product.create({ data: { tenantId: ctx.tenantId, companyId: ctx.hqId, name: `Nasi Goreng ${TAG}`, baseUomId: ctx.svcUom, productType: 'SERVICE', salePrice: 25000 } })).id;
    ctx.teh = (await prisma.product.create({ data: { tenantId: ctx.tenantId, companyId: ctx.hqId, name: `Es Teh ${TAG}`, internalReference: `TEH-${TAG}`, baseUomId: ctx.pcs, salePrice: 5000 } })).id;
    await receive([[ctx.teh, 10]]);

    assert.equal((await api('POST', '/restaurant/orders', { ...A(), body: { type: 'TAKEAWAY', registerId: ctx.register, tableId: t1 } })).status, 400);
    assert.equal((await api('POST', '/restaurant/orders', { ...A(), body: { type: 'DINE_IN', registerId: ctx.register } })).status, 400, 'dine-in needs a table');
    const order = await api('POST', '/restaurant/orders', { ...A(), body: { type: 'DINE_IN', registerId: ctx.register, tableId: t1, guestCount: 3 } });
    ok(order, 'order');
    assert.equal((await api('POST', '/restaurant/orders', { ...A(), body: { type: 'DINE_IN', registerId: ctx.register, tableId: t1 } })).status, 409, 'occupied table');
    const race = await Promise.all([1, 2, 3, 4].map(() => api('POST', '/restaurant/orders', { ...A(), body: { type: 'DINE_IN', registerId: ctx.register, tableId: t2 } })));
    assert.equal(success(race).length, 1, `exactly one concurrent seating wins: ${race.map((r) => r.status)}`);
    assert.equal(await prisma.restaurantOrder.count({ where: { tableId: t2, status: 'OPEN' } }), 1, 'losers left no order behind');

    let o = order.data;
    o = (await api('PUT', `/restaurant/orders/${o.id}/lines`, { ...A(), body: { version: o.version, lines: [{ productId: ctx.nasi, quantity: 2, note: 'pedas' }, { productId: ctx.teh, quantity: 3 }] } })).data;
    assert.equal(o.estimatedTotal, '65000.00');
    const key = randomUUID();
    const sent = await api('POST', `/restaurant/orders/${o.id}/send`, { ...A(), body: { version: o.version, sendKey: key } });
    ok(sent, 'send');
    assert.equal(sent.data.tickets.length, 1);
    assert.equal(sent.data.tickets[0].lines.length, 2);
    ok(await api('POST', `/restaurant/orders/${o.id}/send`, { ...A(), body: { version: o.version, sendKey: key } }), 'retry with same key');
    assert.equal(await prisma.kitchenTicket.count({ where: { orderId: o.id } }), 1, 'no duplicate ticket on retry');
    o = sent.data;
    assert.equal((await api('PUT', `/restaurant/orders/${o.id}/lines`, { ...A(), body: { version: o.version, lines: [{ id: o.lines[0].id, productId: ctx.nasi, quantity: 1 }, { id: o.lines[1].id, productId: ctx.teh, quantity: 3 }] } })).status, 400, 'sent quantities cannot be reduced');
    o = (await api('PUT', `/restaurant/orders/${o.id}/lines`, { ...A(), body: { version: o.version, lines: [{ id: o.lines[0].id, productId: ctx.nasi, quantity: 2 }, { id: o.lines[1].id, productId: ctx.teh, quantity: 4 }] } })).data;
    const burst = await Promise.all([1, 2, 3].map(() => api('POST', `/restaurant/orders/${o.id}/send`, { ...A(), body: { version: o.version, sendKey: randomUUID() } })));
    assert.equal(success(burst).length, 1, 'concurrent sends: only one ticket for the new quantity');
    assert.equal(await prisma.kitchenTicket.count({ where: { orderId: o.id } }), 2);

    const kitchen = await api('GET', '/restaurant/kitchen', A());
    const ticket = kitchen.data.find((x) => x.orderId === o.id && x.status === 'QUEUED');
    assert.equal((await api('POST', `/restaurant/tickets/${ticket.id}/status`, { ...A(), body: { version: ticket.version, status: 'SERVED' } })).status, 400, 'no skipping steps');
    let tk = (await api('POST', `/restaurant/tickets/${ticket.id}/status`, { ...A(), body: { version: ticket.version, status: 'PREPARING' } })).data;
    assert.equal((await api('POST', `/restaurant/tickets/${ticket.id}/status`, { ...A(), body: { version: ticket.version, status: 'READY' } })).status, 409, 'stale version');
    tk = (await api('POST', `/restaurant/tickets/${ticket.id}/status`, { ...A(), body: { version: tk.version, status: 'READY' } })).data;
    tk = (await api('POST', `/restaurant/tickets/${ticket.id}/status`, { ...A(), body: { version: tk.version, status: 'SERVED' } })).data;
    assert.equal(tk.status, 'SERVED');
    o = (await api('GET', `/restaurant/orders/${o.id}`, A())).data;
    assert.equal(o.status, 'OPEN', 'served food does not make an order paid');
    assert.equal(await onHand(ctx.teh, ctx.loc), 10, 'kitchen tickets never move stock');

    const paid = await api('POST', `/restaurant/orders/${o.id}/pay`, { ...A(), body: { version: o.version, sessionId: ctx.session, payments: [{ paymentMethodId: ctx.cash, amount: 100000 }] } });
    ok(paid, 'pay');
    assert.equal(paid.data.status, 'PAID');
    assert.equal(paid.data.posOrderStatus, 'COMPLETED');
    const posOrder = await prisma.posOrder.findUnique({ where: { id: paid.data.posOrderId } });
    assert.equal(cents(posOrder.totalAmount), cents(70000), 'POS priced 2×25000 + 4×5000');
    assert.equal(await onHand(ctx.teh, ctx.loc), 6, 'stock moved once, by POS, for the goods item');
    assert.equal((await prisma.restaurantTable.findUnique({ where: { id: t1 } })).activeOrderId, null, 'table released');
    assert.equal((await api('POST', `/restaurant/orders/${o.id}/pay`, { ...A(), body: { version: paid.data.version, sessionId: ctx.session, payments: [{ paymentMethodId: ctx.cash, amount: 100000 }] } })).status, 400, 'cannot pay twice');
    const link = await api('GET', `/restaurant/integrations/pos-orders/${paid.data.posOrderId}`, A());
    assert.deepEqual([link.data.orderId, link.data.ticketCount], [o.id, 2]);

    // Pending transfer: order stays open until the POS order completes
    const take = (await api('POST', '/restaurant/orders', { ...A(), body: { type: 'TAKEAWAY', registerId: ctx.register, customerName: 'Budi' } })).data;
    const take2 = (await api('PUT', `/restaurant/orders/${take.id}/lines`, { ...A(), body: { version: take.version, lines: [{ productId: ctx.nasi, quantity: 1 }] } })).data;
    const pending = await api('POST', `/restaurant/orders/${take.id}/pay`, { ...A(), body: { version: take2.version, sessionId: ctx.session, payments: [{ paymentMethodId: ctx.transfer, amount: 25000 }] } });
    ok(pending, 'pending pay');
    assert.deepEqual([pending.data.status, pending.data.posOrderStatus], ['OPEN', 'DRAFT']);
    assert.equal((await api('POST', `/restaurant/orders/${take.id}/cancel`, { ...A(), body: { version: pending.data.version, reason: 'Batal' } })).status, 400, 'cannot cancel while POS payment is pending');
    const pos = await api('GET', `/pos/orders/${pending.data.posOrderId}`, A());
    ok(await api('POST', `/pos/orders/${pos.data.id}/payments/${pos.data.payments[0].id}/verify`, { ...A(), body: { version: pos.data.version, reference: 'TRF-RST-1' } }), 'verify in POS');
    const settled = await api('POST', `/restaurant/orders/${take.id}/settle`, A());
    assert.equal(settled.data.status, 'PAID');
  });

  await t.test('06. Garment: models, size matrix → Sales quotation, production lifecycle', async () => {
    assert.equal((await api('POST', '/garment/models', { ...A(), body: { code: `G${TAG}`, name: 'Salah', templateId: ctx.template, sizeAttributeId: ctx.size.id } })).status, 400, 'template varies by colour too');
    const m = await api('POST', '/garment/models', { ...A(), body: { code: `G${TAG}`, name: `Seragam A ${TAG}`, templateId: ctx.template, sizeAttributeId: ctx.size.id, colorAttributeId: ctx.color.id } });
    ok(m, 'model');
    ctx.model = m.data;
    assert.deepEqual(m.data.matrix.sizes.map((s) => s.name), ['S', 'M', 'L', 'XL']);
    assert.deepEqual(m.data.matrix.colors.map((c) => c.name).sort(), ['Biru', 'Merah']);
    assert.equal(m.data.matrix.cells.filter((c) => c.productId).length, 8);
    const cell = (s, c) => ctx.variant(s, c).productId;
    const body = (extra = {}) => ({
      requestKey: randomUUID(),
      customerId: ctx.customer,
      cells: [{ productId: cell('S', 'Merah'), quantity: 10 }, { productId: cell('M', 'Merah'), quantity: 20 }, { productId: cell('L', 'Biru'), quantity: 0 }],
      sizePrices: [{ sizeValueId: ctx.size.values.find((v) => v.name === 'M').id, unitPrice: 90000 }],
      ...extra,
    });
    const path = `/garment/models/${m.data.id}/sales-orders`;
    assert.equal((await api('POST', path, { ...A(), body: body({ cells: [{ productId: ctx.simple, quantity: 1 }] }) })).status, 400, 'cells must be variants of the model');
    assert.equal((await api('POST', path, { ...A(), body: body({ cells: [{ productId: cell('S', 'Merah'), quantity: 0 }] }) })).status, 400, 'at least one quantity');
    assert.equal((await api('POST', path, { ...A(), body: body({ cells: [{ productId: cell('S', 'Merah'), quantity: -1 }] }) })).status, 400, 'no negative quantity');
    const b = body();
    const so = await api('POST', path, { ...A(), body: b });
    ok(so, 'matrix order');
    // 10 × 85000 (variant price) + 20 × 90000 (M override)
    assert.deepEqual([so.data.totalQuantity, so.data.totalAmount], ['30.0000', '2650000.00']);
    ctx.salesOrder = so.data.salesOrderId;
    const stored = await prisma.salesOrder.findUnique({ where: { id: so.data.salesOrderId }, include: { lines: true } });
    assert.equal(stored.lines.length, 2, 'zero cells are not ordered');
    assert.equal(stored.customerId, ctx.customer);
    const replay = await api('POST', path, { ...A(), body: b });
    assert.equal(replay.data.salesOrderId, so.data.salesOrderId, 'same request key returns the same quotation');
    const before = await prisma.salesOrder.count({ where: { customerId: ctx.customer } });
    const race = await Promise.all([1, 2, 3].map(() => api('POST', path, { ...A(), body: { ...b, requestKey: (ctx.raceKey ??= randomUUID()) } })));
    assert.ok(success(race).length >= 1);
    assert.equal(await prisma.salesOrder.count({ where: { customerId: ctx.customer } }), before + 1, 'concurrent duplicates create one quotation');

    const movesBefore = await prisma.stockMovement.count({ where: { productId: { in: [cell('S', 'Merah'), cell('M', 'Merah')] } } });
    const wo = await api('POST', '/garment/work-orders', { ...A(), body: { modelId: m.data.id, salesOrderId: ctx.salesOrder, responsibleId: ctx.adminId, dueDate: '2026-12-15', lines: [{ productId: cell('S', 'Merah'), plannedQuantity: 10 }, { productId: cell('M', 'Merah'), plannedQuantity: 20 }] } });
    ok(wo, 'work order');
    assert.equal((await api('POST', '/garment/work-orders', { ...A(), body: { modelId: m.data.id, responsibleId: ctx.staffId, lines: [{ productId: cell('S', 'Merah'), plannedQuantity: 1 }] } })).status, 400, 'responsible must belong to the company');
    let w = wo.data;
    assert.equal((await api('POST', `/garment/work-orders/${w.id}/status`, { ...A(), body: { version: w.version, status: 'COMPLETED' } })).status, 400, 'no skipping to completed');
    w = (await api('POST', `/garment/work-orders/${w.id}/status`, { ...A(), body: { version: w.version, status: 'PLANNED' } })).data;
    const lineS = w.lines.find((l) => l.productId === cell('S', 'Merah')).id; // planned 10
    const lineM = w.lines.find((l) => l.productId === cell('M', 'Merah')).id; // planned 20
    assert.equal((await api('POST', `/garment/work-orders/${w.id}/progress`, { ...A(), body: { version: w.version, note: 'Potong kain', lines: [{ lineId: lineS, quantity: 11 }] } })).status, 400, 'cannot exceed planned');
    w = (await api('POST', `/garment/work-orders/${w.id}/progress`, { ...A(), body: { version: w.version, note: 'Jahit batch 1', lines: [{ lineId: lineS, quantity: 10 }, { lineId: lineM, quantity: 5 }] } })).data;
    assert.deepEqual([w.status, w.completedQuantity], ['IN_PROGRESS', '15.0000']);
    const done = await Promise.all([1, 2].map(() => api('POST', `/garment/work-orders/${w.id}/status`, { ...A(), body: { version: w.version, status: 'COMPLETED' } })));
    assert.equal(success(done).length, 1, 'double completion: one wins');
    assert.ok([400, 409].includes(done.find((r) => r.status >= 300).status), 'the loser is rejected, not applied twice');
    w = (await api('GET', `/garment/work-orders/${w.id}`, A())).data;
    assert.equal(w.status, 'COMPLETED');
    assert.ok(w.logs.length >= 3, 'progress log kept');
    assert.equal(await prisma.stockMovement.count({ where: { productId: { in: [cell('S', 'Merah'), cell('M', 'Merah')] } } }), movesBefore, 'production posts no stock movement');
    const link = await api('GET', `/garment/integrations/sales-orders/${ctx.salesOrder}`, A());
    assert.deepEqual([link.data.workOrderCount, link.data.model.id], [1, m.data.id]);
  });

  await t.test('07. Service projects: CRUD, tasks/kanban, timesheets, approvals, links', async () => {
    const create = (body, token = ctx.admin) => api('POST', '/projects', { token, body });
    assert.equal((await create({ customerId: ctx.customer, title: 'Proyek X', ownerId: ctx.staffId })).status, 400, 'owner must be a company user');
    assert.equal((await create({ customerId: ctx.otherCustomer, title: 'Proyek X', salesOrderId: ctx.salesOrder })).status, 400, 'sales order of another customer');
    assert.equal((await create({ customerId: ctx.jktCustomer, title: 'Proyek X' })).status, 400, 'customer of another company');
    const p = await create({ customerId: ctx.customer, title: `Instalasi Jaringan ${TAG}`, ownerId: ctx.adminId, salesOrderId: ctx.salesOrder, startDate: '2026-10-01', dueDate: '2026-12-31' });
    ok(p, 'project');
    let project = p.data;
    assert.match(project.number, /^PRJ\/\d{4}\/\d{5}$/);
    assert.equal(project.invoiceCount, 0, 'invoice link through the sales order');
    const stale = await api('PUT', `/projects/${project.id}`, { ...A(), body: { customerId: ctx.customer, title: 'Ubah', version: project.version + 5 } });
    assert.equal(stale.status, 409, 'lost update prevented');
    project = (await api('PUT', `/projects/${project.id}`, { ...A(), body: { customerId: ctx.customer, title: project.title, status: 'ACTIVE', ownerId: ctx.adminId, salesOrderId: ctx.salesOrder, version: project.version } })).data;
    assert.equal(project.status, 'ACTIVE');
    const ms = await api('POST', `/projects/${project.id}/milestones`, { ...A(), body: { name: 'Survei', dueDate: '2026-10-31' } });
    const milestoneId = ms.data.milestones[0].id;

    const task = (title, extra = {}) => api('POST', `/projects/${project.id}/tasks`, { ...A(), body: { title, assigneeId: ctx.adminId, milestoneId, ...extra } });
    const t1 = (await task('Survei lokasi', { priority: 'HIGH' })).data;
    const t2 = (await task('Tarik kabel')).data;
    assert.equal((await task('Salah', { assigneeId: ctx.staffId })).status, 400, 'assignee must be a company user');
    let moved = await api('POST', `/projects/tasks/${t2.id}/move`, { ...A(), body: { version: t2.version, status: 'IN_PROGRESS', sortOrder: 0 } });
    ok(moved, 'move');
    assert.equal(moved.data.status, 'IN_PROGRESS');
    assert.equal((await api('POST', `/projects/tasks/${t2.id}/move`, { ...A(), body: { version: t2.version, status: 'DONE', sortOrder: 0 } })).status, 409, 'stale kanban move');
    moved = await api('POST', `/projects/tasks/${t1.id}/move`, { ...A(), body: { version: t1.version, status: 'DONE', sortOrder: 0 } });
    assert.ok(moved.data.completedAt, 'completion tracked');
    const list = (await api('GET', `/projects/${project.id}/tasks`, A())).data;
    assert.equal(list.find((x) => x.id === t2.id).status, 'IN_PROGRESS', 'move persisted');
    project = (await api('GET', `/projects/${project.id}`, A())).data;
    assert.deepEqual([project.taskCount, project.doneTaskCount, project.progress], [2, 1, 50]);

    const log = (body, token = ctx.admin, pid = project.id) => api('POST', `/projects/${pid}/time-entries`, { token, body: { idempotencyKey: randomUUID(), date: DAY, billable: true, description: 'Survei di lokasi', ...body } });
    const e1 = await log({ minutes: 120, taskId: t1.id });
    ok(e1, 'log time');
    const key = randomUUID();
    const r1 = await log({ minutes: 30, idempotencyKey: key });
    const r2 = await log({ minutes: 30, idempotencyKey: key });
    assert.equal(r1.data.id, r2.data.id, 'double submit returns the same entry');
    assert.equal((await log({ minutes: 1300 })).status, 400, 'daily total over 24 hours');
    assert.equal((await log({ minutes: 0 })).status, 400);
    assert.equal((await log({ minutes: 30, date: '2099-01-01' })).status, 400, 'no future dates');
    assert.equal((await api('POST', `/projects/time-entries/${e1.data.id}/status`, { ...A(), body: { version: e1.data.version, status: 'APPROVED' } })).status, 403, 'no self-approval');

    // JKT01: the employee logs time, the JKT admin approves
    const jkt = (await create({ customerId: ctx.jktCustomer, title: `Proyek JKT ${TAG}`, status: 'ACTIVE' }, ctx.adminJkt)).data;
    assert.equal((await create({ customerId: ctx.jktCustomer, title: 'Staff' }, ctx.staff)).status, 403, 'employee cannot create projects');
    const staffEntry = await log({ minutes: 60, description: 'Rapat' }, ctx.staff, jkt.id);
    ok(staffEntry, 'staff logs time');
    assert.equal((await api('POST', `/projects/time-entries/${staffEntry.data.id}/status`, { token: ctx.staff, body: { version: staffEntry.data.version, status: 'APPROVED' } })).status, 403);
    const approved = await api('POST', `/projects/time-entries/${staffEntry.data.id}/status`, { token: ctx.adminJkt, body: { version: staffEntry.data.version, status: 'APPROVED' } });
    assert.equal(approved.data.status, 'APPROVED');
    const mine = await api('GET', '/projects/time-entries', { token: ctx.staff });
    assert.ok(mine.data.items.every((x) => x.userId === ctx.staffId), 'employees see only their own time');
    const contact = await api('GET', `/projects/integrations/contacts/${ctx.customer}`, A());
    assert.equal(contact.data.count, 1);
  });

  await t.test('08. Company isolation across the new modules', async () => {
    const J = { token: ctx.adminJkt };
    assert.equal((await api('GET', `/product-variants/templates/${ctx.template}`, J)).status, 404);
    assert.equal((await api('GET', `/garment/models/${ctx.model.id}`, J)).status, 404);
    const lists = await api('GET', '/retail/price-lists', J);
    assert.ok(!lists.data.some((l) => l.name.endsWith(TAG)));
    assert.ok(!(await api('GET', '/restaurant/tables', J)).data.some((x) => x.name.endsWith(TAG)));
    assert.ok(!(await api('GET', '/projects', J)).data.items.some((x) => x.customerId === ctx.customer));
    assert.equal((await api('GET', `/retail/price-preview?productId=${ctx.simple}`, J)).status, 404);
  });

  await t.test('09. Module activation and dependencies', async () => {
    assert.equal((await api('POST', '/modules/pos/disable', A())).status, 400, 'POS is required by Retail and Restaurant');
    assert.equal((await api('POST', '/modules/sales/disable', A())).status, 400, 'Sales is required by Garment');
    ok(await api('POST', '/modules/restaurant/disable', A()), 'disable restaurant');
    assert.equal((await api('GET', '/restaurant/orders', A())).status, 403);
    ok(await api('POST', '/modules/restaurant/enable', A()), 'enable restaurant');
    ok(await api('POST', '/modules/retail/disable', A()), 'disable retail');
    const B1 = ctx.variant('M', 'Merah').productId;
    const cat = await api('GET', `/pos/registers/${ctx.register}/catalog?search=KP${TAG}-M-MRH`, A());
    assert.equal(cat.data.items[0].salePrice, '85000.00', 'without Retail, POS falls back to the master price');
    ok(await api('POST', '/modules/retail/enable', A()), 'enable retail');
    assert.equal((await api('GET', `/pos/registers/${ctx.register}/catalog?search=KP${TAG}-M-MRH`, A())).data.items[0].salePrice, '60000.00');
    void B1;
  });

  await t.test('10. Audit trail', async () => {
    const since = new Date(Date.now() - 3600e3);
    const actions = new Set((await prisma.auditLog.findMany({ where: { tenantId: ctx.tenantId, timestamp: { gte: since } }, select: { action: true } })).map((a) => a.action));
    for (const a of ['product.template.variants_generated', 'retail.pricelist.created', 'restaurant.order.created', 'restaurant.ticket.created', 'restaurant.ticket.status_changed', 'restaurant.order.charged', 'garment.matrix_order.created', 'garment.work_order.status_changed', 'project.created', 'project.task.moved', 'project.time.logged', 'project.time.approved']) {
      assert.ok(actions.has(a), `audit ${a}`);
    }
  });
});
