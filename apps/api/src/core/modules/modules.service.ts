import {
  Injectable,
  Logger,
  OnModuleInit,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
} from '@nestjs/common';
import {
  ModuleManifest,
  ModuleCatalogItem,
  ModuleInstallationPlan,
  NavigationItem,
} from '@nusa-erp/core-manifest';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { DependencyResolver } from './dependency-resolver';
import { EntitlementsService } from '../licensing/entitlements.service';
import { BUNDLED_MANIFESTS } from './manifests';

@Injectable()
export class ModulesService implements OnModuleInit {
  private readonly logger = new Logger(ModulesService.name);
  private readonly catalog = new Map<string, ModuleManifest>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly entitlements: EntitlementsService,
  ) {}

  onModuleInit() {
    this.registerBundledManifests();
  }

  /**
   * Register and validate all bundled manifests at application startup
   */
  private registerBundledManifests() {
    this.logger.log('Memulai inisialisasi katalog modul terbundel...');

    // 1. Check duplicate IDs
    DependencyResolver.checkDuplicateIds(BUNDLED_MANIFESTS);

    // 2. Validate each manifest structure
    for (const manifest of BUNDLED_MANIFESTS) {
      DependencyResolver.validateManifest(manifest);
      this.catalog.set(manifest.id, manifest);
      this.logger.log(
        `Modul terdaftar: ${manifest.name} (${manifest.id}) v${manifest.version} [${manifest.edition}]`,
      );
    }

    // Optional dependencies only document an integration, but they must name real modules
    for (const manifest of this.catalog.values()) {
      const unknown = (manifest.optionalDependencies ?? []).filter((id) => !this.catalog.has(id));
      if (unknown.length > 0) {
        throw new Error(`Manifest validation error for "${manifest.id}": unknown optional dependency ${unknown.join(', ')}.`);
      }
    }

    // 3. Detect circular dependencies across registered manifests
    DependencyResolver.detectCycles(this.catalog);
    this.logger.log(`Validasi integritas graf ketergantungan modul selesai. (${this.catalog.size} modul siap digunakan)`);
  }

  /**
   * Get all registered manifests in the static catalog
   */
  getAllManifests(): ModuleManifest[] {
    return Array.from(this.catalog.values()).sort((a, b) => a.sequence - b.sequence);
  }

  /**
   * Get manifest by ID
   */
  getManifest(id: string): ModuleManifest | undefined {
    return this.catalog.get(id);
  }

  /**
   * Get catalog with tenant-specific installation state
   */
  async getCatalog(tenantId: string): Promise<ModuleCatalogItem[]> {
    const [installations, entitlementOf] = await Promise.all([
      this.prisma.moduleInstallation.findMany({ where: { tenantId } }),
      this.entitlements.moduleEntitlementResolver(),
    ]);

    const installMap = new Map<string, { status: string; installedVersion: string; installedAt: Date }>();
    const activeInstalledIds = new Set<string>();

    for (const inst of installations) {
      installMap.set(inst.moduleId, {
        status: inst.status,
        installedVersion: inst.installedVersion,
        installedAt: inst.installedAt,
      });
      if (inst.status === 'INSTALLED') {
        activeInstalledIds.add(inst.moduleId);
      }
    }

    const items: ModuleCatalogItem[] = [];

    for (const manifest of this.getAllManifests()) {
      const inst = installMap.get(manifest.id);
      const status = (inst ? inst.status : 'AVAILABLE') as 'AVAILABLE' | 'INSTALLED' | 'DISABLED' | 'ERROR';

      const entitlement = entitlementOf(manifest);
      const blockers = DependencyResolver.checkReverseDependencies(
        manifest.id,
        activeInstalledIds,
        this.catalog,
      );

      items.push({
        id: manifest.id,
        name: manifest.name,
        version: manifest.version,
        summary: manifest.summary,
        description: manifest.description,
        author: manifest.author,
        edition: manifest.edition,
        category: manifest.category,
        sequence: manifest.sequence,
        isCore: manifest.isCore,
        dependencies: manifest.dependencies,
        optionalDependencies: manifest.optionalDependencies ?? [],
        capabilities: manifest.capabilities,
        icon: manifest.icon,
        color: manifest.color,
        status,
        installedVersion: inst?.installedVersion ?? null,
        installedAt: inst?.installedAt ? inst.installedAt.toISOString() : null,
        canInstall: status === 'AVAILABLE' && entitlement.entitled,
        canDisable: status === 'INSTALLED' && !manifest.isCore && blockers.length === 0,
        canEnable: status === 'DISABLED' && entitlement.entitled,
        reverseDependencies: blockers.map((b) => b.name),
        isEntitled: entitlement.entitled,
      });
    }

    return items;
  }

  /**
   * Get detail for a single module in the catalog
   */
  async getModule(tenantId: string, moduleId: string): Promise<ModuleCatalogItem> {
    const catalog = await this.getCatalog(tenantId);
    const item = catalog.find((c) => c.id === moduleId);
    if (!item) {
      throw new NotFoundException(`Module "${moduleId}" was not found.`);
    }
    return item;
  }

  /**
   * Get all active installed modules for tenant
   */
  async getInstalledModules(tenantId: string): Promise<ModuleCatalogItem[]> {
    const catalog = await this.getCatalog(tenantId);
    return catalog.filter((m) => m.status === 'INSTALLED');
  }

  /**
   * Compute installation plan showing required dependencies and order
   */
  async getInstallationPlan(tenantId: string, moduleId: string): Promise<ModuleInstallationPlan> {
    const [activeInstallations, entitlementOf] = await Promise.all([
      this.prisma.moduleInstallation.findMany({ where: { tenantId, status: 'INSTALLED' }, select: { moduleId: true } }),
      this.entitlements.moduleEntitlementResolver(),
    ]);

    const activeSet = new Set<string>(activeInstallations.map((i) => i.moduleId));
    return DependencyResolver.resolveInstallationPlan(moduleId, activeSet, this.catalog, (m) => entitlementOf(m).entitled);
  }

  /**
   * Install a module along with its required dependencies in topological order
   */
  async installModule(
    tenantId: string,
    moduleId: string,
    actorId?: string,
  ): Promise<{ success: boolean; installedModules: string[]; message: string }> {
    const plan = await this.getInstallationPlan(tenantId, moduleId);

    if (!plan.isEntitled) {
      throw new ForbiddenException(
        { message: plan.warnings?.[0] || 'Access denied: an Enterprise license is required to enable this module.', error: 'LICENSE_REQUIRED' },
      );
    }

    // Idempotent: If nothing needs to be installed (target is already active)
    if (plan.dependenciesToInstall.length === 0) {
      return {
        success: true,
        installedModules: [],
        message: `The "${plan.moduleName}" module is already installed and active.`,
      };
    }

    // Atomic transaction for installing dependencies in topological order
    const installedIds: string[] = [];
    await this.prisma.$transaction(async (tx) => {
      for (const id of plan.dependenciesToInstall) {
        const manifest = this.catalog.get(id);
        if (!manifest) {
          throw new BadRequestException(`Module manifest "${id}" was not found.`);
        }

        // Upsert installation record
        await tx.moduleInstallation.upsert({
          where: {
            tenantId_moduleId: {
              tenantId,
              moduleId: id,
            },
          },
          create: {
            tenantId,
            moduleId: id,
            installedVersion: manifest.version,
            status: 'INSTALLED',
            installedBy: actorId,
          },
          update: {
            installedVersion: manifest.version,
            status: 'INSTALLED',
            installedBy: actorId,
          },
        });

        // Record operation log
        await tx.moduleOperationLog.create({
          data: {
            tenantId,
            moduleId: id,
            operation: 'INSTALL',
            result: 'SUCCESS',
            actorId,
            details: {
              version: manifest.version,
              planOrder: plan.dependenciesToInstall,
            },
          },
        });

        installedIds.push(id);
      }
    });

    // Write audit log
    await this.auditService.log({
      tenantId,
      userId: actorId,
      action: 'MODULE_INSTALLED',
      entity: 'ModuleInstallation',
      entityId: moduleId,
      payload: {
        targetModuleId: moduleId,
        installedModules: installedIds,
      },
    });

    return {
      success: true,
      installedModules: installedIds,
      message:
        installedIds.length === 1
          ? `The "${plan.moduleName}" module was installed.`
          : `The "${plan.moduleName}" module and ${installedIds.length - 1} dependencies were installed.`,
    };
  }

  /**
   * Safely disable an active module without deleting data
   */
  async disableModule(
    tenantId: string,
    moduleId: string,
    actorId?: string,
  ): Promise<{ success: boolean; message: string }> {
    const manifest = this.catalog.get(moduleId);
    if (!manifest) {
      throw new NotFoundException(`Module "${moduleId}" was not found.`);
    }

    if (manifest.isCore) {
      throw new BadRequestException(`The system module "${manifest.name}" cannot be disabled.`);
    }

    const currentInst = await this.prisma.moduleInstallation.findUnique({
      where: {
        tenantId_moduleId: { tenantId, moduleId },
      },
    });

    if (!currentInst || currentInst.status !== 'INSTALLED') {
      throw new BadRequestException(`The "${manifest.name}" module is not active.`);
    }

    // Check reverse dependencies
    const activeInstallations = await this.prisma.moduleInstallation.findMany({
      where: { tenantId, status: 'INSTALLED' },
      select: { moduleId: true },
    });
    const activeSet = new Set<string>(activeInstallations.map((i) => i.moduleId));

    const blockers = DependencyResolver.checkReverseDependencies(moduleId, activeSet, this.catalog);
    if (blockers.length > 0) {
      const names = blockers.map((b) => `"${b.name}"`).join(', ');
      throw new BadRequestException(
        `The "${manifest.name}" module cannot be disabled because these active modules use it: ${names}. Disable them first.`,
      );
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.moduleInstallation.update({
        where: {
          tenantId_moduleId: { tenantId, moduleId },
        },
        data: {
          status: 'DISABLED',
        },
      });

      await tx.moduleOperationLog.create({
        data: {
          tenantId,
          moduleId,
          operation: 'DISABLE',
          result: 'SUCCESS',
          actorId,
        },
      });
    });

    await this.auditService.log({
      tenantId,
      userId: actorId,
      action: 'MODULE_DISABLED',
      entity: 'ModuleInstallation',
      entityId: moduleId,
      payload: { moduleId },
    });

    return {
      success: true,
      message: `The "${manifest.name}" module was disabled. Its business data is kept.`,
    };
  }

  /**
   * Re-enable a previously disabled module
   */
  async enableModule(
    tenantId: string,
    moduleId: string,
    actorId?: string,
  ): Promise<{ success: boolean; message: string }> {
    const manifest = this.catalog.get(moduleId);
    if (!manifest) {
      throw new NotFoundException(`Module "${moduleId}" was not found.`);
    }

    const entitlement = await this.entitlements.moduleEntitlement(manifest);
    if (!entitlement.entitled) {
      throw new ForbiddenException({ message: entitlement.reason, error: 'LICENSE_REQUIRED' });
    }

    const currentInst = await this.prisma.moduleInstallation.findUnique({
      where: {
        tenantId_moduleId: { tenantId, moduleId },
      },
    });

    if (!currentInst || currentInst.status !== 'DISABLED') {
      throw new BadRequestException(`The "${manifest.name}" module is not disabled.`);
    }

    // Verify all dependencies are currently active
    const activeInstallations = await this.prisma.moduleInstallation.findMany({
      where: { tenantId, status: 'INSTALLED' },
      select: { moduleId: true },
    });
    const activeSet = new Set<string>(activeInstallations.map((i) => i.moduleId));

    const missingDependencies: string[] = [];
    for (const dep of manifest.dependencies) {
      if (!activeSet.has(dep)) {
        const depManifest = this.catalog.get(dep);
        missingDependencies.push(depManifest?.name || dep);
      }
    }

    if (missingDependencies.length > 0) {
      throw new BadRequestException(
        `The "${manifest.name}" module cannot be enabled because these dependencies are not active: ${missingDependencies.join(', ')}. Enable them first.`,
      );
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.moduleInstallation.update({
        where: {
          tenantId_moduleId: { tenantId, moduleId },
        },
        data: {
          status: 'INSTALLED',
        },
      });

      await tx.moduleOperationLog.create({
        data: {
          tenantId,
          moduleId,
          operation: 'ENABLE',
          result: 'SUCCESS',
          actorId,
        },
      });
    });

    await this.auditService.log({
      tenantId,
      userId: actorId,
      action: 'MODULE_ENABLED',
      entity: 'ModuleInstallation',
      entityId: moduleId,
      payload: { moduleId },
    });

    return {
      success: true,
      message: `The "${manifest.name}" module was enabled again.`,
    };
  }

  /**
   * Aggregate contextual navigation from installed and active modules permitted for current user
   */
  async getNavigationForUser(
    tenantId: string,
    userPermissions: string[] = [],
    isSystemAdmin: boolean = false,
  ): Promise<NavigationItem[]> {
    const activeInstallations = await this.prisma.moduleInstallation.findMany({
      where: { tenantId, status: 'INSTALLED' },
      select: { moduleId: true },
    });

    const activeSet = new Set<string>(activeInstallations.map((i) => i.moduleId));
    const entitlementOf = await this.entitlements.moduleEntitlementResolver();
    const items: NavigationItem[] = [];

    for (const manifest of this.getAllManifests()) {
      // Installed Enterprise modules without entitlement keep their data but leave the navigation
      if (!activeSet.has(manifest.id) || !entitlementOf(manifest).entitled) continue;

      const allowed = (nav: NavigationItem) =>
        isSystemAdmin || !nav.permissions || nav.permissions.length === 0 || nav.permissions.some((p) => userPermissions.includes(p));
      // Children carry their own permissions (any depth); a group whose children are all hidden disappears
      const prune = (nav: NavigationItem): NavigationItem | null => {
        if (!allowed(nav)) return null;
        if (!nav.children?.length) return nav;
        const children = nav.children.map(prune).filter((c): c is NavigationItem => c !== null);
        if (children.length === 0) return null;
        const unchanged = children.length === nav.children.length && children.every((c, i) => c === nav.children![i]);
        return unchanged ? nav : { ...nav, children };
      };
      for (const nav of manifest.navigation) {
        const pruned = prune(nav);
        if (pruned) items.push(pruned);
      }
    }

    return items.sort((a, b) => a.order - b.order);
  }
}
