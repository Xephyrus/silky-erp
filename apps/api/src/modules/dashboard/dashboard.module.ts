import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  ApprovalRequestEntity,
  CustomerEntity,
  PurchaseOrderEntity,
  PurchaseOrderLineEntity,
  SalesOrderEntity,
  SalesOrderLineEntity,
  VendorEntity,
} from '@silky/database';
import { FinanceModule } from '../finance/finance.module.js';
import { InventoryModule } from '../inventory/inventory.module.js';
import { DashboardController } from './dashboard.controller.js';
import { DashboardService } from './dashboard.service.js';

@Module({
  imports: [
    InventoryModule,
    FinanceModule,
    TypeOrmModule.forFeature([
      PurchaseOrderEntity,
      PurchaseOrderLineEntity,
      SalesOrderEntity,
      SalesOrderLineEntity,
      ApprovalRequestEntity,
      VendorEntity,
      CustomerEntity,
    ]),
  ],
  controllers: [DashboardController],
  providers: [DashboardService],
})
export class DashboardModule {}
