import {
  Controller,
  Get,
  Post,
  Patch,
  Body,
  Param,
  UseGuards,
} from '@nestjs/common';
import { CompaniesService } from './companies.service';
import { CreateCompanyDto } from './dto/create-company.dto';
import { UpdateCompanyDto } from './dto/update-company.dto';
import { AuthGuard } from '../auth/guards/auth.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import { RequirePermissions } from '../auth/decorators/require-permissions.decorator';
import { CurrentUser, AuthenticatedRequestUser } from '../auth/decorators/current-user.decorator';

@Controller('companies')
@UseGuards(AuthGuard, PermissionsGuard)
export class CompaniesController {
  constructor(private readonly companiesService: CompaniesService) {}

  @Get()
  async findAll(@CurrentUser() user: AuthenticatedRequestUser) {
    const hasManage =
      user.roles.includes('system-admin') ||
      user.permissions.includes('companies.manage') ||
      user.permissions.includes('companies.read');

    return this.companiesService.findAll(user.tenantId, user.id, hasManage);
  }

  @Post()
  @RequirePermissions('companies.manage')
  async create(
    @Body() dto: CreateCompanyDto,
    @CurrentUser() user: AuthenticatedRequestUser,
  ) {
    return this.companiesService.create(user.tenantId, dto, user.id);
  }

  @Get(':id')
  async findById(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedRequestUser,
  ) {
    return this.companiesService.findById(user.tenantId, id);
  }

  @Patch(':id')
  @RequirePermissions('companies.manage')
  async update(
    @Param('id') id: string,
    @Body() dto: UpdateCompanyDto,
    @CurrentUser() user: AuthenticatedRequestUser,
  ) {
    return this.companiesService.update(user.tenantId, id, dto, user.id);
  }
}
