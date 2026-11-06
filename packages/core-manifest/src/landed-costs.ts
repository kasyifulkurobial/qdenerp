/** Landed costs (Phase 18.10, Odoo 19 stock_landed_costs). */

export type LandedCostStatus = 'DRAFT' | 'POSTED' | 'CANCELLED';

export type LandedCostSplitMethod = 'EQUAL' | 'BY_QUANTITY' | 'BY_CURRENT_COST' | 'BY_WEIGHT' | 'BY_VOLUME';

export const LANDED_COST_SPLIT_LABELS: Record<LandedCostSplitMethod, string> = {
  EQUAL: 'Equal',
  BY_QUANTITY: 'By Quantity',
  BY_CURRENT_COST: 'By Current Cost',
  BY_WEIGHT: 'By Weight',
  BY_VOLUME: 'By Volume',
};

export interface LandedCostListItemDto {
  id: string;
  documentNumber: string;
  date: string;
  status: LandedCostStatus;
  amountTotal: string;
  description: string | null;
  vendorBillId: string | null;
  vendorBillNumber: string | null;
  operationCount: number;
  createdAt: string;
}

export interface LandedCostOperationRefDto {
  id: string;
  documentNumber: string;
  partnerName: string | null;
  validatedAt: string | null;
}

export interface LandedCostLineDto {
  id: string;
  sequence: number;
  productId: string | null;
  productName: string | null;
  name: string;
  accountId: string | null;
  /** "1310 Akrual Biaya Masuk (Clearing)": the account credited when posting */
  accountLabel: string;
  amount: string;
  splitMethod: LandedCostSplitMethod;
}

export interface LandedCostAdjustmentDto {
  id: string;
  costLineId: string;
  costLineName: string;
  productId: string;
  productName: string;
  operationNumber: string;
  /** Base units */
  quantity: string;
  weight: string;
  volume: string;
  formerCost: string;
  additionalCost: string;
  finalCost: string;
}

export interface LandedCostDetailDto extends LandedCostListItemDto {
  operations: LandedCostOperationRefDto[];
  lines: LandedCostLineDto[];
  adjustments: LandedCostAdjustmentDto[];
  journalEntryId: string | null;
  journalEntryNumber: string | null;
  postedAt: string | null;
  cancelledAt: string | null;
  version: number;
}

export interface LandedCostLinePayload {
  productId?: string | null;
  name: string;
  accountId?: string | null;
  /** Negative amounts reverse an earlier landed cost */
  amount: number;
  splitMethod: LandedCostSplitMethod;
}

export interface CreateLandedCostPayload {
  date?: string;
  description?: string | null;
  operationIds: string[];
  lines: LandedCostLinePayload[];
}

export interface UpdateLandedCostPayload extends Partial<CreateLandedCostPayload> {
  version: number;
}

export interface LandedCostEligibleOperationDto {
  id: string;
  documentNumber: string;
  partnerName: string | null;
  validatedAt: string | null;
  productSummary: string;
  value: string;
}
