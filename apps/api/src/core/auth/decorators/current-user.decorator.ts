import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import { AuthUser } from '@nusa-erp/core-manifest';

export interface AuthenticatedRequestUser extends AuthUser {
  activeCompanyId: string;
  roles: string[];
  permissions: string[];
}

export const CurrentUser = createParamDecorator(
  (data: keyof AuthenticatedRequestUser | undefined, ctx: ExecutionContext) => {
    const request = ctx.switchToHttp().getRequest();
    const user = request.user;
    if (!user) return null;
    return data ? user[data] : user;
  },
);
