import { Authenticated } from '../auth/decorators/authenticated.decorator';
import { Body, Controller, Get, HttpCode, HttpStatus, Post, Query, Req, UseGuards } from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import type { Request } from 'express';
import { CORE_PERMISSIONS } from '@nusa-erp/core-manifest';
import { AuthGuard } from '../auth/guards/auth.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import { RequirePermissions } from '../auth/decorators/require-permissions.decorator';
import { CurrentUser, type AuthenticatedRequestUser } from '../auth/decorators/current-user.decorator';
import { LicensingService, type LicensingActor } from './licensing.service';
import { LicenseArtifactDto, LicenseHistoryQueryDto } from './dto/license.dto';

/** Verification and installation are CPU/DB work on attacker-supplied input: limited per client address. */
const MUTATION_THROTTLE = { default: { limit: 30, ttl: 60_000 } };

function actorOf(user: AuthenticatedRequestUser, req: Request): LicensingActor {
  return { userId: user.id, tenantId: user.tenantId, ipAddress: req.ip ?? null, userAgent: req.headers['user-agent'] ?? null };
}

@Controller('licensing')
@UseGuards(AuthGuard, PermissionsGuard)
export class LicensingController {
  constructor(private readonly licensing: LicensingService) {}

  /** Resolved edition and entitlements for menus and locked states; contains nothing sensitive. */
  @Authenticated()
  @Get('entitlements')
  entitlements() {
    return this.licensing.entitlements();
  }

  @Get('status')
  @RequirePermissions(CORE_PERMISSIONS.LICENSING_READ)
  status(@CurrentUser() user: AuthenticatedRequestUser) {
    return this.licensing.status(user.tenantId);
  }

  @Get('deployment')
  @RequirePermissions(CORE_PERMISSIONS.LICENSING_READ)
  deployment(@CurrentUser() user: AuthenticatedRequestUser) {
    return this.licensing.deployment(user.tenantId);
  }

  @Get('usage')
  @RequirePermissions(CORE_PERMISSIONS.LICENSING_READ)
  usage() {
    return this.licensing.usage();
  }

  @Get('history')
  @RequirePermissions(CORE_PERMISSIONS.LICENSING_READ)
  history(@CurrentUser() user: AuthenticatedRequestUser, @Query() q: LicenseHistoryQueryDto) {
    return this.licensing.history(user.tenantId, q.page, q.pageSize, q.action);
  }

  @Post('verify')
  @HttpCode(HttpStatus.OK)
  @UseGuards(ThrottlerGuard)
  @Throttle(MUTATION_THROTTLE)
  @RequirePermissions(CORE_PERMISSIONS.LICENSING_MANAGE)
  verify(@Body() dto: LicenseArtifactDto) {
    return this.licensing.verify(dto.license);
  }

  @Post('activate')
  @HttpCode(HttpStatus.OK)
  @UseGuards(ThrottlerGuard)
  @Throttle(MUTATION_THROTTLE)
  @RequirePermissions(CORE_PERMISSIONS.LICENSING_MANAGE)
  activate(@CurrentUser() user: AuthenticatedRequestUser, @Body() dto: LicenseArtifactDto, @Req() req: Request) {
    return this.licensing.install(actorOf(user, req), dto.license, 'activate');
  }

  @Post('renew')
  @HttpCode(HttpStatus.OK)
  @UseGuards(ThrottlerGuard)
  @Throttle(MUTATION_THROTTLE)
  @RequirePermissions(CORE_PERMISSIONS.LICENSING_MANAGE)
  renew(@CurrentUser() user: AuthenticatedRequestUser, @Body() dto: LicenseArtifactDto, @Req() req: Request) {
    return this.licensing.install(actorOf(user, req), dto.license, 'renew');
  }
}
