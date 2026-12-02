// Stock holds of a manufacturing order: two wants of the same tracked product in one call must not take the same lot twice.
// The lot picker reads the lots already used by earlier wants by `lotId|locationId` (lotAtKey); StockHoldService used to pass the map
// keyed by the bare lotId, so every want saw the lot as untouched and one lot was held beyond what it has.
//
// Run after `npx nest build`: node --test test/stock-hold.unit.mjs  (no API or database needed)
import test from 'node:test';
import assert from 'node:assert/strict';
import { Prisma } from '@prisma/client';
import holdModule from '../dist/modules/inventory/stock-hold.service.js';
import fefoModule from '../dist/modules/inventory/lot-fefo.service.js';

const { StockHoldService } = holdModule;
const { LotFefoService } = fefoModule;
const D = (n) => new Prisma.Decimal(n);

const ACTOR = { tenantId: 't1', companyId: 'c1', userId: 'u1', permissions: [] };
const LOC = 'loc-1';

function build(lots) {
  const ledger = {
    lockProducts: async () => {},
    onHandAtLocation: async () => new Map([['p1', D(8)]]),
    reservedAtLocation: async () => new Map(),
    heldOnLots: async () => new Map(),
    reservedOnLots: async () => new Map(),
  };
  const fefo = new LotFefoService({}, {}, ledger);
  // The lots physically at the location (real picking and netting logic, no database)
  fefo.lotsAt = async () => lots.map((l) => ({ ...l, qty: D(l.qty), createdAt: new Date(2026, 0, 1), locationId: LOC }));
  const created = [];
  const tx = {
    stockLocation: { findFirst: async () => ({ id: LOC }) },
    product: { findMany: async () => [{ id: 'p1', trackingMethod: 'LOT', baseUom: { conversionFactor: D(1) } }] },
    uom: { findMany: async () => [{ id: 'u1', conversionFactor: D(1) }] },
    stockHold: { deleteMany: async () => {}, createMany: async ({ data }) => created.push(...data) },
  };
  return { service: new StockHoldService(ledger, fefo), tx, created };
}

test('two wants of one tracked product do not hold the same lot beyond its quantity', async () => {
  const { service, tx, created } = build([
    { id: 'lotA', lotNumber: 'A', qty: 5, expirationDate: new Date(2030, 0, 1), removalDate: null },
    { id: 'lotB', lotNumber: 'B', qty: 3, expirationDate: new Date(2031, 0, 1), removalDate: null },
  ]);
  await service.reserve(tx, ACTOR, {
    sourceType: 'MO',
    sourceId: 'mo-1',
    locationId: LOC,
    wants: [
      { productId: 'p1', uomId: 'u1', quantity: D(4) },
      { productId: 'p1', uomId: 'u1', quantity: D(4) },
    ],
  });
  const perLot = new Map();
  for (const r of created) perLot.set(r.lotId, (perLot.get(r.lotId) ?? D(0)).add(r.baseQuantity));
  assert.ok(perLot.get('lotA').lte(5), `lot A is held ${perLot.get('lotA')} but only has 5`);
  assert.ok(perLot.get('lotB').lte(3), `lot B is held ${perLot.get('lotB')} but only has 3`);
  assert.equal(Array.from(perLot.values()).reduce((a, b) => a.add(b), D(0)).toString(), '8', 'everything that is there is held');
});
