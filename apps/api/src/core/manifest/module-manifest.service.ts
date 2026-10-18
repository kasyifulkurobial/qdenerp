import { Injectable, Logger } from '@nestjs/common';
import {
  ModuleManifest,
  NavigationItem,
  PermissionDefinition,
} from '@nusa-erp/core-manifest';

@Injectable()
export class ModuleManifestService {
  private readonly logger = new Logger(ModuleManifestService.name);
  private readonly manifests = new Map<string, ModuleManifest>();

  constructor() {
    this.registerCoreManifests();
  }

  private registerCoreManifests() {
    // Foundation Core Manifest
    this.register({
      id: 'core.system',
      name: 'Sistem & Konfigurasi',
      version: '1.0.0',
      summary: 'Modul dasar manajemen konfigurasi dan audit sistem Nusa ERP',
      author: 'Nusa ERP Core Team',
      edition: 'community',
      category: 'system',
      sequence: 1,
      isCore: true,
      dependencies: [],
      permissions: [
        {
          code: 'system:view',
          name: 'Lihat Konfigurasi Sistem',
          description: 'Akses melihat status dan konfigurasi sistem',
          category: 'Sistem',
        },
        {
          code: 'system:manage',
          name: 'Kelola Sistem',
          description: 'Akses mengubah pengaturan platform',
          category: 'Sistem',
        },
      ],
      navigation: [
        {
          id: 'nav.system.overview',
          label: 'Ringkasan Sistem',
          icon: 'mdi-monitor-dashboard',
          path: '/system/overview',
          order: 10,
          permissions: ['system:view'],
        },
        {
          id: 'nav.system.modules',
          label: 'Modul Terpasang',
          icon: 'mdi-view-grid-plus-outline',
          path: '/system/modules',
          order: 20,
          permissions: ['system:manage'],
        },
      ],
      icon: 'mdi-cog-outline',
      color: '#0D9488',
    });
  }

  register(manifest: ModuleManifest): void {
    if (this.manifests.has(manifest.id)) {
      this.logger.warn(`Modul "${manifest.id}" telah terdaftar sebelumnya. Mengganti definisi manifest.`);
    }
    this.manifests.set(manifest.id, manifest);
    this.logger.log(`Modul terdaftar: ${manifest.name} (${manifest.id}) v${manifest.version} [${manifest.edition}]`);
  }

  getManifest(id: string): ModuleManifest | undefined {
    return this.manifests.get(id);
  }

  getAllManifests(): ModuleManifest[] {
    return Array.from(this.manifests.values()).sort((a, b) => a.sequence - b.sequence);
  }

  getAllPermissions(): PermissionDefinition[] {
    const list: PermissionDefinition[] = [];
    for (const manifest of this.manifests.values()) {
      list.push(...manifest.permissions);
    }
    return list;
  }

  getNavigationForUser(userPermissions: string[] = []): NavigationItem[] {
    const items: NavigationItem[] = [];
    for (const manifest of this.manifests.values()) {
      for (const nav of manifest.navigation) {
        if (!nav.permissions || nav.permissions.length === 0) {
          items.push(nav);
        } else if (nav.permissions.some((p) => userPermissions.includes(p))) {
          items.push(nav);
        }
      }
    }
    return items.sort((a, b) => a.order - b.order);
  }
}
