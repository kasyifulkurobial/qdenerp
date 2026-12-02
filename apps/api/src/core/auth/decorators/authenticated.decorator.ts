import { SetMetadata } from '@nestjs/common';

export const AUTHENTICATED_KEY = 'isAuthenticatedOnly';

/**
 * Marks a handler that any signed-in user may call (their own session, a company-scoped catalogue, the chatter whose service checks the
 * document type itself). PermissionsGuard refuses a handler that carries neither a permission decorator nor this marker, so a new
 * route cannot become open to every user just because nobody declared a permission for it.
 */
export const Authenticated = () => SetMetadata(AUTHENTICATED_KEY, true);
