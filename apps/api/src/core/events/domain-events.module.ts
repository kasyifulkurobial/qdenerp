import { Global, Module } from '@nestjs/common';
import { DomainEventsService } from './domain-events.service';
import { PostingHooksService } from './posting-hooks.service';
import { PriceResolverService } from './price-resolver.service';

@Global()
@Module({
  providers: [DomainEventsService, PostingHooksService, PriceResolverService],
  exports: [DomainEventsService, PostingHooksService, PriceResolverService],
})
export class DomainEventsModule {}
