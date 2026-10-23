import { CanActivate, Injectable, Type } from '@nestjs/common';
import type { LicensedFeatureKey } from '@nusa-erp/core-manifest';
import { EntitlementsService } from './entitlements.service';

/**
 * Guard class rejecting requests whose licensed feature is not entitled (runs after AuthGuard/PermissionsGuard).
 * Services re-check with `assertFeatureEntitlement` because they can be reached outside HTTP.
 */
export function FeatureEntitlementGuard(feature: LicensedFeatureKey): Type<CanActivate> {
  @Injectable()
  class Guard implements CanActivate {
    constructor(readonly entitlements: EntitlementsService) {}

    async canActivate(): Promise<boolean> {
      await this.entitlements.assertFeatureEntitlement(feature);
      return true;
    }
  }
  Object.defineProperty(Guard, 'name', { value: `Feature_${feature.replace(/\W/g, '_')}_Guard` });
  return Guard;
}
