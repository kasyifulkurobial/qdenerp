import { IsNotEmpty, IsUUID } from 'class-validator';

export class SwitchCompanyDto {
  @IsUUID('4', { message: 'ID perusahaan tidak valid' })
  @IsNotEmpty({ message: 'Company ID wajib diisi' })
  companyId!: string;
}
