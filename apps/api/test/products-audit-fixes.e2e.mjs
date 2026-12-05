// Odoo 19 Parity Audit Fixes — Products, Categories, UoM, Packagings & Variants E2E Suite
// Runs strictly against isolated *_test database on http://127.0.0.1:4100/api/v1.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PrismaClient } from '@prisma/client';

process.env.DATABASE_URL = 'postgresql://postgres:postgres@127.0.0.1:5432/nusa_erp_test?schema=public';
const BASE_URL = process.env.API_URL || 'http://127.0.0.1:4100/api/v1';
if (!/_test\b|_test\?/.test(process.env.DATABASE_URL || '')) {
  throw new Error('Refusing to run against non-test database.');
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
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const ct = res.headers.get('content-type') || '';
  return {
    status: res.status,
    data: ct.includes('application/json') ? await res.json() : await res.text(),
  };
}
const ok = (r, msg) => assert.ok(r.status >= 200 && r.status < 300, `${msg}: HTTP ${r.status} ${JSON.stringify(r.data)}`);

test('Odoo 19 Audit Fixes — Products Module E2E', async (t) => {
  const cleanup = {
    rules: [],
    packagings: [],
    products: [],
    templates: [],
    attributes: [],
    categories: [],
    uoms: [],
    uomCategories: [],
  };

  let token = '';
  let userId = '';
  let tenantId = '';
  let companyId = '';
  let pcsUom = null;
  let wh = null;

  t.after(async () => {
    try {
      if (cleanup.rules.length) await prisma.reorderingRule.deleteMany({ where: { id: { in: cleanup.rules } } });
      if (cleanup.packagings.length) await prisma.productPackaging.deleteMany({ where: { id: { in: cleanup.packagings } } });
      if (cleanup.products.length) {
        await prisma.productVariantValue.deleteMany({ where: { productId: { in: cleanup.products } } });
        await prisma.reorderingRule.deleteMany({ where: { productId: { in: cleanup.products } } });
        await prisma.productPackaging.deleteMany({ where: { productId: { in: cleanup.products } } });
        await prisma.product.deleteMany({ where: { id: { in: cleanup.products } } });
      }
      if (cleanup.templates.length) {
        await prisma.productTemplateAttribute.deleteMany({ where: { templateId: { in: cleanup.templates } } });
        await prisma.productTemplate.deleteMany({ where: { id: { in: cleanup.templates } } });
      }
      if (cleanup.attributes.length) {
        await prisma.productAttributeValue.deleteMany({ where: { attributeId: { in: cleanup.attributes } } });
        await prisma.productAttribute.deleteMany({ where: { id: { in: cleanup.attributes } } });
      }
      if (cleanup.categories.length) {
        // delete leaf-first
        for (const id of [...cleanup.categories].reverse()) {
          await prisma.productCategory.deleteMany({ where: { id } });
        }
      }
      if (cleanup.uoms.length) await prisma.uom.deleteMany({ where: { id: { in: cleanup.uoms } } });
      if (cleanup.uomCategories.length) await prisma.uomCategory.deleteMany({ where: { id: { in: cleanup.uomCategories } } });
    } catch {}
    await prisma.$disconnect();
  });

  await t.test('1. Authenticate as admin & load baseline UoM/Warehouse', async () => {
    const login = await api('POST', '/auth/login', { body: { email: 'admin@nusa.erp', password: 'Admin123!' } });
    ok(login, 'Admin login');
    token = login.data.token;
    userId = login.data.session.user.id;
    tenantId = login.data.session.tenant.id;
    companyId = login.data.session.activeCompany.id;
    pcsUom = await prisma.uom.findFirstOrThrow({ where: { tenantId, symbol: 'pcs' } });
    wh = await prisma.warehouse.findFirstOrThrow({ where: { tenantId, companyId, isActive: true, stockLocationId: { not: null } } });
  });

  let rootCatId = '';
  let subCatId = '';
  let leafCatId = '';
  await t.test('2. PRD-P1-01 & PRD-P1-04: 3-level Category hierarchy, completeName, clearing code, and UUID validation', async () => {
    const badParent = await api('POST', '/product-categories', {
      token,
      body: { name: `BadCat ${TAG}`, parentId: 'not-a-uuid' },
    });
    assert.equal(badParent.status, 400, 'Non-UUID parentId must return 400, not 500');

    const root = await api('POST', '/product-categories', {
      token,
      body: { name: `RootCat ${TAG}`, code: `RT${TAG}`, costingMethod: 'FIFO', valuationMode: 'AUTOMATED' },
    });
    ok(root, 'Create root category');
    rootCatId = root.data.id;
    cleanup.categories.push(rootCatId);

    const sub = await api('POST', '/product-categories', {
      token,
      body: { name: `SubCat ${TAG}`, parentId: rootCatId },
    });
    ok(sub, 'Create sub category');
    subCatId = sub.data.id;
    cleanup.categories.push(subCatId);

    const leaf = await api('POST', '/product-categories', {
      token,
      body: { name: `LeafCat ${TAG}`, code: `LF${TAG}`, parentId: subCatId, costingMethod: 'STANDARD' },
    });
    ok(leaf, 'Create leaf category');
    leafCatId = leaf.data.id;
    cleanup.categories.push(leafCatId);

    // Clear code with null (PRD-P1-04)
    const cleared = await api('PATCH', `/product-categories/${rootCatId}`, { token, body: { code: null } });
    ok(cleared, 'Clear category code');
    assert.equal(cleared.data.code, null, 'Category code must be cleared to null');

    const list = await api('GET', '/product-categories', { token });
    ok(list, 'List categories');
    const foundLeaf = list.data.find((c) => c.id === leafCatId);
    assert.equal(foundLeaf.completeName, `RootCat ${TAG} / SubCat ${TAG} / LeafCat ${TAG}`, 'completeName must contain all 3 levels');
  });

  let productId = '';
  const prodBarcode = `BC-PROD-${TAG}`;
  await t.test('3. PRD-P0-02, PRD-P0-03 & PRD-P1-01: Populated category, 3-level breadcrumb, null expiry days, child_of filter & internal WIP product', async () => {
    const created = await api('POST', '/products', {
      token,
      body: {
        name: `Audit Product ${TAG}`,
        internalReference: `AUD-${TAG}`,
        barcode: prodBarcode,
        productType: 'GOODS',
        categoryId: leafCatId,
        baseUomId: pcsUom.id,
        salePrice: 120000,
        purchasePrice: 80000,
        canBeSold: false,
        canBePurchased: false,
        trackingMethod: 'LOT',
        useExpirationDate: false,
        expirationTimeDays: null,
        useTimeDays: '',
        removalTimeDays: null,
        alertTimeDays: null,
      },
    });
    ok(created, 'Create product');
    productId = created.data.id;
    cleanup.products.push(productId);

    // PRD-P0-03: null/empty expiry days stay null (NOT 0)
    assert.equal(created.data.expirationTimeDays, null, 'expirationTimeDays must stay null');
    assert.equal(created.data.useTimeDays, null, 'useTimeDays must stay null');
    assert.equal(created.data.removalTimeDays, null, 'removalTimeDays must stay null');
    assert.equal(created.data.alertTimeDays, null, 'alertTimeDays must stay null');

    // PRD-P0-02: category object populated + 3-level breadcrumb
    assert.ok(created.data.category, 'ProductDetailDto.category must be populated');
    assert.equal(created.data.category.id, leafCatId);
    assert.equal(created.data.category.code, `LF${TAG}`);
    assert.equal(created.data.category.costingMethod, 'STANDARD');
    assert.equal(created.data.categoryBreadcrumb, `RootCat ${TAG} / SubCat ${TAG} / LeafCat ${TAG}`);

    // PRD-P0-03: invalid UUID on PATCH returns 400 (not 500)
    const badPatch = await api('PATCH', `/products/${productId}`, { token, body: { categoryId: 'not-a-uuid' } });
    assert.equal(badPatch.status, 400, 'Non-UUID categoryId on PATCH must return 400');

    // PRD-P1-01: filtering by rootCatId returns product in leafCatId (child_of)
    const byRoot = await api('GET', `/products?categoryId=${rootCatId}`, { token });
    ok(byRoot, 'Filter products by root category');
    assert.ok(byRoot.data.data.some((p) => p.id === productId), 'Root category filter must include products in nested child categories');

    // Recursive productCount on root category
    const rootDetail = await api('GET', `/product-categories/${rootCatId}`, { token });
    ok(rootDetail, 'Get root category detail');
    assert.ok(rootDetail.data.productCount >= 1, 'Root category productCount must include descendant products');
  });

  const pkgBarcode = `BC-PKG-${TAG}`;
  await t.test('4. PRD-P0-01 & PRD-P0-04: Packaging creation contract, audit userId, and barcode lookup active-product filter', async () => {
    // Verify non-whitelisted productId in body is rejected (confirming why UI bug caused 400)
    const badBody = await api('POST', `/products/${productId}/packagings`, {
      token,
      body: { productId, name: 'Bad Box', quantity: 10 },
    });
    assert.equal(badBody.status, 400, 'Body with productId is rejected by ValidationPipe');

    // Clean payload (matches fixed ProductPackagingSection.vue)
    const pkg = await api('POST', `/products/${productId}/packagings`, {
      token,
      body: { name: `Box 12 ${TAG}`, quantity: 12, barcode: pkgBarcode, isDefaultSales: true },
    });
    ok(pkg, 'Create packaging without productId in body');
    cleanup.packagings.push(pkg.data.id);

    // PRD-P0-04: audit log has real userId (not null!)
    const auditRow = await prisma.auditLog.findFirst({
      where: { entity: 'ProductPackaging', entityId: pkg.data.id, action: 'products.packaging.created' },
    });
    assert.ok(auditRow, 'Audit log entry must exist');
    assert.equal(auditRow.userId, userId, 'Packaging audit log must record authenticated userId');

    // Barcode lookup works while product is active
    const scanPkg = await api('GET', `/products/lookup-barcode/${pkgBarcode}`, { token });
    ok(scanPkg, 'Lookup packaging barcode while active');
    assert.equal(scanPkg.data.type, 'PACKAGING');

    const scanProd = await api('GET', `/products/lookup-barcode/${prodBarcode}`, { token });
    ok(scanProd, 'Lookup product barcode while active');
    assert.equal(scanProd.data.type, 'PRODUCT');

    // Create a reordering rule to test PRD-P1-03 archive auto-deactivation & delete guard
    const rule = await api('POST', '/inventory/reordering-rules', {
      token,
      body: { productId, locationId: wh.stockLocationId, minQuantity: 5, maxQuantity: 20 },
    });
    ok(rule, 'Create reordering rule');
    cleanup.rules.push(rule.data.id);

    // PRD-P1-03: Delete refused when referenced by reordering rule
    const delRefused = await api('DELETE', `/products/${productId}`, { token });
    assert.equal(delRefused.status, 400, 'Cannot delete product referenced by reordering rule');

    // Archive product: auto-deactivates reordering rule & hides from barcode lookup!
    const arch = await api('POST', `/products/${productId}/archive`, { token });
    ok(arch, 'Archive product');

    const ruleAfter = await prisma.reorderingRule.findUnique({ where: { id: rule.data.id } });
    assert.equal(ruleAfter.isActive, false, 'Archiving product must deactivate active reordering rules');

    const scanArchivedProd = await api('GET', `/products/lookup-barcode/${prodBarcode}`, { token });
    assert.equal(scanArchivedProd.status, 404, 'Barcode lookup must not return archived product');

    const scanArchivedPkg = await api('GET', `/products/lookup-barcode/${pkgBarcode}`, { token });
    assert.equal(scanArchivedPkg.status, 404, 'Barcode lookup must not return packaging of archived product');

    // Restore product
    const rest = await api('POST', `/products/${productId}/restore`, { token });
    ok(rest, 'Restore product');
  });

  await t.test('5. PRD-P1-02 & PRD-P1-03: Duplicate product & Delete unused product', async () => {
    const dup = await api('POST', `/products/${productId}/duplicate`, { token });
    ok(dup, 'Duplicate product');
    cleanup.products.push(dup.data.id);
    assert.equal(dup.data.name, `Audit Product ${TAG} (Copy)`);
    assert.equal(dup.data.internalReference, null, 'Duplicate must clear unique SKU');
    assert.equal(dup.data.barcode, null, 'Duplicate must clear unique barcode');
    assert.equal(dup.data.salePrice, '120000.00');

    // Unused duplicate can be permanently deleted
    const del = await api('DELETE', `/products/${dup.data.id}`, { token });
    ok(del, 'Delete unused duplicated product');
    const gone = await api('GET', `/products/${dup.data.id}`, { token });
    assert.equal(gone.status, 404);
  });

  await t.test('6. PRD-P1-05: UoM category creation, base-unit deactivation guard, activeOnly filter & delete unused UoM', async () => {
    const cat = await api('POST', '/uom/categories', { token, body: { name: `Area ${TAG}` } });
    ok(cat, 'Create UoM category');
    cleanup.uomCategories.push(cat.data.id);

    const base = await api('POST', '/uom', {
      token,
      body: { categoryId: cat.data.id, name: `Sq Meter ${TAG}`, symbol: `m2${TAG}`, conversionFactor: 1, isBaseUnit: true },
    });
    ok(base, 'Create base UoM');
    cleanup.uoms.push(base.data.id);

    const derived = await api('POST', '/uom', {
      token,
      body: { categoryId: cat.data.id, name: `Sq Cm ${TAG}`, symbol: `cm2${TAG}`, conversionFactor: 0.0001, isBaseUnit: false },
    });
    ok(derived, 'Create derived UoM');
    cleanup.uoms.push(derived.data.id);

    // Cannot deactivate or delete base unit
    const deactBase = await api('PATCH', `/uom/${base.data.id}`, { token, body: { isActive: false } });
    assert.equal(deactBase.status, 400, 'Must refuse deactivating base unit');
    const delBase = await api('DELETE', `/uom/${base.data.id}`, { token });
    assert.equal(delBase.status, 400, 'Must refuse deleting base unit');

    // Deactivate derived unit & verify activeOnly=true hides it
    const deactDerived = await api('PATCH', `/uom/${derived.data.id}`, { token, body: { isActive: false } });
    ok(deactDerived, 'Deactivate unused derived UoM');
    const activeOnly = await api('GET', `/uom?categoryId=${cat.data.id}&activeOnly=true`, { token });
    ok(activeOnly, 'List activeOnly UoMs');
    assert.ok(!activeOnly.data.some((u) => u.id === derived.data.id), 'activeOnly=true must exclude inactive UoM');

    // Delete unused derived unit
    const delDerived = await api('DELETE', `/uom/${derived.data.id}`, { token });
    ok(delDerived, 'Delete unused derived UoM');
  });

  await t.test('7. PRD-P0-05 & PRD-P1-06: Product Variants full CRUD, priceExtra, inherited policies & archive cascade', async () => {
    // Create attribute with priceExtra
    const attrs = await api('POST', '/product-variants/attributes', {
      token,
      body: {
        name: `Size ${TAG}`,
        values: [
          { name: 'Medium', code: 'M', priceExtra: 0 },
          { name: 'Extra Large', code: 'XL', priceExtra: 25000 },
        ],
      },
    });
    ok(attrs, 'Create attribute');
    const sizeAttr = attrs.data.find((a) => a.name === `Size ${TAG}`);
    assert.ok(sizeAttr, 'Created attribute returned');
    cleanup.attributes.push(sizeAttr.id);

    // Rename attribute
    const renamed = await api('PATCH', `/product-variants/attributes/${sizeAttr.id}`, {
      token,
      body: { name: `Garment Size ${TAG}` },
    });
    ok(renamed, 'Rename attribute');
    assert.ok(renamed.data.some((a) => a.id === sizeAttr.id && a.name === `Garment Size ${TAG}`));

    // Add & update & delete an extra value
    const added = await api('POST', `/product-variants/attributes/${sizeAttr.id}/values`, {
      token,
      body: { name: 'TempVal', code: 'TMP', priceExtra: 5000 },
    });
    ok(added, 'Add attribute value');
    const tmpVal = added.data.find((a) => a.id === sizeAttr.id).values.find((v) => v.code === 'TMP');
    const updatedVal = await api('PATCH', `/product-variants/attributes/${sizeAttr.id}/values/${tmpVal.id}`, {
      token,
      body: { priceExtra: 7500 },
    });
    ok(updatedVal, 'Update attribute value priceExtra');
    assert.equal(updatedVal.data.find((a) => a.id === sizeAttr.id).values.find((v) => v.id === tmpVal.id).priceExtra, '7500.00');
    const deletedVal = await api('DELETE', `/product-variants/attributes/${sizeAttr.id}/values/${tmpVal.id}`, { token });
    ok(deletedVal, 'Delete unused attribute value');

    // Create template with inherited policies & tracking
    const tpl = await api('POST', '/product-variants/templates', {
      token,
      body: {
        name: `Polo ${TAG}`,
        skuPrefix: `PL${TAG}`,
        productType: 'GOODS',
        categoryId: rootCatId,
        baseUomId: pcsUom.id,
        salePrice: 100000,
        purchasePrice: 50000,
        salesInvoicePolicy: 'DELIVERED',
        purchasePolicy: 'RECEIVED',
        trackingMethod: 'LOT',
        attributeIds: [sizeAttr.id],
      },
    });
    ok(tpl, 'Create template');
    cleanup.templates.push(tpl.data.id);

    // Edit template name & base price
    const editedTpl = await api('PATCH', `/product-variants/templates/${tpl.data.id}`, {
      token,
      body: { name: `Premium Polo ${TAG}`, salePrice: 110000 },
    });
    ok(editedTpl, 'Edit template');
    assert.equal(editedTpl.data.name, `Premium Polo ${TAG}`);
    assert.equal(editedTpl.data.salePrice, '110000.00');

    // Generate variants & verify priceExtra + inherited policies
    const mVal = sizeAttr.values.find((v) => v.code === 'M');
    const xlVal = sizeAttr.values.find((v) => v.code === 'XL');
    const gen = await api('POST', `/product-variants/templates/${tpl.data.id}/variants`, {
      token,
      body: { selections: [{ attributeId: sizeAttr.id, valueIds: [mVal.id, xlVal.id] }] },
    });
    ok(gen, 'Generate variants');
    assert.equal(gen.data.created, 2);
    for (const v of gen.data.template.variants) cleanup.products.push(v.productId);

    const xlVariant = gen.data.template.variants.find((v) => v.sku === `PL${TAG}-XL`);
    assert.equal(xlVariant.salePrice, '135000.00', 'XL variant must equal 110000 base + 25000 priceExtra');

    const xlProduct = await api('GET', `/products/${xlVariant.productId}`, { token });
    ok(xlProduct, 'Read generated variant product');
    assert.equal(xlProduct.data.salesInvoicePolicy, 'DELIVERED', 'Variant must inherit salesInvoicePolicy');
    assert.equal(xlProduct.data.purchasePolicy, 'RECEIVED', 'Variant must inherit purchasePolicy');
    assert.equal(xlProduct.data.trackingMethod, 'LOT', 'Variant must inherit trackingMethod');

    // Check variantInfo works
    const vInfo = await api('GET', `/product-variants/products/${xlVariant.productId}`, { token });
    ok(vInfo, 'Get variantInfo');
    assert.equal(vInfo.data.templateId, tpl.data.id);
    assert.equal(vInfo.data.siblingCount, 2);

    // Cannot delete template that has variants, nor attribute used on template, nor value used on variant
    assert.equal((await api('DELETE', `/product-variants/templates/${tpl.data.id}`, { token })).status, 400);
    assert.equal((await api('DELETE', `/product-variants/attributes/${sizeAttr.id}`, { token })).status, 400);
    assert.equal((await api('DELETE', `/product-variants/attributes/${sizeAttr.id}/values/${xlVal.id}`, { token })).status, 400);

    // Archiving template cascades archive to its active variants (Odoo 19 parity)
    const archivedTpl = await api('PATCH', `/product-variants/templates/${tpl.data.id}`, {
      token,
      body: { isActive: false },
    });
    ok(archivedTpl, 'Archive template');
    assert.equal(archivedTpl.data.isActive, false);
    assert.ok(archivedTpl.data.variants.every((v) => v.isActive === false), 'Archiving template must archive its active variants');

    // Create & delete an empty template
    const emptyTpl = await api('POST', '/product-variants/templates', {
      token,
      body: {
        name: `Empty Tpl ${TAG}`,
        skuPrefix: `ET${TAG}`,
        productType: 'SERVICE',
        baseUomId: pcsUom.id,
        salePrice: 0,
        purchasePrice: 0,
        attributeIds: [sizeAttr.id],
      },
    });
    ok(emptyTpl, 'Create empty template');
    const delEmptyTpl = await api('DELETE', `/product-variants/templates/${emptyTpl.data.id}`, { token });
    ok(delEmptyTpl, 'Delete empty template');
  });
});

