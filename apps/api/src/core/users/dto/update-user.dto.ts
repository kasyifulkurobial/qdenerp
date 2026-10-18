import {
  IsOptional,
  IsString,
  MinLength,
  IsBoolean,
} from 'class-validator';

export class UpdateUserDto {
  @IsOptional()
  @IsString({ message: 'Nama lengkap harus berupa teks' })
  @MinLength(2, { message: 'Nama lengkap minimal 2 karakter' })
  fullName?: string;

  @IsOptional()
  @IsString({ message: 'Password harus berupa teks' })
  @MinLength(6, { message: 'Password minimal 6 karakter' })
  password?: string;

  @IsOptional()
  @IsBoolean({ message: 'Status aktif harus berupa boolean' })
  isActive?: boolean;

  @IsOptional()
  @IsString()
  avatarUrl?: string;
}
