import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { PrismaModule } from './core/prisma/prisma.module';
import { CoreManifestModule } from './core/manifest/core-manifest.module';
import { AuditModule } from './core/audit/audit.module';
import { AuthModule } from './core/auth/auth.module';
import { UsersModule } from './core/users/users.module';
import { CompaniesModule } from './core/companies/companies.module';
import { RolesModule } from './core/roles/roles.module';
import { BootstrapModule } from './core/bootstrap/bootstrap.module';
import { HealthModule } from './modules/health/health.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ['.env', '../../.env'],
    }),
    PrismaModule,
    CoreManifestModule,
    AuditModule,
    AuthModule,
    UsersModule,
    CompaniesModule,
    RolesModule,
    BootstrapModule,
    HealthModule,
  ],
})
export class AppModule {}
