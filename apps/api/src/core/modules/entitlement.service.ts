import { Injectable, Logger } from '@nestjs/common';
import { ModuleManifest } from '@nusa-erp/core-manifest';

export interface EntitlementResult {
  entitled: boolean;
  reason?: string;
}

@Injectable()
export class EntitlementService {
  private readonly logger = new Logger(EntitlementService.name);

  /**
   * Check if the tenant edition permits activating the module
   */
  checkEntitlement(tenantEdition: string, manifest: ModuleManifest): EntitlementResult {
    if (manifest.edition === 'community') {
      return { entitled: true };
    }

    if (manifest.edition === 'enterprise') {
      if (tenantEdition === 'enterprise') {
        return { entitled: true };
      }

      // Check development/testing fixture flag
      const allowDevEnterprise = process.env.NODE_ENV !== 'production' && process.env.ALLOW_DEV_ENTERPRISE === 'true';
      if (allowDevEnterprise) {
        this.logger.warn(
          `[DEV FIXTURE] Mengizinkan aktivasi modul Enterprise "${manifest.name}" untuk tenant Community pada lingkungan non-produksi.`,
        );
        return { entitled: true };
      }

      return {
        entitled: false,
        reason: `Modul "${manifest.name}" merupakan modul berlisensi Enterprise. Edisi tenant Anda saat ini adalah "${tenantEdition}". Silakan tingkatkan ke paket Enterprise untuk mengaktifkan modul ini.`,
      };
    }

    return { entitled: true };
  }
}
