// Contacts and CRM fixes from the Odoo 19 parity audit: contact form bugs, CRM status integrity, forecast, stage integrity.
//
//   DATABASE_URL=...nusa_erp_test API_URL=http://127.0.0.1:4100/api/v1 node --test test/contacts-crm-parity.e2e.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { PrismaClient } from '@prisma/client';

const BASE_URL = process.env.API_URL || 'http://127.0.0.1:4100/api/v1';
if (!/_test\b|_test\?/.test(process.env.DATABASE_URL || '')) {
  throw new Error('contacts-crm-parity.e2e.mjs refuses to run: DATABASE_URL must point to an isolated *_test database.');
}

const prisma = new PrismaClient();
const TAG = Date.now().toString(36).slice(-5).toUpperCase();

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

test('Contacts and CRM parity fixes', async (t) => {
  const ctx = { contacts: [], records: [], stages: [], tags: [], orders: [], invoices: [] };
  const A = () => ({ token: ctx.admin });

  t.after(async () => {
    try {
      await prisma.invoiceLine.deleteMany({ where: { invoiceId: { in: ctx.invoices } } });
      await prisma.invoice.deleteMany({ where: { id: { in: ctx.invoices } } });
      // Confirming an order creates its delivery with lines, reservations and (valued stock) journal entries
      const ops = await prisma.stockOperation.findMany({ where: { salesOrderId: { in: ctx.orders } }, select: { id: true, journalEntryId: true } });
      const opIds = ops.map((o) => o.id);
      const entryIds = ops.map((o) => o.journalEntryId).filter(Boolean);
      await prisma.stockReservation.deleteMany({ where: { operationLine: { operationId: { in: opIds } } } });
      await prisma.stockValuationLayer.deleteMany({ where: { operationId: { in: opIds } } });
      await prisma.stockMovement.deleteMany({ where: { operationId: { in: opIds } } });
      await prisma.stockOperationLine.deleteMany({ where: { operationId: { in: opIds } } });
      await prisma.stockOperation.updateMany({ where: { id: { in: opIds } }, data: { journalEntryId: null, backorderOfId: null, chainedPredecessorId: null } });
      await prisma.stockOperation.deleteMany({ where: { id: { in: opIds } } });
      await prisma.journalEntryLine.deleteMany({ where: { entryId: { in: entryIds } } });
      await prisma.journalEntry.deleteMany({ where: { id: { in: entryIds } } });
      await prisma.salesOrderLine.deleteMany({ where: { salesOrderId: { in: ctx.orders } } });
      await prisma.salesOrder.deleteMany({ where: { id: { in: ctx.orders } } });
      if (ctx.product) await prisma.product.deleteMany({ where: { id: ctx.product } });
      await prisma.crmRecord.deleteMany({ where: { id: { in: ctx.records } } });
      await prisma.tag.deleteMany({ where: { id: { in: [...ctx.tags, ...(ctx.foreignTag ? [ctx.foreignTag] : [])] } } });
      await prisma.crmStage.deleteMany({ where: { id: { in: ctx.stages } } });
      await prisma.contactBankAccount.deleteMany({ where: { contactId: { in: ctx.contacts } } });
      await prisma.contactAddress.deleteMany({ where: { contactId: { in: ctx.contacts } } });
      await prisma.contact.deleteMany({ where: { id: { in: ctx.contacts } } });
    } catch (e) {
      console.warn('Cleanup error:', e);
    }
    await prisma.$disconnect();
  });

  await t.test('0. Setup', async () => {
    const login = (await api('POST', '/auth/login', { body: { email: 'admin@nusa.erp', password: 'Admin123!' } })).data;
    ctx.admin = login.token;
    ctx.staff = (await api('POST', '/auth/login', { body: { email: 'staff@nusa.erp', password: 'Staff123!' } })).data.token;
    ctx.tenantId = login.session.tenant.id;
    ctx.hq = login.session.activeCompany.id;
    for (const moduleId of ['contacts', 'crm']) {
      await prisma.moduleInstallation.upsert({
        where: { tenantId_moduleId: { tenantId: ctx.tenantId, moduleId } },
        create: { tenantId: ctx.tenantId, moduleId, status: 'INSTALLED', installedVersion: '1.0.0' },
        update: { status: 'INSTALLED' },
      });
    }
  });

  await t.test('1. A contact with only a street and a city can be saved', async () => {
    const created = await api('POST', '/contacts', { ...A(), body: { type: 'COMPANY', name: `PT Alamat Singkat ${TAG}`, isCustomer: true, address: { label: 'Kantor', street: 'Jl. Merdeka 1', city: 'Bandung' } } });
    ok(created, 'create with a short address');
    ctx.contacts.push(created.data.id);
    const addr = created.data.addresses?.[0] ?? created.data.address;
    assert.equal(addr.city, 'Bandung');
    assert.equal(addr.province ?? '', '');
    const updated = await api('PATCH', `/contacts/${created.data.id}`, { ...A(), body: { address: { label: 'Kantor', street: 'Jl. Merdeka 2', city: 'Bandung' } } });
    ok(updated, 'update with a short address');
    ctx.person = created.data.id;
  });

  await t.test('2. Clearing the email, phone, mobile, website and notes on an edit really clears them', async () => {
    const created = await api('POST', '/contacts', { ...A(), body: { type: 'PERSON', name: `Budi Hapus ${TAG}`, isCustomer: true, email: `hapus${TAG.toLowerCase()}@contoh.test`, phone: '0211234567', mobile: '0812345678', website: 'https://contoh.test', notes: 'catatan' } });
    ok(created, 'create');
    ctx.contacts.push(created.data.id);
    const cleared = await api('PATCH', `/contacts/${created.data.id}`, { ...A(), body: { email: null, phone: null, mobile: null, website: null, notes: null } });
    ok(cleared, 'clear the fields');
    const row = await prisma.contact.findUniqueOrThrow({ where: { id: created.data.id } });
    assert.deepEqual([row.email, row.phone, row.mobile, row.website, row.notes], [null, null, null, null, null]);
    // leaving a field out keeps it
    ok(await api('PATCH', `/contacts/${created.data.id}`, { ...A(), body: { phone: '0215550000' } }), 'set only the phone');
    ok(await api('PATCH', `/contacts/${created.data.id}`, { ...A(), body: { name: `Budi Hapus ${TAG}` } }), 'rename only');
    assert.equal((await prisma.contact.findUniqueOrThrow({ where: { id: created.data.id } })).phone, '0215550000');
  });

  await t.test('3. The same bank account twice on one contact is refused', async () => {
    const acc = (number) => ({ bankName: 'BCA', accountNumber: number, accountHolder: 'PT Ganda', isPrimary: false });
    const dup = await api('POST', '/contacts', { ...A(), body: { type: 'COMPANY', name: `PT Rekening Ganda ${TAG}`, isVendor: true, bankAccounts: [acc('123-456-7890'), acc('1234567890')] } });
    assert.equal(dup.status, 400, JSON.stringify(dup.data));
    assert.match(JSON.stringify(dup.data), /listed twice/);
    const fine = await api('POST', '/contacts', { ...A(), body: { type: 'COMPANY', name: `PT Rekening Dua ${TAG}`, isVendor: true, bankAccounts: [acc('111'), acc('222')] } });
    ok(fine, 'two different accounts');
    ctx.contacts.push(fine.data.id);
  });

  // ---- CRM ------------------------------------------------------------------------------------------------------------
  const opportunity = async (title, extra = {}) => {
    const r = await api('POST', '/crm/opportunities', { ...A(), body: { title: `${title} ${TAG}`, expectedRevenue: 1000000, probability: 50, ...extra } });
    ok(r, `opportunity ${title}`);
    ctx.records.push(r.data.id);
    return r.data;
  };
  const get = async (id) => (await api('GET', `/crm/opportunities/${id}`, A())).data;

  await t.test('4. The status of a lead or an opportunity is never written through an update', async () => {
    const o = await opportunity('Status langsung');
    const direct = await api('PATCH', `/crm/opportunities/${o.id}`, { ...A(), body: { status: 'WON' } });
    assert.equal(direct.status, 400, JSON.stringify(direct.data));
    assert.match(JSON.stringify(direct.data), /cannot be edited directly/);
    assert.equal((await get(o.id)).status, 'ACTIVE');
    assert.equal((await api('PATCH', `/crm/opportunities/${o.id}`, { ...A(), body: { status: 'ACTIVE', title: `Status langsung 2 ${TAG}` } })).status, 200, 'sending the current status along is harmless');
    const lead = await api('POST', '/crm/leads', { ...A(), body: { title: `Lead status ${TAG}` } });
    ok(lead, 'lead');
    ctx.records.push(lead.data.id);
    assert.equal((await api('PATCH', `/crm/leads/${lead.data.id}`, { ...A(), body: { status: 'LOST' } })).status, 400, 'a lead neither');
  });

  await t.test('5. Won, lost and reopen only apply to the states they are meant for', async () => {
    const o = await opportunity('Menang lalu kalah');
    ok(await api('POST', `/crm/opportunities/${o.id}/won`, A()), 'won');
    const won = await get(o.id);
    assert.deepEqual([won.status, won.probability], ['WON', 100]);
    assert.equal((await api('POST', `/crm/opportunities/${o.id}/won`, A())).status, 400, 'won twice');
    assert.equal((await api('POST', `/crm/opportunities/${o.id}/lost`, { ...A(), body: { lostReason: 'x' } })).status, 400, 'a won opportunity is not lost');
    assert.equal((await get(o.id)).status, 'WON');

    ok(await api('POST', `/crm/opportunities/${o.id}/reopen`, A()), 'reopen a won one');
    assert.equal((await api('POST', `/crm/opportunities/${o.id}/reopen`, A())).status, 400, 'already open');
    ok(await api('POST', `/crm/opportunities/${o.id}/lost`, { ...A(), body: { lostReason: 'Harga' } }), 'lost');
    assert.equal((await api('POST', `/crm/opportunities/${o.id}/won`, A())).status, 400, 'a lost opportunity cannot be won directly');

    // Restoring an archived opportunity gives it back as it was
    const p = await opportunity('Arsip pulih', { probability: 70 });
    ok(await api('POST', `/crm/opportunities/${p.id}/archive`, A()), 'archive');
    ok(await api('POST', `/crm/opportunities/${p.id}/reopen`, A()), 'restore');
    const back = await get(p.id);
    assert.deepEqual([back.status, back.probability], ['ACTIVE', 70], 'status back, probability kept');
  });

  await t.test('6. The forecast uses the probability of each opportunity, 0% included', async () => {
    const before = (await api('GET', '/crm/reports/forecast', A())).data;
    await opportunity('Forecast nol', { expectedRevenue: 4000000, probability: 0 });
    await opportunity('Forecast setengah', { expectedRevenue: 2000000, probability: 50 });
    const after = (await api('GET', '/crm/reports/forecast', A())).data;
    assert.equal(Number(after.kpis.totalPipelineRevenue) - Number(before.kpis.totalPipelineRevenue), 6000000);
    assert.equal(Number(after.kpis.weightedForecastRevenue) - Number(before.kpis.weightedForecastRevenue), 1000000, '0% of 4.000.000 + 50% of 2.000.000: the 0% one is not guessed from its stage');
  });

  await t.test('7. The default stage stays; a stage that still holds records cannot be deleted', async () => {
    const stages = (await api('GET', '/crm/stages', A())).data;
    const list = Array.isArray(stages) ? stages : stages.items;
    const def = list.find((s) => s.isDefault);
    assert.ok(def, 'there is a default stage');
    assert.equal((await api('PATCH', `/crm/stages/${def.id}`, { ...A(), body: { isActive: false } })).status, 400, 'the default stage cannot be deactivated');
    assert.equal((await api('PATCH', `/crm/stages/${def.id}`, { ...A(), body: { isDefault: false } })).status, 400, 'nor stop being the default');

    const made = await api('POST', '/crm/stages', { ...A(), body: { name: `Tahap Uji ${TAG}`, sequence: 95 } });
    ok(made, 'create a stage');
    ctx.stages.push(made.data.id);
    const o = await opportunity('Di tahap uji', { stageId: made.data.id });
    ok(await api('POST', `/crm/opportunities/${o.id}/archive`, A()), 'archive it: it no longer counts as an open opportunity');
    const del = await api('DELETE', `/crm/stages/${made.data.id}`, A());
    assert.equal(del.status, 400, 'an archived opportunity still uses the stage');
    assert.match(JSON.stringify(del.data), /still use it/);
    await prisma.crmRecord.deleteMany({ where: { id: o.id } });
    ok(await api('DELETE', `/crm/stages/${made.data.id}`, A()), 'an empty stage can be deleted');
  });

  // ---- Group 4: contact tags and typed addresses -------------------------------------------------------------------------
  await t.test('8. Tags can be put on contacts, filtered on, and are checked against the company', async () => {
    const tag = await api('POST', '/tags', { ...A(), body: { name: `VIP ${TAG}`, colorHex: '#8FAF9D' } });
    ok(tag, 'tag');
    ctx.tags = [tag.data.id];
    const created = await api('POST', '/contacts', { ...A(), body: { type: 'COMPANY', name: `PT Bertag ${TAG}`, isCustomer: true, tagIds: [tag.data.id] } });
    ok(created, 'contact with a tag');
    ctx.contacts.push(created.data.id);
    assert.deepEqual(created.data.tags.map((x) => x.name), [`VIP ${TAG}`]);
    const other = await api('POST', '/contacts', { ...A(), body: { type: 'COMPANY', name: `PT Tanpa Tag ${TAG}`, isCustomer: true } });
    ok(other, 'contact without a tag');
    ctx.contacts.push(other.data.id);

    const filtered = await api('GET', `/contacts?tagId=${tag.data.id}&limit=100`, A());
    ok(filtered, 'filter by tag');
    assert.deepEqual(filtered.data.data.map((c) => c.id), [created.data.id]);
    assert.equal(filtered.data.data[0].tags[0].id, tag.data.id, 'the list carries the tags');

    ok(await api('PATCH', `/contacts/${created.data.id}`, { ...A(), body: { tagIds: [] } }), 'remove the tags');
    assert.equal((await api('GET', `/contacts/${created.data.id}`, A())).data.tags.length, 0);

    const jkt = (await prisma.company.findFirstOrThrow({ where: { tenantId: ctx.tenantId, code: 'JKT01' } })).id;
    const foreign = await prisma.tag.create({ data: { tenantId: ctx.tenantId, companyId: jkt, name: `Asing ${TAG}` } });
    ctx.foreignTag = foreign.id;
    const refused = await api('PATCH', `/contacts/${created.data.id}`, { ...A(), body: { tagIds: [foreign.id] } });
    assert.equal(refused.status, 400, 'a tag of another company is refused');
  });

  await t.test('9. Invoice and delivery addresses of a customer go onto its sales orders and invoices', async () => {
    const addr = (type, street) => ({ type, label: type, street, city: 'Surabaya' });
    const customer = await api('POST', '/contacts', { ...A(), body: { type: 'COMPANY', name: `PT Alamat Bertipe ${TAG}`, isCustomer: true, address: { label: 'Kantor', street: 'Jl. Utama 1', city: 'Jakarta' }, extraAddresses: [addr('INVOICE', 'Jl. Tagihan 2'), addr('DELIVERY', 'Jl. Gudang 3')] } });
    ok(customer, 'customer with typed addresses');
    ctx.contacts.push(customer.data.id);
    const types = customer.data.addresses.map((a) => a.type).sort();
    assert.deepEqual(types, ['CONTACT', 'DELIVERY', 'INVOICE']);

    const plain = await api('POST', '/contacts', { ...A(), body: { type: 'COMPANY', name: `PT Satu Alamat ${TAG}`, isCustomer: true, address: { label: 'Kantor', street: 'Jl. Tunggal 9', city: 'Medan' } } });
    ok(plain, 'customer with one address');
    ctx.contacts.push(plain.data.id);

    for (const moduleId of ['products', 'sales', 'invoicing']) {
      await prisma.moduleInstallation.upsert({ where: { tenantId_moduleId: { tenantId: ctx.tenantId, moduleId } }, create: { tenantId: ctx.tenantId, moduleId, status: 'INSTALLED', installedVersion: '1.0.0' }, update: { status: 'INSTALLED' } });
    }
    const pcs = (await prisma.uom.findFirstOrThrow({ where: { tenantId: ctx.tenantId, symbol: 'pcs' } })).id;
    const product = await prisma.product.create({ data: { tenantId: ctx.tenantId, companyId: ctx.hq, name: `Barang Alamat ${TAG}`, internalReference: `CCP-${TAG}-A`, productType: 'GOODS', baseUomId: pcs, salePrice: 1000, purchasePrice: 500 } });
    ctx.product = product.id;
    ctx.pcs = pcs;
    const order = (customerId, extra = {}) => api('POST', '/sales/orders', { ...A(), body: { customerId, lines: [{ productId: product.id, quantity: 1, uomId: pcs, unitPrice: 1000 }], ...extra } });

    const typed = await order(customer.data.id);
    ok(typed, 'order for the typed customer');
    ctx.orders = [typed.data.id];
    assert.match(typed.data.invoiceAddressSnapshot, /Jl\. Tagihan 2/);
    assert.match(typed.data.deliveryAddressSnapshot, /Jl\. Gudang 3/);
    assert.match(typed.data.customerAddressSnapshot, /Jl\. Utama 1/);

    const single = await order(plain.data.id);
    ok(single, 'order for the single-address customer');
    ctx.orders.push(single.data.id);
    assert.match(single.data.invoiceAddressSnapshot, /Jl\. Tunggal 9/, 'without a typed address the main one is used');
    assert.match(single.data.deliveryAddressSnapshot, /Jl\. Tunggal 9/);

    // A new customer on a draft order brings its own addresses along (they used to stay those of the previous customer)
    const moved = await api('PATCH', `/sales/orders/${single.data.id}`, { ...A(), body: { customerId: customer.data.id } });
    ok(moved, 'change the customer');
    assert.match(moved.data.deliveryAddressSnapshot, /Jl\. Gudang 3/);

    const invoice = await api('POST', '/invoicing/invoices', { ...A(), body: { documentType: 'CUSTOMER_INVOICE', partnerId: customer.data.id, lines: [{ description: 'Jasa', quantity: 1, unitPrice: 1000 }] } });
    ok(invoice, 'invoice');
    ctx.invoices = [invoice.data.id];
    assert.match(invoice.data.partnerAddressSnapshot, /Jl\. Tagihan 2/, 'the invoice is addressed to the invoice address');
  });

  // ---- Group 5: sale_crm and lead conversion --------------------------------------------------------------------------
  await t.test('10. Confirming a quotation raises the expected revenue of its opportunity', async () => {
    const opp = await opportunity('Dari penawaran', { expectedRevenue: 500 });
    const customer = ctx.contacts.at(-3) ?? ctx.person;
    const so = await api('POST', '/sales/orders', { ...A(), body: { customerId: ctx.person, opportunityId: opp.id, lines: [{ productId: ctx.product, quantity: 3, uomId: ctx.pcs, unitPrice: 1000 }] } });
    ok(so, 'quotation from the opportunity');
    ctx.orders.push(so.data.id);
    assert.equal(Number((await get(opp.id)).expectedRevenue), 500, 'a draft does not change the opportunity');
    ok(await api('POST', `/sales/orders/${so.data.id}/confirm`, A()), 'confirm');
    assert.equal(Number((await get(opp.id)).expectedRevenue), 3000, 'raised to the untaxed amount of the order');

    // A smaller order does not lower it
    const small = await api('POST', '/sales/orders', { ...A(), body: { customerId: ctx.person, opportunityId: opp.id, lines: [{ productId: ctx.product, quantity: 1, uomId: ctx.pcs, unitPrice: 1000 }] } });
    ok(small, 'second, smaller quotation');
    ctx.orders.push(small.data.id);
    ok(await api('POST', `/sales/orders/${small.data.id}/confirm`, A()), 'confirm the smaller one');
    assert.equal(Number((await get(opp.id)).expectedRevenue), 3000, 'the larger amount stays');
    void customer;
  });

  await t.test('11. Converting a lead links the customer that already has its email', async () => {
    const email = `kenal${TAG.toLowerCase()}@contoh.test`;
    const known = await api('POST', '/contacts', { ...A(), body: { type: 'PERSON', name: `Pelanggan Lama ${TAG}`, isCustomer: true, email } });
    ok(known, 'existing customer');
    ctx.contacts.push(known.data.id);
    const lead = await api('POST', '/crm/leads', { ...A(), body: { title: `Lead kenal ${TAG}`, email, contactName: 'Orang Lain' } });
    ok(lead, 'lead');
    ctx.records.push(lead.data.id);
    const before = await prisma.contact.count({ where: { companyId: ctx.hq, email: { equals: email, mode: 'insensitive' } } });
    const converted = await api('POST', `/crm/leads/${lead.data.id}/convert`, { ...A(), body: { createNewContact: true } });
    ok(converted, 'convert');
    assert.equal(converted.data.contactId ?? converted.data.contact?.id, known.data.id, 'linked to the contact that has the email');
    assert.equal(await prisma.contact.count({ where: { companyId: ctx.hq, email: { equals: email, mode: 'insensitive' } } }), before, 'no second contact was created');
  });

  // ---- Duplicates and merge ---------------------------------------------------------------------------------------------
  await t.test('12. The duplicate check finds contacts by email, tax number or name', async () => {
    const email = `dup${TAG.toLowerCase()}@contoh.test`;
    const original = await api('POST', '/contacts', { ...A(), body: { type: 'COMPANY', name: `PT Kembar ${TAG}`, isCustomer: true, email, taxIdType: 'NPWP', taxIdNumber: '0123456789012345' } });
    ok(original, 'original');
    ctx.contacts.push(original.data.id);
    const found = async (query) => (await api('GET', `/contacts/duplicates?${query}`, A())).data;

    const byEmail = await found(`email=${encodeURIComponent(email.toUpperCase())}`);
    assert.deepEqual(byEmail.map((d) => [d.id, d.reasons]), [[original.data.id, ['EMAIL']]], 'the email matches whatever its case');
    const byTax = await found('taxIdNumber=01.234.567.8901.2345');
    assert.deepEqual(byTax.map((d) => d.id), [original.data.id], 'the tax number is compared as digits');
    const byName = await found(`name=${encodeURIComponent(`pt kembar ${TAG.toLowerCase()}`)}`);
    assert.deepEqual(byName.map((d) => d.reasons), [['NAME']]);
    const all = await found(`email=${encodeURIComponent(email)}&taxIdNumber=0123456789012345&name=${encodeURIComponent(`PT Kembar ${TAG}`)}`);
    assert.deepEqual(all[0].reasons.sort(), ['EMAIL', 'NAME', 'TAX_ID']);
    assert.deepEqual(await found(`email=${encodeURIComponent(email)}&excludeId=${original.data.id}`), [], 'the contact being edited is not its own duplicate');
    assert.deepEqual(await found('email=bukan-email&name=ab&taxIdNumber=123'), [], 'too little to compare finds nothing');
    ctx.dup = original.data.id;
  });

  await t.test('13. Merging contacts moves their records and archives them; accounting records block it', async () => {
    const mk = async (name, extra = {}) => {
      const r = await api('POST', '/contacts', { ...A(), body: { type: 'COMPANY', name: `${name} ${TAG}`, isCustomer: true, ...extra } });
      ok(r, name);
      ctx.contacts.push(r.data.id);
      return r.data;
    };
    const target = await mk('PT Utama', { address: { label: 'Kantor', street: 'Jl. Utama 1', city: 'Jakarta' }, bankAccounts: [{ bankName: 'BCA', accountNumber: '111-222', accountHolder: 'PT Utama', isPrimary: true }] });
    const tag = (await api('POST', '/tags', { ...A(), body: { name: `Gabung ${TAG}`, colorHex: '#8FAF9D' } })).data;
    ctx.tags.push(tag.id);
    const source = await mk('PT Ganda', {
      email: `ganda${TAG.toLowerCase()}@contoh.test`,
      phone: '0215551234',
      isVendor: true,
      address: { label: 'Gudang', street: 'Jl. Ganda 9', city: 'Bekasi' },
      bankAccounts: [{ bankName: 'BCA', accountNumber: '111222', accountHolder: 'PT Ganda', isPrimary: true }, { bankName: 'Mandiri', accountNumber: '999', accountHolder: 'PT Ganda' }],
      tagIds: [tag.id],
    });
    const lead = await api('POST', '/crm/opportunities', { ...A(), body: { title: `Peluang ganda ${TAG}`, contactId: source.id } });
    ok(lead, 'opportunity of the duplicate');
    ctx.records.push(lead.data.id);
    const order = await api('POST', '/sales/orders', { ...A(), body: { customerId: source.id, lines: [{ productId: ctx.product, quantity: 1, uomId: ctx.pcs, unitPrice: 1000 }] } });
    ok(order, 'order of the duplicate');
    ctx.orders.push(order.data.id);

    // Accounting records stay with the contact they were posted for
    const blocked = await mk('PT Berbuku');
    const invoice = await api('POST', '/invoicing/invoices', { ...A(), body: { documentType: 'CUSTOMER_INVOICE', partnerId: blocked.id, lines: [{ description: 'Jasa', quantity: 1, unitPrice: 1000 }] } });
    ok(invoice, 'invoice');
    ctx.invoices.push(invoice.data.id);
    const refusal = await api('POST', `/contacts/${target.id}/merge`, { ...A(), body: { sourceIds: [blocked.id] } });
    assert.equal(refusal.status, 400, JSON.stringify(refusal.data));
    assert.match(JSON.stringify(refusal.data), /accounting records/);
    assert.equal((await api('POST', `/contacts/${target.id}/merge`, { ...A(), body: { sourceIds: [target.id] } })).status, 400, 'not into itself');
    assert.equal((await api('POST', `/contacts/${target.id}/merge`, { ...A(), body: { sourceIds: [] } })).status, 400, 'at least one contact');
    assert.equal((await api('POST', `/contacts/${target.id}/merge`, { token: ctx.staff, body: { sourceIds: [source.id] } })).status, 403, 'a user who cannot update and archive contacts');

    const merged = await api('POST', `/contacts/${target.id}/merge`, { ...A(), body: { sourceIds: [source.id] } });
    ok(merged, 'merge');
    assert.equal(merged.data.mergedContacts, 1);
    assert.equal(merged.data.moved['sales orders'], 1);
    assert.equal(merged.data.moved['CRM leads and opportunities'], 1);

    const after = (await api('GET', `/contacts/${target.id}`, A())).data;
    assert.equal(after.email, source.email, 'the empty email was filled from the merged contact');
    assert.equal(after.phone, '0215551234');
    assert.equal(after.isVendor, true, 'it is a vendor as well now');
    assert.equal(after.addresses.length, 2, 'both addresses are kept');
    assert.equal(after.addresses.filter((a) => a.isPrimary).length, 1, 'with one main address');
    assert.deepEqual(after.bankAccounts.map((b) => b.accountNumber).sort(), ['111-222', '999'], 'the same account (111222) is not repeated');
    assert.deepEqual(after.tags.map((x) => x.id), [tag.id]);
    assert.equal((await prisma.salesOrder.findUniqueOrThrow({ where: { id: order.data.id } })).customerId, target.id, 'the order follows');
    assert.equal((await prisma.crmRecord.findUniqueOrThrow({ where: { id: lead.data.id } })).contactId, target.id, 'so does the lead');
    const old = await prisma.contact.findUniqueOrThrow({ where: { id: source.id } });
    assert.equal(old.isActive, false, 'the merged contact is archived');
    assert.match(old.notes ?? '', /Merged into/);
    assert.equal((await api('POST', `/contacts/${target.id}/merge`, { ...A(), body: { sourceIds: [source.id] } })).status, 200, 'merging an archived duplicate again is harmless');
  });

  // ---- Leads lost, assignment -------------------------------------------------------------------------------------------
  await t.test('14. A lead can be marked lost and reopened', async () => {
    const lead = await api('POST', '/crm/leads', { ...A(), body: { title: `Lead kalah ${TAG}` } });
    ok(lead, 'lead');
    ctx.records.push(lead.data.id);
    const lost = await api('POST', `/crm/leads/${lead.data.id}/lost`, { ...A(), body: { lostReason: 'Tidak responsif' } });
    ok(lost, 'mark the lead lost');
    assert.deepEqual([lost.data.recordType, lost.data.status, lost.data.lostReason], ['LEAD', 'LOST', 'Tidak responsif']);
    assert.equal((await api('POST', `/crm/leads/${lead.data.id}/lost`, { ...A(), body: { lostReason: 'lagi' } })).status, 400, 'already lost');
    assert.equal((await api('POST', `/crm/leads/${lead.data.id}/convert`, { ...A(), body: { createNewContact: true } })).status, 400, 'a lost lead is not converted');
    const back = await api('POST', `/crm/leads/${lead.data.id}/reopen`, A());
    ok(back, 'reopen');
    assert.deepEqual([back.data.status, back.data.lostReason], ['ACTIVE', null]);
    assert.equal((await api('POST', `/crm/leads/${lead.data.id}/reopen`, A())).status, 400, 'already open');

    ok(await api('POST', `/crm/leads/${lead.data.id}/archive`, A()), 'archive');
    assert.equal((await api('POST', `/crm/leads/${lead.data.id}/reopen`, A())).data.status, 'ACTIVE', 'an archived lead is restored too');
    // an opportunity is not reached through the lead routes
    const opp = await opportunity('Bukan lead');
    assert.equal((await api('POST', `/crm/leads/${opp.id}/lost`, { ...A(), body: { lostReason: 'x' } })).status, 404);
  });

  await t.test('15. A lead no team rule fits stays unassigned', async () => {
    const admin = await prisma.user.findFirstOrThrow({ where: { tenantId: ctx.tenantId, email: 'admin@nusa.erp' } });
    // Teams without a rule take every lead: switch the ones that exist off while this runs
    const open = await prisma.salesTeam.findMany({ where: { companyId: ctx.hq, assignmentEnabled: true }, select: { id: true } });
    await prisma.salesTeam.updateMany({ where: { id: { in: open.map((x) => x.id) } }, data: { assignmentEnabled: false } });
    let teamId;
    try {
      const team = await api('POST', '/sales-teams', { ...A(), body: { name: `Tim Surabaya ${TAG}`, leaderId: admin.id, assignmentEnabled: true, assignmentDomain: 'Surabaya', assignmentMax: 50, memberIds: [admin.id] } });
      ok(team, 'team');
      teamId = team.data.id;
      const lead = async (title, city) => {
        const r = await api('POST', '/crm/leads', { ...A(), body: { title: `${title} ${TAG}`, ...(city ? { city } : {}) } });
        ok(r, title);
        ctx.records.push(r.data.id);
        return r.data.id;
      };
      const elsewhere = await lead('Lead Bandung', 'Bandung');
      const noCity = await lead('Lead tanpa kota', null);
      const fits = await lead('Lead Surabaya', 'Surabaya');
      const run = await api('POST', '/crm/assignment/run', { ...A(), body: { leadIds: [elsewhere, noCity, fits] } });
      ok(run, 'run the assignment');
      assert.deepEqual(run.data.assignments.map((a) => a.leadId), [fits], 'only the lead that fits the rule is assigned');
      assert.equal((await prisma.crmRecord.findUniqueOrThrow({ where: { id: elsewhere } })).ownerId, null, 'a lead from another city is not handed to the first team');
      assert.equal((await prisma.crmRecord.findUniqueOrThrow({ where: { id: noCity } })).ownerId, null, 'a lead without a city does not meet a city rule');
    } finally {
      if (teamId) await prisma.salesTeam.delete({ where: { id: teamId } }).catch(() => undefined);
      await prisma.salesTeam.updateMany({ where: { id: { in: open.map((x) => x.id) } }, data: { assignmentEnabled: true } });
    }
  });

  // ---- Remaining bugs ---------------------------------------------------------------------------------------------------
  await t.test('16. Converting a lead straight into a won stage wins it; an opportunity keeps a stage and only changes it while open', async () => {
    const won = await api('POST', '/crm/stages', { ...A(), body: { name: `Menang Uji ${TAG}`, sequence: 97, isWonStage: true } });
    ok(won, 'won stage');
    ctx.stages.push(won.data.id);
    const lead = await api('POST', '/crm/leads', { ...A(), body: { title: `Lead langsung menang ${TAG}` } });
    ok(lead, 'lead');
    ctx.records.push(lead.data.id);
    const converted = await api('POST', `/crm/leads/${lead.data.id}/convert`, { ...A(), body: { createNewContact: false, stageId: won.data.id } });
    ok(converted, 'convert into the won stage');
    const row = await prisma.crmRecord.findUniqueOrThrow({ where: { id: lead.data.id } });
    assert.deepEqual([row.status, row.probability], ['WON', 100], 'it is won, not an active opportunity sitting in the won column');
    assert.ok(row.dateClosed, 'with a closing date');

    const o = await opportunity('Stage terkunci');
    const stages = (await api('GET', '/crm/stages', A())).data;
    const other = (Array.isArray(stages) ? stages : stages.items).find((x) => x.id !== o.stageId && !x.isWonStage);
    assert.equal((await api('PATCH', `/crm/opportunities/${o.id}`, { ...A(), body: { stageId: null } })).status, 400, 'never without a stage');
    const before = (await prisma.crmRecord.findUniqueOrThrow({ where: { id: o.id } })).dateStageChange;
    ok(await api('PATCH', `/crm/opportunities/${o.id}`, { ...A(), body: { stageId: o.stageId, title: `Stage terkunci 2 ${TAG}` } }), 'saving with the same stage');
    assert.deepEqual((await prisma.crmRecord.findUniqueOrThrow({ where: { id: o.id } })).dateStageChange, before, 'the stage date does not move when the stage does not');
    ok(await api('POST', `/crm/opportunities/${o.id}/archive`, A()), 'archive');
    assert.equal((await api('PATCH', `/crm/opportunities/${o.id}`, { ...A(), body: { stageId: other.id } })).status, 400, 'an archived opportunity does not change stage');
  });

  await t.test('17. Changing the members of a team keeps the limit of the ones that stay', async () => {
    const admin = await prisma.user.findFirstOrThrow({ where: { tenantId: ctx.tenantId, email: 'admin@nusa.erp' } });
    // A second active member of the company: staff@nusa.erp belongs to the branch only, so a user of its own is made for the test
    const staff = await prisma.user.create({ data: { tenantId: ctx.tenantId, email: `anggota${TAG.toLowerCase()}@contoh.test`, fullName: `Anggota Uji ${TAG}`, passwordHash: 'x', isActive: true } });
    const membership = await prisma.membership.create({ data: { tenantId: ctx.tenantId, userId: staff.id, companyId: ctx.hq, isActive: true } });
    const team = await api('POST', '/sales-teams', { ...A(), body: { name: `Tim Anggota ${TAG}`, leaderId: admin.id, assignmentMax: 30, memberIds: [admin.id] } });
    ok(team, 'team');
    try {
      await prisma.salesTeamMember.updateMany({ where: { teamId: team.data.id, userId: admin.id }, data: { assignmentMax: 7, leadsAssignedMonth: 3 } });
      const grown = await api('PATCH', `/sales-teams/${team.data.id}`, { ...A(), body: { memberIds: [admin.id, staff.id] } });
      ok(grown, 'add a member');
      const rows = await prisma.salesTeamMember.findMany({ where: { teamId: team.data.id } });
      const byUser = (id) => rows.find((r) => r.userId === id);
      assert.deepEqual([byUser(admin.id).assignmentMax, byUser(admin.id).leadsAssignedMonth], [7, 3], 'the member that stays keeps its own limit and count');
      assert.equal(byUser(staff.id).assignmentMax, 30, 'the new one gets the limit of the team');
      ok(await api('PATCH', `/sales-teams/${team.data.id}`, { ...A(), body: { memberIds: [admin.id] } }), 'remove a member');
      assert.deepEqual((await prisma.salesTeamMember.findMany({ where: { teamId: team.data.id } })).map((r) => r.userId), [admin.id]);
    } finally {
      await prisma.salesTeam.delete({ where: { id: team.data.id } }).catch(() => undefined);
      await prisma.membership.delete({ where: { id: membership.id } }).catch(() => undefined);
      await prisma.user.delete({ where: { id: staff.id } }).catch(() => undefined);
    }
  });

  await t.test('18. Saving a contact keeps its bank account rows; only a customer has a credit limit', async () => {
    const acc = (number, bank = 'BCA') => ({ bankName: bank, accountNumber: number, accountHolder: 'PT Rekening', isPrimary: false });
    const c = await api('POST', '/contacts', { ...A(), body: { type: 'COMPANY', name: `PT Simpan Rekening ${TAG}`, isCustomer: true, creditLimit: 5000000, bankAccounts: [acc('1111'), acc('2222')] } });
    ok(c, 'contact');
    ctx.contacts.push(c.data.id);
    const idsBefore = (await prisma.contactBankAccount.findMany({ where: { contactId: c.data.id } })).map((b) => b.id).sort();
    assert.equal(c.data.creditLimit, '5000000.00');
    ok(await api('PATCH', `/contacts/${c.data.id}`, { ...A(), body: { bankAccounts: [acc('2222', 'Mandiri'), acc('3333')], notes: 'diubah' } }), 'save with one account kept, one removed, one added');
    const rows = await prisma.contactBankAccount.findMany({ where: { contactId: c.data.id }, orderBy: { accountNumber: 'asc' } });
    assert.deepEqual(rows.map((r) => r.accountNumber), ['2222', '3333']);
    assert.ok(idsBefore.includes(rows[0].id), 'the account that stayed is the same row, not a new one');
    assert.equal(rows[0].bankName, 'Mandiri', 'and it took the new details');

    const ven = await api('PATCH', `/contacts/${c.data.id}`, { ...A(), body: { isCustomer: false, isVendor: true } });
    ok(ven, 'no longer a customer');
    assert.equal(ven.data.creditLimit, '0.00', 'the credit limit goes with the customer role');
    const vendorOnly = await api('POST', '/contacts', { ...A(), body: { type: 'COMPANY', name: `PT Pemasok Saja ${TAG}`, isVendor: true, creditLimit: 9000000 } });
    ok(vendorOnly, 'vendor with a limit');
    ctx.contacts.push(vendorOnly.data.id);
    assert.equal(vendorOnly.data.creditLimit, '0.00');
  });
});
