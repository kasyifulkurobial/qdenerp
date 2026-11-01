// Phase 18.3 — Activities & Chatter E2E Suite
// Run via: node --test apps/api/test/activities-chatter.e2e.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { PrismaClient } from '@prisma/client';

const BASE_URL = process.env.API_URL || 'http://localhost:4000/api/v1';
const prisma = new PrismaClient();

test('Phase 18.3 — Activities & Chatter E2E Suite', async (t) => {
  let adminCookie = '';
  const runId = Date.now().toString().slice(-4);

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

  let defaultTypes = [];
  await t.test('2. Activity Types — auto-seeds and lists default activity types', async () => {
    const res = await fetch(`${BASE_URL}/activities/types`, {
      headers: { Cookie: adminCookie },
    });

    assert.equal(res.status, 200, 'Should list activity types');
    defaultTypes = await res.json();
    assert.ok(Array.isArray(defaultTypes), 'Result should be an array');
    assert.ok(defaultTypes.length >= 5, 'Should have at least 5 default activity types');

    const names = defaultTypes.map((t) => t.name);
    assert.ok(names.includes('Email'), 'Should include Email');
    assert.ok(names.includes('Call'), 'Should include Call');
    assert.ok(names.includes('Meeting'), 'Should include Meeting');
    assert.ok(names.includes('To-Do'), 'Should include To-Do');
  });

  let customTypeId = '';
  let chainedTypeId = '';
  await t.test('3. Activity Types — create custom activity type with chaining', async () => {
    const callType = defaultTypes.find((t) => t.name === 'Call');
    assert.ok(callType, 'Call type should exist');

    const res = await fetch(`${BASE_URL}/activities/types`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({
        name: `Lead Qualification ${runId}`,
        icon: 'mdi-account-check-outline',
        sequence: 15,
        defaultDelayDays: 1,
        defaultSummary: 'Qualify lead requirements and budget',
        nextActivityTypeId: callType.id,
      }),
    });

    assert.equal(res.status, 201, 'Should create custom activity type');
    const created = await res.json();
    assert.equal(created.name, `Lead Qualification ${runId}`);
    assert.equal(created.nextActivityTypeId, callType.id);
    assert.equal(created.nextActivityTypeName, 'Call');
    customTypeId = created.id;
    chainedTypeId = callType.id;
  });

  let testDocId = '';
  await t.test('4. Prerequisites: Create a test CRM opportunity', async () => {
    const oppRes = await fetch(`${BASE_URL}/crm/opportunities`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({
        title: `Collaboration Test Deal ${runId}`,
        expectedRevenue: 75000000,
        contactName: 'PT Maju Bersama',
        email: `maju.${runId}@example.com`,
      }),
    });

    assert.equal(oppRes.status, 201, 'Should create opportunity');
    const opp = await oppRes.json();
    testDocId = opp.id;
  });

  let activityId = '';
  await t.test('5. Activities — schedule an activity on CRM opportunity', async () => {
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    const dueDateStr = tomorrow.toISOString().slice(0, 10);

    const res = await fetch(`${BASE_URL}/activities`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({
        documentType: 'CRM_RECORD',
        documentId: testDocId,
        documentNumber: `Opp #${runId}`,
        activityTypeId: customTypeId,
        summary: 'Conduct initial technical discovery call',
        note: 'Review infrastructure constraints and ERP sizing',
        dueDate: dueDateStr,
      }),
    });

    assert.equal(res.status, 201, 'Should schedule activity');
    const act = await res.json();
    assert.equal(act.documentType, 'CRM_RECORD');
    assert.equal(act.documentId, testDocId);
    assert.equal(act.summary, 'Conduct initial technical discovery call');
    assert.equal(act.status, 'PLANNED');
    assert.equal(act.urgency, 'PLANNED');
    activityId = act.id;
  });

  await t.test('6. Activities — summary endpoint computes counts', async () => {
    const res = await fetch(`${BASE_URL}/activities/summary`, {
      headers: { Cookie: adminCookie },
    });

    assert.equal(res.status, 200, 'Should return summary');
    const summary = await res.json();
    assert.ok(typeof summary.totalPending === 'number');
    assert.ok(summary.totalPending >= 1, 'Should have at least 1 pending activity');
    assert.ok(summary.byDocumentType.CRM_RECORD, 'CRM_RECORD document type must be present');
  });

  await t.test('7. Activities — update scheduled activity', async () => {
    const res = await fetch(`${BASE_URL}/activities/${activityId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({
        summary: 'Updated: Conduct discovery meeting with Director',
        note: 'Bring technical presentation slide deck',
      }),
    });

    assert.equal(res.status, 200, 'Should update activity');
    const updated = await res.json();
    assert.equal(updated.summary, 'Updated: Conduct discovery meeting with Director');
    assert.equal(updated.note, 'Bring technical presentation slide deck');
  });

  await t.test('8. Activities — mark done with feedback & returns next chained activity type', async () => {
    const res = await fetch(`${BASE_URL}/activities/${activityId}/mark-done`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({
        feedback: 'Discovery successful. Budget approved for 50 users.',
      }),
    });

    assert.equal(res.status, 201, 'Should mark done');
    const data = await res.json();
    assert.equal(data.activity.status, 'DONE');
    assert.equal(data.activity.feedback, 'Discovery successful. Budget approved for 50 users.');
    assert.ok(data.nextActivityType, 'Should suggest next chained activity type');
    assert.equal(data.nextActivityType.id, chainedTypeId);
    assert.equal(data.nextActivityType.name, 'Call');
  });

  let secondActId = '';
  await t.test('9. Activities — cancel activity auto-logs cancellation to audit', async () => {
    const scheduleRes = await fetch(`${BASE_URL}/activities`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({
        documentType: 'CRM_RECORD',
        documentId: testDocId,
        activityTypeId: chainedTypeId,
        summary: 'Temporary check-in to be cancelled',
        dueDate: new Date().toISOString().slice(0, 10),
      }),
    });
    const scheduled = await scheduleRes.json();
    secondActId = scheduled.id;

    const cancelRes = await fetch(`${BASE_URL}/activities/${secondActId}/cancel`, {
      method: 'POST',
      headers: { Cookie: adminCookie },
    });

    assert.equal(cancelRes.status, 201, 'Should cancel activity');
    const cancelled = await cancelRes.json();
    assert.equal(cancelled.status, 'CANCELLED');
  });

  await t.test('10. Chatter — post internal log note', async () => {
    const res = await fetch(`${BASE_URL}/chatter/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({
        documentType: 'CRM_RECORD',
        documentId: testDocId,
        messageType: 'NOTE',
        body: 'Client mentioned their contract with previous vendor expires next month.',
      }),
    });

    assert.equal(res.status, 201, 'Should create log note');
    const note = await res.json();
    assert.equal(note.messageType, 'NOTE');
    assert.equal(note.body, 'Client mentioned their contract with previous vendor expires next month.');
    assert.ok(note.authorName, 'Author name must be resolved');
  });

  await t.test('11. Chatter — post discussion message', async () => {
    const res = await fetch(`${BASE_URL}/chatter/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({
        documentType: 'CRM_RECORD',
        documentId: testDocId,
        messageType: 'MESSAGE',
        body: 'Please ensure technical team reviews the API integration spec.',
      }),
    });

    assert.equal(res.status, 201, 'Should create discussion message');
    const msg = await res.json();
    assert.equal(msg.messageType, 'MESSAGE');
  });

  let attachmentId = '';
  await t.test('12. Chatter Attachments — upload and retrieve file', async () => {
    const res = await fetch(`${BASE_URL}/chatter/attachments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({
        documentType: 'CRM_RECORD',
        documentId: testDocId,
        fileName: 'kebutuhan_integrasi.pdf',
        fileSize: 10240,
        mimeType: 'application/pdf',
        fileData: 'data:application/pdf;base64,JVBERi0xLjQK...',
      }),
    });

    assert.equal(res.status, 201, 'Should upload attachment');
    const att = await res.json();
    assert.equal(att.fileName, 'kebutuhan_integrasi.pdf');
    assert.equal(att.fileSize, 10240);
    attachmentId = att.id;

    // Retrieve single attachment
    const getRes = await fetch(`${BASE_URL}/chatter/attachments/${attachmentId}`, {
      headers: { Cookie: adminCookie },
    });
    assert.equal(getRes.status, 200, 'Should get attachment');
    const fetched = await getRes.json();
    assert.equal(fetched.id, attachmentId);
    assert.ok(fetched.fileData, 'Should return base64 payload');
  });

  await t.test('13. Chatter Feed — aggregates activities, messages, attachments, and logs', async () => {
    const res = await fetch(`${BASE_URL}/chatter/feed?documentType=CRM_RECORD&documentId=${testDocId}`, {
      headers: { Cookie: adminCookie },
    });

    assert.equal(res.status, 200, 'Should return aggregated feed');
    const feed = await res.json();
    assert.equal(feed.documentType, 'CRM_RECORD');
    assert.equal(feed.documentId, testDocId);

    // Verify activities presence
    assert.ok(Array.isArray(feed.activities));
    assert.ok(feed.activities.length >= 2, 'Should include completed & cancelled activities');

    // Verify messages presence
    assert.ok(Array.isArray(feed.messages));
    assert.ok(feed.messages.length >= 3, 'Should include log note, message, and auto audit entries');

    // Verify attachments presence
    assert.ok(Array.isArray(feed.attachments));
    assert.ok(feed.attachments.some((a) => a.id === attachmentId), 'Uploaded attachment must be in feed');
  });
});
