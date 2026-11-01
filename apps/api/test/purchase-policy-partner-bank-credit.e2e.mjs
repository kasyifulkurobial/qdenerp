// Phase 18.4d — Purchase Billing Control (Received/Billed Quantities & Policy),
// Partner Bank Accounts & Customer Credit Limit E2E suite.
//
// Runs against an API instance connected to an ISOLATED database:
//   DATABASE_URL=...nusa_erp_test PORT=4100 node dist/main.js
//   DATABASE_URL=...nusa_erp_test API_URL=http://127.0.0.1:4100/api/v1 node --test test/purchase-policy-partner-bank-credit.e2e.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { PrismaClient } from '@prisma/client';

const BASE_URL = process.env.API_URL || 'http://127.0.0.1:4100/api/v1';
if (!/_test\b|_test\?/.test(process.env.DATABASE_URL || '')) {
  throw new Error(
    'purchase-policy-partner-bank-credit.e2e.mjs refuses to run: DATABASE_URL must point to an isolated *_test database.',
  );
}

const prisma = new PrismaClient();
const TAG = Date.now().toString(36).slice(-5).toUpperCase();
const TODAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date());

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

test('Nusa ERP — Purchase Billing Control, Partner Bank Accounts & Customer Credit Limit E2E (Phase 18.4d)', async (t) => {
  const ctx = {
    contacts: [],
    products: [],
    purchaseOrders: [],
    operations: [],
    invoices: [],
    journalEntries: [],
  };

  t.after(async () => {
    await prisma.stockValuationLayer.deleteMany({ where: { productId: { in: ctx.products } } });
    await prisma.stockMovement.deleteMany({ where: { productId: { in: ctx.products } } });
    await prisma.stockReservation.deleteMany({ where: { productId: { in: ctx.products } } });
    await prisma.stockOperationLine.deleteMany({ where: { productId: { in: ctx.products } } });
    await prisma.stockOperation.updateMany({
      where: { id: { in: ctx.operations } },
      data: { journalEntryId: null, backorderOfId: null },
    });
    await prisma.stockOperation.deleteMany({ where: { id: { in: ctx.operations } } });
    await prisma.journalEntryLine.deleteMany({
      where: {
        OR: [
          { entryId: { in: ctx.journalEntries } },
          { entry: { invoiceId: { in: ctx.invoices } } },
        ],
      },
    });
    await prisma.journalEntry.deleteMany({
      where: {
        OR: [{ id: { in: ctx.journalEntries } }, { invoiceId: { in: ctx.invoices } }],
      },
    });
    await prisma.invoiceLine.deleteMany({ where: { invoiceId: { in: ctx.invoices } } });
    await prisma.invoice.deleteMany({ where: { id: { in: ctx.invoices } } });
    await prisma.purchaseOrderLine.deleteMany({
      where: { purchaseOrderId: { in: ctx.purchaseOrders } },
    });
    await prisma.purchaseOrder.deleteMany({ where: { id: { in: ctx.purchaseOrders } } });
    await prisma.product.deleteMany({ where: { id: { in: ctx.products } } });
    await prisma.contactBankAccount.deleteMany({ where: { contactId: { in: ctx.contacts } } });
    await prisma.contact.deleteMany({ where: { id: { in: ctx.contacts } } });
    await prisma.$disconnect();
  });

  const A = () => ({ token: ctx.admin });

  await t.test('1. Setup session & ensure required modules are installed', async () => {
    const admin = (
      await api('POST', '/auth/login', {
        body: { email: 'admin@nusa.erp', password: 'Admin123!' },
      })
    ).data;
    ctx.admin = admin.token;
    ctx.tenantId = admin.session.tenant.id;
    ctx.hq = admin.session.activeCompany.id;

    for (const moduleId of [
      'contacts',
      'products',
      'inventory',
      'purchase',
      'invoicing',
      'accounting',
    ]) {
      await prisma.moduleInstallation.upsert({
        where: { tenantId_moduleId: { tenantId: ctx.tenantId, moduleId } },
        create: { tenantId: ctx.tenantId, moduleId, status: 'INSTALLED', installedVersion: '1.0.0' },
        update: { status: 'INSTALLED' },
      });
    }

    const uoms = await api('GET', '/uom', A());
    ok(uoms, 'list UoMs');
    ctx.pcsUomId = uoms.data.find((u) => u.isBaseUnit)?.id || uoms.data[0].id;
  });

  await t.test('2. Partner Bank Accounts & Customer Credit Limit CRUD on Contact', async () => {
    const created = await api('POST', '/contacts', {
      ...A(),
      body: {
        name: `PT Mitra Niaga ${TAG}`,
        type: 'COMPANY',
        isCustomer: true,
        isVendor: true,
        creditLimit: 10000000,
        bankAccounts: [
          {
            bankName: 'BCA',
            accountNumber: '1234567890',
            accountHolder: `PT Mitra Niaga ${TAG}`,
            branch: 'KCU Sudirman',
            isPrimary: true,
          },
          {
            bankName: 'Bank Mandiri',
            accountNumber: '1220098765432',
            accountHolder: `PT Mitra Niaga ${TAG}`,
            branch: 'KC Gatot Subroto',
            isPrimary: false,
          },
        ],
      },
    });
    ok(created, 'create contact with creditLimit and bankAccounts');
    ctx.contacts.push(created.data.id);
    ctx.partnerId = created.data.id;

    assert.equal(created.data.creditLimit, '10000000.00');
    assert.equal(created.data.bankAccounts.length, 2);
    assert.equal(created.data.bankAccounts[0].bankName, 'BCA');
    assert.equal(created.data.bankAccounts[0].accountNumber, '1234567890');
    assert.equal(created.data.bankAccounts[0].isPrimary, true);
    assert.equal(created.data.bankAccounts[1].bankName, 'Bank Mandiri');
    assert.equal(created.data.bankAccounts[1].isPrimary, false);

    // Update creditLimit to 15,000,000 and make Mandiri primary
    const updated = await api('PATCH', `/contacts/${ctx.partnerId}`, {
      ...A(),
      body: {
        creditLimit: 15000000,
        bankAccounts: [
          {
            bankName: 'Bank Mandiri',
            accountNumber: '1220098765432',
            accountHolder: `PT Mitra Niaga ${TAG}`,
            branch: 'KC Gatot Subroto',
            isPrimary: true,
          },
          {
            bankName: 'BRI',
            accountNumber: '020601000999301',
            accountHolder: `PT Mitra Niaga ${TAG}`,
            branch: 'KCK Jakarta',
            isPrimary: false,
          },
        ],
      },
    });
    ok(updated, 'update contact creditLimit and bankAccounts');
    assert.equal(updated.data.creditLimit, '15000000.00');
    assert.equal(updated.data.bankAccounts.length, 2);
    assert.equal(updated.data.bankAccounts[0].bankName, 'Bank Mandiri');
    assert.equal(updated.data.bankAccounts[0].isPrimary, true);
    assert.equal(updated.data.bankAccounts[1].bankName, 'BRI');
  });

  await t.test('3. Customer Credit Limit exposure & creditExceeded check on Invoicing Contact Summary', async () => {
    const sumBefore = await api('GET', `/invoicing/integrations/contacts/${ctx.partnerId}`, A());
    ok(sumBefore, 'get contact invoicing summary before invoice');
    assert.equal(sumBefore.data.creditLimit, '15000000.00');
    assert.equal(sumBefore.data.receivableDue, '0.00');
    assert.equal(sumBefore.data.availableCredit, '15000000.00');
    assert.equal(sumBefore.data.creditExceeded, false);

    // Create & post a customer invoice of Rp 18,000,000 (> Rp 15,000,000 credit limit)
    const inv = await api('POST', '/invoicing/invoices', {
      ...A(),
      body: {
        documentType: 'CUSTOMER_INVOICE',
        partnerId: ctx.partnerId,
        invoiceDate: `${TODAY}T00:00:00.000Z`,
        dueDate: `${TODAY}T00:00:00.000Z`,
        lines: [
          {
            description: 'Jasa Konsultasi ERP',
            quantity: 1,
            unitPrice: 18000000,
          },
        ],
      },
    });
    ok(inv, 'create customer invoice of Rp 18M');
    ctx.invoices.push(inv.data.id);

    const posted = await api('POST', `/invoicing/invoices/${inv.data.id}/post`, {
      ...A(),
      body: { version: inv.data.version },
    });
    ok(posted, 'post customer invoice of Rp 18M');

    const sumAfter = await api('GET', `/invoicing/integrations/contacts/${ctx.partnerId}`, A());
    ok(sumAfter, 'get contact invoicing summary after invoice');
    assert.equal(sumAfter.data.creditLimit, '15000000.00');
    assert.equal(sumAfter.data.receivableDue, '18000000.00');
    assert.equal(sumAfter.data.availableCredit, '0.00');
    assert.equal(sumAfter.data.creditExceeded, true);
  });

  await t.test('4. Product Purchase Billing Policy (RECEIVED vs ORDERED) & PO Received/Billed Quantities', async () => {
    const prodReceived = await api('POST', '/products', {
      ...A(),
      body: {
        name: `Mesin Espresso Policy RECEIVED ${TAG}`,
        internalReference: `SKU-REC-${TAG}`,
        productType: 'GOODS',
        purchasePolicy: 'RECEIVED',
        baseUomId: ctx.pcsUomId,
        salePrice: 5000000,
        purchasePrice: 3000000,
      },
    });
    ok(prodReceived, 'create product with purchasePolicy RECEIVED');
    ctx.products.push(prodReceived.data.id);
    ctx.prodReceivedId = prodReceived.data.id;
    assert.equal(prodReceived.data.purchasePolicy, 'RECEIVED');

    // Create PO for 10 units of prodReceived
    const po = await api('POST', '/purchase/orders', {
      ...A(),
      body: {
        vendorId: ctx.partnerId,
        orderDate: TODAY,
        lines: [
          {
            productId: ctx.prodReceivedId,
            description: 'Mesin Espresso Batch A',
            quantity: 10,
            uomId: ctx.pcsUomId,
            unitPrice: 3000000,
          },
        ],
      },
    });
    ok(po, 'create PO for 10 units');
    ctx.purchaseOrders.push(po.data.id);
    ctx.poId = po.data.id;

    const conf = await api('POST', `/purchase/orders/${ctx.poId}/confirm`, {
      ...A(),
      body: { version: po.data.version },
    });
    ok(conf, 'confirm PO');

    // Check PO detail lines: receivedQuantity = 0, billedQuantity = 0, purchasePolicy = RECEIVED
    const poDetail0 = await api('GET', `/purchase/orders/${ctx.poId}`, A());
    ok(poDetail0, 'get PO detail before receipt');
    assert.equal(poDetail0.data.lines[0].receivedQuantity, '0');
    assert.equal(poDetail0.data.lines[0].billedQuantity, '0');
    assert.equal(poDetail0.data.lines[0].purchasePolicy, 'RECEIVED');

    // Attempt to create vendor bill BEFORE receiving goods -> must fail with 400!
    const billBeforeReceipt = await api(
      'POST',
      `/invoicing/integrations/purchase-orders/${ctx.poId}/bill`,
      {
        ...A(),
        body: { requestKey: `rk-unrec-${TAG}` },
      },
    );
    assert.equal(
      billBeforeReceipt.status,
      400,
      `Expected 400 when billing unreceived RECEIVED-policy product, got ${billBeforeReceipt.status}`,
    );

    // Receive 6 units via Inventory Receipt
    const recLink = await api(
      'POST',
      `/inventory/integrations/purchase-orders/${ctx.poId}/receipt`,
      A(),
    );
    ok(recLink, 'ensure receipt for PO');
    const recId = recLink.data.operation.id;
    ctx.operations.push(recId);
    const recDetail = (await api('GET', `/inventory/operations/${recId}`, A())).data;

    const valRec = await api('POST', `/inventory/operations/${recId}/validate`, {
      ...A(),
      body: {
        version: recDetail.version,
        lines: recDetail.lines.map((l) => ({ lineId: l.id, doneQuantity: 6 })),
      },
    });
    ok(valRec, 'validate receipt of 6 units');
    if (valRec.data.operation.journalEntryId) {
      ctx.journalEntries.push(valRec.data.operation.journalEntryId);
    }
    if (valRec.data.backorder?.id) {
      ctx.operations.push(valRec.data.backorder.id);
    }

    // Check PO detail after receiving 6 units: receivedQuantity = 6, billedQuantity = 0
    const poDetailAfterRec = await api('GET', `/purchase/orders/${ctx.poId}`, A());
    ok(poDetailAfterRec, 'get PO detail after receiving 6 units');
    assert.equal(poDetailAfterRec.data.lines[0].receivedQuantity, '6');
    assert.equal(poDetailAfterRec.data.lines[0].billedQuantity, '0');

    // Generate Vendor Bill from PO -> must create draft for 6 units (received qty), not 10!
    const billGen = await api(
      'POST',
      `/invoicing/integrations/purchase-orders/${ctx.poId}/bill`,
      {
        ...A(),
        body: { requestKey: `rk-rec6-${TAG}` },
      },
    );
    ok(billGen, 'generate vendor bill after receiving 6 units');
    const billId = billGen.data.invoice.id;
    ctx.invoices.push(billId);

    const billDetail = (await api('GET', `/invoicing/invoices/${billId}`, A())).data;
    assert.equal(Number(billDetail.lines[0].quantity), 6);
    assert.equal(billDetail.totalAmount, '18000000.00');

    // Attempt to inflate draft bill quantity to 8 (> 6 received) and post -> must be rejected at post!
    const inflated = await api('PUT', `/invoicing/invoices/${billId}`, {
      ...A(),
      body: {
        version: billDetail.version,
        lines: [
          {
            productId: ctx.prodReceivedId,
            description: billDetail.lines[0].description,
            quantity: 8,
            uomId: ctx.pcsUomId,
            unitPrice: 3000000,
            discountPercent: 0,
          },
        ],
      },
    });
    ok(inflated, 'update draft bill qty to 8');

    const postInflated = await api('POST', `/invoicing/invoices/${billId}/post`, {
      ...A(),
      body: { version: inflated.data.version },
    });
    assert.equal(
      postInflated.status,
      400,
      `Expected 400 when posting bill qty (8) > received qty (6), got ${postInflated.status}`,
    );

    // Restore draft bill quantity to 6 and post -> succeeds!
    const restored = await api('PUT', `/invoicing/invoices/${billId}`, {
      ...A(),
      body: {
        version: inflated.data.version,
        lines: [
          {
            productId: ctx.prodReceivedId,
            description: billDetail.lines[0].description,
            quantity: 6,
            uomId: ctx.pcsUomId,
            unitPrice: 3000000,
            discountPercent: 0,
          },
        ],
      },
    });
    ok(restored, 'restore draft bill qty to 6');

    const postValid = await api('POST', `/invoicing/invoices/${billId}/post`, {
      ...A(),
      body: { version: restored.data.version },
    });
    ok(postValid, 'post vendor bill for 6 received units');

    // Check PO detail after billing 6 units: receivedQuantity = 6, billedQuantity = 6
    const poDetailAfterBill = await api('GET', `/purchase/orders/${ctx.poId}`, A());
    ok(poDetailAfterBill, 'get PO detail after billing 6 units');
    assert.equal(poDetailAfterBill.data.lines[0].receivedQuantity, '6');
    assert.equal(poDetailAfterBill.data.lines[0].billedQuantity, '6');
  });
});

