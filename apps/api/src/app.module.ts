import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { TypeOrmModule, type TypeOrmModuleOptions } from '@nestjs/typeorm';
import { createDataSourceOptions } from '@silky/database';
import { AuthModule } from './auth/auth.module.js';
import { JwtAuthGuard } from './auth/jwt-auth.guard.js';
import { PermissionsGuard } from './auth/permissions.guard.js';
import { BootstrapModule } from './bootstrap/bootstrap.module.js';
import { ReferenceDataWarmupService } from './bootstrap/reference-data-warmup.service.js';
import { SilkyExceptionFilter } from './common/http-exception.filter.js';
import { LocaleMiddleware } from './common/locale.middleware.js';
import { RequestContextInterceptor } from './common/request-context.interceptor.js';
import { HealthModule } from './health/health.module.js';
import { IdentityModule } from './modules/identity/identity.module.js';
import { InventoryModule } from './modules/inventory/inventory.module.js';
import { OrganizationModule } from './modules/organization/organization.module.js';
import { PurchaseModule } from './modules/purchase/purchase.module.js';
import { RbacModule } from './modules/rbac/rbac.module.js';
import { DashboardModule } from './modules/dashboard/dashboard.module.js';
import { FinanceModule } from './modules/finance/finance.module.js';
import { HrModule } from './modules/hr/hr.module.js';
import { ApprovalModule } from './modules/approval/approval.module.js';
import { ManufacturingModule } from './modules/manufacturing/manufacturing.module.js';
import { SalesModule } from './modules/sales/sales.module.js';

@Module({
  imports: [
    TypeOrmModule.forRootAsync({
      useFactory: (): TypeOrmModuleOptions =>
        createDataSourceOptions() as TypeOrmModuleOptions,
    }),
    BootstrapModule,
    AuthModule,
    HealthModule,
    IdentityModule,
    OrganizationModule,
    RbacModule,
    InventoryModule,
    PurchaseModule,
    SalesModule,
    FinanceModule,
    HrModule,
    ManufacturingModule,
    ApprovalModule,
    DashboardModule,
  ],
  providers: [
    ReferenceDataWarmupService,
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: PermissionsGuard },
    { provide: APP_INTERCEPTOR, useClass: RequestContextInterceptor },
    { provide: APP_FILTER, useClass: SilkyExceptionFilter },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(LocaleMiddleware).forRoutes('*');
  }
}
