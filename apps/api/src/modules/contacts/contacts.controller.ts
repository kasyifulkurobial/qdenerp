import {
  Controller,
  Get,
  Post,
  Patch,
  Param,
  Query,
  Body,
  UseGuards,
  HttpCode,
  HttpStatus,
  BadRequestException,
} from '@nestjs/common';
import { TenantContext } from '@nusa-erp/core-manifest';
import { ContactsService } from './contacts.service';
import { CreateContactDto } from './dto/create-contact.dto';
import { UpdateContactDto } from './dto/update-contact.dto';
import { QueryContactsDto } from './dto/query-contacts.dto';
import { AuthGuard } from '../../core/auth/guards/auth.guard';
import { PermissionsGuard } from '../../core/auth/guards/permissions.guard';
import { CurrentUser } from '../../core/auth/decorators/current-user.decorator';
import { RequirePermissions } from '../../core/auth/decorators/require-permissions.decorator';

@Controller('contacts')
@UseGuards(AuthGuard, PermissionsGuard)
export class ContactsController {
  constructor(private readonly contactsService: ContactsService) {}

  private getActiveCompanyId(user: any): string {
    const companyId = user?.activeCompanyId || user?.companyId;
    if (!companyId) {
      throw new BadRequestException('Konteks perusahaan aktif tidak ditemukan dalam sesi login Anda.');
    }
    return companyId;
  }

  /**
   * List contacts with search, pagination, and multi-filter
   */
  @Get()
  @RequirePermissions('contacts.read')
  async findAll(
    @CurrentUser() user: TenantContext,
    @Query() query: QueryContactsDto,
  ) {
    const companyId = this.getActiveCompanyId(user);
    return this.contactsService.findAll(user.tenantId, companyId, query);
  }

  /**
   * Filtered convenience endpoint: List customers
   */
  @Get('customers')
  @RequirePermissions('contacts.read')
  async findCustomers(
    @CurrentUser() user: TenantContext,
    @Query() query: QueryContactsDto,
  ) {
    const companyId = this.getActiveCompanyId(user);
    query.isCustomer = true;
    return this.contactsService.findAll(user.tenantId, companyId, query);
  }

  /**
   * Filtered convenience endpoint: List vendors
   */
  @Get('vendors')
  @RequirePermissions('contacts.read')
  async findVendors(
    @CurrentUser() user: TenantContext,
    @Query() query: QueryContactsDto,
  ) {
    const companyId = this.getActiveCompanyId(user);
    query.isVendor = true;
    return this.contactsService.findAll(user.tenantId, companyId, query);
  }

  /**
   * Get detail of a single contact with addresses and hierarchy
   */
  @Get(':id')
  @RequirePermissions('contacts.read')
  async findOne(
    @CurrentUser() user: TenantContext,
    @Param('id') id: string,
  ) {
    const companyId = this.getActiveCompanyId(user);
    return this.contactsService.findOne(user.tenantId, companyId, id);
  }

  /**
   * Create a new contact
   */
  @Post()
  @HttpCode(HttpStatus.CREATED)
  @RequirePermissions('contacts.create')
  async create(
    @CurrentUser() user: TenantContext,
    @Body() dto: CreateContactDto,
  ) {
    const companyId = this.getActiveCompanyId(user);
    return this.contactsService.create(user.tenantId, companyId, user.userId, dto);
  }

  /**
   * Update existing contact
   */
  @Patch(':id')
  @RequirePermissions('contacts.update')
  async update(
    @CurrentUser() user: TenantContext,
    @Param('id') id: string,
    @Body() dto: UpdateContactDto,
  ) {
    const companyId = this.getActiveCompanyId(user);
    return this.contactsService.update(user.tenantId, companyId, user.userId, id, dto);
  }

  /**
   * Archive contact safely (soft-delete)
   */
  @Post(':id/archive')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('contacts.archive')
  async archive(
    @CurrentUser() user: TenantContext,
    @Param('id') id: string,
  ) {
    const companyId = this.getActiveCompanyId(user);
    return this.contactsService.archive(user.tenantId, companyId, user.userId, id);
  }

  /**
   * Restore archived contact
   */
  @Post(':id/restore')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('contacts.archive')
  async restore(
    @CurrentUser() user: TenantContext,
    @Param('id') id: string,
  ) {
    const companyId = this.getActiveCompanyId(user);
    return this.contactsService.restore(user.tenantId, companyId, user.userId, id);
  }
}
