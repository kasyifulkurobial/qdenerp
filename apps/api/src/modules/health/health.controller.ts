import { Controller, Get } from '@nestjs/common';
import { HealthService } from './health.service';
import { ModuleManifestService } from '../../core/manifest/module-manifest.service';
import { SystemHealthResponse, ModuleManifest } from '@nusa-erp/core-manifest';

@Controller('health')
export class HealthController {
  constructor(
    private readonly healthService: HealthService,
    private readonly manifestService: ModuleManifestService,
  ) {}

  @Get()
  async check(): Promise<SystemHealthResponse> {
    return this.healthService.getHealth();
  }

  @Get('modules')
  getModules(): { count: number; modules: ModuleManifest[] } {
    const modules = this.manifestService.getAllManifests();
    return {
      count: modules.length,
      modules,
    };
  }
}
