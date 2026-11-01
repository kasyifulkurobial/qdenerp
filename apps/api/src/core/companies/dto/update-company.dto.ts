import { IsOptional, IsString, MinLength, MaxLength, IsBoolean, IsEmail, IsDateString, ValidateIf } from 'class-validator';

/** Empty strings clear optional profile fields; tax numbers are validated and normalised in CompaniesService. */
export class UpdateCompanyDto {
  @IsOptional()
  @IsString({ message: 'Company name must be text' })
  @MinLength(2, { message: 'Company name must be at least 2 characters' })
  @MaxLength(120, { message: 'Company name can be at most 120 characters' })
  name?: string;

  @IsOptional()
  @IsString({ message: 'Currency must be text' })
  @MaxLength(3, { message: 'Currency code can be at most 3 characters' })
  currency?: string;

  @IsOptional()
  @IsString({ message: 'Country code must be text' })
  @MaxLength(2, { message: 'Country code can be at most 2 characters' })
  country?: string;

  @IsOptional()
  @IsBoolean({ message: 'Active status must be a boolean' })
  isActive?: boolean;

  // Profile and tax identity (Phase 17.1)
  @IsOptional()
  @IsString()
  @MaxLength(200, { message: 'Legal name can be at most 200 characters' })
  legalName?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(30, { message: 'NPWP is too long' })
  npwp?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(40, { message: 'NITKU is too long' })
  nitku?: string | null;

  @IsOptional()
  @IsBoolean({ message: 'PKP status must be a boolean' })
  isPkp?: boolean;

  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== '')
  @IsDateString({}, { message: 'Invalid PKP registration date' })
  pkpSince?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  street?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  street2?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  city?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  province?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(10, { message: 'Postal code can be at most 10 characters' })
  postalCode?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(30, { message: 'Phone can be at most 30 characters' })
  phone?: string | null;

  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== '')
  @IsEmail({}, { message: 'Invalid email format' })
  @MaxLength(150)
  email?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  website?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(300, { message: 'Receipt header can be at most 300 characters' })
  receiptHeader?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(300, { message: 'Receipt footer can be at most 300 characters' })
  receiptFooter?: string | null;
}
