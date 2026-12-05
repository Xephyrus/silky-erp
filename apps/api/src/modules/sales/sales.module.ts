import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  CustomerEntity,
  SalesInvoiceEntity,
  SalesOrderEntity,
  SalesOrderLineEntity,
  SalesQuoteEntity,
  SalesQuoteLineEntity,
  SalesReturnEntity,
  SalesReturnLineEntity,
} from '@silky/database';
import { InventoryModule } from '../inventory/inventory.module.js';
import { SalesController } from './sales.controller.js';
import { SalesService } from './sales.service.js';

@Module({
  imports: [
    InventoryModule,
    TypeOrmModule.forFeature([
      CustomerEntity,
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
  providers: [SalesService],
  exports: [SalesService],
})
export class SalesModule {}
