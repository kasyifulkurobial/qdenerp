import { Authenticated } from '../auth/decorators/authenticated.decorator';
import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Put, Query, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../auth/guards/auth.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import { RequirePermissions } from '../auth/decorators/require-permissions.decorator';
import { CurrentUser, AuthenticatedRequestUser } from '../auth/decorators/current-user.decorator';
import { TaxActor, TaxesService } from './taxes.service';
import {
  CreateTaxCodeDto,
  CreateWithholdingTaxCodeDto,
  QueryTaxCodesDto,
  UpdateTaxCodeDto,
  UpdateWithholdingTaxCodeDto,
} from './dto/tax-code.dto';

const actorOf = (u: AuthenticatedRequestUser): TaxActor => ({ tenantId: u.tenantId, companyId: u.activeCompanyId, userId: u.id });

/** Tax codes of the active company. Every member reads them (document lines need them); finance configuration edits them. */
@Controller('taxes')
@UseGuards(AuthGuard, PermissionsGuard)
export class TaxesController {
  constructor(private readonly taxes: TaxesService) {}

  @Authenticated()
  @Get()
  list(@CurrentUser() user: AuthenticatedRequestUser, @Query() q: QueryTaxCodesDto) {
    return this.taxes.list(actorOf(user), q);
  }

  @Post()
  @RequirePermissions('invoicing.manage')
  create(@CurrentUser() user: AuthenticatedRequestUser, @Body() dto: CreateTaxCodeDto) {
    return this.taxes.create(actorOf(user), dto);
  }

  @Patch(':id')
  @RequirePermissions('invoicing.manage')
  update(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', new ParseUUIDPipe()) id: string, @Body() dto: UpdateTaxCodeDto) {
    return this.taxes.update(actorOf(user), id, dto);
  }

  // -------------------------------------------------------------
  // WITHHOLDING TAX CODES (PPh 23, 4(2), 21, 22 — Phase 18.4a)
  // -------------------------------------------------------------

  @Authenticated()
  @Get('withholding')
  listWithholding(@CurrentUser() user: AuthenticatedRequestUser, @Query() q: QueryTaxCodesDto) {
    return this.taxes.listWithholding(actorOf(user), q);
  }

  @Post('withholding')
  @RequirePermissions('invoicing.manage')
  createWithholding(@CurrentUser() user: AuthenticatedRequestUser, @Body() dto: CreateWithholdingTaxCodeDto) {
    return this.taxes.createWithholding(actorOf(user), dto);
  }

  @Put('withholding/:id')
  @RequirePermissions('invoicing.manage')
  putWithholding(
    @CurrentUser() user: AuthenticatedRequestUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateWithholdingTaxCodeDto,
  ) {
    return this.taxes.updateWithholding(actorOf(user), id, dto);
  }

  @Patch('withholding/:id')
  @RequirePermissions('invoicing.manage')
  patchWithholding(
    @CurrentUser() user: AuthenticatedRequestUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateWithholdingTaxCodeDto,
  ) {
    return this.taxes.updateWithholding(actorOf(user), id, dto);
  }
}
