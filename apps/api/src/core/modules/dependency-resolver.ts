import { ModuleManifest, ModuleInstallationPlan } from '@nusa-erp/core-manifest';

export class DependencyResolver {
  /**
   * Validate manifest structure and sanity
   */
  static validateManifest(manifest: ModuleManifest): void {
    if (!manifest.id || typeof manifest.id !== 'string' || manifest.id.trim() === '') {
      throw new Error(`Manifest validation error: ID module wajib diisi.`);
    }

    if (!/^[a-z0-9_.-]+$/.test(manifest.id)) {
      throw new Error(`Manifest validation error: ID module "${manifest.id}" harus berupa huruf kecil, angka, garis bawah, titik, atau tanda minus.`);
    }

    if (!manifest.name || typeof manifest.name !== 'string' || manifest.name.trim() === '') {
      throw new Error(`Manifest validation error for "${manifest.id}": Nama module wajib diisi.`);
    }

    if (!manifest.version || typeof manifest.version !== 'string' || manifest.version.trim() === '') {
      throw new Error(`Manifest validation error for "${manifest.id}": Versi module wajib diisi.`);
    }

    if (!['community', 'enterprise'].includes(manifest.edition)) {
      throw new Error(`Manifest validation error for "${manifest.id}": Edisi tidak valid ("${manifest.edition}").`);
    }

    if (manifest.dependencies && manifest.dependencies.includes(manifest.id)) {
      throw new Error(`Manifest validation error for "${manifest.id}": Module tidak boleh bergantung pada dirinya sendiri.`);
    }
  }

  /**
   * Check for duplicate module IDs in a list of manifests
   */
  static checkDuplicateIds(manifests: ModuleManifest[]): void {
    const seen = new Set<string>();
    for (const m of manifests) {
      if (seen.has(m.id)) {
        throw new Error(`Duplikasi ID module terdeteksi: "${m.id}" telah didaftarkan lebih dari satu kali.`);
      }
      seen.add(m.id);
    }
  }

  /**
   * Detect circular dependencies across all registered manifests using DFS
   */
  static detectCycles(catalog: Map<string, ModuleManifest>): void {
    const visited = new Set<string>();
    const recStack = new Set<string>();

    function dfs(currentId: string, path: string[]) {
      visited.add(currentId);
      recStack.add(currentId);
      path.push(currentId);

      const manifest = catalog.get(currentId);
      if (manifest && manifest.dependencies) {
        for (const depId of manifest.dependencies) {
          if (!catalog.has(depId)) {
            // Missing dependency (handled during plan, not circular)
            continue;
          }
          if (!visited.has(depId)) {
            dfs(depId, [...path]);
          } else if (recStack.has(depId)) {
            path.push(depId);
            throw new Error(`Circular dependency detected: ${path.join(' -> ')}`);
          }
        }
      }

      recStack.delete(currentId);
    }

    for (const moduleId of catalog.keys()) {
      if (!visited.has(moduleId)) {
        dfs(moduleId, []);
      }
    }
  }

  /**
   * Compute topological installation plan for a target module
   */
  static resolveInstallationPlan(
    targetModuleId: string,
    installedActiveIds: Set<string>,
    catalog: Map<string, ModuleManifest>,
    isEntitled: (manifest: ModuleManifest) => boolean,
  ): ModuleInstallationPlan {
    const target = catalog.get(targetModuleId);
    if (!target) {
      throw new Error(`Module dengan ID "${targetModuleId}" tidak ditemukan dalam katalog aplikasi.`);
    }

    const order: string[] = [];
    const visited = new Set<string>();
    const recStack = new Set<string>();
    const warnings: string[] = [];

    function resolveDependencies(id: string, trace: string[]) {
      if (recStack.has(id)) {
        throw new Error(`Circular dependency detected: ${[...trace, id].join(' -> ')}`);
      }
      if (visited.has(id)) return;

      recStack.add(id);
      visited.add(id);

      const m = catalog.get(id);
      if (!m) {
        throw new Error(`Dependency error: Module "${id}" yang dibutuhkan tidak ditemukan dalam katalog.`);
      }

      if (m.dependencies) {
        for (const dep of m.dependencies) {
          resolveDependencies(dep, [...trace, id]);
        }
      }

      recStack.delete(id);
      order.push(id);
    }

    resolveDependencies(targetModuleId, []);

    // Split order into what needs to be installed vs what is already active
    const dependenciesToInstall: string[] = [];
    const alreadyInstalledDependencies: string[] = [];

    for (const modId of order) {
      if (installedActiveIds.has(modId)) {
        alreadyInstalledDependencies.push(modId);
      } else {
        dependenciesToInstall.push(modId);
      }
    }

    // Every module the plan would install (target and dependencies) must be entitled by the verified license
    const requiresEnterprise = order.some((id) => catalog.get(id)!.edition === 'enterprise');
    const notEntitled = dependenciesToInstall.map((id) => catalog.get(id)!).filter((m) => !isEntitled(m));
    for (const m of notEntitled) {
      warnings.push(`Modul "${m.name}" memerlukan edisi Enterprise dengan hak modul "${m.id}" pada lisensi aktif.`);
    }
    const entitled = notEntitled.length === 0;

    return {
      moduleId: target.id,
      moduleName: target.name,
      dependenciesToInstall,
      alreadyInstalledDependencies,
      canInstall: entitled,
      requiresEnterprise,
      isEntitled: entitled,
      warnings: warnings.length > 0 ? warnings : undefined,
    };
  }

  /**
   * Check reverse dependencies before deactivating a module
   */
  static checkReverseDependencies(
    moduleIdToDisable: string,
    installedActiveIds: Set<string>,
    catalog: Map<string, ModuleManifest>,
  ): Array<{ id: string; name: string }> {
    const blockers: Array<{ id: string; name: string }> = [];

    for (const activeId of installedActiveIds) {
      if (activeId === moduleIdToDisable) continue;
      const manifest = catalog.get(activeId);
      if (manifest && manifest.dependencies && manifest.dependencies.includes(moduleIdToDisable)) {
        blockers.push({ id: manifest.id, name: manifest.name });
      }
    }

    return blockers;
  }
}
