import { Injectable } from '@nestjs/common';
import type {
  ApplyCustomerAdvanceRequest,
  ApplyVendorAdvanceRequest,
  CreateCustomerAdvanceRequest,
  ApplyPurchaseDebitNoteRequest,
  ApplySalesCreditNoteRequest,
  CreatePurchaseDebitNoteRequest,
  CreatePurchaseInvoiceRequest,
  CreateSalesCreditNoteRequest,
  CreateSalesInvoiceRequest,
  CreateVendorAdvanceRequest,
  FinanceAgingQuery,
  ListCustomerAdvancesQuery,
  ListPurchaseDebitNotesQuery,
  ListPurchaseInvoicesQuery,
  ListSalesCreditNotesQuery,
  ListSalesInvoicesQuery,
  ListVendorAdvancesQuery,
  RecordPurchaseDebitNotePaymentRequest,
  RecordPurchasePaymentRequest,
  RecordSalesCreditNotePaymentRequest,
  RecordSalesPaymentRequest,
  UpdatePurchaseDebitNoteRequest,
  UpdatePurchaseInvoiceRequest,
  UpdateSalesCreditNoteRequest,
  UpdateSalesInvoiceRequest,
} from '@silky/contracts';
import { AdvanceService } from './ar-ap/advance.service.js';
import { AgingService } from './ar-ap/aging.service.js';
import { ApDebitNoteService } from './ar-ap/ap-debit-note.service.js';
import { ApInvoiceService } from './ar-ap/ap-invoice.service.js';
import { ArCreditNoteService } from './ar-ap/ar-credit-note.service.js';
import { ArInvoiceService } from './ar-ap/ar-invoice.service.js';
import { round4 } from './gl/gl-math.util.js';

@Injectable()
export class FinanceService {
  constructor(
    private readonly arInvoices: ArInvoiceService,
    private readonly arCreditNotes: ArCreditNoteService,
    private readonly apInvoices: ApInvoiceService,
    private readonly apDebitNotes: ApDebitNoteService,
    private readonly advances: AdvanceService,
    private readonly aging: AgingService,
  ) {}

  listSalesInvoices(
    tenantId: string,
    query: ListSalesInvoicesQuery = {},
  ): ReturnType<ArInvoiceService['listSalesInvoices']> {
    return this.arInvoices.listSalesInvoices(tenantId, query);
  }

  getSalesInvoice(tenantId: string, id: string): ReturnType<ArInvoiceService['getSalesInvoice']> {
    return this.arInvoices.getSalesInvoice(tenantId, id);
  }

  createSalesInvoice(
    tenantId: string,
    input: CreateSalesInvoiceRequest,
  ): ReturnType<ArInvoiceService['createSalesInvoice']> {
    return this.arInvoices.createSalesInvoice(tenantId, input);
  }

  updateSalesInvoice(
    tenantId: string,
    id: string,
    input: UpdateSalesInvoiceRequest,
  ): ReturnType<ArInvoiceService['updateSalesInvoice']> {
    return this.arInvoices.updateSalesInvoice(tenantId, id, input);
  }

  deleteSalesInvoice(
    tenantId: string,
    id: string,
  ): ReturnType<ArInvoiceService['deleteSalesInvoice']> {
    return this.arInvoices.deleteSalesInvoice(tenantId, id);
  }

  issueSalesInvoice(
    tenantId: string,
    id: string,
  ): ReturnType<ArInvoiceService['issueSalesInvoice']> {
    return this.arInvoices.issueSalesInvoice(tenantId, id);
  }

  submitSalesInvoice(
    tenantId: string,
    id: string,
  ): ReturnType<ArInvoiceService['submitSalesInvoice']> {
    return this.arInvoices.submitSalesInvoice(tenantId, id);
  }

  applyApprovedSalesInvoice(
    tenantId: string,
    id: string,
    manager: Parameters<ArInvoiceService['applyApprovedSalesInvoice']>[2],
  ): ReturnType<ArInvoiceService['applyApprovedSalesInvoice']> {
    return this.arInvoices.applyApprovedSalesInvoice(tenantId, id, manager);
  }

  revertSalesInvoiceApproval(
    tenantId: string,
    id: string,
    manager: Parameters<ArInvoiceService['revertSalesInvoiceApproval']>[2],
  ): ReturnType<ArInvoiceService['revertSalesInvoiceApproval']> {
    return this.arInvoices.revertSalesInvoiceApproval(tenantId, id, manager);
  }

  cancelSalesInvoice(
    tenantId: string,
    id: string,
  ): ReturnType<ArInvoiceService['cancelSalesInvoice']> {
    return this.arInvoices.cancelSalesInvoice(tenantId, id);
  }

  voidSalesInvoice(tenantId: string, id: string): ReturnType<ArInvoiceService['voidSalesInvoice']> {
    return this.arInvoices.voidSalesInvoice(tenantId, id);
  }

  recordSalesPayment(
    tenantId: string,
    id: string,
    input: RecordSalesPaymentRequest,
  ): ReturnType<ArInvoiceService['recordSalesPayment']> {
    return this.arInvoices.recordSalesPayment(tenantId, id, input);
  }

  reverseSalesPayment(
    tenantId: string,
    id: string,
    paymentId: string,
  ): ReturnType<ArInvoiceService['reverseSalesPayment']> {
    return this.arInvoices.reverseSalesPayment(tenantId, id, paymentId);
  }

  listSalesCreditNotes(
    tenantId: string,
    query: ListSalesCreditNotesQuery = {},
  ): ReturnType<ArCreditNoteService['listSalesCreditNotes']> {
    return this.arCreditNotes.listSalesCreditNotes(tenantId, query);
  }

  getSalesCreditNote(
    tenantId: string,
    id: string,
  ): ReturnType<ArCreditNoteService['getSalesCreditNote']> {
    return this.arCreditNotes.getSalesCreditNote(tenantId, id);
  }

  createSalesCreditNote(
    tenantId: string,
    input: CreateSalesCreditNoteRequest,
  ): ReturnType<ArCreditNoteService['createSalesCreditNote']> {
    return this.arCreditNotes.createSalesCreditNote(tenantId, input);
  }

  updateSalesCreditNote(
    tenantId: string,
    id: string,
    input: UpdateSalesCreditNoteRequest,
  ): ReturnType<ArCreditNoteService['updateSalesCreditNote']> {
    return this.arCreditNotes.updateSalesCreditNote(tenantId, id, input);
  }

  deleteSalesCreditNote(
    tenantId: string,
    id: string,
  ): ReturnType<ArCreditNoteService['deleteSalesCreditNote']> {
    return this.arCreditNotes.deleteSalesCreditNote(tenantId, id);
  }

  issueSalesCreditNote(
    tenantId: string,
    id: string,
  ): ReturnType<ArCreditNoteService['issueSalesCreditNote']> {
    return this.arCreditNotes.issueSalesCreditNote(tenantId, id);
  }

  submitSalesCreditNote(
    tenantId: string,
    id: string,
  ): ReturnType<ArCreditNoteService['submitSalesCreditNote']> {
    return this.arCreditNotes.submitSalesCreditNote(tenantId, id);
  }

  applyApprovedSalesCreditNote(
    tenantId: string,
    id: string,
    manager: Parameters<ArCreditNoteService['applyApprovedSalesCreditNote']>[2],
  ): ReturnType<ArCreditNoteService['applyApprovedSalesCreditNote']> {
    return this.arCreditNotes.applyApprovedSalesCreditNote(tenantId, id, manager);
  }

  revertSalesCreditNoteApproval(
    tenantId: string,
    id: string,
    manager: Parameters<ArCreditNoteService['revertSalesCreditNoteApproval']>[2],
  ): ReturnType<ArCreditNoteService['revertSalesCreditNoteApproval']> {
    return this.arCreditNotes.revertSalesCreditNoteApproval(tenantId, id, manager);
  }

  cancelSalesCreditNote(
    tenantId: string,
    id: string,
  ): ReturnType<ArCreditNoteService['cancelSalesCreditNote']> {
    return this.arCreditNotes.cancelSalesCreditNote(tenantId, id);
  }

  applySalesCreditNote(
    tenantId: string,
    id: string,
    input: ApplySalesCreditNoteRequest,
  ): ReturnType<ArCreditNoteService['applySalesCreditNote']> {
    return this.arCreditNotes.applySalesCreditNote(tenantId, id, input);
  }

  reverseSalesCreditNoteApplication(
    tenantId: string,
    id: string,
    applicationId: string,
  ): ReturnType<ArCreditNoteService['reverseSalesCreditNoteApplication']> {
    return this.arCreditNotes.reverseSalesCreditNoteApplication(tenantId, id, applicationId);
  }

  recordSalesCreditNotePayment(
    tenantId: string,
    id: string,
    input: RecordSalesCreditNotePaymentRequest,
  ): ReturnType<ArCreditNoteService['recordSalesCreditNotePayment']> {
    return this.arCreditNotes.recordSalesCreditNotePayment(tenantId, id, input);
  }

  listPurchaseInvoices(
    tenantId: string,
    query: ListPurchaseInvoicesQuery = {},
  ): ReturnType<ApInvoiceService['listPurchaseInvoices']> {
    return this.apInvoices.listPurchaseInvoices(tenantId, query);
  }

  getPurchaseInvoice(
    tenantId: string,
    id: string,
  ): ReturnType<ApInvoiceService['getPurchaseInvoice']> {
    return this.apInvoices.getPurchaseInvoice(tenantId, id);
  }

  smokeClearIssuedInvoiceLines(
    tenantId: string,
    id: string,
  ): ReturnType<ApInvoiceService['smokeClearIssuedInvoiceLines']> {
    return this.apInvoices.smokeClearIssuedInvoiceLines(tenantId, id);
  }

  createPurchaseInvoice(
    tenantId: string,
    input: CreatePurchaseInvoiceRequest,
  ): ReturnType<ApInvoiceService['createPurchaseInvoice']> {
    return this.apInvoices.createPurchaseInvoice(tenantId, input);
  }

  updatePurchaseInvoice(
    tenantId: string,
    id: string,
    input: UpdatePurchaseInvoiceRequest,
  ): ReturnType<ApInvoiceService['updatePurchaseInvoice']> {
    return this.apInvoices.updatePurchaseInvoice(tenantId, id, input);
  }

  deletePurchaseInvoice(
    tenantId: string,
    id: string,
  ): ReturnType<ApInvoiceService['deletePurchaseInvoice']> {
    return this.apInvoices.deletePurchaseInvoice(tenantId, id);
  }

  issuePurchaseInvoice(
    tenantId: string,
    id: string,
  ): ReturnType<ApInvoiceService['issuePurchaseInvoice']> {
    return this.apInvoices.issuePurchaseInvoice(tenantId, id);
  }

  submitPurchaseInvoice(
    tenantId: string,
    id: string,
  ): ReturnType<ApInvoiceService['submitPurchaseInvoice']> {
    return this.apInvoices.submitPurchaseInvoice(tenantId, id);
  }

  applyApprovedPurchaseInvoice(
    tenantId: string,
    id: string,
    manager: Parameters<ApInvoiceService['applyApprovedPurchaseInvoice']>[2],
  ): ReturnType<ApInvoiceService['applyApprovedPurchaseInvoice']> {
    return this.apInvoices.applyApprovedPurchaseInvoice(tenantId, id, manager);
  }

  revertPurchaseInvoiceApproval(
    tenantId: string,
    id: string,
    manager: Parameters<ApInvoiceService['revertPurchaseInvoiceApproval']>[2],
  ): ReturnType<ApInvoiceService['revertPurchaseInvoiceApproval']> {
    return this.apInvoices.revertPurchaseInvoiceApproval(tenantId, id, manager);
  }

  cancelPurchaseInvoice(
    tenantId: string,
    id: string,
  ): ReturnType<ApInvoiceService['cancelPurchaseInvoice']> {
    return this.apInvoices.cancelPurchaseInvoice(tenantId, id);
  }

  voidPurchaseInvoice(
    tenantId: string,
    id: string,
  ): ReturnType<ApInvoiceService['voidPurchaseInvoice']> {
    return this.apInvoices.voidPurchaseInvoice(tenantId, id);
  }

  recordPurchasePayment(
    tenantId: string,
    id: string,
    input: RecordPurchasePaymentRequest,
  ): ReturnType<ApInvoiceService['recordPurchasePayment']> {
    return this.apInvoices.recordPurchasePayment(tenantId, id, input);
  }

  reversePurchasePayment(
    tenantId: string,
    id: string,
    paymentId: string,
  ): ReturnType<ApInvoiceService['reversePurchasePayment']> {
    return this.apInvoices.reversePurchasePayment(tenantId, id, paymentId);
  }

  listPurchaseDebitNotes(
    tenantId: string,
    query: ListPurchaseDebitNotesQuery = {},
  ): ReturnType<ApDebitNoteService['listPurchaseDebitNotes']> {
    return this.apDebitNotes.listPurchaseDebitNotes(tenantId, query);
  }

  getPurchaseDebitNote(
    tenantId: string,
    id: string,
  ): ReturnType<ApDebitNoteService['getPurchaseDebitNote']> {
    return this.apDebitNotes.getPurchaseDebitNote(tenantId, id);
  }

  createPurchaseDebitNote(
    tenantId: string,
    input: CreatePurchaseDebitNoteRequest,
  ): ReturnType<ApDebitNoteService['createPurchaseDebitNote']> {
    return this.apDebitNotes.createPurchaseDebitNote(tenantId, input);
  }

  updatePurchaseDebitNote(
    tenantId: string,
    id: string,
    input: UpdatePurchaseDebitNoteRequest,
  ): ReturnType<ApDebitNoteService['updatePurchaseDebitNote']> {
    return this.apDebitNotes.updatePurchaseDebitNote(tenantId, id, input);
  }

  deletePurchaseDebitNote(
    tenantId: string,
    id: string,
  ): ReturnType<ApDebitNoteService['deletePurchaseDebitNote']> {
    return this.apDebitNotes.deletePurchaseDebitNote(tenantId, id);
  }

  issuePurchaseDebitNote(
    tenantId: string,
    id: string,
  ): ReturnType<ApDebitNoteService['issuePurchaseDebitNote']> {
    return this.apDebitNotes.issuePurchaseDebitNote(tenantId, id);
  }

  submitPurchaseDebitNote(
    tenantId: string,
    id: string,
  ): ReturnType<ApDebitNoteService['submitPurchaseDebitNote']> {
    return this.apDebitNotes.submitPurchaseDebitNote(tenantId, id);
  }

  applyApprovedPurchaseDebitNote(
    tenantId: string,
    id: string,
    manager: Parameters<ApDebitNoteService['applyApprovedPurchaseDebitNote']>[2],
  ): ReturnType<ApDebitNoteService['applyApprovedPurchaseDebitNote']> {
    return this.apDebitNotes.applyApprovedPurchaseDebitNote(tenantId, id, manager);
  }

  revertPurchaseDebitNoteApproval(
    tenantId: string,
    id: string,
    manager: Parameters<ApDebitNoteService['revertPurchaseDebitNoteApproval']>[2],
  ): ReturnType<ApDebitNoteService['revertPurchaseDebitNoteApproval']> {
    return this.apDebitNotes.revertPurchaseDebitNoteApproval(tenantId, id, manager);
  }

  cancelPurchaseDebitNote(
    tenantId: string,
    id: string,
  ): ReturnType<ApDebitNoteService['cancelPurchaseDebitNote']> {
    return this.apDebitNotes.cancelPurchaseDebitNote(tenantId, id);
  }

  applyPurchaseDebitNote(
    tenantId: string,
    id: string,
    input: ApplyPurchaseDebitNoteRequest,
  ): ReturnType<ApDebitNoteService['applyPurchaseDebitNote']> {
    return this.apDebitNotes.applyPurchaseDebitNote(tenantId, id, input);
  }

  reversePurchaseDebitNoteApplication(
    tenantId: string,
    id: string,
    applicationId: string,
  ): ReturnType<ApDebitNoteService['reversePurchaseDebitNoteApplication']> {
    return this.apDebitNotes.reversePurchaseDebitNoteApplication(tenantId, id, applicationId);
  }

  recordPurchaseDebitNotePayment(
    tenantId: string,
    id: string,
    input: RecordPurchaseDebitNotePaymentRequest,
  ): ReturnType<ApDebitNoteService['recordPurchaseDebitNotePayment']> {
    return this.apDebitNotes.recordPurchaseDebitNotePayment(tenantId, id, input);
  }

  async getCustomerOpenArNet(tenantId: string, customerId: string): Promise<number> {
    const [openAr, unappliedAdvances] = await Promise.all([
      this.aging.getCustomerOpenArNet(tenantId, customerId),
      this.advances.getCustomerUnappliedAdvanceNet(tenantId, customerId),
    ]);
    return round4(openAr - unappliedAdvances);
  }

  listCustomerAdvances(
    tenantId: string,
    query: ListCustomerAdvancesQuery = {},
  ): ReturnType<AdvanceService['listCustomerAdvances']> {
    return this.advances.listCustomerAdvances(tenantId, query);
  }

  getCustomerAdvance(
    tenantId: string,
    id: string,
  ): ReturnType<AdvanceService['getCustomerAdvance']> {
    return this.advances.getCustomerAdvance(tenantId, id);
  }

  createCustomerAdvance(
    tenantId: string,
    input: CreateCustomerAdvanceRequest,
  ): ReturnType<AdvanceService['createCustomerAdvance']> {
    return this.advances.createCustomerAdvance(tenantId, input);
  }

  applyCustomerAdvance(
    tenantId: string,
    id: string,
    input: ApplyCustomerAdvanceRequest,
  ): ReturnType<AdvanceService['applyCustomerAdvance']> {
    return this.advances.applyCustomerAdvance(tenantId, id, input);
  }

  reverseCustomerAdvanceApplication(
    tenantId: string,
    id: string,
    applicationId: string,
  ): ReturnType<AdvanceService['reverseCustomerAdvanceApplication']> {
    return this.advances.reverseCustomerAdvanceApplication(tenantId, id, applicationId);
  }

  cancelCustomerAdvance(
    tenantId: string,
    id: string,
  ): ReturnType<AdvanceService['cancelCustomerAdvance']> {
    return this.advances.cancelCustomerAdvance(tenantId, id);
  }

  listVendorAdvances(
    tenantId: string,
    query: ListVendorAdvancesQuery = {},
  ): ReturnType<AdvanceService['listVendorAdvances']> {
    return this.advances.listVendorAdvances(tenantId, query);
  }

  getVendorAdvance(tenantId: string, id: string): ReturnType<AdvanceService['getVendorAdvance']> {
    return this.advances.getVendorAdvance(tenantId, id);
  }

  createVendorAdvance(
    tenantId: string,
    input: CreateVendorAdvanceRequest,
  ): ReturnType<AdvanceService['createVendorAdvance']> {
    return this.advances.createVendorAdvance(tenantId, input);
  }

  applyVendorAdvance(
    tenantId: string,
    id: string,
    input: ApplyVendorAdvanceRequest,
  ): ReturnType<AdvanceService['applyVendorAdvance']> {
    return this.advances.applyVendorAdvance(tenantId, id, input);
  }

  reverseVendorAdvanceApplication(
    tenantId: string,
    id: string,
    applicationId: string,
  ): ReturnType<AdvanceService['reverseVendorAdvanceApplication']> {
    return this.advances.reverseVendorAdvanceApplication(tenantId, id, applicationId);
  }

  cancelVendorAdvance(
    tenantId: string,
    id: string,
  ): ReturnType<AdvanceService['cancelVendorAdvance']> {
    return this.advances.cancelVendorAdvance(tenantId, id);
  }

  getArAging(
    tenantId: string,
    query: FinanceAgingQuery = {},
  ): ReturnType<AgingService['getArAging']> {
    return this.aging.getArAging(tenantId, query);
  }

  getArAgingTotals(
    tenantId: string,
    query: FinanceAgingQuery = {},
  ): ReturnType<AgingService['getArAgingTotals']> {
    return this.aging.getArAgingTotals(tenantId, query);
  }

  getApAging(
    tenantId: string,
    query: FinanceAgingQuery = {},
  ): ReturnType<AgingService['getApAging']> {
    return this.aging.getApAging(tenantId, query);
  }

  getApAgingTotals(
    tenantId: string,
    query: FinanceAgingQuery = {},
  ): ReturnType<AgingService['getApAgingTotals']> {
    return this.aging.getApAgingTotals(tenantId, query);
  }
}
