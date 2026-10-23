import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min, MinLength } from 'class-validator';
import { LICENSE_MAX_ARTIFACT_LENGTH } from '@nusa-erp/core-manifest';

export class LicenseArtifactDto {
  @IsString({ message: 'Isi lisensi harus berupa teks' })
  @MinLength(20, { message: 'Isi lisensi terlalu pendek' })
  @MaxLength(LICENSE_MAX_ARTIFACT_LENGTH, { message: `Isi lisensi melebihi ${LICENSE_MAX_ARTIFACT_LENGTH} karakter` })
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
  @IsIn(LICENSE_HISTORY_ACTIONS as unknown as string[], { message: 'Jenis riwayat tidak dikenal' })
  action?: string;
}
