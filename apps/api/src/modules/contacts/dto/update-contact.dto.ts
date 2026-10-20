import {
  IsString,
  IsOptional,
  IsEnum,
  IsBoolean,
  IsEmail,
  IsUUID,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { ContactTypeEnum, CreateContactAddressDto } from './create-contact.dto';

export class UpdateContactDto {
  @IsOptional()
  @IsString()
  @MaxLength(200, { message: 'Nama kontak maksimal 200 karakter' })
  name?: string;

  @IsOptional()
  @IsEnum(ContactTypeEnum, { message: 'Tipe kontak harus PERSON atau COMPANY' })
  type?: ContactTypeEnum;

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
}
