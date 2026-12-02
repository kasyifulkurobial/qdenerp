import { Authenticated } from '../auth/decorators/authenticated.decorator';
import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../auth/guards/auth.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import { RequireAnyPermission } from '../auth/decorators/require-permissions.decorator';
import { CurrentUser, AuthenticatedRequestUser } from '../auth/decorators/current-user.decorator';
import { CommercialActor, PaymentTermsService } from './payment-terms.service';
import type { CreatePaymentTermDto, UpdatePaymentTermDto } from '@nusa-erp/core-manifest';

const actorOf = (u: AuthenticatedRequestUser): CommercialActor => ({
  tenantId: u.tenantId,
  companyId: u.activeCompanyId,
  userId: u.id,
});

@Controller('payment-terms')
@UseGuards(AuthGuard, PermissionsGuard)
export class PaymentTermsController {
  constructor(private readonly service: PaymentTermsService) {}

  @Authenticated()
  @Get()
  list(@CurrentUser() user: AuthenticatedRequestUser, @Query('includeInactive') includeInactive?: string) {
    return this.service.list(actorOf(user), includeInactive === 'true' || includeInactive === '1');
  }

  @Authenticated()
  @Get(':id')
  get(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.service.get(actorOf(user), id);
  }

  @Post()
  @RequireAnyPermission('invoicing.manage', 'sales.manage', 'purchase.manage')
  create(@CurrentUser() user: AuthenticatedRequestUser, @Body() dto: CreatePaymentTermDto) {
    return this.service.create(actorOf(user), dto);
  }

  @Patch(':id')
  @RequireAnyPermission('invoicing.manage', 'sales.manage', 'purchase.manage')
  update(
    @CurrentUser() user: AuthenticatedRequestUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdatePaymentTermDto,
  ) {
    return this.service.update(actorOf(user), id, dto);
  }

  @Delete(':id')
  @RequireAnyPermission('invoicing.manage', 'sales.manage', 'purchase.manage')
  delete(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.service.delete(actorOf(user), id);
  }
}
