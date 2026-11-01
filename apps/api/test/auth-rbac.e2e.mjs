import test from 'node:test';
import assert from 'node:assert/strict';

const BASE_URL = process.env.API_URL || 'http://localhost:4000/api/v1';

test('Nusa ERP Core — Authentication & Authorization E2E Suite', async (t) => {
  let adminCookie = '';
  let staffCookie = '';
  let jktCompanyId = '';

  await t.test('1. Reject login with invalid password', async () => {
    const res = await fetch(`${BASE_URL}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'admin@nusa.erp', password: 'WrongPassword999!' }),
    });

    assert.equal(res.status, 401, 'Should return 401 Unauthorized');
    const data = await res.json();
    assert.match(data.message, /incorrect email or password/i);
  });

  await t.test('2. Reject protected /auth/me when unauthenticated', async () => {
    const res = await fetch(`${BASE_URL}/auth/me`);
    assert.equal(res.status, 401, 'Should return 401 Unauthorized');
  });

  await t.test('3. Admin login successfully and receive HttpOnly cookie', async () => {
    const res = await fetch(`${BASE_URL}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'admin@nusa.erp', password: 'Admin123!' }),
    });

    assert.equal(res.status, 200, 'Should return 200 OK');
    const rawCookie = res.headers.get('set-cookie');
    assert.ok(rawCookie, 'Should set cookie');
    assert.match(rawCookie, /nusa_session=/);
    assert.match(rawCookie, /HttpOnly/i);
    assert.match(rawCookie, /SameSite=Lax/i);

    adminCookie = rawCookie.split(';')[0];

    const data = await res.json();
    assert.equal(data.session.user.email, 'admin@nusa.erp');
    assert.ok(data.session.roles.includes('system-admin'), 'Should have system-admin role');
    assert.ok(data.session.companies.length >= 2, 'Admin should have access to multiple companies');

    const jkt = data.session.companies.find((c) => c.companyCode === 'JKT01');
    assert.ok(jkt, 'Should find JKT01 branch');
    jktCompanyId = jkt.companyId;
  });

  await t.test('4. Fetch /auth/me with valid session cookie', async () => {
    const res = await fetch(`${BASE_URL}/auth/me`, {
      headers: { Cookie: adminCookie },
    });

    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.user.email, 'admin@nusa.erp');
    assert.equal(data.activeCompany.code, 'HQ');
  });

  await t.test('5. Switch active company to authorized branch (JKT01)', async () => {
    const res = await fetch(`${BASE_URL}/auth/switch-company`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: adminCookie,
      },
      body: JSON.stringify({ companyId: jktCompanyId }),
    });

    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.session.activeCompany.id, jktCompanyId);
    assert.equal(data.session.activeCompany.code, 'JKT01');
  });

  await t.test('6. Reject switching to unauthorized/nonexistent company', async () => {
    const res = await fetch(`${BASE_URL}/auth/switch-company`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: adminCookie,
      },
      body: JSON.stringify({ companyId: 'a0000000-0000-4000-8000-000000000000' }),
    });

    assert.equal(res.status, 403, 'Should return 403 Forbidden');
    const data = await res.json();
    assert.match(data.message, /no permission or membership/i);
  });

  await t.test('7. Staff login has restricted permissions', async () => {
    const res = await fetch(`${BASE_URL}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'staff@nusa.erp', password: 'Staff123!' }),
    });

    assert.equal(res.status, 200);
    const rawCookie = res.headers.get('set-cookie');
    staffCookie = rawCookie.split(';')[0];

    const data = await res.json();
    assert.equal(data.session.user.email, 'staff@nusa.erp');
    assert.ok(data.session.roles.includes('employee'), 'Should have employee role');
    assert.equal(data.session.permissions.includes('companies.manage'), false, 'Staff must not have companies.manage');
    assert.equal(data.session.permissions.includes('users.manage'), false, 'Staff must not have users.manage');
  });

  await t.test('8. RBAC Denial: Staff cannot create company', async () => {
    const res = await fetch(`${BASE_URL}/companies`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: staffCookie,
      },
      body: JSON.stringify({
        code: 'HACK',
        name: 'Unauthorized Branch',
        currency: 'IDR',
        country: 'ID',
      }),
    });

    assert.equal(res.status, 403, 'Should be rejected with 403 Forbidden');
    const data = await res.json();
    assert.match(data.message, /lack the permission/i);
  });

  await t.test('9. RBAC Denial: Staff cannot create user', async () => {
    const res = await fetch(`${BASE_URL}/users`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: staffCookie,
      },
      body: JSON.stringify({
        email: 'attacker@nusa.erp',
        fullName: 'Attacker User',
        password: 'Password123!',
        companyIds: [jktCompanyId],
        roleCodes: ['employee'],
      }),
    });

    assert.equal(res.status, 403, 'Should be rejected with 403 Forbidden');
    const data = await res.json();
    assert.match(data.message, /lack the permission/i);
  });

  await t.test('10. RBAC Success: Admin can create user', async () => {
    const testEmail = `user.${Date.now()}@nusa.erp`;
    const res = await fetch(`${BASE_URL}/users`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: adminCookie,
      },
      body: JSON.stringify({
        email: testEmail,
        fullName: 'Pengguna Uji Otomatis',
        password: 'UserPass123!',
        companyIds: [jktCompanyId],
        roleCodes: ['employee'],
      }),
    });

    assert.equal(res.status, 201, 'Should return 201 Created');
    const data = await res.json();
    assert.equal(data.email, testEmail);
    assert.ok(data.memberships.length > 0, 'User should have assigned membership');
  });

  await t.test('11. Logout clears session in backend and invalidates cookie', async () => {
    const res = await fetch(`${BASE_URL}/auth/logout`, {
      method: 'POST',
      headers: { Cookie: adminCookie },
    });

    assert.equal(res.status, 200);

    // Subsequent access with the old cookie must now be rejected with 401
    const meRes = await fetch(`${BASE_URL}/auth/me`, {
      headers: { Cookie: adminCookie },
    });

    assert.equal(meRes.status, 401, 'Old session cookie must be invalid after logout');
  });
});
