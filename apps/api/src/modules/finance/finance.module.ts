import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  AccountingPeriodEntity,
  BankAccountEntity,
  BankStatementEntity,
  BankStatementLineEntity,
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
import { AccountingPeriodService } from './accounting-period.service.js';
import { AgingService } from './aging.service.js';
import { ApDocumentService } from './ap-document.service.js';
import { ArDocumentService } from './ar-document.service.js';
import { BankReconService } from './bank-recon.service.js';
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
      AccountingPeriodEntity,
      BankAccountEntity,
      BankStatementEntity,
      BankStatementLineEntity,
    ]),
  ],
  controllers: [FinanceController],
  providers: [
    ArDocumentService,
    ApDocumentService,
    AgingService,
    FinanceService,
    AccountingPeriodService,
    BankReconService,
    GlService,
  ],
  exports: [FinanceService, GlService, AccountingPeriodService, BankReconService],
})
export class FinanceModule {}
