// Odoo 19 audit, stage 5 (Invoicing & Accounting), wave 1 backend fixes: payment term DTO validation, PPh 21 on customer documents,
// tax lock date and PPh, discount in the bill-matching fingerprint, account rename without balances, query validation, due date check,
// invoice and journal entry lifecycle (delete / duplicate / reset to draft / reversal date), analytic distribution on manual entries,
// credit notes netted in the overview and the contact summary, NTPN auto-settle, P&L comparison totals, grouped navigation.
//
//   DATABASE_URL=...nusa_erp_test API_URL=http://127.0.0.1:4100/api/v1 node --test test/invoicing-accounting-audit-fixes.e2e.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';

const BASE_URL = process.env.API_URL || 'http://127.0.0.1:4100/api/v1';
if (!/_test\b|_test\?/.test(process.env.DATABASE_URL || '')) {
  throw new Error('invoicing-accounting-audit-fixes.e2e.mjs refuses to run: DATABASE_URL must point to an isolated *_test database.');
}

const prisma = new PrismaClient();
const TAG = Date.now().toString(36).slice(-5).toUpperCase();
const TODAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date());
const YEAR = 2034; // far from the other suites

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
const status = (r, expected, msg) => assert.equal(r.status, expected, `${msg}: expected ${expected}, got ${r.status} ${JSON.stringify(r.data)}`);

test('Invoicing and Accounting audit fixes (wave 1)', async (t) => {
  const ctx = { paymentTerms: [], whtCodes: [], contacts: [], invoices: [], entries: [], products: [] };
  const A = () => ({ token: ctx.admin });

  t.after(async () => {
    try {
      await api('PUT', '/accounting/lock-dates', { ...A(), body: { taxLockDate: null, fiscalLockDate: null } });
      if (ctx.hq && ctx.originalProfile) await prisma.company.update({ where: { id: ctx.hq }, data: ctx.originalProfile });
      for (const id of ctx.paymentTerms) await prisma.paymentTerm.deleteMany({ where: { id } });
      await prisma.withholdingTaxCode.updateMany({ where: { id: { in: ctx.whtCodes } }, data: { isActive: false } });
    } finally {
      await prisma.$disconnect();
    }
  });

  const userWith = async (name, permissionCodes) => {
    const role = await prisma.role.create({ data: { tenantId: ctx.tenantId, code: `${name}-${TAG}`.toLowerCase(), name: `${name} ${TAG}`, isSystem: false } });
    const perms = await prisma.permission.findMany({ where: { code: { in: permissionCodes } } });
    assert.equal(perms.length, permissionCodes.length, `permissions exist: ${permissionCodes}`);
    await prisma.rolePermission.createMany({ data: perms.map((p) => ({ roleId: role.id, permissionId: p.id })) });
    const email = `aaf.${name}.${TAG}@nusa.erp`.toLowerCase();
    ok(await api('POST', '/users', { ...A(), body: { email, fullName: `AAF ${name}`, password: 'AuditFix1!', companyIds: [ctx.hq], roleCodes: [role.code] } }), `create ${name}`);
    const login = await api('POST', '/auth/login', { body: { email, password: 'AuditFix1!' } });
    ok(login, `login ${name}`);
    return login.data.token;
  };
  const getInvoice = async (id) => (await api('GET', `/invoicing/invoices/${id}`, A())).data;
  const mkInvoice = async (body) => {
    const r = await api('POST', '/invoicing/invoices', { ...A(), body });
    ok(r, 'create invoice');
    ctx.invoices.push(r.data.id);
    return r.data;
  };
  const postInvoice = async (id) => {
    const r = await api('POST', `/invoicing/invoices/${id}/post`, { ...A(), body: { version: (await getInvoice(id)).version } });
    ok(r, 'post invoice');
    return r.data;
  };
  const mkContact = async (extra = {}) => {
    const c = await prisma.contact.create({ data: { tenantId: ctx.tenantId, companyId: ctx.hq, type: 'COMPANY', name: `Mitra Audit ${TAG} ${ctx.contacts.length}`, isCustomer: true, isVendor: true, ...extra } });
    ctx.contacts.push(c.id);
    return c.id;
  };
  const getEntry = async (id) => (await api('GET', `/accounting/entries/${id}`, A())).data;
  const mkEntry = async (extra = {}) => {
    const r = await api('POST', '/accounting/entries', {
      ...A(),
      body: {
        journalId: ctx.misc,
        date: `${YEAR}-02-10`,
        reference: `Uji audit ${TAG}`,
        lines: [
          { accountId: ctx.expense, label: 'Beban uji', debit: 1000, credit: 0 },
          { accountId: ctx.cash, label: 'Kas uji', debit: 0, credit: 1000 },
        ],
        ...extra,
      },
    });
    ok(r, 'create entry');
    ctx.entries.push(r.data.id);
    return r.data;
  };

  await t.test('0. Setup', async () => {
    const admin = (await api('POST', '/auth/login', { body: { email: 'admin@nusa.erp', password: 'Admin123!' } })).data;
    ctx.admin = admin.token;
    ctx.tenantId = admin.session.tenant.id;
    ctx.hq = admin.session.activeCompany.id;
    for (const moduleId of ['contacts', 'products', 'sales', 'purchase', 'inventory', 'invoicing', 'accounting']) {
      await prisma.moduleInstallation.upsert({
        where: { tenantId_moduleId: { tenantId: ctx.tenantId, moduleId } },
        update: { status: 'INSTALLED' },
        create: { tenantId: ctx.tenantId, moduleId, installedVersion: '1.0.0', status: 'INSTALLED' },
      });
    }
    const hq = await prisma.company.findUniqueOrThrow({ where: { id: ctx.hq } });
    ctx.originalProfile = { npwp: hq.npwp, nitku: hq.nitku, isPkp: hq.isPkp };
    ok(await api('PATCH', `/companies/${ctx.hq}`, { ...A(), body: { npwp: '0012345678901000', nitku: '0012345678901000000001', isPkp: true } }), 'PKP company');
    ok(await api('GET', '/invoicing/accounts', A()), 'seed default accounts');
    const accounts = await prisma.financialAccount.findMany({ where: { companyId: ctx.hq } });
    ctx.expense = accounts.find((a) => a.role === 'PURCHASE_EXPENSE').id;
    ctx.cash = accounts.find((a) => a.role === 'CASH').id;
    const journals = (await api('GET', '/accounting/journals', A())).data;
    ctx.misc = journals.find((j) => j.code === 'MISC').id;
    ctx.bnk = (await prisma.financialJournal.findUniqueOrThrow({ where: { companyId_code: { companyId: ctx.hq, code: 'BNK' } } })).id;
    ctx.uom = (await prisma.uom.findFirstOrThrow({ where: { tenantId: ctx.tenantId, symbol: 'pcs' } })).id;
    ctx.customer = await mkContact({ isVendor: false, taxIdType: 'NPWP', taxIdNumber: '0099887766554000', nitku: '0099887766554000000001', isPkp: true });
    ctx.vendor = await mkContact({ isCustomer: false, taxIdType: 'NPWP', taxIdNumber: '0011223344556000', nitku: '0011223344556000000001', isPkp: true });
    const codes = (await api('GET', '/taxes/withholding', A())).data;
    ctx.pph23 = codes.find((c) => c.code === 'PPH23-JASA').id;
    ctx.staff = await userWith('reader', ['invoicing.read']);
    ctx.manager = await userWith('manager', ['invoicing.read', 'invoicing.manage']);
  });

  await t.test('1. Payment terms: DTO validation (400, not 500) and CRUD', async () => {
    status(await api('POST', '/payment-terms', { ...A(), body: {} }), 400, 'empty body');
    status(await api('POST', '/payment-terms', { ...A(), body: { name: `Kosong ${TAG}`, lines: [] } }), 400, 'no lines');
    status(await api('POST', '/payment-terms', { ...A(), body: { name: `Salah ${TAG}`, lines: [{ valueType: 'BOGUS', value: 100, days: 5 }] } }), 400, 'bad value type');
    status(await api('POST', '/payment-terms', { ...A(), body: { name: `Salah ${TAG}`, lines: [{ valueType: 'BALANCE', value: 'abc', days: 5 }] } }), 400, 'non numeric value');
    status(await api('POST', '/payment-terms', { ...A(), body: { name: `Salah ${TAG}`, lines: [{ valueType: 'BALANCE', value: 100, days: -1 }] } }), 400, 'negative days');
    status(await api('POST', '/payment-terms', { ...A(), body: { name: `Salah ${TAG}`, unknownField: 1, lines: [{ valueType: 'BALANCE', value: 100, days: 5 }] } }), 400, 'unknown property');
    status(await api('POST', '/payment-terms', { ...A(), body: { name: 42, lines: [{ valueType: 'BALANCE', value: 100, days: 5 }] } }), 400, 'name must be a string');

    const created = await api('POST', '/payment-terms', {
      ...A(),
      body: { name: `Net 45 ${TAG}`, lines: [{ valueType: 'PERCENT', value: 30, days: 0 }, { valueType: 'BALANCE', value: 70, days: 45 }] },
    });
    ok(created, 'create payment term');
    ctx.paymentTerms.push(created.data.id);
    assert.equal(created.data.lines.length, 2);
    assert.equal((await api('GET', `/payment-terms/${created.data.id}`, A())).data.name, `Net 45 ${TAG}`);
    status(await api('POST', '/payment-terms', { ...A(), body: { name: `Net 45 ${TAG}`, lines: [{ valueType: 'BALANCE', value: 100, days: 5 }] } }), 409, 'duplicate name');

    status(await api('PATCH', `/payment-terms/${created.data.id}`, { ...A(), body: { lines: [{ valueType: 'BOGUS', value: 1, days: 1 }] } }), 400, 'bad line on update');
    status(await api('PATCH', `/payment-terms/${created.data.id}`, { ...A(), body: { name: '' } }), 400, 'empty name on update');
    const updated = await api('PATCH', `/payment-terms/${created.data.id}`, { ...A(), body: { name: `Net 60 ${TAG}`, lines: [{ valueType: 'BALANCE', value: 100, days: 60 }] } });
    ok(updated, 'update payment term');
    assert.equal(updated.data.name, `Net 60 ${TAG}`);
    assert.equal(updated.data.lines.length, 1);
    assert.equal(updated.data.lines[0].days, 60);
    status(await api('POST', '/payment-terms', { token: ctx.staff, body: { name: `Staff ${TAG}`, lines: [{ valueType: 'BALANCE', value: 100, days: 5 }] } }), 403, 'staff cannot create');
    ok(await api('DELETE', `/payment-terms/${created.data.id}`, A()), 'delete payment term');
    status(await api('GET', `/payment-terms/${created.data.id}`, A()), 404, 'deleted');
  });

  await t.test('2. PPh 21 cannot be used on customer documents (it used to post to the PPh 22 prepaid account)', async () => {
    const r = await api('POST', '/taxes/withholding', {
      ...A(),
      body: { code: `P21S-${TAG}`, name: 'PPh 21 sales', taxType: 'PPH_21', taxObjectCode: '21-100-07', scope: 'SALE', rate: 2.5 },
    });
    status(r, 400, 'PPh 21 on the sales side');
    assert.match(JSON.stringify(r.data), /PPh 21/);

    // A PPh 21 code that already exists on the sales side (created before this rule) cannot be put on a customer invoice
    const legacy = await prisma.withholdingTaxCode.create({
      data: { tenantId: ctx.tenantId, companyId: ctx.hq, code: `P21L-${TAG}`, name: 'PPh 21 legacy sales', taxType: 'PPH_21', taxObjectCode: '21-100-07', scope: 'SALE', rate: 2.5 },
    });
    ctx.whtCodes.push(legacy.id);
    const inv = await api('POST', '/invoicing/invoices', {
      ...A(),
      body: { documentType: 'CUSTOMER_INVOICE', partnerId: ctx.customer, lines: [{ description: 'Jasa', quantity: 1, unitPrice: 1000000, withholdingTaxCodeId: legacy.id }] },
    });
    status(inv, 400, 'customer invoice with PPh 21');
    assert.match(JSON.stringify(inv.data), /PPh 21/);
    const upd = await api('PUT', `/taxes/withholding/${legacy.id}`, { ...A(), body: { name: 'PPh 21 legacy sales renamed' } });
    status(upd, 400, 'rename keeps the invalid combination');

    // The purchase side still works: PPh 21 on a vendor bill credits the PPh 21 payable account (2340)
    const code21 = (await api('GET', '/taxes/withholding', A())).data.find((c) => c.code === 'PPH21-AHLI');
    const bill = await mkInvoice({ documentType: 'VENDOR_BILL', partnerId: ctx.vendor, invoiceDate: TODAY, vendorReference: `P21-${TAG}`, lines: [{ description: 'Tenaga ahli', quantity: 1, unitPrice: 4000000, withholdingTaxCodeId: code21.id }] });
    const posted = await postInvoice(bill.id);
    const byCode = Object.fromEntries(posted.journalEntries[0].lines.map((l) => [l.accountCode, l]));
    assert.equal(byCode['2340'].credit, '100000.00', 'Utang PPh Pasal 21');
  });

  await t.test('3. The tax lock date also covers documents that carry only PPh', async () => {
    ok(await api('PUT', '/accounting/lock-dates', { ...A(), body: { taxLockDate: '2016-12-31' } }), 'set tax lock date');
    const bill = await mkInvoice({ documentType: 'VENDOR_BILL', partnerId: ctx.vendor, invoiceDate: '2016-12-10', vendorReference: `LK-${TAG}`, lines: [{ description: 'Jasa konsultan', quantity: 1, unitPrice: 1000000, withholdingTaxCodeId: ctx.pph23 }] });
    const blocked = await api('POST', `/invoicing/invoices/${bill.id}/post`, { ...A(), body: { version: bill.version } });
    status(blocked, 400, 'PPh-only bill inside the tax lock');
    assert.match(JSON.stringify(blocked.data), /tax lock date/);
    // The same bill without PPh is not a tax document: it posts
    const plain = await mkInvoice({ documentType: 'VENDOR_BILL', partnerId: ctx.vendor, invoiceDate: '2016-12-11', vendorReference: `LK2-${TAG}`, lines: [{ description: 'Barang biasa', quantity: 1, unitPrice: 1000000 }] });
    ok(await api('POST', `/invoicing/invoices/${plain.id}/post`, { ...A(), body: { version: plain.version } }), 'untaxed bill is not blocked by the tax lock');
    ok(await api('PUT', '/accounting/lock-dates', { ...A(), body: { taxLockDate: null } }), 'release the tax lock date');
    ok(await api('POST', `/invoicing/invoices/${bill.id}/post`, { ...A(), body: { version: bill.version } }), 'posts once the lock is released');
  });

  await t.test('4. Approving a bill matching exception is void once the discount changes', async () => {
    const service = await prisma.product.create({ data: { tenantId: ctx.tenantId, companyId: ctx.hq, name: `Jasa Match ${TAG}`, internalReference: `AAF-${TAG}`, productType: 'SERVICE', baseUomId: ctx.uom, salePrice: 1000, purchasePrice: 1000 } });
    ctx.products.push(service.id);
    const po = await api('POST', '/purchase/orders', { ...A(), body: { vendorId: ctx.vendor, lines: [{ productId: service.id, quantity: 2, uomId: ctx.uom, unitPrice: 1000 }] } });
    ok(po, 'PO');
    ok(await api('POST', `/purchase/orders/${po.data.id}/confirm`, A()), 'confirm PO');
    const bill = await api('POST', `/invoicing/integrations/purchase-orders/${po.data.id}/bill`, { ...A(), body: { basis: 'ORDERED', requestKey: randomUUID() } });
    ok(bill, 'bill draft');
    const id = bill.data.invoice.id;
    ctx.invoices.push(id);
    const evaluate = async () => (await api('GET', `/accounting/matching/bills/${id}`, A())).data;
    const setDiscount = async (discountPercent) => {
      const draft = await getInvoice(id);
      ok(await api('PUT', `/invoicing/invoices/${id}`, { ...A(), body: { version: draft.version, lines: draft.lines.map((l) => ({ quantity: Number(l.quantity), unitPrice: Number(l.unitPrice), discountPercent })) } }), `discount ${discountPercent}`);
      return evaluate();
    };
    let m = await setDiscount(5);
    assert.equal(m.lines[0].classification, 'PRICE_MISMATCH', 'a discount that the PO does not have is a price mismatch');
    ok(await api('POST', '/accounting/matching/approvals', { ...A(), body: { invoiceLineId: m.lines[0].invoiceLineId, reason: 'Diskon disetujui pembelian' } }), 'approve');
    m = await evaluate();
    assert.equal(m.blockingCount, 0, 'approved');
    m = await setDiscount(6);
    assert.equal(m.lines[0].classification, 'PRICE_MISMATCH');
    assert.equal(m.lines[0].approved, false, 'a different discount invalidates the approval');
    assert.equal(m.blockingCount, 1);
    const blocked = await api('POST', `/invoicing/invoices/${id}/post`, { ...A(), body: { version: (await getInvoice(id)).version } });
    status(blocked, 400, 'cannot post');
  });

  await t.test('5. Renaming an account does not leak balances to a user without accounting.read', async () => {
    const accounts = (await api('GET', '/invoicing/accounts', A())).data;
    const target = accounts.find((a) => a.role === 'BANK');
    const asManager = await api('PUT', `/invoicing/accounts/${target.id}`, { token: ctx.manager, body: { name: target.name } });
    ok(asManager, 'rename as manager');
    assert.ok(asManager.data.every((a) => a.balance === null), 'no balances for a user without accounting.read');
    const asAdmin = await api('PUT', `/invoicing/accounts/${target.id}`, { ...A(), body: { name: target.name } });
    ok(asAdmin, 'rename as admin');
    assert.ok(asAdmin.data.some((a) => a.balance !== null), 'balances for a user who may read the ledger');
    status(await api('PUT', `/invoicing/accounts/${target.id}`, { token: ctx.staff, body: { name: target.name } }), 403, 'reader cannot rename');
  });

  await t.test('6. Report queries are validated (400, not 500)', async () => {
    const bad = [
      '/invoicing/reports/partner-balances?asOf=not-a-date',
      '/invoicing/reports/partner-balances?asOf=2026-02-31',
      '/invoicing/reports/aged-balances?asOf=garbage',
      '/invoicing/reports/aged-balances?side=NOPE',
      '/invoicing/reports/partner-ledger?partnerId=not-a-uuid',
      '/invoicing/reports/partner-ledger?dateFrom=2026-13-01',
      '/accounting/reports/aged-balances?asOf=garbage',
      '/accounting/reports/partner-ledger?partnerId=123',
      '/accounting/reports/partner-ledger?dateTo=xx',
      '/accounting/reports/trial-balance?dateFrom=bad',
      '/accounting/reports/balance-sheet?asOf=2026-02-30',
      '/accounting/follow-ups/log?partnerId=nope',
      `/accounting/follow-ups/${randomUUID()}/letter?levelId=nope`,
    ];
    for (const path of bad) status(await api('GET', path, A()), 400, path);
    for (const path of [
      '/invoicing/reports/partner-balances?side=VENDOR&asOf=2026-01-31',
      '/invoicing/reports/aged-balances?asOf=2026-01-31',
      `/invoicing/reports/partner-ledger?side=ALL&partnerId=${ctx.customer}&dateFrom=2026-01-01&dateTo=2026-01-31`,
      '/accounting/reports/aged-balances?side=CUSTOMER',
      `/accounting/reports/partner-ledger?partnerId=${ctx.customer}`,
      '/accounting/follow-ups/log',
    ]) ok(await api('GET', path, A()), path);
  });

  await t.test('7. A due date before the invoice date is rejected on create; null numbers are not turned into 0', async () => {
    const r = await api('POST', '/invoicing/invoices', { ...A(), body: { documentType: 'CUSTOMER_INVOICE', partnerId: ctx.customer, invoiceDate: '2026-03-10', dueDate: '2026-03-01', lines: [{ description: 'Jasa', quantity: 1, unitPrice: 1000 }] } });
    status(r, 400, 'due before invoice');
    assert.match(JSON.stringify(r.data), /due date/i);
    ok(await api('POST', '/invoicing/invoices', { ...A(), body: { documentType: 'CUSTOMER_INVOICE', partnerId: ctx.customer, invoiceDate: '2026-03-10', dueDate: '2026-03-10', lines: [{ description: 'Jasa', quantity: 1, unitPrice: 1000 }] } }).then((x) => { ctx.invoices.push(x.data.id); return x; }), 'same day is fine');
    status(await api('POST', '/invoicing/invoices', { ...A(), body: { documentType: 'CUSTOMER_INVOICE', partnerId: ctx.customer, lines: [{ description: 'Jasa', quantity: null, unitPrice: 1000 }] } }), 400, 'null quantity');
    status(await api('POST', '/invoicing/invoices', { ...A(), body: { documentType: 'CUSTOMER_INVOICE', partnerId: ctx.customer, lines: [{ description: 'Jasa', quantity: 1, unitPrice: null }] } }), 400, 'null price');
    status(await api('POST', '/invoicing/invoices', { ...A(), body: { documentType: 'CUSTOMER_INVOICE', partnerId: ctx.customer, lines: [{ description: 'Jasa', quantity: 1, unitPrice: '' }] } }), 400, 'empty price');
  });

  await t.test('8. Invoice lifecycle: delete a draft, duplicate, reset a cancelled draft', async () => {
    const draft = await mkInvoice({ documentType: 'CUSTOMER_INVOICE', partnerId: ctx.customer, notes: 'Catatan asal', lines: [{ description: 'Jasa A', quantity: 2, unitPrice: 5000, discountPercent: 10 }, { description: 'Jasa B', quantity: 1, unitPrice: 7000 }] });
    // delete: draft only
    status(await api('DELETE', `/invoicing/invoices/${randomUUID()}`, A()), 404, 'unknown');
    status(await api('DELETE', `/invoicing/invoices/${draft.id}`, { token: ctx.staff }), 403, 'needs invoicing.update');
    const doomed = await mkInvoice({ documentType: 'CUSTOMER_INVOICE', partnerId: ctx.customer, lines: [{ description: 'Hapus', quantity: 1, unitPrice: 100 }] });
    const del = await api('DELETE', `/invoicing/invoices/${doomed.id}`, A());
    ok(del, 'delete draft');
    assert.deepEqual(del.data, { id: doomed.id, deleted: true });
    status(await api('GET', `/invoicing/invoices/${doomed.id}`, A()), 404, 'gone');
    assert.equal(await prisma.invoiceLine.count({ where: { invoiceId: doomed.id } }), 0, 'lines went with it');
    assert.ok((await prisma.auditLog.count({ where: { entityId: doomed.id, action: 'invoicing.document.deleted' } })) >= 1, 'audit log');

    // duplicate
    const posted = await postInvoice(draft.id);
    status(await api('DELETE', `/invoicing/invoices/${draft.id}`, A()), 400, 'a posted document cannot be deleted');
    const copy = await api('POST', `/invoicing/invoices/${draft.id}/duplicate`, A());
    ok(copy, 'duplicate');
    ctx.invoices.push(copy.data.id);
    assert.notEqual(copy.data.id, draft.id);
    assert.equal(copy.data.status, 'DRAFT');
    assert.equal(copy.data.documentNumber, null);
    assert.equal(copy.data.partnerId, ctx.customer);
    assert.equal(copy.data.lines.length, 2);
    assert.equal(copy.data.totalAmount, posted.totalAmount, 'same amounts');
    assert.equal(String(copy.data.invoiceDate).slice(0, 10), TODAY, 'dated today');
    assert.equal(copy.data.salesOrderId ?? null, null);
    assert.equal(copy.data.journalEntries?.length ?? 0, 0, 'no posting');
    // a credit note belongs to its origin
    const cn = await api('POST', `/invoicing/invoices/${draft.id}/credit-note`, A());
    ok(cn, 'credit note');
    ctx.invoices.push(cn.data.invoice.id);
    status(await api('POST', `/invoicing/invoices/${cn.data.invoice.id}/duplicate`, A()), 400, 'credit notes are not duplicated');

    // reset to draft: a cancelled draft comes back; a posted-then-cancelled document does not
    status(await api('POST', `/invoicing/invoices/${copy.data.id}/reset-to-draft`, { ...A(), body: {} }), 400, 'not cancelled');
    const c1 = await api('POST', `/invoicing/invoices/${copy.data.id}/cancel`, { ...A(), body: { version: copy.data.version, reason: 'Uji reset ke draft' } });
    ok(c1, 'cancel draft');
    assert.equal(c1.data.status, 'CANCELLED');
    const back = await api('POST', `/invoicing/invoices/${copy.data.id}/reset-to-draft`, { ...A(), body: {} });
    ok(back, 'reset to draft');
    assert.equal(back.data.status, 'DRAFT');
    assert.equal(back.data.cancelReason ?? null, null);
    assert.equal((await postInvoice(copy.data.id)).status, 'POSTED', 'the reopened draft posts');
    const c2 = await api('POST', `/invoicing/invoices/${copy.data.id}/cancel`, { ...A(), body: { version: (await getInvoice(copy.data.id)).version, reason: 'Uji batal setelah posting' } });
    ok(c2, 'cancel posted');
    const reset2 = await api('POST', `/invoicing/invoices/${copy.data.id}/reset-to-draft`, { ...A(), body: {} });
    status(reset2, 400, 'posted then cancelled');
    assert.match(JSON.stringify(reset2.data), /Duplicate/);
    // e-Faktur: a document with an NSFP / export is never reopened
    const efaktur = await mkInvoice({ documentType: 'CUSTOMER_INVOICE', partnerId: ctx.customer, lines: [{ description: 'Jasa E', quantity: 1, unitPrice: 100 }] });
    ok(await api('POST', `/invoicing/invoices/${efaktur.id}/cancel`, { ...A(), body: { version: efaktur.version, reason: 'Uji efaktur reset' } }), 'cancel');
    await prisma.invoice.update({ where: { id: efaktur.id }, data: { efakturExportedAt: new Date() } });
    status(await api('POST', `/invoicing/invoices/${efaktur.id}/reset-to-draft`, { ...A(), body: {} }), 400, 'exported to e-Faktur');
    await prisma.invoice.update({ where: { id: efaktur.id }, data: { efakturExportedAt: null } });
  });

  await t.test('9. Journal entries: analytic distribution, delete, duplicate, reset to draft, reversal date and lock dates', async () => {
    const plan = await api('POST', '/accounting/analytic/plans', { ...A(), body: { name: `Plan Audit ${TAG}` } });
    ok(plan, 'plan');
    const analytic = await api('POST', '/accounting/analytic/accounts', { ...A(), body: { planId: plan.data.id, name: `Proyek Audit ${TAG}` } });
    ok(analytic, 'analytic account');
    const aId = analytic.data.id;

    status(await api('POST', '/accounting/entries', { ...A(), body: { journalId: ctx.misc, date: `${YEAR}-02-10`, reference: `Uji audit ${TAG}`, lines: [{ accountId: ctx.expense, label: 'x', debit: 10, credit: 0, analyticDistribution: { [randomUUID()]: 100 } }, { accountId: ctx.cash, label: 'y', debit: 0, credit: 10 }] } }), 400, 'unknown analytic account');
    status(await api('POST', '/accounting/entries', { ...A(), body: { journalId: ctx.misc, date: `${YEAR}-02-10`, reference: `Uji audit ${TAG}`, lines: [{ accountId: ctx.expense, label: 'x', debit: 10, credit: 0, analyticDistribution: { [aId]: 150 } }, { accountId: ctx.cash, label: 'y', debit: 0, credit: 10 }] } }), 400, 'more than 100 percent');

    const entry = await mkEntry({
      lines: [
        { accountId: ctx.expense, label: 'Beban proyek', debit: 1000, credit: 0, analyticDistribution: { [aId]: 60 } },
        { accountId: ctx.cash, label: 'Kas', debit: 0, credit: 1000 },
      ],
    });
    assert.deepEqual(entry.lines[0].analyticDistribution, { [aId]: 60 });
    assert.equal(entry.lines[1].analyticDistribution, null);

    // delete: draft only
    const extra = await mkEntry();
    const del = await api('DELETE', `/accounting/entries/${extra.id}`, A());
    ok(del, 'delete draft entry');
    assert.deepEqual(del.data, { id: extra.id, deleted: true });
    status(await api('GET', `/accounting/entries/${extra.id}`, A()), 404, 'gone');
    status(await api('DELETE', `/accounting/entries/${entry.id}`, { token: ctx.staff }), 403, 'needs accounting.entries.create');

    // duplicate keeps the distribution and dates the copy today
    const copy = await api('POST', `/accounting/entries/${entry.id}/duplicate`, A());
    ok(copy, 'duplicate entry');
    ctx.entries.push(copy.data.id);
    assert.equal(copy.data.status, 'DRAFT');
    assert.equal(copy.data.date, TODAY);
    assert.equal(copy.data.entryNumber, null);
    assert.deepEqual(copy.data.lines[0].analyticDistribution, { [aId]: 60 });

    // posting passes the distribution to the ledger: analytic lines at 60 percent
    const posted = await api('POST', `/accounting/entries/${entry.id}/post`, { ...A(), body: { version: entry.version } });
    ok(posted, 'post');
    status(await api('DELETE', `/accounting/entries/${entry.id}`, A()), 400, 'a posted entry cannot be deleted');
    const rows = await prisma.analyticLine.findMany({ where: { entryId: posted.data.journalEntries[0].id } });
    assert.equal(rows.length, 1);
    assert.equal(rows[0].accountId, aId);
    assert.equal(Number(rows[0].percent), 60);
    assert.equal(Math.abs(Number(rows[0].amount)), 600, '60 percent of 1000');

    // reset to draft: a cancelled draft only
    status(await api('POST', `/accounting/entries/${copy.data.id}/reset-to-draft`, { ...A(), body: {} }), 409, 'not cancelled');
    ok(await api('POST', `/accounting/entries/${copy.data.id}/cancel`, { ...A(), body: { version: copy.data.version } }), 'cancel draft');
    const reopened = await api('POST', `/accounting/entries/${copy.data.id}/reset-to-draft`, { ...A(), body: {} });
    ok(reopened, 'reset to draft');
    assert.equal(reopened.data.status, 'DRAFT');
    status(await api('POST', `/accounting/entries/${entry.id}/reset-to-draft`, { ...A(), body: {} }), 409, 'posted entries are reversed, not reopened');

    // reversal date: validated, default today, honoured, and the lock dates apply to it
    const live = await getEntry(entry.id);
    status(await api('POST', `/accounting/entries/${entry.id}/reverse`, { ...A(), body: { version: live.version, reason: 'Uji tanggal', date: 'bukan-tanggal' } }), 400, 'invalid date');
    ok(await api('PUT', '/accounting/lock-dates', { ...A(), body: { fiscalLockDate: `${YEAR}-01-31` } }), 'lock January');
    const locked = await api('POST', `/accounting/entries/${entry.id}/reverse`, { ...A(), body: { version: live.version, reason: 'Uji tanggal terkunci', date: `${YEAR}-01-15` } });
    status(locked, 400, 'reversal date inside the lock');
    assert.match(JSON.stringify(locked.data), /lock date/);
    ok(await api('PUT', '/accounting/lock-dates', { ...A(), body: { fiscalLockDate: null } }), 'unlock');
    const reversed = await api('POST', `/accounting/entries/${entry.id}/reverse`, { ...A(), body: { version: live.version, reason: 'Uji tanggal', date: `${YEAR}-03-05` } });
    ok(reversed, 'reverse on a chosen date');
    assert.equal(reversed.data.status, 'REVERSED');
    const mirror = reversed.data.journalEntries.find((e) => e.reversalOfId);
    assert.ok(mirror, 'a mirror entry exists');
    assert.equal(String(mirror.date).slice(0, 10), `${YEAR}-03-05`);

    // without a date the mirror is dated today
    const second = await mkEntry();
    const sp = await api('POST', `/accounting/entries/${second.id}/post`, { ...A(), body: { version: second.version } });
    ok(sp, 'post second');
    const rev2 = await api('POST', `/accounting/entries/${second.id}/reverse`, { ...A(), body: { version: sp.data.version, reason: 'Uji tanggal default' } });
    ok(rev2, 'reverse today');
    assert.equal(String(rev2.data.journalEntries.find((e) => e.reversalOfId).date).slice(0, 10), TODAY);
  });

  await t.test('10. Open credit notes are netted in the overview and the contact summary', async () => {
    const partner = await mkContact({ isVendor: false });
    const before = (await api('GET', '/invoicing/overview', A())).data;
    const inv = await mkInvoice({ documentType: 'CUSTOMER_INVOICE', partnerId: partner, invoiceDate: TODAY, lines: [{ description: 'Jasa', quantity: 1, unitPrice: 100000 }] });
    await postInvoice(inv.id);
    const pay = await api('POST', '/invoicing/payments', { ...A(), body: { idempotencyKey: randomUUID(), journalId: ctx.bnk, method: 'BANK_TRANSFER', allocations: [{ invoiceId: inv.id, amount: 100000 }] } });
    ok(pay, 'pay in full');
    const afterPay = (await api('GET', '/invoicing/overview', A())).data;
    assert.equal(Number(afterPay.receivableDue), Number(before.receivableDue), 'a paid invoice owes nothing');

    // The credit note of a paid invoice has nothing to settle: it stays open and reduces what the customer owes
    const cn = await api('POST', `/invoicing/invoices/${inv.id}/credit-note`, A());
    ok(cn, 'credit note');
    ctx.invoices.push(cn.data.invoice.id);
    await postInvoice(cn.data.invoice.id);
    const after = (await api('GET', '/invoicing/overview', A())).data;
    assert.equal(Number(after.receivableDue), Number(before.receivableDue) - 100000, 'the open credit note is netted');
    const summary = (await api('GET', `/invoicing/integrations/contacts/${partner}`, A())).data;
    assert.equal(Number(summary.receivableDue), -100000, 'contact summary nets the open credit note too');
    const second = await mkInvoice({ documentType: 'CUSTOMER_INVOICE', partnerId: partner, invoiceDate: TODAY, lines: [{ description: 'Jasa 2', quantity: 1, unitPrice: 30000 }] });
    await postInvoice(second.id);
    assert.equal(Number((await api('GET', `/invoicing/integrations/contacts/${partner}`, A())).data.receivableDue), -70000);
  });

  await t.test('11. Recording an NTPN settles the certificate even when the client resends status POSTED', async () => {
    const bill = await mkInvoice({ documentType: 'VENDOR_BILL', partnerId: ctx.vendor, invoiceDate: TODAY, vendorReference: `NT-${TAG}`, lines: [{ description: 'Jasa NTPN', quantity: 1, unitPrice: 2000000, withholdingTaxCodeId: ctx.pph23 }] });
    const posted = await postInvoice(bill.id);
    const cert = posted.withholdingCertificates[0];
    assert.equal(cert.status, 'POSTED');
    const ntpn = `9Z1B2C3D4E5${TAG.padEnd(5, '0').slice(0, 5)}`;
    const patched = await api('PATCH', `/invoicing/withholding-certificates/${cert.id}`, { ...A(), body: { status: 'POSTED', ntpn } });
    ok(patched, 'patch with the unchanged status');
    assert.equal(patched.data.status, 'SETTLED');
    assert.equal(patched.data.ntpn, ntpn);
    assert.ok(patched.data.settledAt);
  });

  await t.test('12. Profit and loss with comparison returns the comparison totals', async () => {
    const r = await api('GET', `/accounting/reports/profit-loss?dateFrom=${YEAR}-02-01&dateTo=${YEAR}-02-28&compare=true`, A());
    ok(r, 'P&L');
    assert.equal(typeof r.data.compareTotalIncome, 'string');
    assert.equal(typeof r.data.compareTotalExpense, 'string');
    assert.equal(Number(r.data.compareNetProfit), Number(r.data.compareTotalIncome) - Number(r.data.compareTotalExpense));
    const plain = await api('GET', `/accounting/reports/profit-loss?dateFrom=${YEAR}-02-01&dateTo=${YEAR}-02-28`, A());
    ok(plain, 'P&L without comparison');
    assert.equal(plain.data.compareTotalIncome, null);
    assert.equal(plain.data.compareTotalExpense, null);
  });

  await t.test('13. Navigation: Invoicing and Accounting menus are dropdown groups; children keep their permissions', async () => {
    const nav = async (token) => {
      const r = await api('GET', '/modules/navigation', { token });
      ok(r, 'navigation');
      return r.data;
    };
    const full = await nav(ctx.admin);
    const group = (id) => full.find((n) => n.id === id);
    const labels = (id) => group(id)?.children?.map((c) => c.label);
    assert.deepEqual(labels('invoicing-customers-group'), ['Invoices', 'Credit Notes', 'Payments']);
    assert.deepEqual(labels('invoicing-vendors-group'), ['Bills', 'Payments']);
    assert.deepEqual(labels('invoicing-tax-reporting-group'), ['e-Faktur', 'Bukti Potong (PPh)', 'Reporting']);
    assert.ok(group('invoicing-configuration-group'));
    assert.deepEqual(labels('accounting-accounting-group').slice(0, 3), ['Journal Entries', 'Bank & Cash', 'Reconciliation']);
    assert.ok(labels('accounting-accounting-group').includes('Follow-ups'));
    assert.ok(labels('accounting-reporting-group').includes('Financial Reports'));
    assert.ok(group('accounting-configuration-group'));
    // all former paths survive
    const paths = full.flatMap((n) => [n.path, ...(n.children ?? []).map((c) => c.path)]);
    for (const p of ['/invoicing/customer-invoices', '/invoicing/vendor-bills', '/invoicing/payments', '/invoicing/credit-notes', '/invoicing/efaktur', '/invoicing/bukti-potong', '/invoicing/reporting', '/invoicing/configuration', '/invoicing/payment-terms', '/accounting/entries', '/accounting/accounts', '/accounting/ledger', '/accounting/bank', '/accounting/reconciliation', '/accounting/matching', '/accounting/reports', '/accounting/analytic', '/accounting/analytic/report', '/accounting/follow-ups', '/accounting/periods', '/accounting/configuration']) {
      assert.ok(paths.includes(p), `${p} is still reachable`);
    }
    // a reader of invoices only does not see the Payments or Reporting entries
    const reader = await nav(ctx.staff);
    const readerChildren = reader.filter((n) => n.id.startsWith('invoicing-')).flatMap((n) => n.children ?? []).map((c) => c.id);
    assert.ok(readerChildren.includes('invoicing-customer-invoices'));
    assert.ok(!readerChildren.includes('invoicing-payments'), 'payments need invoicing.payments.read');
    assert.ok(!readerChildren.includes('invoicing-reporting'), 'reporting needs invoicing.reports.read');
    assert.ok(!reader.some((n) => n.id === 'accounting-accounting-group'), 'accounting needs accounting.read');
  });
});
