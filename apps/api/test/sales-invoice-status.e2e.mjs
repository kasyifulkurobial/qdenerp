// Phase 18.2 — Quotation Sending & Invoicing Status E2E Suite
// Run via: node --test apps/api/test/sales-invoice-status.e2e.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { PrismaClient } from '@prisma/client';

const BASE_URL = process.env.API_URL || 'http://localhost:4000/api/v1';
const prisma = new PrismaClient();

test('Phase 18.2 — Quotation Sending, Invoicing Status & Templates E2E Suite', async (t) => {
  let adminToken = '';
  let adminHeaders = {};
  let tenantId = '';
  let companyId = '';
  let customerContactId = '';
  let product1 = null;
  let product2 = null;
  let templateId = '';

  const runId = `${Date.now().toString().slice(-4)}-${Math.floor(Math.random() * 10000)}`;
  const createdQuotationIds = [];
  const createdInvoiceIds = [];
  const createdTemplateIds = [];

  t.after(async () => {
    try {
      for (const invId of createdInvoiceIds) {
        await prisma.invoiceLine.deleteMany({ where: { invoiceId: invId } });
        await prisma.invoice.deleteMany({ where: { id: invId } });
      }
      for (const qId of createdQuotationIds) {
        await prisma.mailLog.deleteMany({ where: { documentId: qId } });
        await prisma.stockMovement.deleteMany({ where: { operation: { salesOrderId: qId } } });
        await prisma.stockOperationLine.deleteMany({ where: { operation: { salesOrderId: qId } } });
        await prisma.stockOperation.deleteMany({ where: { salesOrderId: qId } });
        await prisma.salesOrderTag.deleteMany({ where: { salesOrderId: qId } });
        await prisma.salesOrderLine.deleteMany({ where: { salesOrderId: qId } });
        await prisma.salesOrder.deleteMany({ where: { id: qId } });
      }
      for (const tId of createdTemplateIds) {
        await prisma.quotationTemplateLine.deleteMany({ where: { templateId: tId } });
        await prisma.quotationTemplate.deleteMany({ where: { id: tId } });
      }
    } catch (err) {
      console.warn('Cleanup warning:', err?.message);
    } finally {
      await prisma.$disconnect();
    }
  });

  // 1. Authenticate Admin
  await t.test('1. Admin authenticates', async () => {
    const res = await fetch(`${BASE_URL}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'admin@nusa.erp',
        password: 'Admin123!',
      }),
    });
    assert.equal(res.status, 200, `Login should return 200, got ${res.status}`);
    const data = await res.json();
    adminToken = data.token;
    tenantId = data.session.tenant.id;
    companyId = data.session.activeCompany.id;
    adminHeaders = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminToken}`,
    };
    assert.ok(tenantId, 'Tenant ID must be present');
    assert.ok(companyId, 'Company ID must be present');
  });

  // 2. Resolve Master Fixtures
  await t.test('2. Resolve master data fixtures (Customer, Products)', async () => {
    let customer = await prisma.contact.findFirst({
      where: { tenantId, companyId, isCustomer: true, isActive: true },
    });
    if (!customer) {
      customer = await prisma.contact.create({
        data: {
          tenantId,
          companyId,
          name: `PT Pelanggan Sejahtera ${runId}`,
          isCustomer: true,
          email: `sales.cust.${runId}@example.com`,
          phone: '081234567890',
        },
      });
    }
    customerContactId = customer.id;

    const products = await prisma.product.findMany({
      where: { tenantId, companyId, isActive: true },
      take: 2,
      include: { baseUom: true },
    });
    assert.ok(products.length >= 2, 'Need at least 2 active products in the system');
    product1 = products[0];
    product2 = products[1];
  });

  // 3. Create Quotation Template
  await t.test('3. Quotation Templates — create, list & get by ID', async () => {
    const createPayload = {
      name: `Standard B2B Package ${runId}`,
      validityDays: 14,
      notes: 'Harga belum termasuk ongkos kirim ke luar Jabodetabek.',
      termsAndConditions: 'Pembayaran DP 30% saat PO dan pelunasan Net 30.',
      lines: [
        {
          sequence: 10,
          lineType: 'SECTION',
          name: 'Paket Perangkat Keras',
        },
        {
          sequence: 20,
          lineType: 'PRODUCT',
          productId: product1.id,
          name: product1.name,
          quantity: 2,
          uomId: product1.baseUomId,
          unitPrice: 150000,
          discountPercent: 5,
        },
        {
          sequence: 30,
          lineType: 'PRODUCT',
          productId: product2.id,
          name: product2.name,
          quantity: 1,
          uomId: product2.baseUomId,
          unitPrice: 200000,
          discountPercent: 0,
          isOptional: true,
        },
      ],
    };

    const res = await fetch(`${BASE_URL}/sales/quotation-templates`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify(createPayload),
    });
    assert.equal(res.status, 201, `Template creation should return 201, got ${res.status}`);
    const created = await res.json();
    assert.ok(created.id, 'Template ID must be returned');
    assert.equal(created.name, createPayload.name);
    assert.equal(created.validityDays, 14);
    assert.equal(created.linesCount, 3);
    templateId = created.id;
    createdTemplateIds.push(templateId);

    // List templates
    const listRes = await fetch(`${BASE_URL}/sales/quotation-templates`, {
      headers: adminHeaders,
    });
    assert.equal(listRes.status, 200);
    const list = await listRes.json();
    const found = list.find((t) => t.id === templateId);
    assert.ok(found, 'Created template must appear in list');

    // Get by ID
    const getRes = await fetch(`${BASE_URL}/sales/quotation-templates/${templateId}`, {
      headers: adminHeaders,
    });
    assert.equal(getRes.status, 200);
    const detail = await getRes.json();
    assert.equal(detail.lines.length, 3);
    assert.equal(detail.lines[0].lineType, 'SECTION');
    assert.equal(detail.lines[1].lineType, 'PRODUCT');
    assert.equal(detail.lines[2].isOptional, true);
  });

  let quotationId = '';

  // 4. Quotation Creation with Template
  await t.test('4. Quotation — create using Quotation Template & verify initial statuses', async () => {
    const payload = {
      customerId: customerContactId,
      templateId,
      lines: [], // Empty lines triggers template line expansion
    };

    const res = await fetch(`${BASE_URL}/sales/orders`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify(payload),
    });
    assert.equal(res.status, 201, `Quotation creation should return 201, got ${res.status}`);
    const created = await res.json();
    assert.ok(created.id, 'Quotation ID must be present');
    quotationId = created.id;
    createdQuotationIds.push(quotationId);

    assert.equal(created.templateId, templateId);
    assert.equal(created.status, 'DRAFT');
    assert.equal(created.invoiceStatus, 'NOTHING');
    assert.equal(created.isLocked, false);
    assert.ok(created.expirationDate, 'Expiration date should be computed from template validity days');
    assert.ok(created.lines.length >= 2, 'Lines should be populated from template');
  });

  // 5. Send Quotation by Email
  await t.test('5. Outbound Email — send quotation PDF & advance status to SENT', async () => {
    const sendPayload = {
      recipientEmail: `klien.${runId}@example.com`,
      recipientName: 'Budi Santoso',
      subject: `Penawaran Harga Resmi Nusa ERP #${runId}`,
      bodyText: 'Berikut kami lampirkan dokumen penawaran harga untuk ditindaklanjuti.',
      attachPdf: true,
    };

    const res = await fetch(`${BASE_URL}/sales/orders/${quotationId}/send-email`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify(sendPayload),
    });
    assert.equal(res.status, 201, `Send email should return 201, got ${res.status}`);
    const emailResult = await res.json();
    assert.equal(emailResult.success, true);
    assert.ok(emailResult.mailLogId, 'Mail log ID should be returned');

    // Verify order status advanced to SENT
    const getRes = await fetch(`${BASE_URL}/sales/orders/${quotationId}`, {
      headers: adminHeaders,
    });
    const order = await getRes.json();
    assert.equal(order.status, 'SENT', 'Quotation status should automatically advance to SENT');

    // Verify MailLog entry in database
    const mailLog = await prisma.mailLog.findUnique({
      where: { id: emailResult.mailLogId },
    });
    assert.ok(mailLog, 'MailLog record must be persisted in database');
    assert.equal(mailLog.recipientEmail, sendPayload.recipientEmail);
    assert.equal(mailLog.documentType, 'SALES_ORDER');
    assert.equal(mailLog.hasAttachment, true);
    assert.ok(mailLog.attachmentName?.endsWith('.pdf'), 'Attachment must be a PDF file');
  });

  // 6. WhatsApp Share Link
  await t.test('6. WhatsApp Share — generate localized message & direct wa.me link', async () => {
    const res = await fetch(`${BASE_URL}/sales/orders/${quotationId}/whatsapp-share`, {
      headers: adminHeaders,
    });
    assert.equal(res.status, 200, `WhatsApp share should return 200, got ${res.status}`);
    const share = await res.json();
    assert.ok(share.whatsappUrl, 'whatsappUrl must be returned');
    assert.ok(share.whatsappUrl.startsWith('https://wa.me/'), 'URL must target wa.me API');
    assert.ok(share.messageText.includes('Penawaran Harga'), 'Message should be in polite Indonesian');
    assert.ok(share.messageText.includes(share.documentNumber), 'Message must mention document number');
  });

  // 7. Order Confirmation & Invoicing Status Transition
  await t.test('7. Order Confirmation — status CONFIRMED & invoiceStatus TO_INVOICE', async () => {
    const res = await fetch(`${BASE_URL}/sales/orders/${quotationId}/confirm`, {
      method: 'POST',
      headers: adminHeaders,
    });
    assert.equal(res.status, 201, `Confirm should return 201, got ${res.status}`);
    const confirmed = await res.json();
    assert.equal(confirmed.status, 'CONFIRMED');
    assert.equal(confirmed.invoiceStatus, 'TO_INVOICE', 'Confirmed order must have invoiceStatus TO_INVOICE');
    assert.ok(confirmed.confirmedAt);
  });

  // 8. Order Locking & Unlock
  await t.test('8. Order Locking — lock prevents modifications; unlock restores', async () => {
    // Lock order
    const lockRes = await fetch(`${BASE_URL}/sales/orders/${quotationId}/lock`, {
      method: 'POST',
      headers: adminHeaders,
    });
    assert.equal(lockRes.status, 201, `Lock should return 201, got ${lockRes.status}`);
    const locked = await lockRes.json();
    assert.equal(locked.isLocked, true);
    assert.ok(locked.lockedAt);

    // Attempt to update while locked -> must fail
    const updateRes = await fetch(`${BASE_URL}/sales/orders/${quotationId}`, {
      method: 'PATCH',
      headers: adminHeaders,
      body: JSON.stringify({
        customerReference: 'TEST-SHOULD-FAIL',
      }),
    });
    assert.equal(updateRes.status, 400, 'Modifying locked order must be rejected with 400 Bad Request');
    const updateErr = await updateRes.json();
    assert.ok(updateErr.message.includes('locked'), 'Error message must mention order is locked');

    // Unlock order
    const unlockRes = await fetch(`${BASE_URL}/sales/orders/${quotationId}/unlock`, {
      method: 'POST',
      headers: adminHeaders,
    });
    assert.equal(unlockRes.status, 201, `Unlock should return 201, got ${unlockRes.status}`);
    const unlocked = await unlockRes.json();
    assert.equal(unlocked.isLocked, false);
    assert.equal(unlocked.lockedAt, null);
  });

  // 9. Orders To Invoice Filter
  await t.test('9. Orders To Invoice — query endpoint returns orders ready for billing', async () => {
    const res = await fetch(`${BASE_URL}/sales/orders/to-invoice`, {
      headers: adminHeaders,
    });
    assert.equal(res.status, 200, `To-invoice query should return 200, got ${res.status}`);
    const data = await res.json();
    const found = data.data.find((o) => o.id === quotationId);
    assert.ok(found, 'Our confirmed order must appear in orders/to-invoice');
    assert.equal(found.invoiceStatus, 'TO_INVOICE');
  });

  // 10. Invoicing Bridge & Full Invoicing Transition
  await t.test('10. Invoicing Bridge — generate invoice transitions invoiceStatus to INVOICED', async () => {
    const invRes = await fetch(`${BASE_URL}/invoicing/integrations/sales-orders/${quotationId}/invoice`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        kind: 'REGULAR',
        basis: 'ORDERED',
        requestKey: `req-inv-${Date.now()}-${runId}`,
      }),
    });
    assert.equal(invRes.status, 201, `Invoice generation should return 201, got ${invRes.status}`);
    const invData = await invRes.json();
    assert.ok(invData.invoice.id, 'Invoice ID must be present');
    createdInvoiceIds.push(invData.invoice.id);

    // Verify order's invoiceStatus transitioned to INVOICED
    const soRes = await fetch(`${BASE_URL}/sales/orders/${quotationId}`, {
      headers: adminHeaders,
    });
    const order = await soRes.json();
    assert.equal(order.invoiceStatus, 'INVOICED', 'Order invoiceStatus must transition to INVOICED when fully invoiced');
  });

  // 11. "Set to Quotation" Workflow & Guard
  await t.test('11. Set to Quotation — rejected when active invoice exists; reverts to DRAFT after cancel', async () => {
    // 1. Attempt while active invoice exists -> should be rejected
    const failRes = await fetch(`${BASE_URL}/sales/orders/${quotationId}/set-to-quotation`, {
      method: 'POST',
      headers: adminHeaders,
    });
    assert.equal(failRes.status, 400, 'Set to quotation must fail when active invoice exists');

    // 2. Cancel the linked invoice
    for (const invId of createdInvoiceIds) {
      await prisma.invoiceLine.deleteMany({ where: { invoiceId: invId } });
      await prisma.invoice.deleteMany({ where: { id: invId } });
    }
    createdInvoiceIds.length = 0;

    // 3. Now retry Set to Quotation -> should succeed and revert to DRAFT
    const revertRes = await fetch(`${BASE_URL}/sales/orders/${quotationId}/set-to-quotation`, {
      method: 'POST',
      headers: adminHeaders,
    });
    assert.equal(revertRes.status, 201, `Set to quotation should succeed, got ${revertRes.status}`);
    const reverted = await revertRes.json();
    assert.equal(reverted.status, 'DRAFT', 'Order status must revert back to DRAFT');
    assert.equal(reverted.invoiceStatus, 'NOTHING', 'Invoice status must reset to NOTHING');
    assert.equal(reverted.confirmedAt, null, 'confirmedAt must be cleared');
  });
});
