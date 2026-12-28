import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  AccountingPeriodEntity,
  BankAccountEntity,
  BankStatementEntity,
  BankStatementLineEntity,
  CashFlowAccountMappingEntity,
  CustomerAdvanceApplicationEntity,
  CustomerAdvanceEntity,
  GlAccountEntity,
  GlJournalEntity,
  GlJournalLineEntity,
  PurchaseDebitNoteApplicationEntity,
  PurchaseDebitNoteEntity,
  PurchaseDebitNotePaymentEntity,
  PurchaseInvoiceEntity,
  PurchaseInvoiceLineEntity,
  PurchaseOrderEntity,
  PurchaseOrderLineEntity,
  PurchasePaymentEntity,
  PurchaseReturnEntity,
  PurchaseReturnLineEntity,
  SalesCreditNoteApplicationEntity,
  SalesCreditNoteEntity,
  SalesCreditNotePaymentEntity,
  SalesInvoiceEntity,
  SalesOrderEntity,
  SalesOrderLineEntity,
  SalesPaymentEntity,
  SalesReturnEntity,
  SalesReturnLineEntity,
  TaxRateEntity,
  TenantEntity,
  VendorAdvanceApplicationEntity,
  VendorAdvanceEntity,
} from '@silky/database';
import { ApprovalModule } from '../approval/approval.module.js';
import { AccountingPeriodService } from './periods/accounting-period.service.js';
import { AdvanceService } from './ar-ap/advance.service.js';
import { AgingService } from './ar-ap/aging.service.js';
import { ApDebitNoteService } from './ar-ap/ap-debit-note.service.js';
import { ApInvoiceService } from './ar-ap/ap-invoice.service.js';
import { ArCreditNoteService } from './ar-ap/ar-credit-note.service.js';
import { ArInvoiceService } from './ar-ap/ar-invoice.service.js';
import { BankAccountService } from './bank/bank-account.service.js';
import { BankReconService } from './bank/bank-recon.service.js';
import { BankStatementService } from './bank/bank-statement.service.js';
import { FinanceArApController } from './ar-ap/finance-ar-ap.controller.js';
import { FinanceBankController } from './bank/finance-bank.controller.js';
import { FinanceGlController } from './gl/finance-gl.controller.js';
import { FinancePeriodsController } from './periods/finance-periods.controller.js';
import { FinanceService } from './finance.service.js';
import { GlCashFlowService } from './gl/gl-cash-flow.service.js';
import { GlCloseFxService } from './gl/gl-close-fx.service.js';
import { GlCoaService } from './gl/gl-coa.service.js';
import { GlDocumentPostingService } from './gl/gl-document-posting.service.js';
import { GlJournalService } from './gl/gl-journal.service.js';
import { GlService } from './gl/gl.service.js';

@Module({
  imports: [
    forwardRef(() => ApprovalModule),
    TypeOrmModule.forFeature([
      SalesInvoiceEntity,
      SalesPaymentEntity,
      SalesOrderEntity,
      SalesOrderLineEntity,
      SalesReturnEntity,
      SalesReturnLineEntity,
      SalesCreditNoteApplicationEntity,
      SalesCreditNoteEntity,
      SalesCreditNotePaymentEntity,
      PurchaseInvoiceEntity,
      PurchaseInvoiceLineEntity,
      PurchasePaymentEntity,
      PurchaseOrderEntity,
      PurchaseOrderLineEntity,
      PurchaseReturnEntity,
      PurchaseReturnLineEntity,
      PurchaseDebitNoteApplicationEntity,
      PurchaseDebitNoteEntity,
      PurchaseDebitNotePaymentEntity,
      CustomerAdvanceEntity,
      CustomerAdvanceApplicationEntity,
      VendorAdvanceEntity,
      VendorAdvanceApplicationEntity,
      GlAccountEntity,
      GlJournalEntity,
      GlJournalLineEntity,
      CashFlowAccountMappingEntity,
      TaxRateEntity,
      AccountingPeriodEntity,
      BankAccountEntity,
      BankStatementEntity,
      BankStatementLineEntity,
      TenantEntity,
    ]),
  ],
  controllers: [
    FinanceArApController,
    FinanceGlController,
    FinancePeriodsController,
    FinanceBankController,
  ],
  providers: [
    ArInvoiceService,
    ArCreditNoteService,
    ApInvoiceService,
    ApDebitNoteService,
    AdvanceService,
    AgingService,
    FinanceService,
    AccountingPeriodService,
    BankAccountService,
    BankStatementService,
    BankReconService,
    GlCoaService,
    GlJournalService,
    GlDocumentPostingService,
    GlCloseFxService,
    GlCashFlowService,
    GlService,
  ],
  exports: [FinanceService, GlService, AccountingPeriodService, BankReconService],
})
export class FinanceModule {}
