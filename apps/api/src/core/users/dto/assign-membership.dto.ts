import { IsArray, IsNotEmpty, IsString, IsUUID } from 'class-validator';

export class AssignMembershipDto {
  @IsUUID('4', { message: 'ID perusahaan tidak valid' })
  @IsNotEmpty({ message: 'Company ID wajib diisi' })
  companyId!: string;

  @IsArray({ message: 'Daftar kode role harus berupa array' })
  @IsString({ each: true, message: 'Kode role harus berupa teks' })
  roleCodes!: string[];
}
