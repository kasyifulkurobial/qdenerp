import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ThrottlerModule } from '@nestjs/throttler';
import { PrismaModule } from './core/prisma/prisma.module';
import { CoreManifestModule } from './core/manifest/core-manifest.module';
import { AuditModule } from './core/audit/audit.module';
import { AuthModule } from './core/auth/auth.module';
import { UsersModule } from './core/users/users.module';
import { CompaniesModule } from './core/companies/companies.module';
import { TaxesModule } from './core/taxes/taxes.module';
import { CommercialModule } from './core/commercial/commercial.module';
import { PaymentTermsModule } from './core/payment-terms/payment-terms.module';
import { CollaborationModule } from './core/collaboration/collaboration.module';
import { RolesModule } from './core/roles/roles.module';
import { BootstrapModule } from './core/bootstrap/bootstrap.module';
import { ModulesModule } from './core/modules/modules.module';
import { HealthModule } from './modules/health/health.module';
import { ContactsModule } from './modules/contacts/contacts.module';
import { ProductsModule } from './modules/products/products.module';
import { CrmModule } from './modules/crm/crm.module';
import { SalesModule } from './modules/sales/sales.module';
import { PurchaseModule } from './modules/purchase/purchase.module.js';
import { InventoryModule } from './modules/inventory/inventory.module';
import { InvoicingModule } from './modules/invoicing/invoicing.module';
import { AccountingModule } from './modules/accounting/accounting.module';
import { PosModule } from './modules/pos/pos.module';
import { RetailModule } from './modules/retail/retail.module';
import { RestaurantModule } from './modules/restaurant/restaurant.module';
import { GarmentModule } from './modules/garment/garment.module';
import { ProjectsModule } from './modules/projects/projects.module';
import { ManufacturingModule } from './modules/manufacturing/manufacturing.module';
import { DomainEventsModule } from './core/events/domain-events.module';
import { LicensingModule } from './core/licensing/licensing.module';
import { AnalyticsModule } from './modules/analytics/analytics.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ['.env', '../../.env'],
    }),
    ThrottlerModule.forRoot([
      {
        name: 'default',
        ttl: 60000,
        limit: 300, // 300 requests per minute default ceiling
      },
    ]),
    PrismaModule,
    CoreManifestModule,
    AuditModule,
    LicensingModule,
    DomainEventsModule,
    AuthModule,
    UsersModule,
    CompaniesModule,
    TaxesModule,
    CommercialModule,
    PaymentTermsModule,
    CollaborationModule,
    RolesModule,
    BootstrapModule,
    ModulesModule,
    HealthModule,
    ContactsModule,
    ProductsModule,
    CrmModule,
    SalesModule,
    PurchaseModule,
    InventoryModule,
    InvoicingModule,
    AccountingModule,
    PosModule,
    RetailModule,
    RestaurantModule,
    GarmentModule,
    ProjectsModule,
    ManufacturingModule,
    AnalyticsModule,
  ],
})
export class AppModule {}
