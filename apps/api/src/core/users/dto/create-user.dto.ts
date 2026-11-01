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
  @IsEmail({}, { message: 'Invalid email format' })
  @IsNotEmpty({ message: 'Email is required' })
  email!: string;

  @IsString({ message: 'Full name must be text' })
  @IsNotEmpty({ message: 'Full name is required' })
  @MinLength(2, { message: 'Full name must be at least 2 characters' })
  fullName!: string;

  @IsString({ message: 'Password must be text' })
  @IsNotEmpty({ message: 'Password is required' })
  @MinLength(6, { message: 'Password must be at least 6 characters' })
  password!: string;

  @IsArray({ message: 'Company IDs must be an array' })
  @IsUUID('4', { each: true, message: 'Invalid company ID' })
  companyIds!: string[];

  @IsArray({ message: 'Role codes must be an array' })
  @IsString({ each: true, message: 'Role code must be text' })
  roleCodes!: string[];

  @IsOptional()
  @IsString()
  avatarUrl?: string;
}
