import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../core/prisma/prisma.service';
import type { StockReportGroupBy } from '@nusa-erp/core-manifest';
import { ZERO } from './inventory.constants';

type Db = Prisma.TransactionClient | PrismaService;

export interface StockReportFilters {
  warehouseId?: string;
  locationId?: string;
  productId?: string;
  search?: string;
  page: number;
  limit: number;
}

export interface StockReportRow {
  productId: string | null;
  productName: string | null;
  productSku: string | null;
  baseUomSymbol: string | null;
  warehouseId: string | null;
  warehouseCode: string | null;
  warehouseName: string | null;
  locationId: string | null;
  locationCode: string | null;
  onHand: Prisma.Decimal;
  reserved: Prisma.Decimal;
}

/**
 * Read model over the immutable movement ledger. Every stock figure in the
 * module is computed here with PostgreSQL aggregation; nothing is cached.
 */
@Injectable()
export class StockLedgerRepository {
  constructor(private readonly prisma: PrismaService) {}

  // -------------------------------------------------------------
  // CONCURRENCY PRIMITIVES (must run inside a transaction)
  // -------------------------------------------------------------

  /** Serialize stock-changing work per (company, product). Keys are locked in sorted order to avoid deadlocks. */
  async lockProducts(tx: Prisma.TransactionClient, companyId: string, productIds: string[]): Promise<void> {
    const keys = Array.from(new Set(productIds)).sort();
    for (const productId of keys) {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`stock:${companyId}:${productId}`}, 0))::text AS locked`;
    }
  }

  async lockOperation(tx: Prisma.TransactionClient, tenantId: string, companyId: string, id: string): Promise<boolean> {
    const rows = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM mod_inventory_operations
      WHERE id = ${id} AND "tenantId" = ${tenantId} AND "companyId" = ${companyId}
      FOR UPDATE`;
    return rows.length > 0;
  }

  async lockSalesOrder(tx: Prisma.TransactionClient, tenantId: string, companyId: string, id: string): Promise<{ status: string } | null> {
    const rows = await tx.$queryRaw<Array<{ status: string }>>`
      SELECT status::text AS status FROM mod_sales_orders
      WHERE id = ${id} AND "tenantId" = ${tenantId} AND "companyId" = ${companyId}
      FOR UPDATE`;
    return rows[0] ?? null;
  }

  async lockPurchaseOrder(tx: Prisma.TransactionClient, tenantId: string, companyId: string, id: string): Promise<{ status: string } | null> {
    const rows = await tx.$queryRaw<Array<{ status: string }>>`
      SELECT status::text AS status FROM mod_purchase_orders
      WHERE id = ${id} AND "tenantId" = ${tenantId} AND "companyId" = ${companyId}
      FOR UPDATE`;
    return rows[0] ?? null;
  }

  // -------------------------------------------------------------
  // BALANCES
  // -------------------------------------------------------------

  /** On-hand base quantity per product at one exact location. */
  async onHandAtLocation(db: Db, companyId: string, locationId: string, productIds: string[]): Promise<Map<string, Prisma.Decimal>> {
    const result = new Map<string, Prisma.Decimal>();
    if (productIds.length === 0) return result;
    const ids = Prisma.join(Array.from(new Set(productIds)));
    const rows = await db.$queryRaw<Array<{ productId: string; qty: Prisma.Decimal }>>`
      SELECT t."productId", SUM(t.q) AS qty FROM (
        SELECT "productId", "baseQuantity" AS q FROM mod_inventory_movements
        WHERE "companyId" = ${companyId} AND "destinationLocationId" = ${locationId} AND "productId" IN (${ids})
        UNION ALL
        SELECT "productId", -"baseQuantity" AS q FROM mod_inventory_movements
        WHERE "companyId" = ${companyId} AND "sourceLocationId" = ${locationId} AND "productId" IN (${ids})
      ) t GROUP BY t."productId"`;
    for (const r of rows) result.set(r.productId, new Prisma.Decimal(r.qty ?? 0));
    return result;
  }

  /** On-hand base quantity of each lot at one location (lots without any movement there are absent from the map). */
  async onHandOfLots(db: Db, companyId: string, locationId: string, lotIds: string[]): Promise<Map<string, Prisma.Decimal>> {
    const result = new Map<string, Prisma.Decimal>();
    if (lotIds.length === 0) return result;
    const ids = Prisma.join(Array.from(new Set(lotIds)));
    const rows = await db.$queryRaw<Array<{ lotId: string; qty: Prisma.Decimal }>>`
      SELECT t."lotId", SUM(t.q) AS qty FROM (
        SELECT "lotId", "baseQuantity" AS q FROM mod_inventory_movements
        WHERE "companyId" = ${companyId} AND "destinationLocationId" = ${locationId} AND "lotId" IN (${ids})
        UNION ALL
        SELECT "lotId", -"baseQuantity" AS q FROM mod_inventory_movements
        WHERE "companyId" = ${companyId} AND "sourceLocationId" = ${locationId} AND "lotId" IN (${ids})
      ) t GROUP BY t."lotId"`;
    for (const r of rows) result.set(r.lotId, new Prisma.Decimal(r.qty ?? 0));
    return result;
  }

  /** On-hand base quantity per product summed over the company's internal locations. */
  async onHandTotals(db: Db, companyId: string, productIds: string[]): Promise<Map<string, Prisma.Decimal>> {
    const result = new Map<string, Prisma.Decimal>();
    if (productIds.length === 0) return result;
    const ids = Prisma.join(Array.from(new Set(productIds)));
    const rows = await db.$queryRaw<Array<{ productId: string; qty: Prisma.Decimal }>>`
      SELECT m."productId", SUM(CASE WHEN d.type = 'INTERNAL' THEN m."baseQuantity" ELSE 0 END) - SUM(CASE WHEN s.type = 'INTERNAL' THEN m."baseQuantity" ELSE 0 END) AS qty
      FROM mod_inventory_movements m
      JOIN mod_inventory_locations s ON s.id = m."sourceLocationId"
      JOIN mod_inventory_locations d ON d.id = m."destinationLocationId"
      WHERE m."companyId" = ${companyId} AND m."productId" IN (${ids})
      GROUP BY m."productId"`;
    for (const r of rows) result.set(r.productId, new Prisma.Decimal(r.qty ?? 0));
    return result;
  }

  /** Active reserved base quantity per product at a location, optionally excluding one operation. */
  async reservedAtLocation(
    db: Db,
    companyId: string,
    locationId: string,
    productIds: string[],
    excludeOperationId?: string,
    /** A stock hold of this document does not count against itself */
    excludeHold?: { type: string; id: string },
  ): Promise<Map<string, Prisma.Decimal>> {
    const result = new Map<string, Prisma.Decimal>();
    if (productIds.length === 0) return result;
    const ids = Prisma.join(Array.from(new Set(productIds)));
    const exclude = excludeOperationId ? Prisma.sql`AND l."operationId" <> ${excludeOperationId}` : Prisma.empty;
    const excludeHeld = excludeHold ? Prisma.sql`AND NOT (h."sourceType" = ${excludeHold.type} AND h."sourceId" = ${excludeHold.id})` : Prisma.empty;
    const rows = await db.$queryRaw<Array<{ productId: string; qty: Prisma.Decimal }>>`
      SELECT t."productId", SUM(t.qty) AS qty FROM (
        SELECT r."productId", r."baseQuantity" AS qty
        FROM mod_inventory_reservations r
        JOIN mod_inventory_operation_lines l ON l.id = r."operationLineId"
        WHERE r."companyId" = ${companyId} AND r."locationId" = ${locationId}
          AND r.status = 'ACTIVE' AND r."productId" IN (${ids}) ${exclude}
        UNION ALL
        SELECT h."productId", h."baseQuantity" AS qty
        FROM mod_inventory_stock_holds h
        WHERE h."companyId" = ${companyId} AND h."locationId" = ${locationId} AND h."productId" IN (${ids}) ${excludeHeld}
      ) t
      GROUP BY t."productId"`;
    for (const r of rows) result.set(r.productId, new Prisma.Decimal(r.qty ?? 0));
    return result;
  }

  /** Base quantity held on each lot at a location by documents without a stock operation (a hold of this document is skipped). */
  async heldOnLots(db: Db, companyId: string, locationId: string, lotIds: string[], excludeHold?: { type: string; id: string }): Promise<Map<string, Prisma.Decimal>> {
    const result = new Map<string, Prisma.Decimal>();
    if (lotIds.length === 0) return result;
    const exclude = excludeHold ? Prisma.sql`AND NOT (h."sourceType" = ${excludeHold.type} AND h."sourceId" = ${excludeHold.id})` : Prisma.empty;
    const rows = await db.$queryRaw<Array<{ lotId: string; qty: Prisma.Decimal }>>`
      SELECT h."lotId", SUM(h."baseQuantity") AS qty
      FROM mod_inventory_stock_holds h
      WHERE h."companyId" = ${companyId} AND h."locationId" = ${locationId} AND h."lotId" IN (${Prisma.join(lotIds)}) ${exclude}
      GROUP BY h."lotId"`;
    for (const r of rows) result.set(r.lotId, new Prisma.Decimal(r.qty ?? 0));
    return result;
  }

  /** Base quantity each lot has reserved at a location by outgoing operations, optionally leaving out one operation (its own). */
  async reservedOnLots(db: Db, companyId: string, locationId: string, lotIds: string[], excludeOperationId?: string): Promise<Map<string, Prisma.Decimal>> {
    const result = new Map<string, Prisma.Decimal>();
    if (lotIds.length === 0) return result;
    const exclude = excludeOperationId ? Prisma.sql`AND l."operationId" <> ${excludeOperationId}` : Prisma.empty;
    const rows = await db.$queryRaw<Array<{ lotId: string; qty: Prisma.Decimal }>>`
      SELECT r."lotId", SUM(r."baseQuantity") AS qty
      FROM mod_inventory_reservations r
      JOIN mod_inventory_operation_lines l ON l.id = r."operationLineId"
      WHERE r."companyId" = ${companyId} AND r."locationId" = ${locationId} AND r.status = 'ACTIVE'
        AND r."lotId" IN (${Prisma.join(lotIds)}) ${exclude}
      GROUP BY r."lotId"`;
    for (const r of rows) result.set(r.lotId, new Prisma.Decimal(r.qty ?? 0));
    return result;
  }

  /** Base quantity already posted against order lines by completed operations. */
  async postedForOrderLines(db: Db, column: 'salesOrderLineId' | 'purchaseOrderLineId', orderLineIds: string[]): Promise<Map<string, Prisma.Decimal>> {
    const result = new Map<string, Prisma.Decimal>();
    if (orderLineIds.length === 0) return result;
    const col = Prisma.raw(`l."${column}"`);
    const rows = await db.$queryRaw<Array<{ orderLineId: string; qty: Prisma.Decimal }>>`
      SELECT ${col} AS "orderLineId", SUM(CASE WHEN o."returnOfId" IS NOT NULL THEN -m."baseQuantity" ELSE m."baseQuantity" END) AS qty
      FROM mod_inventory_movements m
      JOIN mod_inventory_operation_lines l ON l.id = m."operationLineId"
      JOIN mod_inventory_operations o ON o.id = m."operationId"
      WHERE ${col} IN (${Prisma.join(orderLineIds)})
        AND (o.type = 'DELIVERY' OR o.type = 'RECEIPT' OR o."returnOfId" IS NOT NULL)
      GROUP BY ${col}`;
    for (const r of rows) result.set(r.orderLineId, new Prisma.Decimal(r.qty ?? 0));
    return result;
  }

  /** Owned on-hand and reserved totals for one product across the company. */
  async productTotals(db: Db, companyId: string, productId: string): Promise<{ onHand: Prisma.Decimal; reserved: Prisma.Decimal }> {
    const [row] = await db.$queryRaw<Array<{ onHand: Prisma.Decimal | null; reserved: Prisma.Decimal | null }>>`
      SELECT
        (SELECT SUM(CASE WHEN dl.type IN ('INTERNAL','TRANSIT') THEN m."baseQuantity" ELSE 0 END)
               - SUM(CASE WHEN sl.type IN ('INTERNAL','TRANSIT') THEN m."baseQuantity" ELSE 0 END)
           FROM mod_inventory_movements m
           JOIN mod_inventory_locations dl ON dl.id = m."destinationLocationId"
           JOIN mod_inventory_locations sl ON sl.id = m."sourceLocationId"
          WHERE m."companyId" = ${companyId} AND m."productId" = ${productId}) AS "onHand",
        COALESCE((SELECT SUM(r."baseQuantity") FROM mod_inventory_reservations r
          WHERE r."companyId" = ${companyId} AND r."productId" = ${productId} AND r.status = 'ACTIVE'), 0)
        + COALESCE((SELECT SUM(h."baseQuantity") FROM mod_inventory_stock_holds h
          WHERE h."companyId" = ${companyId} AND h."productId" = ${productId}), 0) AS reserved`;
    return {
      onHand: row?.onHand ? new Prisma.Decimal(row.onHand) : ZERO,
      reserved: row?.reserved ? new Prisma.Decimal(row.reserved) : ZERO,
    };
  }

  /** Total owned stock and reservations at a set of locations (used to guard archiving). */
  async hasStockOrReservations(db: Db, companyId: string, locationIds: string[]): Promise<boolean> {
    if (locationIds.length === 0) return false;
    const ids = Prisma.join(locationIds);
    const [row] = await db.$queryRaw<Array<{ hit: boolean }>>`
      SELECT (
        EXISTS (
          SELECT 1 FROM (
            SELECT "productId", "destinationLocationId" AS lid, "baseQuantity" AS q FROM mod_inventory_movements
            WHERE "companyId" = ${companyId} AND "destinationLocationId" IN (${ids})
            UNION ALL
            SELECT "productId", "sourceLocationId" AS lid, -"baseQuantity" AS q FROM mod_inventory_movements
            WHERE "companyId" = ${companyId} AND "sourceLocationId" IN (${ids})
          ) t GROUP BY t."productId", t.lid HAVING SUM(t.q) <> 0
        )
        OR EXISTS (
          SELECT 1 FROM mod_inventory_reservations
          WHERE "companyId" = ${companyId} AND "locationId" IN (${ids}) AND status = 'ACTIVE'
        )
        OR EXISTS (
          SELECT 1 FROM mod_inventory_stock_holds
          WHERE "companyId" = ${companyId} AND "locationId" IN (${ids})
        )
      ) AS hit`;
    return Boolean(row?.hit);
  }

  async countStockedProducts(db: Db, companyId: string): Promise<number> {
    const [row] = await db.$queryRaw<Array<{ n: bigint }>>`
      SELECT COUNT(*)::bigint AS n FROM (
        SELECT t."productId" FROM (
          SELECT m."productId", m."baseQuantity" AS q FROM mod_inventory_movements m
          JOIN mod_inventory_locations l ON l.id = m."destinationLocationId"
          WHERE m."companyId" = ${companyId} AND l.type IN ('INTERNAL','TRANSIT')
          UNION ALL
          SELECT m."productId", -m."baseQuantity" AS q FROM mod_inventory_movements m
          JOIN mod_inventory_locations l ON l.id = m."sourceLocationId"
          WHERE m."companyId" = ${companyId} AND l.type IN ('INTERNAL','TRANSIT')
        ) t GROUP BY t."productId" HAVING SUM(t.q) <> 0
      ) s`;
    return Number(row?.n ?? 0);
  }

  // -------------------------------------------------------------
  // REPORT
  // -------------------------------------------------------------

  async stockReport(companyId: string, groupBy: StockReportGroupBy, f: StockReportFilters): Promise<{ rows: StockReportRow[]; total: number }> {
    const locationFilter = Prisma.sql`
      ${f.warehouseId ? Prisma.sql`AND l."warehouseId" = ${f.warehouseId}` : Prisma.empty}
      ${f.locationId ? Prisma.sql`AND l.id = ${f.locationId}` : Prisma.empty}`;
    const productFilter = Prisma.sql`
      ${f.productId ? Prisma.sql`AND p.id = ${f.productId}` : Prisma.empty}
      ${f.search ? Prisma.sql`AND (p.name ILIKE ${`%${f.search}%`} OR p."internalReference" ILIKE ${`%${f.search}%`})` : Prisma.empty}`;

    const select = {
      product: Prisma.sql`
        p.id AS "productId", p.name AS "productName", p."internalReference" AS "productSku", u.symbol AS "baseUomSymbol",
        NULL::text AS "warehouseId", NULL::text AS "warehouseCode", NULL::text AS "warehouseName",
        NULL::text AS "locationId", NULL::text AS "locationCode"`,
      warehouse: Prisma.sql`
        p.id AS "productId", p.name AS "productName", p."internalReference" AS "productSku", u.symbol AS "baseUomSymbol",
        w.id AS "warehouseId", w.code AS "warehouseCode", w.name AS "warehouseName",
        NULL::text AS "locationId", NULL::text AS "locationCode"`,
      location: Prisma.sql`
        p.id AS "productId", p.name AS "productName", p."internalReference" AS "productSku", u.symbol AS "baseUomSymbol",
        w.id AS "warehouseId", w.code AS "warehouseCode", w.name AS "warehouseName",
        l.id AS "locationId", l.code AS "locationCode"`,
    }[groupBy];
    const group = {
      product: Prisma.sql`p.id, p.name, p."internalReference", u.symbol`,
      // Per warehouse and product: summing different products' base units would be meaningless
      warehouse: Prisma.sql`w.id, w.code, w.name, p.id, p.name, p."internalReference", u.symbol`,
      location: Prisma.sql`p.id, p.name, p."internalReference", u.symbol, w.id, w.code, w.name, l.id, l.code`,
    }[groupBy];
    const order = {
      product: Prisma.sql`p.name ASC`,
      warehouse: Prisma.sql`w.code ASC NULLS LAST, p.name ASC`,
      location: Prisma.sql`l.code ASC, p.name ASC`,
    }[groupBy];
    const offset = (f.page - 1) * f.limit;

    const rows = await this.prisma.$queryRaw<Array<StockReportRow & { total: bigint }>>`
      WITH bal AS (
        SELECT "productId" AS pid, "destinationLocationId" AS lid, "baseQuantity" AS q
        FROM mod_inventory_movements WHERE "companyId" = ${companyId}
        UNION ALL
        SELECT "productId", "sourceLocationId", -"baseQuantity"
        FROM mod_inventory_movements WHERE "companyId" = ${companyId}
      ), onhand AS (
        SELECT pid, lid, SUM(q) AS q FROM bal GROUP BY pid, lid
      ), res AS (
        SELECT x.pid, x.lid, SUM(x.q) AS q FROM (
          SELECT "productId" AS pid, "locationId" AS lid, "baseQuantity" AS q
          FROM mod_inventory_reservations WHERE "companyId" = ${companyId} AND status = 'ACTIVE'
          UNION ALL
          SELECT "productId", "locationId", "baseQuantity" FROM mod_inventory_stock_holds WHERE "companyId" = ${companyId}
        ) x GROUP BY x.pid, x.lid
      )
      SELECT ${select},
        COALESCE(SUM(o.q), 0) AS "onHand",
        COALESCE(SUM(r.q), 0) AS reserved,
        COUNT(*) OVER () AS total
      FROM onhand o
      JOIN mod_inventory_locations l ON l.id = o.lid AND l.type IN ('INTERNAL','TRANSIT')
      JOIN mod_products p ON p.id = o.pid
      JOIN mod_uoms u ON u.id = p."baseUomId"
      LEFT JOIN mod_inventory_warehouses w ON w.id = l."warehouseId"
      LEFT JOIN res r ON r.pid = o.pid AND r.lid = o.lid
      WHERE l."companyId" = ${companyId} ${locationFilter} ${productFilter}
      GROUP BY ${group}
      HAVING COALESCE(SUM(o.q), 0) <> 0 OR COALESCE(SUM(r.q), 0) <> 0
      ORDER BY ${order}
      LIMIT ${f.limit} OFFSET ${offset}`;

    return {
      rows: rows.map((r) => ({
        ...r,
        onHand: new Prisma.Decimal(r.onHand ?? 0),
        reserved: new Prisma.Decimal(r.reserved ?? 0),
      })),
      total: rows.length > 0 ? Number(rows[0]!.total) : 0,
    };
  }
}
