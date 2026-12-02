import {
  IsString,
  IsNotEmpty,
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

export enum ContactTypeEnum {
  PERSON = 'PERSON',
  COMPANY = 'COMPANY',
}

export class CreateContactAddressDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  label: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  street: string;

  @IsString()
  @IsOptional()
  @MaxLength(255)
  street2?: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  city: string;

  // The form only asks for a street and a city: province and postal code are optional
  @IsString()
  @IsOptional()
  @MaxLength(100)
  province?: string;

  @IsString()
  @IsOptional()
  @MaxLength(20)
  postalCode?: string;

  @IsString()
  @IsOptional()
  @MaxLength(10)
  countryCode?: string = 'ID';

  @IsBoolean()
  @IsOptional()
  isPrimary?: boolean = true;

  @IsIn(['CONTACT', 'INVOICE', 'DELIVERY', 'OTHER'])
  @IsOptional()
  type?: 'CONTACT' | 'INVOICE' | 'DELIVERY' | 'OTHER';
}

export class CreateContactBankAccountDto {
  @IsString()
  @IsNotEmpty({ message: 'Bank name is required' })
  @MaxLength(100)
  bankName: string;

  @IsString()
  @IsNotEmpty({ message: 'Bank account number is required' })
  @MaxLength(60)
  accountNumber: string;

  @IsString()
  @IsNotEmpty({ message: 'Bank account holder name is required' })
  @MaxLength(150)
  accountHolder: string;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @MaxLength(100)
  branch?: string | null;

  @IsOptional()
  @IsBoolean()
  isPrimary?: boolean;
}

export class CreateContactDto {
  @IsString()
  @IsNotEmpty({ message: 'Contact name is required' })
  @MaxLength(200, { message: 'Contact name must be at most 200 characters' })
  name: string;

  @IsEnum(ContactTypeEnum, { message: 'Contact type must be PERSON or COMPANY' })
  @IsNotEmpty()
  type: ContactTypeEnum;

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
  parentContactId?: string;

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

  /** Further addresses (invoice, delivery, other); on an update they replace the ones the contact had besides its main address */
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
