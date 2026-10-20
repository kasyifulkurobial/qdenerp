import test from 'node:test';
import assert from 'node:assert/strict';
import { PrismaClient } from '@prisma/client';

const BASE_URL = process.env.API_URL || 'http://127.0.0.1:4000/api/v1';
const prisma = new PrismaClient();

test('Nusa ERP Core — Purchase Module E2E Test Suite (Phase 9)', async (t) => {
  let adminToken = '';
  let staffToken = '';
  let adminHeaders = {};
  let staffHeaders = {};
  let tenantId = '';
  let hqCompanyId = '';

  let vendorContactId = '';
  let secondVendorContactId = '';
  let purchasableProductId = '';
  let nonPurchasableProductId = '';
  let baseUomId = '';
  let incompatibleUomId = '';

  let testRfqId = '';
  let testAltRfqId = '';
  let testConfirmedPoId = '';
  let testVendorPriceId = '';

  t.after(async () => {
    // Idempotent test cleanup
    try {
      if (testRfqId) {
        await prisma.purchaseOrderLine.deleteMany({ where: { purchaseOrderId: testRfqId } });
        await prisma.purchaseOrder.deleteMany({ where: { id: testRfqId } });
      }
      if (testAltRfqId) {
        await prisma.purchaseOrderLine.deleteMany({ where: { purchaseOrderId: testAltRfqId } });
        await prisma.purchaseOrder.deleteMany({ where: { id: testAltRfqId } });
      }
      if (testConfirmedPoId) {
        await prisma.purchaseOrderLine.deleteMany({ where: { purchaseOrderId: testConfirmedPoId } });
        await prisma.purchaseOrder.deleteMany({ where: { id: testConfirmedPoId } });
      }
      if (testVendorPriceId) {
        await prisma.vendorProductPrice.deleteMany({ where: { id: testVendorPriceId } });
      }
      if (nonPurchasableProductId) {
        await prisma.product.deleteMany({ where: { id: nonPurchasableProductId } });
      }
    } catch {}
    await prisma.$disconnect();
  });

  await t.test('1. Reject unauthenticated access to Purchase endpoints', async () => {
    const endpoints = [
      `${BASE_URL}/purchase/orders`,
      `${BASE_URL}/purchase/kpis`,
      `${BASE_URL}/purchase/pricelists`,
    ];

    for (const ep of endpoints) {
      const res = await fetch(ep);
      assert.strictEqual(
        res.status,
        401,
        `Expected 401 for unauthenticated request to ${ep}, got ${res.status}`,
      );
    }
  });

  await t.test('2. Authenticate as Admin and Staff', async () => {
    // Admin login
    const adminRes = await fetch(`${BASE_URL}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'admin@nusa.erp', password: 'Admin123!' }),
    });
    assert.strictEqual(adminRes.status, 200, 'Admin login failed');
    const adminData = await adminRes.json();
    adminToken = adminData.token;
    tenantId = adminData.session.tenant.id;
    hqCompanyId = adminData.session.activeCompany.id;
    adminHeaders = {
      Authorization: `Bearer ${adminToken}`,
      Cookie: `nusa_session=${adminToken}`,
      'Content-Type': 'application/json',
    };

    // Staff login
    const staffRes = await fetch(`${BASE_URL}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'staff@nusa.erp', password: 'Staff123!' }),
    });
    assert.strictEqual(staffRes.status, 200, 'Staff login failed');
    const staffData = await staffRes.json();
    staffToken = staffData.token;
    staffHeaders = {
      Authorization: `Bearer ${staffToken}`,
      Cookie: `nusa_session=${staffToken}`,
      'Content-Type': 'application/json',
    };

    // Ensure purchase module is active for the tenant
    await prisma.moduleInstallation.upsert({
      where: { tenantId_moduleId: { tenantId, moduleId: 'purchase' } },
      update: { status: 'INSTALLED' },
      create: { tenantId, moduleId: 'purchase', installedVersion: '1.0.0', status: 'INSTALLED' },
    });
  });

  await t.test('3. Setup test vendor, products, and UoM references', async () => {
    // Find or create test vendor
    let vendor = await prisma.contact.findFirst({
      where: { tenantId, companyId: hqCompanyId, isVendor: true, isActive: true },
    });
    if (!vendor) {
      vendor = await prisma.contact.create({
        data: {
          tenantId,
          companyId: hqCompanyId,
          name: 'PT Mitra Sukses Mandiri (Vendor Test)',
          type: 'COMPANY',
          isVendor: true,
          email: 'vendor@mitrasukses.co.id',
          phone: '+62 21 555-9988',
        },
      });
    }
    vendorContactId = vendor.id;

    // Second vendor for alternatives
    let secondVendor = await prisma.contact.findFirst({
      where: {
        tenantId,
        companyId: hqCompanyId,
        isVendor: true,
        isActive: true,
        id: { not: vendor.id },
      },
    });
    if (!secondVendor) {
      secondVendor = await prisma.contact.create({
        data: {
          tenantId,
          companyId: hqCompanyId,
          name: 'CV Prima Logistik (Vendor Alternatif)',
          type: 'COMPANY',
          isVendor: true,
          email: 'sales@primalogistik.co.id',
          phone: '+62 21 555-8877',
        },
      });
    }
    secondVendorContactId = secondVendor.id;

    // Find purchasable product and UoM
    const prod = await prisma.product.findFirst({
      where: { tenantId, companyId: hqCompanyId, canBePurchased: true, isActive: true },
      include: { baseUom: true },
    });
    assert.ok(prod, 'Purchasable product must exist');
    purchasableProductId = prod.id;
    baseUomId = prod.baseUomId;

    // Create a non-purchasable product to test validation
    const nonPurchasable = await prisma.product.create({
      data: {
        tenantId,
        companyId: hqCompanyId,
        name: 'Item Jasa Khusus (Non-Purchasable)',
        canBePurchased: false,
        baseUomId,
        internalReference: `NON-PURCHASE-${Date.now()}`,
      },
    });
    nonPurchasableProductId = nonPurchasable.id;

    // Find incompatible UoM (from a different category)
    const otherUom = await prisma.uom.findFirst({
      where: {
        tenantId,
        categoryId: { not: prod.baseUom.categoryId },
        isActive: true,
      },
    });
    if (otherUom) {
      incompatibleUomId = otherUom.id;
    }
  });

  await t.test('4. Reject creation with invalid vendor or non-purchasable product', async () => {
    // 4.1 Non-existent vendor
    const res1 = await fetch(`${BASE_URL}/purchase/orders`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        vendorId: '00000000-0000-0000-0000-000000000000',
        lines: [{ productId: purchasableProductId, quantity: 5, uomId: baseUomId, unitPrice: 50000 }],
      }),
    });
    assert.strictEqual(res1.status, 404, 'Expected 404 for non-existent vendor');

    // 4.2 Non-purchasable product
    const res2 = await fetch(`${BASE_URL}/purchase/orders`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        vendorId: vendorContactId,
        lines: [{ productId: nonPurchasableProductId, quantity: 5, uomId: baseUomId, unitPrice: 50000 }],
      }),
    });
    assert.strictEqual(res2.status, 400, 'Expected 400 for non-purchasable product');

    // 4.3 Incompatible UoM category
    if (incompatibleUomId) {
      const res3 = await fetch(`${BASE_URL}/purchase/orders`, {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({
          vendorId: vendorContactId,
          lines: [{ productId: purchasableProductId, quantity: 5, uomId: incompatibleUomId, unitPrice: 50000 }],
        }),
      });
      assert.strictEqual(res3.status, 400, 'Expected 400 for incompatible UoM category');
    }
  });

  await t.test('5. Successfully create Request for Quotation (RFQ)', async () => {
    const payload = {
      vendorId: vendorContactId,
      vendorReference: 'PO-REF-2026-TEST',
      orderDate: new Date().toISOString(),
      notes: 'Pengadaan bahan baku kuartal 4',
      lines: [
        {
          productId: purchasableProductId,
          description: 'Pengadaan kuantitas grosir',
          quantity: 10,
          uomId: baseUomId,
          unitPrice: 100000,
          discountPercent: 10,
          leadTimeDays: 3,
        },
      ],
    };

    const res = await fetch(`${BASE_URL}/purchase/orders`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify(payload),
    });

    assert.strictEqual(res.status, 201, 'Failed to create RFQ');
    const data = await res.json();
    assert.ok(data.id, 'Expected generated ID');
    assert.ok(data.documentNumber.startsWith('PO/'), `Document number must start with PO/, got: ${data.documentNumber}`);
    assert.strictEqual(data.status, 'DRAFT');
    assert.strictEqual(data.vendorId, vendorContactId);

    // Monetary assertion: 10 * 100,000 = 1,000,000; 10% disc = 100,000; net = 900,000
    assert.strictEqual(Math.round(parseFloat(data.subtotal)), 1000000);
    assert.strictEqual(Math.round(parseFloat(data.discountTotal)), 100000);
    assert.strictEqual(Math.round(parseFloat(data.totalAmount)), 900000);

    testRfqId = data.id;
  });

  await t.test('6. Mark RFQ as Sent (DRAFT -> RFQ_SENT)', async () => {
    const res = await fetch(`${BASE_URL}/purchase/orders/${testRfqId}/send`, {
      method: 'POST',
      headers: adminHeaders,
    });

    assert.strictEqual(res.status, 201, 'Failed to mark RFQ as sent');
    const data = await res.json();
    assert.strictEqual(data.status, 'RFQ_SENT');
  });

  await t.test('7. Create RFQ Alternative for a different vendor', async () => {
    const res = await fetch(`${BASE_URL}/purchase/alternatives`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        sourceRfqId: testRfqId,
        targetVendorId: secondVendorContactId,
        notes: 'Penawaran pembanding vendor alternatif',
      }),
    });

    assert.strictEqual(res.status, 201, 'Failed to create alternative RFQ');
    const data = await res.json();
    assert.ok(data.id);
    assert.strictEqual(data.vendorId, secondVendorContactId);
    assert.ok(data.alternativeGroupId, 'Must have shared alternativeGroupId');
    testAltRfqId = data.id;

    // Verify Price Comparison endpoint
    const compRes = await fetch(
      `${BASE_URL}/purchase/comparison/${data.alternativeGroupId}`,
      { headers: adminHeaders },
    );
    assert.strictEqual(compRes.status, 200, 'Failed to fetch price comparison');
    const compData = await compRes.json();
    assert.strictEqual(compData.totalRfqs, 2, 'Should compare 2 alternative RFQs');
    assert.ok(compData.items.length >= 2, 'Should contain items from both RFQs');
  });

  await t.test('8. Confirm RFQ into official Purchase Order (RFQ_SENT -> CONFIRMED)', async () => {
    const res = await fetch(`${BASE_URL}/purchase/orders/${testRfqId}/confirm`, {
      method: 'POST',
      headers: adminHeaders,
    });

    assert.strictEqual(res.status, 201, 'Failed to confirm purchase order');
    const data = await res.json();
    assert.strictEqual(data.status, 'CONFIRMED');
    assert.ok(data.confirmedAt, 'Expected confirmedAt timestamp');
    testConfirmedPoId = data.id;
  });

  await t.test('9. Cancel Purchase Order with required audit reason', async () => {
    // 9.1 Reject empty reason
    const res1 = await fetch(`${BASE_URL}/purchase/orders/${testAltRfqId}/cancel`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({ reason: ' ' }),
    });
    assert.strictEqual(res1.status, 400, 'Expected 400 for empty cancellation reason');

    // 9.2 Successfully cancel
    const res2 = await fetch(`${BASE_URL}/purchase/orders/${testAltRfqId}/cancel`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({ reason: 'Harga vendor alternatif terlalu tinggi' }),
    });
    assert.strictEqual(res2.status, 201, 'Failed to cancel alternative RFQ');
    const data = await res2.json();
    assert.strictEqual(data.status, 'CANCELLED');
    assert.strictEqual(data.cancelReason, 'Harga vendor alternatif terlalu tinggi');
    assert.ok(data.cancelledAt);
  });

  await t.test('10. Manage Vendor Product Prices (Pricelists)', async () => {
    // 10.1 Create vendor price rule
    const createRes = await fetch(`${BASE_URL}/purchase/pricelists`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        vendorId: vendorContactId,
        productId: purchasableProductId,
        minQuantity: 10,
        uomId: baseUomId,
        unitPrice: 85000,
        leadTimeDays: 2,
        isActive: true,
      }),
    });
    assert.strictEqual(createRes.status, 201, 'Failed to create vendor price');
    const createdPrice = await createRes.json();
    testVendorPriceId = createdPrice.id;

    // 10.2 Suggest price query
    const suggestRes = await fetch(
      `${BASE_URL}/purchase/pricelists/suggest?vendorId=${vendorContactId}&productId=${purchasableProductId}&quantity=15`,
      { headers: adminHeaders },
    );
    assert.strictEqual(suggestRes.status, 200, 'Failed to get suggested vendor price');
    const suggested = await suggestRes.json();
    assert.ok(suggested, 'Expected matched vendor price rule');
    assert.strictEqual(Math.round(parseFloat(suggested.unitPrice)), 85000);
  });

  await t.test('11. Generate PDF for Purchase Order (Binary Stream)', async () => {
    const res = await fetch(`${BASE_URL}/purchase/orders/${testConfirmedPoId}/pdf?type=po`, {
      headers: adminHeaders,
    });
    assert.strictEqual(res.status, 200, 'Expected 200 for Purchase Order PDF');
    const contentType = res.headers.get('content-type');
    assert.ok(contentType?.includes('application/pdf'), `Expected application/pdf, got ${contentType}`);

    const buffer = await res.arrayBuffer();
    assert.ok(buffer.byteLength > 1000, 'PDF buffer should contain valid binary data');
    const header = Buffer.from(buffer.slice(0, 5)).toString('utf-8');
    assert.ok(header.startsWith('%PDF-'), `Expected PDF header (%PDF-), got: ${header}`);
  });

  await t.test('12. Query Purchase KPIs', async () => {
    const res = await fetch(`${BASE_URL}/purchase/kpis`, { headers: adminHeaders });
    assert.strictEqual(res.status, 200);
    const kpis = await res.json();
    assert.ok(kpis.confirmedCount >= 1, 'Should have at least 1 confirmed order');
    assert.ok(kpis.cancelledCount >= 1, 'Should have at least 1 cancelled order');
    assert.ok(parseFloat(kpis.totalConfirmedAmount) > 0);
  });
});
