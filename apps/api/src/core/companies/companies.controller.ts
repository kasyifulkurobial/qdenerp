import { Authenticated } from '../auth/decorators/authenticated.decorator';
import {
  Controller,
  Get,
  Post,
  Put,
  Patch,
  Delete,
  Body,
  Param,
  Req,
  Res,
  UseGuards,
  ParseUUIDPipe,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { CompaniesService } from './companies.service';
import { CreateCompanyDto } from './dto/create-company.dto';
import { UpdateCompanyDto } from './dto/update-company.dto';
import { AuthGuard } from '../auth/guards/auth.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import { RequirePermissions } from '../auth/decorators/require-permissions.decorator';
import { CurrentUser, AuthenticatedRequestUser } from '../auth/decorators/current-user.decorator';

/**
 * System admins and holders of companies.manage see every company of the tenant; everyone else, companies.read holders included, only
 * the companies they are a member of. companies.read is granted to ordinary roles (it opens the Companies screen), so it must not lift
 * the membership scope: the tax identity, address and logo of a sister company are not for the staff of another one.
 */
const canReadAll = (user: AuthenticatedRequestUser) => user.roles.includes('system-admin') || user.permissions.includes('companies.manage');

@Controller('companies')
@UseGuards(AuthGuard, PermissionsGuard)
export class CompaniesController {
  constructor(private readonly companiesService: CompaniesService) {}

  @Authenticated()
  @Get()
  async findAll(@CurrentUser() user: AuthenticatedRequestUser) {
    return this.companiesService.findAll(user.tenantId, user.id, canReadAll(user));
  }

  @Post()
  @RequirePermissions('companies.manage')
  async create(
    @Body() dto: CreateCompanyDto,
    @CurrentUser() user: AuthenticatedRequestUser,
  ) {
    return this.companiesService.create(user.tenantId, dto, user.id, user.roles.includes('system-admin'));
  }

  @Authenticated()
  @Get(':id')
  async findById(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() user: AuthenticatedRequestUser,
  ) {
    return this.companiesService.findById(user.tenantId, id, user.id, canReadAll(user));
  }

  @Patch(':id')
  @RequirePermissions('companies.manage')
  async update(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateCompanyDto,
    @CurrentUser() user: AuthenticatedRequestUser,
  ) {
    return this.companiesService.update(user.tenantId, id, dto, user.id);
  }

  // Logo: binary PNG/JPEG body (Content-Type image/png or image/jpeg), see main.ts body parsers
  @Authenticated()
  @Get(':id/logo')
  async getLogo(@Param('id', new ParseUUIDPipe()) id: string, @CurrentUser() user: AuthenticatedRequestUser, @Res() res: Response) {
    const logo = await this.companiesService.getLogo(user.tenantId, id, user.id, canReadAll(user));
    res.set({
      'Content-Type': logo.mimeType,
      'Cache-Control': 'private, max-age=300',
      'Content-Length': String(logo.data.length),
      // The web app (other port or subdomain of the same site) shows it in <img>; Helmet's default is same-origin
      'Cross-Origin-Resource-Policy': 'same-site',
    });
    res.end(Buffer.from(logo.data));
  }

  @Put(':id/logo')
  @RequirePermissions('companies.manage')
  async setLogo(@Param('id', new ParseUUIDPipe()) id: string, @Req() req: Request, @CurrentUser() user: AuthenticatedRequestUser) {
    return this.companiesService.setLogo(user.tenantId, id, req.body, user.id);
  }

  @Delete(':id/logo')
  @RequirePermissions('companies.manage')
  async removeLogo(@Param('id', new ParseUUIDPipe()) id: string, @CurrentUser() user: AuthenticatedRequestUser) {
    return this.companiesService.removeLogo(user.tenantId, id, user.id);
  }
}
