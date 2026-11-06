import test from 'node:test';
import assert from 'node:assert/strict';
import { PrismaClient } from '@prisma/client';

const BASE_URL = process.env.API_URL || 'http://localhost:4000/api/v1';
const prisma = new PrismaClient();

test('Nusa ERP Core — Module Registry & Installation Engine E2E Suite', async (t) => {
  let adminCookie = '';

  // Reset test modules (purchase, crm, inventory) so suite is 100% idempotent and repeatable
  await prisma.moduleInstallation.deleteMany({
    where: { moduleId: { in: ['purchase', 'crm', 'inventory'] } },
  });

  t.after(async () => {
    // The suite starts from a clean slate and may uninstall these apps; put them back for the suites that run next
    const tenants = await prisma.tenant.findMany({ select: { id: true } });
    for (const { id: tenantId } of tenants) {
      for (const moduleId of ['inventory', 'purchase', 'crm']) {
        await prisma.moduleInstallation.upsert({
          where: { tenantId_moduleId: { tenantId, moduleId } },
          update: { status: 'INSTALLED' },
          create: { tenantId, moduleId, installedVersion: '1.0.0', status: 'INSTALLED' },
        });
      }
    }
    await prisma.$disconnect();
  });

  await t.test('1. Reject unauthenticated request to /modules', async () => {
    const res = await fetch(`${BASE_URL}/modules`);
    assert.equal(res.status, 401, 'Should return 401 Unauthorized');
  });

  await t.test('2. Admin authenticates and receives session cookie', async () => {
    const res = await fetch(`${BASE_URL}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'admin@nusa.erp', password: 'Admin123!' }),
    });

    assert.equal(res.status, 200, 'Should return 200 OK');
    const rawCookie = res.headers.get('set-cookie');
    assert.ok(rawCookie, 'Should set session cookie');
    adminCookie = rawCookie.split(';')[0];

    const data = await res.json();
    assert.ok(data.session.permissions.includes('modules.manage'), 'Admin must have modules.manage permission');
  });

  await t.test('3. Query module catalog returns bundled modules with statuses', async () => {
    const res = await fetch(`${BASE_URL}/modules`, {
      headers: { Cookie: adminCookie },
    });

    assert.equal(res.status, 200);
    const catalog = await res.json();
    assert.ok(Array.isArray(catalog), 'Catalog must be an array');
    assert.ok(catalog.length >= 6, 'Must contain all 6 bundled modules');

    const contacts = catalog.find((m) => m.id === 'contacts');
    const sales = catalog.find((m) => m.id === 'sales');
    const analytics = catalog.find((m) => m.id === 'analytics');

    assert.ok(contacts, 'Contacts module must exist in catalog');
    assert.ok(sales, 'Sales module must exist in catalog');
    assert.ok(analytics, 'Analytics module must exist in catalog');

    assert.equal(contacts.status, 'INSTALLED', 'Contacts should be installed');
    assert.equal(analytics.edition, 'enterprise', 'Analytics should have enterprise edition');
  });

  await t.test('4. Compute installation plan for Purchase module', async () => {
    const res = await fetch(`${BASE_URL}/modules/purchase/plan`, {
      method: 'POST',
      headers: { Cookie: adminCookie },
    });

    assert.equal(res.status, 200);
    const plan = await res.json();
    assert.equal(plan.moduleId, 'purchase');
    assert.ok(plan.dependenciesToInstall.includes('purchase'), 'Must plan purchase installation');
    assert.ok(plan.alreadyInstalledDependencies.includes('contacts'), 'Contacts is already installed');
    assert.equal(plan.canInstall, true);
  });

  await t.test('5. Reject Enterprise module installation for Community tenant (Entitlement)', async () => {
    const res = await fetch(`${BASE_URL}/modules/analytics/install`, {
      method: 'POST',
      headers: { Cookie: adminCookie },
    });

    assert.equal(res.status, 403, 'Must return 403 Forbidden for un-entitled edition');
    const data = await res.json();
    assert.match(data.message, /requires the Enterprise edition/i);
  });

  await t.test('6. Admin installs Purchase module successfully', async () => {
    const res = await fetch(`${BASE_URL}/modules/purchase/install`, {
      method: 'POST',
      headers: { Cookie: adminCookie },
    });

    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.success, true);
    assert.match(data.message, /(was|were) installed/i);
  });

  await t.test('7. Installation is idempotent (re-installing does not error or duplicate)', async () => {
    const res = await fetch(`${BASE_URL}/modules/purchase/install`, {
      method: 'POST',
      headers: { Cookie: adminCookie },
    });

    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.success, true);
    assert.match(data.message, /already installed/i);
  });

  await t.test('8. Reverse dependency protection: Reject disabling Contacts while Sales/Purchase active', async () => {
    const res = await fetch(`${BASE_URL}/modules/contacts/disable`, {
      method: 'POST',
      headers: { Cookie: adminCookie },
    });

    assert.equal(res.status, 400, 'Must return 400 Bad Request when reverse dependencies exist');
    const data = await res.json();
    assert.match(data.message, /active modules use it/i);
  });

  await t.test('9. Safely disable leaf module (Purchase)', async () => {
    const res = await fetch(`${BASE_URL}/modules/purchase/disable`, {
      method: 'POST',
      headers: { Cookie: adminCookie },
    });

    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.success, true);
    assert.match(data.message, /was disabled/i);

    // Verify status in catalog
    const catRes = await fetch(`${BASE_URL}/modules`, {
      headers: { Cookie: adminCookie },
    });
    const catalog = await catRes.json();
    const purchase = catalog.find((m) => m.id === 'purchase');
    assert.equal(purchase.status, 'DISABLED', 'Status must be DISABLED');
  });

  await t.test('10. Safely re-enable disabled module (Purchase)', async () => {
    const res = await fetch(`${BASE_URL}/modules/purchase/enable`, {
      method: 'POST',
      headers: { Cookie: adminCookie },
    });

    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.success, true);
    assert.match(data.message, /was enabled again/i);

    // Verify status in catalog
    const catRes = await fetch(`${BASE_URL}/modules`, {
      headers: { Cookie: adminCookie },
    });
    const catalog = await catRes.json();
    const purchase = catalog.find((m) => m.id === 'purchase');
    assert.equal(purchase.status, 'INSTALLED', 'Status must be INSTALLED');
  });

  await t.test('11. Dynamic navigation only includes installed active modules', async () => {
    const res = await fetch(`${BASE_URL}/modules/navigation`, {
      headers: { Cookie: adminCookie },
    });

    assert.equal(res.status, 200);
    const navItems = await res.json();
    assert.ok(Array.isArray(navItems), 'Navigation must be an array');

    // Should include Contacts, Sales, and Purchase items
    const hasContactsNav = navItems.some((n) => n.id.startsWith('contacts-'));
    const hasSalesNav = navItems.some((n) => n.id.startsWith('sales-'));
    const hasPurchaseNav = navItems.some((n) => n.id.startsWith('purchase-'));
    const hasAnalyticsNav = navItems.some((n) => n.id.startsWith('analytics-'));

    assert.ok(hasContactsNav, 'Active Contacts navigation must be present');
    assert.ok(hasSalesNav, 'Active Sales navigation must be present');
    assert.ok(hasPurchaseNav, 'Active Purchase navigation must be present');
    assert.equal(hasAnalyticsNav, false, 'Uninstalled Analytics navigation must NOT be present');
  });
});
