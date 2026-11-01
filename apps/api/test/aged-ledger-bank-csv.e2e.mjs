// Phase 18.4c — Aged Receivable/Payable Buckets, Partner Ledger & Bank Statement CSV Import (BCA/Mandiri/BRI) E2E suite.
//
// Runs against an API instance connected to an ISOLATED database:
//   DATABASE_URL=...nusa_erp_test PORT=4100 node dist/main.js
//   DATABASE_URL=...nusa_erp_test API_URL=http://127.0.0.1:4100/api/v1 node --test test/aged-ledger-bank-csv.e2e.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { PrismaClient } from '@prisma/client';

const BASE_URL = process.env.API_URL || 'http://127.0.0.1:4100/api/v1';
if (!/_test\b|_test\?/.test(process.env.DATABASE_URL || '')) {
  throw new Error('aged-ledger-bank-csv.e2e.mjs refuses to run: DATABASE_URL must point to an isolated *_test database.');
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

test('Nusa ERP — Aged AR/AP Buckets, Partner Ledger & Bank Statement CSV Import E2E (Phase 18.4c)', async (t) => {
  const ctx = {
    contacts: [],
    invoices: [],
    journalEntries: [],
    statementLines: [],
  };

  t.after(async () => {
    await prisma.bankStatementLine.deleteMany({ where: { id: { in: ctx.statementLines } } });
    await prisma.journalEntryLine.deleteMany({ where: { entryId: { in: ctx.journalEntries } } });
    await prisma.journalEntry.deleteMany({ where: { id: { in: ctx.journalEntries } } });
    await prisma.invoiceLine.deleteMany({ where: { invoiceId: { in: ctx.invoices } } });
    await prisma.invoice.deleteMany({ where: { id: { in: ctx.invoices } } });
    await prisma.contact.deleteMany({ where: { id: { in: ctx.contacts } } });
    await prisma.$disconnect();
  });

  const A = () => ({ token: ctx.admin });

  await t.test('1. Setup session & ensure Invoicing + Accounting modules are installed', async () => {
    const admin = (await api('POST', '/auth/login', { body: { email: 'admin@nusa.erp', password: 'Admin123!' } })).data;
    ctx.admin = admin.token;
    ctx.tenantId = admin.session.tenant.id;
    ctx.hq = admin.session.activeCompany.id;

    for (const moduleId of ['contacts', 'products', 'invoicing', 'accounting']) {
      await prisma.moduleInstallation.upsert({
        where: { tenantId_moduleId: { tenantId: ctx.tenantId, moduleId } },
        create: { tenantId: ctx.tenantId, moduleId, status: 'INSTALLED', installedVersion: '1.0.0' },
        update: { status: 'INSTALLED' },
      });
    }
  });

  await t.test('2. Create Customer & Vendor contacts and post multi-date invoices/bills across all 5 aging buckets', async () => {
    const customer = await prisma.contact.create({
      data: {
        tenantId: ctx.tenantId,
        companyId: ctx.hq,
        type: 'COMPANY',
        name: `PT Pelanggan Makmur ${TAG}`,
        isCustomer: true,
        isVendor: false,
      },
    });
    ctx.customerId = customer.id;
    ctx.contacts.push(customer.id);

    const vendor = await prisma.contact.create({
      data: {
        tenantId: ctx.tenantId,
        companyId: ctx.hq,
        type: 'COMPANY',
        name: `PT Vendor Sentosa ${TAG}`,
        isCustomer: false,
        isVendor: true,
      },
    });
    ctx.vendorId = vendor.id;
    ctx.contacts.push(vendor.id);

    // Aging relative to asOf = 2026-10-30:
    // 1) dueDate = 2026-11-10 (Current / Not Due) -> Rp 1,000,000
    // 2) dueDate = 2026-10-15 (15 days overdue -> days1To30) -> Rp 2,000,000
    // 3) dueDate = 2026-09-15 (45 days overdue -> days31To60) -> Rp 3,000,000
    // 4) dueDate = 2026-08-15 (76 days overdue -> days61To90) -> Rp 4,000,000
    // 5) dueDate = 2026-06-15 (137 days overdue -> daysOver90) -> Rp 5,000,000
    const specs = [
      { invoiceDate: '2026-10-25', dueDate: '2026-11-10', price: 1000000, desc: 'Inv Current' },
      { invoiceDate: '2026-10-01', dueDate: '2026-10-15', price: 2000000, desc: 'Inv 1-30d' },
      { invoiceDate: '2026-09-01', dueDate: '2026-09-15', price: 3000000, desc: 'Inv 31-60d' },
      { invoiceDate: '2026-08-01', dueDate: '2026-08-15', price: 4000000, desc: 'Inv 61-90d' },
      { invoiceDate: '2026-06-01', dueDate: '2026-06-15', price: 5000000, desc: 'Inv >90d' },
    ];

    for (const s of specs) {
      const created = await api('POST', '/invoicing/invoices', {
        ...A(),
        body: {
          documentType: 'CUSTOMER_INVOICE',
          partnerId: ctx.customerId,
          invoiceDate: s.invoiceDate,
          dueDate: s.dueDate,
          lines: [{ description: s.desc, quantity: 1, unitPrice: s.price, discountPercent: 0 }],
        },
      });
      ok(created, `create customer invoice ${s.desc}`);
      ctx.invoices.push(created.data.id);

      const posted = await api('POST', `/invoicing/invoices/${created.data.id}/post`, {
        ...A(),
        body: { version: created.data.version },
      });
      ok(posted, `post customer invoice ${s.desc}`);
      for (const je of posted.data.journalEntries || []) ctx.journalEntries.push(je.id);
    }

    // Vendor bill overdue by 20 days as of 2026-10-30 (dueDate = 2026-10-10) -> Rp 1,500,000
    const vBill = await api('POST', '/invoicing/invoices', {
      ...A(),
      body: {
        documentType: 'VENDOR_BILL',
        partnerId: ctx.vendorId,
        invoiceDate: '2026-09-25',
        dueDate: '2026-10-10',
        lines: [{ description: 'Vendor Bill 1-30d', quantity: 1, unitPrice: 1500000, discountPercent: 0 }],
      },
    });
    ok(vBill, 'create vendor bill');
    ctx.invoices.push(vBill.data.id);

    const vBillPosted = await api('POST', `/invoicing/invoices/${vBill.data.id}/post`, {
      ...A(),
      body: { version: vBill.data.version },
    });
    ok(vBillPosted, 'post vendor bill');
    for (const je of vBillPosted.data.journalEntries || []) ctx.journalEntries.push(je.id);
  });

  await t.test('3. Verify Aged Receivable & Payable buckets (Invoicing & Accounting endpoints)', async () => {
    const ar = await api('GET', '/invoicing/reports/aged-balances?side=CUSTOMER&asOf=2026-10-30', A());
    ok(ar, 'GET /invoicing/reports/aged-balances');
    assert.equal(ar.data.asOf, '2026-10-30');
    assert.equal(ar.data.side, 'CUSTOMER');

    const row = ar.data.rows.find((r) => r.partnerId === ctx.customerId);
    assert.ok(row, 'Customer row present in aged balances');
    assert.equal(row.documentCount, 5);
    assert.equal(row.current, '1000000.00');
    assert.equal(row.days1To30, '2000000.00');
    assert.equal(row.days31To60, '3000000.00');
    assert.equal(row.days61To90, '4000000.00');
    assert.equal(row.daysOver90, '5000000.00');
    assert.equal(row.overdueAmount, '14000000.00');
    assert.equal(row.amountDue, '15000000.00');

    // Backward-compatible partner-balances endpoint
    const pb = await api('GET', '/invoicing/reports/partner-balances?side=CUSTOMER&asOf=2026-10-30', A());
    ok(pb, 'GET /invoicing/reports/partner-balances');
    const pbRow = pb.data.find((r) => r.partnerId === ctx.customerId);
    assert.ok(pbRow);
    assert.equal(pbRow.daysOver90, '5000000.00');

    // Accounting endpoint for Vendor Payables
    const ap = await api('GET', '/accounting/reports/aged-balances?side=VENDOR&asOf=2026-10-30', A());
    ok(ap, 'GET /accounting/reports/aged-balances');
    const vRow = ap.data.rows.find((r) => r.partnerId === ctx.vendorId);
    assert.ok(vRow, 'Vendor row present in aged payables');
    assert.equal(vRow.days1To30, '1500000.00');
    assert.equal(vRow.overdueAmount, '1500000.00');
    assert.equal(vRow.amountDue, '1500000.00');
  });

  await t.test('4. Verify Partner Ledger opening balance, chronological lines & running balance', async () => {
    const plg = await api(
      'GET',
      `/accounting/reports/partner-ledger?side=CUSTOMER&partnerId=${ctx.customerId}&dateFrom=2026-09-01&dateTo=2026-10-30`,
      A(),
    );
    ok(plg, 'GET /accounting/reports/partner-ledger');
    assert.equal(plg.data.partners.length, 1);
    const p = plg.data.partners[0];
    assert.equal(p.partnerId, ctx.customerId);
    // Prior to 2026-09-01: 2026-06-01 (5,000,000) + 2026-08-01 (4,000,000) = 9,000,000.00
    assert.equal(p.openingBalance, '9000000.00');
    assert.equal(p.periodDebit, '6000000.00');
    assert.equal(p.periodCredit, '0.00');
    assert.equal(p.closingBalance, '15000000.00');
    assert.equal(p.lines.length, 3);
    assert.equal(p.lines[0].runningBalance, '12000000.00');
    assert.equal(p.lines[1].runningBalance, '14000000.00');
    assert.equal(p.lines[2].runningBalance, '15000000.00');
  });

  await t.test('5. Import BCA CSV Bank Statement (dryRun preview + commit)', async () => {
    const journalsRes = await api('GET', '/accounting/journals', A());
    ok(journalsRes, 'GET /accounting/journals');
    const bnk = journalsRes.data.find((j) => j.type === 'BANK');
    assert.ok(bnk, 'Default BANK journal exists');
    ctx.bankJournalId = bnk.id;

    const bcaCsv = [
      'No. Rekening,1234567890',
      'Periode,01/10/2026 - 31/10/2026',
      'Mata Uang,IDR',
      'Tanggal Transaksi,Keterangan,Cabang,Jumlah,Saldo',
      `15/10,"TRSF E-BANKING CR PT PELANGGAN ${TAG}",0000,"1.000.000,00 CR","11.000.000,00"`,
      `16/10,"BYR VIA E-BANKING DB PT VENDOR ${TAG}",0000,"450.000,00 DB","10.550.000,00"`,
      'PEND,"TRANSAKSI PENDING",0000,"100.000,00 DB","10.450.000,00"',
    ].join('\n');

    const preview = await api('POST', '/accounting/bank/import-csv', {
      ...A(),
      body: {
        journalId: ctx.bankJournalId,
        csvText: bcaCsv,
        preset: 'AUTO',
        yearHint: 2026,
        dryRun: true,
      },
    });
    ok(preview, 'BCA CSV dryRun preview');
    assert.equal(preview.data.detectedPreset, 'BCA');
    assert.equal(preview.data.parsedLines.length, 2);
    assert.equal(preview.data.parsedLines[0].transactionDate, '2026-10-15');
    assert.equal(preview.data.parsedLines[0].amount, 1000000);
    assert.equal(preview.data.parsedLines[1].transactionDate, '2026-10-16');
    assert.equal(preview.data.parsedLines[1].amount, -450000);
    assert.equal(preview.data.created.length, 0);

    const commit = await api('POST', '/accounting/bank/import-csv', {
      ...A(),
      body: {
        journalId: ctx.bankJournalId,
        csvText: bcaCsv,
        preset: 'AUTO',
        yearHint: 2026,
        dryRun: false,
      },
    });
    ok(commit, 'BCA CSV commit import');
    assert.equal(commit.data.created.length, 2);
    for (const row of commit.data.created) ctx.statementLines.push(row.id);
  });

  await t.test('6. Import Bank Mandiri & BRI CSV Bank Statements', async () => {
    const mandiriCsv = [
      'Account No,Date,Description,Reference No,Debit,Credit,Balance',
      `14000998877,2026-10-18,MCM INWARD TRF PELANGGAN ${TAG},MDR-REF-${TAG}-1,0.00,2500000.00,13050000.00`,
      `14000998877,2026-10-19,BIAYA ADMIN MANDIRI ${TAG},MDR-REF-${TAG}-2,25000.00,0.00,13025000.00`,
    ].join('\n');

    const mdrRes = await api('POST', '/accounting/bank/import-csv', {
      ...A(),
      body: {
        journalId: ctx.bankJournalId,
        csvText: mandiriCsv,
        preset: 'AUTO',
        dryRun: false,
      },
    });
    ok(mdrRes, 'Mandiri CSV import');
    assert.equal(mdrRes.data.detectedPreset, 'MANDIRI');
    assert.equal(mdrRes.data.created.length, 2);
    assert.equal(mdrRes.data.created[0].amount, '2500000.00');
    assert.equal(mdrRes.data.created[1].amount, '-25000.00');
    for (const row of mdrRes.data.created) ctx.statementLines.push(row.id);

    const briCsv = [
      'Tanggal Transaksi;Uraian Transaksi;No. Referensi;Mutasi Debet;Mutasi Kredit;Saldo',
      `20/10/2026;TRANSFER MASUK BRI ${TAG};BRI-REF-${TAG}-1;0,00;1.800.000,00;14.825.000,00`,
      `21/10/2026;PEMBAYARAN SUPPLIER BRI ${TAG};BRI-REF-${TAG}-2;600.000,00;0,00;14.225.000,00`,
    ].join('\n');

    const briRes = await api('POST', '/accounting/bank/import-csv', {
      ...A(),
      body: {
        journalId: ctx.bankJournalId,
        csvText: briCsv,
        preset: 'AUTO',
        dryRun: false,
      },
    });
    ok(briRes, 'BRI CSV import');
    assert.equal(briRes.data.detectedPreset, 'BRI');
    assert.equal(briRes.data.created.length, 2);
    assert.equal(briRes.data.created[0].amount, '1800000.00');
    assert.equal(briRes.data.created[1].amount, '-600000.00');
    for (const row of briRes.data.created) ctx.statementLines.push(row.id);
  });
});
