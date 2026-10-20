import test from 'node:test';
import assert from 'node:assert/strict';
import { PrismaClient } from '@prisma/client';

const BASE_URL = process.env.API_URL || 'http://localhost:4000/api/v1';
const prisma = new PrismaClient();

test('Nusa ERP Core — Products, Categories & UoM E2E Test Suite', async (t) => {
  let adminToken = '';
  let staffToken = '';
  let adminHeaders = {};
  let staffHeaders = {};
  let tenantId = '';
  let hqCompanyId = '';
  let jktCompanyId = '';

  let pcsUomId = '';
  let dozenUomId = '';
  let kgUomId = '';
  let gUomId = '';
  let furnitureCatId = '';
  let createdProductId = '';
  let createdCategoryId = '';

  t.after(async () => {
    // 100% idempotent test cleanup
    try {
      if (createdProductId) {
        await prisma.product.deleteMany({ where: { id: createdProductId } });
      }
      if (createdCategoryId) {
        await prisma.productCategory.deleteMany({ where: { id: createdCategoryId } });
      }
      // Ensure products module is active
      if (tenantId) {
        await prisma.moduleInstallation.upsert({
          where: { tenantId_moduleId: { tenantId, moduleId: 'products' } },
          update: { status: 'INSTALLED' },
          create: { tenantId, moduleId: 'products', installedVersion: '1.0.0', status: 'INSTALLED' },
        });
      }
    } catch {}
    await prisma.$disconnect();
  });

  await t.test('1. Reject unauthenticated access to /products, /product-categories, and /uom', async () => {
    const [resProd, resCat, resUom] = await Promise.all([
      fetch(`${BASE_URL}/products`),
      fetch(`${BASE_URL}/product-categories`),
      fetch(`${BASE_URL}/uom`),
    ]);

    assert.equal(resProd.status, 401, 'Unauthenticated /products must return 401');
    assert.equal(resCat.status, 401, 'Unauthenticated /product-categories must return 401');
    assert.equal(resUom.status, 401, 'Unauthenticated /uom must return 401');
  });

  await t.test('2. Admin authenticates and verifies Products permissions', async () => {
    const res = await fetch(`${BASE_URL}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'admin@nusa.erp', password: 'Admin123!' }),
    });

    assert.equal(res.status, 200, 'Admin login should succeed');
    const data = await res.json();
    adminToken = data.token;
    tenantId = data.session.tenant.id;
    hqCompanyId = data.session.activeCompany.id;

    adminHeaders = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminToken}`,
      Cookie: `nusa_session=${adminToken}`,
    };

    const jkt = data.session.companies?.find((c) => c.companyCode === 'JKT01');
    if (jkt) {
      jktCompanyId = jkt.companyId;
    } else {
      const comp = await prisma.company.findFirst({ where: { code: 'JKT01' } });
      if (comp) jktCompanyId = comp.id;
    }

    assert.ok(data.session.permissions.includes('products.read'), 'Must have products.read');
    assert.ok(data.session.permissions.includes('products.create'), 'Must have products.create');
    assert.ok(data.session.permissions.includes('products.update'), 'Must have products.update');
    assert.ok(data.session.permissions.includes('products.archive'), 'Must have products.archive');
    assert.ok(data.session.permissions.includes('products.categories.manage'), 'Must have products.categories.manage');
    assert.ok(data.session.permissions.includes('products.uom.manage'), 'Must have products.uom.manage');
  });

  await t.test('3. Staff authenticates with standard operational permissions only', async () => {
    const res = await fetch(`${BASE_URL}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'staff@nusa.erp', password: 'Staff123!' }),
    });

    assert.equal(res.status, 200, 'Staff login should succeed');
    const data = await res.json();
    staffToken = data.token;

    staffHeaders = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${staffToken}`,
      Cookie: `nusa_session=${staffToken}`,
    };

    assert.ok(data.session.permissions.includes('products.read'), 'Staff should have products.read');
    assert.ok(data.session.permissions.includes('products.create'), 'Staff should have products.create');
    assert.ok(data.session.permissions.includes('products.update'), 'Staff should have products.update');
    assert.ok(!data.session.permissions.includes('products.archive'), 'Staff must NOT have products.archive');
    assert.ok(!data.session.permissions.includes('products.categories.manage'), 'Staff must NOT have products.categories.manage');
    assert.ok(!data.session.permissions.includes('products.uom.manage'), 'Staff must NOT have products.uom.manage');
  });

  await t.test('4. Fetch UoM catalog and resolve test units', async () => {
    const res = await fetch(`${BASE_URL}/uom/categories`, { headers: adminHeaders });
    assert.equal(res.status, 200);
    const categories = await res.json();
    assert.ok(Array.isArray(categories), 'Categories must be an array');

    const qtyCategory = categories.find((c) => c.name === 'Quantity');
    assert.ok(qtyCategory, 'Quantity category must exist');

    const pcs = qtyCategory.uoms.find((u) => u.symbol === 'pcs');
    const dozen = qtyCategory.uoms.find((u) => u.symbol === 'dozen');
    assert.ok(pcs, 'pcs unit must exist');
    assert.ok(dozen, 'dozen unit must exist');
    pcsUomId = pcs.id;
    dozenUomId = dozen.id;

    const weightCategory = categories.find((c) => c.name === 'Weight');
    assert.ok(weightCategory, 'Weight category must exist');
    const kg = weightCategory.uoms.find((u) => u.symbol === 'kg');
    const g = weightCategory.uoms.find((u) => u.symbol === 'g');
    assert.ok(kg, 'kg unit must exist');
    assert.ok(g, 'g unit must exist');
    kgUomId = kg.id;
    gUomId = g.id;
  });

  await t.test('5. UoM Conversion arithmetic & Decimal precision', async () => {
    // 2 dozen to pcs -> should be 24 pcs
    const res = await fetch(`${BASE_URL}/uom/convert`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        fromUomId: dozenUomId,
        toUomId: pcsUomId,
        quantity: 2,
      }),
    });

    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.fromSymbol, 'dozen');
    assert.equal(body.toSymbol, 'pcs');
    assert.equal(body.originalQuantity, '2');
    assert.equal(body.convertedQuantity, '24');

    // 500 g to kg -> should be 0.5 kg
    const resWeight = await fetch(`${BASE_URL}/uom/convert`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        fromUomId: gUomId,
        toUomId: kgUomId,
        quantity: 500,
      }),
    });

    assert.equal(resWeight.status, 200);
    const weightBody = await resWeight.json();
    assert.equal(weightBody.fromSymbol, 'g');
    assert.equal(weightBody.toSymbol, 'kg');
    assert.equal(weightBody.convertedQuantity, '0.5');
  });

  await t.test('6. Rejection of cross-category UoM conversion', async () => {
    // Attempt to convert kg (Weight) to pcs (Quantity)
    const res = await fetch(`${BASE_URL}/uom/convert`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        fromUomId: kgUomId,
        toUomId: pcsUomId,
        quantity: 10,
      }),
    });

    assert.equal(res.status, 400, 'Cross-category conversion must be rejected with 400');
    const err = await res.json();
    assert.match(err.message, /kategori satuan yang berbeda/i);
  });

  await t.test('7. Base Unit constraints & Factor validations', async () => {
    const qtyCategory = await prisma.uomCategory.findFirst({
      where: { tenantId, name: 'Quantity' },
    });
    assert.ok(qtyCategory);

    // Attempt to create second base unit in Quantity category
    const resDuplicateBase = await fetch(`${BASE_URL}/uom`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        categoryId: qtyCategory.id,
        name: 'Unit Baru',
        symbol: 'ub',
        conversionFactor: 1.0,
        isBaseUnit: true,
      }),
    });
    assert.equal(resDuplicateBase.status, 400, 'Duplicate base unit must be rejected');

    // Attempt to create unit with non-positive conversion factor (<=0)
    const resInvalidFactor = await fetch(`${BASE_URL}/uom`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        categoryId: qtyCategory.id,
        name: 'Unit Minus',
        symbol: 'um',
        conversionFactor: -5,
      }),
    });
    assert.equal(resInvalidFactor.status, 400, 'Negative conversion factor must be rejected');
  });

  await t.test('8. Create and manage product categories with hierarchy', async () => {
    // Fetch seeded category
    const resCats = await fetch(`${BASE_URL}/product-categories`, { headers: adminHeaders });
    assert.equal(resCats.status, 200);
    const cats = await resCats.json();
    const furn = cats.find((c) => c.name === 'Furniture');
    assert.ok(furn, 'Furniture category must exist');
    furnitureCatId = furn.id;

    // Create subcategory
    const resCreateSub = await fetch(`${BASE_URL}/product-categories`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        name: 'Kursi Eksekutif Test',
        code: 'CAT-EXEC',
        parentId: furnitureCatId,
      }),
    });

    assert.equal(resCreateSub.status, 201, 'Subcategory creation must return 201');
    const subCat = await resCreateSub.json();
    createdCategoryId = subCat.id;
    assert.equal(subCat.parentId, furnitureCatId);
    assert.equal(subCat.parentName, 'Furniture');

    // Circular parent validation: setting parentId to itself
    const resCircular = await fetch(`${BASE_URL}/product-categories/${createdCategoryId}`, {
      method: 'PATCH',
      headers: adminHeaders,
      body: JSON.stringify({
        parentId: createdCategoryId,
      }),
    });
    assert.equal(resCircular.status, 400, 'Circular parent reference must be rejected');
  });

  await t.test('9. Create product with Decimal prices, SKU, barcode, and UoMs', async () => {
    const payload = {
      name: 'Kursi Direktur Titanium Test',
      internalReference: 'SKU-TEST-001',
      barcode: '899999900001',
      description: 'Kursi direktur premium berbahan kulit asli dengan rangka titanium.',
      productType: 'GOODS',
      categoryId: furnitureCatId,
      baseUomId: pcsUomId,
      purchaseUomId: dozenUomId,
      salePrice: 3500000.5,
      purchasePrice: 2200000.25,
      currencyCode: 'IDR',
      canBeSold: true,
      canBePurchased: true,
    };

    const res = await fetch(`${BASE_URL}/products`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify(payload),
    });

    assert.equal(res.status, 201, 'Product creation should return 201');
    const prod = await res.json();
    createdProductId = prod.id;

    assert.equal(prod.name, payload.name);
    assert.equal(prod.internalReference, payload.internalReference);
    assert.equal(prod.barcode, payload.barcode);
    assert.equal(prod.productType, 'GOODS');
    assert.equal(prod.baseUomSymbol, 'pcs');
    assert.equal(prod.purchaseUomSymbol, 'dozen');

    // Decimal money serialization test
    assert.equal(prod.salePrice, '3500000.50', 'salePrice serialized as 2-decimal string');
    assert.equal(prod.purchasePrice, '2200000.25', 'purchasePrice serialized as 2-decimal string');
    assert.equal(prod.currencyCode, 'IDR');
    assert.equal(prod.isActive, true);
  });

  await t.test('10. Unique SKU constraint within company', async () => {
    // Attempt to create second product with identical internalReference in same company
    const res = await fetch(`${BASE_URL}/products`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        name: 'Produk SKU Duplikat',
        internalReference: 'SKU-TEST-001',
        baseUomId: pcsUomId,
      }),
    });

    assert.equal(res.status, 400, 'Duplicate SKU within company must return 400');
    const err = await res.json();
    assert.match(err.message, /sudah digunakan/i);
  });

  await t.test('11. Unique Barcode policy within company', async () => {
    // Attempt to create second product with identical barcode in same company
    const res = await fetch(`${BASE_URL}/products`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        name: 'Produk Barcode Duplikat',
        internalReference: 'SKU-TEST-002',
        barcode: '899999900001',
        baseUomId: pcsUomId,
      }),
    });

    assert.equal(res.status, 400, 'Duplicate barcode within company must return 400');
    const err = await res.json();
    assert.match(err.message, /sudah digunakan/i);
  });

  await t.test('12. Incompatible Purchase UoM rejection', async () => {
    // Base UoM is 'pcs' (Quantity), attempt to set purchase UoM as 'kg' (Weight)
    const res = await fetch(`${BASE_URL}/products`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        name: 'Produk Beda Kategori Satuan',
        baseUomId: pcsUomId,
        purchaseUomId: kgUomId,
      }),
    });

    assert.equal(res.status, 400, 'Incompatible purchase UoM category must be rejected');
    const err = await res.json();
    assert.match(err.message, /kategori satuan yang sama/i);
  });

  await t.test('13. Update product master data & Decimal precision', async () => {
    const res = await fetch(`${BASE_URL}/products/${createdProductId}`, {
      method: 'PATCH',
      headers: adminHeaders,
      body: JSON.stringify({
        name: 'Kursi Direktur Titanium Test (Updated)',
        salePrice: 4200000.0,
        purchasePrice: 2800000.0,
        description: 'Pembaruan deskripsi dan harga acuan penjualan.',
      }),
    });

    assert.equal(res.status, 200);
    const updated = await res.json();
    assert.equal(updated.name, 'Kursi Direktur Titanium Test (Updated)');
    assert.equal(updated.salePrice, '4200000.00');
    assert.equal(updated.purchasePrice, '2800000.00');
  });

  await t.test('14. Unsafe referenced UoM modifications rejected', async () => {
    // Attempt to alter conversion factor of dozen (referenced by created product)
    const resAlterFactor = await fetch(`${BASE_URL}/uom/${dozenUomId}`, {
      method: 'PATCH',
      headers: adminHeaders,
      body: JSON.stringify({
        conversionFactor: 15.0,
      }),
    });

    assert.equal(resAlterFactor.status, 400, 'Altering conversion factor of referenced UoM must be rejected');

    // Attempt to deactivate referenced UoM
    const resDeactivate = await fetch(`${BASE_URL}/uom/${pcsUomId}`, {
      method: 'PATCH',
      headers: adminHeaders,
      body: JSON.stringify({
        isActive: false,
      }),
    });

    assert.equal(resDeactivate.status, 400, 'Deactivating referenced UoM must be rejected');
  });

  await t.test('15. Category deletion protection when referenced by products', async () => {
    const resDel = await fetch(`${BASE_URL}/product-categories/${furnitureCatId}`, {
      method: 'DELETE',
      headers: adminHeaders,
    });

    assert.equal(resDel.status, 400, 'Deleting category with referenced products must be rejected');
    const err = await resDel.json();
    assert.match(err.message, /masih digunakan oleh/i);
  });

  await t.test('16. Search, category filter, and server-side pagination', async () => {
    // Search by SKU
    const resSku = await fetch(`${BASE_URL}/products?search=SKU-TEST-001`, {
      headers: adminHeaders,
    });
    assert.equal(resSku.status, 200);
    const skuBody = await resSku.json();
    assert.ok(skuBody.data.length >= 1);
    assert.equal(skuBody.data[0].internalReference, 'SKU-TEST-001');

    // Filter by Category
    const resCat = await fetch(`${BASE_URL}/products?categoryId=${furnitureCatId}`, {
      headers: adminHeaders,
    });
    assert.equal(resCat.status, 200);
    const catBody = await resCat.json();
    assert.ok(catBody.data.every((p) => p.categoryId === furnitureCatId));

    // Pagination verification
    const resPaging = await fetch(`${BASE_URL}/products?page=1&limit=2`, {
      headers: adminHeaders,
    });
    assert.equal(resPaging.status, 200);
    const pageBody = await resPaging.json();
    assert.equal(pageBody.meta.page, 1);
    assert.equal(pageBody.meta.limit, 2);
    assert.ok(pageBody.meta.total >= 2);
    assert.ok(pageBody.meta.totalPages >= 1);
  });

  await t.test('17. Cross-company access denial', async () => {
    // Create a product under JKT01 branch directly via Prisma
    const jktProduct = await prisma.product.create({
      data: {
        tenantId,
        companyId: jktCompanyId,
        name: 'Produk Rahasia Cabang JKT01',
        internalReference: 'PRD-JKT-SECRET',
        baseUomId: pcsUomId,
        isActive: true,
      },
    });

    try {
      // Accessing with HQ company session must return 404
      const res = await fetch(`${BASE_URL}/products/${jktProduct.id}`, {
        headers: adminHeaders,
      });

      assert.equal(res.status, 404, 'Accessing cross-company product must return 404 Not Found');
    } finally {
      await prisma.product.delete({ where: { id: jktProduct.id } });
    }
  });

  await t.test('18. Staff unauthorized operations rejected (403 Forbidden)', async () => {
    // Staff attempts to archive product
    const resArchive = await fetch(`${BASE_URL}/products/${createdProductId}/archive`, {
      method: 'POST',
      headers: staffHeaders,
    });
    assert.equal(resArchive.status, 403, 'Staff without products.archive must return 403');

    // Staff attempts to create category
    const resCat = await fetch(`${BASE_URL}/product-categories`, {
      method: 'POST',
      headers: staffHeaders,
      body: JSON.stringify({ name: 'Kategori Ilegal' }),
    });
    assert.equal(resCat.status, 403, 'Staff without products.categories.manage must return 403');

    // Staff attempts to create UoM
    const resUom = await fetch(`${BASE_URL}/uom`, {
      method: 'POST',
      headers: staffHeaders,
      body: JSON.stringify({ categoryId: pcsUomId, name: 'Illegal', symbol: 'ill', conversionFactor: 1 }),
    });
    assert.equal(resUom.status, 403, 'Staff without products.uom.manage must return 403');
  });

  await t.test('19. Product Archive and Restore lifecycle', async () => {
    // Archive product
    const resArchive = await fetch(`${BASE_URL}/products/${createdProductId}/archive`, {
      method: 'POST',
      headers: adminHeaders,
    });
    assert.equal(resArchive.status, 200);

    const archivedProduct = await prisma.product.findUnique({ where: { id: createdProductId } });
    assert.equal(archivedProduct.isActive, false, 'Product should be marked inactive in DB');

    // Restore product
    const resRestore = await fetch(`${BASE_URL}/products/${createdProductId}/restore`, {
      method: 'POST',
      headers: adminHeaders,
    });
    assert.equal(resRestore.status, 200);

    const restoredProduct = await prisma.product.findUnique({ where: { id: createdProductId } });
    assert.equal(restoredProduct.isActive, true, 'Product should be restored to active in DB');
  });

  await t.test('20. Disabled-module access rejection', async () => {
    // Temporarily set products module to DISABLED
    await prisma.moduleInstallation.update({
      where: { tenantId_moduleId: { tenantId, moduleId: 'products' } },
      data: { status: 'DISABLED' },
    });

    try {
      const [resProd, resCat, resUom] = await Promise.all([
        fetch(`${BASE_URL}/products`, { headers: adminHeaders }),
        fetch(`${BASE_URL}/product-categories`, { headers: adminHeaders }),
        fetch(`${BASE_URL}/uom`, { headers: adminHeaders }),
      ]);

      assert.equal(resProd.status, 403, 'Disabled module access to /products must return 403');
      assert.equal(resCat.status, 403, 'Disabled module access to /product-categories must return 403');
      assert.equal(resUom.status, 403, 'Disabled module access to /uom must return 403');
    } finally {
      // Re-enable products module
      await prisma.moduleInstallation.update({
        where: { tenantId_moduleId: { tenantId, moduleId: 'products' } },
        data: { status: 'INSTALLED' },
      });
    }
  });
});
