import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  GlAccountEntity,
  GlJournalEntity,
  GlJournalLineEntity,
  PurchaseDebitNoteEntity,
  PurchaseDebitNotePaymentEntity,
  PurchaseInvoiceEntity,
  PurchaseOrderEntity,
  PurchaseOrderLineEntity,
  PurchasePaymentEntity,
  PurchaseReturnEntity,
  PurchaseReturnLineEntity,
  SalesCreditNoteEntity,
  SalesCreditNotePaymentEntity,
  SalesInvoiceEntity,
  SalesOrderEntity,
  SalesOrderLineEntity,
  SalesPaymentEntity,
  SalesReturnEntity,
  SalesReturnLineEntity,
  TaxRateEntity,
} from '@silky/database';
import { AgingService } from './aging.service.js';
import { ApDocumentService } from './ap-document.service.js';
import { ArDocumentService } from './ar-document.service.js';
import { FinanceController } from './finance.controller.js';
import { FinanceService } from './finance.service.js';
import { GlService } from './gl.service.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      SalesInvoiceEntity,
      SalesPaymentEntity,
      SalesOrderEntity,
      SalesOrderLineEntity,
      SalesReturnEntity,
      SalesReturnLineEntity,
      SalesCreditNoteEntity,
      SalesCreditNotePaymentEntity,
      PurchaseInvoiceEntity,
      PurchasePaymentEntity,
      PurchaseOrderEntity,
      PurchaseOrderLineEntity,
      PurchaseReturnEntity,
      PurchaseReturnLineEntity,
      PurchaseDebitNoteEntity,
      PurchaseDebitNotePaymentEntity,
      GlAccountEntity,
      GlJournalEntity,
      GlJournalLineEntity,
      TaxRateEntity,
    ]),
  ],
  controllers: [FinanceController],
  providers: [
    ArDocumentService,
    ApDocumentService,
    AgingService,
    FinanceService,
    GlService,
  ],
  exports: [FinanceService, GlService],
})
export class FinanceModule {}
