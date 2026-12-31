import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import type {
  CashFlowAccountMappingDto,
  CashFlowMethod,
  CashFlowStatementDto,
  CreateCashFlowAccountMappingRequest,
  CreateGlAccountRequest,
  CreateGlJournalRequest,
  CreateTaxRateRequest,
  FxExposureDto,
  FxRevaluationRequest,
  GlAccountBalanceDto,
  GlAccountBalancesQuery,
  GlAccountDto,
  GlJournalDto,
  ListCashFlowAccountMappingsQuery,
  ListGlAccountsQuery,
  ListGlJournalsQuery,
  ListTaxRatesQuery,
  PageMeta,
  Paginated,
  ReverseGlJournalRequest,
  TaxRateDto,
  UpdateCashFlowAccountMappingRequest,
  UpdateGlAccountRequest,
  UpdateGlJournalRequest,
  UpdateTaxRateRequest,
  MonthEndPlCloseRequest,
  YearEndPlCloseRequest,
} from '@silky/contracts';
import type { GlAccountEntity, GlJournalEntity } from '@silky/database';
import { GlCashFlowService } from './gl-cash-flow.service.js';
import { GlCloseFxService } from './gl-close-fx.service.js';
import { GlCoaService } from './gl-coa.service.js';
import { GlDocumentPostingService } from './gl-document-posting.service.js';
import { GlJournalService } from './gl-journal.service.js';
import type { TaxSplit } from './gl-shared.js';

export type { TaxSplit } from './gl-shared.js';

@Injectable()
export class GlService {
  constructor(
    private readonly coa: GlCoaService,
    private readonly journals: GlJournalService,
    private readonly documentPosting: GlDocumentPostingService,
    private readonly cashFlow: GlCashFlowService,
    private readonly closeFx: GlCloseFxService,
  ) {}

  /** Inclusive totalAmount → tax + net (4dp). No rate → tax 0. */
  splitInclusiveTax(
    totalAmount: number,
    rate: number | null | undefined,
  ): {
    taxAmount: number;
    netAmount: number;
  } {
    return this.coa.splitInclusiveTax(totalAmount, rate);
  }

  resolveTaxSplit(
    tenantId: string,
    totalAmount: number,
    taxRateId: string | null | undefined,
    manager?: EntityManager,
  ): Promise<TaxSplit> {
    return this.coa.resolveTaxSplit(tenantId, totalAmount, taxRateId, manager);
  }

  ensureDefaultAccounts(tenantId: string, manager?: EntityManager): Promise<void> {
    return this.coa.ensureDefaultAccounts(tenantId, manager);
  }

  requireAccountByCode(
    tenantId: string,
    code: string,
    manager?: EntityManager,
  ): Promise<GlAccountEntity> {
    return this.coa.requireAccountByCode(tenantId, code, manager);
  }

  requireAccountById(
    tenantId: string,
    id: string,
    manager?: EntityManager,
  ): Promise<GlAccountEntity> {
    return this.coa.requireAccountById(tenantId, id, manager);
  }

  /** Seed default cash-flow mappings from former hardcoded code sets (idempotent). */
  ensureDefaultCashFlowMappings(tenantId: string, manager?: EntityManager): Promise<void> {
    return this.cashFlow.ensureDefaultCashFlowMappings(tenantId, manager);
  }

  listCashFlowAccountMappings(
    tenantId: string,
    query: ListCashFlowAccountMappingsQuery = {},
  ): Promise<Paginated<CashFlowAccountMappingDto>> {
    return this.cashFlow.listCashFlowAccountMappings(tenantId, query);
  }

  createCashFlowAccountMapping(
    tenantId: string,
    input: CreateCashFlowAccountMappingRequest,
  ): Promise<CashFlowAccountMappingDto> {
    return this.cashFlow.createCashFlowAccountMapping(tenantId, input);
  }

  updateCashFlowAccountMapping(
    tenantId: string,
    id: string,
    input: UpdateCashFlowAccountMappingRequest,
  ): Promise<CashFlowAccountMappingDto> {
    return this.cashFlow.updateCashFlowAccountMapping(tenantId, id, input);
  }

  deleteCashFlowAccountMapping(tenantId: string, id: string): Promise<void> {
    return this.cashFlow.deleteCashFlowAccountMapping(tenantId, id);
  }

  hasPostedJournal(
    tenantId: string,
    sourceType: string,
    sourceId: string,
    manager?: EntityManager,
  ): Promise<boolean> {
    return this.journals.hasPostedJournal(tenantId, sourceType, sourceId, manager);
  }

  assertCancelAllowed(
    tenantId: string,
    sourceType: string,
    sourceId: string,
    manager?: EntityManager,
  ): Promise<void> {
    return this.journals.assertCancelAllowed(tenantId, sourceType, sourceId, manager);
  }

  /**
   * Internal controlled reversal for a business document (invoice/AP bill).
   * Unlike the manual reverse endpoint, this is called from the document's
   * cancellation transaction after all subledger checks have passed.
   */
  reverseJournalForDocument(
    tenantId: string,
    sourceType: string,
    sourceId: string,
    manager: EntityManager,
  ): Promise<GlJournalEntity | null> {
    return this.journals.reverseJournalForDocument(tenantId, sourceType, sourceId, manager);
  }

  findDocumentJournalSnapshot(
    ...args: Parameters<GlJournalService['findDocumentJournalSnapshot']>
  ): ReturnType<GlJournalService['findDocumentJournalSnapshot']> {
    return this.journals.findDocumentJournalSnapshot(...args);
  }

  /**
   * Idempotent: skips when a POSTED journal already exists for sourceType+sourceId.
   */
  postBalancedJournal(
    tenantId: string,
    input: {
      sourceType: string;
      sourceId: string;
      memo: string;
      lines: Array<{
        accountId: string;
        debit?: number;
        credit?: number;
        foreignDebit?: number | null;
        foreignCredit?: number | null;
        exchangeRate?: number | null;
        memo?: string | null;
      }>;
      entryDate?: string;
    },
    manager: EntityManager,
  ): Promise<GlJournalEntity | null> {
    return this.journals.postBalancedJournal(tenantId, input, manager);
  }

  postSalesInvoiceIssue(
    ...args: Parameters<GlDocumentPostingService['postSalesInvoiceIssue']>
  ): ReturnType<GlDocumentPostingService['postSalesInvoiceIssue']> {
    return this.documentPosting.postSalesInvoiceIssue(...args);
  }

  postPurchaseInvoiceIssue(
    ...args: Parameters<GlDocumentPostingService['postPurchaseInvoiceIssue']>
  ): ReturnType<GlDocumentPostingService['postPurchaseInvoiceIssue']> {
    return this.documentPosting.postPurchaseInvoiceIssue(...args);
  }

  postSalesCreditNoteIssue(
    ...args: Parameters<GlDocumentPostingService['postSalesCreditNoteIssue']>
  ): ReturnType<GlDocumentPostingService['postSalesCreditNoteIssue']> {
    return this.documentPosting.postSalesCreditNoteIssue(...args);
  }

  postPurchaseDebitNoteIssue(
    ...args: Parameters<GlDocumentPostingService['postPurchaseDebitNoteIssue']>
  ): ReturnType<GlDocumentPostingService['postPurchaseDebitNoteIssue']> {
    return this.documentPosting.postPurchaseDebitNoteIssue(...args);
  }

  postSalesCreditNoteApply(
    ...args: Parameters<GlDocumentPostingService['postSalesCreditNoteApply']>
  ): ReturnType<GlDocumentPostingService['postSalesCreditNoteApply']> {
    return this.documentPosting.postSalesCreditNoteApply(...args);
  }

  postPurchaseDebitNoteApply(
    ...args: Parameters<GlDocumentPostingService['postPurchaseDebitNoteApply']>
  ): ReturnType<GlDocumentPostingService['postPurchaseDebitNoteApply']> {
    return this.documentPosting.postPurchaseDebitNoteApply(...args);
  }

  postArReceipt(
    ...args: Parameters<GlDocumentPostingService['postArReceipt']>
  ): ReturnType<GlDocumentPostingService['postArReceipt']> {
    return this.documentPosting.postArReceipt(...args);
  }

  /** Customer deposit: Dr bank|1001 / Cr 2203. */
  postCustomerAdvance(
    ...args: Parameters<GlDocumentPostingService['postCustomerAdvance']>
  ): ReturnType<GlDocumentPostingService['postCustomerAdvance']> {
    return this.documentPosting.postCustomerAdvance(...args);
  }

  /** Apply customer advance to SI: Dr 2203 / Cr 1122 (no bank). */
  postCustomerAdvanceApply(
    ...args: Parameters<GlDocumentPostingService['postCustomerAdvanceApply']>
  ): ReturnType<GlDocumentPostingService['postCustomerAdvanceApply']> {
    return this.documentPosting.postCustomerAdvanceApply(...args);
  }

  /** Vendor deposit: Dr 1123 / Cr bank|1001. */
  postVendorAdvance(
    ...args: Parameters<GlDocumentPostingService['postVendorAdvance']>
  ): ReturnType<GlDocumentPostingService['postVendorAdvance']> {
    return this.documentPosting.postVendorAdvance(...args);
  }

  /** Apply vendor advance to PI: Dr 2202 / Cr 1123 (no bank). */
  postVendorAdvanceApply(
    ...args: Parameters<GlDocumentPostingService['postVendorAdvanceApply']>
  ): ReturnType<GlDocumentPostingService['postVendorAdvanceApply']> {
    return this.documentPosting.postVendorAdvanceApply(...args);
  }

  postPayrollRunAccrual(
    ...args: Parameters<GlDocumentPostingService['postPayrollRunAccrual']>
  ): ReturnType<GlDocumentPostingService['postPayrollRunAccrual']> {
    return this.documentPosting.postPayrollRunAccrual(...args);
  }

  postPayrollRunPayout(
    ...args: Parameters<GlDocumentPostingService['postPayrollRunPayout']>
  ): ReturnType<GlDocumentPostingService['postPayrollRunPayout']> {
    return this.documentPosting.postPayrollRunPayout(...args);
  }

  postWorkOrderIssue(
    ...args: Parameters<GlDocumentPostingService['postWorkOrderIssue']>
  ): ReturnType<GlDocumentPostingService['postWorkOrderIssue']> {
    return this.documentPosting.postWorkOrderIssue(...args);
  }

  postWorkOrderUnissue(
    ...args: Parameters<GlDocumentPostingService['postWorkOrderUnissue']>
  ): ReturnType<GlDocumentPostingService['postWorkOrderUnissue']> {
    return this.documentPosting.postWorkOrderUnissue(...args);
  }

  /** Subcontract component issue into WIP: Dr 1403 / Cr 6401. */
  postSubcontractIssue(
    ...args: Parameters<GlDocumentPostingService['postSubcontractIssue']>
  ): ReturnType<GlDocumentPostingService['postSubcontractIssue']> {
    return this.documentPosting.postSubcontractIssue(...args);
  }

  /** Capitalize processing fee into WIP: Dr 1403 / Cr 6401 (nets with AP invoice). */
  postSubcontractFee(
    ...args: Parameters<GlDocumentPostingService['postSubcontractFee']>
  ): ReturnType<GlDocumentPostingService['postSubcontractFee']> {
    return this.documentPosting.postSubcontractFee(...args);
  }

  /** Transfer subcontract WIP into FG: Dr 1405 / Cr 1403. */
  postSubcontractComplete(
    ...args: Parameters<GlDocumentPostingService['postSubcontractComplete']>
  ): ReturnType<GlDocumentPostingService['postSubcontractComplete']> {
    return this.documentPosting.postSubcontractComplete(...args);
  }

  /** Reverse subcontract FG WIP transfer: Dr 1403 / Cr 1405. */
  postSubcontractUnreceive(
    ...args: Parameters<GlDocumentPostingService['postSubcontractUnreceive']>
  ): ReturnType<GlDocumentPostingService['postSubcontractUnreceive']> {
    return this.documentPosting.postSubcontractUnreceive(...args);
  }

  /** Reverse capitalized processing fee: Dr 6401 / Cr 1403. */
  postSubcontractFeeReverse(
    ...args: Parameters<GlDocumentPostingService['postSubcontractFeeReverse']>
  ): ReturnType<GlDocumentPostingService['postSubcontractFeeReverse']> {
    return this.documentPosting.postSubcontractFeeReverse(...args);
  }

  postWorkOrderComplete(
    ...args: Parameters<GlDocumentPostingService['postWorkOrderComplete']>
  ): ReturnType<GlDocumentPostingService['postWorkOrderComplete']> {
    return this.documentPosting.postWorkOrderComplete(...args);
  }

  /** Reverse FG WIP transfer on uncomplete: Dr 1403 / Cr 1405. */
  postWorkOrderUncomplete(
    ...args: Parameters<GlDocumentPostingService['postWorkOrderUncomplete']>
  ): ReturnType<GlDocumentPostingService['postWorkOrderUncomplete']> {
    return this.documentPosting.postWorkOrderUncomplete(...args);
  }

  postWorkOrderLabor(
    ...args: Parameters<GlDocumentPostingService['postWorkOrderLabor']>
  ): ReturnType<GlDocumentPostingService['postWorkOrderLabor']> {
    return this.documentPosting.postWorkOrderLabor(...args);
  }

  postWorkOrderLaborReverse(
    ...args: Parameters<GlDocumentPostingService['postWorkOrderLaborReverse']>
  ): ReturnType<GlDocumentPostingService['postWorkOrderLaborReverse']> {
    return this.documentPosting.postWorkOrderLaborReverse(...args);
  }

  postWorkOrderScrap(
    ...args: Parameters<GlDocumentPostingService['postWorkOrderScrap']>
  ): ReturnType<GlDocumentPostingService['postWorkOrderScrap']> {
    return this.documentPosting.postWorkOrderScrap(...args);
  }

  /** Reverse scrap WIP write-off: Dr 1403 / Cr 6401. */
  postWorkOrderScrapReverse(
    ...args: Parameters<GlDocumentPostingService['postWorkOrderScrapReverse']>
  ): ReturnType<GlDocumentPostingService['postWorkOrderScrapReverse']> {
    return this.documentPosting.postWorkOrderScrapReverse(...args);
  }

  postSubcontractUnissue(
    ...args: Parameters<GlDocumentPostingService['postSubcontractUnissue']>
  ): ReturnType<GlDocumentPostingService['postSubcontractUnissue']> {
    return this.documentPosting.postSubcontractUnissue(...args);
  }

  postSubcontractCancelWip(
    ...args: Parameters<GlDocumentPostingService['postSubcontractCancelWip']>
  ): ReturnType<GlDocumentPostingService['postSubcontractCancelWip']> {
    return this.documentPosting.postSubcontractCancelWip(...args);
  }

  postWorkOrderCancelWip(
    ...args: Parameters<GlDocumentPostingService['postWorkOrderCancelWip']>
  ): ReturnType<GlDocumentPostingService['postWorkOrderCancelWip']> {
    return this.documentPosting.postWorkOrderCancelWip(...args);
  }

  postSalesOrderShip(
    ...args: Parameters<GlDocumentPostingService['postSalesOrderShip']>
  ): ReturnType<GlDocumentPostingService['postSalesOrderShip']> {
    return this.documentPosting.postSalesOrderShip(...args);
  }

  postSalesOrderUnship(
    ...args: Parameters<GlDocumentPostingService['postSalesOrderUnship']>
  ): ReturnType<GlDocumentPostingService['postSalesOrderUnship']> {
    return this.documentPosting.postSalesOrderUnship(...args);
  }

  postApPayment(
    ...args: Parameters<GlDocumentPostingService['postApPayment']>
  ): ReturnType<GlDocumentPostingService['postApPayment']> {
    return this.documentPosting.postApPayment(...args);
  }

  postCreditNoteRefund(
    ...args: Parameters<GlDocumentPostingService['postCreditNoteRefund']>
  ): ReturnType<GlDocumentPostingService['postCreditNoteRefund']> {
    return this.documentPosting.postCreditNoteRefund(...args);
  }

  postDebitNoteSettlement(
    ...args: Parameters<GlDocumentPostingService['postDebitNoteSettlement']>
  ): ReturnType<GlDocumentPostingService['postDebitNoteSettlement']> {
    return this.documentPosting.postDebitNoteSettlement(...args);
  }

  listTaxRates(tenantId: string, query: ListTaxRatesQuery = {}): Promise<Paginated<TaxRateDto>> {
    return this.coa.listTaxRates(tenantId, query);
  }

  createTaxRate(tenantId: string, input: CreateTaxRateRequest): Promise<TaxRateDto> {
    return this.coa.createTaxRate(tenantId, input);
  }

  updateTaxRate(tenantId: string, id: string, input: UpdateTaxRateRequest): Promise<TaxRateDto> {
    return this.coa.updateTaxRate(tenantId, id, input);
  }

  deleteTaxRate(tenantId: string, id: string): Promise<void> {
    return this.coa.deleteTaxRate(tenantId, id);
  }

  listAccounts(
    tenantId: string,
    query: ListGlAccountsQuery = {},
  ): Promise<Paginated<GlAccountDto>> {
    return this.coa.listAccounts(tenantId, query);
  }

  createAccount(tenantId: string, input: CreateGlAccountRequest): Promise<GlAccountDto> {
    return this.coa.createAccount(tenantId, input);
  }

  updateAccount(
    tenantId: string,
    id: string,
    input: UpdateGlAccountRequest,
  ): Promise<GlAccountDto> {
    return this.coa.updateAccount(tenantId, id, input);
  }

  deleteAccount(tenantId: string, id: string): Promise<void> {
    return this.coa.deleteAccount(tenantId, id);
  }

  listJournals(
    tenantId: string,
    query: ListGlJournalsQuery = {},
  ): Promise<{ items: GlJournalDto[]; meta: PageMeta }> {
    return this.journals.listJournals(tenantId, query);
  }

  getJournal(tenantId: string, id: string): Promise<GlJournalDto> {
    return this.journals.getJournal(tenantId, id);
  }

  createJournal(tenantId: string, input: CreateGlJournalRequest): Promise<GlJournalDto> {
    return this.journals.createJournal(tenantId, input);
  }

  updateJournal(
    tenantId: string,
    id: string,
    input: UpdateGlJournalRequest,
  ): Promise<GlJournalDto> {
    return this.journals.updateJournal(tenantId, id, input);
  }

  deleteJournal(tenantId: string, id: string): Promise<void> {
    return this.journals.deleteJournal(tenantId, id);
  }

  /**
   * Manual journals must go through ApprovalRequest; posting happens on final approve.
   * Kept for API clarity (same pattern as SO confirm → mustSubmit).
   */
  postJournal(tenantId: string, id: string): Promise<GlJournalDto> {
    return this.journals.postJournal(tenantId, id);
  }

  submitJournal(tenantId: string, id: string): Promise<GlJournalDto> {
    return this.journals.submitJournal(tenantId, id);
  }

  applyApprovedGlJournal(tenantId: string, id: string, manager: EntityManager): Promise<void> {
    return this.journals.applyApprovedGlJournal(tenantId, id, manager);
  }

  revertGlJournalApproval(tenantId: string, id: string, manager: EntityManager): Promise<void> {
    return this.journals.revertGlJournalApproval(tenantId, id, manager);
  }

  reverseJournal(
    tenantId: string,
    id: string,
    input: ReverseGlJournalRequest = {},
  ): Promise<GlJournalDto> {
    return this.journals.reverseJournal(tenantId, id, input);
  }

  /**
   * Year-end: (1) zero REVENUE/EXPENSE into 3103 as of Dec 31 (skippable if
   * already month-closed); (2) transfer 3103 → 3104. Idempotent.
   */
  postYearEndPlClose(tenantId: string, input: YearEndPlCloseRequest): Promise<GlJournalDto> {
    return this.closeFx.postYearEndPlClose(tenantId, input);
  }

  /**
   * Month-end P/L close: zero REVENUE/EXPENSE into 3103 as of month end.
   * Idempotent on sourceType=month_end_pl_close + sourceId=YYYY-MM.
   * Does not soft-close the accounting period.
   */
  postMonthEndPlClose(tenantId: string, input: MonthEndPlCloseRequest): Promise<GlJournalDto> {
    return this.closeFx.postMonthEndPlClose(tenantId, input);
  }

  /**
   * Preview unrealized FX on open foreign AR/AP vs optional closing rates.
   */
  getFxExposure(
    tenantId: string,
    query: {
      asOf?: string;
      rates?: Array<{ currency: string; rate: number | string }>;
    } = {},
  ): Promise<FxExposureDto> {
    return this.closeFx.getFxExposure(tenantId, query);
  }

  /**
   * Month-end unrealized FX revaluation: adjust 1122/2202 vs 6603 to closing rates.
   * Idempotent per YYYY-MM via sourceId suffix when re-run.
   */
  postFxRevaluation(tenantId: string, input: FxRevaluationRequest): Promise<GlJournalDto> {
    return this.closeFx.postFxRevaluation(tenantId, input);
  }

  /**
   * Cash-flow lite: `direct` classifies POSTED 1001 lines by counterpart;
   * `indirect` builds operating from net income + WC Δ, investing/financing from non-operating cash counterparts.
   */
  getCashFlowStatement(
    tenantId: string,
    query: { from: string; to: string; method?: CashFlowMethod | string },
  ): Promise<CashFlowStatementDto> {
    return this.cashFlow.getCashFlowStatement(tenantId, query);
  }

  getAccountBalances(
    tenantId: string,
    query: GlAccountBalancesQuery = {},
    manager?: EntityManager,
  ): Promise<Paginated<GlAccountBalanceDto>> {
    return this.cashFlow.getAccountBalances(tenantId, query, manager);
  }
}
