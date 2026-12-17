import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  BomEntity,
  BomLineEntity,
  EmployeeEntity,
  ItemEntity,
  LotEntity,
  PurchaseOrderEntity,
  PurchaseOrderLineEntity,
  RoutingEntity,
  RoutingOperationEntity,
  SalesOrderEntity,
  SalesOrderLineEntity,
  StockLevelEntity,
  SubcontractOrderEntity,
  SubcontractOrderLineEntity,
  VendorEntity,
  WorkCenterChangeoverRuleEntity,
  WorkCenterEntity,
  WorkOrderActionRequestEntity,
  WorkOrderEntity,
  WorkOrderLineEntity,
  WorkOrderOperationEntity,
} from '@silky/database';
import { ApprovalModule } from '../approval/approval.module.js';
import { FinanceModule } from '../finance/finance.module.js';
import { InventoryModule } from '../inventory/inventory.module.js';
import { PurchaseModule } from '../purchase/purchase.module.js';
import { BomService } from './bom.service.js';
import { CapacityService } from './capacity.service.js';
import { ManufacturingController } from './manufacturing.controller.js';
import { ManufacturingService } from './manufacturing.service.js';
import { MrpService } from './mrp.service.js';
import { RoutingService } from './routing.service.js';
import { SubcontractOrderService } from './subcontract-order.service.js';
import { WorkCenterService } from './work-center.service.js';
import { WorkOrderService } from './work-order.service.js';

@Module({
  imports: [
    InventoryModule,
    PurchaseModule,
    FinanceModule,
    forwardRef(() => ApprovalModule),
    TypeOrmModule.forFeature([
      BomEntity,
      BomLineEntity,
      WorkOrderEntity,
      WorkOrderLineEntity,
      WorkOrderOperationEntity,
      WorkOrderActionRequestEntity,
      SubcontractOrderEntity,
      SubcontractOrderLineEntity,
      WorkCenterEntity,
      WorkCenterChangeoverRuleEntity,
      RoutingEntity,
      RoutingOperationEntity,
      ItemEntity,
      StockLevelEntity,
      LotEntity,
      PurchaseOrderEntity,
      PurchaseOrderLineEntity,
      SalesOrderEntity,
      SalesOrderLineEntity,
      EmployeeEntity,
      VendorEntity,
    ]),
  ],
  controllers: [ManufacturingController],
  providers: [
    BomService,
    WorkCenterService,
    CapacityService,
    RoutingService,
    WorkOrderService,
    SubcontractOrderService,
    MrpService,
    ManufacturingService,
  ],
  exports: [ManufacturingService],
})
export class ManufacturingModule {}
