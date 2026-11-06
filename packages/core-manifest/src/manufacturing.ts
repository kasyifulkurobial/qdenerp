// Manufacturing (Phase 18.13, Odoo 19 `mrp`): work centers, bills of materials and manufacturing orders.

export type MrpProductionStatus = 'DRAFT' | 'CONFIRMED' | 'IN_PROGRESS' | 'DONE' | 'CANCELLED';
export type MrpWorkOrderStatus = 'PENDING' | 'IN_PROGRESS' | 'DONE';

export interface MrpWorkCenterDto {
  id: string;
  code: string;
  name: string;
  /** Rupiah per hour, 2 decimals */
  costPerHour: string;
  isActive: boolean;
  version: number;
}

export interface MrpWorkCenterPayload {
  code: string;
  name: string;
  costPerHour: number;
  isActive?: boolean;
  version?: number;
}

export interface MrpBomLineDto {
  id: string;
  componentId: string;
  componentName: string;
  componentSku: string | null;
  quantity: string;
  uomId: string;
  uomSymbol: string;
  /** Current cost of one line unit (average cost, else purchase price) */
  unitCost: string;
  lineCost: string;
}

export interface MrpBomByProductDto {
  id: string;
  productId: string;
  productName: string;
  quantity: string;
  uomId: string;
  uomSymbol: string;
  /** Percent of the run's cost this by-product carries */
  costShare: string;
}

export interface MrpBomOperationDto {
  id: string;
  name: string;
  workCenterId: string;
  workCenterName: string;
  minutes: string;
  costPerHour: string;
  cost: string;
}

export interface MrpBomListItemDto {
  id: string;
  code: string;
  productId: string;
  productName: string;
  productSku: string | null;
  quantity: string;
  uomSymbol: string;
  isActive: boolean;
  componentCount: number;
  operationCount: number;
  /** Cost of one run (components + work orders) at current costs */
  totalCost: string;
  /** Cost of one finished unit */
  unitCost: string;
}

export interface MrpBomDetailDto extends MrpBomListItemDto {
  uomId: string;
  notes: string | null;
  version: number;
  materialCost: string;
  laborCost: string;
  lines: MrpBomLineDto[];
  operations: MrpBomOperationDto[];
  byProducts: MrpBomByProductDto[];
}

export interface MrpBomPayload {
  code: string;
  productId: string;
  quantity: number;
  uomId: string;
  notes?: string | null;
  isActive?: boolean;
  version?: number;
  lines: Array<{ componentId: string; quantity: number; uomId: string }>;
  operations?: Array<{ name: string; workCenterId: string; minutes: number }>;
  byProducts?: Array<{ productId: string; quantity: number; uomId: string; costShare: number }>;
}

export interface MrpProductionListItemDto {
  id: string;
  number: string;
  productId: string;
  productName: string;
  quantity: string;
  producedQuantity: string;
  uomSymbol: string;
  status: MrpProductionStatus;
  bomCode: string;
  scheduledDate: string;
  totalCost: string;
}

export interface MrpProductionComponentDto {
  id: string;
  productId: string;
  productName: string;
  productSku: string | null;
  uomId: string;
  uomSymbol: string;
  plannedQuantity: string;
  consumedQuantity: string;
  /** On hand at the component location, in the component unit (before the order is done) */
  availableQuantity: string;
  unitCost: string;
  totalCost: string;
}

export interface MrpProductionByProductDto {
  id: string;
  productId: string;
  productName: string;
  uomSymbol: string;
  plannedQuantity: string;
  producedQuantity: string;
  costShare: string;
  unitCost: string;
  totalCost: string;
}

export interface MrpWorkOrderDto {
  id: string;
  name: string;
  workCenterId: string;
  workCenterName: string;
  plannedMinutes: string;
  actualMinutes: string;
  costPerHour: string;
  status: MrpWorkOrderStatus;
  startedAt: string | null;
  finishedAt: string | null;
}

export interface MrpProductionDetailDto extends MrpProductionListItemDto {
  bomId: string;
  uomId: string;
  componentLocationId: string;
  componentLocationCode: string;
  finishedLocationId: string;
  finishedLocationCode: string;
  notes: string | null;
  cancelReason: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  version: number;
  materialCost: string;
  laborCost: string;
  unitCost: string;
  consumeOperationId: string | null;
  consumeOperationNumber: string | null;
  produceOperationId: string | null;
  produceOperationNumber: string | null;
  components: MrpProductionComponentDto[];
  workOrders: MrpWorkOrderDto[];
  byProducts: MrpProductionByProductDto[];
  /** The order this one continues (a partly produced order closed with a backorder) */
  backorderOfId: string | null;
  backorderOfNumber: string | null;
  backorders: Array<{ id: string; number: string }>;
  /** True when every component is available in the planned quantity */
  componentsAvailable: boolean;
}

export interface MrpProductionCreatePayload {
  productId: string;
  bomId?: string | null;
  quantity: number;
  componentLocationId: string;
  finishedLocationId: string;
  scheduledDate?: string | null;
  notes?: string | null;
}

export interface MrpProductionDonePayload {
  version: number;
  /** Defaults to the planned quantity */
  producedQuantity?: number;
  /** When less than planned was produced: open a new confirmed order for the rest (Odoo backorder) */
  createBackorder?: boolean;
  /** Defaults to the planned quantity scaled to what was produced */
  components?: Array<{ id: string; consumedQuantity: number }>;
}

export interface MrpCostAnalysisRowDto {
  productionId: string;
  number: string;
  finishedAt: string | null;
  producedQuantity: string;
  materialCost: string;
  laborCost: string;
  totalCost: string;
  unitCost: string;
}
