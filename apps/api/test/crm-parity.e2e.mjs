// Phase 18.1b — CRM Record Enhancements & Stage Options E2E Suite
// Run via: node --test apps/api/test/crm-parity.e2e.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { PrismaClient } from '@prisma/client';

const BASE_URL = process.env.API_URL || 'http://localhost:4000/api/v1';
const prisma = new PrismaClient();

test('Phase 18.1b — CRM Record Enhancements & Stage Parity E2E Suite', async (t) => {
  let adminCookie = '';
  const runId = Date.now().toString().slice(-4);
  let wonStageId = '';
  let teamId = '';
  let tagId = '';
  let createdLeadId = '';
  let createdOppId = '';

  t.after(async () => {
    try {
      if (createdOppId) await prisma.crmRecord.delete({ where: { id: createdOppId } }).catch(() => {});
      if (createdLeadId) await prisma.crmRecord.delete({ where: { id: createdLeadId } }).catch(() => {});
      if (wonStageId) await prisma.crmStage.delete({ where: { id: wonStageId } }).catch(() => {});
      if (teamId) await prisma.salesTeam.delete({ where: { id: teamId } }).catch(() => {});
      if (tagId) await prisma.crmTag.delete({ where: { id: tagId } }).catch(() => {});
    } catch {}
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

  await t.test('2. Stages — create stage with isWonStage, isFolded, requirements', async () => {
    const res = await fetch(`${BASE_URL}/crm/stages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({
        name: `Closed Won ${runId}`,
        sequence: 99,
        isWonStage: true,
        isFolded: true,
        requirements: 'Requires customer PO and signed commercial contract.',
      }),
    });

    assert.equal(res.status, 201, 'Should create stage');
    const stage = await res.json();
    assert.equal(stage.isWonStage, true, 'Stage should have isWonStage=true');
    assert.equal(stage.isFolded, true, 'Stage should have isFolded=true');
    assert.equal(stage.requirements, 'Requires customer PO and signed commercial contract.');
    wonStageId = stage.id;
  });

  let lostReasonId = '';

  await t.test('3. Setup prerequisites: Sales Team, Tag, Lost Reason', async () => {
    // 1. Sales Team
    const teamRes = await fetch(`${BASE_URL}/sales-teams`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({
        name: `Enterprise CRM Team ${runId}`,
        invoicingTarget: 100000000,
      }),
    });
    assert.equal(teamRes.status, 201);
    const team = await teamRes.json();
    teamId = team.id;

    // 2. Tag
    const tagRes = await fetch(`${BASE_URL}/tags`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({
        name: `High Tech ${runId}`,
        colorHex: '#0d9488',
      }),
    });
    assert.equal(tagRes.status, 201);
    const tag = await tagRes.json();
    tagId = tag.id;

    // 3. Lost Reason
    const lrRes = await fetch(`${BASE_URL}/crm-lost-reasons`, {
      headers: { Cookie: adminCookie },
    });
    assert.equal(lrRes.status, 200);
    const reasons = await lrRes.json();
    assert.ok(reasons.length > 0, 'Should have lost reasons');
    lostReasonId = reasons[0].id;
  });

  await t.test('4. Leads — create lead with address, priorityStars, teamId, tagIds', async () => {
    const res = await fetch(`${BASE_URL}/crm/leads`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({
        title: `PT Inovasi Digital Nusantara ${runId}`,
        contactName: 'Budi Santoso',
        contactTitle: 'Chief Technology Officer',
        email: `budi.${runId}@inovasi.co.id`,
        phone: `0812${runId.slice(-8)}`,
        website: 'https://inovasi.co.id',
        street: 'Jl. Sudirman No. 45',
        street2: 'Gedung Wisma Nusantara Lt. 12',
        city: 'Jakarta Selatan',
        province: 'DKI Jakarta',
        postalCode: '12190',
        expectedRevenue: 50000000,
        priorityStars: 3,
        teamId,
        tagIds: [tagId],
      }),
    });

    assert.equal(res.status, 201, 'Should create lead');
    const lead = await res.json();
    assert.equal(lead.title, `PT Inovasi Digital Nusantara ${runId}`);
    assert.equal(lead.contactTitle, 'Chief Technology Officer');
    assert.equal(lead.website, 'https://inovasi.co.id');
    assert.equal(lead.city, 'Jakarta Selatan');
    assert.equal(lead.priorityStars, 3, 'Should have priorityStars=3');
    assert.equal(lead.priority, 'URGENT', 'Priority stars 3 should normalize to URGENT');
    assert.equal(lead.teamId, teamId);
    assert.ok(Array.isArray(lead.tags), 'Should include tags array');
    assert.equal(lead.tags.length, 1);
    assert.equal(lead.tags[0].name, `High Tech ${runId}`);
    createdLeadId = lead.id;
  });

  await t.test('5. Duplicates — check duplicates finds match by email & phone', async () => {
    const res = await fetch(
      `${BASE_URL}/crm/check-duplicate?email=budi.${runId}@inovasi.co.id&phone=0812${runId.slice(-8)}`,
      { headers: { Cookie: adminCookie } },
    );
    assert.equal(res.status, 200, 'Should return 200 OK');
    const duplicates = await res.json();
    assert.ok(Array.isArray(duplicates), 'Should return duplicate array');
    assert.ok(duplicates.length >= 1, 'Should find at least 1 duplicate match');
    assert.ok(duplicates.some((d) => d.id === createdLeadId), 'Found duplicates should contain the created lead');
  });

  await t.test('6. Opportunities — create opportunity with priorityStars, teamId, tagIds', async () => {
    const res = await fetch(`${BASE_URL}/crm/opportunities`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({
        title: `Cloud ERP Migration ${runId}`,
        contactName: 'Dewi Lestari',
        email: `dewi.${runId}@megacorp.id`,
        phone: '081987654321',
        expectedRevenue: 150000000,
        priorityStars: 2,
        teamId,
        tagIds: [tagId],
      }),
    });

    assert.equal(res.status, 201, 'Should create opportunity');
    const opp = await res.json();
    assert.equal(opp.title, `Cloud ERP Migration ${runId}`);
    assert.equal(opp.priorityStars, 2);
    assert.equal(opp.priority, 'HIGH', 'Priority stars 2 should normalize to HIGH');
    assert.equal(opp.teamId, teamId);
    assert.equal(opp.status, 'ACTIVE');
    assert.equal(opp.tags.length, 1);
    createdOppId = opp.id;
  });

  await t.test('7. Stage Auto-Won — transition to wonStage marks opportunity as WON', async () => {
    const res = await fetch(`${BASE_URL}/crm/opportunities/${createdOppId}/change-stage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({
        stageId: wonStageId,
      }),
    });

    assert.ok(res.status === 200 || res.status === 201, 'Stage change succeeded');
    const opp = await res.json();
    assert.equal(opp.stageId, wonStageId);
    assert.equal(opp.status, 'WON', 'Should automatically be marked as WON');
    assert.equal(opp.probability, 100, 'Probability should be 100%');
    assert.ok(opp.dateClosed, 'dateClosed should be set');
  });

  await t.test('8. Opportunity Reopen — resets status to ACTIVE and clears closed date', async () => {
    const res = await fetch(`${BASE_URL}/crm/opportunities/${createdOppId}/reopen`, {
      method: 'POST',
      headers: { Cookie: adminCookie },
    });

    assert.ok(res.status === 200 || res.status === 201, 'Reopen succeeded');
    const opp = await res.json();
    assert.equal(opp.status, 'ACTIVE');
    assert.equal(opp.probability, 20);
    assert.equal(opp.dateClosed, null);
    assert.equal(opp.lostReason, null);
  });

  await t.test('9. Opportunity Mark Lost — links lostReasonId and sets reason text', async () => {
    const res = await fetch(`${BASE_URL}/crm/opportunities/${createdOppId}/lost`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({
        lostReasonId,
        lostReasonDetail: 'Competitor offered 40% discount on upfront license fee.',
      }),
    });

    assert.ok(res.status === 200 || res.status === 201, 'Mark lost succeeded');
    const opp = await res.json();
    assert.equal(opp.status, 'LOST');
    assert.equal(opp.lostReasonId, lostReasonId);
    assert.ok(opp.lostReason, 'Lost reason name should be automatically populated');
    assert.equal(opp.lostReasonDetail, 'Competitor offered 40% discount on upfront license fee.');
    assert.equal(opp.probability, 0);
    assert.ok(opp.dateClosed, 'dateClosed should be set on lost');
  });

  await t.test('10. Pipeline Kanban Board — includes stage flags, tags, and priority stars', async () => {
    const res = await fetch(`${BASE_URL}/crm/pipeline`, {
      headers: { Cookie: adminCookie },
    });

    assert.equal(res.status, 200, 'Pipeline fetched');
    const board = await res.json();
    assert.ok(Array.isArray(board.stages), 'Pipeline should have stages array');

    const customWonCol = board.stages.find((s) => s.stage.id === wonStageId);
    assert.ok(customWonCol, 'Should include custom won stage column');
    assert.equal(customWonCol.stage.isWonStage, true, 'isWonStage should be preserved');
    assert.equal(customWonCol.stage.isFolded, true, 'isFolded should be preserved');
    assert.ok(customWonCol.stage.requirements, 'requirements should be preserved');
  });
});
