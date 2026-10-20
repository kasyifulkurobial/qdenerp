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
} from 'class-validator';
import { Type } from 'class-transformer';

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

  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  province: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(20)
  postalCode: string;

  @IsString()
  @IsOptional()
  @MaxLength(10)
  countryCode?: string = 'ID';

  @IsBoolean()
  @IsOptional()
  isPrimary?: boolean = true;
}

export class CreateContactDto {
  @IsString()
  @IsNotEmpty({ message: 'Nama kontak wajib diisi' })
  @MaxLength(200, { message: 'Nama kontak maksimal 200 karakter' })
  name: string;

  @IsEnum(ContactTypeEnum, { message: 'Tipe kontak harus PERSON atau COMPANY' })
  @IsNotEmpty()
  type: ContactTypeEnum;

  @IsOptional()
  @IsEmail({}, { message: 'Format email tidak valid' })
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
  @IsUUID('4', { message: 'ID induk kontak harus berupa UUID yang valid' })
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
}
