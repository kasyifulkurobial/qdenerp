import { IsArray, IsNotEmpty, IsString, IsUUID } from 'class-validator';

export class AssignMembershipDto {
  @IsUUID('4', { message: 'Invalid company ID' })
  @IsNotEmpty({ message: 'Company ID is required' })
  companyId!: string;

  @IsArray({ message: 'Role codes must be an array' })
  @IsString({ each: true, message: 'Role code must be text' })
  roleCodes!: string[];
}
