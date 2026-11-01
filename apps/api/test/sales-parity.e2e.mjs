// Phase 18.1c — Sales Order Enhancements & "Other Info" Parity E2E Suite
// Run via: node --test apps/api/test/sales-parity.e2e.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { PrismaClient } from '@prisma/client';

const BASE_URL = process.env.API_URL || 'http://localhost:4000/api/v1';
const prisma = new PrismaClient();

test('Phase 18.1c — Sales Order Enhancements & "Other Info" Parity E2E Suite', async (t) => {
  let adminToken = '';
  let adminHeaders = {};
  let tenantId = '';
  let companyId = '';
  let customerContactId = '';
  let product1 = null;
  let product2 = null;

  let teamId = '';
  let tagId = '';
  let paymentTermId = '';
  let priceListId = '';
  let warehouseId = '';
  let campaignId = '';
  let mediumId = '';
  let sourceId = '';

  const runId = `${Date.now().toString().slice(-4)}-${Math.floor(Math.random() * 10000)}`;
  const createdQuotationIds = [];
  const createdInvoiceIds = [];

  t.after(async () => {
    try {
      for (const invId of createdInvoiceIds) {
        await prisma.invoiceLine.deleteMany({ where: { invoiceId: invId } });
        await prisma.invoice.deleteMany({ where: { id: invId } });
      }
      for (const qId of createdQuotationIds) {
        await prisma.stockMovement.deleteMany({ where: { operation: { salesOrderId: qId } } });
        await prisma.stockOperationLine.deleteMany({ where: { operation: { salesOrderId: qId } } });
        await prisma.stockOperation.deleteMany({ where: { salesOrderId: qId } });
        await prisma.salesOrderTag.deleteMany({ where: { salesOrderId: qId } });
        await prisma.salesOrderLine.deleteMany({ where: { salesOrderId: qId } });
        await prisma.salesOrder.deleteMany({ where: { id: qId } });
      }
      if (priceListId) {
        await prisma.priceListItem.deleteMany({ where: { priceListId } });
        await prisma.priceList.deleteMany({ where: { id: priceListId } });
      }
      if (teamId) {
        await prisma.salesTeamMember.deleteMany({ where: { teamId } });
        await prisma.salesTeam.deleteMany({ where: { id: teamId } });
      }
      if (tagId) {
        await prisma.tag.deleteMany({ where: { id: tagId } });
      }
      if (campaignId) await prisma.utmCampaign.deleteMany({ where: { id: campaignId } });
      if (mediumId) await prisma.utmMedium.deleteMany({ where: { id: mediumId } });
      if (sourceId) await prisma.utmSource.deleteMany({ where: { id: sourceId } });
    } catch (e) {
      console.warn('Cleanup error:', e);
    }
    await prisma.$disconnect();
  });

  await t.test('1. Admin authenticates', async () => {
    const res = await fetch(`${BASE_URL}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'admin@nusa.erp', password: 'Admin123!' }),
    });

    assert.equal(res.status, 200, 'Admin login should succeed');
    const data = await res.json();
    adminToken = data.token;
    tenantId = data.session.tenant.id;
    companyId = data.session.activeCompany.id;
    adminHeaders = {
      Authorization: `Bearer ${adminToken}`,
      'Content-Type': 'application/json',
    };
  });

  await t.test('2. Resolve master data fixtures (Customer, Products, Warehouse)', async () => {
    // Ensure all required modules are active
    for (const mod of ['sales', 'invoicing', 'inventory', 'retail', 'contacts', 'products']) {
      await prisma.moduleInstallation.upsert({
        where: { tenantId_moduleId: { tenantId, moduleId: mod } },
        update: { status: 'INSTALLED' },
        create: { tenantId, moduleId: mod, installedVersion: '1.0.0', status: 'INSTALLED' },
      });
    }

    // Clean up any stale test price lists
    await prisma.priceListItem.deleteMany({ where: { priceList: { name: { startsWith: 'Custom Corporate List' } } } });
    await prisma.priceList.deleteMany({ where: { name: { startsWith: 'Custom Corporate List' } } });

    // 1. Customer
    const contact = await prisma.contact.findFirst({
      where: { tenantId, companyId, isCustomer: true, isActive: true },
    });
    assert.ok(contact, 'Customer contact must exist');
    customerContactId = contact.id;

    // 2. Products
    const products = await prisma.product.findMany({
      where: { tenantId, companyId, canBeSold: true, isActive: true },
      take: 2,
    });
    assert.ok(products.length >= 2, 'At least 2 sellable products must exist');
    product1 = products[0];
    product2 = products[1];

    // 3. Warehouse
    const wh = await prisma.warehouse.findFirst({
      where: { tenantId, companyId, isActive: true },
    });
    assert.ok(wh, 'Warehouse must exist');
    warehouseId = wh.id;
  });

  await t.test('3. Setup commercial metadata fixtures (Team, Tag, UTM, Payment Term, Pricelist)', async () => {
    // 1. Sales Team
    const teamRes = await fetch(`${BASE_URL}/sales-teams`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        name: `Enterprise Sales ${runId}`,
        invoicingTarget: 250000000,
      }),
    });
    assert.equal(teamRes.status, 201, 'Sales team creation should return 201');
    const teamData = await teamRes.json();
    teamId = teamData.id;

    // 2. Tag
    const tagRes = await fetch(`${BASE_URL}/tags`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        name: `High Priority ${runId}`,
        colorHex: '#2563eb',
      }),
    });
    assert.equal(tagRes.status, 201, 'Tag creation should return 201');
    const tagData = await tagRes.json();
    tagId = tagData.id;

    // 3. UTM Campaign, Medium, Source
    const campRes = await fetch(`${BASE_URL}/utm/campaigns`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({ name: `Q4_Enterprise_Push_${runId}` }),
    });
    assert.equal(campRes.status, 201);
    campaignId = (await campRes.json()).id;

    const medRes = await fetch(`${BASE_URL}/utm/mediums`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({ name: `Direct_Sales_${runId}` }),
    });
    assert.equal(medRes.status, 201);
    mediumId = (await medRes.json()).id;

    const srcRes = await fetch(`${BASE_URL}/utm/sources`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({ name: `Customer_Referral_${runId}` }),
    });
    assert.equal(srcRes.status, 201);
    sourceId = (await srcRes.json()).id;

    // 4. Payment Term (e.g. Net 30)
    const termsRes = await fetch(`${BASE_URL}/payment-terms`, {
      headers: adminHeaders,
    });
    assert.equal(termsRes.status, 200);
    const terms = await termsRes.json();
    const net30 = terms.find((t) => t.name.toLowerCase().includes('30')) || terms.find((t) => t.name === 'Immediate Payment') || terms[0];
    assert.ok(net30, 'A payment term must exist');
    paymentTermId = net30.id;

    // 5. Pricelist with fixed price override for product1
    const plRes = await fetch(`${BASE_URL}/retail/price-lists`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        name: `Custom Corporate List ${runId}`,
        priority: 888,
        isActive: true,
        items: [
          {
            productId: product1.id,
            fixedPrice: 850000,
          },
        ],
      }),
    });
    if (plRes.status !== 201) {
      const plErr = await plRes.json().catch(() => null);
      console.error('Price list creation error:', plRes.status, plErr);
    }
    assert.equal(plRes.status, 201, 'Price list creation should return 201');
    const plData = await plRes.json();
    priceListId = plData.id;
  });

  let quotationId = '';
  await t.test('4. Quotation — create with Other Info, Section, Note, and Optional Products', async () => {
    const payload = {
      customerId: customerContactId,
      teamId,
      customerReference: `PO/CLI/${runId}/001`,
      tagIds: [tagId],
      paymentTermId,
      priceListId,
      warehouseId,
      deliveryDate: '2026-11-20T00:00:00.000Z',
      invoiceAddressSnapshot: 'Gedung Cyber 2 Lantai 18, Jl. HR Rasuna Said, Jakarta Selatan',
      deliveryAddressSnapshot: 'Kawasan Industri MM2100 Blok C-3, Cikarang Barat, Bekasi',
      sourceDocument: `LEAD-INB-${runId}`,
      utmCampaignId: campaignId,
      utmMediumId: mediumId,
      utmSourceId: sourceId,
      notes: 'Harap dikirim dengan packing kayu khusus.',
      termsAndConditions: 'Garansi resmi 12 bulan sejak tanggal penerimaan barang.',
      lines: [
        {
          sequence: 1,
          lineType: 'SECTION',
          description: 'Paket Perangkat Keras Utama',
        },
        {
          sequence: 2,
          lineType: 'PRODUCT',
          productId: product1.id,
          description: 'Server Node Rackmount 1U',
          quantity: 2,
          uomId: product1.baseUomId,
          unitPrice: 1000000,
          discountPercent: 0,
        },
        {
          sequence: 3,
          lineType: 'NOTE',
          description: 'Catatan teknis: Termasuk kabel daya redundancy C13-C14.',
        },
        {
          sequence: 4,
          lineType: 'PRODUCT',
          isOptional: true,
          productId: product2.id,
          description: 'Optional Redundant Power Supply (Opsional)',
          quantity: 2,
          uomId: product2.baseUomId,
          unitPrice: 500000,
          discountPercent: 0,
        },
      ],
    };

    const res = await fetch(`${BASE_URL}/sales/orders`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify(payload),
    });

    if (res.status !== 201) {
      const errBody = await res.json().catch(() => null);
      console.error('Subtest 4 failed:', res.status, errBody);
    }
    assert.equal(res.status, 201, 'Quotation creation should return 201');
    const order = await res.json();
    quotationId = order.id;
    createdQuotationIds.push(quotationId);

    // Validate Other Info fields
    assert.equal(order.customerReference, `PO/CLI/${runId}/001`);
    assert.equal(order.teamId, teamId);
    assert.equal(order.paymentTermId, paymentTermId);
    assert.equal(order.priceListId, priceListId);
    assert.equal(order.warehouseId, warehouseId);
    assert.equal(order.sourceDocument, `LEAD-INB-${runId}`);
    assert.equal(order.utmCampaignId, campaignId);
    assert.equal(order.utmMediumId, mediumId);
    assert.equal(order.utmSourceId, sourceId);
    assert.ok(order.invoiceAddressSnapshot.includes('Gedung Cyber 2'));
    assert.ok(order.deliveryAddressSnapshot.includes('Kawasan Industri MM2100'));
    assert.equal(order.tags.length, 1);
    assert.equal(order.tags[0].id, tagId);

    // Validate Lines & Parity Computations
    assert.equal(order.lines.length, 4);

    const sectionLine = order.lines.find((l) => l.lineType === 'SECTION');
    assert.ok(sectionLine, 'Section line must exist');
    assert.equal(sectionLine.description, 'Paket Perangkat Keras Utama');
    assert.equal(Number(sectionLine.subtotal), 0, 'Section subtotal must be 0');
    assert.equal(Number(sectionLine.taxAmount), 0, 'Section tax must be 0');

    const noteLine = order.lines.find((l) => l.lineType === 'NOTE');
    assert.ok(noteLine, 'Note line must exist');
    assert.ok(noteLine.description.includes('Catatan teknis'));
    assert.equal(Number(noteLine.subtotal), 0, 'Note subtotal must be 0');

    const productLine = order.lines.find((l) => l.lineType === 'PRODUCT' && !l.isOptional);
    assert.ok(productLine, 'Standard product line must exist');
    assert.equal(Number(productLine.quantity), 2);
    assert.equal(Number(productLine.subtotal), 2000000);

    const optionalLine = order.lines.find((l) => l.isOptional === true);
    assert.ok(optionalLine, 'Optional product line must exist');
    assert.equal(optionalLine.isOptional, true);
    assert.equal(Number(optionalLine.quantity), 2);
    assert.equal(Number(optionalLine.subtotal), 1000000);

    // CRITICAL: Optional product line must be excluded from the main document subtotal & totalAmount!
    // Total should be only 2 * 1,000,000 = 2,000,000 (+ VAT if PKP)
    assert.equal(
      Number(order.subtotal),
      2000000,
      'Document subtotal must include only mandatory lines, excluding optional lines',
    );
  });

  await t.test('5. Dynamic Pricelist Line Pricing — auto-lookup from PriceList', async () => {
    // When a quotation has priceListId and a product line is added without explicit unitPrice,
    // it should resolve the price from PriceListItem (850,000)
    const payload = {
      customerId: customerContactId,
      priceListId,
      lines: [
        {
          sequence: 1,
          lineType: 'PRODUCT',
          productId: product1.id,
          quantity: 3,
          uomId: product1.baseUomId,
          // unitPrice omitted/zero: should resolve to 850,000
        },
      ],
    };

    const res = await fetch(`${BASE_URL}/sales/orders`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify(payload),
    });

    assert.equal(res.status, 201);
    const order = await res.json();
    createdQuotationIds.push(order.id);

    const line = order.lines[0];
    assert.equal(
      Number(line.unitPrice),
      850000,
      'Unit price must be automatically resolved from the PriceListItem',
    );
    assert.equal(Number(line.subtotal), 3 * 850000);
  });

  await t.test('6. Quotation — update Other Info and line attributes', async () => {
    const updateRes = await fetch(`${BASE_URL}/sales/orders/${quotationId}`, {
      method: 'PATCH',
      headers: adminHeaders,
      body: JSON.stringify({
        customerReference: `PO/CLI/${runId}/001-REV1`,
        sourceDocument: `LEAD-INB-${runId}-UPDATED`,
        notes: 'Catatan pengiriman diperbarui.',
      }),
    });

    assert.equal(updateRes.status, 200, 'Update quotation should succeed');
    const updated = await updateRes.json();
    assert.equal(updated.customerReference, `PO/CLI/${runId}/001-REV1`);
    assert.equal(updated.sourceDocument, `LEAD-INB-${runId}-UPDATED`);
    assert.equal(updated.notes, 'Catatan pengiriman diperbarui.');
  });

  await t.test('7. Confirmation & Invoicing Bridge — inherit paymentTermId and compute dueDate', async () => {
    // 1. Mark as sent
    const sentRes = await fetch(`${BASE_URL}/sales/orders/${quotationId}/mark-sent`, {
      method: 'POST',
      headers: adminHeaders,
    });
    assert.ok(sentRes.status === 200 || sentRes.status === 201, `mark-sent returned ${sentRes.status}`);

    // 2. Confirm order
    const confirmRes = await fetch(`${BASE_URL}/sales/orders/${quotationId}/confirm`, {
      method: 'POST',
      headers: adminHeaders,
    });
    assert.ok(confirmRes.status === 200 || confirmRes.status === 201, `confirm returned ${confirmRes.status}`);
    const confirmedOrder = await confirmRes.json();
    assert.equal(confirmedOrder.status, 'CONFIRMED');

    // 3. Generate Invoice from confirmed Sales Order
    const invRes = await fetch(
      `${BASE_URL}/invoicing/integrations/sales-orders/${quotationId}/invoice`,
      {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({
          kind: 'REGULAR',
          basis: 'ORDERED',
          requestKey: `req-inv-${Date.now()}-${runId}`,
        }),
      },
    );

    assert.equal(invRes.status, 201, 'Invoice generation should return 201');
    const invResult = await invRes.json();
    assert.ok(invResult.invoice, 'Must return generated invoice');
    const invoice = invResult.invoice;
    createdInvoiceIds.push(invoice.id);

    // 4. Fetch full invoice detail
    const detailRes = await fetch(`${BASE_URL}/invoicing/invoices/${invoice.id}`, {
      headers: adminHeaders,
    });
    assert.equal(detailRes.status, 200, 'Invoice detail fetch should return 200');
    const invoiceDetail = await detailRes.json();

    // Verify invoice inherits paymentTermId from Sales Order
    assert.equal(
      invoiceDetail.paymentTermId,
      paymentTermId,
      'Invoice must inherit paymentTermId from Sales Order',
    );

    // Verify invoice has computed dueDate
    assert.ok(invoiceDetail.dueDate, 'Invoice must have a computed dueDate');
    assert.ok(
      invoiceDetail.dueDate.slice(0, 10) >= invoiceDetail.invoiceDate.slice(0, 10),
      'Invoice dueDate must be on or after invoiceDate',
    );
  });
});
