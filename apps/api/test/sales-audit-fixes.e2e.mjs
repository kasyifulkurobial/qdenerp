// Sales Odoo 19 Audit Fixes (P0/P1) E2E Suite
// Run via: API_URL=http://localhost:4100/api/v1 DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:5432/nusa_erp_test?schema=public node --test apps/api/test/sales-audit-fixes.e2e.mjs
import test from 'node:test';
import assert from 'node:assert/strict';

const BASE_URL = process.env.API_URL || 'http://localhost:4100/api/v1';

async function api(path, { method = 'GET', token, body } = {}) {
  const res = await fetch(`${BASE_URL}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  return { status: res.status, data };
}

test('Sales Odoo 19 Audit P0/P1 Fixes E2E', async (t) => {
  let token = '';
  let customerId = '';
  let pcsUomId = '';
  let dozenUomId = '';
  let dozenFactor = 1;
  let stockLocationId = '';
  const runId = `${Date.now().toString().slice(-5)}-${Math.floor(Math.random() * 1000)}`;

  await t.test('1. Login as admin and ensure required modules & lookups', async () => {
    const login = await api('/auth/login', {
      method: 'POST',
      body: { email: 'admin@nusa.erp', password: 'Admin123!' },
    });
    assert.equal(login.status, 200, `Login failed: ${JSON.stringify(login.data)}`);
    token = login.data.token;

    for (const modId of ['inventory', 'invoicing', 'retail']) {
      await api(`/modules/${modId}/install`, { method: 'POST', token });
    }

    const contacts = await api('/contacts?limit=10', { token });
    assert.equal(contacts.status, 200);
    customerId = contacts.data.data[0].id;

    const uoms = await api('/uom', { token });
    assert.equal(uoms.status, 200, `GET /uom failed: ${JSON.stringify(uoms.data)}`);
    const list = Array.isArray(uoms.data) ? uoms.data : uoms.data.data;
    const pcs = list.find((u) => Number(u.conversionFactor) === 1) || list[0];
    pcsUomId = pcs.id;
    const dozen = list.find((u) => u.categoryId === pcs.categoryId && Number(u.conversionFactor) >= 10);
    dozenUomId = dozen?.id ?? pcs.id;
    dozenFactor = dozen ? Number(dozen.conversionFactor) : 1;

    const locs = await api('/inventory/locations?type=INTERNAL', { token });
    assert.equal(locs.status, 200);
    const locList = Array.isArray(locs.data) ? locs.data : locs.data.data;
    stockLocationId =
      locList.find((l) => l.code === 'WH/STOCK')?.id ||
      locList.find((l) => String(l.code || '').endsWith('/STOCK'))?.id ||
      locList?.[0]?.id;
    assert.ok(stockLocationId, `Expected WH/STOCK internal location`);
  });

  await t.test('2. P0-1: Sales manifest navigation includes Subscriptions menus', async () => {
    const navRes = await api('/modules/navigation', { token });
    assert.equal(navRes.status, 200, `GET /modules/navigation failed: ${JSON.stringify(navRes.data)}`);
    const navGroups = Array.isArray(navRes.data) ? navRes.data : navRes.data.data || [];
    const salesGroups = navGroups.filter((g) => g.moduleId === 'sales' || String(g.id || '').startsWith('sales-'));
    assert.ok(salesGroups.length > 0, 'Sales navigation groups should be present');
    const allPaths = salesGroups.flatMap((g) => [g.path, ...(g.children ?? []).map((c) => c.path)]);
    assert.ok(allPaths.includes('/sales/subscriptions'), `Orders menu must expose /sales/subscriptions, got ${JSON.stringify(allPaths)}`);
    assert.ok(allPaths.includes('/sales/subscription-plans'), 'Configuration menu must expose /sales/subscription-plans');
    assert.ok(allPaths.includes('/sales/subscription-close-reasons'), 'Configuration menu must expose /sales/subscription-close-reasons');
  });

  await t.test('3. P1-3: confirmOrder rejects quotation with only NOTE/SECTION/OPTIONAL lines', async () => {
    const createRes = await api('/sales/orders', {
      method: 'POST',
      token,
      body: {
        customerId,
        lines: [
          { lineType: 'SECTION', description: 'Overview Section' },
          { lineType: 'NOTE', description: 'Terms note only' },
          {
            lineType: 'PRODUCT',
            isOptional: true,
            description: 'Optional add-on',
            quantity: 1,
            uomId: pcsUomId,
            unitPrice: 50000,
          },
        ],
      },
    });
    assert.equal(createRes.status, 201, `Draft creation failed: ${JSON.stringify(createRes.data)}`);

    const confirmRes = await api(`/sales/orders/${createRes.data.id}/confirm`, {
      method: 'POST',
      token,
    });
    assert.equal(confirmRes.status, 400, `Expected 400 confirming non-billable quotation, got ${confirmRes.status}`);
  });

  await t.test('4. P0-2: Custom costPrice persists on create/update and reloads on detail', async () => {
    const prod = await api('/products', {
      method: 'POST',
      token,
      body: {
        name: `Audit Cost Product ${runId}`,
        productType: 'SERVICE',
        baseUomId: pcsUomId,
        salePrice: 100000,
        purchasePrice: 40000,
        canBeSold: true,
        canBePurchased: false,
      },
    });
    assert.equal(prod.status, 201, `Product create failed: ${JSON.stringify(prod.data)}`);

    const createRes = await api('/sales/orders', {
      method: 'POST',
      token,
      body: {
        customerId,
        lines: [
          {
            lineType: 'PRODUCT',
            productId: prod.data.id,
            quantity: 2,
            uomId: pcsUomId,
            unitPrice: 100000,
            costPrice: 65000,
          },
        ],
      },
    });
    assert.equal(createRes.status, 201, `Order create failed: ${JSON.stringify(createRes.data)}`);
    assert.equal(Number(createRes.data.lines[0].costPrice), 65000, 'Custom costPrice must persist');
    assert.equal(Number(createRes.data.margin), 70000, 'Order margin = (2*100k) - (2*65k) = 70k');

    const fetched = await api(`/sales/orders/${createRes.data.id}`, { token });
    assert.equal(fetched.status, 200);
    assert.equal(Number(fetched.data.lines[0].costPrice), 65000, 'Reloaded detail must preserve costPrice snapshot');
  });

  await t.test('5. P1-4: Pricelist checks active/date validity and converts UoM for minQuantity tier', async () => {
    const prod = await api('/products', {
      method: 'POST',
      token,
      body: {
        name: `Audit Pricelist Prod ${runId}`,
        productType: 'SERVICE',
        baseUomId: pcsUomId,
        salePrice: 10000,
        purchasePrice: 5000,
        canBeSold: true,
        canBePurchased: false,
      },
    });
    assert.equal(prod.status, 201);

    const basePrio = 100 + Math.floor(Math.random() * 400);
    const plActive = await api('/retail/price-lists', {
      method: 'POST',
      token,
      body: {
        name: `Active Bulk PL ${runId}`,
        priority: basePrio,
        isActive: true,
        startDate: '2026-01-01',
        endDate: '2099-12-31',
        items: [{ productId: prod.data.id, minQuantity: 10, fixedPrice: 8000 }],
      },
    });
    assert.equal(plActive.status, 201, `PL active create failed: ${JSON.stringify(plActive.data)}`);

    const plExpired = await api('/retail/price-lists', {
      method: 'POST',
      token,
      body: {
        name: `Expired PL ${runId}`,
        priority: basePrio + 1,
        isActive: true,
        startDate: '2020-01-01',
        endDate: '2021-01-01',
        items: [{ productId: prod.data.id, minQuantity: 1, fixedPrice: 1000 }],
      },
    });
    assert.equal(plExpired.status, 201, `PL expired create failed: ${JSON.stringify(plExpired.data)}`);

    const soExpired = await api('/sales/orders', {
      method: 'POST',
      token,
      body: {
        customerId,
        priceListId: plExpired.data.id,
        quotationDate: '2026-12-01',
        lines: [{ lineType: 'PRODUCT', productId: prod.data.id, quantity: 2, uomId: pcsUomId }],
      },
    });
    assert.equal(soExpired.status, 201);
    assert.equal(Number(soExpired.data.lines[0].unitPrice), 10000, 'Expired pricelist must be ignored');

    if (dozenUomId !== pcsUomId && dozenFactor >= 10) {
      const soUom = await api('/sales/orders', {
        method: 'POST',
        token,
        body: {
          customerId,
          priceListId: plActive.data.id,
          quotationDate: '2026-12-01',
          lines: [{ lineType: 'PRODUCT', productId: prod.data.id, quantity: 1, uomId: dozenUomId }],
        },
      });
      assert.equal(soUom.status, 201);
      assert.equal(
        Number(soUom.data.lines[0].unitPrice),
        8000 * dozenFactor,
        `1 unit of factor ${dozenFactor} must qualify for minQuantity 10 tier`,
      );
    }
  });

  await t.test('6. P1-5: salesInvoicePolicy DELIVERED stays NOTHING until delivery is validated', async () => {
    const prod = await api('/products', {
      method: 'POST',
      token,
      body: {
        name: `Audit Delivered Policy ${runId}`,
        productType: 'GOODS',
        baseUomId: pcsUomId,
        salePrice: 50000,
        purchasePrice: 20000,
        salesInvoicePolicy: 'DELIVERED',
        canBeSold: true,
        canBePurchased: true,
      },
    });
    assert.equal(prod.status, 201, `Product create failed: ${JSON.stringify(prod.data)}`);
    assert.equal(prod.data.salesInvoicePolicy, 'DELIVERED');

    // Receive 10 units into stock
    const rec = await api('/inventory/operations', {
      method: 'POST',
      token,
      body: {
        type: 'RECEIPT',
        destinationLocationId: stockLocationId,
        lines: [{ productId: prod.data.id, uomId: pcsUomId, plannedQuantity: 10 }],
      },
    });
    assert.equal(rec.status, 201, `Receipt create failed: ${JSON.stringify(rec.data)}`);
    const valRec = await api(`/inventory/operations/${rec.data.id}/validate`, {
      method: 'POST',
      token,
      body: {
        version: rec.data.version,
        lines: [{ lineId: rec.data.lines[0].id, doneQuantity: 10 }],
      },
    });
    assert.ok(valRec.status === 200 || valRec.status === 201, `Receipt validate failed: ${JSON.stringify(valRec.data)}`);

    // Create & confirm SO for 3 units
    const so = await api('/sales/orders', {
      method: 'POST',
      token,
      body: {
        customerId,
        lines: [{ lineType: 'PRODUCT', productId: prod.data.id, quantity: 3, uomId: pcsUomId, unitPrice: 50000 }],
      },
    });
    assert.equal(so.status, 201);

    const confirmed = await api(`/sales/orders/${so.data.id}/confirm`, { method: 'POST', token });
    assert.equal(confirmed.status, 201, `Confirm failed: ${JSON.stringify(confirmed.data)}`);
    assert.equal(
      confirmed.data.invoiceStatus,
      'NOTHING',
      'DELIVERED policy order must start with invoiceStatus=NOTHING before delivery',
    );

    // Attempting regular invoice before delivery must fail (nothing delivered yet)
    const earlyInv = await api(`/invoicing/integrations/sales-orders/${so.data.id}/invoice`, {
      method: 'POST',
      token,
      body: { kind: 'REGULAR', basis: 'ORDERED', requestKey: `early-${runId}` },
    });
    assert.equal(earlyInv.status, 400, `Expected 400 invoicing DELIVERED product before shipment, got ${earlyInv.status}`);

    // Find auto-generated delivery via Inventory sales-order integration summary and validate it
    const summaryRes = await api(`/inventory/integrations/sales-orders/${so.data.id}`, { token });
    assert.equal(summaryRes.status, 200, `Summary failed: ${JSON.stringify(summaryRes.data)}`);
    const ops = summaryRes.data.operations || summaryRes.data.deliveries || [];
    assert.ok(ops.length > 0, `Delivery operation should be auto-created on SO confirm: ${JSON.stringify(summaryRes.data)}`);
    const delDetail = await api(`/inventory/operations/${ops[0].id}`, { token });
    assert.equal(delDetail.status, 200);
    const valDel = await api(`/inventory/operations/${ops[0].id}/validate`, {
      method: 'POST',
      token,
      body: {
        version: delDetail.data.version,
        lines: delDetail.data.lines.map((l) => ({ lineId: l.id, doneQuantity: Number(l.plannedQuantity) })),
      },
    });
    assert.ok(valDel.status === 200 || valDel.status === 201, `Delivery validate failed: ${JSON.stringify(valDel.data)}`);

    // Now SO invoiceStatus must automatically flip to TO_INVOICE
    const afterDelivery = await api(`/sales/orders/${so.data.id}`, { token });
    assert.equal(afterDelivery.status, 200);
    assert.equal(afterDelivery.data.invoiceStatus, 'TO_INVOICE', 'After delivery, DELIVERED policy order must flip to TO_INVOICE');

    // Creating regular invoice now succeeds for 3 units
    const invRes = await api(`/invoicing/integrations/sales-orders/${so.data.id}/invoice`, {
      method: 'POST',
      token,
      body: { kind: 'REGULAR', basis: 'ORDERED', requestKey: `after-${runId}` },
    });
    assert.equal(invRes.status, 201, `Invoicing after delivery failed: ${JSON.stringify(invRes.data)}`);

    const afterInv = await api(`/sales/orders/${so.data.id}`, { token });
    assert.equal(afterInv.data.invoiceStatus, 'INVOICED');
  });
});
