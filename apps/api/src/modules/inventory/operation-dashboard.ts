import { startOfLocalDay } from '../../common/date-range';
import type {
  OperationGraphPointDto,
  OperationScheduleBucket,
  OperationTypeCardDto,
  StockOperationType,
} from '@nusa-erp/core-manifest';

// =============================================================
// OPERATION DASHBOARD (Odoo 19 parity: stock.picking.type kanban)
// Pure functions only — no Prisma access — so they stay easy to test and reuse.
// =============================================================

const DAY_MS = 24 * 60 * 60 * 1000;

/** Bucket order and display metadata (mirrors Odoo `_prepare_graph_data`). */
const BUCKETS: { bucket: OperationScheduleBucket; label: string; kind: OperationGraphPointDto['kind'] }[] = [
  { bucket: 'before', label: 'Before', kind: 'past' },
  { bucket: 'yesterday', label: 'Yesterday', kind: 'past' },
  { bucket: 'today', label: 'Today', kind: 'present' },
  { bucket: 'day_1', label: 'Tomorrow', kind: 'future' },
  { bucket: 'day_2', label: 'Day after tomorrow', kind: 'future' },
  { bucket: 'after', label: 'After', kind: 'future' },
];

export const SCHEDULE_BUCKET_KEYS = BUCKETS.map((b) => b.bucket);

/** First instant of the Jakarta day of `now`: "today", "late" and the schedule buckets follow the business day, not the server's clock */
export function startOfDay(now: Date = new Date()): Date {
  return startOfLocalDay(now);
}

/**
 * Half-open date range [gte, lt) for a bucket, relative to the start of today.
 * `before` has no lower bound and `after` has no upper bound.
 */
export function scheduleBucketRange(bucket: OperationScheduleBucket, startToday: Date): { gte?: Date; lt?: Date } {
  const at = (days: number) => new Date(startToday.getTime() + days * DAY_MS);
  switch (bucket) {
    case 'before':
      return { lt: at(-1) };
    case 'yesterday':
      return { gte: at(-1), lt: at(0) };
    case 'today':
      return { gte: at(0), lt: at(1) };
    case 'day_1':
      return { gte: at(1), lt: at(2) };
    case 'day_2':
      return { gte: at(2), lt: at(3) };
    case 'after':
      return { gte: at(3) };
  }
}

/** Assigns a scheduled date to its bucket (mirrors Odoo `calculate_date_category`). */
export function scheduleBucketOf(date: Date, startToday: Date): OperationScheduleBucket {
  const diffDays = Math.floor((date.getTime() - startToday.getTime()) / DAY_MS);
  if (diffDays < -1) return 'before';
  if (diffDays === -1) return 'yesterday';
  if (diffDays === 0) return 'today';
  if (diffDays === 1) return 'day_1';
  if (diffDays === 2) return 'day_2';
  return 'after';
}

// -------------------------------------------------------------
// Card building
// -------------------------------------------------------------

export interface DashboardWarehouse {
  id: string | null;
  name: string;
  code: string;
}

export interface DashboardOperationTypeConfig {
  id: string;
  warehouseId: string | null;
  warehouseName: string | null;
  warehouseCode: string | null;
  type: StockOperationType;
  name: string;
  sequencePrefix: string;
  showOnDashboard: boolean;
  sequence: number;
}

export interface DashboardOperation {
  type: StockOperationType;
  status: string;
  warehouseId: string | null;
  operationTypeId?: string | null;
  scheduledDate: Date;
  backorderOfId: string | null;
}

type CardDefinition = Omit<OperationTypeCardDto, 'toProcessCount' | 'readyCount' | 'waitingCount' | 'lateCount' | 'backordersCount' | 'graph'>;

const WAREHOUSE_CARD_TYPES: { type: StockOperationType; title: string; suffix: string; actionLabel: string }[] = [
  { type: 'RECEIPT', title: 'Receipts', suffix: 'IN', actionLabel: 'To Receive' },
  { type: 'DELIVERY', title: 'Delivery Orders', suffix: 'OUT', actionLabel: 'To Deliver' },
  { type: 'INTERNAL_TRANSFER', title: 'Internal Transfers', suffix: 'INT', actionLabel: 'To Process' },
];

function cardDefinitions(warehouses: DashboardWarehouse[], configs?: DashboardOperationTypeConfig[]): CardDefinition[] {
  if (configs && configs.length > 0) {
    return configs
      .filter((c) => c.showOnDashboard)
      .sort((a, b) => a.sequence - b.sequence)
      .map((c) => {
        const wh = warehouses.find((w) => w.id === c.warehouseId);
        const whName = c.warehouseName || wh?.name || (c.warehouseId ? 'Warehouse' : 'All Warehouses');
        const whCode = c.warehouseCode || wh?.code || (c.warehouseId ? 'WH' : 'INV');
        const actionLabel =
          c.type === 'RECEIPT' ? 'To Receive' : c.type === 'DELIVERY' ? 'To Deliver' : 'To Process';
        return {
          id: c.id,
          operationTypeId: c.id,
          warehouseId: c.warehouseId,
          warehouseName: whName,
          warehouseCode: whCode,
          type: c.type,
          title: c.name,
          code: c.sequencePrefix,
          actionLabel,
        };
      });
  }

  const scoped = warehouses.length > 0 ? warehouses : [{ id: null, name: 'Default Warehouse', code: 'WH' }];
  const defs: CardDefinition[] = scoped.flatMap((wh) =>
    WAREHOUSE_CARD_TYPES.map((t) => ({
      id: `${wh.id ?? 'wh'}:${t.type}`,
      operationTypeId: null,
      warehouseId: wh.id,
      warehouseName: wh.name,
      warehouseCode: wh.code,
      type: t.type,
      title: t.title,
      code: `${wh.code}/${t.suffix}`,
      actionLabel: t.actionLabel,
    })),
  );
  // Adjustments are company-wide, like Odoo's single inventory adjustment entry point.
  defs.push({
    id: 'all:ADJUSTMENT',
    operationTypeId: null,
    warehouseId: null,
    warehouseName: 'All Warehouses',
    warehouseCode: 'INV',
    type: 'ADJUSTMENT',
    title: 'Inventory Adjustments',
    code: 'INV/ADJ',
    actionLabel: 'To Process',
  });
  return defs;
}

/**
 * Builds the kanban cards for the inventory overview.
 * Operations without a warehouse are attributed to the first warehouse.
 */
export function buildOperationCards(
  warehouses: DashboardWarehouse[],
  openOperations: DashboardOperation[],
  configs?: DashboardOperationTypeConfig[],
  now: Date = new Date(),
): OperationTypeCardDto[] {
  const startToday = startOfDay(now);
  const fallbackWarehouseId = warehouses[0]?.id ?? null;
  const defs = cardDefinitions(warehouses, configs);

  // Track which (type, warehouseId) key has already claimed unlinked legacy operations so multiple
  // OperationTypeConfigs of the same (type, warehouseId) never double-count the same operations.
  const firstCardByBucket = new Map<string, string>();
  for (const def of defs) {
    const key = def.type === 'ADJUSTMENT' ? 'ADJUSTMENT' : `${def.type}|${def.warehouseId ?? ''}`;
    if (!firstCardByBucket.has(key)) firstCardByBucket.set(key, def.id);
  }

  return defs.map((def) => {
    const bucketKey = def.type === 'ADJUSTMENT' ? 'ADJUSTMENT' : `${def.type}|${def.warehouseId ?? ''}`;
    const isPrimaryForBucket = firstCardByBucket.get(bucketKey) === def.id;
    const ops = openOperations.filter((op) => {
      if (op.operationTypeId && def.operationTypeId) {
        return op.operationTypeId === def.operationTypeId;
      }
      if (!isPrimaryForBucket) return false;
      return op.type === def.type && (def.type === 'ADJUSTMENT' || (op.warehouseId ?? fallbackWarehouseId) === def.warehouseId);
    });

    const bucketCounts = new Map<OperationScheduleBucket, number>(SCHEDULE_BUCKET_KEYS.map((b) => [b, 0]));
    for (const op of ops) {
      const bucket = scheduleBucketOf(op.scheduledDate, startToday);
      bucketCounts.set(bucket, (bucketCounts.get(bucket) ?? 0) + 1);
    }

    return {
      ...def,
      toProcessCount: ops.length,
      readyCount: ops.filter((op) => op.status === 'READY').length,
      waitingCount: ops.filter((op) => op.status === 'DRAFT').length,
      lateCount: ops.filter((op) => op.scheduledDate < startToday).length,
      backordersCount: ops.filter((op) => op.backorderOfId !== null).length,
      graph: BUCKETS.map((b) => ({ ...b, count: bucketCounts.get(b.bucket) ?? 0 })),
    };
  });
}

