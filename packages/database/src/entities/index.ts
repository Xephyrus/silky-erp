export * from './tenant.entity.js';
export * from './organization.entity.js';
export * from './user.entity.js';
export * from './role.entity.js';
export * from './permission.entity.js';
export * from './item.entity.js';
export * from './warehouse.entity.js';
export * from './warehouse-bin.entity.js';
export * from './lot.entity.js';
export * from './stock-level.entity.js';
export * from './stock-movement.entity.js';
export * from './stocktake.entity.js';
export * from './stock-transfer.entity.js';
export * from './quality-inspection.entity.js';
export * from './serial-number.entity.js';
export * from './vendor.entity.js';
export * from './purchase-order.entity.js';
export * from './purchase-rfq.entity.js';
export * from './purchase-return.entity.js';
export * from './customer.entity.js';
export * from './price-list.entity.js';
export * from './sales-order.entity.js';
export * from './sales-quote.entity.js';
export * from './sales-return.entity.js';
export * from './sales-invoice.entity.js';
export * from './purchase-invoice.entity.js';
export * from './sales-credit-note.entity.js';
export * from './purchase-debit-note.entity.js';
export * from './customer-advance.entity.js';
export * from './vendor-advance.entity.js';
export * from './gl-account.entity.js';
export * from './gl-journal.entity.js';
export * from './tax-rate.entity.js';
export * from './cash-flow-account-mapping.entity.js';
export * from './accounting-period.entity.js';
export * from './bank-account.entity.js';
export * from './bank-statement.entity.js';
export * from './employee.entity.js';
export * from './attendance-record.entity.js';
export * from './punch-event.entity.js';
export * from './punch-device.entity.js';
export * from './work-shift.entity.js';
export * from './shift-roster-entry.entity.js';
export * from './hr-holiday.entity.js';
export * from './leave-request.entity.js';
export * from './leave-balance.entity.js';
export * from './overtime-request.entity.js';
export * from './payroll-run.entity.js';
export * from './payroll-gl-mapping.entity.js';
export * from './bom.entity.js';
export * from './work-order.entity.js';
export * from './subcontract-order.entity.js';
export * from './work-center.entity.js';
export * from './work-center-changeover-rule.entity.js';
export * from './routing.entity.js';
export * from './work-order-operation.entity.js';
export * from './work-order-action-request.entity.js';
export * from './approval-request.entity.js';
export * from './approval-flow.entity.js';
export * from './approval-decision.entity.js';
export * from './refresh-token.entity.js';

import { TenantEntity } from './tenant.entity.js';
import { OrganizationEntity } from './organization.entity.js';
import { UserEntity } from './user.entity.js';
import { RoleEntity } from './role.entity.js';
import { PermissionEntity } from './permission.entity.js';
import { ItemEntity } from './item.entity.js';
import { WarehouseEntity } from './warehouse.entity.js';
import { WarehouseBinEntity } from './warehouse-bin.entity.js';
import { LotEntity } from './lot.entity.js';
import { StockLevelEntity } from './stock-level.entity.js';
import { StockMovementEntity } from './stock-movement.entity.js';
import { StocktakeEntity, StocktakeLineEntity } from './stocktake.entity.js';
import { StockTransferEntity, StockTransferLineEntity } from './stock-transfer.entity.js';
import { QualityInspectionEntity } from './quality-inspection.entity.js';
import { SerialNumberEntity } from './serial-number.entity.js';
import { VendorEntity } from './vendor.entity.js';
import { PurchaseOrderEntity, PurchaseOrderLineEntity } from './purchase-order.entity.js';
import { PurchaseRfqEntity, PurchaseRfqLineEntity } from './purchase-rfq.entity.js';
import { PurchaseReturnEntity, PurchaseReturnLineEntity } from './purchase-return.entity.js';
import { CustomerEntity } from './customer.entity.js';
import { PriceListEntity, PriceListLineEntity } from './price-list.entity.js';
import { SalesOrderEntity, SalesOrderLineEntity } from './sales-order.entity.js';
import { SalesQuoteEntity, SalesQuoteLineEntity } from './sales-quote.entity.js';
import { SalesReturnEntity, SalesReturnLineEntity } from './sales-return.entity.js';
import { SalesInvoiceEntity, SalesPaymentEntity } from './sales-invoice.entity.js';
import {
  PurchaseInvoiceEntity,
  PurchaseInvoiceLineEntity,
  PurchasePaymentEntity,
} from './purchase-invoice.entity.js';
import {
  SalesCreditNoteApplicationEntity,
  SalesCreditNoteEntity,
  SalesCreditNotePaymentEntity,
} from './sales-credit-note.entity.js';
import {
  PurchaseDebitNoteApplicationEntity,
  PurchaseDebitNoteEntity,
  PurchaseDebitNotePaymentEntity,
} from './purchase-debit-note.entity.js';
import {
  CustomerAdvanceApplicationEntity,
  CustomerAdvanceEntity,
} from './customer-advance.entity.js';
import { VendorAdvanceApplicationEntity, VendorAdvanceEntity } from './vendor-advance.entity.js';
import { GlAccountEntity } from './gl-account.entity.js';
import { GlJournalEntity, GlJournalLineEntity } from './gl-journal.entity.js';
import { TaxRateEntity } from './tax-rate.entity.js';
import { CashFlowAccountMappingEntity } from './cash-flow-account-mapping.entity.js';
import { AccountingPeriodEntity } from './accounting-period.entity.js';
import { BankAccountEntity } from './bank-account.entity.js';
import { BankStatementEntity, BankStatementLineEntity } from './bank-statement.entity.js';
import { EmployeeEntity } from './employee.entity.js';
import { AttendanceRecordEntity } from './attendance-record.entity.js';
import { PunchEventEntity } from './punch-event.entity.js';
import { PunchDeviceEntity } from './punch-device.entity.js';
import { WorkShiftEntity } from './work-shift.entity.js';
import { ShiftRosterEntryEntity } from './shift-roster-entry.entity.js';
import { HrHolidayEntity } from './hr-holiday.entity.js';
import { LeaveRequestEntity } from './leave-request.entity.js';
import {
  LeaveBalanceEntity,
  LeaveEntitlementEntity,
  LeavePolicyEntity,
} from './leave-balance.entity.js';
import { OvertimeRequestEntity } from './overtime-request.entity.js';
import { PayrollLineEntity, PayrollRunEntity } from './payroll-run.entity.js';
import { PayrollGlMappingEntity } from './payroll-gl-mapping.entity.js';
import { BomEntity, BomLineEntity } from './bom.entity.js';
import { WorkOrderEntity, WorkOrderLineEntity } from './work-order.entity.js';
import { SubcontractOrderEntity, SubcontractOrderLineEntity } from './subcontract-order.entity.js';
import { WorkCenterEntity } from './work-center.entity.js';
import { WorkCenterChangeoverRuleEntity } from './work-center-changeover-rule.entity.js';
import { RoutingEntity, RoutingOperationEntity } from './routing.entity.js';
import { WorkOrderOperationEntity } from './work-order-operation.entity.js';
import { WorkOrderActionRequestEntity } from './work-order-action-request.entity.js';
import { ApprovalRequestEntity } from './approval-request.entity.js';
import { ApprovalFlowEntity, ApprovalFlowStepEntity } from './approval-flow.entity.js';
import { ApprovalDecisionEntity } from './approval-decision.entity.js';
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
  LotEntity,
  StockLevelEntity,
  StockMovementEntity,
  StocktakeEntity,
  StocktakeLineEntity,
  StockTransferEntity,
  StockTransferLineEntity,
  QualityInspectionEntity,
  SerialNumberEntity,
  VendorEntity,
  PurchaseOrderEntity,
  PurchaseOrderLineEntity,
  PurchaseRfqEntity,
  PurchaseRfqLineEntity,
  PurchaseReturnEntity,
  PurchaseReturnLineEntity,
  CustomerEntity,
  PriceListEntity,
  PriceListLineEntity,
  SalesOrderEntity,
  SalesOrderLineEntity,
  SalesQuoteEntity,
  SalesQuoteLineEntity,
  SalesReturnEntity,
  SalesReturnLineEntity,
  SalesInvoiceEntity,
  SalesPaymentEntity,
  PurchaseInvoiceEntity,
  PurchaseInvoiceLineEntity,
  PurchasePaymentEntity,
  SalesCreditNoteEntity,
  SalesCreditNotePaymentEntity,
  SalesCreditNoteApplicationEntity,
  PurchaseDebitNoteEntity,
  PurchaseDebitNotePaymentEntity,
  PurchaseDebitNoteApplicationEntity,
  CustomerAdvanceEntity,
  CustomerAdvanceApplicationEntity,
  VendorAdvanceEntity,
  VendorAdvanceApplicationEntity,
  GlAccountEntity,
  GlJournalEntity,
  GlJournalLineEntity,
  TaxRateEntity,
  CashFlowAccountMappingEntity,
  AccountingPeriodEntity,
  BankAccountEntity,
  BankStatementEntity,
  BankStatementLineEntity,
  EmployeeEntity,
  AttendanceRecordEntity,
  PunchEventEntity,
  PunchDeviceEntity,
  WorkShiftEntity,
  ShiftRosterEntryEntity,
  HrHolidayEntity,
  LeaveRequestEntity,
  LeavePolicyEntity,
  LeaveEntitlementEntity,
  LeaveBalanceEntity,
  OvertimeRequestEntity,
  PayrollRunEntity,
  PayrollLineEntity,
  PayrollGlMappingEntity,
  BomEntity,
  BomLineEntity,
  WorkOrderEntity,
  WorkOrderLineEntity,
  SubcontractOrderEntity,
  SubcontractOrderLineEntity,
  WorkCenterEntity,
  WorkCenterChangeoverRuleEntity,
  RoutingEntity,
  RoutingOperationEntity,
  WorkOrderOperationEntity,
  WorkOrderActionRequestEntity,
  ApprovalRequestEntity,
  ApprovalFlowEntity,
  ApprovalFlowStepEntity,
  ApprovalDecisionEntity,
  RefreshTokenEntity,
] as const;
