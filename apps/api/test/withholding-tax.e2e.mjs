// Phase 18.4a — PPh Withholding (PPh 23, 4(2), 21, 22) & Register Bukti Potong E2E suite.
//
// Runs against an API instance connected to an ISOLATED database:
//   DATABASE_URL=...nusa_erp_test PORT=4100 node dist/main.js
//   DATABASE_URL=...nusa_erp_test API_URL=http://127.0.0.1:4100/api/v1 node --test test/withholding-tax.e2e.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { PrismaClient } from '@prisma/client';

const BASE_URL = process.env.API_URL || 'http://127.0.0.1:4100/api/v1';
if (!/_test\b|_test\?/.test(process.env.DATABASE_URL || '')) {
  throw new Error('withholding-tax.e2e.mjs refuses to run: DATABASE_URL must point to an isolated *_test database.');
}

const prisma = new PrismaClient();
const TAG = Date.now().toString(36).slice(-5).toUpperCase();
const TODAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date());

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
const rejects = (r, status, pattern, msg) => {
  assert.equal(r.status, status, `${msg}: expected ${status}, got ${r.status} ${JSON.stringify(r.data)}`);
  if (pattern) assert.match(JSON.stringify(r.data), pattern, msg);
};

test('Nusa ERP — PPh Withholding & Register Bukti Potong E2E (Phase 18.4a)', async (t) => {
  const ctx = { invoices: [], contacts: [], whtCodes: [] };

  t.after(async () => {
    await prisma.withholdingCertificate.deleteMany({ where: { invoiceId: { in: ctx.invoices } } });
    await prisma.documentAllocation.deleteMany({ where: { OR: [{ invoiceId: { in: ctx.invoices } }, { creditNoteId: { in: ctx.invoices } }] } });
    await prisma.journalEntryLine.deleteMany({ where: { entry: { invoiceId: { in: ctx.invoices } } } });
    await prisma.journalEntry.updateMany({ where: { invoiceId: { in: ctx.invoices } }, data: { reversalOfId: null } });
    await prisma.journalEntry.deleteMany({ where: { invoiceId: { in: ctx.invoices } } });
    await prisma.invoice.deleteMany({ where: { id: { in: ctx.invoices } } });
    await prisma.withholdingTaxCode.deleteMany({ where: { id: { in: ctx.whtCodes } } });
    await prisma.contact.deleteMany({ where: { id: { in: ctx.contacts } } });
    if (ctx.hq && ctx.originalProfile) {
      await prisma.company.update({ where: { id: ctx.hq }, data: ctx.originalProfile });
    }
    await prisma.$disconnect();
  });

  const A = () => ({ token: ctx.admin });
  const vatCode = (c) => ctx.vatCodes.find((x) => x.code === c).id;
  const whtCode = (c) => ctx.withholdingCodes.find((x) => x.code === c).id;

  await t.test('1. Setup & seeded withholding tax codes (PPh 23, 4(2), 21, 22)', async () => {
    const admin = (await api('POST', '/auth/login', { body: { email: 'admin@nusa.erp', password: 'Admin123!' } })).data;
    ctx.admin = admin.token;
    ctx.tenantId = admin.session.tenant.id;
    ctx.hq = admin.session.activeCompany.id;
    const hq = await prisma.company.findUniqueOrThrow({ where: { id: ctx.hq } });
    ctx.originalProfile = { npwp: hq.npwp, nitku: hq.nitku, isPkp: hq.isPkp };

    await prisma.moduleInstallation.updateMany({
      where: { tenantId: ctx.tenantId, moduleId: 'invoicing' },
      data: { status: 'INSTALLED' },
    });
    ok(
      await api('PATCH', `/companies/${ctx.hq}`, {
        ...A(),
        body: { npwp: '0012345678901000', nitku: '0012345678901000000001', isPkp: true },
      }),
      'set PKP company',
    );

    const vatRes = await api('GET', '/taxes', A());
    ok(vatRes, 'list VAT taxes');
    ctx.vatCodes = vatRes.data;

    const whtRes = await api('GET', '/taxes/withholding', A());
    ok(whtRes, 'list withholding taxes');
    ctx.withholdingCodes = whtRes.data;

    for (const expected of ['PPH23-JASA', 'PPH23-SEWA', 'PPH42-SEWA', 'PPH21-AHLI', 'PPH23-DIPOTONG', 'PPH42-DIPOTONG']) {
      assert.ok(ctx.withholdingCodes.some((c) => c.code === expected), `expected default withholding code ${expected}`);
    }

    // Create custom PPh 22 code
    const custom = await api('POST', '/taxes/withholding', {
      ...A(),
      body: {
        code: `PPH22-${TAG}`,
        name: 'PPh 22 Bendahara 1,5%',
        taxType: 'PPH_22',
        taxObjectCode: '22-100-01',
        scope: 'SALE',
        rate: 1.5,
      },
    });
    ok(custom, 'create custom withholding tax code');
    ctx.whtCodes.push(custom.data.id);
    assert.equal(custom.data.rate, '1.50');

    // Create vendor and customer contacts with NPWP
    const vendor = await prisma.contact.create({
      data: {
        tenantId: ctx.tenantId,
        companyId: ctx.hq,
        type: 'COMPANY',
        name: `PT Konsultan Teknis ${TAG}`,
        isVendor: true,
        taxIdType: 'NPWP',
        taxIdNumber: '0011223344556000',
        nitku: '0011223344556000000001',
        isPkp: true,
      },
    });
    ctx.contacts.push(vendor.id);
    ctx.vendorId = vendor.id;

    const customer = await prisma.contact.create({
      data: {
        tenantId: ctx.tenantId,
        companyId: ctx.hq,
        type: 'COMPANY',
        name: `PT Korporasi Pemotong ${TAG}`,
        isCustomer: true,
        taxIdType: 'NPWP',
        taxIdNumber: '0099887766554000',
        nitku: '0099887766554000000001',
        isPkp: true,
      },
    });
    ctx.contacts.push(customer.id);
    ctx.customerId = customer.id;
  });

  await t.test('2. Vendor Bill with PPN 12% (DPP 11/12) + PPh 23 (2%) → Ledger & Bukti Potong', async () => {
    const createRes = await api('POST', '/invoicing/invoices', {
      ...A(),
      body: {
        documentType: 'VENDOR_BILL',
        partnerId: ctx.vendorId,
        invoiceDate: TODAY,
        vendorReference: `INV-VND-${TAG}-1`,
        lines: [
          {
            description: 'Jasa Konsultasi IT',
            quantity: 1,
            unitPrice: 10000000,
            taxCodeId: vatCode('PPN12-M'),
            withholdingTaxCodeId: whtCode('PPH23-JASA'),
          },
        ],
      },
    });
    ok(createRes, 'create vendor bill with PPh 23');
    const bill = createRes.data;
    ctx.invoices.push(bill.id);
    ctx.bill23Id = bill.id;

    assert.equal(bill.untaxedTotal, '10000000.00');
    assert.equal(bill.taxTotal, '1100000.00');
    assert.equal(bill.withholdingTaxTotal, '200000.00');
    assert.equal(bill.totalAmount, '10900000.00', '10.000.000 + 1.100.000 − 200.000 = 10.900.000 net payable');

    const postRes = await api('POST', `/invoicing/invoices/${bill.id}/post`, {
      ...A(),
      body: { version: bill.version },
    });
    ok(postRes, 'post vendor bill');
    const posted = postRes.data;

    // Verify journal entry lines: Dr Expense 10M, Dr PPN Masukan 1.1M, Cr Utang PPh 23 (2320) 200k, Cr Utang Usaha (2100) 10.9M
    assert.equal(posted.journalEntries.length, 1);
    const jLines = posted.journalEntries[0].lines;
    const byCode = Object.fromEntries(jLines.map((l) => [l.accountCode, l]));
    assert.equal(byCode['5100'].debit, '10000000.00');
    assert.equal(byCode['1410'].debit, '1100000.00');
    assert.equal(byCode['2320'].credit, '200000.00', 'Utang PPh Pasal 23 credited');
    assert.equal(byCode['2100'].credit, '10900000.00', 'Utang Usaha net of PPh 23');

    // Verify Bukti Potong auto-generated
    assert.equal(posted.withholdingCertificates.length, 1);
    const cert = posted.withholdingCertificates[0];
    ctx.cert23Id = cert.id;
    assert.match(cert.certificateNumber, /^BUPOT\/\d{4}\/\d{6}$/);
    assert.equal(cert.direction, 'OUTBOUND_VENDOR');
    assert.equal(cert.status, 'POSTED');
    assert.equal(cert.taxType, 'PPH_23');
    assert.equal(cert.taxObjectCode, '24-104-01');
    assert.equal(cert.grossAmount, '10000000.00');
    assert.equal(cert.taxAmount, '200000.00');
    assert.equal(cert.partnerTaxIdSnapshot, '0011223344556000');
  });

  await t.test('3. Vendor Bill with PPh Final 4(2) (10%) → Cr 2330 & Bukti Potong', async () => {
    const createRes = await api('POST', '/invoicing/invoices', {
      ...A(),
      body: {
        documentType: 'VENDOR_BILL',
        partnerId: ctx.vendorId,
        invoiceDate: TODAY,
        vendorReference: `INV-VND-${TAG}-2`,
        lines: [
          {
            description: 'Sewa Ruang Kantor',
            quantity: 1,
            unitPrice: 50000000,
            taxCodeId: vatCode('PPN12-M'),
            withholdingTaxCodeId: whtCode('PPH42-SEWA'),
          },
        ],
      },
    });
    ok(createRes, 'create vendor bill with PPh 4(2)');
    ctx.invoices.push(createRes.data.id);

    const postRes = await api('POST', `/invoicing/invoices/${createRes.data.id}/post`, {
      ...A(),
      body: { version: createRes.data.version },
    });
    ok(postRes, 'post vendor bill PPh 4(2)');
    const posted = postRes.data;
    assert.equal(posted.withholdingTaxTotal, '5000000.00');
    assert.equal(posted.totalAmount, '50500000.00');

    const byCode = Object.fromEntries(posted.journalEntries[0].lines.map((l) => [l.accountCode, l]));
    assert.equal(byCode['2330'].credit, '5000000.00', 'Utang PPh Final Pasal 4(2) credited');
    assert.equal(byCode['2100'].credit, '50500000.00');
    assert.equal(posted.withholdingCertificates[0].taxType, 'PPH_4_2');
  });

  await t.test('4. Customer Invoice with PPh 23 (2%) withheld by customer → Dr 1420 Prepaid PPh', async () => {
    const createRes = await api('POST', '/invoicing/invoices', {
      ...A(),
      body: {
        documentType: 'CUSTOMER_INVOICE',
        partnerId: ctx.customerId,
        invoiceDate: TODAY,
        lines: [
          {
            description: 'Jasa Implementasi ERP',
            quantity: 1,
            unitPrice: 20000000,
            taxCodeId: vatCode('PPN12-K'),
            withholdingTaxCodeId: whtCode('PPH23-DIPOTONG'),
          },
        ],
      },
    });
    ok(createRes, 'create customer invoice with PPh 23');
    ctx.invoices.push(createRes.data.id);
    ctx.custInvId = createRes.data.id;

    const postRes = await api('POST', `/invoicing/invoices/${createRes.data.id}/post`, {
      ...A(),
      body: { version: createRes.data.version },
    });
    ok(postRes, 'post customer invoice');
    const posted = postRes.data;
    assert.equal(posted.untaxedTotal, '20000000.00');
    assert.equal(posted.taxTotal, '2200000.00');
    assert.equal(posted.withholdingTaxTotal, '400000.00');
    assert.equal(posted.totalAmount, '21800000.00');

    const byCode = Object.fromEntries(posted.journalEntries[0].lines.map((l) => [l.accountCode, l]));
    assert.equal(byCode['1100'].debit, '21800000.00', 'Piutang Usaha net of customer PPh deduction');
    assert.equal(byCode['1420'].debit, '400000.00', 'PPh 23 Dibayar di Muka debited');
    assert.equal(byCode['4100'].credit, '20000000.00');
    assert.equal(byCode['2310'].credit, '2200000.00');

    assert.equal(posted.withholdingCertificates.length, 1);
    assert.equal(posted.withholdingCertificates[0].direction, 'INBOUND_CUSTOMER');
    assert.equal(posted.withholdingCertificates[0].taxAmount, '400000.00');
  });

  await t.test('5. Record NTPN on Bukti Potong & check SPT Masa Tax Period Summary', async () => {
    rejects(
      await api('PATCH', `/invoicing/withholding-certificates/${ctx.cert23Id}`, {
        ...A(),
        body: { ntpn: 'SHORT123' },
      }),
      400,
      /16/,
      'rejects invalid NTPN length',
    );

    const ntpn = `8A1B2C3D4E5${TAG.padEnd(5, '0').slice(0, 5)}`;
    const patchRes = await api('PATCH', `/invoicing/withholding-certificates/${ctx.cert23Id}`, {
      ...A(),
      body: {
        ntpn,
        settledAt: new Date().toISOString(),
        reportedPeriod: TODAY.slice(0, 7),
        notes: 'Disetor via e-Billing Mandiri',
      },
    });
    ok(patchRes, 'record NTPN on Bukti Potong');
    assert.equal(patchRes.data.ntpn, ntpn);
    assert.equal(patchRes.data.status, 'SETTLED');
    // Y: a settled certificate cannot go back to POSTED or lose its NTPN
    const down = await api('PATCH', `/invoicing/withholding-certificates/${ctx.cert23Id}`, { ...A(), body: { status: 'POSTED' } });
    assert.equal(down.status, 400, 'status cannot be lowered');
    const clear = await api('PATCH', `/invoicing/withholding-certificates/${ctx.cert23Id}`, { ...A(), body: { ntpn: '' } });
    assert.equal(clear.status, 400, 'NTPN cannot be cleared once settled');

    const summaryRes = await api('GET', `/invoicing/withholding-certificates/summary?from=${TODAY}&to=${TODAY}`, A());
    ok(summaryRes, 'get tax period summary');
    const sum = summaryRes.data;
    assert.ok(Number(sum.outboundWithholdingTotal) >= 5200000, 'outboundWithholdingTotal includes PPh 23 (200k) + PPh 4(2) (5M)');
    assert.ok(Number(sum.inboundWithholdingTotal) >= 400000, 'inboundWithholdingTotal includes customer PPh 23 (400k)');
  });

  await t.test('Y4. A certificate that was cancelled while an update waited is not settled afterwards', async () => {
    const all = (await api('GET', '/invoicing/withholding-certificates', A())).data;
    const open = all.find((c) => c.status === 'POSTED' && Number(c.taxAmount) > 0 && c.id !== ctx.cert23Id);
    assert.ok(open, 'a posted certificate of another invoice exists');
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    // the cancel of its invoice holds the certificate and commits while the update (which saw it as POSTED) waits for the row
    const canceller = prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM mod_invoicing_withholding_certificates WHERE id = ${open.id} FOR UPDATE`;
      await sleep(1500);
      await tx.withholdingCertificate.update({ where: { id: open.id }, data: { status: 'CANCELLED' } });
    }, { timeout: 20000 });
    await sleep(300);
    const res = await api('PATCH', `/invoicing/withholding-certificates/${open.id}`, { ...A(), body: { ntpn: `7Z1B2C3D4E5${TAG.padEnd(5, '0').slice(0, 5)}` } });
    await canceller;
    try {
      assert.equal(res.status, 409, `the update is refused (got ${res.status})`);
      const after = await prisma.withholdingCertificate.findUniqueOrThrow({ where: { id: open.id } });
      assert.equal(after.status, 'CANCELLED', 'the cancelled certificate stays cancelled');
      assert.equal(after.ntpn, null, 'no NTPN was written');
    } finally {
      await prisma.withholdingCertificate.update({ where: { id: open.id }, data: { status: 'POSTED' } });
    }
  });

  await t.test('6. Cancelling an invoice cancels its Bukti Potong certificate', async () => {
    const cur = (await api('GET', `/invoicing/invoices/${ctx.custInvId}`, A())).data;
    const cancelRes = await api('POST', `/invoicing/invoices/${ctx.custInvId}/cancel`, {
      ...A(),
      body: { version: cur.version, reason: 'Koreksi invoice pelanggan' },
    });
    ok(cancelRes, 'cancel customer invoice');
    assert.equal(cancelRes.data.status, 'CANCELLED');
    assert.equal(cancelRes.data.withholdingCertificates[0].status, 'CANCELLED');
  });

  await t.test('7. A credit note takes its PPh off the period summary (the Bukti Potong itself stays)', async () => {
    const create = await api('POST', '/invoicing/invoices', {
      ...A(),
      body: { documentType: 'CUSTOMER_INVOICE', partnerId: ctx.customerId, invoiceDate: TODAY, lines: [{ description: 'Jasa untuk dikreditkan', quantity: 1, unitPrice: 10000000, withholdingTaxCodeId: whtCode('PPH23-DIPOTONG') }] },
    });
    ok(create, 'create invoice');
    ctx.invoices.push(create.data.id);
    const posted = await api('POST', `/invoicing/invoices/${create.data.id}/post`, { ...A(), body: { version: create.data.version } });
    ok(posted, 'post');
    assert.equal(posted.data.withholdingTaxTotal, '200000.00');
    const inbound = async () => Number((await api('GET', `/invoicing/withholding-certificates/summary?from=${TODAY}&to=${TODAY}`, A())).data.inboundWithholdingTotal);
    const before = await inbound();

    const cn = await api('POST', `/invoicing/invoices/${create.data.id}/credit-note`, A());
    ok(cn, 'create credit note');
    ctx.invoices.push(cn.data.invoice.id);
    const draft = (await api('GET', `/invoicing/invoices/${cn.data.invoice.id}`, A())).data;
    ok(await api('POST', `/invoicing/invoices/${draft.id}/post`, { ...A(), body: { version: draft.version } }), 'post credit note');

    assert.equal(await inbound(), before - 200000, 'the 200.000 PPh of the credited invoice is taken off the period');
    const certs = (await api('GET', `/invoicing/invoices/${create.data.id}`, A())).data.withholdingCertificates;
    assert.equal(certs[0].status, 'POSTED', 'the certificate of the original document is not touched');
    assert.equal(certs[0].taxAmount, '200000.00');

    // The credit note issues a correction certificate with negative amounts that points at the original
    const cnCerts = (await api('GET', `/invoicing/invoices/${draft.id}`, A())).data.withholdingCertificates;
    assert.equal(cnCerts.length, 1, 'one correction certificate for the one tax code');
    assert.equal(cnCerts[0].taxAmount, '-200000.00');
    assert.equal(cnCerts[0].grossAmount, '-10000000.00');
    assert.equal(cnCerts[0].correctsCertificateId, certs[0].id);
    assert.equal(cnCerts[0].direction, 'INBOUND_CUSTOMER');
    assert.equal(cnCerts[0].partnerTaxIdSnapshot, certs[0].partnerTaxIdSnapshot, 'it keeps the partner identity of the original');
    assert.match(cnCerts[0].certificateNumber, /^BUPOT-KOR\//);
    ctx.creditNote = { id: draft.id, certificateId: cnCerts[0].id, originalCertificateId: certs[0].id, before };
  });

  await t.test('8. A correction certificate is never settled; cancelling the credit note takes it away', async () => {
    const { id, certificateId, originalCertificateId, before } = ctx.creditNote;
    const settle = await api('PATCH', `/invoicing/withholding-certificates/${certificateId}`, { ...A(), body: { ntpn: '1234567890123456' } });
    rejects(settle, 400, /no payment/, 'an NTPN on a correction');
    const note = await api('PATCH', `/invoicing/withholding-certificates/${certificateId}`, { ...A(), body: { notes: 'Koreksi atas retur jasa' } });
    ok(note, 'a note on the correction is fine');

    const cur = (await api('GET', `/invoicing/invoices/${id}`, A())).data;
    ok(await api('POST', `/invoicing/invoices/${id}/cancel`, { ...A(), body: { version: cur.version, reason: 'Retur dibatalkan' } }), 'cancel credit note');
    const after = (await api('GET', `/invoicing/invoices/${id}`, A())).data.withholdingCertificates;
    assert.equal(after[0].status, 'CANCELLED', 'the correction is cancelled with the credit note');
    const original = (await api('GET', `/invoicing/withholding-certificates`, A())).data;
    assert.equal((original.items ?? original).find((c) => c.id === originalCertificateId)?.status, 'POSTED', 'the original certificate stays');
    const inbound = Number((await api('GET', `/invoicing/withholding-certificates/summary?from=${TODAY}&to=${TODAY}`, A())).data.inboundWithholdingTotal);
    assert.equal(inbound, before, 'the period is back to what it was before the credit note');
  });

  await t.test('9. A vendor credit note takes back the PPh we withheld: negative outbound certificate, period total follows', async () => {
    const create = await api('POST', '/invoicing/invoices', {
      ...A(),
      body: { documentType: 'VENDOR_BILL', partnerId: ctx.vendorId, invoiceDate: TODAY, vendorReference: `INV-VND-${TAG}-CN`, lines: [{ description: 'Jasa untuk dikreditkan', quantity: 1, unitPrice: 5000000, withholdingTaxCodeId: whtCode('PPH23-JASA') }] },
    });
    ok(create, 'vendor bill');
    ctx.invoices.push(create.data.id);
    ok(await api('POST', `/invoicing/invoices/${create.data.id}/post`, { ...A(), body: { version: create.data.version } }), 'post bill');
    const outbound = async () => Number((await api('GET', `/invoicing/withholding-certificates/summary?from=${TODAY}&to=${TODAY}`, A())).data.outboundWithholdingTotal);
    const before = await outbound();
    const cn = await api('POST', `/invoicing/invoices/${create.data.id}/credit-note`, A());
    ok(cn, 'vendor credit note');
    ctx.invoices.push(cn.data.invoice.id);
    const draft = (await api('GET', `/invoicing/invoices/${cn.data.invoice.id}`, A())).data;
    const posted = await api('POST', `/invoicing/invoices/${draft.id}/post`, { ...A(), body: { version: draft.version } });
    ok(posted, 'post vendor credit note');
    const certs = posted.data.withholdingCertificates;
    assert.equal(certs.length, 1);
    assert.equal(certs[0].direction, 'OUTBOUND_VENDOR');
    assert.equal(certs[0].taxAmount, '-100000.00', '2% of 5.000.000, negative');
    assert.ok(certs[0].correctsCertificateId, 'it points at the bill certificate');
    assert.equal(await outbound(), before - 100000, 'counted once: by the correction certificate, not again by the credit note lines');
  });
});
