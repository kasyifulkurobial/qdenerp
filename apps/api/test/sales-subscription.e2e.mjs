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
        // posted invoices carry a journal entry (and possibly its reversal)
        const entries = await prisma.journalEntry.findMany({ where: { invoiceId: invId }, select: { id: true } });
        const ids = entries.map((e) => e.id);
        const reversals = await prisma.journalEntry.findMany({ where: { reversalOfId: { in: ids } }, select: { id: true } });
        const all = [...ids, ...reversals.map((e) => e.id)];
        await prisma.journalEntryLine.deleteMany({ where: { entryId: { in: all } } });
        await prisma.journalEntry.updateMany({ where: { id: { in: all } }, data: { reversalOfId: null } });
        await prisma.journalEntry.deleteMany({ where: { id: { in: all } } });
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

  await t.test('9b. Every period is billed in full, once; the date moves once per period', async () => {
    const generate = async () => {
      const r = await fetch(`${BASE_URL}/sales/subscriptions/${createdSubOrder.id}/generate-invoice`, { method: 'POST', headers: adminHeaders });
      assert.ok(r.status === 200 || r.status === 201, `generate: HTTP ${r.status}`);
      return r.json();
    };
    const dateOf = async () => (await prisma.salesOrder.findUniqueOrThrow({ where: { id: createdSubOrder.id } })).nextInvoiceDate;
    const first = await prisma.invoice.findFirstOrThrow({ where: { id: createdInvoiceIds[0] }, include: { lines: true } });

    // Period 2: a new invoice for the whole order again (the ordered quantity was already billed in period 1)
    const p2Start = await dateOf();
    const second = await generate();
    createdInvoiceIds.push(second.invoice.id);
    assert.equal(second.created, true);
    assert.notEqual(second.invoice.id, first.id, 'a new invoice, not the one of the previous period');
    const secondRow = await prisma.invoice.findUniqueOrThrow({ where: { id: second.invoice.id }, include: { lines: true } });
    assert.equal(secondRow.totalAmount.toString(), first.totalAmount.toString(), 'the full amount again');
    assert.equal(secondRow.lines[0].quantity.toString(), first.lines[0].quantity.toString());
    assert.equal(secondRow.invoicingBasis, 'RECURRING');
    const p3Start = await dateOf();
    assert.ok(p3Start > p2Start, 'the date moved on');

    // An invoice left in draft does not stand in for the next period
    const third = await generate();
    createdInvoiceIds.push(third.invoice.id);
    assert.notEqual(third.invoice.id, second.invoice.id, 'period 3 has its own invoice even though period 2 is still a draft');
    const p4Start = await dateOf();

    // Two clicks at once on the same period: one invoice, and the date moves once
    const [a, b] = await Promise.all([generate(), generate()]);
    createdInvoiceIds.push(a.invoice.id, b.invoice.id);
    assert.equal(a.invoice.id, b.invoice.id, 'the same period yields the same invoice');
    const after = await dateOf();
    assert.ok(after > p4Start, 'moved');
    const months = (d1, d2) => (d2.getUTCFullYear() - d1.getUTCFullYear()) * 12 + d2.getUTCMonth() - d1.getUTCMonth();
    assert.equal(months(p4Start, after), 2, 'exactly one period (the plan is every 2 months)');
    assert.equal(
      (await prisma.salesOrder.findUniqueOrThrow({ where: { id: createdSubOrder.id } })).invoiceStatus,
      'TO_INVOICE',
      'a subscription stays "to invoice" for the next period',
    );
  });

  await t.test('9c. Every period invoice can be posted, not only the first (earlier periods do not use up the order quantity)', async () => {
    const [firstId, secondId, thirdId] = createdInvoiceIds;
    const postOne = async (id) => {
      const cur = await (await fetch(`${BASE_URL}/invoicing/invoices/${id}`, { headers: adminHeaders })).json();
      const r = await fetch(`${BASE_URL}/invoicing/invoices/${id}/post`, { method: 'POST', headers: adminHeaders, body: JSON.stringify({ version: cur.version }) });
      return { status: r.status, body: await r.json().catch(() => ({})) };
    };
    // out of order on purpose: period 3 first, then 1 and 2
    for (const id of [thirdId, firstId, secondId]) {
      const r = await postOne(id);
      assert.ok(r.status === 200 || r.status === 201, `post ${id}: HTTP ${r.status} ${JSON.stringify(r.body)}`);
    }
    const rows = await prisma.invoice.findMany({ where: { id: { in: [firstId, secondId, thirdId] } }, select: { status: true } });
    assert.deepEqual(rows.map((r) => r.status), ['POSTED', 'POSTED', 'POSTED']);
    assert.equal((await prisma.salesOrder.findUniqueOrThrow({ where: { id: createdSubOrder.id } })).invoiceStatus, 'TO_INVOICE', 'the subscription stays to invoice');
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

    // a renewal quote is already open: another click must not create (and number) a second one
    const again = await fetch(`${BASE_URL}/sales/subscriptions/${createdSubOrder.id}/renew`, { method: 'POST', headers: adminHeaders });
    assert.strictEqual(again.status, 409, 'a second renewal while one is open is refused');
    // the copy carries the whole line, not a few fields
    const copied = await prisma.salesOrderLine.findFirstOrThrow({ where: { salesOrderId: renewalQuote.id } });
    const original = await prisma.salesOrderLine.findFirstOrThrow({ where: { salesOrderId: createdSubOrder.id } });
    assert.strictEqual(copied.unitPrice.toString(), original.unitPrice.toString());
    assert.strictEqual(copied.margin.toString(), original.margin.toString(), 'cost and margin are copied too');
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
