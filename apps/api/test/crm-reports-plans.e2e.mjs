// CRM reporting pivots (GET /crm/reports/analysis, /crm/reports/activities-analysis), activity plans (+ launch), recurring plans, settings.
//
//   DATABASE_URL=...nusa_erp_test API_URL=http://127.0.0.1:4100/api/v1 node --test test/crm-reports-plans.e2e.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { PrismaClient } from '@prisma/client';

const BASE_URL = process.env.API_URL || 'http://127.0.0.1:4100/api/v1';
if (!/_test\b|_test\?/.test(process.env.DATABASE_URL || '')) {
  throw new Error('crm-reports-plans.e2e.mjs refuses to run: DATABASE_URL must point to an isolated *_test database.');
}

const prisma = new PrismaClient();
const TAG = Date.now().toString(36).slice(-5).toUpperCase();
const day = (offset) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

async function api(method, path, { token, body } = {}) {
  const res = await fetch(`${BASE_URL}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const type = res.headers.get('content-type') || '';
  return { status: res.status, data: type.includes('application/json') ? await res.json() : await res.text() };
}
const ok = (r, msg) => assert.ok(r.status >= 200 && r.status < 300, `${msg}: HTTP ${r.status} ${JSON.stringify(r.data)}`);

test('CRM reports, activity plans, recurring plans and settings', async (t) => {
  const ctx = { records: [], teams: [], tags: [], types: [], lostReasons: [], recurring: [], plans: [] };
  const A = () => ({ token: ctx.admin });
  const analysis = (qs, token = ctx.admin) => api('GET', `/crm/reports/analysis?${qs}`, { token });
  const mine = (qs) => analysis(`teamId=${ctx.team}&${qs}`);

  t.after(async () => {
    try {
      await prisma.recordActivity.deleteMany({ where: { OR: [{ activityTypeId: { in: ctx.types } }, { documentId: { in: ctx.records } }] } });
      await prisma.chatterMessage.deleteMany({ where: { documentId: { in: ctx.records } } });
      await prisma.crmActivityPlan.deleteMany({ where: { id: { in: ctx.plans } } });
      await prisma.crmRecurringPlan.deleteMany({ where: { id: { in: ctx.recurring } } });
      await prisma.crmRecord.deleteMany({ where: { id: { in: ctx.records } } });
      await prisma.crmLostReason.deleteMany({ where: { id: { in: ctx.lostReasons } } });
      await prisma.tag.deleteMany({ where: { id: { in: ctx.tags } } });
      await prisma.activityType.deleteMany({ where: { id: { in: ctx.types } } });
      await prisma.salesTeamMember.deleteMany({ where: { teamId: { in: ctx.teams } } });
      await prisma.salesTeam.deleteMany({ where: { id: { in: ctx.teams } } });
      if (ctx.hqSettingsCreated) await prisma.crmSetting.deleteMany({ where: { companyId: ctx.hq } });
      if (ctx.noPermUser) {
        await prisma.membershipRole.deleteMany({ where: { roleId: ctx.noPermRole } });
        await prisma.membership.deleteMany({ where: { userId: ctx.noPermUser } });
        await prisma.user.deleteMany({ where: { id: ctx.noPermUser } });
        await prisma.role.deleteMany({ where: { id: ctx.noPermRole } });
      }
      if (ctx.foreignTenant) await prisma.tenant.deleteMany({ where: { id: ctx.foreignTenant } });
    } catch (e) {
      console.warn('Cleanup error:', e);
    }
    await prisma.$disconnect();
  });

  await t.test('0. Setup: logins, team, stages, tag, lost reason, activity types and records', async () => {
    const login = (await api('POST', '/auth/login', { body: { email: 'admin@nusa.erp', password: 'Admin123!' } })).data;
    ctx.admin = login.token;
    ctx.adminId = login.session.user?.id ?? login.session.userId ?? (await prisma.user.findFirstOrThrow({ where: { email: 'admin@nusa.erp' } })).id;
    ctx.tenantId = login.session.tenant.id;
    ctx.hq = login.session.activeCompany.id;
    const staffLogin = (await api('POST', '/auth/login', { body: { email: 'staff@nusa.erp', password: 'Staff123!' } })).data;
    const adminJkt = (await api('POST', '/auth/login', { body: { email: 'admin@nusa.erp', password: 'Admin123!' } })).data;
    ctx.adminJkt = adminJkt.token;
    ctx.jkt = staffLogin.session.activeCompany.id;
    assert.notEqual(ctx.hq, ctx.jkt);
    ok(await api('POST', '/auth/switch-company', { token: ctx.adminJkt, body: { companyId: ctx.jkt } }), 'switch the second admin session to the JKT company');
    for (const moduleId of ['contacts', 'crm']) {
      await prisma.moduleInstallation.upsert({
        where: { tenantId_moduleId: { tenantId: ctx.tenantId, moduleId } },
        create: { tenantId: ctx.tenantId, moduleId, status: 'INSTALLED', installedVersion: '1.0.0' },
        update: { status: 'INSTALLED' },
      });
    }

    // A second user of the company (also the "no permission" user of the 403 checks)
    const staffRow = await prisma.user.findFirstOrThrow({ where: { tenantId: ctx.tenantId, email: 'staff@nusa.erp' } });
    const role = await prisma.role.create({ data: { tenantId: ctx.tenantId, code: `noperm-${TAG}`, name: `No permissions ${TAG}` } });
    ctx.noPermRole = role.id;
    const user = await prisma.user.create({ data: { tenantId: ctx.tenantId, email: `noperm-${TAG.toLowerCase()}@nusa.erp`, fullName: `Other User ${TAG}`, passwordHash: staffRow.passwordHash, isActive: true } });
    ctx.noPermUser = user.id;
    const membership = await prisma.membership.create({ data: { tenantId: ctx.tenantId, userId: user.id, companyId: ctx.hq, isDefault: true, isActive: true } });
    ctx.noPermMembership = membership.id;
    await prisma.membershipRole.create({ data: { membershipId: membership.id, roleId: role.id } });
    const noPermLogin = await api('POST', '/auth/login', { body: { email: user.email, password: 'Staff123!' } });
    ok(noPermLogin, 'login without permissions');
    ctx.noPerm = noPermLogin.data.token;

    const team = await api('POST', '/sales-teams', { ...A(), body: { name: `QA Team ${TAG}`, memberIds: [ctx.adminId] } });
    ok(team, 'team');
    ctx.team = team.data.id;
    ctx.teams.push(ctx.team);

    const stages = await api('GET', '/crm/stages', A());
    ok(stages, 'stages');
    const sorted = [...stages.data].filter((s) => s.isActive).sort((a, b) => a.sequence - b.sequence);
    assert.ok(sorted.length >= 2, 'needs two stages');
    [ctx.s1, ctx.s2] = sorted;

    const tag = await api('POST', '/tags', { ...A(), body: { name: `QA Tag ${TAG}` } });
    ok(tag, 'tag');
    ctx.tag = tag.data.id;
    ctx.tags.push(ctx.tag);
    const lr = await api('POST', '/crm-lost-reasons', { ...A(), body: { name: `QA Reason ${TAG}` } });
    ok(lr, 'lost reason');
    ctx.lostReason = lr.data.id;
    ctx.lostReasons.push(ctx.lostReason);

    const type = async (name, extra = {}) => {
      const r = await api('POST', '/activities/types', { ...A(), body: { name: `${name} ${TAG}`, ...extra } });
      ok(r, `type ${name}`);
      ctx.types.push(r.data.id);
      return r.data;
    };
    ctx.typeCall = await type('QA Call', { defaultSummary: 'Default call summary' });
    ctx.typeMail = await type('QA Mail');

    const rec = async (path, body) => {
      const r = await api('POST', path, { ...A(), body });
      ok(r, `${path} ${body.title}`);
      ctx.records.push(r.data.id);
      return r.data;
    };
    const base = { teamId: ctx.team, ownerId: ctx.adminId };
    ctx.oppA = await rec('/crm/opportunities', { ...base, title: `QA A ${TAG}`, stageId: ctx.s1.id, expectedRevenue: 1000, probability: 50, expectedClosingDate: '2026-01-15', source: 'Website', tagIds: [ctx.tag] });
    ctx.oppB = await rec('/crm/opportunities', { ...base, title: `QA B ${TAG}`, stageId: ctx.s1.id, expectedRevenue: 2000, probability: 25, expectedClosingDate: '2026-01-20', source: 'Website', tagIds: [ctx.tag] });
    ctx.oppC = await rec('/crm/opportunities', { ...base, title: `QA C ${TAG}`, stageId: ctx.s2.id, expectedRevenue: 4000, probability: 80, expectedClosingDate: '2026-04-10', source: 'Referral' });
    ctx.oppD = await rec('/crm/opportunities', { ...base, title: `QA D ${TAG}`, stageId: ctx.s2.id, expectedRevenue: 500, probability: 10, source: 'Referral' });
    ctx.oppE = await rec('/crm/opportunities', { ...base, title: `QA E ${TAG}`, stageId: ctx.s2.id, expectedRevenue: 300, probability: 40 });
    ok(await api('POST', `/crm/opportunities/${ctx.oppC.id}/won`, A()), 'win C');
    ok(await api('POST', `/crm/opportunities/${ctx.oppD.id}/lost`, { ...A(), body: { lostReasonId: ctx.lostReason } }), 'lose D');
    ctx.lead1 = await rec('/crm/leads', { teamId: ctx.team, title: `QA Lead 1 ${TAG}`, source: 'Referral', expectedRevenue: 100 });
    ctx.lead2 = await rec('/crm/leads', { teamId: ctx.team, title: `QA Lead 2 ${TAG}`, source: 'Referral', expectedRevenue: 100 });
    // Probabilities as the API stored them (winning sets its own)
    const fresh = async (r) => (await api('GET', `/crm/opportunities/${r.id}`, A())).data;
    ctx.C = await fresh(ctx.oppC);
    ctx.D = await fresh(ctx.oppD);
    assert.equal(ctx.C.status, 'WON');
    assert.equal(ctx.D.status, 'LOST');
  });

  await t.test('1. pipeline by stage: ordered by stage sequence, sums and won/lost counts', async () => {
    const r = await mine('dataset=pipeline&rowBy=stage');
    ok(r, 'pipeline by stage');
    assert.equal(r.data.dataset, 'pipeline');
    assert.equal(r.data.rowBy, 'stage');
    assert.equal(r.data.colBy, null);
    assert.deepEqual(r.data.groups.map((g) => g.rowKey), [ctx.s1.id, ctx.s2.id]);
    const [g1, g2] = r.data.groups;
    assert.equal(g1.rowLabel, ctx.s1.name);
    assert.equal(g1.colKey, null);
    assert.equal(g1.colLabel, null);
    assert.equal(g1.count, 2);
    assert.equal(g1.expectedRevenue, 3000);
    assert.equal(g1.weightedRevenue, 1000);
    assert.equal(g1.wonCount, 0);
    assert.equal(g2.count, 3);
    assert.equal(g2.expectedRevenue, 4800);
    assert.equal(g2.wonCount, 1);
    assert.equal(g2.lostCount, 1);
    const weighted = (4000 * ctx.C.probability) / 100 + (500 * ctx.D.probability) / 100 + 300 * 0.4;
    assert.equal(g2.weightedRevenue, Math.round(weighted * 100) / 100);
    assert.equal(typeof g2.expectedRevenue, 'number');
  });

  await t.test('2. colBy builds the cross table; status filter narrows it', async () => {
    const r = await mine('dataset=pipeline&rowBy=stage&colBy=status');
    ok(r, 'stage x status');
    const cell = (row, col) => r.data.groups.find((g) => g.rowKey === row && g.colKey === col);
    assert.equal(cell(ctx.s1.id, 'ACTIVE').count, 2);
    assert.equal(cell(ctx.s2.id, 'WON').count, 1);
    assert.equal(cell(ctx.s2.id, 'LOST').count, 1);
    assert.equal(cell(ctx.s2.id, 'ACTIVE').count, 1);
    assert.equal(cell(ctx.s2.id, 'WON').colLabel, 'Won');
    assert.equal(r.data.groups.length, 4);

    const won = await mine('dataset=pipeline&rowBy=status&status=WON');
    assert.deepEqual(won.data.groups.map((g) => [g.rowKey, g.count]), [['WON', 1]]);
    const filtered = await mine(`dataset=pipeline&rowBy=stage&stageId=${ctx.s1.id}`);
    assert.deepEqual(filtered.data.groups.map((g) => g.rowKey), [ctx.s1.id]);
  });

  await t.test('3. tag, source, lost reason, salesperson, team, priority and campaign dimensions', async () => {
    const tag = await mine('dataset=pipeline&rowBy=tag');
    ok(tag, 'by tag');
    const tagged = tag.data.groups.find((g) => g.rowKey === ctx.tag);
    assert.equal(tagged.count, 2);
    assert.equal(tagged.rowLabel, `QA Tag ${TAG}`);
    const none = tag.data.groups.find((g) => g.rowKey === 'none');
    assert.equal(none.count, 3);
    assert.equal(none.rowLabel, 'No tag');
    assert.equal(tag.data.groups.at(-1).rowKey, 'none', 'the empty bucket comes last');

    const source = await mine('dataset=pipeline&rowBy=source');
    assert.deepEqual(source.data.groups.map((g) => [g.rowLabel, g.count]), [['Referral', 2], ['Website', 2], ['No source', 1]]);

    const lost = await mine('dataset=pipeline&rowBy=lostReason');
    assert.equal(lost.data.groups.find((g) => g.rowKey === ctx.lostReason).count, 1);
    assert.equal(lost.data.groups.find((g) => g.rowKey === ctx.lostReason).lostCount, 1);

    const owner = await mine('dataset=pipeline&rowBy=salesperson');
    assert.equal(owner.data.groups.length, 1);
    assert.equal(owner.data.groups[0].rowKey, ctx.adminId);
    assert.equal(owner.data.groups[0].count, 5);
    const team = await mine('dataset=pipeline&rowBy=team');
    assert.deepEqual(team.data.groups.map((g) => [g.rowKey, g.count]), [[ctx.team, 5]]);
    assert.equal(team.data.groups[0].rowLabel, `QA Team ${TAG}`);

    const prio = await mine('dataset=pipeline&rowBy=priority');
    ok(prio, 'priority');
    assert.equal(prio.data.groups.reduce((s, g) => s + g.count, 0), 5);
    const camp = await mine('dataset=pipeline&rowBy=campaign');
    assert.deepEqual(camp.data.groups.map((g) => [g.rowKey, g.rowLabel, g.count]), [['none', 'No campaign', 5]]);
  });

  await t.test('4. forecast: ACTIVE opportunities by expected closing month, no date last, date range on the closing date', async () => {
    const r = await mine('dataset=forecast&rowBy=month');
    ok(r, 'forecast');
    assert.deepEqual(r.data.groups.map((g) => g.rowKey), ['2026-01', 'none']);
    assert.equal(r.data.groups[0].rowLabel, 'Jan 2026');
    assert.equal(r.data.groups[0].count, 2);
    assert.equal(r.data.groups[0].expectedRevenue, 3000);
    assert.equal(r.data.groups[0].weightedRevenue, 1000);
    assert.equal(r.data.groups[1].rowLabel, 'No closing date');
    assert.equal(r.data.groups[1].count, 1, 'only E is active without a closing date (D is lost)');
    assert.equal(r.data.groups.reduce((s, g) => s + g.wonCount + g.lostCount, 0), 0);

    const range = await mine('dataset=forecast&rowBy=month&dateFrom=2026-01-16&dateTo=2026-01-20');
    assert.deepEqual(range.data.groups.map((g) => [g.rowKey, g.count]), [['2026-01', 1]], 'dateTo is inclusive');
    const quarter = await mine('dataset=forecast&rowBy=quarter');
    assert.deepEqual(quarter.data.groups.map((g) => [g.rowLabel, g.count]), [['Q1 2026', 2], ['No closing date', 1]]);
    const year = await mine('dataset=forecast&rowBy=year&colBy=stage');
    assert.deepEqual(year.data.groups.map((g) => [g.rowKey, g.colKey, g.count]), [['2026', ctx.s1.id, 2], ['none', ctx.s2.id, 1]]);
  });

  await t.test('5. leads dataset, creation date range and month order', async () => {
    const r = await mine('dataset=leads&rowBy=source');
    ok(r, 'leads');
    assert.deepEqual(r.data.groups.map((g) => [g.rowLabel, g.count, g.expectedRevenue]), [['Referral', 2, 200]]);
    const thisMonth = new Date().toISOString().slice(0, 7);
    const m = await mine('dataset=pipeline&rowBy=month');
    assert.deepEqual(m.data.groups.map((g) => [g.rowKey, g.count]), [[thisMonth, 5]]);
    const future = await mine(`dataset=pipeline&rowBy=stage&dateFrom=${day(10)}`);
    assert.deepEqual(future.data.groups, []);
    const past = await mine(`dataset=pipeline&rowBy=stage&dateTo=${day(0)}`);
    assert.equal(past.data.groups.reduce((s, g) => s + g.count, 0), 5, 'a date-only dateTo includes today');
  });

  await t.test('6. invalid input is a 400, never a 500', async () => {
    const bad = [
      'dataset=nope&rowBy=stage', 'rowBy=stage', 'dataset=pipeline', 'dataset=pipeline&rowBy=nope',
      'dataset=pipeline&rowBy=stage&colBy=nope', 'dataset=pipeline&rowBy=stage&colBy=stage',
      'dataset=pipeline&rowBy=stage&dateFrom=2026-02-30', 'dataset=pipeline&rowBy=stage&dateFrom=yesterday',
      'dataset=pipeline&rowBy=stage&dateTo=2026-13-01', 'dataset=pipeline&rowBy=stage&dateFrom=2026-05-02&dateTo=2026-05-01',
      'dataset=pipeline&rowBy=stage&stageId=abc', 'dataset=pipeline&rowBy=stage&teamId=1', 'dataset=pipeline&rowBy=stage&ownerId=zzz',
      'dataset=pipeline&rowBy=stage&status=FOO', 'dataset=forecast&rowBy=month&status=WON', 'dataset=pipeline&rowBy=stage&unknown=1',
    ];
    for (const qs of bad) {
      const r = await analysis(qs);
      assert.equal(r.status, 400, `${qs} must be 400, got ${r.status}`);
    }
    for (const qs of ['rowBy=nope', 'rowBy=type&colBy=type', 'rowBy=type&colBy=nope', 'rowBy=type&dateFrom=2026-02-30', 'rowBy=type&userId=1', 'rowBy=type&typeId=abc', 'rowBy=type&x=1', '']) {
      const r = await api('GET', `/crm/reports/activities-analysis?${qs}`, A());
      assert.equal(r.status, 400, `activities ${qs} must be 400, got ${r.status}`);
    }
  });

  await t.test('7. activities analysis: state, type, user and month', async () => {
    const act = async (summary, dueDate, assignedToId, typeId = ctx.typeCall.id) => {
      const r = await api('POST', '/activities', { ...A(), body: { documentType: 'CRM_RECORD', documentId: ctx.oppA.id, activityTypeId: typeId, summary, dueDate, assignedToId } });
      ok(r, `activity ${summary}`);
      return r.data;
    };
    await act('overdue 1', day(-3), ctx.adminId);
    await act('overdue 2', day(-1), ctx.noPermUser);
    await act('today', day(0), ctx.adminId);
    await act('planned', day(5), ctx.adminId, ctx.typeMail.id);
    const done = await act('done', day(-2), ctx.adminId, ctx.typeMail.id);
    ok(await api('POST', `/activities/${done.id}/mark-done`, { ...A(), body: {} }), 'mark done');
    const cancelled = await act('cancelled', day(2), ctx.adminId);
    ok(await api('POST', `/activities/${cancelled.id}/cancel`, A()), 'cancel');
    // An activity on another document type never counts
    const other = await api('POST', '/activities', { ...A(), body: { documentType: 'CONTACT', documentId: ctx.oppA.id, activityTypeId: ctx.typeCall.id, summary: 'other', dueDate: day(1), assignedToId: ctx.adminId } });
    if (other.status < 300) ctx.otherActivity = other.data.id;

    const typeFilter = `typeId=${ctx.typeCall.id}`;
    const byState = await api('GET', `/crm/reports/activities-analysis?rowBy=state&${typeFilter}`, A());
    ok(byState, 'by state');
    assert.deepEqual(byState.data.groups.map((g) => [g.rowKey, g.rowLabel, g.count]), [['overdue', 'Overdue', 2], ['today', 'Today', 1]]);
    assert.equal(byState.data.groups[0].overdueCount, 2);
    assert.equal(byState.data.colBy, null);

    const both = await api('GET', '/crm/reports/activities-analysis?rowBy=state', A());
    const stateKeys = both.data.groups.map((g) => g.rowKey);
    assert.deepEqual(stateKeys.filter((k, i) => stateKeys.indexOf(k) === i), ['overdue', 'today', 'planned', 'done'].filter((k) => stateKeys.includes(k)), 'Overdue, Today, Planned, Done order');
    assert.equal(both.data.groups.find((g) => g.rowKey === 'done').doneCount, both.data.groups.find((g) => g.rowKey === 'done').count);

    const byType = await api('GET', `/crm/reports/activities-analysis?rowBy=type&colBy=state&userId=${ctx.adminId}&dateFrom=${day(-3)}&dateTo=${day(5)}`, A());
    ok(byType, 'by type x state');
    const cell = (type, state) => byType.data.groups.find((g) => g.rowKey === type.id && g.colKey === state);
    assert.equal(cell(ctx.typeCall, 'overdue').count, 1);
    assert.equal(cell(ctx.typeCall, 'today').count, 1);
    assert.equal(cell(ctx.typeMail, 'planned').count, 1);
    assert.equal(cell(ctx.typeMail, 'done').doneCount, 1);
    assert.equal(cell(ctx.typeCall, 'overdue').colLabel, 'Overdue');
    assert.ok(!byType.data.groups.some((g) => g.rowKey === ctx.typeCall.id && g.colKey === 'planned'), 'the cancelled one is left out');

    const byUser = await api('GET', `/crm/reports/activities-analysis?rowBy=user&typeId=${ctx.typeCall.id}`, A());
    assert.deepEqual(byUser.data.groups.map((g) => [g.rowKey, g.count]), [[ctx.adminId, 2], [ctx.noPermUser, 1]].sort((a, b) => b[1] - a[1]));
    assert.equal(byUser.data.groups.find((g) => g.rowKey === ctx.noPermUser).rowLabel, `Other User ${TAG}`);
    assert.equal(byUser.data.groups.find((g) => g.rowKey === ctx.noPermUser).overdueCount, 1);

    const byMonth = await api('GET', `/crm/reports/activities-analysis?rowBy=month&colBy=user&${typeFilter}`, A());
    ok(byMonth, 'by month');
    assert.ok(byMonth.data.groups.every((g) => /^\d{4}-\d{2}$/.test(g.rowKey)));
    assert.equal(byMonth.data.groups.reduce((s, g) => s + g.count, 0), 3);
  });

  await t.test('8. isolation: another company and another tenant never show up', async () => {
    const staff = await analysis(`dataset=pipeline&rowBy=stage&teamId=${ctx.team}`, ctx.adminJkt);
    ok(staff, 'staff analysis');
    assert.deepEqual(staff.data.groups, [], 'the JKT company does not see HQ records');
    const staffAct = await api('GET', `/crm/reports/activities-analysis?rowBy=type&typeId=${ctx.typeCall.id}`, { token: ctx.adminJkt });
    ok(staffAct, 'staff activities');
    assert.deepEqual(staffAct.data.groups, []);

    const total = async () => (await analysis('dataset=pipeline&rowBy=status')).data.groups.reduce((s, g) => s + g.count, 0);
    const before = await total();
    const tenant = await prisma.tenant.create({ data: { slug: `other-${TAG.toLowerCase()}`, name: `Other ${TAG}` } });
    ctx.foreignTenant = tenant.id;
    const company = await prisma.company.create({ data: { tenantId: tenant.id, code: `O${TAG}`, name: `Other ${TAG}` } });
    await prisma.crmRecord.create({ data: { tenantId: tenant.id, companyId: company.id, recordType: 'OPPORTUNITY', title: `Asing ${TAG}`, expectedRevenue: 999999 } });
    const jktRec = await prisma.crmRecord.create({ data: { tenantId: ctx.tenantId, companyId: ctx.jkt, recordType: 'OPPORTUNITY', title: `Cabang ${TAG}`, expectedRevenue: 999999 } });
    ctx.records.push(jktRec.id);
    assert.equal(await total(), before, 'foreign rows do not change the HQ totals');
    // A foreign id as a filter finds nothing instead of leaking
    const foreignTeam = await analysis(`dataset=pipeline&rowBy=stage&teamId=${'00000000-0000-4000-8000-000000000000'}`);
    assert.deepEqual(foreignTeam.data.groups, []);
  });

  await t.test('9. authentication and permission (403)', async () => {
    assert.equal((await api('GET', '/crm/reports/analysis?dataset=pipeline&rowBy=stage')).status, 401);
    const denied = [
      ['GET', '/crm/reports/analysis?dataset=pipeline&rowBy=stage'], ['GET', '/crm/reports/activities-analysis?rowBy=type'],
      ['GET', '/crm/recurring-plans'], ['POST', '/crm/recurring-plans', { name: 'x', numberOfMonths: 1 }],
      ['GET', '/crm/activity-plans'], ['POST', '/crm/activity-plans', { name: 'x' }],
      ['GET', '/crm/settings'], ['PUT', '/crm/settings', { assignmentWindowDays: 10 }],
      ['POST', `/crm/leads/${ctx.lead1.id}/launch-plan`, { planId: '00000000-0000-4000-8000-000000000000' }],
    ];
    for (const [method, path, body] of denied) {
      const r = await api(method, path, { token: ctx.noPerm, body });
      assert.equal(r.status, 403, `${method} ${path} must be 403 for a user without permissions, got ${r.status}`);
    }
  });

  await t.test('10. recurring plans: CRUD, unique name, validation, paging', async () => {
    const mk = async (body) => {
      const r = await api('POST', '/crm/recurring-plans', { ...A(), body });
      if (r.status < 300) ctx.recurring.push(r.data.id);
      return r;
    };
    const monthly = await mk({ name: `QA Monthly ${TAG}`, numberOfMonths: 1, sequence: 5 });
    ok(monthly, 'create monthly');
    assert.equal(monthly.data.numberOfMonths, 1);
    assert.equal(monthly.data.isActive, true);
    assert.equal(monthly.data.version, 1);
    ok(await mk({ name: `QA Yearly ${TAG}`, numberOfMonths: 12, sequence: 6 }), 'create yearly');
    ok(await mk({ name: `QA Quarterly ${TAG}`, numberOfMonths: 3, sequence: 7 }), 'create quarterly');

    assert.equal((await mk({ name: `qa monthly ${TAG}`, numberOfMonths: 2 })).status, 409, 'names are unique ignoring case');
    for (const body of [{ name: 'x', numberOfMonths: 0 }, { name: 'x', numberOfMonths: 1.5 }, { name: '', numberOfMonths: 1 }, { numberOfMonths: 1 }, { name: 'x', numberOfMonths: 'a' }, { name: 'x', numberOfMonths: 1, extra: 1 }]) {
      assert.equal((await mk(body)).status, 400, `${JSON.stringify(body)} must be 400`);
    }

    const list = await api('GET', `/crm/recurring-plans?search=QA&limit=2&page=1`, A());
    ok(list, 'list');
    assert.equal(list.data.meta.limit, 2);
    assert.ok(list.data.meta.total >= 3);
    assert.equal(list.data.data.length, 2);
    assert.deepEqual(list.data.data.map((p) => p.numberOfMonths), [1, 12], 'ordered by sequence');
    assert.equal((await api('GET', '/crm/recurring-plans?limit=101', A())).status, 400);
    assert.equal((await api('GET', '/crm/recurring-plans?isActive=maybe', A())).status, 400);

    const upd = await api('PUT', `/crm/recurring-plans/${monthly.data.id}`, { ...A(), body: { numberOfMonths: 2, isActive: false } });
    ok(upd, 'update');
    assert.equal(upd.data.numberOfMonths, 2);
    assert.equal(upd.data.isActive, false);
    assert.equal(upd.data.version, 2);
    const inactive = await api('GET', `/crm/recurring-plans?isActive=false&search=${TAG}`, A());
    assert.deepEqual(inactive.data.data.map((p) => p.id), [monthly.data.id]);
    const clash = await api('PUT', `/crm/recurring-plans/${monthly.data.id}`, { ...A(), body: { name: `QA YEARLY ${TAG}` } });
    assert.equal(clash.status, 409);
    assert.equal((await api('PUT', `/crm/recurring-plans/${monthly.data.id}`, { ...A(), body: { numberOfMonths: 0 } })).status, 400);
    assert.equal((await api('PUT', '/crm/recurring-plans/not-a-uuid', { ...A(), body: {} })).status, 400);
    assert.equal((await api('PUT', '/crm/recurring-plans/00000000-0000-4000-8000-000000000000', { ...A(), body: {} })).status, 404);

    // Company isolation: the other company cannot touch it
    assert.equal((await api('PUT', `/crm/recurring-plans/${monthly.data.id}`, { token: ctx.adminJkt, body: { numberOfMonths: 5 } })).status, 404);
    const staffList = await api('GET', `/crm/recurring-plans?search=${TAG}`, { token: ctx.adminJkt });
    assert.equal(staffList.data.meta.total, 0);

    const del = await api('DELETE', `/crm/recurring-plans/${monthly.data.id}`, A());
    ok(del, 'delete');
    assert.equal((await api('DELETE', `/crm/recurring-plans/${monthly.data.id}`, A())).status, 404);
    const audit = await prisma.auditLog.count({ where: { tenantId: ctx.tenantId, entityId: monthly.data.id, action: { in: ['CRM_RECURRING_PLAN_CREATED', 'CRM_RECURRING_PLAN_UPDATED', 'CRM_RECURRING_PLAN_DELETED'] } } });
    assert.equal(audit, 3, 'create, update and delete are audited');
  });

  await t.test('11. activity plans: CRUD, template validation, replacement', async () => {
    const tpl = (extra = {}) => ({ activityTypeId: ctx.typeCall.id, ...extra });
    const create = (body) => api('POST', '/crm/activity-plans', { ...A(), body });
    const plan = await create({
      name: `QA Plan ${TAG}`,
      templates: [
        tpl({ summary: 'First call', delayCount: 2, delayUnit: 'DAYS', delayFrom: 'PLAN_DATE' }),
        { activityTypeId: ctx.typeMail.id, summary: 'Follow-up mail', note: 'Check the offer', delayCount: 1, delayUnit: 'WEEKS', delayFrom: 'PREVIOUS_ACTIVITY' },
        tpl({ delayCount: 1, delayUnit: 'MONTHS', delayFrom: 'PLAN_DATE', responsibleType: 'OTHER', responsibleUserId: ctx.noPermUser }),
      ],
    });
    ok(plan, 'create plan');
    ctx.plans.push(plan.data.id);
    ctx.plan = plan.data;
    assert.equal(plan.data.templates.length, 3);
    assert.deepEqual(plan.data.templates.map((x) => x.sequence), [10, 20, 30]);
    assert.equal(plan.data.templates[0].activityTypeName, `QA Call ${TAG}`);
    assert.equal(plan.data.templates[1].delayFrom, 'PREVIOUS_ACTIVITY');
    assert.equal(plan.data.templates[0].responsibleType, 'SALESPERSON');
    assert.equal(plan.data.templates[2].responsibleUserName, `Other User ${TAG}`);

    assert.equal((await create({ name: `qa plan ${TAG}` })).status, 409, 'unique name');
    const empty = await create({ name: `QA Empty ${TAG}` });
    ok(empty, 'plan without templates');
    ctx.plans.push(empty.data.id);
    ctx.emptyPlan = empty.data;
    assert.deepEqual(empty.data.templates, []);

    const jktType = await prisma.activityType.create({ data: { tenantId: ctx.tenantId, companyId: ctx.jkt, name: `JKT type ${TAG}` } });
    ctx.types.push(jktType.id);
    const bads = [
      { name: 'b1', templates: [{ activityTypeId: 'nope' }] },
      { name: 'b2', templates: [{ activityTypeId: jktType.id }] },
      { name: 'b3', templates: [tpl({ responsibleType: 'OTHER' })] },
      { name: 'b4', templates: [tpl({ responsibleType: 'OTHER', responsibleUserId: '00000000-0000-4000-8000-000000000000' })] },
      { name: 'b5', templates: [tpl({ delayCount: -1 })] },
      { name: 'b6', templates: [tpl({ delayUnit: 'YEARS' })] },
      { name: 'b7', templates: [tpl({ delayFrom: 'LATER' })] },
      { name: 'b8', templates: [tpl({ delayCount: 1.5 })] },
      { name: 'b9', templates: 'x' },
      { name: 'b10', templates: [tpl({ unknown: true })] },
    ];
    for (const body of bads) {
      const r = await create(body);
      assert.equal(r.status, 400, `${JSON.stringify(body)} must be 400, got ${r.status} ${JSON.stringify(r.data)}`);
    }
    assert.equal(await prisma.crmActivityPlan.count({ where: { tenantId: ctx.tenantId, name: { startsWith: 'b' } } }), 0, 'a rejected plan is not left behind');

    const get = await api('GET', `/crm/activity-plans/${plan.data.id}`, A());
    ok(get, 'get plan');
    assert.equal(get.data.templates.length, 3);
    const list = await api('GET', `/crm/activity-plans?search=${TAG}&limit=1&page=2`, A());
    ok(list, 'list plans');
    assert.equal(list.data.meta.total, 2);
    assert.equal(list.data.data.length, 1);
    assert.equal((await api('GET', `/crm/activity-plans/${plan.data.id}`, { token: ctx.adminJkt })).status, 404);

    const upd = await api('PUT', `/crm/activity-plans/${plan.data.id}`, { ...A(), body: { templates: [tpl({ summary: 'Only one', delayCount: 3 })] } });
    ok(upd, 'replace templates');
    assert.equal(upd.data.templates.length, 1);
    assert.equal(upd.data.templates[0].summary, 'Only one');
    assert.equal(upd.data.version, 2);
    assert.equal(await prisma.crmActivityPlanTemplate.count({ where: { planId: plan.data.id } }), 1, 'old templates are gone');
    const keep = await api('PUT', `/crm/activity-plans/${plan.data.id}`, { ...A(), body: { isActive: false } });
    assert.equal(keep.data.templates.length, 1, 'templates are kept when not sent');
    assert.equal(keep.data.isActive, false);
    // Restore the full plan for the launch tests
    const restore = await api('PUT', `/crm/activity-plans/${plan.data.id}`, { ...A(), body: { isActive: true, templates: plan.data.templates.map(({ id, activityTypeName, responsibleUserName, ...rest }) => rest) } });
    ok(restore, 'restore templates');
    assert.equal(restore.data.templates.length, 3);
    assert.equal((await api('PUT', `/crm/activity-plans/${plan.data.id}`, { ...A(), body: { templates: [{ activityTypeId: jktType.id }] } })).status, 400);
    assert.equal(await prisma.crmActivityPlanTemplate.count({ where: { planId: plan.data.id } }), 3, 'a rejected update changes nothing');

    // A type used by a plan cannot be deleted (409), only archived
    const delType = await api('DELETE', `/activities/types/${ctx.typeCall.id}`, A());
    assert.equal(delType.status, 409, `deleting a type used by a plan: ${JSON.stringify(delType.data)}`);
  });

  await t.test('12. launch plan: due dates, assignees, chatter, audit', async () => {
    const launch = (kind, id, body, token = ctx.admin) => api('POST', `/crm/${kind}/${id}/launch-plan`, { token, body });
    const r = await launch('opportunities', ctx.oppA.id, { planId: ctx.plan.id, date: '2026-01-31' });
    ok(r, 'launch');
    assert.equal(r.data.length, 3);
    // 1: plan date + 2 days; 2: previous activity + 1 week; 3: plan date + 1 calendar month (31 Jan -> 28 Feb)
    assert.deepEqual(r.data.map((a) => a.dueDate), ['2026-02-02', '2026-02-09', '2026-02-28']);
    assert.deepEqual(r.data.map((a) => a.summary), ['First call', 'Follow-up mail', 'Default call summary']);
    assert.deepEqual(r.data.map((a) => a.assignedToId), [ctx.adminId, ctx.adminId, ctx.noPermUser]);
    assert.equal(r.data[1].note, 'Check the offer');
    assert.equal(r.data[0].documentType, 'CRM_RECORD');
    assert.equal(r.data[0].documentId, ctx.oppA.id);
    assert.equal(r.data[0].status, 'PLANNED');
    assert.equal(r.data[0].urgency, 'OVERDUE');
    const stored = await prisma.recordActivity.count({ where: { documentId: ctx.oppA.id, summary: { in: ['First call', 'Follow-up mail', 'Default call summary'] } } });
    assert.equal(stored, 3);
    const chatter = await prisma.chatterMessage.count({ where: { documentId: ctx.oppA.id, body: { contains: `plan "QA Plan ${TAG}"` } } });
    assert.equal(chatter, 3);
    assert.equal(await prisma.auditLog.count({ where: { tenantId: ctx.tenantId, entityId: ctx.oppA.id, action: 'CRM_ACTIVITY_PLAN_LAUNCHED' } }), 1);

  });

  await t.test('13. launch plan: wrong record kind, missing owner, archived/empty plan, bad input, nothing half created', async () => {
    const launch = (kind, id, body, token = ctx.admin) => api('POST', `/crm/${kind}/${id}/launch-plan`, { token, body });
    const count = (id) => prisma.recordActivity.count({ where: { documentId: id } });

    // The lead has no salesperson: the SALESPERSON templates cannot be given to anyone, so nothing is created
    const noOwner = await launch('leads', ctx.lead1.id, { planId: ctx.plan.id });
    assert.equal(noOwner.status, 400, JSON.stringify(noOwner.data));
    assert.equal(await count(ctx.lead1.id), 0, 'no partial activities');
    await prisma.crmRecord.update({ where: { id: ctx.lead1.id }, data: { ownerId: ctx.adminId } });
    const todayRun = await launch('leads', ctx.lead1.id, { planId: ctx.plan.id });
    ok(todayRun, 'launch on a lead with a salesperson');
    assert.equal(todayRun.data[0].dueDate, day(2), 'default plan date is today');
    assert.equal(await count(ctx.lead1.id), 3);

    // Opportunity id on the lead route and the reverse
    assert.equal((await launch('leads', ctx.oppA.id, { planId: ctx.plan.id })).status, 404);
    assert.equal((await launch('opportunities', ctx.lead2.id, { planId: ctx.plan.id })).status, 404);

    assert.equal((await launch('opportunities', ctx.oppB.id, { planId: ctx.emptyPlan.id })).status, 400, 'a plan without activities');
    ok(await api('PUT', `/crm/activity-plans/${ctx.emptyPlan.id}`, { ...A(), body: { isActive: false } }), 'archive the empty plan');
    assert.equal((await launch('opportunities', ctx.oppB.id, { planId: ctx.emptyPlan.id })).status, 400, 'an archived plan');
    assert.equal((await launch('opportunities', ctx.oppB.id, { planId: '00000000-0000-4000-8000-000000000000' })).status, 404);

    // The responsible user of the last template left the company: the whole launch is refused and nothing is written
    await prisma.membership.update({ where: { id: ctx.noPermMembership }, data: { isActive: false } });
    const before = await count(ctx.oppB.id);
    const chatterBefore = await prisma.chatterMessage.count({ where: { documentId: ctx.oppB.id } });
    const refused = await launch('opportunities', ctx.oppB.id, { planId: ctx.plan.id, date: '2026-03-01' });
    assert.equal(refused.status, 400, JSON.stringify(refused.data));
    assert.equal(await count(ctx.oppB.id), before, 'the first two activities were rolled back / never created');
    assert.equal(await prisma.chatterMessage.count({ where: { documentId: ctx.oppB.id } }), chatterBefore);
    await prisma.membership.update({ where: { id: ctx.noPermMembership }, data: { isActive: true } });

    for (const body of [{}, { planId: 'x' }, { planId: ctx.plan.id, date: '2026-02-30' }, { planId: ctx.plan.id, date: 'tomorrow' }, { planId: ctx.plan.id, extra: 1 }]) {
      assert.equal((await launch('opportunities', ctx.oppB.id, body)).status, 400, `${JSON.stringify(body)} must be 400`);
    }
    assert.equal((await api('POST', '/crm/opportunities/not-a-uuid/launch-plan', { ...A(), body: { planId: ctx.plan.id } })).status, 400);
    // Another company cannot launch on this record, and cannot use this plan
    assert.equal((await launch('opportunities', ctx.oppB.id, { planId: ctx.plan.id }, ctx.adminJkt)).status, 404);

    // Plans can be deleted; launched activities stay
    const del = await api('DELETE', `/crm/activity-plans/${ctx.emptyPlan.id}`, A());
    ok(del, 'delete plan');
    assert.equal((await api('GET', `/crm/activity-plans/${ctx.emptyPlan.id}`, A())).status, 404);
    assert.equal(await count(ctx.oppA.id) >= 3, true);
  });

  await t.test('14. settings: defaults, validation, update, and what they change', async () => {
    const before = await prisma.crmSetting.findUnique({ where: { companyId: ctx.hq } });
    if (!before) ctx.hqSettingsCreated = true;
    const get = await api('GET', '/crm/settings', A());
    ok(get, 'get settings');
    if (!before) {
      assert.equal(get.data.scheduledAssignmentEnabled, true);
      assert.equal(get.data.assignmentWindowDays, 30);
      assert.equal(get.data.version, 0);
      assert.equal(get.data.updatedAt, null);
    }
    assert.equal(typeof get.data.schedulerIntervalMinutes, 'number');
    for (const body of [{ assignmentWindowDays: 0 }, { assignmentWindowDays: 366 }, { assignmentWindowDays: 1.5 }, { assignmentWindowDays: 'a' }, { scheduledAssignmentEnabled: 'yes' }, { schedulerIntervalMinutes: 5 }]) {
      assert.equal((await api('PUT', '/crm/settings', { ...A(), body })).status, 400, `${JSON.stringify(body)} must be 400`);
    }
    const put = await api('PUT', '/crm/settings', { ...A(), body: { scheduledAssignmentEnabled: false, assignmentWindowDays: 5 } });
    ok(put, 'update settings');
    assert.equal(put.data.scheduledAssignmentEnabled, false);
    assert.equal(put.data.assignmentWindowDays, 5);
    assert.ok(put.data.version >= 1);
    const again = await api('GET', '/crm/settings', A());
    assert.equal(again.data.assignmentWindowDays, 5);
    // Per company: JKT keeps its defaults
    const jkt = await api('GET', '/crm/settings', { token: ctx.adminJkt });
    ok(jkt, 'JKT settings');
    assert.equal(jkt.data.assignmentWindowDays, (await prisma.crmSetting.findUnique({ where: { companyId: ctx.jkt } }))?.assignmentWindowDays ?? 30);
    assert.equal(await prisma.auditLog.count({ where: { tenantId: ctx.tenantId, companyId: ctx.hq, action: 'CRM_SETTINGS_UPDATED' } }) >= 1, true);

    // assignmentWindowDays drives the monthly load of lead assignment: a member limited to 1 lead
    const team = await api('PATCH', `/sales-teams/${ctx.team}`, { ...A(), body: { assignmentEnabled: true, assignmentMax: 1, sequence: 0, assignmentDomain: JSON.stringify({ source: `QA${TAG}` }), memberIds: [ctx.noPermUser] } });
    ok(team, 'enable assignment on the QA team');
    await prisma.salesTeamMember.updateMany({ where: { teamId: ctx.team }, data: { assignmentMax: 1 } });
    const mkLead = async (n) => {
      const r = await api('POST', '/crm/leads', { ...A(), body: { title: `QA Assign ${n} ${TAG}`, source: `QA${TAG}` } });
      ok(r, 'lead');
      ctx.records.push(r.data.id);
      return r.data.id;
    };
    const l1 = await mkLead(1);
    const l2 = await mkLead(2);
    const run = async (id) => (await api('POST', '/crm/assignment/run', { ...A(), body: { leadIds: [id] } })).data;
    // With the window at 5 days: the first lead is assigned 10 days ago, so the member is free again
    await prisma.crmRecord.updateMany({ where: { teamId: ctx.team, autoAssigned: true }, data: { autoAssigned: false } });
    assert.equal((await run(l1)).totalAssigned, 1, 'first lead assigned');
    assert.equal((await run(l2)).totalAssigned, 0, 'the member is at the limit within the window');
    await prisma.crmRecord.update({ where: { id: l1 }, data: { assignedAt: new Date(Date.now() - 10 * 86_400_000) } });
    assert.equal((await run(l2)).totalAssigned, 1, 'window 5 days: a lead assigned 10 days ago no longer counts');
    // With a 30 day window the same history blocks the next lead
    ok(await api('PUT', '/crm/settings', { ...A(), body: { assignmentWindowDays: 30 } }), 'window 30');
    const l3 = await mkLead(3);
    assert.equal((await run(l3)).totalAssigned, 0, 'window 30 days: the 10 days old assignment still counts');

    // Leave the company as found
    ok(await api('PUT', '/crm/settings', { ...A(), body: { scheduledAssignmentEnabled: before?.scheduledAssignmentEnabled ?? true, assignmentWindowDays: before?.assignmentWindowDays ?? 30 } }), 'restore settings');
    await api('PATCH', `/sales-teams/${ctx.team}`, { ...A(), body: { assignmentEnabled: false } });
  });
});
