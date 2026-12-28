import { Module, forwardRef } from '@nestjs/common';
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
import { ApprovalModule } from '../approval/approval.module.js';
import { InventoryModule } from '../inventory/inventory.module.js';
import { PurchaseController } from './purchase.controller.js';
import { PurchaseOrderFulfillmentService } from './purchase-order-fulfillment.service.js';
import { PurchaseOrderService } from './purchase-order.service.js';
import { PurchaseReturnService } from './purchase-return.service.js';
import { PurchaseRfqService } from './purchase-rfq.service.js';
import { PurchaseService } from './purchase.service.js';
import { VendorService } from './vendor.service.js';

@Module({
  imports: [
    InventoryModule,
    forwardRef(() => ApprovalModule),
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
  providers: [
    VendorService,
    PurchaseOrderService,
    PurchaseOrderFulfillmentService,
    PurchaseRfqService,
    PurchaseReturnService,
    PurchaseService,
  ],
  exports: [PurchaseService],
})
export class PurchaseModule {}
