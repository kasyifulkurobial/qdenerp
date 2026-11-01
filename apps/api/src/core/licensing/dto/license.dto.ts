import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min, MinLength } from 'class-validator';
import { LICENSE_MAX_ARTIFACT_LENGTH } from '@nusa-erp/core-manifest';

export class LicenseArtifactDto {
  @IsString({ message: 'License content must be text' })
  @MinLength(20, { message: 'License content is too short' })
  @MaxLength(LICENSE_MAX_ARTIFACT_LENGTH, { message: `License content exceeds ${LICENSE_MAX_ARTIFACT_LENGTH} characters` })
  license!: string;
}

export const LICENSE_HISTORY_ACTIONS = ['LICENSE_ACTIVATED', 'LICENSE_RENEWED', 'LICENSE_REPLACED', 'LICENSE_ACTIVATION_REJECTED'] as const;

export class LicenseHistoryQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize = 20;

  @IsOptional()
  @IsIn(LICENSE_HISTORY_ACTIONS as unknown as string[], { message: 'Unknown history type' })
  action?: string;
}
