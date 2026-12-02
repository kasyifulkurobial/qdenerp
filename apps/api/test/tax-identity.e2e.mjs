// Phase 17.1 — Tax identity and company profile E2E suite.
//
// Runs against an API instance connected to an ISOLATED database:
//   DATABASE_URL=...nusa_erp_test PORT=4100 node dist/main.js
//   DATABASE_URL=...nusa_erp_test API_URL=http://127.0.0.1:4100/api/v1 node --test test/tax-identity.e2e.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { PrismaClient } from '@prisma/client';
import manifest from '@nusa-erp/core-manifest';

const { normalizeNpwp, normalizeNik, normalizeNitku, validateTaxIdentity, describeTaxId } = manifest;

const BASE_URL = process.env.API_URL || 'http://127.0.0.1:4100/api/v1';
if (!/_test\b|_test\?/.test(process.env.DATABASE_URL || '')) {
  throw new Error('tax-identity.e2e.mjs refuses to run: DATABASE_URL must point to an isolated *_test database.');
}

const prisma = new PrismaClient();
const TAG = Date.now().toString(36).slice(-5).toUpperCase();
// 1x1 PNG
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const PROFILE_FIELDS = ['legalName', 'npwp', 'nitku', 'isPkp', 'pkpSince', 'street', 'street2', 'city', 'province', 'postalCode', 'phone', 'email', 'website', 'receiptHeader', 'receiptFooter'];

async function api(method, path, { token, body, raw, type } = {}) {
  const res = await fetch(`${BASE_URL}${path}`, {
    method,
    headers: { 'Content-Type': type ?? 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: raw ?? (body ? JSON.stringify(body) : undefined),
  });
  const ct = res.headers.get('content-type') || '';
  const data = ct.includes('application/json') ? await res.json() : Buffer.from(await res.arrayBuffer());
  return { status: res.status, data, type: ct };
}
const ok = (r, msg) => assert.ok(r.status >= 200 && r.status < 300, `${msg}: HTTP ${r.status} ${JSON.stringify(r.data)}`);
const rejects = (r, pattern, msg) => {
  assert.equal(r.status, 400, `${msg}: expected 400, got ${r.status} ${JSON.stringify(r.data)}`);
  if (pattern) assert.match(JSON.stringify(r.data), pattern, msg);
};

async function login(email, password) {
  const r = await api('POST', '/auth/login', { body: { email, password } });
  ok(r, `login ${email}`);
  return r.data;
}

test('Shared tax identity rules (core-manifest)', () => {
  assert.deepEqual(normalizeNpwp('01.234.567.8-901.000'), { ok: true, value: '0012345678901000' }, '15-digit NPWP gets the leading 0');
  assert.deepEqual(normalizeNpwp('0012 3456 7890 1000'), { ok: true, value: '0012345678901000' });
  assert.equal(normalizeNpwp('12345').ok, false);
  assert.equal(normalizeNpwp('00123456789010AB').ok, false);
  assert.equal(normalizeNik('3171234567890001').ok, true);
  assert.equal(normalizeNik('317123456789000').ok, false);
  assert.equal(normalizeNitku('0012345678901000000000', '0012345678901000').ok, true);
  assert.equal(normalizeNitku('0099999999999999000000', '0012345678901000').ok, false, 'NITKU of another NPWP');
  assert.equal(normalizeNitku('00123456789010000000', '0012345678901000').ok, false, '20 digits');

  assert.equal(validateTaxIdentity({ taxIdNumber: '0012345678901000' }).ok, false, 'number without a type');
  assert.equal(validateTaxIdentity({ taxIdType: 'PASSPORT', taxIdNumber: 'B1234567', isPkp: true }).ok, false, 'PKP needs NPWP/NIK');
  assert.equal(validateTaxIdentity({ taxIdType: 'PASSPORT', taxIdNumber: 'B1234567', nitku: '0012345678901000000000' }).ok, false, 'NITKU needs NPWP/NIK');
  assert.deepEqual(validateTaxIdentity({ taxIdType: 'NPWP', taxIdNumber: '', nitku: '', isPkp: false }), {
    ok: true,
    value: { taxIdType: null, taxIdNumber: null, nitku: null, isPkp: false },
  }, 'empty strings clear the identity');
  assert.equal(describeTaxId('NIK', '3171234567890001'), 'NIK 3171234567890001');
});

test('Nusa ERP — Tax identity and company profile E2E (Phase 17.1)', async (t) => {
  const ctx = { contactIds: [], invoiceIds: [] };

  t.after(async () => {
    if (ctx.hq) {
      await prisma.company.update({ where: { id: ctx.hq }, data: ctx.originalProfile });
      await prisma.companyLogo.deleteMany({ where: { companyId: ctx.hq } });
      if (ctx.originalLogo) await prisma.companyLogo.create({ data: ctx.originalLogo });
    }
    if (ctx.invoiceIds.length) {
      const entryWhere = { invoiceId: { in: ctx.invoiceIds } };
      await prisma.journalEntryLine.deleteMany({ where: { entry: entryWhere } });
      await prisma.journalEntry.deleteMany({ where: entryWhere });
      await prisma.invoice.deleteMany({ where: { id: { in: ctx.invoiceIds } } });
    }
    if (ctx.contactIds.length) await prisma.contact.deleteMany({ where: { id: { in: ctx.contactIds } } });
    await prisma.$disconnect();
  });

  await t.test('setup: sessions and the HQ profile to restore afterwards', async () => {
    const admin = await login('admin@nusa.erp', 'Admin123!');
    ctx.admin = admin.token;
    ctx.hq = admin.session.activeCompany.id;
    ctx.jkt = admin.session.companies.find((c) => c.companyCode === 'JKT01')?.companyId;
    ctx.staff = (await login('staff@nusa.erp', 'Staff123!')).token;
    const hq = await prisma.company.findUniqueOrThrow({ where: { id: ctx.hq } });
    ctx.originalProfile = Object.fromEntries(PROFILE_FIELDS.map((k) => [k, hq[k]]));
    ctx.originalLogo = await prisma.companyLogo.findUnique({ where: { companyId: ctx.hq } });
    await prisma.companyLogo.deleteMany({ where: { companyId: ctx.hq } });
  });

  await t.test('company profile is readable by a member and by a company manager, not by staff of another company', async () => {
    const r = await api('GET', `/companies/${ctx.hq}`, { token: ctx.admin });
    ok(r, 'admin reads HQ');
    for (const k of [...PROFILE_FIELDS, 'logoUpdatedAt']) assert.ok(k in r.data, `profile has ${k}`);
    assert.equal(r.data.logoUpdatedAt, null);
    // staff works in JKT01 only: the profile (tax identity, address, logo) of HQ is not theirs to read, whatever read permission the role holds
    assert.equal((await api('GET', `/companies/${ctx.hq}`, { token: ctx.staff })).status, 404, 'staff of JKT01 cannot read HQ');
    if (ctx.jkt) ok(await api('GET', `/companies/${ctx.jkt}`, { token: ctx.staff }), 'staff reads its own company');
    const listed = await api('GET', '/companies', { token: ctx.staff });
    ok(listed, 'list');
    assert.ok(!listed.data.some((c) => c.id === ctx.hq), 'HQ is not in the list of staff');
    assert.ok(listed.data.some((c) => c.id === ctx.jkt), 'their own company is');
    assert.ok((await api('GET', '/companies', { token: ctx.admin })).data.some((c) => c.id === ctx.hq), 'the administrator sees HQ');
    assert.equal((await api('GET', '/companies/00000000-0000-4000-8000-000000000000', { token: ctx.admin })).status, 404, 'unknown company');
    assert.equal((await api('GET', `/companies/${ctx.hq}`)).status, 401);
  });

  await t.test('profile update validates and normalises the tax identity', async () => {
    const patch = (body, token = ctx.admin) => api('PATCH', `/companies/${ctx.hq}`, { token, body });
    rejects(await patch({ npwp: '12345' }), /NPWP/, 'short NPWP');
    rejects(await patch({ npwp: '', isPkp: true }), /PKP/, 'PKP without NPWP');
    rejects(await patch({ npwp: '01.234.567.8-901.000', nitku: '0099999999999999000000' }), /NITKU/, 'NITKU of another NPWP');
    rejects(await patch({ email: 'bukan-email' }), /email/i, 'invalid e-mail');
    rejects(await patch({ unknownField: 1 }), null, 'unknown fields are rejected');
    assert.equal((await patch({ city: 'X' }, ctx.staff)).status, 403, 'staff cannot edit the profile');

    const r = await patch({
      legalName: `PT Uji Pajak ${TAG}`,
      npwp: '01.234.567.8-901.000',
      nitku: '0012345678901000000000',
      isPkp: true,
      pkpSince: '2025-01-02',
      street: 'Jl. Uji No. 1',
      city: 'Jakarta Selatan',
      province: 'DKI Jakarta',
      postalCode: '12190',
      phone: '+62 21 1234-5678',
      email: 'Keuangan@Uji.Example',
      receiptFooter: 'Terima kasih',
    });
    ok(r, 'valid profile');
    assert.equal(r.data.npwp, '0012345678901000', 'stored as 16 digits');
    assert.equal(r.data.nitku, '0012345678901000000000');
    assert.equal(r.data.isPkp, true);
    assert.equal(r.data.pkpSince, '2025-01-02');
    assert.equal(r.data.email, 'keuangan@uji.example');

    // A partial update keeps the stored identity: clearing only the NITKU is fine, clearing the NPWP of a PKP is not
    ok(await patch({ nitku: '' }), 'clear NITKU');
    rejects(await patch({ npwp: '' }), /PKP/, 'PKP keeps its NPWP');
    ok(await patch({ nitku: '0012345678901000000000' }), 'restore NITKU');

    const audit = await prisma.auditLog.findFirst({ where: { entityId: ctx.hq, action: 'COMPANY_UPDATED' }, orderBy: { timestamp: 'desc' } });
    // Z13: the trail keeps what the identity was and what it became (it prints on every tax document), not only the field names
    assert.deepEqual(audit?.payload, { updatedFields: ['nitku'], before: { nitku: null }, after: { nitku: '0012345678901000000000' } }, 'audit records the old and the new value');
  });

  await t.test('logo accepts PNG/JPEG only', async () => {
    const put = (raw, type, token = ctx.admin) => api('PUT', `/companies/${ctx.hq}/logo`, { token, raw, type });
    rejects(await put(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'), 'image/png'), /PNG or JPEG/, 'SVG disguised as PNG');
    rejects(await put(Buffer.concat([PNG, Buffer.alloc(300 * 1024)]), 'image/png'), /256 KB/, 'oversized logo');
    // C: a PNG whose header claims a huge image, or whose data is corrupt, is refused before a PDF could decode it
    const bigHeader = Buffer.from(PNG); bigHeader.writeUInt32BE(60000, 16); bigHeader.writeUInt32BE(60000, 20);
    assert.equal((await put(bigHeader, 'image/png')).status, 400, 'oversized dimensions');
    const corrupt = Buffer.from(PNG); corrupt.fill(0xaa, 41, 45);
    assert.equal((await put(corrupt, 'image/png')).status, 400, 'corrupt image data');
    // the decoder of the PDF library rejects a filter byte above 4 and re-reads a second IHDR, in a callback nobody can catch
    const chunk = (type, body) => { const b = Buffer.alloc(12 + body.length); b.writeUInt32BE(body.length, 0); b.write(type, 4, 'latin1'); body.copy(b, 8); return b; };
    const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const ihdr = (w, h, colorType = 6, interlace = 0) => { const b = Buffer.alloc(13); b.writeUInt32BE(w, 0); b.writeUInt32BE(h, 4); b[8] = 8; b[9] = colorType; b[12] = interlace; return chunk('IHDR', b); };
    const { deflateSync } = await import('node:zlib');
    const png = (parts) => Buffer.concat([sig, ...parts, chunk('IEND', Buffer.alloc(0))]);
    const idat = (raw) => chunk('IDAT', deflateSync(Buffer.from(raw)));
    assert.equal((await put(png([ihdr(1, 1), idat([9, 0, 0, 0, 0])]), 'image/png')).status, 400, 'a filter byte above 4');
    assert.equal((await put(png([ihdr(1, 1), ihdr(30000, 30000), idat([0, 0, 0, 0, 0])]), 'image/png')).status, 400, 'a second IHDR');
    assert.equal((await put(png([ihdr(1, 1, 6, 1), idat([0, 0, 0, 0, 0])]), 'image/png')).status, 400, 'an interlaced image');
    assert.equal((await put(png([ihdr(1, 1), idat([0, 0, 0, 0, 0, 0, 0])]), 'image/png')).status, 400, 'more data than the header implies');
    assert.equal((await put(png([ihdr(1, 1), idat([0, 255, 0, 0, 255])]), 'image/png')).status, 200, 'a well-formed RGBA pixel is accepted');
    assert.equal((await put(PNG, 'image/png', ctx.staff)).status, 403, 'staff cannot upload');
    const r = await put(PNG, 'image/png');
    ok(r, 'PNG upload');
    assert.ok(r.data.logoUpdatedAt);

    const g = await api('GET', `/companies/${ctx.hq}/logo`, { token: ctx.admin });
    assert.equal(g.status, 200);
    assert.match(g.type, /image\/png/);
    assert.ok(Buffer.compare(g.data, PNG) === 0, 'same bytes back');
    assert.equal((await api('GET', `/companies/${ctx.hq}/logo`, { token: ctx.staff })).status, 404, 'the logo of another company is not readable');
    const profile = await api('GET', `/companies/${ctx.hq}`, { token: ctx.admin });
    assert.equal(profile.data.logoUpdatedAt, r.data.logoUpdatedAt);
  });

  await t.test('contacts carry a validated tax identity and are searchable by it', async () => {
    const create = (body) => api('POST', '/contacts', { token: ctx.admin, body: { type: 'COMPANY', isCustomer: true, ...body } });
    rejects(await create({ name: `Pajak Salah ${TAG}`, taxIdType: 'NIK', taxIdNumber: '123' }), /NIK/, 'short NIK');
    rejects(await create({ name: `Pajak Salah ${TAG}`, taxIdType: 'PASSPORT', taxIdNumber: 'B1234567', isPkp: true }), /PKP/, 'PKP with passport');
    rejects(await create({ name: `Pajak Salah ${TAG}`, taxIdType: 'BOGUS', taxIdNumber: '1' }), null, 'unknown type');

    const r = await create({ name: `Pelanggan PKP ${TAG}`, taxIdType: 'NPWP', taxIdNumber: '02.111.222.3-444.000', isPkp: true });
    ok(r, 'create PKP customer');
    ctx.contactIds.push(r.data.id);
    ctx.customer = r.data.id;
    assert.equal(r.data.taxIdNumber, '0021112223444000');
    assert.equal(r.data.isPkp, true);

    const found = await api('GET', `/contacts?search=${encodeURIComponent('02.111.222.3-444')}`, { token: ctx.admin });
    ok(found, 'search');
    assert.ok(found.data.data.some((c) => c.id === ctx.customer), 'found by formatted NPWP');
    const listed = found.data.data.find((c) => c.id === ctx.customer);
    assert.equal(listed.taxIdType, 'NPWP');

    // Partial update: NITKU checked against the stored NPWP
    rejects(await api('PATCH', `/contacts/${ctx.customer}`, { token: ctx.admin, body: { nitku: '0099999999999999000000' } }), /NITKU/, 'NITKU of another NPWP');
    const u = await api('PATCH', `/contacts/${ctx.customer}`, { token: ctx.admin, body: { nitku: '0021112223444000000001' } });
    ok(u, 'set NITKU');
    assert.equal(u.data.nitku, '0021112223444000000001');
  });

  await t.test('invoices freeze the partner tax identity at posting and print both identities', async () => {
    const inv = await api('POST', '/invoicing/invoices', {
      token: ctx.admin,
      body: { documentType: 'CUSTOMER_INVOICE', partnerId: ctx.customer, lines: [{ description: `Jasa ${TAG}`, quantity: 1, unitPrice: 100000 }] },
    });
    ok(inv, 'create invoice');
    ctx.invoiceIds.push(inv.data.id);
    assert.equal(inv.data.partnerTaxIdSnapshot, '0021112223444000');

    // The contact changes while the invoice is a draft: posting takes the identity as of posting
    ok(await api('PATCH', `/contacts/${ctx.customer}`, { token: ctx.admin, body: { taxIdNumber: '0031112223444000', nitku: '' } }), 'contact NPWP changed');
    const posted = await api('POST', `/invoicing/invoices/${inv.data.id}/post`, { token: ctx.admin, body: { version: inv.data.version } });
    ok(posted, 'post');
    assert.equal(posted.data.partnerTaxIdSnapshot, '0031112223444000', 'refreshed at posting');
    assert.equal(posted.data.partnerNitkuSnapshot, null);

    // After posting the document never follows the contact
    ok(await api('PATCH', `/contacts/${ctx.customer}`, { token: ctx.admin, body: { taxIdType: 'NIK', taxIdNumber: '3171234567890001' } }), 'contact changed again');
    const after = await api('GET', `/invoicing/invoices/${inv.data.id}`, { token: ctx.admin });
    assert.equal(after.data.partnerTaxIdTypeSnapshot, 'NPWP');
    assert.equal(after.data.partnerTaxIdSnapshot, '0031112223444000', 'frozen after posting');

    const pdf = await api('GET', `/invoicing/invoices/${inv.data.id}/pdf`, { token: ctx.admin });
    assert.equal(pdf.status, 200);
    assert.match(pdf.type, /application\/pdf/);
    assert.ok(pdf.data.subarray(0, 5).toString() === '%PDF-', 'renders with logo and identities');
  });

  await t.test('sales and purchase PDFs render from the profile (no invented address)', async () => {
    const so = await prisma.salesOrder.findFirst({ where: { companyId: ctx.hq }, select: { id: true } });
    if (so) {
      const r = await api('GET', `/sales/orders/${so.id}/pdf`, { token: ctx.admin });
      assert.equal(r.status, 200, 'sales PDF');
      assert.equal(r.data.subarray(0, 5).toString(), '%PDF-');
    }
    const po = await prisma.purchaseOrder.findFirst({ where: { companyId: ctx.hq }, select: { id: true } });
    if (po) {
      const r = await api('GET', `/purchase/orders/${po.id}/pdf?type=po`, { token: ctx.admin });
      assert.equal(r.status, 200, 'purchase PDF');
    }
    const { readFileSync } = await import('node:fs');
    for (const f of ['../src/modules/sales/sales.service.ts', '../src/modules/purchase/purchase.service.ts']) {
      const src = readFileSync(new URL(f, import.meta.url), 'utf8');
      assert.doesNotMatch(src, /Sudirman|nusa\.co\.id/, `${f} prints no hard-coded company data`);
    }
  });

  await t.test('POS receipt prints the seller profile (NPWP only for PKP)', async () => {
    const order = await prisma.posOrder.findFirst({ where: { companyId: ctx.hq, orderNumber: { not: null } }, select: { id: true } });
    if (!order) return t.diagnostic('no completed POS order in HQ; receipt check skipped');
    const r = await api('GET', `/pos/orders/${order.id}`, { token: ctx.admin });
    ok(r, 'POS order detail');
    assert.equal(r.data.receiptProfile.name, `PT Uji Pajak ${TAG}`, 'legal name');
    assert.equal(r.data.receiptProfile.npwp, '0012345678901000');
    assert.equal(r.data.receiptProfile.footer, 'Terima kasih');
    assert.match(r.data.receiptProfile.address, /Jl\. Uji No\. 1, Jakarta Selatan DKI Jakarta 12190/);
    const pdf = await api('GET', `/pos/orders/${order.id}/pdf`, { token: ctx.admin });
    assert.equal(pdf.status, 200, 'receipt PDF with logo');
    ok(await api('PATCH', `/companies/${ctx.hq}`, { token: ctx.admin, body: { isPkp: false } }), 'not PKP');
    const r2 = await api('GET', `/pos/orders/${order.id}`, { token: ctx.admin });
    assert.equal(r2.data.receiptProfile.npwp, null, 'NPWP hidden when not PKP');
  });

  await t.test('logo removal', async () => {
    ok(await api('DELETE', `/companies/${ctx.hq}/logo`, { token: ctx.admin }), 'remove');
    assert.equal((await api('GET', `/companies/${ctx.hq}/logo`, { token: ctx.admin })).status, 404);
    assert.ok(await prisma.auditLog.findFirst({ where: { entityId: ctx.hq, action: 'COMPANY_LOGO_REMOVED' } }));
  });
});
