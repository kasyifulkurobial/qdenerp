import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ThrottlerModule } from '@nestjs/throttler';
import { PrismaModule } from './core/prisma/prisma.module';
import { CoreManifestModule } from './core/manifest/core-manifest.module';
import { AuditModule } from './core/audit/audit.module';
import { AuthModule } from './core/auth/auth.module';
import { UsersModule } from './core/users/users.module';
import { CompaniesModule } from './core/companies/companies.module';
import { RolesModule } from './core/roles/roles.module';
import { BootstrapModule } from './core/bootstrap/bootstrap.module';
import { ModulesModule } from './core/modules/modules.module';
import { HealthModule } from './modules/health/health.module';
import { ContactsModule } from './modules/contacts/contacts.module';
import { ProductsModule } from './modules/products/products.module';
import { CrmModule } from './modules/crm/crm.module';
import { SalesModule } from './modules/sales/sales.module';
import { PurchaseModule } from './modules/purchase/purchase.module.js';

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
    AuthModule,
    UsersModule,
    CompaniesModule,
    RolesModule,
    BootstrapModule,
    ModulesModule,
    HealthModule,
    ContactsModule,
    ProductsModule,
    CrmModule,
    SalesModule,
    PurchaseModule,
  ],
})
export class AppModule {}
