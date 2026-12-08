import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  BomEntity,
  BomLineEntity,
  WorkOrderEntity,
  WorkOrderLineEntity,
} from '@silky/database';
import { ApprovalModule } from '../approval/approval.module.js';
import { InventoryModule } from '../inventory/inventory.module.js';
import { BomService } from './bom.service.js';
import { ManufacturingController } from './manufacturing.controller.js';
import { ManufacturingService } from './manufacturing.service.js';
import { WorkOrderService } from './work-order.service.js';

@Module({
  imports: [
    InventoryModule,
    forwardRef(() => ApprovalModule),
    TypeOrmModule.forFeature([
      BomEntity,
      BomLineEntity,
      WorkOrderEntity,
      WorkOrderLineEntity,
    ]),
  ],
  controllers: [ManufacturingController],
  providers: [BomService, WorkOrderService, ManufacturingService],
  exports: [ManufacturingService],
})
export class ManufacturingModule {}
