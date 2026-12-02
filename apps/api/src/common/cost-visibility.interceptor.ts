import { CallHandler, ExecutionContext, Injectable, NestInterceptor, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Observable, map } from 'rxjs';
import type { AuthenticatedRequestUser } from '../core/auth/decorators/current-user.decorator';

const COST_VISIBILITY = 'cost-visibility';

/** Keys that carry what stock or goods cost or are worth, in every controller that uses the interceptor */
const DEFAULT_COST_KEYS = ['unitCost', 'totalValue', 'totalValuation', 'totalCost'];

export interface CostVisibilityOptions {
  /** More keys of this controller that carry cost data */
  keys?: string[];
  /** Permissions that also see the costs, beyond inventory.reports.read and inventory.manage (the managers of the data itself) */
  visibleTo?: string[];
}

/** Controller or handler: which extra keys are cost data there and who else may see them */
export const CostVisibility = (options: CostVisibilityOptions) => SetMetadata(COST_VISIBILITY, options);

/**
 * Cost data (what stock is worth, unit costs, valuation totals) is for those who may read the inventory reports or manage the
 * inventory (Odoo: the cost fields of a stock move and the valuation are for the stock manager). A user who can only read sees the
 * quantities of a document and a null where its cost would be.
 */
export function canSeeInventoryCosts(user: AuthenticatedRequestUser | undefined, extra: string[] = []): boolean {
  if (!user) return false;
  if (user.roles?.includes('system-admin')) return true;
  return Boolean(user.permissions?.some((p) => p === 'inventory.reports.read' || p === 'inventory.manage' || extra.includes(p)));
}

function maskCosts(value: unknown, keys: Set<string>): unknown {
  if (Array.isArray(value)) return value.map((v) => maskCosts(v, keys));
  if (value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
    const out: Record<string, unknown> = {};
    for (const [key, v] of Object.entries(value as Record<string, unknown>)) out[key] = keys.has(key) && v !== undefined ? null : maskCosts(v, keys);
    return out;
  }
  return value;
}

/** Nulls the cost fields of every response of the controller for a user who may not see costs */
@Injectable()
export class CostVisibilityInterceptor implements NestInterceptor {
  constructor(private readonly reflector: Reflector) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const user = context.switchToHttp().getRequest().user as AuthenticatedRequestUser | undefined;
    const options = this.reflector.getAllAndOverride<CostVisibilityOptions | undefined>(COST_VISIBILITY, [context.getHandler(), context.getClass()]) ?? {};
    if (canSeeInventoryCosts(user, options.visibleTo)) return next.handle();
    const keys = new Set([...DEFAULT_COST_KEYS, ...(options.keys ?? [])]);
    return next.handle().pipe(map((data) => maskCosts(data, keys)));
  }
}
