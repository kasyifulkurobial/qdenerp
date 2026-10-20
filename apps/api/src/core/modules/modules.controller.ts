import {
  Controller,
  Get,
  Post,
  Param,
  UseGuards,
  HttpCode,
  HttpStatus,
  NotFoundException,
} from '@nestjs/common';
import { TenantContext } from '@nusa-erp/core-manifest';
import { PrismaService } from '../prisma/prisma.service';
import { ModulesService } from './modules.service';
import { AuthGuard } from '../auth/guards/auth.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { RequirePermissions } from '../auth/decorators/require-permissions.decorator';

@Controller('modules')
@UseGuards(AuthGuard, PermissionsGuard)
export class ModulesController {
  constructor(
    private readonly modulesService: ModulesService,
    private readonly prisma: PrismaService,
  ) {}

  private async getTenantEdition(tenantId: string): Promise<string> {
    const tenant = await this.prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { edition: true },
    });
    return tenant?.edition || 'community';
  }

  /**
   * Get full catalog of available modules with tenant-specific installation state
   */
  @Get()
  @RequirePermissions('modules.read')
  async getCatalog(@CurrentUser() user: TenantContext) {
    const edition = await this.getTenantEdition(user.tenantId);
    return this.modulesService.getCatalog(user.tenantId, edition);
  }

  /**
   * Get active installed modules available to user
   */
  @Get('installed')
  async getInstalledModules(@CurrentUser() user: TenantContext) {
    return this.modulesService.getInstalledModules(user.tenantId);
  }

  /**
   * Get dynamic contextual navigation items aggregated from active modules
   */
  @Get('navigation')
  async getNavigation(@CurrentUser() user: TenantContext) {
    const isSystemAdmin = user.roles.includes('system-admin');
    return this.modulesService.getNavigationForUser(
      user.tenantId,
      user.permissions,
      isSystemAdmin,
    );
  }

  /**
   * Get details of a single module
   */
  @Get(':id')
  @RequirePermissions('modules.read')
  async getModuleDetail(
    @CurrentUser() user: TenantContext,
    @Param('id') id: string,
  ) {
    const edition = await this.getTenantEdition(user.tenantId);
    return this.modulesService.getModule(user.tenantId, edition, id);
  }

  /**
   * Calculate installation plan showing dependencies and changes
   */
  @Post(':id/plan')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('modules.manage')
  async getPlan(
    @CurrentUser() user: TenantContext,
    @Param('id') id: string,
  ) {
    const edition = await this.getTenantEdition(user.tenantId);
    return this.modulesService.getInstallationPlan(user.tenantId, edition, id);
  }

  /**
   * Install/Activate module and required dependencies
   */
  @Post(':id/install')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('modules.manage')
  async install(
    @CurrentUser() user: TenantContext,
    @Param('id') id: string,
  ) {
    const edition = await this.getTenantEdition(user.tenantId);
    return this.modulesService.installModule(user.tenantId, edition, id, user.userId);
  }

  /**
   * Safely disable an active module
   */
  @Post(':id/disable')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('modules.manage')
  async disable(
    @CurrentUser() user: TenantContext,
    @Param('id') id: string,
  ) {
    return this.modulesService.disableModule(user.tenantId, id, user.userId);
  }

  /**
   * Re-enable a disabled module
   */
  @Post(':id/enable')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('modules.manage')
  async enable(
    @CurrentUser() user: TenantContext,
    @Param('id') id: string,
  ) {
    const edition = await this.getTenantEdition(user.tenantId);
    return this.modulesService.enableModule(user.tenantId, edition, id, user.userId);
  }
}
