import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  PurchaseInvoiceEntity,
  PurchaseOrderEntity,
  PurchaseOrderLineEntity,
  PurchaseReturnEntity,
  PurchaseReturnLineEntity,
  PurchaseRfqEntity,
  PurchaseRfqLineEntity,
  VendorEntity,
} from '@silky/database';
import { InventoryModule } from '../inventory/inventory.module.js';
import { PurchaseController } from './purchase.controller.js';
import { PurchaseService } from './purchase.service.js';

@Module({
  imports: [
    InventoryModule,
    TypeOrmModule.forFeature([
      VendorEntity,
      PurchaseInvoiceEntity,
      PurchaseOrderEntity,
      PurchaseOrderLineEntity,
      PurchaseReturnEntity,
      PurchaseReturnLineEntity,
      PurchaseRfqEntity,
      PurchaseRfqLineEntity,
    ]),
  ],
  controllers: [PurchaseController],
  providers: [PurchaseService],
  exports: [PurchaseService],
})
export class PurchaseModule {}
