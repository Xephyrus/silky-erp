import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  OrganizationEntity,
  PermissionEntity,
  RoleEntity,
  TenantEntity,
  UserEntity,
  WarehouseBinEntity,
  WarehouseEntity,
} from '@silky/database';
import { SeedService } from './seed.service.js';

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
    ]),
  ],
  providers: [SeedService],
})
export class BootstrapModule {}
