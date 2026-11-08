import test from 'node:test';
import assert from 'node:assert/strict';

const BASE_URL = process.env.API_URL || 'http://127.0.0.1:4000/api/v1';

test('Opsi 1 Parity: Sales Gross Margin & CRM Rule-Based Lead Assignment', async (t) => {
  let cookie = '';
  let customerId = '';
  let productId = '';
  let teamId = '';
  let memberUserId = '';

  await t.test('1. Admin authentication', async () => {
    const res = await fetch(`${BASE_URL}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'admin@nusa.erp', password: 'Admin123!' }),
    });
    assert.equal(res.status, 200, 'Admin login should succeed');
    cookie = res.headers.get('set-cookie') || '';
    assert.ok(cookie.length > 0, 'Session cookie must be returned');
  });

  await t.test('2. Setup test customer and product with cost basis', async () => {
    // 2a. Fetch customer from contacts
    const custRes = await fetch(`${BASE_URL}/contacts`, { headers: { cookie } });
    const contactsData = await custRes.json();
    const contacts = contactsData.data || [];
    assert.ok(contacts.length > 0, 'At least 1 contact must exist');
    customerId = contacts[0].id;
    assert.ok(customerId, 'Customer ID must exist');

    // 2b. Fetch existing product to reuse category & uom
    const prodListRes = await fetch(`${BASE_URL}/products`, { headers: { cookie } });
    const prodListData = await prodListRes.json();
    const existingProds = prodListData.data || [];
    assert.ok(existingProds.length > 0, 'At least 1 product must exist');
    const baseProd = existingProds[0];

    // Create a product with purchasePrice (standard cost) = 7,000,000 and salePrice = 10,000,000
    const prodRes = await fetch(`${BASE_URL}/products`, {
      method: 'POST',
      headers: { cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: `Laptop Enterprise ${Date.now()}`,
        internalReference: `SKU-LAP-${Date.now()}`,
        productType: 'GOODS',
        categoryId: baseProd.categoryId,
        baseUomId: baseProd.baseUomId,
        salePrice: 10000000,
        purchasePrice: 7000000,
        trackingMethod: 'NONE',
      }),
    });
    assert.equal(prodRes.status, 201, 'Product creation should return 201');
    const prodJson = await prodRes.json();
    productId = prodJson.id;
    assert.ok(productId, 'Product ID must exist');
  });

  let createdOrderId = '';

  await t.test('3. Create Sales Order and verify auto-resolved costPrice and gross margin', async () => {
    const orderRes = await fetch(`${BASE_URL}/sales/orders`, {
      method: 'POST',
      headers: { cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        customerId,
        lines: [
          {
            productId,
            quantity: 2,
            unitPrice: 10000000,
            discountPercent: 0,
          },
        ],
      }),
    });
    assert.equal(orderRes.status, 201, 'Sales Order creation should succeed');
    const order = await orderRes.json();
    createdOrderId = order.id;

    assert.ok(order.lines && order.lines.length === 1, 'Order must have 1 line');
    const line = order.lines[0];

    // Subtotal = 2 * 10,000,000 = 20,000,000
    // CostPrice = product.purchasePrice = 7,000,000
    // Line Cost Total = 2 * 7,000,000 = 14,000,000
    // Line Margin = 20,000,000 - 14,000,000 = 6,000,000
    // Line Margin % = (6,000,000 / 20,000,000) * 100 = 30%
    assert.equal(Number(line.costPrice), 7000000, 'costPrice should resolve from product purchasePrice');
    assert.equal(Number(line.margin), 6000000, 'Line margin must equal 6,000,000');
    assert.equal(Number(line.marginPercent), 30, 'Line margin % must equal 30%');

    // Order aggregate margin
    assert.equal(Number(order.margin), 6000000, 'Order margin aggregate must equal 6,000,000');
    assert.equal(Number(order.marginPercent), 30, 'Order margin % aggregate must equal 30%');
  });

  await t.test('4. Update Sales Order with manual costPrice override and negative margin detection', async () => {
    // Override costPrice to 11,000,000 (higher than selling price of 10,000,000 => negative margin)
    const updateRes = await fetch(`${BASE_URL}/sales/orders/${createdOrderId}`, {
      method: 'PATCH',
      headers: { cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        customerId,
        lines: [
          {
            productId,
            quantity: 1,
            unitPrice: 10000000,
            costPrice: 11000000, // selling below cost
            discountPercent: 0,
          },
        ],
      }),
    });
    assert.equal(updateRes.status, 200, 'Order update should return 200');
    const updated = await updateRes.json();

    const line = updated.lines[0];
    assert.equal(Number(line.costPrice), 11000000, 'Overridden costPrice must be saved');
    // Subtotal = 10,000,000. Cost = 11,000,000. Margin = -1,000,000 (-10%)
    assert.equal(Number(line.margin), -1000000, 'Negative margin must be computed accurately');
    assert.equal(Number(line.marginPercent), -10, 'Negative margin % must equal -10%');
    assert.equal(Number(updated.margin), -1000000, 'Order aggregate negative margin');
    assert.equal(Number(updated.marginPercent), -10, 'Order aggregate negative margin %');
  });

  await t.test('5. Configure Sales Team auto-assignment parameters', async () => {
    // 5a. Get company users to assign as team member
    const usersRes = await fetch(`${BASE_URL}/sales-teams/users`, { headers: { cookie } });
    const users = await usersRes.json();
    assert.ok(Array.isArray(users) && users.length > 0, 'At least 1 company user must exist');
    memberUserId = users[0].id;

    // 5b. Create Sales Team with auto-assignment enabled
    const teamRes = await fetch(`${BASE_URL}/sales-teams`, {
      method: 'POST',
      headers: { cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: `Tim Sales Jakarta ${Date.now()}`,
        leaderId: memberUserId,
        assignmentEnabled: true,
        assignmentDomain: 'Jakarta',
        assignmentMax: 40,
        memberIds: [memberUserId],
      }),
    });
    assert.equal(teamRes.status, 201, 'Sales Team creation should return 201');
    const team = await teamRes.json();
    teamId = team.id;
    assert.equal(team.assignmentEnabled, true, 'assignmentEnabled must be true');
    assert.equal(team.assignmentDomain, 'Jakarta', 'assignmentDomain must match');
    assert.equal(team.members[0].assignmentMax, 40, 'the team limit is the limit of its members');
    const raise = await fetch(`${BASE_URL}/sales-teams/${team.id}`, {
      method: 'PATCH',
      headers: { cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ assignmentMax: 55 }),
    });
    assert.equal(raise.status, 200, 'raising the team limit');
    assert.equal((await raise.json()).members[0].assignmentMax, 55, 'a new team limit reaches the members');
  });

  let testLeadId = '';

  await t.test('6. Create unassigned CRM lead matching assignment criteria', async () => {
    const leadRes = await fetch(`${BASE_URL}/crm/leads`, {
      method: 'POST',
      headers: { cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: `Peluang Baru Jakarta Enterprise ${Date.now()}`,
        city: 'Jakarta',
        expectedRevenue: 45000000,
        probability: 60,
      }),
    });
    assert.equal(leadRes.status, 201, 'Lead creation should return 201');
    const lead = await leadRes.json();
    testLeadId = lead.id;
    assert.ok(testLeadId, 'Lead ID must exist');
    assert.equal(lead.autoAssigned, false, 'Initially not auto-assigned');
  });

  await t.test('7. Execute automated lead assignment run', async () => {
    const runRes = await fetch(`${BASE_URL}/crm/assignment/run`, {
      method: 'POST',
      headers: { cookie },
    });
    assert.equal(runRes.status, 201, 'Assignment run must return 201');
    const result = await runRes.json();
    assert.ok(result.totalProcessed >= 1, 'Should have processed at least 1 lead');
    assert.ok(result.totalAssigned >= 1, 'Should have assigned at least 1 lead');

    // Verify lead status
    const leadCheck = await fetch(`${BASE_URL}/crm/leads/${testLeadId}`, {
      headers: { cookie },
    });
    const updatedLead = await leadCheck.json();
    assert.equal(updatedLead.autoAssigned, true, 'Lead must be marked autoAssigned');
    assert.ok(updatedLead.ownerId, 'Lead must be assigned to an owner');
    assert.ok(updatedLead.teamId, 'Lead must be assigned to a team');
    assert.ok(updatedLead.assignedAt, 'assignedAt timestamp must be recorded');
  });

  await t.test('8. Retrieve Sales Forecast reporting & probability calculations', async () => {
    const forecastRes = await fetch(`${BASE_URL}/crm/reports/forecast`, {
      headers: { cookie },
    });
    assert.equal(forecastRes.status, 200, 'Forecast report endpoint should return 200');
    const report = await forecastRes.json();

    assert.ok(report.kpis, 'KPIs object must exist');
    assert.ok(typeof report.kpis.totalPipelineRevenue === 'number', 'totalPipelineRevenue is number');
    assert.ok(typeof report.kpis.weightedForecastRevenue === 'number', 'weightedForecastRevenue is number');
    assert.ok(typeof report.kpis.avgWinProbability === 'number', 'avgWinProbability is number');

    assert.ok(Array.isArray(report.trajectory), 'trajectory must be an array');
    assert.ok(Array.isArray(report.stageBreakdown), 'stageBreakdown must be an array');
  });
});
