// Phase 18.1a — Commercial & Payment Terms Foundations E2E Suite
//   node --test apps/api/test/commercial.e2e.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { PrismaClient } from '@prisma/client';

const BASE_URL = process.env.API_URL || 'http://localhost:4000/api/v1';
const prisma = new PrismaClient();

test('Phase 18.1a — Commercial Foundations & Payment Terms E2E Suite', async (t) => {
  let adminCookie = '';

  t.after(async () => {
    await prisma.$disconnect();
  });

  await t.test('1. Admin authenticates', async () => {
    const res = await fetch(`${BASE_URL}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'admin@nusa.erp', password: 'Admin123!' }),
    });

    assert.equal(res.status, 200, 'Should return 200 OK');
    const rawCookie = res.headers.get('set-cookie');
    assert.ok(rawCookie, 'Should set session cookie');
    adminCookie = rawCookie.split(';')[0];
  });

  await t.test('2. Payment Terms — list & auto-seed defaults', async () => {
    const res = await fetch(`${BASE_URL}/payment-terms`, {
      headers: { Cookie: adminCookie },
    });
    assert.equal(res.status, 200, 'Should return 200 OK');
    const terms = await res.json();
    assert.ok(Array.isArray(terms), 'Should return array of payment terms');
    assert.ok(terms.length >= 5, 'Should have at least 5 default seeded payment terms');

    const imm = terms.find((t) => t.name === 'Immediate Payment');
    assert.ok(imm, 'Should include Immediate Payment');
    assert.equal(imm.lines.length, 1);
    assert.equal(imm.lines[0].valueType, 'BALANCE');
  });

  let createdTermId = '';
  await t.test('3. Payment Terms — create custom 3-tier term', async () => {
    const res = await fetch(`${BASE_URL}/payment-terms`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({
        name: 'Custom 30-30-40 Milestone',
        note: '30% DP, 30% Progress, 40% Final on 60 days',
        sequence: 15,
        lines: [
          { valueType: 'PERCENT', value: 30, days: 0, sequence: 10 },
          { valueType: 'PERCENT', value: 30, days: 30, sequence: 20 },
          { valueType: 'BALANCE', value: 40, days: 60, sequence: 30 },
        ],
      }),
    });

    assert.equal(res.status, 201, 'Should create payment term');
    const body = await res.json();
    assert.equal(body.name, 'Custom 30-30-40 Milestone');
    assert.equal(body.lines.length, 3);
    createdTermId = body.id;
  });

  await t.test('4. Payment Terms — update & delete', async () => {
    const updateRes = await fetch(`${BASE_URL}/payment-terms/${createdTermId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ note: 'Updated note' }),
    });
    assert.equal(updateRes.status, 200);
    const updated = await updateRes.json();
    assert.equal(updated.note, 'Updated note');

    const deleteRes = await fetch(`${BASE_URL}/payment-terms/${createdTermId}`, {
      method: 'DELETE',
      headers: { Cookie: adminCookie },
    });
    assert.equal(deleteRes.status, 200);
  });

  await t.test('5. Sales Teams — list & auto-seed defaults', async () => {
    const res = await fetch(`${BASE_URL}/sales-teams`, {
      headers: { Cookie: adminCookie },
    });
    assert.equal(res.status, 200);
    const teams = await res.json();
    assert.ok(Array.isArray(teams));
    assert.ok(teams.length >= 1, 'Should have at least 1 default sales team');
    const mainTeam = teams.find((t) => t.name === 'Sales Team');
    assert.ok(mainTeam, 'Should have Sales Team');
  });

  const runId = Date.now().toString().slice(-4);
  const testTeamName = `Enterprise B2B Team ${runId}`;
  const testTagName = `VIP Client ${runId}`;
  let createdTeamId = '';

  await t.test('6. Sales Teams — create new team', async () => {
    const res = await fetch(`${BASE_URL}/sales-teams`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({
        name: testTeamName,
        invoicingTarget: 500000000,
        sequence: 20,
      }),
    });
    assert.equal(res.status, 201);
    const body = await res.json();
    assert.equal(body.name, testTeamName);
    createdTeamId = body.id;
  });

  await t.test('7. Tags — create and list', async () => {
    const createRes = await fetch(`${BASE_URL}/tags`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ name: testTagName, colorHex: '#8FAF9D' }),
    });
    assert.equal(createRes.status, 201);
    const tag = await createRes.json();
    assert.equal(tag.name, testTagName);

    const listRes = await fetch(`${BASE_URL}/tags`, {
      headers: { Cookie: adminCookie },
    });
    assert.equal(listRes.status, 200);
    const tags = await listRes.json();
    assert.ok(tags.some((t) => t.name === testTagName));
  });

  await t.test('8. UTM Mediums & Sources — auto-seed defaults', async () => {
    const medRes = await fetch(`${BASE_URL}/utm/mediums`, {
      headers: { Cookie: adminCookie },
    });
    assert.equal(medRes.status, 200);
    const mediums = await medRes.json();
    assert.ok(mediums.length >= 4, 'Should have seeded UTM mediums');

    const srcRes = await fetch(`${BASE_URL}/utm/sources`, {
      headers: { Cookie: adminCookie },
    });
    assert.equal(srcRes.status, 200);
    const sources = await srcRes.json();
    assert.ok(sources.length >= 4, 'Should have seeded UTM sources');
  });

  await t.test('9. CRM Lost Reasons — auto-seed defaults', async () => {
    const res = await fetch(`${BASE_URL}/crm-lost-reasons`, {
      headers: { Cookie: adminCookie },
    });
    assert.equal(res.status, 200);
    const reasons = await res.json();
    assert.ok(reasons.length >= 4, 'Should have seeded CRM lost reasons');
    assert.ok(reasons.some((r) => r.name === 'Too Expensive'));
  });
});
