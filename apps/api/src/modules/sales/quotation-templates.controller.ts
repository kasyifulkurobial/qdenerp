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

@Controller('sales/quotation-templates')
@UseGuards(AuthGuard)
export class QuotationTemplatesController {
  constructor(private readonly service: QuotationTemplatesService) {}

  @Get()
  async list(@CurrentUser() user: User) {
    return this.service.list(toActor(user));
  }

  @Get(':id')
  async getById(
    @CurrentUser() user: User,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
  ) {
    return this.service.getById(toActor(user), id);
  }

  @Post()
  async create(
    @CurrentUser() user: User,
    @Body() dto: CreateQuotationTemplateDto,
  ) {
    return this.service.create(toActor(user), dto);
  }

  @Put(':id')
  async update(
    @CurrentUser() user: User,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: UpdateQuotationTemplateDto,
  ) {
    return this.service.update(toActor(user), id, dto);
  }

  @Delete(':id')
  async delete(
    @CurrentUser() user: User,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
  ) {
    return this.service.delete(toActor(user), id);
  }
}
