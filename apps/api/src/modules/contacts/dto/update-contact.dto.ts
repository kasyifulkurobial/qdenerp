import {
  IsString,
  IsOptional,
  IsEnum,
  IsBoolean,
  IsEmail,
  IsUUID,
  MaxLength,
  ValidateNested,
  ValidateIf,
  IsIn,
  IsNumber,
  Min,
  IsArray,
  ArrayMaxSize,
} from 'class-validator';
import { Type } from 'class-transformer';
import { TAX_ID_TYPES, type TaxIdType } from '@nusa-erp/core-manifest';
import {
  ContactTypeEnum,
  CreateContactAddressDto,
  CreateContactBankAccountDto,
} from './create-contact.dto';

export class UpdateContactDto {
  @IsOptional()
  @IsString()
  @MaxLength(200, { message: 'Contact name must be at most 200 characters' })
  name?: string;

  @IsOptional()
  @IsEnum(ContactTypeEnum, { message: 'Contact type must be PERSON or COMPANY' })
  type?: ContactTypeEnum;

  @IsOptional()
  @IsEmail({}, { message: 'Invalid email format' })
  @MaxLength(150)
  email?: string;

  @IsOptional()
  @IsString()
  @MaxLength(30)
  phone?: string;

  @IsOptional()
  @IsString()
  @MaxLength(30)
  mobile?: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  website?: string;

  @IsOptional()
  @IsUUID('4', { message: 'Parent contact ID must be a valid UUID' })
  parentContactId?: string | null;

  @IsOptional()
  @IsBoolean()
  isCustomer?: boolean;

  @IsOptional()
  @IsBoolean()
  isVendor?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => CreateContactAddressDto)
  address?: CreateContactAddressDto;

  /** Further addresses (invoice, delivery, other); they replace the ones the contact had besides its main address */
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreateContactAddressDto)
  extraAddresses?: CreateContactAddressDto[];

  @IsOptional()
  @IsArray()
  @IsUUID('all', { each: true })
  @ArrayMaxSize(50)
  tagIds?: string[];

  // Tax identity (Phase 17.1); validated and normalised as a whole in ContactsService
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsIn(TAX_ID_TYPES as unknown as string[], { message: 'Tax ID type must be NPWP, NIK, PASSPORT or OTHER' })
  taxIdType?: TaxIdType | null;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @MaxLength(40, { message: 'Tax ID number is too long' })
  taxIdNumber?: string | null;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @MaxLength(40, { message: 'NITKU is too long' })
  nitku?: string | null;

  @IsOptional()
  @IsBoolean({ message: 'PKP status must be a boolean' })
  isPkp?: boolean;

  // Credit limit & Partner Bank Accounts (Phase 18.4d)
  @IsOptional()
  @Type(() => Number)
  @IsNumber({}, { message: 'Credit limit must be a valid number' })
  @Min(0, { message: 'Credit limit cannot be negative' })
  creditLimit?: number;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreateContactBankAccountDto)
  @ArrayMaxSize(20)
  bankAccounts?: CreateContactBankAccountDto[];
}
