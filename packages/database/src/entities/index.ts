export * from './tenant.entity.js';
export * from './organization.entity.js';
export * from './user.entity.js';
export * from './role.entity.js';
export * from './permission.entity.js';
export * from './item.entity.js';
export * from './warehouse.entity.js';
export * from './warehouse-bin.entity.js';
export * from './stock-level.entity.js';
export * from './stock-movement.entity.js';
export * from './stocktake.entity.js';
export * from './stock-transfer.entity.js';
export * from './vendor.entity.js';
export * from './purchase-order.entity.js';
export * from './purchase-rfq.entity.js';
export * from './purchase-return.entity.js';
export * from './customer.entity.js';
export * from './sales-order.entity.js';
export * from './sales-quote.entity.js';
export * from './sales-return.entity.js';
export * from './sales-invoice.entity.js';
export * from './purchase-invoice.entity.js';
export * from './sales-credit-note.entity.js';
export * from './purchase-debit-note.entity.js';
export * from './refresh-token.entity.js';

import { TenantEntity } from './tenant.entity.js';
import { OrganizationEntity } from './organization.entity.js';
import { UserEntity } from './user.entity.js';
import { RoleEntity } from './role.entity.js';
import { PermissionEntity } from './permission.entity.js';
import { ItemEntity } from './item.entity.js';
import { WarehouseEntity } from './warehouse.entity.js';
import { WarehouseBinEntity } from './warehouse-bin.entity.js';
import { StockLevelEntity } from './stock-level.entity.js';
import { StockMovementEntity } from './stock-movement.entity.js';
import { StocktakeEntity, StocktakeLineEntity } from './stocktake.entity.js';
import {
  StockTransferEntity,
  StockTransferLineEntity,
} from './stock-transfer.entity.js';
import { VendorEntity } from './vendor.entity.js';
import { PurchaseOrderEntity, PurchaseOrderLineEntity } from './purchase-order.entity.js';
import { PurchaseRfqEntity, PurchaseRfqLineEntity } from './purchase-rfq.entity.js';
import {
  PurchaseReturnEntity,
  PurchaseReturnLineEntity,
} from './purchase-return.entity.js';
import { CustomerEntity } from './customer.entity.js';
import { SalesOrderEntity, SalesOrderLineEntity } from './sales-order.entity.js';
import { SalesQuoteEntity, SalesQuoteLineEntity } from './sales-quote.entity.js';
import { SalesReturnEntity, SalesReturnLineEntity } from './sales-return.entity.js';
import { SalesInvoiceEntity, SalesPaymentEntity } from './sales-invoice.entity.js';
import {
  PurchaseInvoiceEntity,
  PurchasePaymentEntity,
} from './purchase-invoice.entity.js';
import {
  SalesCreditNoteEntity,
  SalesCreditNotePaymentEntity,
} from './sales-credit-note.entity.js';
import {
  PurchaseDebitNoteEntity,
  PurchaseDebitNotePaymentEntity,
} from './purchase-debit-note.entity.js';
import { RefreshTokenEntity } from './refresh-token.entity.js';

export const ALL_ENTITIES = [
  TenantEntity,
  OrganizationEntity,
  UserEntity,
  RoleEntity,
  PermissionEntity,
  ItemEntity,
  WarehouseEntity,
  WarehouseBinEntity,
  StockLevelEntity,
  StockMovementEntity,
  StocktakeEntity,
  StocktakeLineEntity,
  StockTransferEntity,
  StockTransferLineEntity,
  VendorEntity,
  PurchaseOrderEntity,
  PurchaseOrderLineEntity,
  PurchaseRfqEntity,
  PurchaseRfqLineEntity,
  PurchaseReturnEntity,
  PurchaseReturnLineEntity,
  CustomerEntity,
  SalesOrderEntity,
  SalesOrderLineEntity,
  SalesQuoteEntity,
  SalesQuoteLineEntity,
  SalesReturnEntity,
  SalesReturnLineEntity,
  SalesInvoiceEntity,
  SalesPaymentEntity,
  PurchaseInvoiceEntity,
  PurchasePaymentEntity,
  SalesCreditNoteEntity,
  SalesCreditNotePaymentEntity,
  PurchaseDebitNoteEntity,
  PurchaseDebitNotePaymentEntity,
  RefreshTokenEntity,
] as const;
