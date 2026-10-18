import { Global, Module } from '@nestjs/common';
import { ModuleManifestService } from './module-manifest.service';

@Global()
@Module({
  providers: [ModuleManifestService],
  exports: [ModuleManifestService],
})
export class CoreManifestModule {}
