import test from 'node:test';
import assert from 'node:assert/strict';
import { PrismaClient } from '@prisma/client';

const BASE_URL = process.env.API_URL || 'http://localhost:4000/api/v1';
const prisma = new PrismaClient();

test('Nusa ERP Core — Contacts Management E2E Suite', async (t) => {
  let adminToken = '';
  let staffToken = '';
  let adminHeaders = {};
  let staffHeaders = {};
  let hqCompanyId = '';
  let jktCompanyId = '';
  let createdPersonId = '';
  let createdCompanyId = '';

  t.after(async () => {
    // Clean up created test contacts to remain 100% idempotent
    try {
      if (createdPersonId) {
        await prisma.contact.deleteMany({ where: { id: createdPersonId } });
      }
      if (createdCompanyId) {
        await prisma.contact.deleteMany({ where: { id: createdCompanyId } });
      }
    } catch {}
    await prisma.$disconnect();
  });

  await t.test('1. Reject unauthenticated request to /contacts', async () => {
    const res = await fetch(`${BASE_URL}/contacts`);
    assert.equal(res.status, 401, 'Unauthenticated request must return 401');
  });

  await t.test('2. Admin authenticates and verifies contact permissions', async () => {
    const res = await fetch(`${BASE_URL}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'admin@nusa.erp', password: 'Admin123!' }),
    });

    assert.equal(res.status, 200, 'Admin login should succeed');
    const data = await res.json();
    adminToken = data.token;
    assert.ok(adminToken, 'Admin token must be returned');

    adminHeaders = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminToken}`,
      Cookie: `nusa_session=${adminToken}`,
    };

    hqCompanyId = data.session.activeCompany.id;
    const jkt = data.session.companies.find((c) => c.companyCode === 'JKT01');
    if (jkt) {
      jktCompanyId = jkt.companyId;
    } else {
      // Fallback query from prisma if not in session membership
      const comp = await prisma.company.findFirst({ where: { code: 'JKT01' } });
      if (comp) jktCompanyId = comp.id;
    }

    assert.ok(data.session.permissions.includes('contacts.read'), 'Must have contacts.read');
    assert.ok(data.session.permissions.includes('contacts.create'), 'Must have contacts.create');
    assert.ok(data.session.permissions.includes('contacts.update'), 'Must have contacts.update');
    assert.ok(data.session.permissions.includes('contacts.archive'), 'Must have contacts.archive');
  });

  await t.test('3. Staff authenticates without contacts.archive permission', async () => {
    const res = await fetch(`${BASE_URL}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'staff@nusa.erp', password: 'Staff123!' }),
    });

    assert.equal(res.status, 200, 'Staff login should succeed');
    const data = await res.json();
    staffToken = data.token;
    assert.ok(staffToken, 'Staff token must be returned');

    staffHeaders = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${staffToken}`,
      Cookie: `nusa_session=${staffToken}`,
    };

    assert.ok(data.session.permissions.includes('contacts.read'), 'Staff should have contacts.read');
    assert.ok(data.session.permissions.includes('contacts.create'), 'Staff should have contacts.create');
    assert.ok(!data.session.permissions.includes('contacts.archive'), 'Staff must NOT have contacts.archive');
  });

  await t.test('4. List contacts with pagination and default sort', async () => {
    const res = await fetch(`${BASE_URL}/contacts?page=1&limit=10`, {
      headers: adminHeaders,
    });

    assert.equal(res.status, 200);
    const body = await res.json();
    assert.ok(Array.isArray(body.data), 'Data should be an array');
    assert.ok(body.total >= 5, 'Should contain at least 5 seeded contacts');
    assert.equal(body.page, 1);
    assert.equal(body.limit, 10);
  });

  await t.test('5. Filter contacts by customer classification', async () => {
    const res = await fetch(`${BASE_URL}/contacts?isCustomer=true`, {
      headers: adminHeaders,
    });

    assert.equal(res.status, 200);
    const body = await res.json();
    assert.ok(body.data.length > 0);
    for (const item of body.data) {
      assert.equal(item.isCustomer, true, 'All returned records must be customers');
    }
  });

  await t.test('6. Filter contacts by vendor classification', async () => {
    const res = await fetch(`${BASE_URL}/contacts?isVendor=true`, {
      headers: adminHeaders,
    });

    assert.equal(res.status, 200);
    const body = await res.json();
    assert.ok(body.data.length > 0);
    for (const item of body.data) {
      assert.equal(item.isVendor, true, 'All returned records must be vendors');
    }
  });

  await t.test('7. Search contacts by keyword', async () => {
    const res = await fetch(`${BASE_URL}/contacts?search=Maju`, {
      headers: adminHeaders,
    });

    assert.equal(res.status, 200);
    const body = await res.json();
    assert.ok(body.data.length >= 1, 'Search for Maju should return results');
    const matched = body.data.some((c) => c.name.includes('Maju') || c.parentContactName?.includes('Maju'));
    assert.ok(matched, 'At least one contact or parent matches keyword');
  });

  await t.test('8. Create a new Company contact with primary address', async () => {
    const payload = {
      type: 'COMPANY',
      name: 'PT Mitra Sukses Abadi',
      email: 'kontak@mitrasukses.id',
      phone: '+62 21 789-0123',
      website: 'https://mitrasukses.id',
      isCustomer: true,
      isVendor: true,
      notes: 'Mitra gabungan distribusi dan manufaktur',
      address: {
        label: 'Pabrik & Gudang',
        street: 'Kawasan Industri GIIC Blok C-12',
        city: 'Bekasi',
        province: 'Jawa Barat',
        postalCode: '17530',
        countryCode: 'ID',
        isPrimary: true,
      },
    };

    const res = await fetch(`${BASE_URL}/contacts`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify(payload),
    });

    assert.equal(res.status, 201, 'Should return 201 Created');
    const body = await res.json();
    assert.ok(body.id, 'Should generate contact UUID');
    assert.equal(body.name, payload.name);
    assert.equal(body.type, 'COMPANY');
    assert.equal(body.isCustomer, true);
    assert.equal(body.isVendor, true);
    assert.equal(body.addresses?.length, 1);
    assert.equal(body.addresses[0].city, 'Bekasi');
    createdCompanyId = body.id;
  });

  await t.test('9. Create a Person contact linked to Company parent', async () => {
    assert.ok(createdCompanyId, 'Parent company ID must exist');

    const payload = {
      type: 'PERSON',
      name: 'Bambang Irawan',
      email: 'bambang.irawan@mitrasukses.id',
      mobile: '+62 811-2233-4455',
      parentContactId: createdCompanyId,
      isCustomer: true,
      isVendor: false,
      notes: 'Direktur Operasional',
      address: {
        label: 'Kantor',
        street: 'Kawasan Industri GIIC Blok C-12',
        city: 'Bekasi',
        province: 'Jawa Barat',
        postalCode: '17530',
        countryCode: 'ID',
        isPrimary: true,
      },
    };

    const res = await fetch(`${BASE_URL}/contacts`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify(payload),
    });

    assert.equal(res.status, 201, 'Should return 201 Created');
    const body = await res.json();
    assert.ok(body.id);
    assert.equal(body.name, payload.name);
    assert.equal(body.parentContactId, createdCompanyId);
    createdPersonId = body.id;
  });

  await t.test('10. Parent contact cycle prevention (A -> B -> A returns 400)', async () => {
    assert.ok(createdCompanyId && createdPersonId);

    // Attempt to set createdCompanyId's parent to createdPersonId
    const res = await fetch(`${BASE_URL}/contacts/${createdCompanyId}`, {
      method: 'PATCH',
      headers: adminHeaders,
      body: JSON.stringify({ parentContactId: createdPersonId }),
    });

    assert.equal(res.status, 400, 'Circular parent relationship must be rejected with 400 Bad Request');
    const body = await res.json();
    assert.ok(body.message.includes('Circular') || body.message.includes('parent'));
  });

  await t.test('11. Validation error: Missing name returns 400', async () => {
    const res = await fetch(`${BASE_URL}/contacts`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({ type: 'PERSON', name: '' }),
    });

    assert.equal(res.status, 400, 'Empty name must be rejected');
  });

  await t.test('12. Validation error: Invalid email format returns 400', async () => {
    const res = await fetch(`${BASE_URL}/contacts`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({ type: 'PERSON', name: 'Test Invalid', email: 'invalid-email-address' }),
    });

    assert.equal(res.status, 400, 'Invalid email format must be rejected');
  });

  await t.test('13. Update contact fields (name, phone, notes)', async () => {
    assert.ok(createdPersonId);

    const res = await fetch(`${BASE_URL}/contacts/${createdPersonId}`, {
      method: 'PATCH',
      headers: adminHeaders,
      body: JSON.stringify({
        name: 'Bambang Irawan S.T.',
        phone: '+62 21 789-0124',
        notes: 'Direktur Operasional & Teknik',
      }),
    });

    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.name, 'Bambang Irawan S.T.');
    assert.equal(body.phone, '+62 21 789-0124');
    assert.equal(body.notes, 'Direktur Operasional & Teknik');
  });

  await t.test('14. Staff is rejected from archiving contact (403 Forbidden)', async () => {
    assert.ok(createdPersonId);

    const res = await fetch(`${BASE_URL}/contacts/${createdPersonId}/archive`, {
      method: 'POST',
      headers: staffHeaders,
    });

    assert.equal(res.status, 403, 'Staff without contacts.archive must be denied with 403');
  });

  await t.test('15. Admin archives contact and confirms isActive is false', async () => {
    assert.ok(createdPersonId);

    const res = await fetch(`${BASE_URL}/contacts/${createdPersonId}/archive`, {
      method: 'POST',
      headers: adminHeaders,
    });

    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.isActive, false, 'Contact should be inactive');

    // Confirm it is excluded from default active list
    const listRes = await fetch(`${BASE_URL}/contacts?search=Bambang`, {
      headers: adminHeaders,
    });
    const listBody = await listRes.json();
    const foundInActive = listBody.data.some((c) => c.id === createdPersonId);
    assert.equal(foundInActive, false, 'Archived contact must not appear in active search');
  });

  await t.test('16. Admin restores contact and confirms isActive is true', async () => {
    assert.ok(createdPersonId);

    const res = await fetch(`${BASE_URL}/contacts/${createdPersonId}/restore`, {
      method: 'POST',
      headers: adminHeaders,
    });

    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.isActive, true, 'Contact should be active again');
  });

  await t.test('17. Multi-Company Isolation: Contacts from HQ are not visible in JKT01', async () => {
    assert.ok(jktCompanyId, 'JKT01 company must exist');

    // Switch admin session to JKT01 branch company
    const switchRes = await fetch(`${BASE_URL}/auth/switch-company`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({ companyId: jktCompanyId }),
    });
    assert.equal(switchRes.status, 200, 'Switch company should succeed');

    // Query contacts in JKT01
    const res = await fetch(`${BASE_URL}/contacts`, {
      headers: adminHeaders,
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.total, 0, 'JKT01 branch should have 0 contacts initially');

    // Attempt to access HQ contact detail while active in JKT01
    const detailRes = await fetch(`${BASE_URL}/contacts/${createdCompanyId}`, {
      headers: adminHeaders,
    });
    assert.equal(detailRes.status, 404, 'Accessing HQ contact from JKT01 company context must return 404');

    // Switch back to HQ
    await fetch(`${BASE_URL}/auth/switch-company`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({ companyId: hqCompanyId }),
    });
  });

  await t.test('18. Module disabled guard: Disabling contacts blocks API access', async () => {
    // 1. Disable all active dependent modules first (sales, crm, purchase, invoicing)
    for (const dep of ['pos', 'accounting', 'sales', 'crm', 'purchase', 'invoicing']) {
      await fetch(`${BASE_URL}/modules/${dep}/disable`, {
        method: 'POST',
        headers: adminHeaders,
      });
    }

    // 2. Disable contacts module
    const disableContactsRes = await fetch(`${BASE_URL}/modules/contacts/disable`, {
      method: 'POST',
      headers: adminHeaders,
    });
    assert.equal(disableContactsRes.status, 200, 'Disable contacts should succeed when all dependents are disabled');

    // 3. Attempt to access /contacts while disabled
    const blockedRes = await fetch(`${BASE_URL}/contacts`, {
      headers: adminHeaders,
    });
    assert.ok(
      blockedRes.status === 400 || blockedRes.status === 403,
      `Accessing contacts when disabled must be blocked (got ${blockedRes.status})`
    );

    // 4. Re-enable contacts module first
    const enableContactsRes = await fetch(`${BASE_URL}/modules/contacts/enable`, {
      method: 'POST',
      headers: adminHeaders,
    });
    assert.equal(enableContactsRes.status, 200, 'Re-enabling contacts must succeed');

    // 5. Re-enable dependent modules
    for (const dep of ['invoicing', 'purchase', 'crm', 'sales', 'accounting', 'pos']) {
      await fetch(`${BASE_URL}/modules/${dep}/enable`, {
        method: 'POST',
        headers: adminHeaders,
      });
    }

    // 6. Confirm access restored
    const restoredRes = await fetch(`${BASE_URL}/contacts`, {
      headers: adminHeaders,
    });
    assert.equal(restoredRes.status, 200, 'Access restored after re-enabling');
  });
});
