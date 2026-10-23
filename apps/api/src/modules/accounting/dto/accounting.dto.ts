import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsNumber,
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
  @Matches(/^[0-9]{3,10}(\.[0-9]{1,4})?$/, { message: 'Kode akun 3–10 digit (opsional sub-kode, mis. 6100.01)' })
  code: string;

  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name: string;

  @IsIn(TYPES, { message: 'Tipe akun tidak valid' })
  type: (typeof TYPES)[number];

  @IsOptional()
  @IsIn(GROUPS, { message: 'Kelompok laporan tidak valid' })
  reportGroup?: (typeof GROUPS)[number] | null;

  @IsOptional()
  @IsUUID('all')
  parentId?: string | null;

  @IsOptional()
  @IsBoolean()
  reconcilable?: boolean;
}

export class UpdateAccountDto {
  @IsOptional()
  @Matches(/^[0-9]{3,10}(\.[0-9]{1,4})?$/, { message: 'Kode akun 3–10 digit (opsional sub-kode, mis. 6100.01)' })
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
  @IsUUID('all', { message: 'Akun wajib dipilih' })
  accountId: string;

  @IsOptional()
  @IsUUID('all')
  partnerId?: string | null;

  @IsString()
  @MinLength(1, { message: 'Keterangan baris wajib diisi' })
  @MaxLength(255)
  label: string;

  @Type(() => Number)
  @IsNumber(MONEY, { message: 'Debit harus berupa angka (maks. 2 desimal)' })
  @Min(0, { message: 'Debit tidak boleh negatif' })
  @Max(MAX_AMOUNT)
  debit: number;

  @Type(() => Number)
  @IsNumber(MONEY, { message: 'Kredit harus berupa angka (maks. 2 desimal)' })
  @Min(0, { message: 'Kredit tidak boleh negatif' })
  @Max(MAX_AMOUNT)
  credit: number;
}

export class CreateManualEntryDto {
  @IsUUID('all', { message: 'Jurnal wajib dipilih' })
  journalId: string;

  @IsDateString({}, { message: 'Format tanggal tidak valid' })
  date: string;

  @IsString()
  @MinLength(3, { message: 'Referensi/keterangan minimal 3 karakter' })
  @MaxLength(255)
  reference: string;

  @IsArray()
  @ArrayMinSize(2, { message: 'Jurnal minimal memiliki dua baris' })
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => ManualEntryLineDto)
  lines: ManualEntryLineDto[];
}

export class UpdateManualEntryDto {
  @Type(() => Number)
  @IsInt({ message: 'Versi dokumen wajib disertakan' })
  version: number;

  @IsOptional()
  @IsUUID('all')
  journalId?: string;

  @IsOptional()
  @IsDateString({}, { message: 'Format tanggal tidak valid' })
  date?: string;

  @IsOptional()
  @IsString()
  @MinLength(3)
  @MaxLength(255)
  reference?: string;

  @IsOptional()
  @IsArray()
  @ArrayMinSize(2, { message: 'Jurnal minimal memiliki dua baris' })
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => ManualEntryLineDto)
  lines?: ManualEntryLineDto[];
}

export class VersionDto {
  @Type(() => Number)
  @IsInt({ message: 'Versi dokumen wajib disertakan' })
  version: number;
}

export class ReasonDto extends VersionDto {
  @IsString()
  @MinLength(3, { message: 'Alasan minimal 3 karakter' })
  @MaxLength(500)
  reason: string;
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
  @IsUUID('all', { message: 'Akun wajib dipilih' })
  accountId: string;

  @IsOptional()
  @IsUUID('all')
  journalId?: string;

  @IsOptional()
  @IsDateString()
  dateFrom?: string;

  @IsOptional()
  @IsDateString()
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
  @IsDateString()
  dateFrom?: string;

  @IsOptional()
  @IsDateString()
  dateTo?: string;

  @IsOptional()
  @Transform(toBool)
  @IsBoolean()
  compare?: boolean;
}

export class QueryAsOfDto {
  @IsOptional()
  @IsDateString()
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

  @IsDateString({}, { message: 'Format tanggal awal tidak valid' })
  startDate: string;

  @IsDateString({}, { message: 'Format tanggal akhir tidak valid' })
  endDate: string;
}

export class UnlockPeriodDto {
  @IsString()
  @MinLength(5, { message: 'Alasan membuka kunci minimal 5 karakter' })
  @MaxLength(500)
  reason: string;
}

// -------------------------------------------------------------
// BANK RECONCILIATION
// -------------------------------------------------------------

export class StatementLineDto {
  @IsDateString({}, { message: 'Format tanggal transaksi tidak valid' })
  transactionDate: string;

  @IsString()
  @MinLength(2, { message: 'Deskripsi minimal 2 karakter' })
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
  @Type(() => Number)
  @IsNumber(MONEY, { message: 'Nominal harus berupa angka (maks. 2 desimal)' })
  @NotEquals(0, { message: 'Nominal tidak boleh 0' })
  @Min(-MAX_AMOUNT)
  @Max(MAX_AMOUNT)
  amount: number;
}

export class CreateStatementLinesDto {
  @IsUUID('all', { message: 'Jurnal kas/bank wajib dipilih' })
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

  @Type(() => Number)
  @IsNumber(MONEY, { message: 'Nominal pencocokan harus berupa angka (maks. 2 desimal)' })
  @Min(0.01, { message: 'Nominal pencocokan harus lebih dari 0' })
  @Max(MAX_AMOUNT)
  amount: number;
}

// -------------------------------------------------------------
// BILL MATCHING
// -------------------------------------------------------------

export class UpdateMatchPolicyDto {
  @Type(() => Number)
  @IsNumber(MONEY)
  @Min(0)
  @Max(100)
  quantityTolerancePercent: number;

  @Type(() => Number)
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
  @MinLength(5, { message: 'Alasan persetujuan minimal 5 karakter' })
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
