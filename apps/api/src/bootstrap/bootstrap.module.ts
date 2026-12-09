import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  LeavePolicyEntity,
  OrganizationEntity,
  PermissionEntity,
  RoleEntity,
  TenantEntity,
  UserEntity,
  WarehouseBinEntity,
  WarehouseEntity,
} from '@silky/database';
import { SeedService } from './seed.service.js';
import { DatabaseWarmupService } from './database-warmup.service.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      TenantEntity,
      OrganizationEntity,
      UserEntity,
      RoleEntity,
      PermissionEntity,
      WarehouseEntity,
      WarehouseBinEntity,
      LeavePolicyEntity,
    ]),
  ],
  providers: [SeedService, DatabaseWarmupService],
})
export class BootstrapModule {}
