import {
  IsNotEmpty,
  IsString,
  MinLength,
  MaxLength,
  IsOptional,
  Matches,
} from 'class-validator';

export class CreateCompanyDto {
  @IsString({ message: 'Company code must be text' })
  @IsNotEmpty({ message: 'Company code is required' })
  @MinLength(2, { message: 'Company code must be at least 2 characters' })
  @MaxLength(10, { message: 'Company code can be at most 10 characters' })
  @Matches(/^[A-Z0-9_-]+$/, {
    message: 'Company code may contain only uppercase letters, digits, hyphens and underscores',
  })
  code!: string;

  @IsString({ message: 'Company name must be text' })
  @IsNotEmpty({ message: 'Company name is required' })
  @MinLength(2, { message: 'Company name must be at least 2 characters' })
  name!: string;

  @IsOptional()
  @IsString({ message: 'Currency must be text' })
  @MaxLength(3, { message: 'Currency code can be at most 3 characters' })
  currency?: string;

  @IsOptional()
  @IsString({ message: 'Country code must be text' })
  @MaxLength(2, { message: 'Country code can be at most 2 characters' })
  country?: string;
}
