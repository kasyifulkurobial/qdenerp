// Manufacturing (Phase 18.13, Odoo 19 `mrp`): work centers, bills of materials and manufacturing orders.

export type MrpProductionStatus = 'DRAFT' | 'CONFIRMED' | 'IN_PROGRESS' | 'DONE' | 'CANCELLED';
export type MrpWorkOrderStatus = 'PENDING' | 'IN_PROGRESS' | 'DONE';
/**
 * NORMAL is manufactured; PHANTOM is a kit (an order that needs it consumes its components instead);
 * SUBCONTRACT is built by a vendor: components are sent to the vendor and the receipt of the goods completes the order.
 */
export type MrpBomType = 'NORMAL' | 'PHANTOM' | 'SUBCONTRACT';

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
  /** The component is a kit: orders consume its own components */
  isKit: boolean;
  /** Current cost of one line unit (average cost, else purchase price; a kit costs the sum of its components) */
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

export interface MrpBomSubcontractorDto {
  partnerId: string;
  partnerName: string;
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
  type: MrpBomType;
  makeToOrder: boolean;
  /** Subcontract recipe: confirming a purchase order sends the missing components to the vendor */
  autoResupply: boolean;
  revision: number;
  componentCount: number;
  operationCount: number;
  /** Cost of one run (components + work orders, or the vendor's price for a subcontract recipe) at current costs */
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
  /** Subcontract recipe: the cheapest valid vendor price for one run (Vendor Prices), 0 without one */
  serviceCost: string;
  lines: MrpBomLineDto[];
  operations: MrpBomOperationDto[];
  byProducts: MrpBomByProductDto[];
  /** Vendors that may build this recipe (type SUBCONTRACT) */
  subcontractors: MrpBomSubcontractorDto[];
}

export interface MrpBomPayload {
  code: string;
  productId: string;
  quantity: number;
  uomId: string;
  notes?: string | null;
  isActive?: boolean;
  type?: MrpBomType;
  makeToOrder?: boolean;
  autoResupply?: boolean;
  version?: number;
  lines: Array<{ componentId: string; quantity: number; uomId: string }>;
  operations?: Array<{ name: string; workCenterId: string; minutes: number }>;
  byProducts?: Array<{ productId: string; quantity: number; uomId: string; costShare: number }>;
  subcontractorIds?: string[];
}

export interface MrpBomRevisionDto {
  id: string;
  revision: number;
  createdAt: string;
  createdByName: string | null;
  componentCount: number;
  operationCount: number;
  quantity: string;
  code: string;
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
  /** Built by a vendor: created when the receipt of the goods was validated */
  isSubcontract: boolean;
  /** What asked for the order, e.g. the sales order that was confirmed */
  origin: string | null;
  scheduledDate: string;
  totalCost: string;
}

export type MrpTracking = 'NONE' | 'LOT' | 'SERIAL';

export interface MrpConsumedLotDto {
  lotId: string;
  lotNumber: string;
  quantity: string;
  expirationDate: string | null;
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
  /** On hand at the component location minus what other documents hold, in the component unit */
  availableQuantity: string;
  /** Held back for this order since it was confirmed (or since availability was last checked) */
  reservedQuantity: string;
  tracking: MrpTracking;
  /** Lots or serials held for the order since it was confirmed (earliest expiry first) */
  reservedLots: MrpConsumedLotDto[];
  /** Lots or serials that were consumed (set when the order is done) */
  lots: MrpConsumedLotDto[];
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

export interface MrpWorkOrderTimeDto {
  id: string;
  userId: string;
  userName: string;
  startedAt: string;
  finishedAt: string | null;
  minutes: string;
}

export interface MrpProductionScrapDto {
  id: string;
  productId: string;
  productName: string;
  quantity: string;
  uomSymbol: string;
  lotNumber: string | null;
  reason: string | null;
  scrapNumber: string;
  totalCost: string;
  createdAt: string;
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
  /** Clock in / clock out per worker; the actual minutes are their sum */
  times: MrpWorkOrderTimeDto[];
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
  scraps: MrpProductionScrapDto[];
  /** Revision of the recipe the order was planned with */
  bomRevision: number | null;
  subcontractorName: string | null;
  /** What the vendor charged (the receipt value before the components were added) */
  serviceCost: string;
  /** The order this one continues (a partly produced order closed with a backorder) */
  backorderOfId: string | null;
  backorderOfNumber: string | null;
  backorders: Array<{ id: string; number: string }>;
  /** Tracking of the finished product, and the lot or serial prefix given to it when the order was done */
  tracking: MrpTracking;
  finishedLotNumber: string | null;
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
  /** Lot (or serial prefix) of the finished goods when the product is tracked; defaults to the order reference */
  finishedLotNumber?: string;
  /** Lots to consume per component; tracked components without an entry take the earliest-expiring lots (FEFO) */
  lots?: Array<{ componentId: string; lots: Array<{ lotId: string; quantity: number }> }>;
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

/** Where a lot came from and where it went: the lots that made it, and the orders that consumed it. */
export interface MrpLotGenealogyDto {
  producedBy: {
    productionId: string;
    number: string;
    finishedAt: string | null;
    components: Array<{ productName: string; lotNumber: string; quantity: string; uomSymbol: string }>;
  } | null;
  consumedIn: Array<{ productionId: string; number: string; finishedAt: string | null; productName: string; finishedLotNumber: string | null; quantity: string; uomSymbol: string }>;
}

export interface MrpScrapPayload {
  productId: string;
  quantity: number;
  lotId?: string | null;
  reason?: string | null;
}

// ---- Subcontracting (Odoo mrp_subcontracting) ----

export interface MrpSubcontractComponentDto {
  productId: string;
  productName: string;
  uomSymbol: string;
  /** Needed for one run of the recipe */
  perRun: string;
}

export interface MrpSubcontractRecipeDto {
  bomId: string;
  code: string;
  productId: string;
  productName: string;
  quantity: string;
  uomSymbol: string;
  subcontractors: Array<{ partnerId: string; name: string }>;
  autoResupply: boolean;
  components: MrpSubcontractComponentDto[];
}

export interface MrpSubcontractVendorDto {
  partnerId: string;
  name: string;
  /** The vendor's own subcontracting location; null while nothing was ever sent */
  locationId: string | null;
  locationCode: string | null;
  held: Array<{ productId: string; productName: string; uomSymbol: string; quantity: string }>;
}

export interface MrpSubcontractOverviewDto {
  recipes: MrpSubcontractRecipeDto[];
  /** What each subcontractor holds */
  vendors: MrpSubcontractVendorDto[];
}

export interface MrpSubcontractRequirementDto {
  purchaseOrderId: string;
  purchaseOrderNumber: string;
  vendorId: string;
  vendorName: string;
  lines: Array<{
    lineId: string;
    productId: string;
    productName: string;
    bomId: string;
    bomCode: string;
    uomSymbol: string;
    ordered: string;
    received: string;
    remaining: string;
    components: Array<{ productId: string; productName: string; uomSymbol: string; needed: string; atSubcontractor: string; toSend: string }>;
  }>;
}

export interface MrpResupplyPayload {
  bomId: string;
  /** The subcontractor the components go to (one of the recipe's vendors) */
  subcontractorId: string;
  /** Finished goods the components are meant for, in the unit of the recipe */
  quantity: number;
  sourceLocationId: string;
}

export interface MrpResupplyResultDto {
  operationId: string;
  documentNumber: string;
  lines: Array<{ productName: string; quantity: string; uomSymbol: string; lotNumber: string | null }>;
}
