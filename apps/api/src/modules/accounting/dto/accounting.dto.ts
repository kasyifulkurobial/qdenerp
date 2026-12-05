import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  NotEquals,
  ValidateNested,
} from 'class-validator';
import { Transform, Type } from 'class-transformer';
import { ToNumber } from '../../../common/to-number';

const MONEY = { maxDecimalPlaces: 2, allowNaN: false, allowInfinity: false };
const MAX_AMOUNT = 9999999999999;
const TYPES = ['ASSET', 'LIABILITY', 'EQUITY', 'INCOME', 'EXPENSE'] as const;
const GROUPS = [
  'CURRENT_ASSET', 'FIXED_ASSET', 'OTHER_ASSET', 'CURRENT_LIABILITY', 'LONG_TERM_LIABILITY', 'EQUITY',
  'RETAINED_EARNINGS', 'OPERATING_REVENUE', 'OTHER_INCOME', 'COST_OF_SALES', 'OPERATING_EXPENSE', 'OTHER_EXPENSE',
] as const;
const toInt = ({ value }: { value: unknown }) => (value === undefined || value === '' ? undefined : parseInt(String(value), 10));
const toBool = ({ value }: { value: unknown }) => (value === undefined || value === '' ? undefined : value === true || value === 'true');

// -------------------------------------------------------------
// ACCOUNTS & JOURNALS
// -------------------------------------------------------------

export class CreateAccountDto {
  @Matches(/^[0-9]{3,10}(\.[0-9]{1,4})?$/, { message: 'The account code has 3–10 digits (optional sub-code, e.g. 6100.01)' })
  code: string;

  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name: string;

  @IsIn(TYPES, { message: 'Invalid account type' })
  type: (typeof TYPES)[number];

  @IsOptional()
  @IsIn(GROUPS, { message: 'Invalid report group' })
  reportGroup?: (typeof GROUPS)[number] | null;

  @IsOptional()
  @IsUUID('all')
  parentId?: string | null;

  @IsOptional()
  @IsBoolean()
  reconcilable?: boolean;

  @IsOptional()
  @IsIn(['OPERATING', 'INVESTING', 'FINANCING'], { message: 'Invalid cash flow activity' })
  cashFlowActivity?: 'OPERATING' | 'INVESTING' | 'FINANCING' | null;
}

export class UpdateAccountDto {
  @IsOptional()
  @Matches(/^[0-9]{3,10}(\.[0-9]{1,4})?$/, { message: 'The account code has 3–10 digits (optional sub-code, e.g. 6100.01)' })
  code?: string;

  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name?: string;

  @IsOptional()
  @IsIn(TYPES)
  type?: (typeof TYPES)[number];

  @IsOptional()
  @IsIn(GROUPS)
  reportGroup?: (typeof GROUPS)[number] | null;

  @IsOptional()
  @IsUUID('all')
  parentId?: string | null;

  @IsOptional()
  @IsBoolean()
  reconcilable?: boolean;

  @IsOptional()
  @IsIn(['OPERATING', 'INVESTING', 'FINANCING'], { message: 'Invalid cash flow activity' })
  cashFlowActivity?: 'OPERATING' | 'INVESTING' | 'FINANCING' | null;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class QueryAccountsDto {
  @IsOptional()
  @IsIn(TYPES)
  type?: (typeof TYPES)[number];

  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  @IsOptional()
  @Transform(toBool)
  @IsBoolean()
  includeArchived?: boolean;
}

export class UpdateJournalDto {
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name?: string;

  @IsOptional()
  @IsUUID('all')
  defaultAccountId?: string | null;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

// -------------------------------------------------------------
// MANUAL ENTRIES
// -------------------------------------------------------------

export class ManualEntryLineDto {
  @IsUUID('all', { message: 'Select an account' })
  accountId: string;

  @IsOptional()
  @IsUUID('all')
  partnerId?: string | null;

  @IsString()
  @MinLength(1, { message: 'Enter a line label' })
  @MaxLength(255)
  label: string;

  @ToNumber()
  @IsNumber(MONEY, { message: 'Debit must be a number (max. 2 decimals)' })
  @Min(0, { message: 'Debit cannot be negative' })
  @Max(MAX_AMOUNT)
  debit: number;

  @ToNumber()
  @IsNumber(MONEY, { message: 'Credit must be a number (max. 2 decimals)' })
  @Min(0, { message: 'Credit cannot be negative' })
  @Max(MAX_AMOUNT)
  credit: number;

  /** Analytic distribution { analyticAccountId: percent }; null clears it. Validated in EntriesService. */
  @IsOptional()
  @IsObject({ message: 'Invalid analytic distribution' })
  analyticDistribution?: Record<string, number> | null;
}

export class CreateManualEntryDto {
  @IsUUID('all', { message: 'Select a journal' })
  journalId: string;

  @IsDateString({}, { message: 'Invalid date format' })
  date: string;

  @IsString()
  @MinLength(3, { message: 'The reference needs at least 3 characters' })
  @MaxLength(255)
  reference: string;

  @IsArray()
  @ArrayMinSize(2, { message: 'A journal entry needs at least two lines' })
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => ManualEntryLineDto)
  lines: ManualEntryLineDto[];
}

export class UpdateManualEntryDto {
  @ToNumber()
  @IsInt({ message: 'The document version is required' })
  version: number;

  @IsOptional()
  @IsUUID('all')
  journalId?: string;

  @IsOptional()
  @IsDateString({}, { message: 'Invalid date format' })
  date?: string;

  @IsOptional()
  @IsString()
  @MinLength(3)
  @MaxLength(255)
  reference?: string;

  @IsOptional()
  @IsArray()
  @ArrayMinSize(2, { message: 'A journal entry needs at least two lines' })
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => ManualEntryLineDto)
  lines?: ManualEntryLineDto[];
}

export class VersionDto {
  @ToNumber()
  @IsInt({ message: 'The document version is required' })
  version: number;
}

/** Version check that clients may omit (the action is guarded by the document status anyway) */
export class OptionalVersionDto {
  @IsOptional()
  @ToNumber()
  @IsInt({ message: 'The document version must be a whole number' })
  version?: number;
}

export class ReasonDto extends VersionDto {
  @IsString()
  @MinLength(3, { message: 'The reason needs at least 3 characters' })
  @MaxLength(500)
  reason: string;
}

export class ReverseEntryDto extends ReasonDto {
  /** Reversal date (default today); the lock dates apply to it */
  @IsOptional()
  @IsDateString({}, { message: 'Invalid reversal date' })
  date?: string;
}

export class QueryEntriesDto {
  @IsOptional()
  @IsIn(['DRAFT', 'POSTED', 'REVERSED', 'CANCELLED'])
  status?: 'DRAFT' | 'POSTED' | 'REVERSED' | 'CANCELLED';

  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  @IsOptional()
  @Transform(toInt)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Transform(toInt)
  @IsInt()
  @Min(1)
  @Max(200)
  limit?: number;
}

// -------------------------------------------------------------
// LEDGER & REPORTS
// -------------------------------------------------------------

export class QueryLedgerDto {
  @IsUUID('all', { message: 'Select an account' })
  accountId: string;

  @IsOptional()
  @IsUUID('all')
  journalId?: string;

  @IsOptional()
  @IsDateString({ strict: true })
  dateFrom?: string;

  @IsOptional()
  @IsDateString({ strict: true })
  dateTo?: string;

  @IsOptional()
  @Transform(toInt)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Transform(toInt)
  @IsInt()
  @Min(1)
  @Max(500)
  limit?: number;
}

export class QueryRangeDto {
  @IsOptional()
  @IsDateString({ strict: true })
  dateFrom?: string;

  @IsOptional()
  @IsDateString({ strict: true })
  dateTo?: string;

  @IsOptional()
  @Transform(toBool)
  @IsBoolean()
  compare?: boolean;
}

export class QueryAsOfDto {
  @IsOptional()
  @IsDateString({ strict: true })
  asOf?: string;
}

// -------------------------------------------------------------
// PERIODS
// -------------------------------------------------------------

export class CreatePeriodDto {
  @IsString()
  @MinLength(2)
  @MaxLength(60)
  name: string;

  @IsDateString({}, { message: 'Invalid start date format' })
  startDate: string;

  @IsDateString({}, { message: 'Invalid end date format' })
  endDate: string;
}

export class UnlockPeriodDto {
  @IsString()
  @MinLength(5, { message: 'The unlock reason needs at least 5 characters' })
  @MaxLength(500)
  reason: string;
}

// -------------------------------------------------------------
// BANK RECONCILIATION
// -------------------------------------------------------------

export class StatementLineDto {
  @IsDateString({}, { message: 'Invalid transaction date format' })
  transactionDate: string;

  @IsString()
  @MinLength(2, { message: 'The description needs at least 2 characters' })
  @MaxLength(255)
  description: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  reference?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  externalId?: string | null;

  /** Positive = money in, negative = money out. */
  @ToNumber()
  @IsNumber(MONEY, { message: 'The amount must be a number (max. 2 decimals)' })
  @NotEquals(0, { message: 'The amount cannot be 0' })
  @Min(-MAX_AMOUNT)
  @Max(MAX_AMOUNT)
  amount: number;
}

export class CreateStatementLinesDto {
  @IsUUID('all', { message: 'Select a bank or cash journal' })
  journalId: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => StatementLineDto)
  lines: StatementLineDto[];
}

export class QueryStatementLinesDto {
  @IsOptional()
  @IsUUID('all')
  journalId?: string;

  @IsOptional()
  @IsIn(['UNRECONCILED', 'PARTIAL', 'RECONCILED'])
  status?: 'UNRECONCILED' | 'PARTIAL' | 'RECONCILED';

  @IsOptional()
  @Transform(toInt)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Transform(toInt)
  @IsInt()
  @Min(1)
  @Max(200)
  limit?: number;
}

export class CreateMatchDto {
  @IsUUID('all')
  statementLineId: string;

  @IsUUID('all')
  entryLineId: string;

  @ToNumber()
  @IsNumber(MONEY, { message: 'The match amount must be a number (max. 2 decimals)' })
  @Min(0.01, { message: 'The match amount must be greater than 0' })
  @Max(MAX_AMOUNT)
  amount: number;
}

export class ImportBankCsvDto {
  @IsUUID('all', { message: 'Select a bank or cash journal' })
  journalId: string;

  @IsString()
  @MinLength(5, { message: 'Paste or upload a valid CSV file' })
  @MaxLength(90_000, { message: 'The CSV file is too large. Import it in parts.' })
  csvText: string;

  @IsOptional()
  @IsIn(['AUTO', 'BCA', 'MANDIRI', 'BRI', 'GENERIC'])
  preset?: 'AUTO' | 'BCA' | 'MANDIRI' | 'BRI' | 'GENERIC';

  @IsOptional()
  @Transform(toInt)
  @IsInt()
  @Min(2000)
  @Max(2100)
  yearHint?: number;

  @IsOptional()
  @Transform(toBool)
  @IsBoolean()
  dryRun?: boolean;
}

// -------------------------------------------------------------
// BILL MATCHING
// -------------------------------------------------------------

export class UpdateMatchPolicyDto {
  @ToNumber()
  @IsNumber(MONEY)
  @Min(0)
  @Max(100)
  quantityTolerancePercent: number;

  @ToNumber()
  @IsNumber(MONEY)
  @Min(0)
  @Max(100)
  priceTolerancePercent: number;

  @IsBoolean()
  blockPosting: boolean;

  @IsBoolean()
  requirePurchaseOrder: boolean;
}

export class ApproveMatchDto {
  @IsUUID('all')
  invoiceLineId: string;

  @IsString()
  @MinLength(5, { message: 'The approval reason needs at least 5 characters' })
  @MaxLength(500)
  reason: string;
}

export class QueryMatchingBillsDto {
  @IsOptional()
  @IsIn(['DRAFT', 'POSTED'])
  status?: 'DRAFT' | 'POSTED';

  @IsOptional()
  @Transform(toInt)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Transform(toInt)
  @IsInt()
  @Min(1)
  @Max(50)
  limit?: number;
}
