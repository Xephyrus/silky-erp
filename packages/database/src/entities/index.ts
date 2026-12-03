export * from './tenant.entity.js';
export * from './organization.entity.js';
export * from './user.entity.js';
export * from './role.entity.js';
export * from './permission.entity.js';
export * from './item.entity.js';
export * from './warehouse.entity.js';
export * from './stock-level.entity.js';
export * from './stock-movement.entity.js';
export * from './vendor.entity.js';
export * from './purchase-order.entity.js';
export * from './customer.entity.js';
export * from './sales-order.entity.js';
export * from './refresh-token.entity.js';

import { TenantEntity } from './tenant.entity.js';
import { OrganizationEntity } from './organization.entity.js';
import { UserEntity } from './user.entity.js';
import { RoleEntity } from './role.entity.js';
import { PermissionEntity } from './permission.entity.js';
import { ItemEntity } from './item.entity.js';
import { WarehouseEntity } from './warehouse.entity.js';
import { StockLevelEntity } from './stock-level.entity.js';
import { StockMovementEntity } from './stock-movement.entity.js';
import { VendorEntity } from './vendor.entity.js';
import { PurchaseOrderEntity, PurchaseOrderLineEntity } from './purchase-order.entity.js';
import { CustomerEntity } from './customer.entity.js';
import { SalesOrderEntity, SalesOrderLineEntity } from './sales-order.entity.js';
import { RefreshTokenEntity } from './refresh-token.entity.js';

export const ALL_ENTITIES = [
  TenantEntity,
  OrganizationEntity,
  UserEntity,
  RoleEntity,
  PermissionEntity,
  ItemEntity,
  WarehouseEntity,
  StockLevelEntity,
  StockMovementEntity,
  VendorEntity,
  PurchaseOrderEntity,
  PurchaseOrderLineEntity,
  CustomerEntity,
  SalesOrderEntity,
  SalesOrderLineEntity,
  RefreshTokenEntity,
] as const;
