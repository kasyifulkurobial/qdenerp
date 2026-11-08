import { SetMetadata } from '@nestjs/common';

export const PERMISSIONS_KEY = 'permissions';
export const ANY_PERMISSIONS_KEY = 'permissions:any';

/** The caller needs ALL of these permissions. */
export const RequirePermissions = (...permissions: string[]) =>
  SetMetadata(PERMISSIONS_KEY, permissions);

/**
 * The caller needs AT LEAST ONE of these permissions: for shared configuration that several apps manage (a tag used by
 * both CRM and Sales is managed by whoever manages either of them). Combine with RequirePermissions only when both are meant.
 */
export const RequireAnyPermission = (...permissions: string[]) =>
  SetMetadata(ANY_PERMISSIONS_KEY, permissions);
