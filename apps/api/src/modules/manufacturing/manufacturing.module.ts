import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  BomEntity,
  BomLineEntity,
  ItemEntity,
  LotEntity,
  PurchaseOrderEntity,
  PurchaseOrderLineEntity,
  SalesOrderEntity,
  SalesOrderLineEntity,
  StockLevelEntity,
  WorkOrderEntity,
  WorkOrderLineEntity,
} from '@silky/database';
import { ApprovalModule } from '../approval/approval.module.js';
import { InventoryModule } from '../inventory/inventory.module.js';
import { PurchaseModule } from '../purchase/purchase.module.js';
import { BomService } from './bom.service.js';
import { ManufacturingController } from './manufacturing.controller.js';
import { ManufacturingService } from './manufacturing.service.js';
import { MrpService } from './mrp.service.js';
import { WorkOrderService } from './work-order.service.js';

@Module({
  imports: [
    InventoryModule,
    PurchaseModule,
    forwardRef(() => ApprovalModule),
    TypeOrmModule.forFeature([
      BomEntity,
      BomLineEntity,
      WorkOrderEntity,
      WorkOrderLineEntity,
      ItemEntity,
      StockLevelEntity,
      LotEntity,
      PurchaseOrderEntity,
      PurchaseOrderLineEntity,
      SalesOrderEntity,
      SalesOrderLineEntity,
    ]),
  ],
  controllers: [ManufacturingController],
  providers: [BomService, WorkOrderService, MrpService, ManufacturingService],
  exports: [ManufacturingService],
})
export class ManufacturingModule {}
