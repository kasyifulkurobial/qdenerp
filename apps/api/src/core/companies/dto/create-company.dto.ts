import {
  IsNotEmpty,
  IsString,
  MinLength,
  MaxLength,
  IsOptional,
  Matches,
} from 'class-validator';

export class CreateCompanyDto {
  @IsString({ message: 'Kode perusahaan harus berupa teks' })
  @IsNotEmpty({ message: 'Kode perusahaan wajib diisi' })
  @MinLength(2, { message: 'Kode perusahaan minimal 2 karakter' })
  @MaxLength(10, { message: 'Kode perusahaan maksimal 10 karakter' })
  @Matches(/^[A-Z0-9_-]+$/, {
    message: 'Kode perusahaan hanya boleh berisi huruf besar, angka, strip, dan underscore',
  })
  code!: string;

  @IsString({ message: 'Nama perusahaan harus berupa teks' })
  @IsNotEmpty({ message: 'Nama perusahaan wajib diisi' })
  @MinLength(2, { message: 'Nama perusahaan minimal 2 karakter' })
  name!: string;

  @IsOptional()
  @IsString({ message: 'Mata uang harus berupa teks' })
  @MaxLength(3, { message: 'Kode mata uang maksimal 3 karakter' })
  currency?: string;

  @IsOptional()
  @IsString({ message: 'Kode negara harus berupa teks' })
  @MaxLength(2, { message: 'Kode negara maksimal 2 karakter' })
  country?: string;
}
