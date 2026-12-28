import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  CustomerEntity,
  ItemEntity,
  PriceListEntity,
  PriceListLineEntity,
  SalesInvoiceEntity,
  SalesOrderEntity,
  SalesOrderLineEntity,
  SalesQuoteEntity,
  SalesQuoteLineEntity,
  SalesReturnEntity,
  SalesReturnLineEntity,
} from '@silky/database';
import { ApprovalModule } from '../approval/approval.module.js';
import { FinanceModule } from '../finance/finance.module.js';
import { InventoryModule } from '../inventory/inventory.module.js';
import { PurchaseModule } from '../purchase/purchase.module.js';
import { CustomerService } from './customer.service.js';
import { PriceListService } from './price-list.service.js';
import { SalesController } from './sales.controller.js';
import { SalesOrderFulfillmentService } from './sales-order-fulfillment.service.js';
import { SalesOrderService } from './sales-order.service.js';
import { SalesQuoteService } from './sales-quote.service.js';
import { SalesReturnService } from './sales-return.service.js';
import { SalesService } from './sales.service.js';

@Module({
  imports: [
    InventoryModule,
    PurchaseModule,
    FinanceModule,
    forwardRef(() => ApprovalModule),
    TypeOrmModule.forFeature([
      CustomerEntity,
      ItemEntity,
      PriceListEntity,
      PriceListLineEntity,
      SalesInvoiceEntity,
      SalesOrderEntity,
      SalesOrderLineEntity,
      SalesQuoteEntity,
      SalesQuoteLineEntity,
      SalesReturnEntity,
      SalesReturnLineEntity,
    ]),
  ],
  controllers: [SalesController],
  providers: [
    CustomerService,
    PriceListService,
    SalesOrderService,
    SalesOrderFulfillmentService,
    SalesReturnService,
    SalesQuoteService,
    SalesService,
  ],
  exports: [SalesService],
})
export class SalesModule {}
