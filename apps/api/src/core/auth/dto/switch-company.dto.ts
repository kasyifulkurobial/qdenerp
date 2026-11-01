import { IsNotEmpty, IsUUID } from 'class-validator';

export class SwitchCompanyDto {
  @IsUUID('4', { message: 'Invalid company ID' })
  @IsNotEmpty({ message: 'Company ID is required' })
  companyId!: string;
}
