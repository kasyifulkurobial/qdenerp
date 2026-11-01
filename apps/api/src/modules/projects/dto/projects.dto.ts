import { IsBoolean, IsDateString, IsIn, IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min, MinLength } from 'class-validator';
import { Transform, Type } from 'class-transformer';

const toInt = ({ value }: { value: unknown }) => (value === undefined || value === '' ? undefined : parseInt(String(value), 10));
const PROJECT_STATUSES = ['DRAFT', 'ACTIVE', 'ON_HOLD', 'COMPLETED', 'CANCELLED'] as const;
const TASK_STATUSES = ['TODO', 'IN_PROGRESS', 'REVIEW', 'DONE'] as const;
const PRIORITIES = ['LOW', 'MEDIUM', 'HIGH', 'URGENT'] as const;

export class ProjectDto {
  @IsUUID('all', { message: 'Select a customer' })
  customerId: string;

  @IsString()
  @MinLength(3, { message: 'The project title must be at least 3 characters' })
  @MaxLength(200)
  title: string;

  @IsOptional()
  @IsString()
  @MaxLength(5000)
  description?: string | null;

  @IsOptional()
  @IsIn(PROJECT_STATUSES)
  status?: (typeof PROJECT_STATUSES)[number];

  @IsOptional()
  @IsDateString()
  startDate?: string | null;

  @IsOptional()
  @IsDateString()
  dueDate?: string | null;

  @IsOptional()
  @IsUUID('all')
  ownerId?: string | null;

  @IsOptional()
  @IsUUID('all')
  salesOrderId?: string | null;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  version?: number;
}

export class QueryProjectsDto {
  @IsOptional()
  @IsIn(PROJECT_STATUSES)
  status?: (typeof PROJECT_STATUSES)[number];

  @IsOptional()
  @IsUUID('all')
  customerId?: string;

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
  @Max(100)
  limit?: number;
}

export class MilestoneDto {
  @IsString()
  @MinLength(2)
  @MaxLength(200)
  name: string;

  @IsOptional()
  @IsDateString()
  dueDate?: string | null;

  @IsOptional()
  @IsBoolean()
  completed?: boolean;
}

export class TaskDto {
  @IsString()
  @MinLength(2, { message: 'The task title must be at least 2 characters' })
  @MaxLength(200)
  title: string;

  @IsOptional()
  @IsString()
  @MaxLength(5000)
  description?: string | null;

  @IsOptional()
  @IsIn(TASK_STATUSES)
  status?: (typeof TASK_STATUSES)[number];

  @IsOptional()
  @IsIn(PRIORITIES)
  priority?: (typeof PRIORITIES)[number];

  @IsOptional()
  @IsUUID('all')
  assigneeId?: string | null;

  @IsOptional()
  @IsUUID('all')
  milestoneId?: string | null;

  @IsOptional()
  @IsDateString()
  dueDate?: string | null;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  version?: number;
}

export class MoveTaskDto {
  @Type(() => Number)
  @IsInt()
  version: number;

  @IsIn(TASK_STATUSES)
  status: (typeof TASK_STATUSES)[number];

  @Type(() => Number)
  @IsInt()
  @Min(0)
  sortOrder: number;
}

export class QueryTasksDto {
  @IsOptional()
  @IsIn(TASK_STATUSES)
  status?: (typeof TASK_STATUSES)[number];

  @IsOptional()
  @IsIn(['me'])
  assignee?: 'me';
}

export class TimeEntryDto {
  @IsUUID('all')
  idempotencyKey: string;

  @IsOptional()
  @IsUUID('all')
  taskId?: string | null;

  @IsDateString({}, { message: 'Invalid date' })
  date: string;

  @Type(() => Number)
  @IsInt({ message: 'Duration in minutes (whole number)' })
  @Min(1, { message: 'Duration must be at least 1 minute' })
  @Max(1440, { message: 'Duration must be at most 24 hours' })
  minutes: number;

  @IsString()
  @MinLength(3, { message: 'The description must be at least 3 characters' })
  @MaxLength(500)
  description: string;

  @IsBoolean()
  billable: boolean;
}

export class TimeEntryStatusDto {
  @Type(() => Number)
  @IsInt()
  version: number;

  @IsIn(['APPROVED', 'REJECTED'])
  status: 'APPROVED' | 'REJECTED';
}

export class QueryTimeEntriesDto {
  @IsOptional()
  @IsUUID('all')
  projectId?: string;

  @IsOptional()
  @IsIn(['me'])
  user?: 'me';

  @IsOptional()
  @IsIn(['DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED'])
  status?: 'DRAFT' | 'SUBMITTED' | 'APPROVED' | 'REJECTED';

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
