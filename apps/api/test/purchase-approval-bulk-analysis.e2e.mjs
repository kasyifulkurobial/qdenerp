// Phase 18.7 — Purchase approval (two-step), mass actions and purchase analysis E2E suite
// Run against an isolated API: API_URL=http://127.0.0.1:4100/api/v1 node --test apps/api/test/purchase-approval-bulk-analysis.e2e.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { PrismaClient } from '@prisma/client';

const BASE_URL = process.env.API_URL || 'http://127.0.0.1:4000/api/v1';
const prisma = new PrismaClient();

test('Phase 18.7 — Purchase approval, mass actions and analysis', async (t) => {
  let adminHeaders = {};
  let staffHeaders = {};
  let tenantId = '';
  let companyId = '';
  let vendorId = '';
  let productId = '';
  let uomId = '';
  let staffRoleId = '';
  let createdMembershipId = '';
  const grantedRolePermissionIds = [];
  const orderIds = [];
  let previousSettings = null;

  const api = (headers, method, path, body) =>
    fetch(`${BASE_URL}${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined });

  const createRfq = async (unitPrice, quantity = 1) => {
    const res = await api(adminHeaders, 'POST', '/purchase/orders', {
      vendorId,
      lines: [{ productId, quantity, uomId, unitPrice }],
    });
    assert.strictEqual(res.status, 201, `create RFQ failed: ${await res.clone().text()}`);
    const o = await res.json();
    orderIds.push(o.id);
    return o;
  };

  t.after(async () => {
    try {
      for (const id of orderIds) {
        await prisma.stockMovement.deleteMany({ where: { operation: { purchaseOrderId: id } } });
        await prisma.stockOperationLine.deleteMany({ where: { operation: { purchaseOrderId: id } } });
        await prisma.stockOperation.deleteMany({ where: { purchaseOrderId: id } });
        await prisma.purchaseOrderLine.deleteMany({ where: { purchaseOrderId: id } });
        await prisma.purchaseOrder.deleteMany({ where: { id } });
      }
      if (createdMembershipId) {
        await prisma.membership.deleteMany({ where: { id: createdMembershipId } });
      }
      if (grantedRolePermissionIds.length) {
        await prisma.rolePermission.deleteMany({ where: { id: { in: grantedRolePermissionIds } } });
      }
      if (companyId) {
        if (previousSettings) {
          await prisma.purchaseSettings.update({
            where: { companyId },
            data: { doubleValidation: previousSettings.doubleValidation, doubleValidationAmount: previousSettings.doubleValidationAmount },
          });
        } else {
          await prisma.purchaseSettings.deleteMany({ where: { companyId } });
        }
      }
    } catch (e) {
      console.warn('Cleanup error:', e);
    }
    await prisma.$disconnect();
  });

  await t.test('1. Authenticate and prepare fixtures', async () => {
    const login = async (email, password) => {
      const r = await fetch(`${BASE_URL}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      assert.strictEqual(r.status, 200, `login ${email} failed`);
      return r.json();
    };
    const admin = await login('admin@nusa.erp', 'Admin123!');
    tenantId = admin.session.tenant.id;
    companyId = admin.session.activeCompany.id;
    adminHeaders = { Authorization: `Bearer ${admin.token}`, Cookie: `nusa_session=${admin.token}`, 'Content-Type': 'application/json' };
    const staff = await login('staff@nusa.erp', 'Staff123!');
    staffHeaders = { Authorization: `Bearer ${staff.token}`, Cookie: `nusa_session=${staff.token}`, 'Content-Type': 'application/json' };

    await prisma.moduleInstallation.upsert({
      where: { tenantId_moduleId: { tenantId, moduleId: 'purchase' } },
      update: { status: 'INSTALLED' },
      create: { tenantId, moduleId: 'purchase', installedVersion: '1.0.0', status: 'INSTALLED' },
    });

    let vendor = await prisma.contact.findFirst({ where: { tenantId, companyId, isVendor: true, isActive: true } });
    if (!vendor) {
      vendor = await prisma.contact.create({ data: { tenantId, companyId, name: 'Vendor Approval Test', type: 'COMPANY', isVendor: true } });
    }
    vendorId = vendor.id;
    const prod = await prisma.product.findFirst({ where: { tenantId, companyId, canBePurchased: true, isActive: true } });
    assert.ok(prod, 'a purchasable product must exist');
    productId = prod.id;
    uomId = prod.baseUomId;

    previousSettings = await prisma.purchaseSettings.findUnique({ where: { companyId } });
  });

  await t.test('2. Settings: default off, only purchase.manage can change', async () => {
    const get = await api(adminHeaders, 'GET', '/purchase/settings');
    assert.strictEqual(get.status, 200);

    const denied = await api(staffHeaders, 'PUT', '/purchase/settings', { doubleValidation: true, doubleValidationAmount: 1000 });
    assert.ok([401, 403].includes(denied.status), `staff must not change settings, got ${denied.status}`);

    const bad = await api(adminHeaders, 'PUT', '/purchase/settings', { doubleValidation: true, doubleValidationAmount: -5 });
    assert.strictEqual(bad.status, 400);

    const ok = await api(adminHeaders, 'PUT', '/purchase/settings', { doubleValidation: true, doubleValidationAmount: 1000000 });
    assert.strictEqual(ok.status, 200);
    const saved = await ok.json();
    assert.strictEqual(saved.doubleValidation, true);
    assert.strictEqual(Number(saved.doubleValidationAmount), 1000000);
  });

  await t.test('3. Approver (admin) confirms a large order directly and the approval is recorded', async () => {
    const big = await createRfq(5000000);
    const res = await api(adminHeaders, 'POST', `/purchase/orders/${big.id}/confirm`);
    assert.strictEqual(res.status, 201);
    const o = await res.json();
    assert.strictEqual(o.status, 'CONFIRMED');
    assert.ok(o.approvedAt, 'approval timestamp stored');
  });

  await t.test('4. Non-approver confirming a large order sends it to TO_APPROVE; small orders confirm directly', async () => {
    // staff gets purchase.read/create/confirm (but not approve) for this test only
    const membership = await prisma.user.findUnique({
      where: { tenantId_email: { tenantId, email: 'staff@nusa.erp' } },
      include: { memberships: { include: { roles: true } } },
    });
    const roleIds = membership.memberships.flatMap((m) => m.roles.map((r) => r.roleId));
    assert.ok(roleIds.length, 'staff has a role');
    staffRoleId = roleIds[0];
    for (const code of ['purchase.read', 'purchase.create', 'purchase.confirm', 'purchase.cancel']) {
      const perm = await prisma.permission.findUnique({ where: { tenantId_code: { tenantId, code } } });
      assert.ok(perm, `permission ${code} is registered`);
      const existing = await prisma.rolePermission.findUnique({ where: { roleId_permissionId: { roleId: staffRoleId, permissionId: perm.id } } });
      if (!existing) {
        const created = await prisma.rolePermission.create({ data: { roleId: staffRoleId, permissionId: perm.id } });
        grantedRolePermissionIds.push(created.id);
      }
    }
    // staff only belongs to JKT01: give it a temporary HQ membership with the same role
    const staffUser = membership;
    let hqMembership = await prisma.membership.findUnique({ where: { userId_companyId: { userId: staffUser.id, companyId } } });
    if (!hqMembership) {
      hqMembership = await prisma.membership.create({
        data: { tenantId, userId: staffUser.id, companyId, isDefault: false, roles: { create: { roleId: staffRoleId } } },
      });
      createdMembershipId = hqMembership.id;
    }
    // re-login so the session carries the new permissions
    const r = await fetch(`${BASE_URL}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'staff@nusa.erp', password: 'Staff123!' }),
    });
    const staff = await r.json();
    staffHeaders = { Authorization: `Bearer ${staff.token}`, Cookie: `nusa_session=${staff.token}`, 'Content-Type': 'application/json' };
    const sw = await api(staffHeaders, 'POST', '/auth/switch-company', { companyId });
    assert.strictEqual(sw.status, 200, await sw.clone().text());

    const big = await createRfq(5000000);
    const res = await api(staffHeaders, 'POST', `/purchase/orders/${big.id}/confirm`);
    assert.strictEqual(res.status, 201, await res.clone().text());
    const waiting = await res.json();
    assert.strictEqual(waiting.status, 'TO_APPROVE');
    assert.ok(waiting.approvalRequestedAt);

    // not an approver: approve is forbidden
    const forbid = await api(staffHeaders, 'POST', `/purchase/orders/${big.id}/approve`);
    assert.strictEqual(forbid.status, 403);

    // an order waiting for approval shows in the RFQ list
    const rfqList = await (await api(adminHeaders, 'GET', '/purchase/orders?isRfq=true&limit=100')).json();
    assert.ok(rfqList.items.some((x) => x.id === big.id && x.status === 'TO_APPROVE'));

    // admin approves
    const approve = await api(adminHeaders, 'POST', `/purchase/orders/${big.id}/approve`);
    assert.strictEqual(approve.status, 201);
    const done = await approve.json();
    assert.strictEqual(done.status, 'CONFIRMED');
    assert.ok(done.approvedAt && done.approvedById);

    // approving again is rejected
    const again = await api(adminHeaders, 'POST', `/purchase/orders/${big.id}/approve`);
    assert.strictEqual(again.status, 400);

    // below the threshold: confirmed without approval
    const small = await createRfq(100000);
    const smallRes = await api(staffHeaders, 'POST', `/purchase/orders/${small.id}/confirm`);
    assert.strictEqual((await smallRes.json()).status, 'CONFIRMED');
  });

  await t.test('5. A TO_APPROVE order can be cancelled', async () => {
    const big = await createRfq(5000000);
    await api(staffHeaders, 'POST', `/purchase/orders/${big.id}/confirm`);
    const res = await api(adminHeaders, 'POST', `/purchase/orders/${big.id}/cancel`, { reason: 'Price too high' });
    assert.strictEqual(res.status, 201);
    assert.strictEqual((await res.json()).status, 'CANCELLED');
  });

  await t.test('6. Mass actions: per-order results, permission and validation', async () => {
    const a = await createRfq(200000);
    const b = await createRfq(300000);

    const unknown = await api(adminHeaders, 'POST', '/purchase/orders-bulk/explode', { ids: [a.id] });
    assert.strictEqual(unknown.status, 400);

    const empty = await api(adminHeaders, 'POST', '/purchase/orders-bulk/send', { ids: [] });
    assert.strictEqual(empty.status, 400);

    const noReason = await api(adminHeaders, 'POST', '/purchase/orders-bulk/cancel', { ids: [a.id] });
    assert.strictEqual(noReason.status, 400);

    const staffApprove = await api(staffHeaders, 'POST', '/purchase/orders-bulk/approve', { ids: [a.id] });
    assert.strictEqual(staffApprove.status, 403);

    const sent = await (await api(adminHeaders, 'POST', '/purchase/orders-bulk/send', { ids: [a.id, b.id] })).json();
    assert.strictEqual(sent.succeeded.length, 2);
    assert.ok(sent.succeeded.every((x) => x.status === 'RFQ_SENT'));

    // one valid, one unknown id, one repeated send: failures are reported per order, the valid one still goes through
    const ghost = '00000000-0000-0000-0000-000000000000';
    const confirm = await (await api(adminHeaders, 'POST', '/purchase/orders-bulk/confirm', { ids: [a.id, ghost, a.id] })).json();
    assert.strictEqual(confirm.succeeded.length, 1);
    assert.strictEqual(confirm.succeeded[0].status, 'CONFIRMED');
    assert.strictEqual(confirm.failed.length, 1);
    assert.strictEqual(confirm.failed[0].id, ghost);

    // sending an already confirmed order fails for that order only
    const mixed = await (await api(adminHeaders, 'POST', '/purchase/orders-bulk/send', { ids: [a.id, b.id] })).json();
    assert.strictEqual(mixed.failed.length, 2); // a is confirmed, b is already sent

    const cancel = await (await api(adminHeaders, 'POST', '/purchase/orders-bulk/cancel', { ids: [b.id], reason: 'Not needed' })).json();
    assert.strictEqual(cancel.succeeded[0].status, 'CANCELLED');
  });

  await t.test('7. Analysis: confirmed orders only, PPN excluded, grouped by vendor/product/buyer/month', async () => {
    const analysisOf = async (groupBy) => {
      const res = await api(adminHeaders, 'GET', `/purchase/reports/analysis?groupBy=${groupBy}`);
      assert.strictEqual(res.status, 200);
      return res.json();
    };

    const confirmedDb = await prisma.purchaseOrder.findMany({ where: { tenantId, companyId, status: 'CONFIRMED' } });
    const expectedUntaxed = confirmedDb.reduce((s, o) => s + Number(o.totalAmount) - Number(o.taxTotal) + Number(o.withholdingTaxTotal), 0);

    const byVendor = await analysisOf('vendor');
    assert.strictEqual(byVendor.totals.orderCount, confirmedDb.length);
    assert.ok(Math.abs(byVendor.totals.untaxedTotal - expectedUntaxed) < 0.5);
    assert.ok(Math.abs(byVendor.rows.reduce((s, r) => s + r.untaxedTotal, 0) - expectedUntaxed) < 0.5);

    for (const g of ['purchase', 'product', 'buyer']) {
      const r = await analysisOf(g);
      assert.strictEqual(r.groupBy, g);
      assert.ok(r.rows.length > 0, `${g} has rows`);
    }

    const future = await (await api(adminHeaders, 'GET', '/purchase/reports/analysis?groupBy=vendor&startDate=2999-01-01')).json();
    assert.strictEqual(future.totals.orderCount, 0);

    const denied = await api(staffHeaders, 'GET', '/purchase/reports/analysis?groupBy=vendor');
    assert.ok([200, 403].includes(denied.status));
  });

  await t.test('X2. A confirmation judged on an older total fails when the order was edited in between', async () => {
    const o = await createRfq(1000, 1);
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    // another transaction holds the order, edits it (which raises the version) and commits while the confirmation is waiting on it
    const editor = prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM mod_purchase_orders WHERE id = ${o.id} FOR UPDATE`;
      await sleep(1500);
      await tx.purchaseOrder.update({ where: { id: o.id }, data: { totalAmount: 50_000_000, version: { increment: 1 } } });
    }, { timeout: 20000 });
    await sleep(300);
    const res = await api(adminHeaders, 'POST', `/purchase/orders/${o.id}/confirm`);
    await editor;
    assert.strictEqual(res.status, 409, `the confirmation is refused (got ${res.status})`);
    const after = await prisma.purchaseOrder.findUniqueOrThrow({ where: { id: o.id } });
    assert.notStrictEqual(after.status, 'CONFIRMED', 'the order that was edited is not confirmed on the old judgement');
  });

  await t.test('Z11. The purchase module leaves an audit trail: settings (with the old value), vendor prices, confirmation, cancellation', async () => {
    const admin = await prisma.user.findFirstOrThrow({ where: { tenantId, email: 'admin@nusa.erp' } });
    const rows = (action, entityId) => prisma.auditLog.findMany({ where: { tenantId, action, ...(entityId ? { entityId } : {}) }, orderBy: { timestamp: 'desc' } });

    // the approval threshold: who changed it, from what to what
    const settingsBefore = await (await api(adminHeaders, 'GET', '/purchase/settings')).json();
    const put = await api(adminHeaders, 'PUT', '/purchase/settings', { doubleValidation: true, doubleValidationAmount: 7777777 });
    assert.ok(put.status === 200 || put.status === 201, `settings: ${put.status}`);
    const changed = (await rows('purchase.settings.updated'))[0];
    assert.ok(changed, 'the threshold change is recorded');
    assert.equal(changed.userId, admin.id);
    assert.match(String(changed.payload.after.doubleValidationAmount), /^7777777/);
    assert.ok(Number(changed.payload.before.doubleValidationAmount) !== 7777777, `the value it replaced is kept (${JSON.stringify(changed.payload)})`);
    void settingsBefore;

    // a vendor price: created, changed (old and new), deleted
    const created = await api(adminHeaders, 'POST', '/purchase/pricelists', { vendorId, productId, uomId, unitPrice: 1234, minQuantity: 1 });
    assert.ok(created.status === 200 || created.status === 201, `price create: ${created.status} ${await created.clone().text()}`);
    const price = await created.json();
    assert.equal((await rows('purchase.vendor_price.created', price.id)).length, 1);
    const upd = await api(adminHeaders, 'PUT', `/purchase/pricelists/${price.id}`, { unitPrice: 1500 });
    assert.ok(upd.status === 200 || upd.status === 201, `price update: ${upd.status}`);
    const updated = (await rows('purchase.vendor_price.updated', price.id))[0];
    assert.ok(updated, 'the price change is recorded');
    assert.match(String(updated.payload.before.unitPrice), /^1234/);
    assert.match(String(updated.payload.after.unitPrice), /^1500/);
    const del = await api(adminHeaders, 'DELETE', `/purchase/pricelists/${price.id}`);
    assert.ok(del.status === 200 || del.status === 204 || del.status === 201, `price delete: ${del.status}`);
    const deleted = (await rows('purchase.vendor_price.deleted', price.id))[0];
    assert.ok(deleted, 'the delete is recorded, with the price that went');
    assert.match(String(deleted.payload.unitPrice), /^1500/);

    // confirmation and cancellation of an order
    const small = await createRfq(100);
    const conf = await api(adminHeaders, 'POST', `/purchase/orders/${small.id}/confirm`);
    assert.ok(conf.status === 200 || conf.status === 201, `confirm: ${conf.status}`);
    const confirmed = (await rows('purchase.order.confirmed', small.id)).concat(await rows('purchase.order.approved', small.id))[0];
    assert.ok(confirmed, 'who confirmed the order is recorded');
    assert.equal(confirmed.userId, admin.id);
    const canc = await api(adminHeaders, 'POST', `/purchase/orders/${small.id}/cancel`, { reason: 'Uji jejak audit Z11' });
    assert.ok(canc.status === 200 || canc.status === 201, `cancel: ${canc.status}`);
    const cancelled = (await rows('purchase.order.cancelled', small.id))[0];
    assert.ok(cancelled, 'the cancellation is recorded');
    assert.equal(cancelled.payload.reason, 'Uji jejak audit Z11');
    assert.equal(cancelled.payload.from, 'CONFIRMED');
  });

}
);
