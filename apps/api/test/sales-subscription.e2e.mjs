// Phase 18.6 — Sales Subscriptions & Recurring Invoicing E2E Suite
// Run via: node --test apps/api/test/sales-subscription.e2e.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { PrismaClient } from '@prisma/client';

const BASE_URL = process.env.API_URL || 'http://localhost:4000/api/v1';
const prisma = new PrismaClient();

test('Phase 18.6 — Sales Subscriptions & Recurring Invoicing E2E Suite', async (t) => {
  let adminToken = '';
  let adminHeaders = {};
  let tenantId = '';
  let companyId = '';
  let customerContactId = '';
  let testProductId = '';

  const runId = `${Date.now().toString().slice(-4)}-${Math.floor(Math.random() * 10000)}`;
  const createdOrderIds = [];
  const createdInvoiceIds = [];
  let testPlanId = '';
  let testCloseReasonId = '';

  t.after(async () => {
    try {
      for (const invId of createdInvoiceIds) {
        await prisma.invoiceLine.deleteMany({ where: { invoiceId: invId } });
        await prisma.invoice.deleteMany({ where: { id: invId } });
      }
      for (const oId of createdOrderIds) {
        await prisma.stockMovement.deleteMany({ where: { operation: { salesOrderId: oId } } });
        await prisma.stockOperationLine.deleteMany({ where: { operation: { salesOrderId: oId } } });
        await prisma.stockOperation.deleteMany({ where: { salesOrderId: oId } });
        await prisma.salesOrderTag.deleteMany({ where: { salesOrderId: oId } });
        await prisma.salesOrderLine.deleteMany({ where: { salesOrderId: oId } });
        await prisma.salesOrder.deleteMany({ where: { id: oId } });
      }
      if (testPlanId) {
        await prisma.subscriptionPlan.deleteMany({ where: { id: testPlanId } });
      }
      if (testCloseReasonId) {
        await prisma.subscriptionCloseReason.deleteMany({ where: { id: testCloseReasonId } });
      }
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
    assert.strictEqual(res.status, 200, 'Login must succeed');
    const body = await res.json();
    adminToken = body.accessToken || body.token || (body.data && body.data.token);
    assert.ok(adminToken, 'AccessToken must be present');

    const profileRes = await fetch(`${BASE_URL}/auth/me`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.strictEqual(profileRes.status, 200);
    const me = await profileRes.json();
    tenantId = me.tenant?.id || me.user?.tenantId;
    companyId = me.activeCompany?.id || me.user?.companyId;

    adminHeaders = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminToken}`,
      'X-Company-Id': companyId,
    };
    assert.ok(tenantId, 'tenantId must be resolved');
    assert.ok(companyId, 'companyId must be resolved');
  });

  await t.test('2. Resolve prerequisite customer contact & product', async () => {
    const contact = await prisma.contact.findFirst({
      where: { tenantId, companyId, isActive: true },
    });
    assert.ok(contact, 'A test contact must exist in the database');
    customerContactId = contact.id;

    const product = await prisma.product.findFirst({
      where: { tenantId, companyId, isActive: true },
    });
    assert.ok(product, 'A test product must exist in the database');
    testProductId = product.id;
  });

  await t.test('3. Fetch & verify default subscription plans', async () => {
    const res = await fetch(`${BASE_URL}/sales/subscriptions/plans`, {
      headers: adminHeaders,
    });
    assert.strictEqual(res.status, 200, 'Fetch plans must succeed');
    const plans = await res.json();
    assert.ok(Array.isArray(plans), 'Plans must be an array');
    assert.ok(plans.length >= 3, 'Must have at least default 3 plans seeded');
    const monthly = plans.find((p) => p.billingPeriodUnit === 'MONTH' && p.billingPeriodValue === 1);
    assert.ok(monthly, 'Bulanan plan must exist');
  });

  await t.test('4. Create custom subscription plan', async () => {
    const payload = {
      name: `Bi-Monthly Enterprise ${runId}`,
      billingPeriodValue: 2,
      billingPeriodUnit: 'MONTH',
      autoCloseLimit: 12,
      sequence: 99,
      isActive: true,
    };
    const res = await fetch(`${BASE_URL}/sales/subscriptions/plans`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify(payload),
    });
    assert.strictEqual(res.status, 201, 'Create plan must return 201');
    const created = await res.json();
    assert.ok(created.id, 'Plan id must exist');
    assert.strictEqual(created.billingPeriodValue, 2);
    assert.strictEqual(created.billingPeriodUnit, 'MONTH');
    testPlanId = created.id;
  });

  await t.test('5. Fetch & verify close reasons, and create custom close reason', async () => {
    const res = await fetch(`${BASE_URL}/sales/subscriptions/close-reasons`, {
      headers: adminHeaders,
    });
    assert.strictEqual(res.status, 200);
    const reasons = await res.json();
    assert.ok(Array.isArray(reasons), 'Reasons must be an array');
    assert.ok(reasons.length >= 3, 'Must have default seeded close reasons');

    const createRes = await fetch(`${BASE_URL}/sales/subscriptions/close-reasons`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        name: `Restrukturisasi Anggaran ${runId}`,
        sequence: 99,
        isActive: true,
      }),
    });
    assert.strictEqual(createRes.status, 201);
    const createdReason = await createRes.json();
    assert.ok(createdReason.id);
    testCloseReasonId = createdReason.id;
  });

  let createdSubOrder = null;

  await t.test('6. Create subscription quotation', async () => {
    const payload = {
      customerId: customerContactId,
      isSubscription: true,
      subscriptionPlanId: testPlanId,
      lines: [
        {
          productId: testProductId,
          quantity: 1,
          unitPrice: 1200000,
          discountPercent: 0,
        },
      ],
    };

    const res = await fetch(`${BASE_URL}/sales/orders`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify(payload),
    });
    assert.strictEqual(res.status, 201, 'Order creation must succeed');
    createdSubOrder = await res.json();
    assert.ok(createdSubOrder.id);
    createdOrderIds.push(createdSubOrder.id);

    assert.strictEqual(createdSubOrder.isSubscription, true, 'isSubscription must be true');
    assert.strictEqual(createdSubOrder.subscriptionPlanId, testPlanId);
    assert.strictEqual(createdSubOrder.subscriptionState, 'DRAFT');
    // Subtotal = 1.200.000, bi-monthly (2 months) => MRR = 600.000
    assert.strictEqual(Number(createdSubOrder.recurringMonthly), 600000, 'MRR must be 600.000');
  });

  await t.test('7. Confirm quotation into active subscription', async () => {
    const res = await fetch(`${BASE_URL}/sales/orders/${createdSubOrder.id}/confirm`, {
      method: 'POST',
      headers: adminHeaders,
    });
    assert.ok(res.status === 200 || res.status === 201, 'Confirm order must succeed');
    const confirmed = await res.json();
    assert.strictEqual(confirmed.status, 'CONFIRMED');
    assert.strictEqual(confirmed.subscriptionState, 'IN_PROGRESS', 'subscriptionState must be IN_PROGRESS');
    assert.ok(confirmed.subscriptionStartDate, 'subscriptionStartDate must be populated');
    assert.ok(confirmed.nextInvoiceDate, 'nextInvoiceDate must be computed');
    assert.strictEqual(Number(confirmed.recurringMonthly), 600000, 'MRR must match 600.000');
    createdSubOrder = confirmed;
  });

  await t.test('8. Query subscriptions list & KPIs', async () => {
    const listRes = await fetch(`${BASE_URL}/sales/subscriptions?subscriptionState=IN_PROGRESS`, {
      headers: adminHeaders,
    });
    assert.strictEqual(listRes.status, 200);
    const listData = await listRes.json();
    assert.ok(listData.data, 'data array must exist');
    const found = listData.data.find((s) => s.id === createdSubOrder.id);
    assert.ok(found, 'Created subscription must appear in subscriptions list');

    const kpiRes = await fetch(`${BASE_URL}/sales/subscriptions/kpis`, {
      headers: adminHeaders,
    });
    assert.strictEqual(kpiRes.status, 200);
    const kpis = await kpiRes.json();
    assert.ok(kpis.activeSubscriptionsCount >= 1, 'Active subscriptions count >= 1');
    assert.ok(Number(kpis.totalMrr) >= 600000, 'Total MRR must include this subscription');
    assert.ok(Number(kpis.totalArr) >= 7200000, 'Total ARR must be computed');
  });

  await t.test('9. Generate recurring cycle invoice', async () => {
    const res = await fetch(`${BASE_URL}/sales/subscriptions/${createdSubOrder.id}/generate-invoice`, {
      method: 'POST',
      headers: adminHeaders,
    });
    assert.ok(res.status === 200 || res.status === 201, 'Generate recurring invoice must succeed');
    const genResult = await res.json();
    assert.ok(genResult.invoice, 'Generated invoice reference must exist');
    if (genResult.invoice.id) {
      createdInvoiceIds.push(genResult.invoice.id);
    }
    assert.ok(genResult.nextInvoiceDate, 'nextInvoiceDate must be advanced');

    // Verify order nextInvoiceDate in DB
    const refreshed = await prisma.salesOrder.findUnique({
      where: { id: createdSubOrder.id },
    });
    assert.ok(refreshed.nextInvoiceDate, 'Next invoice date must be updated');
  });

  await t.test('10. Pause and Resume subscription', async () => {
    const pauseRes = await fetch(`${BASE_URL}/sales/subscriptions/${createdSubOrder.id}/pause`, {
      method: 'POST',
      headers: adminHeaders,
    });
    assert.ok(pauseRes.status === 200 || pauseRes.status === 201);
    const paused = await pauseRes.json();
    assert.strictEqual(paused.subscriptionState, 'PAUSED', 'subscriptionState must be PAUSED');

    const resumeRes = await fetch(`${BASE_URL}/sales/subscriptions/${createdSubOrder.id}/resume`, {
      method: 'POST',
      headers: adminHeaders,
    });
    assert.ok(resumeRes.status === 200 || resumeRes.status === 201);
    const resumed = await resumeRes.json();
    assert.strictEqual(resumed.subscriptionState, 'IN_PROGRESS', 'subscriptionState must be IN_PROGRESS');
  });

  await t.test('11. Close subscription with churn reason', async () => {
    const res = await fetch(`${BASE_URL}/sales/subscriptions/${createdSubOrder.id}/close`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        closeReasonId: testCloseReasonId,
        closeReasonDetail: 'Client cut IT budget for Q4',
      }),
    });
    assert.ok(res.status === 200 || res.status === 201);
    const closed = await res.json();
    assert.strictEqual(closed.subscriptionState, 'CLOSED', 'subscriptionState must be CLOSED');
    assert.strictEqual(closed.closeReasonId, testCloseReasonId);
    assert.strictEqual(closed.closeReasonDetail, 'Client cut IT budget for Q4');
    assert.ok(closed.subscriptionEndDate, 'subscriptionEndDate must be recorded');
  });

  await t.test('12. Renew subscription generates linked renewal quote', async () => {
    const res = await fetch(`${BASE_URL}/sales/subscriptions/${createdSubOrder.id}/renew`, {
      method: 'POST',
      headers: adminHeaders,
    });
    assert.strictEqual(res.status, 201, 'Renew must create new quotation');
    const renewalQuote = await res.json();
    assert.ok(renewalQuote.id);
    createdOrderIds.push(renewalQuote.id);

    assert.strictEqual(renewalQuote.status, 'DRAFT', 'Renewal quote must start in DRAFT');
    assert.strictEqual(renewalQuote.isSubscription, true);
    assert.strictEqual(renewalQuote.subscriptionParentId, createdSubOrder.id, 'Parent contract must be linked');
    assert.strictEqual(renewalQuote.linesCount, 1);
  });

  await t.test('13. Batch process recurring subscriptions endpoint runs cleanly', async () => {
    const res = await fetch(`${BASE_URL}/sales/subscriptions/process-recurring`, {
      method: 'POST',
      headers: adminHeaders,
    });
    assert.ok(res.status === 200 || res.status === 201);
    const result = await res.json();
    assert.ok(typeof result.processedCount === 'number');
    assert.ok(Array.isArray(result.generatedInvoiceIds));
  });
});
