import { ArrayMaxSize, ArrayMinSize, IsArray, IsIn, IsInt, IsNumber, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';

const MONEY = { maxDecimalPlaces: 2, allowNaN: false, allowInfinity: false };

export class AttributeValueDto {
  @IsString()
  @MinLength(1, { message: 'Nama nilai atribut wajib diisi' })
  @MaxLength(60)
  name: string;

  @IsString()
  @Matches(/^[A-Za-z0-9]{1,10}$/, { message: 'Kode nilai 1–10 huruf/angka (dipakai di SKU)' })
  code: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  sequence?: number;
}

export class AttributeDto {
  @IsString()
  @MinLength(2, { message: 'Nama atribut minimal 2 karakter' })
  @MaxLength(60)
  name: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  sequence?: number;

  @IsArray()
  @ArrayMinSize(1, { message: 'Isi minimal satu nilai atribut' })
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => AttributeValueDto)
  values: AttributeValueDto[];
}

export class CreateTemplateDto {
  @IsString()
  @MinLength(2, { message: 'Nama template minimal 2 karakter' })
  @MaxLength(200)
  name: string;

  @IsString()
  @Matches(/^[A-Za-z0-9]{2,20}$/, { message: 'Prefiks SKU 2–20 huruf/angka' })
  skuPrefix: string;

  @IsIn(['GOODS', 'SERVICE'])
  productType: 'GOODS' | 'SERVICE';

  @IsOptional()
  @IsUUID('all')
  categoryId?: string | null;

  @IsUUID('all', { message: 'Satuan dasar wajib dipilih' })
  baseUomId: string;

  @Type(() => Number)
  @IsNumber(MONEY)
  @Min(0)
  salePrice: number;

  @Type(() => Number)
  @IsNumber(MONEY)
  @Min(0)
  purchasePrice: number;

  @IsArray()
  @ArrayMinSize(1, { message: 'Pilih minimal satu atribut varian' })
  @ArrayMaxSize(3, { message: 'Maksimal tiga atribut varian per template' })
  @IsUUID('all', { each: true })
  attributeIds: string[];
}

export class VariantSelectionDto {
  @IsUUID('all')
  attributeId: string;

  @IsArray()
  @ArrayMaxSize(50)
  @IsUUID('all', { each: true })
  valueIds: string[];
}

export class GenerateVariantsDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(3)
  @ValidateNested({ each: true })
  @Type(() => VariantSelectionDto)
  selections: VariantSelectionDto[];
}
