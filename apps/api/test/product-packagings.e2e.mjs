// Phase 18.5d — Product Packaging & Barcode Scanning E2E test suite.
//
// Runs against an API instance connected to an ISOLATED database:
//   DATABASE_URL=...nusa_erp_test PORT=4100 node dist/main.js
//   DATABASE_URL=...nusa_erp_test API_URL=http://127.0.0.1:4100/api/v1 node --test test/product-packagings.e2e.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { PrismaClient } from '@prisma/client';

process.env.DATABASE_URL = 'postgresql://postgres:postgres@127.0.0.1:5432/nusa_erp_test?schema=public';
const BASE_URL = process.env.API_URL || 'http://127.0.0.1:4100/api/v1';
if (!/_test\b|_test\?/.test(process.env.DATABASE_URL || '')) {
  throw new Error(
    'product-packagings.e2e.mjs refuses to run: DATABASE_URL must point to an isolated *_test database.',
  );
}

const prisma = new PrismaClient();
const TAG = Date.now().toString(36).slice(-5).toUpperCase();

async function api(method, path, { token, body } = {}) {
  const res = await fetch(`${BASE_URL}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const type = res.headers.get('content-type') || '';
  return {
    status: res.status,
    data: type.includes('application/json') ? await res.json() : await res.text(),
  };
}
const ok = (r, msg) =>
  assert.ok(
    r.status >= 200 && r.status < 300,
    `${msg}: HTTP ${r.status} ${JSON.stringify(r.data)}`,
  );

test('Nusa ERP — Product Packaging & Barcode Lookup (Phase 18.5d)', async (t) => {
  const ctx = {
    products: [],
    packagings: [],
  };

  t.after(async () => {
    if (ctx.packagings.length > 0) {
      await prisma.productPackaging.deleteMany({ where: { id: { in: ctx.packagings } } });
    }
    if (ctx.products.length > 0) {
      await prisma.productPackaging.deleteMany({ where: { productId: { in: ctx.products } } });
      await prisma.stockValuationLayer.deleteMany({ where: { productId: { in: ctx.products } } });
      await prisma.stockMovement.deleteMany({ where: { productId: { in: ctx.products } } });
      await prisma.stockOperationLine.deleteMany({ where: { productId: { in: ctx.products } } });
      await prisma.product.deleteMany({ where: { id: { in: ctx.products } } });
    }
    await prisma.$disconnect();
  });

  // 1. Auth Setup
  let token;
  let user;
  await t.test('Auth & Company Setup', async () => {
    const login = await api('POST', '/auth/login', {
      body: { email: 'admin@nusa.erp', password: 'Admin123!' },
    });
    ok(login, 'Admin login');
    token = login.data.token;
    user = {
      tenantId: login.data.session.tenant.id,
      activeCompanyId: login.data.session.activeCompany.id,
    };
    assert.ok(token, 'Has JWT token');
    assert.ok(user.activeCompanyId, 'Has active company ID');
  });

  // 2. Base UoM and Product Setup
  let baseUom;
  let product;
  const productBarcode = `ITEM-${TAG}`;
  await t.test('Create Goods Product with Base UoM', async () => {
    baseUom = await prisma.uom.findFirst({
      where: { tenantId: user.tenantId, symbol: 'pcs' },
    });
    if (!baseUom) {
      baseUom = await prisma.uom.findFirst({
        where: { tenantId: user.tenantId, isBaseUnit: true },
      });
    }
    assert.ok(baseUom, 'Base UoM found');

    const createdProd = await prisma.product.create({
      data: {
        tenantId: user.tenantId,
        companyId: user.activeCompanyId,
        name: `Air Mineral Test ${TAG}`,
        internalReference: `AM-${TAG}`,
        barcode: productBarcode,
        productType: 'GOODS',
        baseUomId: baseUom.id,
        salePrice: 5000,
        purchasePrice: 3500,
      },
    });
    product = createdProd;
    ctx.products.push(product.id);
    assert.ok(product.id, 'Product created');
  });

  // 3. Validation Tests
  await t.test('Validation: Rejects Zero or Negative Quantity', async () => {
    const res = await api('POST', `/products/${product.id}/packagings`, {
      token,
      body: {
        name: 'Invalid Pack',
        quantity: 0,
      },
    });
    assert.equal(res.status, 400, 'Should reject 0 quantity with HTTP 400');
  });

  // 4. Create Product Packaging
  let pack6;
  const pack6Barcode = `PACK6-${TAG}`;
  await t.test('Create Packaging: Pack isi 6', async () => {
    const res = await api('POST', `/products/${product.id}/packagings`, {
      token,
      body: {
        name: 'Pack isi 6',
        quantity: 6,
        barcode: pack6Barcode,
        isDefaultSales: false,
        isDefaultPurchase: false,
        sequence: 1,
      },
    });
    ok(res, 'Pack isi 6 created');
    pack6 = res.data;
    ctx.packagings.push(pack6.id);

    assert.equal(pack6.name, 'Pack isi 6');
    assert.equal(parseFloat(pack6.quantity), 6);
    assert.equal(pack6.barcode, pack6Barcode);
    assert.equal(pack6.productId, product.id);
  });

  let dus24;
  const dus24Barcode = `DUS24-${TAG}`;
  await t.test('Create Packaging: Dus isi 24 (Default Sales & Purchase)', async () => {
    const res = await api('POST', `/products/${product.id}/packagings`, {
      token,
      body: {
        name: 'Dus isi 24',
        quantity: 24,
        barcode: dus24Barcode,
        isDefaultSales: true,
        isDefaultPurchase: true,
        sequence: 2,
      },
    });
    ok(res, 'Dus isi 24 created');
    dus24 = res.data;
    ctx.packagings.push(dus24.id);

    assert.equal(dus24.name, 'Dus isi 24');
    assert.equal(parseFloat(dus24.quantity), 24);
    assert.equal(dus24.barcode, dus24Barcode);
    assert.equal(dus24.isDefaultSales, true);
    assert.equal(dus24.isDefaultPurchase, true);
  });

  // 5. Uniqueness Tests
  await t.test('Validation: Rejects Duplicate Packaging Name for Same Product', async () => {
    const res = await api('POST', `/products/${product.id}/packagings`, {
      token,
      body: {
        name: 'Pack isi 6',
        quantity: 6,
      },
    });
    assert.equal(res.status, 409, 'Should reject duplicate name with HTTP 409 Conflict');
  });

  await t.test('Validation: Rejects Duplicate Packaging Barcode across Company', async () => {
    const res = await api('POST', `/products/${product.id}/packagings`, {
      token,
      body: {
        name: 'Pack isi 6 V2',
        quantity: 6,
        barcode: pack6Barcode,
      },
    });
    assert.equal(res.status, 409, 'Should reject duplicate packaging barcode with HTTP 409 Conflict');
  });

  await t.test('Validation: Rejects Barcode already used by Product', async () => {
    const res = await api('POST', `/products/${product.id}/packagings`, {
      token,
      body: {
        name: 'Dus Custom',
        quantity: 12,
        barcode: productBarcode,
      },
    });
    assert.equal(res.status, 409, 'Should reject barcode already used by product with HTTP 409 Conflict');
  });

  // 6. List Packagings
  await t.test('List Packagings for Product', async () => {
    const res = await api('GET', `/products/${product.id}/packagings`, { token });
    ok(res, 'List packagings');
    assert.ok(Array.isArray(res.data), 'Returns array');
    assert.equal(res.data.length, 2, 'Should have 2 packagings');
    assert.equal(res.data[0].id, pack6.id, 'First is sequence 1 (Pack isi 6)');
    assert.equal(res.data[1].id, dus24.id, 'Second is sequence 2 (Dus isi 24)');
  });

  // 7. Get Packaging by ID
  await t.test('Get Packaging by ID', async () => {
    const res = await api('GET', `/products/packagings/${pack6.id}`, { token });
    ok(res, 'Get packaging by ID');
    assert.equal(res.data.id, pack6.id);
    assert.equal(res.data.name, 'Pack isi 6');
  });

  // 8. Barcode Lookup Endpoint
  await t.test('Barcode Lookup: Packaging Barcode', async () => {
    const res = await api('GET', `/products/lookup-barcode/${dus24Barcode}`, { token });
    ok(res, 'Lookup packaging barcode');
    assert.equal(res.data.type, 'PACKAGING');
    assert.equal(res.data.productId, product.id);
    assert.equal(res.data.packagingId, dus24.id);
    assert.equal(res.data.packagingName, 'Dus isi 24');
    assert.equal(parseFloat(res.data.packagingQuantity), 24);
  });

  await t.test('Barcode Lookup: Product Barcode', async () => {
    const res = await api('GET', `/products/lookup-barcode/${productBarcode}`, { token });
    ok(res, 'Lookup product barcode');
    assert.equal(res.data.type, 'PRODUCT');
    assert.equal(res.data.productId, product.id);
    assert.equal(res.data.packagingId, null);
    assert.equal(res.data.packagingQuantity, null);
  });

  await t.test('Barcode Lookup: Non-Existent Barcode returns 404', async () => {
    const res = await api('GET', `/products/lookup-barcode/NON_EXISTENT_999999`, { token });
    assert.equal(res.status, 404, 'Should return 404 for unknown barcode');
  });

  // 9. Update Packaging
  await t.test('Update Packaging: Change Dus isi 24 to Dus isi 20', async () => {
    const res = await api('PATCH', `/products/packagings/${dus24.id}`, {
      token,
      body: {
        name: 'Dus isi 20 (Special)',
        quantity: 20,
      },
    });
    ok(res, 'Update packaging');
    assert.equal(res.data.name, 'Dus isi 20 (Special)');
    assert.equal(parseFloat(res.data.quantity), 20);
  });

  // 10. Delete Packaging
  await t.test('Delete Packaging: Delete Pack isi 6', async () => {
    const res = await api('DELETE', `/products/packagings/${pack6.id}`, { token });
    ok(res, 'Delete pack6');
    assert.equal(res.data.success, true);

    // Verify deleted
    const getRes = await api('GET', `/products/packagings/${pack6.id}`, { token });
    assert.equal(getRes.status, 404, 'Packaging should no longer exist');

    // Remove from ctx so after hook doesn't fail
    ctx.packagings = ctx.packagings.filter((id) => id !== pack6.id);
  });
});

