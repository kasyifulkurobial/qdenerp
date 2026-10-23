import { Global, Module } from '@nestjs/common';
import { LicensingService } from './licensing.service';
import { EntitlementsService } from './entitlements.service';
import { LicensingController } from './licensing.controller';

/** Global so module guards and core services can consult entitlements without import chains. */
@Global()
@Module({
  controllers: [LicensingController],
  providers: [LicensingService, EntitlementsService],
  exports: [LicensingService, EntitlementsService],
})
export class LicensingModule {}
