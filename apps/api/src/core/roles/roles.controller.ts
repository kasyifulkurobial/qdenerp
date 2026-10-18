import { Controller, Get, UseGuards } from '@nestjs/common';
import { RolesService } from './roles.service';
import { AuthGuard } from '../auth/guards/auth.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import { RequirePermissions } from '../auth/decorators/require-permissions.decorator';
import { CurrentUser, AuthenticatedRequestUser } from '../auth/decorators/current-user.decorator';

@Controller('roles')
@UseGuards(AuthGuard, PermissionsGuard)
export class RolesController {
  constructor(private readonly rolesService: RolesService) {}

  @Get()
  @RequirePermissions('roles.read')
  async findAllRoles(@CurrentUser() user: AuthenticatedRequestUser) {
    return this.rolesService.findAllRoles(user.tenantId);
  }

  @Get('permissions')
  @RequirePermissions('roles.read')
  async findAllPermissions(@CurrentUser() user: AuthenticatedRequestUser) {
    return this.rolesService.findAllPermissions(user.tenantId);
  }
}
