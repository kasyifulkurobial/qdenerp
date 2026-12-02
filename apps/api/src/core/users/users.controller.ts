import {
  Controller,
  Get,
  Post,
  Patch,
  Body,
  Param,
  UseGuards,
  ParseUUIDPipe,
} from '@nestjs/common';
import { UsersService } from './users.service';
import { CreateUserDto } from './dto/create-user.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import { AssignMembershipDto } from './dto/assign-membership.dto';
import { AuthGuard } from '../auth/guards/auth.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import { RequirePermissions } from '../auth/decorators/require-permissions.decorator';
import { CurrentUser, AuthenticatedRequestUser } from '../auth/decorators/current-user.decorator';

@Controller('users')
@UseGuards(AuthGuard, PermissionsGuard)
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Get()
  @RequirePermissions('users.read')
  async findAll(@CurrentUser() user: AuthenticatedRequestUser) {
    return this.usersService.findAll(user.tenantId, { actorId: user.id, isSystemAdmin: user.roles.includes('system-admin') });
  }

  @Post()
  @RequirePermissions('users.manage')
  async create(
    @Body() dto: CreateUserDto,
    @CurrentUser() user: AuthenticatedRequestUser,
  ) {
    return this.usersService.create(user.tenantId, dto, user.id, user.roles.includes('system-admin'));
  }

  @Get(':id')
  @RequirePermissions('users.read')
  async findById(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() user: AuthenticatedRequestUser,
  ) {
    return this.usersService.findById(user.tenantId, id, { actorId: user.id, isSystemAdmin: user.roles.includes('system-admin') });
  }

  @Patch(':id')
  @RequirePermissions('users.manage')
  async update(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateUserDto,
    @CurrentUser() user: AuthenticatedRequestUser,
  ) {
    return this.usersService.update(user.tenantId, id, dto, user.id, user.roles.includes('system-admin'));
  }

  @Post(':id/memberships')
  @RequirePermissions('users.manage')
  async assignMembership(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: AssignMembershipDto,
    @CurrentUser() user: AuthenticatedRequestUser,
  ) {
    return this.usersService.assignMembership(user.tenantId, id, dto, user.id, user.roles.includes('system-admin'));
  }
}
