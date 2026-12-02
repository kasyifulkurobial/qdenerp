import { Authenticated } from './decorators/authenticated.decorator';
import {
  Controller,
  Post,
  Get,
  Body,
  Req,
  Res,
  HttpCode,
  HttpStatus,
  UseGuards,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { AuthService } from './auth.service';
import { LoginDto } from './dto/login.dto';
import { SwitchCompanyDto } from './dto/switch-company.dto';
import { Public } from './decorators/public.decorator';
import { CurrentUser, AuthenticatedRequestUser } from './decorators/current-user.decorator';
import { AuthGuard, SESSION_COOKIE_NAME } from './guards/auth.guard';
import { PermissionsGuard } from './guards/permissions.guard';
import { AuthSessionResponse } from '@nusa-erp/core-manifest';

@Controller('auth')
@UseGuards(AuthGuard, PermissionsGuard)
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  // Per-IP ceiling on sign-in attempts (the per-account lockout in AuthService covers distributed guessing).
  // 30 per minute by default; LOGIN_RATE_LIMIT raises it for automated test runs that sign in constantly.
  @Public()
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: () => Number(process.env.LOGIN_RATE_LIMIT) || 30, ttl: 60_000 } })
  @Post('login')
  @HttpCode(HttpStatus.OK)
  async login(
    @Body() dto: LoginDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ message: string; session: AuthSessionResponse; token?: string }> {
    const ipAddress = req.ip || req.socket.remoteAddress || '127.0.0.1';
    const userAgent = req.headers['user-agent'];

    const result = await this.authService.login(dto, { ipAddress, userAgent });

    // Set secure HttpOnly cookie
    const isProduction = process.env.NODE_ENV === 'production';
    res.cookie(SESSION_COOKIE_NAME, result.token, {
      httpOnly: true,
      secure: isProduction,
      sameSite: 'lax',
      path: '/',
      maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days
    });

    // The session lives in the HttpOnly cookie. The token is also returned outside production only, for API clients and the test suites
    // that send it as a Bearer header: in production it would give any script that sees the response a credential HttpOnly hides.
    return {
      message: 'Signed in',
      session: result.session,
      ...(isProduction ? {} : { token: result.token }),
    };
  }

  @Authenticated()
  @Post('logout')
  @HttpCode(HttpStatus.OK)
  async logout(
    @Req() req: any,
    @Res({ passthrough: true }) res: Response,
    @CurrentUser() user: AuthenticatedRequestUser,
  ): Promise<{ message: string }> {
    const token = req.sessionToken;
    await this.authService.logout(token, user?.id, user?.tenantId);

    // Clear session cookie
    res.clearCookie(SESSION_COOKIE_NAME, {
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
    });

    return { message: 'Signed out' };
  }

  @Authenticated()
  @Get('me')
  async getMe(
    @CurrentUser() user: AuthenticatedRequestUser,
  ): Promise<AuthSessionResponse> {
    return this.authService.getMe(user.id, user.activeCompanyId);
  }

  @Authenticated()
  @Post('switch-company')
  @HttpCode(HttpStatus.OK)
  async switchCompany(
    @Body() dto: SwitchCompanyDto,
    @Req() req: any,
    @CurrentUser() user: AuthenticatedRequestUser,
  ): Promise<{ message: string; session: AuthSessionResponse }> {
    const updatedSession = await this.authService.switchCompany(
      user.id,
      req.sessionId,
      dto.companyId,
    );

    return {
      message: 'Active company switched',
      session: updatedSession,
    };
  }
}
