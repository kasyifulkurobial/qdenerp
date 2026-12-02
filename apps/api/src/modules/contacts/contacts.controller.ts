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
  ParseUUIDPipe,
} from '@nestjs/common';
import { TenantContext } from '@nusa-erp/core-manifest';
import { ContactsService } from './contacts.service';
import { ContactMergeService } from './contact-merge.service';
import { MergeContactsDto, QueryContactDuplicatesDto } from './dto/merge-contacts.dto';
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
  constructor(
    private readonly contactsService: ContactsService,
    private readonly mergeService: ContactMergeService,
  ) {}

  private getActiveCompanyId(user: any): string {
    const companyId = user?.activeCompanyId || user?.companyId;
    if (!companyId) {
      throw new BadRequestException('No active company found in your session.');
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
   * Contacts that already have this email, tax number or name (warning when a contact is entered)
   */
  @Get('duplicates')
  @RequirePermissions('contacts.read')
  async duplicates(
    @CurrentUser() user: TenantContext,
    @Query() query: QueryContactDuplicatesDto,
  ) {
    const companyId = this.getActiveCompanyId(user);
    await this.contactsService.assertModuleActive(user.tenantId);
    return this.mergeService.findDuplicates(user.tenantId, companyId, query);
  }

  /**
   * Get detail of a single contact with addresses and hierarchy
   */
  @Get(':id')
  @RequirePermissions('contacts.read')
  async findOne(
    @CurrentUser() user: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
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
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateContactDto,
  ) {
    const companyId = this.getActiveCompanyId(user);
    return this.contactsService.update(user.tenantId, companyId, user.userId, id, dto);
  }

  /**
   * Merge duplicate contacts into this one (they are archived; their records move here)
   */
  @Post(':id/merge')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('contacts.update', 'contacts.archive')
  async merge(
    @CurrentUser() user: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: MergeContactsDto,
  ) {
    const companyId = this.getActiveCompanyId(user);
    await this.contactsService.assertModuleActive(user.tenantId);
    return this.mergeService.merge(user.tenantId, companyId, user.userId, id, dto.sourceIds);
  }

  /**
   * Archive contact safely (soft-delete)
   */
  @Post(':id/archive')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('contacts.archive')
  async archive(
    @CurrentUser() user: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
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
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    const companyId = this.getActiveCompanyId(user);
    return this.contactsService.restore(user.tenantId, companyId, user.userId, id);
  }
}
