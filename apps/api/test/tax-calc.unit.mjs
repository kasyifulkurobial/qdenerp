// Phase 17.2 + 18.4a — shared tax calculator (core-manifest/src/tax-calc.ts).
//   node --test test/tax-calc.unit.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { Prisma } from '@prisma/client';
import manifest from '@nusa-erp/core-manifest';

const { computeTaxedLine, sumLineAmounts, describeTaxRule, describeWithholdingTax } = manifest;
const PPN = { rate: '12.00', dppNumerator: 11, dppDenominator: 12, priceIncluded: false };
const PPN_INCL = { ...PPN, priceIncluded: true };
const LUX = { rate: '12.00', dppNumerator: 1, dppDenominator: 1, priceIncluded: false };
const PPH23 = { rate: '2.00', taxType: 'PPH_23', taxObjectCode: '24-104-01' };
const PPH42 = { rate: '10.00', taxType: 'PPH_4_2', taxObjectCode: '28-403-01' };

/** The pre-17.2 formula (invoicing.constants computeLineAmounts) the untaxed path must reproduce exactly. */
function legacy(quantity, unitPrice, discountPercent) {
  const money = (v) => new Prisma.Decimal(v).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
  const subtotal = money(new Prisma.Decimal(quantity).mul(unitPrice));
  const discountAmount = money(subtotal.mul(discountPercent).div(100));
  return { subtotal: subtotal.toFixed(2), discountAmount: discountAmount.toFixed(2), totalAmount: subtotal.sub(discountAmount).toFixed(2) };
}

test('untaxed lines match the existing formula exactly (random parity)', () => {
  let seed = 42;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  for (let i = 0; i < 5000; i++) {
    const q = (Math.floor(rnd() * 1_000_000) / 10_000).toFixed(4);
    const p = (Math.floor(rnd() * 100_000_000) / 100).toFixed(2);
    const d = (Math.floor(rnd() * 10_001) / 100).toFixed(2);
    const got = computeTaxedLine({ quantity: q, unitPrice: p, discountPercent: d });
    const want = legacy(q, p, d);
    assert.deepEqual({ subtotal: got.subtotal, discountAmount: got.discountAmount, totalAmount: got.totalAmount }, want, `q=${q} p=${p} d=${d}`);
    assert.equal(got.untaxedAmount, got.totalAmount);
    assert.equal(got.taxAmount, '0.00');
    assert.equal(got.withholdingTaxAmount, '0.00');
  }
});

test('PPN 12% with DPP 11/12, price excluding tax (PMK 131/2024)', () => {
  const r = computeTaxedLine({ quantity: 1, unitPrice: '1000000', tax: PPN });
  assert.equal(r.untaxedAmount, '1000000.00');
  assert.equal(r.taxBase, '916667.00', 'DPP nilai lain = 11/12 × 1.000.000, whole Rupiah');
  assert.equal(r.taxAmount, '110000.00', '12% × 916.667 = 110.000,04 → Rp110.000 (effectively 11%)');

  const odd = computeTaxedLine({ quantity: '3', unitPrice: '12345.67', discountPercent: '7.5', tax: PPN });
  assert.equal(odd.totalAmount, '34259.23', '37.037,01 − 2.777,78');
  assert.equal(odd.taxBase, '31404.00');
  assert.equal(odd.taxAmount, '3768.00');

  const lux = computeTaxedLine({ quantity: 2, unitPrice: '500000', tax: LUX });
  assert.equal(lux.taxBase, '1000000.00');
  assert.equal(lux.taxAmount, '120000.00', 'luxury goods: 12% of the full price');
});

test('price including tax splits the priced amount', () => {
  const r = computeTaxedLine({ quantity: 1, unitPrice: '111000', tax: PPN_INCL });
  assert.equal(r.totalAmount, '111000.00', 'what the customer pays');
  assert.equal(r.taxAmount, '11000.00', '111.000 × 0,11 / 1,11');
  assert.equal(r.untaxedAmount, '100000.00');
  assert.equal(r.taxBase, '91667.00');
  // tax + untaxed always equals the priced amount
  for (const price of ['1', '999', '15500', '123456.78', '25000000']) {
    const x = computeTaxedLine({ quantity: '1.5', unitPrice: price, discountPercent: '3', tax: PPN_INCL });
    assert.equal(new Prisma.Decimal(x.untaxedAmount).add(x.taxAmount).toFixed(2), x.totalAmount, price);
  }
});

test('negative lines (deductions) round symmetrically', () => {
  const pos = computeTaxedLine({ quantity: 1, unitPrice: '1000000', tax: PPN });
  const neg = computeTaxedLine({ quantity: -1, unitPrice: '1000000', tax: PPN });
  assert.equal(neg.taxAmount, `-${pos.taxAmount}`);
  assert.equal(neg.taxBase, `-${pos.taxBase}`);
});

test('document totals: untaxed + tax', () => {
  const lines = [
    computeTaxedLine({ quantity: 1, unitPrice: '1000000', tax: PPN }),
    computeTaxedLine({ quantity: 1, unitPrice: '111000', tax: PPN_INCL }),
    computeTaxedLine({ quantity: 2, unitPrice: '2500' }),
  ];
  const t = sumLineAmounts(lines);
  assert.equal(t.untaxedTotal, '1105000.00');
  assert.equal(t.taxTotal, '121000.00');
  assert.equal(t.withholdingTaxTotal, '0.00');
  assert.equal(t.totalAmount, '1226000.00');
  assert.equal(t.subtotal, '1116000.00');
});

test('PPh 23 and PPh Final 4(2) withholding on untaxed gross amount', () => {
  // Rp 10.000.000 jasa + PPN 12% (DPP 11/12 = Rp 1.100.000) − PPh 23 2% (Rp 200.000) = Rp 10.900.000 net payable
  const line = computeTaxedLine({ quantity: 1, unitPrice: '10000000', tax: PPN, withholdingTax: PPH23 });
  assert.equal(line.untaxedAmount, '10000000.00');
  assert.equal(line.taxAmount, '1100000.00');
  assert.equal(line.withholdingTaxAmount, '200000.00');

  const doc = sumLineAmounts([line]);
  assert.equal(doc.untaxedTotal, '10000000.00');
  assert.equal(doc.taxTotal, '1100000.00');
  assert.equal(doc.withholdingTaxTotal, '200000.00');
  assert.equal(doc.totalAmount, '10900000.00', '10.000.000 + 1.100.000 − 200.000');

  // Sewa bangunan Rp 50.000.000 + PPN 11% effective − PPh 4(2) 10% (Rp 5.000.000) = Rp 50.500.000
  const rent = computeTaxedLine({ quantity: 1, unitPrice: '50000000', tax: PPN, withholdingTax: PPH42 });
  const rentDoc = sumLineAmounts([rent]);
  assert.equal(rentDoc.withholdingTaxTotal, '5000000.00');
  assert.equal(rentDoc.totalAmount, '50500000.00');
});

test('input validation and labels', () => {
  assert.throws(() => computeTaxedLine({ quantity: 'abc', unitPrice: 1 }));
  assert.throws(() => computeTaxedLine({ quantity: 1, unitPrice: 1, tax: { ...PPN, dppDenominator: 0 } }));
  assert.equal(computeTaxedLine({ quantity: 0.1, unitPrice: 0.3 }).totalAmount, '0.03', 'floats from the web are read as decimals');
  assert.equal(describeTaxRule(PPN), '12% (DPP 11/12)');
  assert.equal(describeTaxRule(PPN_INCL), '12% (DPP 11/12), price includes tax');
  assert.equal(describeTaxRule(LUX), '12%');
  assert.equal(describeWithholdingTax(PPH23), 'PPh 23 · 2% (24-104-01)');
  assert.equal(describeWithholdingTax(PPH42), 'PPh 4(2) Final · 10% (28-403-01)');
});
