import { Injectable } from '@nestjs/common';
import type {
  CreatePurchaseDebitNoteRequest,
  CreatePurchaseInvoiceRequest,
  CreateSalesCreditNoteRequest,
  CreateSalesInvoiceRequest,
  FinanceAgingQuery,
  ListPurchaseDebitNotesQuery,
  ListPurchaseInvoicesQuery,
  ListSalesCreditNotesQuery,
  ListSalesInvoicesQuery,
  RecordPurchaseDebitNotePaymentRequest,
  RecordPurchasePaymentRequest,
  RecordSalesCreditNotePaymentRequest,
  RecordSalesPaymentRequest,
  UpdatePurchaseDebitNoteRequest,
  UpdatePurchaseInvoiceRequest,
  UpdateSalesCreditNoteRequest,
  UpdateSalesInvoiceRequest,
} from '@silky/contracts';
import { AgingService } from './aging.service.js';
import { ApDocumentService } from './ap-document.service.js';
import { ArDocumentService } from './ar-document.service.js';

@Injectable()
export class FinanceService {
  constructor(
    private readonly arDocuments: ArDocumentService,
    private readonly apDocuments: ApDocumentService,
    private readonly aging: AgingService,
  ) {}

  listSalesInvoices(
    tenantId: string,
    query: ListSalesInvoicesQuery = {},
  ): ReturnType<ArDocumentService['listSalesInvoices']> {
    return this.arDocuments.listSalesInvoices(tenantId, query);
  }

  getSalesInvoice(
    tenantId: string,
    id: string,
  ): ReturnType<ArDocumentService['getSalesInvoice']> {
    return this.arDocuments.getSalesInvoice(tenantId, id);
  }

  createSalesInvoice(
    tenantId: string,
    input: CreateSalesInvoiceRequest,
  ): ReturnType<ArDocumentService['createSalesInvoice']> {
    return this.arDocuments.createSalesInvoice(tenantId, input);
  }

  updateSalesInvoice(
    tenantId: string,
    id: string,
    input: UpdateSalesInvoiceRequest,
  ): ReturnType<ArDocumentService['updateSalesInvoice']> {
    return this.arDocuments.updateSalesInvoice(tenantId, id, input);
  }

  deleteSalesInvoice(
    tenantId: string,
    id: string,
  ): ReturnType<ArDocumentService['deleteSalesInvoice']> {
    return this.arDocuments.deleteSalesInvoice(tenantId, id);
  }

  issueSalesInvoice(
    tenantId: string,
    id: string,
  ): ReturnType<ArDocumentService['issueSalesInvoice']> {
    return this.arDocuments.issueSalesInvoice(tenantId, id);
  }

  submitSalesInvoice(
    tenantId: string,
    id: string,
  ): ReturnType<ArDocumentService['submitSalesInvoice']> {
    return this.arDocuments.submitSalesInvoice(tenantId, id);
  }

  applyApprovedSalesInvoice(
    tenantId: string,
    id: string,
    manager: Parameters<ArDocumentService['applyApprovedSalesInvoice']>[2],
  ): ReturnType<ArDocumentService['applyApprovedSalesInvoice']> {
    return this.arDocuments.applyApprovedSalesInvoice(tenantId, id, manager);
  }

  revertSalesInvoiceApproval(
    tenantId: string,
    id: string,
    manager: Parameters<ArDocumentService['revertSalesInvoiceApproval']>[2],
  ): ReturnType<ArDocumentService['revertSalesInvoiceApproval']> {
    return this.arDocuments.revertSalesInvoiceApproval(tenantId, id, manager);
  }

  cancelSalesInvoice(
    tenantId: string,
    id: string,
  ): ReturnType<ArDocumentService['cancelSalesInvoice']> {
    return this.arDocuments.cancelSalesInvoice(tenantId, id);
  }

  voidSalesInvoice(
    tenantId: string,
    id: string,
  ): ReturnType<ArDocumentService['voidSalesInvoice']> {
    return this.arDocuments.voidSalesInvoice(tenantId, id);
  }

  recordSalesPayment(
    tenantId: string,
    id: string,
    input: RecordSalesPaymentRequest,
  ): ReturnType<ArDocumentService['recordSalesPayment']> {
    return this.arDocuments.recordSalesPayment(tenantId, id, input);
  }

  listSalesCreditNotes(
    tenantId: string,
    query: ListSalesCreditNotesQuery = {},
  ): ReturnType<ArDocumentService['listSalesCreditNotes']> {
    return this.arDocuments.listSalesCreditNotes(tenantId, query);
  }

  getSalesCreditNote(
    tenantId: string,
    id: string,
  ): ReturnType<ArDocumentService['getSalesCreditNote']> {
    return this.arDocuments.getSalesCreditNote(tenantId, id);
  }

  createSalesCreditNote(
    tenantId: string,
    input: CreateSalesCreditNoteRequest,
  ): ReturnType<ArDocumentService['createSalesCreditNote']> {
    return this.arDocuments.createSalesCreditNote(tenantId, input);
  }

  updateSalesCreditNote(
    tenantId: string,
    id: string,
    input: UpdateSalesCreditNoteRequest,
  ): ReturnType<ArDocumentService['updateSalesCreditNote']> {
    return this.arDocuments.updateSalesCreditNote(tenantId, id, input);
  }

  deleteSalesCreditNote(
    tenantId: string,
    id: string,
  ): ReturnType<ArDocumentService['deleteSalesCreditNote']> {
    return this.arDocuments.deleteSalesCreditNote(tenantId, id);
  }

  issueSalesCreditNote(
    tenantId: string,
    id: string,
  ): ReturnType<ArDocumentService['issueSalesCreditNote']> {
    return this.arDocuments.issueSalesCreditNote(tenantId, id);
  }

  submitSalesCreditNote(
    tenantId: string,
    id: string,
  ): ReturnType<ArDocumentService['submitSalesCreditNote']> {
    return this.arDocuments.submitSalesCreditNote(tenantId, id);
  }

  applyApprovedSalesCreditNote(
    tenantId: string,
    id: string,
    manager: Parameters<ArDocumentService['applyApprovedSalesCreditNote']>[2],
  ): ReturnType<ArDocumentService['applyApprovedSalesCreditNote']> {
    return this.arDocuments.applyApprovedSalesCreditNote(tenantId, id, manager);
  }

  revertSalesCreditNoteApproval(
    tenantId: string,
    id: string,
    manager: Parameters<ArDocumentService['revertSalesCreditNoteApproval']>[2],
  ): ReturnType<ArDocumentService['revertSalesCreditNoteApproval']> {
    return this.arDocuments.revertSalesCreditNoteApproval(tenantId, id, manager);
  }

  cancelSalesCreditNote(
    tenantId: string,
    id: string,
  ): ReturnType<ArDocumentService['cancelSalesCreditNote']> {
    return this.arDocuments.cancelSalesCreditNote(tenantId, id);
  }

  recordSalesCreditNotePayment(
    tenantId: string,
    id: string,
    input: RecordSalesCreditNotePaymentRequest,
  ): ReturnType<ArDocumentService['recordSalesCreditNotePayment']> {
    return this.arDocuments.recordSalesCreditNotePayment(tenantId, id, input);
  }

  listPurchaseInvoices(
    tenantId: string,
    query: ListPurchaseInvoicesQuery = {},
  ): ReturnType<ApDocumentService['listPurchaseInvoices']> {
    return this.apDocuments.listPurchaseInvoices(tenantId, query);
  }

  getPurchaseInvoice(
    tenantId: string,
    id: string,
  ): ReturnType<ApDocumentService['getPurchaseInvoice']> {
    return this.apDocuments.getPurchaseInvoice(tenantId, id);
  }

  createPurchaseInvoice(
    tenantId: string,
    input: CreatePurchaseInvoiceRequest,
  ): ReturnType<ApDocumentService['createPurchaseInvoice']> {
    return this.apDocuments.createPurchaseInvoice(tenantId, input);
  }

  updatePurchaseInvoice(
    tenantId: string,
    id: string,
    input: UpdatePurchaseInvoiceRequest,
  ): ReturnType<ApDocumentService['updatePurchaseInvoice']> {
    return this.apDocuments.updatePurchaseInvoice(tenantId, id, input);
  }

  deletePurchaseInvoice(
    tenantId: string,
    id: string,
  ): ReturnType<ApDocumentService['deletePurchaseInvoice']> {
    return this.apDocuments.deletePurchaseInvoice(tenantId, id);
  }

  issuePurchaseInvoice(
    tenantId: string,
    id: string,
  ): ReturnType<ApDocumentService['issuePurchaseInvoice']> {
    return this.apDocuments.issuePurchaseInvoice(tenantId, id);
  }

  submitPurchaseInvoice(
    tenantId: string,
    id: string,
  ): ReturnType<ApDocumentService['submitPurchaseInvoice']> {
    return this.apDocuments.submitPurchaseInvoice(tenantId, id);
  }

  applyApprovedPurchaseInvoice(
    tenantId: string,
    id: string,
    manager: Parameters<ApDocumentService['applyApprovedPurchaseInvoice']>[2],
  ): ReturnType<ApDocumentService['applyApprovedPurchaseInvoice']> {
    return this.apDocuments.applyApprovedPurchaseInvoice(tenantId, id, manager);
  }

  revertPurchaseInvoiceApproval(
    tenantId: string,
    id: string,
    manager: Parameters<ApDocumentService['revertPurchaseInvoiceApproval']>[2],
  ): ReturnType<ApDocumentService['revertPurchaseInvoiceApproval']> {
    return this.apDocuments.revertPurchaseInvoiceApproval(
      tenantId,
      id,
      manager,
    );
  }

  cancelPurchaseInvoice(
    tenantId: string,
    id: string,
  ): ReturnType<ApDocumentService['cancelPurchaseInvoice']> {
    return this.apDocuments.cancelPurchaseInvoice(tenantId, id);
  }

  voidPurchaseInvoice(
    tenantId: string,
    id: string,
  ): ReturnType<ApDocumentService['voidPurchaseInvoice']> {
    return this.apDocuments.voidPurchaseInvoice(tenantId, id);
  }

  recordPurchasePayment(
    tenantId: string,
    id: string,
    input: RecordPurchasePaymentRequest,
  ): ReturnType<ApDocumentService['recordPurchasePayment']> {
    return this.apDocuments.recordPurchasePayment(tenantId, id, input);
  }

  listPurchaseDebitNotes(
    tenantId: string,
    query: ListPurchaseDebitNotesQuery = {},
  ): ReturnType<ApDocumentService['listPurchaseDebitNotes']> {
    return this.apDocuments.listPurchaseDebitNotes(tenantId, query);
  }

  getPurchaseDebitNote(
    tenantId: string,
    id: string,
  ): ReturnType<ApDocumentService['getPurchaseDebitNote']> {
    return this.apDocuments.getPurchaseDebitNote(tenantId, id);
  }

  createPurchaseDebitNote(
    tenantId: string,
    input: CreatePurchaseDebitNoteRequest,
  ): ReturnType<ApDocumentService['createPurchaseDebitNote']> {
    return this.apDocuments.createPurchaseDebitNote(tenantId, input);
  }

  updatePurchaseDebitNote(
    tenantId: string,
    id: string,
    input: UpdatePurchaseDebitNoteRequest,
  ): ReturnType<ApDocumentService['updatePurchaseDebitNote']> {
    return this.apDocuments.updatePurchaseDebitNote(tenantId, id, input);
  }

  deletePurchaseDebitNote(
    tenantId: string,
    id: string,
  ): ReturnType<ApDocumentService['deletePurchaseDebitNote']> {
    return this.apDocuments.deletePurchaseDebitNote(tenantId, id);
  }

  issuePurchaseDebitNote(
    tenantId: string,
    id: string,
  ): ReturnType<ApDocumentService['issuePurchaseDebitNote']> {
    return this.apDocuments.issuePurchaseDebitNote(tenantId, id);
  }

  submitPurchaseDebitNote(
    tenantId: string,
    id: string,
  ): ReturnType<ApDocumentService['submitPurchaseDebitNote']> {
    return this.apDocuments.submitPurchaseDebitNote(tenantId, id);
  }

  applyApprovedPurchaseDebitNote(
    tenantId: string,
    id: string,
    manager: Parameters<ApDocumentService['applyApprovedPurchaseDebitNote']>[2],
  ): ReturnType<ApDocumentService['applyApprovedPurchaseDebitNote']> {
    return this.apDocuments.applyApprovedPurchaseDebitNote(
      tenantId,
      id,
      manager,
    );
  }

  revertPurchaseDebitNoteApproval(
    tenantId: string,
    id: string,
    manager: Parameters<ApDocumentService['revertPurchaseDebitNoteApproval']>[2],
  ): ReturnType<ApDocumentService['revertPurchaseDebitNoteApproval']> {
    return this.apDocuments.revertPurchaseDebitNoteApproval(
      tenantId,
      id,
      manager,
    );
  }

  cancelPurchaseDebitNote(
    tenantId: string,
    id: string,
  ): ReturnType<ApDocumentService['cancelPurchaseDebitNote']> {
    return this.apDocuments.cancelPurchaseDebitNote(tenantId, id);
  }

  recordPurchaseDebitNotePayment(
    tenantId: string,
    id: string,
    input: RecordPurchaseDebitNotePaymentRequest,
  ): ReturnType<ApDocumentService['recordPurchaseDebitNotePayment']> {
    return this.apDocuments.recordPurchaseDebitNotePayment(tenantId, id, input);
  }

  getCustomerOpenArNet(
    tenantId: string,
    customerId: string,
  ): ReturnType<AgingService['getCustomerOpenArNet']> {
    return this.aging.getCustomerOpenArNet(tenantId, customerId);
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
