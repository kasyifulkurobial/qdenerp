import { IsOptional, IsString, MinLength, MaxLength, IsBoolean } from 'class-validator';

export class UpdateCompanyDto {
  @IsOptional()
  @IsString({ message: 'Nama perusahaan harus berupa teks' })
  @MinLength(2, { message: 'Nama perusahaan minimal 2 karakter' })
  name?: string;

  @IsOptional()
  @IsString({ message: 'Mata uang harus berupa teks' })
  @MaxLength(3, { message: 'Kode mata uang maksimal 3 karakter' })
  currency?: string;

  @IsOptional()
  @IsString({ message: 'Kode negara harus berupa teks' })
  @MaxLength(2, { message: 'Kode negara maksimal 2 karakter' })
  country?: string;

  @IsOptional()
  @IsBoolean({ message: 'Status aktif harus berupa boolean' })
  isActive?: boolean;
}
