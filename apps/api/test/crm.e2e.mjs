import test from 'node:test';
import assert from 'node:assert/strict';
import { PrismaClient } from '@prisma/client';

const BASE_URL = process.env.API_URL || 'http://localhost:4000/api/v1';
const prisma = new PrismaClient();

test('Nusa ERP Core — CRM Module E2E Test Suite (Phase 7)', async (t) => {
  let adminToken = '';
  let staffToken = '';
  let adminHeaders = {};
  let staffHeaders = {};
  let tenantId = '';
  let hqCompanyId = '';
  let jktCompanyId = '';

  let defaultStageId = '';
  let propositionStageId = '';
  let testLeadId = '';
  let convertedOpportunityId = '';
  let testActivityId = '';
  let testStageId = '';
  let createdContactId = '';

  t.after(async () => {
    // Idempotent test cleanup
    try {
      if (testActivityId) {
        await prisma.crmActivity.deleteMany({ where: { id: testActivityId } });
      }
      if (testLeadId) {
        await prisma.crmActivity.deleteMany({ where: { crmRecordId: testLeadId } });
        await prisma.crmRecord.deleteMany({ where: { id: testLeadId } });
      }
      if (convertedOpportunityId) {
        await prisma.crmActivity.deleteMany({ where: { crmRecordId: convertedOpportunityId } });
        await prisma.crmRecord.deleteMany({ where: { id: convertedOpportunityId } });
      }
      if (testStageId) {
        await prisma.crmStage.deleteMany({ where: { id: testStageId } });
      }
      if (createdContactId) {
        await prisma.contact.deleteMany({ where: { id: createdContactId } });
      }
      // Ensure CRM module is active
      if (tenantId) {
        await prisma.moduleInstallation.upsert({
          where: { tenantId_moduleId: { tenantId, moduleId: 'crm' } },
          update: { status: 'INSTALLED' },
          create: { tenantId, moduleId: 'crm', installedVersion: '1.0.0', status: 'INSTALLED' },
        });
      }
    } catch {}
    await prisma.$disconnect();
  });

  await t.test('1. Reject unauthenticated access to CRM endpoints', async () => {
    const endpoints = [
      `${BASE_URL}/crm/leads`,
      `${BASE_URL}/crm/opportunities`,
      `${BASE_URL}/crm/pipeline`,
      `${BASE_URL}/crm/activities`,
      `${BASE_URL}/crm/stages`,
      `${BASE_URL}/crm/dashboard`,
    ];

    for (const ep of endpoints) {
      const res = await fetch(ep);
      assert.equal(res.status, 401, `Unauthenticated request to ${ep} must return 401`);
    }
  });

  await t.test('2. Authenticate admin and staff, verify company context', async () => {
    // Admin login
    const adminRes = await fetch(`${BASE_URL}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'admin@nusa.erp', password: 'Admin123!' }),
    });
    assert.equal(adminRes.status, 200, 'Admin login should succeed');
    const adminData = await adminRes.json();
    adminToken = adminData.token;
    tenantId = adminData.session.tenant.id;
    hqCompanyId = adminData.session.activeCompany.id;
    adminHeaders = {
      Authorization: `Bearer ${adminToken}`,
      'Content-Type': 'application/json',
    };

    // Staff login
    const staffRes = await fetch(`${BASE_URL}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'staff@nusa.erp', password: 'Staff123!' }),
    });
    assert.equal(staffRes.status, 200, 'Staff login should succeed');
    const staffData = await staffRes.json();
    staffToken = staffData.token;
    jktCompanyId = staffData.session.activeCompany.id;
    staffHeaders = {
      Authorization: `Bearer ${staffToken}`,
      'Content-Type': 'application/json',
    };

    assert.notEqual(hqCompanyId, jktCompanyId, 'Admin (HQ) and Staff (JKT01) must have different companies');

    // Ensure CRM module is active for the test suite
    await prisma.moduleInstallation.upsert({
      where: { tenantId_moduleId: { tenantId, moduleId: 'crm' } },
      update: { status: 'INSTALLED' },
      create: { tenantId, moduleId: 'crm', installedVersion: '1.0.0', status: 'INSTALLED' },
    });
  });

  await t.test('3. Fetch CRM stages and verify default stage', async () => {
    const res = await fetch(`${BASE_URL}/crm/stages`, { headers: adminHeaders });
    assert.equal(res.status, 200, 'Fetching stages should return 200');
    const stages = await res.json();

    assert.ok(Array.isArray(stages), 'Stages should be an array');
    assert.ok(stages.length >= 4, 'Should have at least 4 default stages');

    const defaultStage = stages.find((s) => s.isDefault);
    assert.ok(defaultStage, 'Should have a default stage');
    defaultStageId = defaultStage.id;

    const propStage = stages.find((s) => s.name === 'Proposition');
    assert.ok(propStage, 'Should find Proposition stage');
    propositionStageId = propStage.id;
  });

  await t.test('4. Create a new Lead with validation and precision checks', async () => {
    const payload = {
      title: 'Prospek Pengadaan Perangkat Server Cloud UMKM',
      contactName: 'Agus Santoso',
      email: 'agus.santoso@mega-cipta.co.id',
      phone: '+62 812-3344-5566',
      description: 'Kebutuhan 5 unit rackmount server dan konsultasi setup hybrid cloud.',
      source: 'Website',
      priority: 'HIGH',
      expectedRevenue: 125000000.5,
      probability: 45,
    };

    const res = await fetch(`${BASE_URL}/crm/leads`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify(payload),
    });

    assert.equal(res.status, 201, 'Lead creation should return 201');
    const lead = await res.json();

    assert.ok(lead.id, 'Lead must have an ID');
    assert.equal(lead.recordType, 'LEAD');
    assert.equal(lead.title, payload.title);
    assert.equal(lead.status, 'ACTIVE');
    assert.equal(lead.expectedRevenue, '125000000.50', 'Decimal revenue formatted to 2 decimals');
    assert.equal(lead.probability, 45);
    testLeadId = lead.id;
  });

  await t.test('5. List Leads with search, status, and pagination', async () => {
    const res = await fetch(`${BASE_URL}/crm/leads?search=Agus&priority=HIGH&page=1&limit=10`, {
      headers: adminHeaders,
    });
    assert.equal(res.status, 200);
    const result = await res.json();

    assert.ok(result.data.length >= 1, 'Should find at least 1 lead matching search');
    assert.equal(result.data[0].id, testLeadId);
    assert.ok(result.meta.total >= 1);
  });

  await t.test('6. Update Lead with optimistic concurrency protection', async () => {
    // Successful update
    const updateRes = await fetch(`${BASE_URL}/crm/leads/${testLeadId}`, {
      method: 'PATCH',
      headers: adminHeaders,
      body: JSON.stringify({
        expectedRevenue: 130000000,
        probability: 60,
        priority: 'URGENT',
      }),
    });
    assert.equal(updateRes.status, 200, 'Lead update should succeed');
    const updated = await updateRes.json();
    assert.equal(updated.expectedRevenue, '130000000.00');
    assert.equal(updated.probability, 60);
    assert.equal(updated.priority, 'URGENT');
    assert.equal(updated.version, 2, 'Version should increment to 2');

    // Stale version update must fail
    const staleRes = await fetch(`${BASE_URL}/crm/leads/${testLeadId}`, {
      method: 'PATCH',
      headers: adminHeaders,
      body: JSON.stringify({
        title: 'Conflicting Edit',
        version: 1, // Outdated version
      }),
    });
    assert.equal(staleRes.status, 400, 'Stale version update must return 400');
  });

  await t.test('7. Lead Conversion: create master contact and convert to opportunity', async () => {
    const convertPayload = {
      createNewContact: true,
      newContactName: 'PT Mega Cipta Informatika',
      stageId: propositionStageId,
      expectedRevenue: 140000000,
      probability: 70,
      expectedClosingDate: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString(),
    };

    const res = await fetch(`${BASE_URL}/crm/leads/${testLeadId}/convert`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify(convertPayload),
    });

    assert.equal(res.status, 201, 'Lead conversion should succeed with 201');
    const opp = await res.json();

    assert.equal(opp.id, testLeadId, 'Converted record keeps original ID for audit traceability');
    assert.equal(opp.recordType, 'OPPORTUNITY', 'Record type transitions to OPPORTUNITY');
    assert.equal(opp.stageId, propositionStageId);
    assert.ok(opp.contactId, 'Master Contact must be created and linked');
    assert.ok(opp.convertedAt, 'convertedAt timestamp must be recorded');
    assert.equal(opp.status, 'ACTIVE');

    convertedOpportunityId = opp.id;
    createdContactId = opp.contactId;

    // Verify master contact exists in contacts module
    const contactRes = await fetch(`${BASE_URL}/contacts/${opp.contactId}`, { headers: adminHeaders });
    assert.equal(contactRes.status, 200, 'Linked contact must exist in Contacts module');
    const contact = await contactRes.json();
    assert.equal(contact.name, 'PT Mega Cipta Informatika');
    assert.equal(contact.isCustomer, true);
  });

  await t.test('8. Prevent duplicate conversion on already converted lead', async () => {
    const res = await fetch(`${BASE_URL}/crm/leads/${testLeadId}/convert`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({ createNewContact: false }),
    });

    assert.equal(res.status, 404, 'Converted lead is now an opportunity, not found as lead');
  });

  await t.test('9. Move Opportunity stage (Kanban transition) and verify audit log', async () => {
    const stagesRes = await fetch(`${BASE_URL}/crm/stages`, { headers: adminHeaders });
    const stages = await stagesRes.json();
    const negStage = stages.find((s) => s.name === 'Negotiation');
    assert.ok(negStage);

    const moveRes = await fetch(`${BASE_URL}/crm/opportunities/${convertedOpportunityId}/change-stage`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({ stageId: negStage.id }),
    });

    assert.equal(moveRes.status, 201, 'Stage move should succeed');
    const updated = await moveRes.json();
    assert.equal(updated.stageId, negStage.id);

    // Verify audit log entry
    const auditCount = await prisma.auditLog.count({
      where: {
        entity: 'CrmRecord',
        entityId: convertedOpportunityId,
        action: 'CRM_STAGE_CHANGED',
      },
    });
    assert.ok(auditCount >= 1, 'Audit log entry for CRM_STAGE_CHANGED must exist');
  });

  await t.test('10. Mark Opportunity Won, then prevent stage transition', async () => {
    // Mark won
    const wonRes = await fetch(`${BASE_URL}/crm/opportunities/${convertedOpportunityId}/won`, {
      method: 'POST',
      headers: adminHeaders,
    });
    assert.equal(wonRes.status, 201);
    const wonOpp = await wonRes.json();
    assert.equal(wonOpp.status, 'WON');
    assert.equal(wonOpp.probability, 100);

    // Attempting stage change on won opportunity must fail
    const changeRes = await fetch(`${BASE_URL}/crm/opportunities/${convertedOpportunityId}/change-stage`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({ stageId: defaultStageId }),
    });
    assert.equal(changeRes.status, 400, 'Cannot change stage of Won opportunity');
  });

  await t.test('11. Mark Opportunity Lost with reason, then Reopen', async () => {
    // A won opportunity cannot be marked lost (Odoo hides the button at 100%): reopen it first
    const wonLost = await fetch(`${BASE_URL}/crm/opportunities/${convertedOpportunityId}/lost`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({ lostReason: 'Tidak boleh' }),
    });
    assert.equal(wonLost.status, 400, 'a won opportunity is not lost directly');
    const reopenWon = await fetch(`${BASE_URL}/crm/opportunities/${convertedOpportunityId}/reopen`, { method: 'POST', headers: adminHeaders });
    assert.equal(reopenWon.status, 201);

    // Mark lost
    const lostRes = await fetch(`${BASE_URL}/crm/opportunities/${convertedOpportunityId}/lost`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({ lostReason: 'Klien memilih vendor lokal dengan harga lebih rendah' }),
    });
    assert.equal(lostRes.status, 201);
    const lostOpp = await lostRes.json();
    assert.equal(lostOpp.status, 'LOST');
    assert.equal(lostOpp.lostReason, 'Klien memilih vendor lokal dengan harga lebih rendah');

    // Reopen
    const reopenRes = await fetch(`${BASE_URL}/crm/opportunities/${convertedOpportunityId}/reopen`, {
      method: 'POST',
      headers: adminHeaders,
    });
    assert.equal(reopenRes.status, 201);
    const reopenedOpp = await reopenRes.json();
    assert.equal(reopenedOpp.status, 'ACTIVE');
    assert.equal(reopenedOpp.lostReason, null);
  });

  await t.test('12. Activities: create, list, and mark complete', async () => {
    // Create activity
    const actRes = await fetch(`${BASE_URL}/crm/activities`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        crmRecordId: convertedOpportunityId,
        type: 'CALL',
        title: 'Konfirmasi jadwal kick-off instalasi',
        description: 'Hubungi manajer IT Bapak Agus untuk briefing awal.',
        dueAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
      }),
    });
    assert.equal(actRes.status, 201);
    const activity = await actRes.json();
    assert.equal(activity.title, 'Konfirmasi jadwal kick-off instalasi');
    assert.equal(activity.status, 'PENDING');
    testActivityId = activity.id;

    // List activities for record
    const listRes = await fetch(`${BASE_URL}/crm/activities?crmRecordId=${convertedOpportunityId}`, {
      headers: adminHeaders,
    });
    assert.equal(listRes.status, 200);
    const list = await listRes.json();
    assert.ok(list.data.some((a) => a.id === testActivityId));

    // Mark complete
    const completeRes = await fetch(`${BASE_URL}/crm/activities/${testActivityId}`, {
      method: 'PATCH',
      headers: adminHeaders,
      body: JSON.stringify({ status: 'COMPLETED' }),
    });
    assert.equal(completeRes.status, 200);
    const completed = await completeRes.json();
    assert.equal(completed.status, 'COMPLETED');
    assert.ok(completed.completedAt, 'completedAt must be populated');
  });

  await t.test('13. Multi-Company Isolation: Staff in JKT01 cannot see HQ records', async () => {
    const res = await fetch(`${BASE_URL}/crm/opportunities/${convertedOpportunityId}`, {
      headers: staffHeaders,
    });
    assert.equal(res.status, 404, 'Staff in JKT01 must not access HQ opportunities (company isolation)');

    // Staff fetching leads in JKT01 should not see HQ leads
    const leadsRes = await fetch(`${BASE_URL}/crm/leads`, { headers: staffHeaders });
    assert.equal(leadsRes.status, 200);
    const jktLeads = await leadsRes.json();
    const hasHqLead = jktLeads.data.some((l) => l.id === testLeadId);
    assert.equal(hasHqLead, false, 'HQ lead must never leak to JKT01 company');
  });

  await t.test('14. Pipeline Kanban Board returns accurate grouped stages and totals', async () => {
    const res = await fetch(`${BASE_URL}/crm/pipeline`, { headers: adminHeaders });
    assert.equal(res.status, 200);
    const board = await res.json();

    assert.ok(Array.isArray(board.stages), 'Pipeline board must have stages array');
    assert.ok(board.stages.length >= 4);
    assert.ok(board.totalActiveOpportunities >= 1);
    assert.ok(parseFloat(board.totalPipelineRevenue) > 0);
  });

  await t.test('15. CRM Reporting Dashboard returns aggregated metrics and recent data', async () => {
    const res = await fetch(`${BASE_URL}/crm/dashboard`, { headers: adminHeaders });
    assert.equal(res.status, 200);
    const dash = await res.json();

    assert.ok(typeof dash.totalActiveLeads === 'number');
    assert.ok(typeof dash.totalActiveOpportunities === 'number');
    assert.ok(typeof dash.wonOpportunitiesCount === 'number');
    assert.ok(typeof dash.lostOpportunitiesCount === 'number');
    assert.ok(typeof dash.conversionRate === 'number');
    assert.ok(Array.isArray(dash.opportunitiesByStage));
    assert.ok(Array.isArray(dash.recentOpportunities));
    assert.ok(Array.isArray(dash.upcomingActivities));
  });

  await t.test('16. Pipeline Stages: prevent deleting stage with active opportunities', async () => {
    const res = await fetch(`${BASE_URL}/crm/stages/${propositionStageId}`, {
      method: 'DELETE',
      headers: adminHeaders,
    });
    // Can't delete because default or has opportunities or is default
    assert.equal(res.status, 400, 'Deleting referenced stage must return 400');
  });

  await t.test('17. Pipeline Stages: create and delete custom stage safely', async () => {
    // Create new stage
    const createRes = await fetch(`${BASE_URL}/crm/stages`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        name: 'Evaluasi Teknis POC',
        sequence: 25,
      }),
    });
    assert.equal(createRes.status, 201);
    const newStage = await createRes.json();
    testStageId = newStage.id;

    // Delete custom stage
    const delRes = await fetch(`${BASE_URL}/crm/stages/${testStageId}`, {
      method: 'DELETE',
      headers: adminHeaders,
    });
    assert.equal(delRes.status, 200);
    testStageId = '';
  });

  await t.test('18. Module Activation Guard: disabling CRM blocks access, enabling restores access', async () => {
    // Disable CRM module
    const disableRes = await fetch(`${BASE_URL}/modules/crm/disable`, {
      method: 'POST',
      headers: adminHeaders,
    });
    assert.equal(disableRes.status, 200);

    // Any CRM request must now fail with 403 Forbidden
    const blockedRes = await fetch(`${BASE_URL}/crm/leads`, { headers: adminHeaders });
    assert.equal(blockedRes.status, 403, 'Disabled module access must return 403 Forbidden');

    // Re-enable CRM module
    const enableRes = await fetch(`${BASE_URL}/modules/crm/enable`, {
      method: 'POST',
      headers: adminHeaders,
    });
    assert.equal(enableRes.status, 200);

    // Access restored
    const restoredRes = await fetch(`${BASE_URL}/crm/leads`, { headers: adminHeaders });
    assert.equal(restoredRes.status, 200, 'Re-enabled module access must return 200');
  });
});
