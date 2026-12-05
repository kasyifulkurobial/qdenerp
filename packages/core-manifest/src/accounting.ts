// =============================================================
// ACCOUNTING MODULE CONTRACTS (Phase 12)
// Amounts are decimal strings (IDR, 2 decimals). Balances are always derived from posted journal lines.
// =============================================================
import type { FinancialAccountType, FinancialJournalType, JournalEntryDto } from './invoicing.js';

export type ReportGroup =
  | 'CURRENT_ASSET'
  | 'FIXED_ASSET'
  | 'OTHER_ASSET'
  | 'CURRENT_LIABILITY'
  | 'LONG_TERM_LIABILITY'
  | 'EQUITY'
  | 'RETAINED_EARNINGS'
  | 'OPERATING_REVENUE'
  | 'OTHER_INCOME'
  | 'COST_OF_SALES'
  | 'OPERATING_EXPENSE'
  | 'OTHER_EXPENSE';

export type ManualEntryStatus = 'DRAFT' | 'POSTED' | 'REVERSED' | 'CANCELLED';
export type AccountingPeriodStatus = 'OPEN' | 'LOCKED';
export type StatementLineStatus = 'UNRECONCILED' | 'PARTIAL' | 'RECONCILED';
export type BillMatchClass = 'MATCHED' | 'QUANTITY_MISMATCH' | 'PRICE_MISMATCH' | 'MISSING_RECEIPT' | 'MISSING_PURCHASE_ORDER' | 'REVIEW_REQUIRED';

export interface PageResult<T> {
  items: T[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export type CashFlowActivity = 'OPERATING' | 'INVESTING' | 'FINANCING';

export interface AccountDto {
  id: string;
  code: string;
  name: string;
  type: FinancialAccountType;
  role: string | null;
  reportGroup: ReportGroup | null;
  parentId: string | null;
  parentCode: string | null;
  reconcilable: boolean;
  /** Explicit cash flow activity (null = derived from the report group) */
  cashFlowActivity: CashFlowActivity | null;
  isActive: boolean;
  isControlAccount: boolean;
  /** Posted lines exist: type and code are frozen. */
  hasPostings: boolean;
  balance: string;
}

export interface CreateAccountPayload {
  code: string;
  name: string;
  type: FinancialAccountType;
  reportGroup?: ReportGroup | null;
  parentId?: string | null;
  reconcilable?: boolean;
  cashFlowActivity?: CashFlowActivity | null;
}

export interface UpdateAccountPayload {
  code?: string;
  name?: string;
  type?: FinancialAccountType;
  reportGroup?: ReportGroup | null;
  parentId?: string | null;
  reconcilable?: boolean;
  cashFlowActivity?: CashFlowActivity | null;
  isActive?: boolean;
}

export interface StarterChartResult {
  created: string[];
  skipped: string[];
}

export interface JournalConfigDto {
  id: string;
  code: string;
  name: string;
  type: FinancialJournalType;
  defaultAccountId: string | null;
  defaultAccountCode: string | null;
  defaultAccountName: string | null;
  isActive: boolean;
  entryCount: number;
}

export interface UpdateJournalPayload {
  name?: string;
  defaultAccountId?: string | null;
  isActive?: boolean;
}

export interface ManualEntryLineDto {
  id: string;
  sequence: number;
  accountId: string;
  accountCode: string;
  accountName: string;
  partnerId: string | null;
  partnerName: string | null;
  label: string;
  debit: string;
  credit: string;
  /** { analyticAccountId: percent } or null */
  analyticDistribution: Record<string, number> | null;
}

export interface ManualEntryListItemDto {
  id: string;
  entryNumber: string | null;
  journalCode: string;
  date: string;
  reference: string;
  status: ManualEntryStatus;
  totalDebit: string;
  createdAt: string;
}

export interface ManualEntryDetailDto extends ManualEntryListItemDto {
  journalId: string;
  totalCredit: string;
  isBalanced: boolean;
  version: number;
  createdByName: string | null;
  postedAt: string | null;
  reversedAt: string | null;
  reversalReason: string | null;
  lines: ManualEntryLineDto[];
  journalEntries: JournalEntryDto[];
}

export interface ManualEntryLinePayload {
  accountId: string;
  partnerId?: string | null;
  label: string;
  debit: number;
  credit: number;
  analyticDistribution?: Record<string, number> | null;
}

export interface CreateManualEntryPayload {
  journalId: string;
  date: string;
  reference: string;
  lines: ManualEntryLinePayload[];
}

export interface UpdateManualEntryPayload extends Partial<CreateManualEntryPayload> {
  version: number;
}

export interface LedgerLineDto {
  entryLineId: string;
  entryId: string;
  entryNumber: string;
  journalCode: string;
  date: string;
  reference: string;
  label: string;
  partnerName: string | null;
  debit: string;
  credit: string;
  runningBalance: string;
  source: { kind: 'INVOICE' | 'PAYMENT' | 'MANUAL' | 'OTHER'; id: string | null };
}

export interface GeneralLedgerDto {
  account: { id: string; code: string; name: string; type: FinancialAccountType };
  dateFrom: string | null;
  dateTo: string | null;
  openingBalance: string;
  periodDebit: string;
  periodCredit: string;
  closingBalance: string;
  lines: PageResult<LedgerLineDto>;
}

export interface TrialBalanceRowDto {
  accountId: string;
  code: string;
  name: string;
  type: FinancialAccountType;
  isActive: boolean;
  openingDebit: string;
  openingCredit: string;
  periodDebit: string;
  periodCredit: string;
  closingDebit: string;
  closingCredit: string;
}

export interface TrialBalanceDto {
  dateFrom: string | null;
  dateTo: string;
  rows: TrialBalanceRowDto[];
  totals: Omit<TrialBalanceRowDto, 'accountId' | 'code' | 'name' | 'type' | 'isActive'>;
  isBalanced: boolean;
}

export interface ReportLineDto {
  accountId: string | null;
  code: string | null;
  name: string;
  group: string;
  amount: string;
  compareAmount: string | null;
}

export interface ProfitLossDto {
  dateFrom: string;
  dateTo: string;
  compareFrom: string | null;
  compareTo: string | null;
  income: ReportLineDto[];
  expense: ReportLineDto[];
  totalIncome: string;
  totalExpense: string;
  /** Totals of the comparison period (null without comparison) */
  compareTotalIncome: string | null;
  compareTotalExpense: string | null;
  netProfit: string;
  compareNetProfit: string | null;
}

export interface BalanceSheetDto {
  asOf: string;
  assets: ReportLineDto[];
  liabilities: ReportLineDto[];
  equity: ReportLineDto[];
  totalAssets: string;
  totalLiabilities: string;
  totalEquity: string;
  /** totalAssets − (totalLiabilities + totalEquity); must be 0. */
  difference: string;
  isBalanced: boolean;
}

export interface AccountingOverviewDto {
  cashAndBank: string;
  receivable: string;
  payable: string;
  monthIncome: string;
  monthExpense: string;
  draftEntries: number;
  unreconciledStatementLines: number;
  billsNeedingReview: number;
  lockedPeriods: number;
  ledgerBalanced: boolean;
}

export interface AccountingPeriodDto {
  id: string;
  name: string;
  startDate: string;
  endDate: string;
  status: AccountingPeriodStatus;
  lockedAt: string | null;
  lockedByName: string | null;
  entryCount: number;
}

export interface CreatePeriodPayload {
  name: string;
  startDate: string;
  endDate: string;
}

export interface StatementLineDto {
  id: string;
  journalId: string;
  journalCode: string;
  transactionDate: string;
  description: string;
  reference: string | null;
  externalId: string | null;
  amount: string;
  reconciledAmount: string;
  remaining: string;
  status: StatementLineStatus;
  matches: Array<{ id: string; entryNumber: string; amount: string; status: 'ACTIVE' | 'REVERSED'; createdAt: string }>;
}

export interface CreateStatementLinesPayload {
  journalId: string;
  lines: Array<{ transactionDate: string; description: string; reference?: string | null; externalId?: string | null; amount: number }>;
}

export interface CreateStatementLinesResult {
  created: StatementLineDto[];
  possibleDuplicates: string[];
}

export type BankCsvPreset = 'AUTO' | 'BCA' | 'MANDIRI' | 'BRI' | 'GENERIC';

export interface ParsedBankCsvLineDto {
  transactionDate: string;
  description: string;
  reference: string | null;
  externalId: string | null;
  amount: number;
}

export interface ImportBankCsvPayload {
  journalId: string;
  csvText: string;
  preset?: BankCsvPreset;
  yearHint?: number;
  dryRun?: boolean;
}

export interface ImportBankCsvResult {
  detectedPreset: BankCsvPreset;
  parsedLines: ParsedBankCsvLineDto[];
  created: StatementLineDto[];
  possibleDuplicates: string[];
  /** Lines of the file that were already recorded and were not imported again */
  skippedDuplicates: number;
}

export interface ReconciliationCandidateDto {
  entryLineId: string;
  entryId: string;
  entryNumber: string;
  date: string;
  reference: string;
  label: string;
  partnerName: string | null;
  /** Signed bank movement: debit − credit on the bank account. */
  amount: string;
  remaining: string;
  isExactMatch: boolean;
}

export interface CreateMatchPayload {
  statementLineId: string;
  entryLineId: string;
  amount: number;
}

export interface BillMatchPolicyDto {
  quantityTolerancePercent: string;
  priceTolerancePercent: string;
  blockPosting: boolean;
  requirePurchaseOrder: boolean;
}

export interface BillMatchLineDto {
  invoiceLineId: string;
  productName: string;
  purchaseOrderLineId: string | null;
  uomName: string | null;
  orderedQuantity: string | null;
  receivedQuantity: string | null;
  billedOtherQuantity: string;
  billQuantity: string;
  purchasePrice: string | null;
  billPrice: string;
  classification: BillMatchClass;
  reasons: string[];
  blocking: boolean;
  approved: boolean;
  approval: { reason: string; approvedByName: string | null; createdAt: string } | null;
}

export interface BillMatchDto {
  invoiceId: string;
  documentNumber: string | null;
  status: string;
  vendorName: string;
  purchaseOrderId: string | null;
  purchaseOrderNumber: string | null;
  overall: BillMatchClass;
  /** Lines still blocking posting under the current policy (unapproved). */
  blockingCount: number;
  lines: BillMatchLineDto[];
}

export interface ApproveMatchPayload {
  invoiceLineId: string;
  reason: string;
}

export interface PurchaseOrderMatchDto {
  purchaseOrderId: string;
  status: 'NOT_BILLED' | 'PARTIAL' | 'MATCHED' | 'NEEDS_REVIEW';
  bills: Array<{ invoiceId: string; documentNumber: string | null; overall: BillMatchClass }>;
  lines: Array<{ purchaseOrderLineId: string; productName: string; ordered: string; received: string | null; billed: string }>;
}

// -------------------------------------------------------------
// CASH FLOW STATEMENT (Phase 18.9, Odoo 19 account_reports, direct method)
// -------------------------------------------------------------
export type CashFlowSectionKey = 'operating' | 'investing' | 'financing' | 'unclassified';

export type CashFlowLineKey =
  | 'advance_customers'
  | 'received_operating'
  | 'advance_suppliers'
  | 'paid_operating'
  | 'investing_in'
  | 'investing_out'
  | 'financing_in'
  | 'financing_out'
  | 'unclassified_in'
  | 'unclassified_out';

export interface CashFlowAccountLineDto {
  accountId: string | null;
  code: string | null;
  name: string;
  /** Cash in positive, cash out negative */
  amount: string;
}

export interface CashFlowLineDto {
  key: CashFlowLineKey;
  label: string;
  amount: string;
  accounts: CashFlowAccountLineDto[];
}

export interface CashFlowSectionDto {
  key: CashFlowSectionKey;
  label: string;
  amount: string;
  lines: CashFlowLineDto[];
}

export interface CashFlowMonthDto {
  /** YYYY-MM */
  month: string;
  inflow: string;
  outflow: string;
  net: string;
  closingBalance: string;
}

export interface CashFlowReportDto {
  dateFrom: string;
  dateTo: string;
  journalIds: string[];
  liquidityAccounts: Array<{ id: string; code: string; name: string }>;
  openingBalance: string;
  netIncrease: string;
  closingBalance: string;
  /** closing - opening - net increase; shown only when not zero (Odoo "Unexplained Difference") */
  unexplainedDifference: string;
  sections: CashFlowSectionDto[];
  months: CashFlowMonthDto[];
  /** Cash and equivalents divided by current liabilities at the end date; null without liabilities */
  cashRatio: { cash: string; currentLiabilities: string; ratio: string | null };
}

export interface ReconcileModelLineDto {
  id: string;
  sequence: number;
  accountId: string;
  accountCode: string;
  accountName: string;
  label: string | null;
  amountType: 'PERCENTAGE' | 'FIXED';
  /** A percentage of what is left on the statement line, or a fixed amount */
  amount: string;
}

/** A recipe for the entry that settles a bank statement line nothing else explains (bank charges, interest, rounding) */
export interface ReconcileModelDto {
  id: string;
  name: string;
  isActive: boolean;
  journalId: string | null;
  journalCode: string | null;
  lines: ReconcileModelLineDto[];
}

export interface ReconcileModelLinePayload {
  accountId: string;
  label?: string | null;
  amountType: 'PERCENTAGE' | 'FIXED';
  amount: number;
}

export interface CreateReconcileModelPayload {
  name: string;
  journalId?: string | null;
  lines: ReconcileModelLinePayload[];
}

export interface UpdateReconcileModelPayload {
  name?: string;
  isActive?: boolean;
  journalId?: string | null;
  lines?: ReconcileModelLinePayload[];
}

/** Lock dates of the company (Odoo 19): nothing is posted on or before them. Dates are YYYY-MM-DD, null = not set. */
export interface LockDatesDto {
  /** No entry of any journal */
  fiscalLockDate: string | null;
  /** No entry that carries tax */
  taxLockDate: string | null;
  /** No entry of a sales journal */
  saleLockDate: string | null;
  /** No entry of a purchase journal */
  purchaseLockDate: string | null;
  /** Nothing, for everyone; it can only move forward */
  hardLockDate: string | null;
}

export type UpdateLockDatesPayload = Partial<LockDatesDto>;

/** What the automatic matching of a bank journal did: lines it matched, and the ones it left to a person */
export interface AutoMatchResult {
  checked: number;
  matched: number;
  /** More than one journal item fits the line */
  ambiguous: number;
  /** No journal item fits the line */
  notFound: number;
}
