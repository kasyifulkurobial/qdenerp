/** FEFO (First Expired, First Out) lot picking, Odoo 19 product_expiry removal strategy. */

export interface FefoPickDto {
  lotId: string;
  lotNumber: string;
  expirationDate: string | null;
  removalDate: string | null;
  /** On hand at the location, in base units */
  available: string;
  /** What this lot covers of the requested quantity, in base units */
  take: string;
  status: 'NO_EXPIRY' | 'GOOD' | 'EXPIRING_SOON' | 'EXPIRED';
}

export interface FefoSuggestionDto {
  productId: string;
  productName: string;
  uomSymbol: string;
  requested: string;
  picks: FefoPickDto[];
  /** Part of the request no lot covers (zero when fully covered) */
  shortage: string;
  /** Expired lots were left out */
  skippedExpired: number;
}

export interface AssignFefoLineResultDto {
  lineId: string;
  productName: string;
  picks: Array<{ lotNumber: string; quantity: string }>;
  shortage: string;
}

export interface AssignFefoResultDto {
  operationId: string;
  assignedLines: number;
  lines: AssignFefoLineResultDto[];
}
