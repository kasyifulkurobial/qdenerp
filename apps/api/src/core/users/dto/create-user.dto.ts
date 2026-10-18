import {
  IsEmail,
  IsNotEmpty,
  IsString,
  MinLength,
  IsArray,
  IsOptional,
  IsUUID,
} from 'class-validator';

export class CreateUserDto {
  @IsEmail({}, { message: 'Format email tidak valid' })
  @IsNotEmpty({ message: 'Email wajib diisi' })
  email!: string;

  @IsString({ message: 'Nama lengkap harus berupa teks' })
  @IsNotEmpty({ message: 'Nama lengkap wajib diisi' })
  @MinLength(2, { message: 'Nama lengkap minimal 2 karakter' })
  fullName!: string;

  @IsString({ message: 'Password harus berupa teks' })
  @IsNotEmpty({ message: 'Password wajib diisi' })
  @MinLength(6, { message: 'Password minimal 6 karakter' })
  password!: string;

  @IsArray({ message: 'Daftar ID perusahaan harus berupa array' })
  @IsUUID('4', { each: true, message: 'ID perusahaan tidak valid' })
  companyIds!: string[];

  @IsArray({ message: 'Daftar kode role harus berupa array' })
  @IsString({ each: true, message: 'Kode role harus berupa teks' })
  roleCodes!: string[];

  @IsOptional()
  @IsString()
  avatarUrl?: string;
}
