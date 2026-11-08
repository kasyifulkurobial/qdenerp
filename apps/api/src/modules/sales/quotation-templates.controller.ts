import {
  Controller,
  Get,
  Post,
  Put,
  Delete,
  Param,
  Body,
  UseGuards,
  ParseUUIDPipe,
  BadRequestException,
} from '@nestjs/common';
import { AuthGuard } from '../../core/auth/guards/auth.guard';
import { PermissionsGuard } from '../../core/auth/guards/permissions.guard';
import { RequirePermissions } from '../../core/auth/decorators/require-permissions.decorator';
import { ModuleActiveGuard } from '../../core/modules/module-active.guard';
import { CurrentUser } from '../../core/auth/decorators/current-user.decorator';
import { User } from '@prisma/client';
import { QuotationTemplatesService, SalesActor } from './quotation-templates.service';
import {
  CreateQuotationTemplateDto,
  UpdateQuotationTemplateDto,
} from './dto/sales.dto';

function toActor(user: any): SalesActor {
  const companyId = user?.activeCompanyId || user?.companyId;
  if (!companyId) {
    throw new BadRequestException('No active company found in your session');
  }
  return {
    tenantId: user.tenantId,
    companyId,
    userId: user.userId || user.id,
  };
}

export const QuotationTemplatesActiveGuard = ModuleActiveGuard('sales', 'Sales');

@Controller('sales/quotation-templates')
@UseGuards(AuthGuard, PermissionsGuard, QuotationTemplatesActiveGuard)
export class QuotationTemplatesController {
  constructor(private readonly service: QuotationTemplatesService) {}

  @Get()
  @RequirePermissions('sales.read')
  async list(@CurrentUser() user: User) {
    return this.service.list(toActor(user));
  }

  @Get(':id')
  @RequirePermissions('sales.read')
  async getById(
    @CurrentUser() user: User,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
  ) {
    return this.service.getById(toActor(user), id);
  }

  @Post()
  @RequirePermissions('sales.manage')
  async create(
    @CurrentUser() user: User,
    @Body() dto: CreateQuotationTemplateDto,
  ) {
    return this.service.create(toActor(user), dto);
  }

  @Put(':id')
  @RequirePermissions('sales.manage')
  async update(
    @CurrentUser() user: User,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: UpdateQuotationTemplateDto,
  ) {
    return this.service.update(toActor(user), id, dto);
  }

  @Delete(':id')
  @RequirePermissions('sales.manage')
  async delete(
    @CurrentUser() user: User,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
  ) {
    return this.service.delete(toActor(user), id);
  }
}
