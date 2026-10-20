import {
  IsString,
  IsNotEmpty,
  IsOptional,
  IsEmail,
  IsEnum,
  IsNumber,
  Min,
  Max,
  IsBoolean,
  IsDateString,
  IsInt,
} from 'class-validator';
import { Type } from 'class-transformer';
import {
  CrmRecordType,
  CrmRecordStatus,
  CrmPriority,
  CrmActivityType,
  CrmActivityStatus,
} from '@prisma/client';

export class CreateLeadDto {
  @IsString()
  @IsNotEmpty({ message: 'Judul prospek wajib diisi' })
  title: string;

  @IsString()
  @IsOptional()
  contactName?: string;

  @IsEmail({}, { message: 'Format email tidak valid' })
  @IsOptional()
  email?: string;

  @IsString()
  @IsOptional()
  phone?: string;

  @IsString()
  @IsOptional()
  description?: string;

  @IsString()
  @IsOptional()
  source?: string;

  @IsString()
  @IsOptional()
  ownerId?: string;

  @IsNumber({}, { message: 'Estimasi nilai pendapatan harus berupa angka' })
  @Min(0, { message: 'Estimasi nilai pendapatan tidak boleh negatif' })
  @IsOptional()
  @Type(() => Number)
  expectedRevenue?: number;

  @IsInt({ message: 'Probabilitas harus berupa bilangan bulat' })
  @Min(0, { message: 'Probabilitas minimal 0%' })
  @Max(100, { message: 'Probabilitas maksimal 100%' })
  @IsOptional()
  @Type(() => Number)
  probability?: number;

  @IsEnum(CrmPriority, { message: 'Prioritas tidak valid' })
  @IsOptional()
  priority?: CrmPriority;
}

export class UpdateLeadDto {
  @IsString()
  @IsOptional()
  title?: string;

  @IsString()
  @IsOptional()
  contactName?: string;

  @IsEmail({}, { message: 'Format email tidak valid' })
  @IsOptional()
  email?: string;

  @IsString()
  @IsOptional()
  phone?: string;

  @IsString()
  @IsOptional()
  description?: string;

  @IsString()
  @IsOptional()
  source?: string;

  @IsString()
  @IsOptional()
  ownerId?: string;

  @IsNumber({}, { message: 'Estimasi nilai pendapatan harus berupa angka' })
  @Min(0)
  @IsOptional()
  @Type(() => Number)
  expectedRevenue?: number;

  @IsInt()
  @Min(0)
  @Max(100)
  @IsOptional()
  @Type(() => Number)
  probability?: number;

  @IsEnum(CrmPriority)
  @IsOptional()
  priority?: CrmPriority;

  @IsEnum(CrmRecordStatus)
  @IsOptional()
  status?: CrmRecordStatus;

  @IsInt()
  @IsOptional()
  @Type(() => Number)
  version?: number;
}

export class ConvertLeadDto {
  @IsString()
  @IsOptional()
  contactId?: string;

  @IsBoolean()
  @IsOptional()
  createNewContact?: boolean;

  @IsString()
  @IsOptional()
  newContactName?: string;

  @IsString()
  @IsOptional()
  stageId?: string;

  @IsNumber()
  @Min(0)
  @IsOptional()
  @Type(() => Number)
  expectedRevenue?: number;

  @IsInt()
  @Min(0)
  @Max(100)
  @IsOptional()
  @Type(() => Number)
  probability?: number;

  @IsDateString()
  @IsOptional()
  expectedClosingDate?: string;
}

export class CreateOpportunityDto {
  @IsString()
  @IsNotEmpty({ message: 'Judul peluang (opportunity) wajib diisi' })
  title: string;

  @IsString()
  @IsOptional()
  contactId?: string;

  @IsString()
  @IsOptional()
  contactName?: string;

  @IsEmail({}, { message: 'Format email tidak valid' })
  @IsOptional()
  email?: string;

  @IsString()
  @IsOptional()
  phone?: string;

  @IsString()
  @IsOptional()
  description?: string;

  @IsString()
  @IsOptional()
  source?: string;

  @IsString()
  @IsOptional()
  stageId?: string;

  @IsString()
  @IsOptional()
  ownerId?: string;

  @IsNumber({}, { message: 'Estimasi nilai pendapatan harus berupa angka' })
  @Min(0, { message: 'Estimasi nilai pendapatan tidak boleh negatif' })
  @IsOptional()
  @Type(() => Number)
  expectedRevenue?: number;

  @IsInt({ message: 'Probabilitas harus berupa bilangan bulat' })
  @Min(0)
  @Max(100)
  @IsOptional()
  @Type(() => Number)
  probability?: number;

  @IsDateString()
  @IsOptional()
  expectedClosingDate?: string;

  @IsEnum(CrmPriority)
  @IsOptional()
  priority?: CrmPriority;
}

export class UpdateOpportunityDto {
  @IsString()
  @IsOptional()
  title?: string;

  @IsString()
  @IsOptional()
  contactId?: string;

  @IsString()
  @IsOptional()
  contactName?: string;

  @IsEmail({}, { message: 'Format email tidak valid' })
  @IsOptional()
  email?: string;

  @IsString()
  @IsOptional()
  phone?: string;

  @IsString()
  @IsOptional()
  description?: string;

  @IsString()
  @IsOptional()
  source?: string;

  @IsString()
  @IsOptional()
  stageId?: string;

  @IsString()
  @IsOptional()
  ownerId?: string;

  @IsNumber()
  @Min(0)
  @IsOptional()
  @Type(() => Number)
  expectedRevenue?: number;

  @IsInt()
  @Min(0)
  @Max(100)
  @IsOptional()
  @Type(() => Number)
  probability?: number;

  @IsDateString()
  @IsOptional()
  expectedClosingDate?: string;

  @IsEnum(CrmPriority)
  @IsOptional()
  priority?: CrmPriority;

  @IsEnum(CrmRecordStatus)
  @IsOptional()
  status?: CrmRecordStatus;

  @IsString()
  @IsOptional()
  lostReason?: string;

  @IsInt()
  @IsOptional()
  @Type(() => Number)
  version?: number;
}

export class ChangeOpportunityStageDto {
  @IsString()
  @IsNotEmpty({ message: 'ID tahapan pipeline (stageId) wajib disertakan' })
  stageId: string;
}

export class OpportunityLostDto {
  @IsString()
  @IsNotEmpty({ message: 'Alasan kekalahan (lostReason) wajib diisi' })
  lostReason: string;
}

export class QueryCrmRecordDto {
  @IsString()
  @IsOptional()
  search?: string;

  @IsEnum(CrmRecordStatus)
  @IsOptional()
  status?: CrmRecordStatus;

  @IsEnum(CrmPriority)
  @IsOptional()
  priority?: CrmPriority;

  @IsString()
  @IsOptional()
  stageId?: string;

  @IsString()
  @IsOptional()
  ownerId?: string;

  @IsString()
  @IsOptional()
  source?: string;

  @IsInt()
  @Min(1)
  @IsOptional()
  @Type(() => Number)
  page?: number = 1;

  @IsInt()
  @Min(1)
  @Max(100)
  @IsOptional()
  @Type(() => Number)
  limit?: number = 20;

  @IsString()
  @IsOptional()
  sortBy?: string = 'createdAt';

  @IsString()
  @IsOptional()
  sortOrder?: 'asc' | 'desc' = 'desc';
}

export class CreateActivityDto {
  @IsString()
  @IsNotEmpty({ message: 'ID Record CRM terkait wajib disertakan' })
  crmRecordId: string;

  @IsEnum(CrmActivityType, { message: 'Tipe aktivitas tidak valid (CALL | EMAIL | MEETING | TODO)' })
  @IsNotEmpty()
  type: CrmActivityType;

  @IsString()
  @IsNotEmpty({ message: 'Judul aktivitas wajib diisi' })
  title: string;

  @IsString()
  @IsOptional()
  description?: string;

  @IsString()
  @IsOptional()
  assignedToId?: string;

  @IsDateString({}, { message: 'Format tenggat waktu (dueAt) tidak valid' })
  @IsNotEmpty({ message: 'Tenggat waktu aktivitas (dueAt) wajib diisi' })
  dueAt: string;
}

export class UpdateActivityDto {
  @IsEnum(CrmActivityType)
  @IsOptional()
  type?: CrmActivityType;

  @IsString()
  @IsOptional()
  title?: string;

  @IsString()
  @IsOptional()
  description?: string;

  @IsString()
  @IsOptional()
  assignedToId?: string;

  @IsDateString()
  @IsOptional()
  dueAt?: string;

  @IsEnum(CrmActivityStatus)
  @IsOptional()
  status?: CrmActivityStatus;

  @IsDateString()
  @IsOptional()
  completedAt?: string;
}

export class QueryActivityDto {
  @IsString()
  @IsOptional()
  crmRecordId?: string;

  @IsEnum(CrmActivityType)
  @IsOptional()
  type?: CrmActivityType;

  @IsEnum(CrmActivityStatus)
  @IsOptional()
  status?: CrmActivityStatus;

  @IsString()
  @IsOptional()
  assignedToId?: string;

  @IsBoolean()
  @IsOptional()
  @Type(() => Boolean)
  isOverdue?: boolean;

  @IsInt()
  @Min(1)
  @IsOptional()
  @Type(() => Number)
  page?: number = 1;

  @IsInt()
  @Min(1)
  @Max(100)
  @IsOptional()
  @Type(() => Number)
  limit?: number = 20;
}

export class CreateStageDto {
  @IsString()
  @IsNotEmpty({ message: 'Nama tahapan pipeline wajib diisi' })
  name: string;

  @IsInt()
  @Min(0)
  @IsOptional()
  @Type(() => Number)
  sequence?: number = 10;

  @IsBoolean()
  @IsOptional()
  isDefault?: boolean = false;
}

export class UpdateStageDto {
  @IsString()
  @IsOptional()
  name?: string;

  @IsInt()
  @Min(0)
  @IsOptional()
  @Type(() => Number)
  sequence?: number;

  @IsBoolean()
  @IsOptional()
  isActive?: boolean;

  @IsBoolean()
  @IsOptional()
  isDefault?: boolean;
}
