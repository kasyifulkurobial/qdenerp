import { ForbiddenException, Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { LICENSED_FEATURE_CATALOG, type LicenseEdition, type ModuleManifest, type UsageLimitKey } from '@nusa-erp/core-manifest';
import { BUNDLED_MANIFESTS } from '../modules/manifests';
import { LicensingService, USAGE_LABELS } from './licensing.service';

const MANIFESTS = new Map(BUNDLED_MANIFESTS.map((m) => [m.id, m]));
/** Stable advisory-lock keys serializing capacity checks per limit. */
const LIMIT_LOCKS: Record<UsageLimitKey, string> = { maxActiveUsers: 'license:limit:users', maxCompanies: 'license:limit:companies' };

export interface ModuleEntitlement {
  entitled: boolean;
  reason?: string;
}

/**
 * The single authority for edition, module, feature and usage-limit decisions. Every input comes from the verified
 * license (or the Community baseline); nothing the client sends and no tenant column is consulted.
 */
@Injectable()
export class EntitlementsService {
  constructor(private readonly licensing: LicensingService) {}

  async getEffectiveEdition(): Promise<LicenseEdition> {
    return (await this.licensing.evaluation()).edition;
  }

  /** Community-edition modules are always entitled; enterprise modules need the module id in an effective license. */
  async moduleEntitlement(manifest: Pick<ModuleManifest, 'id' | 'name' | 'edition'>): Promise<ModuleEntitlement> {
    if (manifest.edition !== 'enterprise') return { entitled: true };
    const ev = await this.licensing.evaluation();
    if (ev.modules.has(manifest.id)) return { entitled: true };
    return {
      entitled: false,
      reason: ev.entitled
        ? `The "${manifest.name}" module requires the Enterprise edition with the "${manifest.id}" module entitlement, which the active license does not include.`
        : `The "${manifest.name}" module requires the Enterprise edition with the "${manifest.id}" module entitlement. Current license state: ${ev.state}.`,
    };
  }

  /** Synchronous variant for evaluating many manifests against one evaluation (catalog, plans). */
  async moduleEntitlementResolver(): Promise<(manifest: Pick<ModuleManifest, 'id' | 'name' | 'edition'>) => ModuleEntitlement> {
    const ev = await this.licensing.evaluation();
    return (m) =>
      m.edition !== 'enterprise' || ev.modules.has(m.id)
        ? { entitled: true }
        : { entitled: false, reason: `The "${m.name}" module requires the Enterprise edition with the "${m.id}" module entitlement on an active license.` };
  }

  async hasModuleEntitlement(moduleId: string): Promise<boolean> {
    const manifest = MANIFESTS.get(moduleId);
    return manifest ? (await this.moduleEntitlement(manifest)).entitled : false;
  }

  async hasFeatureEntitlement(feature: string): Promise<boolean> {
    return (await this.licensing.evaluation()).features.has(feature);
  }

  async getUsageLimit(key: UsageLimitKey): Promise<number | null> {
    return (await this.licensing.evaluation()).limits[key];
  }

  async assertModuleEntitlement(moduleId: string): Promise<void> {
    const manifest = MANIFESTS.get(moduleId);
    if (!manifest) throw new ForbiddenException({ message: `Unknown module "${moduleId}".`, error: 'LICENSE_REQUIRED' });
    const result = await this.moduleEntitlement(manifest);
    if (!result.entitled) throw new ForbiddenException({ message: result.reason, error: 'LICENSE_REQUIRED' });
  }

  async assertFeatureEntitlement(feature: string): Promise<void> {
    if (await this.hasFeatureEntitlement(feature)) return;
    const def = LICENSED_FEATURE_CATALOG.find((f) => f.key === feature);
    throw new ForbiddenException({
      message: `The "${def?.name ?? feature}" feature requires the "${feature}" feature entitlement on an active Enterprise license.`,
      error: 'LICENSE_FEATURE_REQUIRED',
    });
  }

  /**
   * Refuses a capacity-increasing change that would exceed the licensed limit. Must run inside the transaction that
   * performs the change: the advisory lock serializes concurrent requests so they cannot both take the last seat.
   * Existing records above a lowered limit are never touched; only new capacity is refused.
   */
  async assertWithinUsageLimit(tx: Prisma.TransactionClient, key: UsageLimitKey, additional = 1): Promise<void> {
    const limit = await this.getUsageLimit(key);
    if (limit === null) return;
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${LIMIT_LOCKS[key]}, 0))::text AS locked`;
    const used = await this.licensing.countUsage(tx, key);
    if (used + additional > limit) {
      throw new ForbiddenException({
        message: `License limit reached: ${USAGE_LABELS[key].toLowerCase()} ${used} of ${limit}. Deactivate unused ones or request a license with a higher limit.`,
        error: 'LICENSE_LIMIT_REACHED',
      });
    }
  }
}
