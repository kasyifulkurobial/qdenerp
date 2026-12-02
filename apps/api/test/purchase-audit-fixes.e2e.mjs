// Purchase Module Odoo 19 Audit Fixes (P0 & P1) E2E Suite
// Runs against isolated nusa_erp_test database.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';

const BASE_URL = process.env.API_URL || 'http://127.0.0.1:4100/api/v1';
if (!/_test\b|_test\?/.test(process.env.DATABASE_URL || '')) {
  throw new Error('purchase-audit-fixes.e2e.mjs refuses to run: DATABASE_URL must point to an isolated *_test database.');
}

const prisma = new PrismaClient();
const TAG = Date.now().toString(36).slice(-5).toUpperCase();

async function api(method, path, { token, body } = {}) {
  const res = await fetch(`${BASE_URL}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const ct = res.headers.get('content-type') || '';
  return { status: res.status, data: ct.includes('application/json') ? await res.json() : await res.text() };
}
const ok = (r, msg) => assert.ok(r.status >= 200 && r.status < 300, `${msg}: HTTP ${r.status} ${JSON.stringify(r.data)}`);

test('Purchase Odoo 19 Audit Fixes (P0 & P1)', async (t) => {
  const ctx = {
    token: '',
    tenantId: '',
    companyId: '',
    pcsId: '',
    vendor1: '',
    vendor2: '',
    prodGoods: '',
    prodNewVendor: '',
    prodReord: '',
    termId: '',
    taxInclId: '',
    whtId: '',
    pos: [],
    invoices: [],
    rules: [],
    prices: [],
    prevSettings: null,
  };
  const A = () => ({ token: ctx.token });

  t.after(async () => {
    try {
      if (ctx.rules.length) await prisma.reorderingRule.deleteMany({ where: { id: { in: ctx.rules } } });
      const ops = await prisma.stockOperation.findMany({ where: { purchaseOrderId: { in: ctx.pos } }, select: { id: true, journalEntryId: true } });
      const opIds = ops.map((o) => o.id);
      const entries = [
        ...(await prisma.journalEntry.findMany({ where: { invoiceId: { in: ctx.invoices } }, select: { id: true } })).map((e) => e.id),
        ...ops.map((o) => o.journalEntryId).filter(Boolean),
      ];
      if (ctx.invoices.length) {
        await prisma.documentAllocation.deleteMany({ where: { OR: [{ invoiceId: { in: ctx.invoices } }, { creditNoteId: { in: ctx.invoices } }] } });
      }
      if (opIds.length) {
        await prisma.stockReservation.deleteMany({ where: { operationLine: { operationId: { in: opIds } } } });
        await prisma.stockMovement.deleteMany({ where: { operationId: { in: opIds } } });
        await prisma.stockOperationLine.deleteMany({ where: { operationId: { in: opIds } } });
        await prisma.stockOperation.updateMany({ where: { id: { in: opIds } }, data: { journalEntryId: null, backorderOfId: null, chainedPredecessorId: null } });
        await prisma.stockOperation.deleteMany({ where: { id: { in: opIds } } });
      }
      if (entries.length) {
        await prisma.journalEntryLine.deleteMany({ where: { entryId: { in: entries } } });
        await prisma.journalEntry.updateMany({ where: { id: { in: entries } }, data: { reversalOfId: null } });
        await prisma.journalEntry.deleteMany({ where: { id: { in: entries } } });
      }
      if (ctx.invoices.length) {
        await prisma.invoiceLine.deleteMany({ where: { invoiceId: { in: ctx.invoices } } });
        await prisma.invoice.updateMany({ where: { id: { in: ctx.invoices } }, data: { reversedInvoiceId: null } });
        await prisma.invoice.deleteMany({ where: { id: { in: ctx.invoices } } });
      }
      if (ctx.pos.length) {
        await prisma.purchaseOrderLine.deleteMany({ where: { purchaseOrderId: { in: ctx.pos } } });
        await prisma.purchaseOrder.deleteMany({ where: { id: { in: ctx.pos } } });
      }
      const prodIds = [ctx.prodGoods, ctx.prodNewVendor, ctx.prodReord].filter(Boolean);
      if (prodIds.length) {
        await prisma.vendorProductPrice.deleteMany({ where: { productId: { in: prodIds } } });
        await prisma.stockValuationLayer.deleteMany({ where: { productId: { in: prodIds } } });
        await prisma.product.deleteMany({ where: { id: { in: prodIds } } });
      }
      if (ctx.termId) await prisma.paymentTerm.deleteMany({ where: { id: ctx.termId } });
      if (ctx.taxInclId) await prisma.taxCode.deleteMany({ where: { id: ctx.taxInclId } });
      if (ctx.whtId) await prisma.withholdingTaxCode.deleteMany({ where: { id: ctx.whtId } });
      const vendorIds = [ctx.vendor1, ctx.vendor2].filter(Boolean);
      if (vendorIds.length) await prisma.contact.deleteMany({ where: { id: { in: vendorIds } } });
      if (ctx.companyId) {
        if (ctx.prevSettings) {
          await prisma.purchaseSettings.update({
            where: { companyId: ctx.companyId },
            data: {
              doubleValidation: ctx.prevSettings.doubleValidation,
              doubleValidationAmount: ctx.prevSettings.doubleValidationAmount,
              lockConfirmedOrders: ctx.prevSettings.lockConfirmedOrders,
            },
          });
        } else {
          await prisma.purchaseSettings.deleteMany({ where: { companyId: ctx.companyId } });
        }
      }
    } catch (e) {
      console.warn('Cleanup error:', e);
    }
    await prisma.$disconnect();
  });

  await t.test('0. Setup fixtures', async () => {
    const login = (await api('POST', '/auth/login', { body: { email: 'admin@nusa.erp', password: 'Admin123!' } })).data;
    ctx.token = login.token;
    ctx.tenantId = login.session.tenant.id;
    ctx.companyId = login.session.activeCompany.id;
    for (const moduleId of ['contacts', 'products', 'purchase', 'inventory', 'invoicing']) {
      await prisma.moduleInstallation.upsert({
        where: { tenantId_moduleId: { tenantId: ctx.tenantId, moduleId } },
        create: { tenantId: ctx.tenantId, moduleId, status: 'INSTALLED', installedVersion: '1.0.0' },
        update: { status: 'INSTALLED' },
      });
    }
    const pcs = await prisma.uom.findFirstOrThrow({ where: { tenantId: ctx.tenantId, symbol: 'pcs' } });
    ctx.pcsId = pcs.id;
    ctx.prevSettings = await prisma.purchaseSettings.findUnique({ where: { companyId: ctx.companyId } });
    await api('PUT', '/purchase/settings', { ...A(), body: { doubleValidation: false, doubleValidationAmount: 20000000, lockConfirmedOrders: false } });

    ctx.vendor1 = (await prisma.contact.create({ data: { tenantId: ctx.tenantId, companyId: ctx.companyId, type: 'COMPANY', name: `Vendor Audit A ${TAG}`, isVendor: true } })).id;
    ctx.vendor2 = (await prisma.contact.create({ data: { tenantId: ctx.tenantId, companyId: ctx.companyId, type: 'COMPANY', name: `Vendor Audit B ${TAG}`, isVendor: true } })).id;

    ctx.taxInclId = (
      await prisma.taxCode.create({
        data: {
          tenantId: ctx.tenantId,
          companyId: ctx.companyId,
          code: `PPN-INC-${TAG}`,
          name: `PPN 11% Included ${TAG}`,
          scope: 'PURCHASE',
          rate: 11,
          dppNumerator: 1,
          dppDenominator: 1,
          priceIncluded: true,
          isActive: true,
        },
      })
    ).id;

    ctx.whtId = (
      await prisma.withholdingTaxCode.create({
        data: {
          tenantId: ctx.tenantId,
          companyId: ctx.companyId,
          code: `PPH23-${TAG}`,
          name: `PPh 23 Jasa 2% ${TAG}`,
          taxType: 'PPH_23',
          taxObjectCode: '24-104-01',
          scope: 'PURCHASE',
          rate: 2,
          isActive: true,
        },
      })
    ).id;

    const mkProd = async (suffix, extra = {}) =>
      (
        await prisma.product.create({
          data: {
            tenantId: ctx.tenantId,
            companyId: ctx.companyId,
            name: `Prod Audit ${suffix} ${TAG}`,
            internalReference: `PA-${TAG}-${suffix}`,
            productType: 'GOODS',
            baseUomId: ctx.pcsId,
            salePrice: 20000,
            purchasePrice: 10000,
            canBePurchased: true,
            ...extra,
          },
        })
      ).id;
    ctx.prodGoods = await mkProd('GOODS');
    ctx.prodNewVendor = await mkProd('NEWV');
    ctx.prodReord = await mkProd('REORD', { purchaseTaxCodeId: ctx.taxInclId });

    ctx.termId = (
      await prisma.paymentTerm.create({
        data: {
          tenantId: ctx.tenantId,
          companyId: ctx.companyId,
          name: `Net 30 Purchase ${TAG}`,
          lines: { create: [{ valueType: 'BALANCE', value: 0, days: 30, endOfMonth: false, sequence: 10 }] },
        },
      })
    ).id;
  });

  await t.test('1. P0-1 & P1-2 & P1-6: Confirm returns fresh receiptStatus/invoiceStatus, propagates paymentTermId to bill dueDate, and auto-adds vendor pricelist', async () => {
    const createRes = await api('POST', '/purchase/orders', {
      ...A(),
      body: {
        vendorId: ctx.vendor1,
        paymentTermId: ctx.termId,
        lines: [{ productId: ctx.prodNewVendor, quantity: 4, uomId: ctx.pcsId, unitPrice: 12500 }],
      },
    });
    ok(createRes, 'create PO');
    const po = createRes.data;
    ctx.pos.push(po.id);
    assert.strictEqual(po.paymentTermId, ctx.termId);

    // Confirm: returned DTO must IMMEDIATELY carry fresh receiptStatus='PENDING' and invoiceStatus='TO_INVOICE' (P0-1)
    const confRes = await api('POST', `/purchase/orders/${po.id}/confirm`, A());
    ok(confRes, 'confirm PO');
    assert.strictEqual(confRes.data.status, 'CONFIRMED');
    assert.strictEqual(confRes.data.receiptStatus, 'PENDING', 'confirm response must return fresh receiptStatus immediately');
    assert.strictEqual(confRes.data.invoiceStatus, 'TO_INVOICE', 'confirm response must return fresh invoiceStatus immediately');

    // Auto-registered vendor pricelist (Odoo _add_supplier_to_product, P1-6)
    const pricesRes = await api('GET', `/purchase/pricelists?vendorId=${ctx.vendor1}&productId=${ctx.prodNewVendor}`, A());
    ok(pricesRes, 'list auto-added vendor price');
    assert.ok(pricesRes.data.length >= 1, 'confirming PO must auto-add vendor to product pricelist');
    assert.strictEqual(Number(pricesRes.data[0].unitPrice), 12500);

    // Generate Vendor Bill: must inherit paymentTermId -> computed dueDate (P1-2)
    const billRes = await api('POST', `/invoicing/integrations/purchase-orders/${po.id}/bill`, {
      ...A(),
      body: { basis: 'ORDERED', requestKey: randomUUID() },
    });
    ok(billRes, 'create vendor bill from PO');
    ctx.invoices.push(billRes.data.invoice.id);
    const invDetail = await api('GET', `/invoicing/invoices/${billRes.data.invoice.id}`, A());
    ok(invDetail, 'fetch vendor bill');
    assert.ok(invDetail.data.dueDate, 'generated vendor bill must have dueDate computed from PO paymentTermId');
  });

  await t.test('2. P0-2: Non-catalog PO line (productId=null) updates invoiceStatus TO_INVOICE -> INVOICED', async () => {
    const createRes = await api('POST', '/purchase/orders', {
      ...A(),
      body: {
        vendorId: ctx.vendor1,
        lines: [{ productId: null, description: `Jasa Konsultasi ${TAG}`, quantity: 2, uomId: ctx.pcsId, unitPrice: 50000 }],
      },
    });
    ok(createRes, 'create non-catalog PO');
    const po = createRes.data;
    ctx.pos.push(po.id);

    const confRes = await api('POST', `/purchase/orders/${po.id}/confirm`, A());
    ok(confRes, 'confirm non-catalog PO');
    assert.strictEqual(confRes.data.invoiceStatus, 'TO_INVOICE', 'non-catalog confirmed PO must become TO_INVOICE');
    assert.strictEqual(confRes.data.receiptStatus, 'NOTHING', 'non-catalog PO has no goods receipts');

    const billRes = await api('POST', `/invoicing/integrations/purchase-orders/${po.id}/bill`, {
      ...A(),
      body: { basis: 'ORDERED', requestKey: randomUUID() },
    });
    ok(billRes, 'bill non-catalog PO');
    ctx.invoices.push(billRes.data.invoice.id);

    const afterBill = await api('GET', `/purchase/orders/${po.id}`, A());
    ok(afterBill, 'fetch non-catalog PO after bill');
    assert.strictEqual(afterBill.data.invoiceStatus, 'INVOICED', 'non-catalog PO must transition to INVOICED once billed');
  });

  await t.test('3. P0-4, P0-5, P1-1, P1-3, P1-9: Pagination, date filter, null-clearing, empty lines guard, Lock/Unlock, Reset to Draft, Duplicate, Delete', async () => {
    const createRes = await api('POST', '/purchase/orders', {
      ...A(),
      body: {
        vendorId: ctx.vendor1,
        vendorReference: 'REF-CLEAR-ME',
        notes: 'Initial note',
        currencyCode: 'USD',
        lines: [{ productId: ctx.prodGoods, quantity: 2, uomId: ctx.pcsId, unitPrice: 100 }],
      },
    });
    ok(createRes, 'create USD RFQ');
    const po = createRes.data;
    ctx.pos.push(po.id);

    // P0-5: pagination metadata + P1-9 startDate/endDate
    const today = new Date().toISOString().slice(0, 10);
    const listRes = await api('GET', `/purchase/orders?page=1&limit=10&startDate=${today}&endDate=${today}&search=${encodeURIComponent(po.documentNumber)}`, A());
    ok(listRes, 'list with pagination & dates');
    assert.strictEqual(listRes.data.page, 1);
    assert.strictEqual(listRes.data.limit, 10);
    assert.strictEqual(typeof listRes.data.totalPages, 'number');
    assert.ok(listRes.data.items.some((x) => x.id === po.id));

    // P1-9: empty lines rejected on draft update
    const emptyLines = await api('PUT', `/purchase/orders/${po.id}`, { ...A(), body: { version: po.version, lines: [] } });
    assert.strictEqual(emptyLines.status, 400, 'lines: [] on draft update must be rejected with 400');

    // P1-3: clearing optional fields via null & changing currencyCode
    const cleared = await api('PUT', `/purchase/orders/${po.id}`, {
      ...A(),
      body: { version: po.version, vendorReference: null, notes: null, expectedArrivalDate: null, currencyCode: 'IDR' },
    });
    ok(cleared, 'clear optional fields');
    assert.strictEqual(cleared.data.vendorReference, null);
    assert.strictEqual(cleared.data.notes, null);
    assert.strictEqual(cleared.data.currencyCode, 'IDR');

    // P1-1: Duplicate
    const dupRes = await api('POST', `/purchase/orders/${po.id}/duplicate`, A());
    ok(dupRes, 'duplicate RFQ');
    const dup = dupRes.data;
    ctx.pos.push(dup.id);
    assert.notStrictEqual(dup.id, po.id);
    assert.strictEqual(dup.status, 'DRAFT');
    assert.strictEqual(dup.lines.length, 1);

    // P0-4: Delete draft duplicate succeeds
    const delDraft = await api('DELETE', `/purchase/orders/${dup.id}`, A());
    ok(delDraft, 'delete draft RFQ');
    assert.strictEqual(delDraft.data.success, true);

    // Confirm + auto-lock test
    await api('PUT', '/purchase/settings', { ...A(), body: { doubleValidation: false, doubleValidationAmount: 20000000, lockConfirmedOrders: true } });
    const confLocked = await api('POST', `/purchase/orders/${po.id}/confirm`, A());
    ok(confLocked, 'confirm with lockConfirmedOrders=true');
    assert.strictEqual(confLocked.data.isLocked, true, 'PO must be auto-locked when lockConfirmedOrders=true');
    await api('PUT', '/purchase/settings', { ...A(), body: { doubleValidation: false, doubleValidationAmount: 20000000, lockConfirmedOrders: false } });

    // Locked PO rejects edit, cancel, and delete
    const editLocked = await api('PUT', `/purchase/orders/${po.id}`, { ...A(), body: { version: confLocked.data.version, notes: 'should fail' } });
    assert.strictEqual(editLocked.status, 400, 'locked PO cannot be edited');
    const cancelLocked = await api('POST', `/purchase/orders/${po.id}/cancel`, { ...A(), body: { reason: 'Try cancel locked' } });
    assert.strictEqual(cancelLocked.status, 400, 'locked PO cannot be cancelled');
    const delConfirmed = await api('DELETE', `/purchase/orders/${po.id}`, A());
    assert.strictEqual(delConfirmed.status, 400, 'confirmed PO cannot be deleted');

    // Unlock -> Lock -> Unlock -> Cancel -> Reset to Draft
    const unlocked = await api('POST', `/purchase/orders/${po.id}/unlock`, A());
    ok(unlocked, 'unlock PO');
    assert.strictEqual(unlocked.data.isLocked, false);

    const relocked = await api('POST', `/purchase/orders/${po.id}/lock`, A());
    ok(relocked, 'lock PO');
    assert.strictEqual(relocked.data.isLocked, true);

    await api('POST', `/purchase/orders/${po.id}/unlock`, A());
    const cancelled = await api('POST', `/purchase/orders/${po.id}/cancel`, { ...A(), body: { reason: 'Reset test reason' } });
    ok(cancelled, 'cancel unlocked PO');
    assert.strictEqual(cancelled.data.status, 'CANCELLED');

    const reset = await api('POST', `/purchase/orders/${po.id}/reset-to-draft`, A());
    ok(reset, 'reset cancelled PO to draft');
    assert.strictEqual(reset.data.status, 'DRAFT');
    assert.strictEqual(reset.data.cancelReason, null);
  });

  await t.test('4. P1-4: KPI restores PPh + reports toApproveCount; Product analysis matches untaxed total for price-included PPN', async () => {
    const beforeKpi = (await api('GET', '/purchase/kpis', A())).data;
    assert.strictEqual(typeof beforeKpi.toApproveCount, 'number');

    // Create PO with price-included PPN 11% AND PPh 23 2%
    const poRes = await api('POST', '/purchase/orders', {
      ...A(),
      body: {
        vendorId: ctx.vendor1,
        lines: [
          {
            productId: ctx.prodGoods,
            quantity: 1,
            uomId: ctx.pcsId,
            unitPrice: 111000, // untaxed = 100,000, PPN = 11,000, PPh 2% = 2,000, totalAmount = 109,000
            taxCodeId: ctx.taxInclId,
            withholdingTaxCodeId: ctx.whtId,
          },
        ],
      },
    });
    ok(poRes, 'create taxed+wht PO');
    const po = poRes.data;
    ctx.pos.push(po.id);
    assert.strictEqual(Number(po.untaxedTotal), 100000);
    assert.strictEqual(Number(po.taxTotal), 11000);
    assert.strictEqual(Number(po.withholdingTaxTotal), 2000);
    assert.strictEqual(Number(po.totalAmount), 109000);

    ok(await api('POST', `/purchase/orders/${po.id}/confirm`, A()), 'confirm taxed+wht PO');

    const afterKpi = (await api('GET', '/purchase/kpis', A())).data;
    const kpiDelta = Number(afterKpi.totalConfirmedAmount) - Number(beforeKpi.totalConfirmedAmount);
    assert.strictEqual(kpiDelta, 100000, 'KPI totalConfirmedAmount must equal untaxed value (restoring PPh), got ' + kpiDelta);

    const today = new Date().toISOString().slice(0, 10);
    const prodAnalysis = (await api('GET', `/purchase/reports/analysis?groupBy=product&startDate=${today}&endDate=${today}`, A())).data;
    const row = prodAnalysis.rows.find((r) => r.id === ctx.prodGoods);
    assert.ok(row, 'product row present in analysis');
    // For price-included PPN, untaxed must be 100,000 (not 111,000!)
    assert.strictEqual(Math.round(row.untaxedTotal), 100000, 'product analysis must exclude price-included PPN from untaxedTotal');
  });

  await t.test('5. P1-6: Confirming winning alternative RFQ with cancelAlternatives=true cancels sibling & comparison excludes cancelled', async () => {
    const rfq1 = (
      await api('POST', '/purchase/orders', {
        ...A(),
        body: { vendorId: ctx.vendor1, lines: [{ productId: ctx.prodGoods, quantity: 5, uomId: ctx.pcsId, unitPrice: 9000 }] },
      })
    ).data;
    ctx.pos.push(rfq1.id);

    const rfq2Res = await api('POST', '/purchase/alternatives', {
      ...A(),
      body: { sourceRfqId: rfq1.id, targetVendorId: ctx.vendor2 },
    });
    ok(rfq2Res, 'create alternative RFQ');
    const rfq2 = rfq2Res.data;
    ctx.pos.push(rfq2.id);

    // Update rfq2 to higher unit price
    ok(
      await api('PUT', `/purchase/orders/${rfq2.id}`, {
        ...A(),
        body: { version: rfq2.version, lines: [{ productId: ctx.prodGoods, quantity: 5, uomId: ctx.pcsId, unitPrice: 12000 }] },
      }),
      'update alt RFQ price',
    );

    const cmpBefore = (await api('GET', `/purchase/comparison/${rfq2.alternativeGroupId}`, A())).data;
    assert.strictEqual(cmpBefore.totalRfqs, 2);
    const lowest = cmpBefore.items.find((i) => i.rfqId === rfq1.id);
    assert.strictEqual(lowest.isLowestPrice, true);

    // Confirm winner rfq1 with cancelAlternatives=true
    ok(await api('POST', `/purchase/orders/${rfq1.id}/confirm`, { ...A(), body: { cancelAlternatives: true } }), 'confirm winner with cancelAlternatives');

    const rfq2After = (await api('GET', `/purchase/orders/${rfq2.id}`, A())).data;
    assert.strictEqual(rfq2After.status, 'CANCELLED', 'sibling alternative RFQ must be cancelled');

    const cmpAfter = (await api('GET', `/purchase/comparison/${rfq2.alternativeGroupId}`, A())).data;
    assert.strictEqual(cmpAfter.totalRfqs, 1, 'cancelled RFQs must be excluded from price comparison');
  });

  await t.test('6. P1-7 & P1-5: Reordering rule replenishment applies VendorProductPrice & purchaseTaxCodeId; manifest exposes /purchase/rfqs', async () => {
    // Add vendor pricelist entry for prodReord (price 7777, leadTime 5 days)
    const vpRes = await api('POST', '/purchase/pricelists', {
      ...A(),
      body: { vendorId: ctx.vendor1, productId: ctx.prodReord, uomId: ctx.pcsId, minQuantity: 1, unitPrice: 7777, leadTimeDays: 5 },
    });
    ok(vpRes, 'create vendor price for replenishment');

    const internalLoc = await prisma.stockLocation.findFirstOrThrow({
      where: { tenantId: ctx.tenantId, companyId: ctx.companyId, type: 'INTERNAL', isActive: true },
    });
    const ruleRes = await api('POST', '/inventory/reordering-rules', {
      ...A(),
      body: {
        productId: ctx.prodReord,
        locationId: internalLoc.id,
        warehouseId: internalLoc.warehouseId,
        vendorId: ctx.vendor1,
        minQuantity: 5,
        maxQuantity: 10,
        multipleQuantity: 1,
        leadTimeDays: 2,
      },
    });
    ok(ruleRes, 'create reordering rule');
    ctx.rules.push(ruleRes.data.id);

    const repRes = await api('POST', '/inventory/replenishment/order', {
      ...A(),
      body: { items: [{ ruleId: ruleRes.data.id, quantity: 10 }] },
    });
    ok(repRes, 'run replenishment');
    assert.strictEqual(repRes.data.generatedRfqs.length, 1);
    const genPoId = repRes.data.generatedRfqs[0].purchaseOrderId;
    ctx.pos.push(genPoId);

    const genPo = (await api('GET', `/purchase/orders/${genPoId}`, A())).data;
    assert.strictEqual(Number(genPo.lines[0].unitPrice), 7777, 'replenishment RFQ must use vendor pricelist price');
    assert.strictEqual(genPo.lines[0].taxCodeId, ctx.taxInclId, 'replenishment RFQ must apply product purchaseTaxCodeId');
    assert.ok(genPo.expectedArrivalDate, 'replenishment RFQ must compute expectedArrivalDate from lead time');

    // P1-5: Manifest navigation path canonical /purchase/rfqs
    const navRes = await api('GET', '/modules/navigation', A());
    ok(navRes, 'modules navigation');
    const ordersGroup = navRes.data.find((g) => g.id === 'purchase-orders-group');
    assert.ok(ordersGroup, 'purchase-orders-group present');
    assert.strictEqual(ordersGroup.path, '/purchase/rfqs');
  });
});
