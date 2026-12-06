import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Param,
  Query,
  Body,
  UseGuards,
  BadRequestException,
  ParseUUIDPipe,
} from '@nestjs/common';
import { TenantContext } from '@nusa-erp/core-manifest';
import { CrmService } from './crm.service';
import {
  CreateLeadDto,
  UpdateLeadDto,
  ConvertLeadDto,
  CreateOpportunityDto,
  UpdateOpportunityDto,
  ChangeOpportunityStageDto,
  OpportunityLostDto,
  QueryCrmRecordDto,
  QueryCrmCustomersDto,
  CreateActivityDto,
  UpdateActivityDto,
  QueryActivityDto,
  CreateStageDto,
  UpdateStageDto,
  CheckDuplicatesDto,
} from './dto/crm.dto';
import { AuthGuard } from '../../core/auth/guards/auth.guard';
import { PermissionsGuard } from '../../core/auth/guards/permissions.guard';
import { CurrentUser } from '../../core/auth/decorators/current-user.decorator';
import { RequirePermissions } from '../../core/auth/decorators/require-permissions.decorator';

@Controller('crm')
@UseGuards(AuthGuard, PermissionsGuard)
export class CrmController {
  constructor(private readonly crmService: CrmService) {}

  private getActiveCompanyId(user: any): string {
    const companyId = user?.activeCompanyId || user?.companyId;
    if (!companyId) {
      throw new BadRequestException('No active company found in your session');
    }
    return companyId;
  }


  // -------------------------------------------------------------
  // RULE-BASED LEAD ASSIGNMENT (Odoo 19 crm_assignment parity)
  // -------------------------------------------------------------

  @Post('assignment/run')
  @RequirePermissions('crm.manage')
  async runAutoAssignment(
    @CurrentUser() user: TenantContext,
    @Body() body: { leadIds?: string[] },
  ) {
    const companyId = this.getActiveCompanyId(user);
    return this.crmService.autoAssignLeads(user.tenantId, companyId, body.leadIds);
  }

  @Post('records/:id/auto-assign')
  @RequirePermissions('crm.manage')
  async autoAssignSingleLead(
    @CurrentUser() user: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    const companyId = this.getActiveCompanyId(user);
    const result = await this.crmService.autoAssignLeads(user.tenantId, companyId, [id]);
    return result.assignments[0] || { message: 'No eligible salesperson or team found' };
  }

  // -------------------------------------------------------------
  // SALES FORECAST & PROBABILITY REPORTING
  // -------------------------------------------------------------

  @Get('reports/forecast')
  // The forecast is the Reporting screen's data (menu and route need crm.reports.read); the overview dashboard stays on crm.read
  @RequirePermissions('crm.reports.read')
  async getSalesForecast(
    @CurrentUser() user: TenantContext,
  ) {
    const companyId = this.getActiveCompanyId(user);
    return this.crmService.getSalesForecast(user.tenantId, companyId);
  }

  // -------------------------------------------------------------
  // DUPLICATE DETECTION
  // -------------------------------------------------------------

  @Get('check-duplicate')
  @RequirePermissions('crm.read')
  async checkDuplicates(
    @CurrentUser() user: TenantContext,
    @Query() dto: CheckDuplicatesDto,
  ) {
    const companyId = this.getActiveCompanyId(user);
    return this.crmService.checkDuplicates(user.tenantId, companyId, dto);
  }

  // -------------------------------------------------------------
  // CUSTOMERS (contacts used by CRM records)
  // -------------------------------------------------------------

  @Get('customers')
  @RequirePermissions('crm.read')
  async findCustomers(
    @CurrentUser() user: TenantContext,
    @Query() query: QueryCrmCustomersDto,
  ) {
    const companyId = this.getActiveCompanyId(user);
    return this.crmService.findCustomers(user.tenantId, companyId, query);
  }

  // -------------------------------------------------------------
  // LEADS
  // -------------------------------------------------------------

  @Get('leads')
  @RequirePermissions('crm.read')
  async findLeads(
    @CurrentUser() user: TenantContext,
    @Query() query: QueryCrmRecordDto,
  ) {
    const companyId = this.getActiveCompanyId(user);
    if (query.myOnly) {
      query.ownerId = user.userId;
    }
    return this.crmService.findLeads(user.tenantId, companyId, query);
  }

  @Post('leads')
  @RequirePermissions('crm.create')
  async createLead(
    @CurrentUser() user: TenantContext,
    @Body() dto: CreateLeadDto,
  ) {
    const companyId = this.getActiveCompanyId(user);
    return this.crmService.createLead(user.tenantId, companyId, user.userId, dto);
  }

  @Get('leads/:id')
  @RequirePermissions('crm.read')
  async findLeadById(
    @CurrentUser() user: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    const companyId = this.getActiveCompanyId(user);
    return this.crmService.findLeadById(user.tenantId, companyId, id);
  }

  @Patch('leads/:id')
  @RequirePermissions('crm.update')
  async updateLead(
    @CurrentUser() user: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateLeadDto,
  ) {
    const companyId = this.getActiveCompanyId(user);
    return this.crmService.updateLead(user.tenantId, companyId, user.userId, id, dto);
  }

  @Post('leads/:id/convert')
  @RequirePermissions('crm.update')
  async convertLead(
    @CurrentUser() user: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: ConvertLeadDto,
  ) {
    const companyId = this.getActiveCompanyId(user);
    return this.crmService.convertLead(user.tenantId, companyId, user.userId, id, dto);
  }

  @Post('leads/:id/lost')
  @RequirePermissions('crm.update')
  async markLeadLost(
    @CurrentUser() user: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: OpportunityLostDto,
  ) {
    const companyId = this.getActiveCompanyId(user);
    return this.crmService.markLost(user.tenantId, companyId, user.userId, id, dto, 'LEAD');
  }

  @Post('leads/:id/reopen')
  @RequirePermissions('crm.update')
  async reopenLead(
    @CurrentUser() user: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    const companyId = this.getActiveCompanyId(user);
    return this.crmService.reopen(user.tenantId, companyId, user.userId, id, 'LEAD');
  }

  @Post('leads/:id/archive')
  @RequirePermissions('crm.archive')
  async archiveLead(
    @CurrentUser() user: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    const companyId = this.getActiveCompanyId(user);
    return this.crmService.archiveLead(user.tenantId, companyId, user.userId, id);
  }

  // -------------------------------------------------------------
  // OPPORTUNITIES
  // -------------------------------------------------------------

  @Get('opportunities')
  @RequirePermissions('crm.read')
  async findOpportunities(
    @CurrentUser() user: TenantContext,
    @Query() query: QueryCrmRecordDto,
  ) {
    const companyId = this.getActiveCompanyId(user);
    if (query.myOnly) {
      query.ownerId = user.userId;
    }
    return this.crmService.findOpportunities(user.tenantId, companyId, query);
  }

  @Post('opportunities')
  @RequirePermissions('crm.create')
  async createOpportunity(
    @CurrentUser() user: TenantContext,
    @Body() dto: CreateOpportunityDto,
  ) {
    const companyId = this.getActiveCompanyId(user);
    return this.crmService.createOpportunity(user.tenantId, companyId, user.userId, dto);
  }

  @Get('opportunities/:id')
  @RequirePermissions('crm.read')
  async findOpportunityById(
    @CurrentUser() user: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    const companyId = this.getActiveCompanyId(user);
    return this.crmService.findOpportunityById(user.tenantId, companyId, id);
  }

  @Patch('opportunities/:id')
  @RequirePermissions('crm.update')
  async updateOpportunity(
    @CurrentUser() user: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateOpportunityDto,
  ) {
    const companyId = this.getActiveCompanyId(user);
    return this.crmService.updateOpportunity(user.tenantId, companyId, user.userId, id, dto);
  }

  @Post('opportunities/:id/change-stage')
  @RequirePermissions('crm.update')
  async changeOpportunityStage(
    @CurrentUser() user: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: ChangeOpportunityStageDto,
  ) {
    const companyId = this.getActiveCompanyId(user);
    return this.crmService.changeOpportunityStage(user.tenantId, companyId, user.userId, id, dto);
  }

  @Post('opportunities/:id/won')
  @RequirePermissions('crm.update')
  async markWon(
    @CurrentUser() user: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    const companyId = this.getActiveCompanyId(user);
    return this.crmService.markWon(user.tenantId, companyId, user.userId, id);
  }

  @Post('opportunities/:id/lost')
  @RequirePermissions('crm.update')
  async markLost(
    @CurrentUser() user: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: OpportunityLostDto,
  ) {
    const companyId = this.getActiveCompanyId(user);
    return this.crmService.markLost(user.tenantId, companyId, user.userId, id, dto);
  }

  @Post('opportunities/:id/reopen')
  @RequirePermissions('crm.update')
  async reopen(
    @CurrentUser() user: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    const companyId = this.getActiveCompanyId(user);
    return this.crmService.reopen(user.tenantId, companyId, user.userId, id);
  }

  @Post('opportunities/:id/archive')
  @RequirePermissions('crm.archive')
  async archiveOpportunity(
    @CurrentUser() user: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    const companyId = this.getActiveCompanyId(user);
    return this.crmService.archiveOpportunity(user.tenantId, companyId, user.userId, id);
  }

  // -------------------------------------------------------------
  // SALES PIPELINE (KANBAN)
  // -------------------------------------------------------------

  @Get('pipeline')
  @RequirePermissions('crm.read')
  async getPipeline(
    @CurrentUser() user: TenantContext,
    @Query('teamId') teamId?: string,
    @Query('myOnly') myOnly?: string,
  ) {
    const companyId = this.getActiveCompanyId(user);
    const isMyOnly = myOnly === 'true' || myOnly === '1';
    return this.crmService.getPipeline(user.tenantId, companyId, {
      teamId: teamId || undefined,
      ownerId: isMyOnly ? user.userId : undefined,
    });
  }

  // -------------------------------------------------------------
  // ACTIVITIES
  // -------------------------------------------------------------

  @Get('activities')
  @RequirePermissions('crm.read')
  async findActivities(
    @CurrentUser() user: TenantContext,
    @Query() query: QueryActivityDto,
  ) {
    const companyId = this.getActiveCompanyId(user);
    return this.crmService.findActivities(user.tenantId, companyId, query);
  }

  @Post('activities')
  @RequirePermissions('crm.create')
  async createActivity(
    @CurrentUser() user: TenantContext,
    @Body() dto: CreateActivityDto,
  ) {
    const companyId = this.getActiveCompanyId(user);
    return this.crmService.createActivity(user.tenantId, companyId, user.userId, dto);
  }

  @Get('activities/:id')
  @RequirePermissions('crm.read')
  async findActivityById(
    @CurrentUser() user: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    const companyId = this.getActiveCompanyId(user);
    return this.crmService.findActivityById(user.tenantId, companyId, id);
  }

  @Patch('activities/:id')
  @RequirePermissions('crm.update')
  async updateActivity(
    @CurrentUser() user: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateActivityDto,
  ) {
    const companyId = this.getActiveCompanyId(user);
    return this.crmService.updateActivity(user.tenantId, companyId, user.userId, id, dto);
  }

  // -------------------------------------------------------------
  // PIPELINE STAGES CONFIGURATION
  // -------------------------------------------------------------

  @Get('stages')
  @RequirePermissions('crm.read')
  async findStages(@CurrentUser() user: TenantContext) {
    const companyId = this.getActiveCompanyId(user);
    return this.crmService.findStages(user.tenantId, companyId);
  }

  @Post('stages')
  @RequirePermissions('crm.stages.manage')
  async createStage(
    @CurrentUser() user: TenantContext,
    @Body() dto: CreateStageDto,
  ) {
    const companyId = this.getActiveCompanyId(user);
    return this.crmService.createStage(user.tenantId, companyId, user.userId, dto);
  }

  @Patch('stages/:id')
  @RequirePermissions('crm.stages.manage')
  async updateStage(
    @CurrentUser() user: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateStageDto,
  ) {
    const companyId = this.getActiveCompanyId(user);
    return this.crmService.updateStage(user.tenantId, companyId, user.userId, id, dto);
  }

  @Delete('stages/:id')
  @RequirePermissions('crm.stages.manage')
  async deleteStage(
    @CurrentUser() user: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    const companyId = this.getActiveCompanyId(user);
    return this.crmService.deleteStage(user.tenantId, companyId, user.userId, id);
  }

  // -------------------------------------------------------------
  // REPORTING DASHBOARD
  // -------------------------------------------------------------

  @Get('dashboard')
  @RequirePermissions('crm.read')
  async getDashboard(@CurrentUser() user: TenantContext) {
    const companyId = this.getActiveCompanyId(user);
    return this.crmService.getDashboard(user.tenantId, companyId);
  }
}
