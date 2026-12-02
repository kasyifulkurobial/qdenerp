import { Authenticated } from '../auth/decorators/authenticated.decorator';
import {
  Controller,
  ForbiddenException,
  Get,
  Post,
  Param,
  UseGuards,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { TenantContext } from '@nusa-erp/core-manifest';
import { ModulesService } from './modules.service';
import { AuthGuard } from '../auth/guards/auth.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { RequirePermissions } from '../auth/decorators/require-permissions.decorator';

@Controller('modules')
@UseGuards(AuthGuard, PermissionsGuard)
export class ModulesController {
  constructor(private readonly modulesService: ModulesService) {}

  /**
   * What is installed is a state of the whole tenant (every company's routes and hooks read it), while the role that carries
   * modules.manage is granted per company: so changing it is for a system administrator, not for the administrator of one company.
   */
  private assertTenantAdmin(user: TenantContext): void {
    if (!user.roles?.includes('system-admin')) {
      throw new ForbiddenException('Installing, disabling or enabling a module changes it for every company of the tenant: only a system administrator can do that');
    }
  }

  /**
   * Get full catalog of available modules with tenant-specific installation state
   */
  @Get()
  @RequirePermissions('modules.read')
  async getCatalog(@CurrentUser() user: TenantContext) {
    return this.modulesService.getCatalog(user.tenantId);
  }

  /**
   * Get active installed modules available to user
   */
  @Authenticated()
  @Get('installed')
  async getInstalledModules(@CurrentUser() user: TenantContext) {
    return this.modulesService.getInstalledModules(user.tenantId);
  }

  /**
   * Get dynamic contextual navigation items aggregated from active modules
   */
  @Authenticated()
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
    return this.modulesService.getModule(user.tenantId, id);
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
    this.assertTenantAdmin(user);
    return this.modulesService.getInstallationPlan(user.tenantId, id);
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
    this.assertTenantAdmin(user);
    return this.modulesService.installModule(user.tenantId, id, user.userId);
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
    this.assertTenantAdmin(user);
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
    this.assertTenantAdmin(user);
    return this.modulesService.enableModule(user.tenantId, id, user.userId);
  }
}
