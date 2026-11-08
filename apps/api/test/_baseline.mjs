// Prepares a EMPTY test database for the e2e suites: they assume what a used installation already has (a warehouse with its
// operation types, the operational accounts and journals), which the application only creates on first use.
//
//   Fresh start of the isolated test database (never the dev database):
//     DATABASE_URL=...nusa_erp_test pnpm --filter api exec prisma db push --force-reset --skip-generate
//     start the API against it (port 4100), then:
//     DATABASE_URL=...nusa_erp_test API_URL=http://127.0.0.1:4100/api/v1 node apps/api/test/_baseline.mjs
//     node --test apps/api/test/*.e2e.mjs
//
// Idempotent: on a database that already has them it changes nothing.
import { PrismaClient } from '@prisma/client';

const BASE_URL = process.env.API_URL || 'http://127.0.0.1:4100/api/v1';
if (!/_test\b|_test\?/.test(process.env.DATABASE_URL || '')) {
  throw new Error('_baseline.mjs refuses to run: DATABASE_URL must point to an isolated *_test database.');
}

async function api(method, path, { token, body } = {}) {
  const res = await fetch(`${BASE_URL}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const type = res.headers.get('content-type') || '';
  return { status: res.status, data: type.includes('application/json') ? await res.json() : await res.text() };
}

const prisma = new PrismaClient();
try {
  const login = (await api('POST', '/auth/login', { body: { email: 'admin@nusa.erp', password: 'Admin123!' } })).data;
  const token = login.token;
  const tenantId = login.session.tenant.id;
  for (const moduleId of ['products', 'inventory', 'purchase', 'sales', 'invoicing', 'accounting', 'pos']) {
    await prisma.moduleInstallation.upsert({
      where: { tenantId_moduleId: { tenantId, moduleId } },
      create: { tenantId, moduleId, status: 'INSTALLED', installedVersion: '1.0.0' },
      update: { status: 'INSTALLED' },
    });
  }

  // Operational accounts and journals (created on first use of the accounting screens)
  const accounts = await api('GET', '/accounting/accounts', { token });
  if (accounts.status >= 300) throw new Error(`accounting accounts: HTTP ${accounts.status} ${JSON.stringify(accounts.data)}`);

  // A default warehouse for the active company, with its locations and operation types
  const warehouses = await api('GET', '/inventory/warehouses', { token });
  if (warehouses.status >= 300) throw new Error(`warehouses: HTTP ${warehouses.status} ${JSON.stringify(warehouses.data)}`);
  const list = Array.isArray(warehouses.data) ? warehouses.data : (warehouses.data.items ?? []);
  if (!list.some((w) => w.isActive)) {
    const created = await api('POST', '/inventory/warehouses', { token, body: { name: 'Gudang Utama', code: 'WH' } });
    if (created.status >= 300) throw new Error(`create warehouse: HTTP ${created.status} ${JSON.stringify(created.data)}`);
    console.log('created the default warehouse');
  }
  // The operation types (receipts, deliveries, ...) of the company are created when they are first listed
  const types = await api('GET', '/inventory/operation-types', { token });
  if (types.status >= 300) throw new Error(`operation types: HTTP ${types.status} ${JSON.stringify(types.data)}`);
  console.log('baseline ready');
} finally {
  await prisma.$disconnect();
}
