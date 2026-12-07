import fs from 'fs';

const src = fs
  .readFileSync('apps/api/src/modules/finance/finance.service.ts', 'utf8')
  .replace(/\r\n/g, '\n');

function extractBetween(startMarker, endMarker) {
  const start = src.indexOf(startMarker);
  const end = src.indexOf(endMarker, start);
  if (start < 0 || end < 0) {
    throw new Error(`markers not found: ${JSON.stringify(startMarker)} .. ${JSON.stringify(endMarker)}`);
  }
  return src.slice(start, end);
}

const arPublic = extractBetween(
  '  async listSalesInvoices(',
  '  async listPurchaseInvoices(',
);
const arCredit = extractBetween(
  '  async listSalesCreditNotes(',
  '  async listPurchaseDebitNotes(',
);
const apPublic = extractBetween(
  '  async listPurchaseInvoices(',
  '  async listSalesCreditNotes(',
);
const apDebit = extractBetween(
  '  async listPurchaseDebitNotes(',
  '  private assertSalesOrderBillable(',
);

const helpers = {
  assertSalesOrderBillable: extractBetween(
    '  private assertSalesOrderBillable(',
    '  private assertPurchaseOrderBillable(',
  ),
  assertPurchaseOrderBillable: extractBetween(
    '  private assertPurchaseOrderBillable(',
    '  private async assertNoOpenSalesInvoice(',
  ),
  assertNoOpenSalesInvoice: extractBetween(
    '  private async assertNoOpenSalesInvoice(',
    '  private async assertNoOpenPurchaseInvoice(',
  ),
  assertNoOpenPurchaseInvoice: extractBetween(
    '  private async assertNoOpenPurchaseInvoice(',
    '  private sumSalesShippedAmount(',
  ),
  sumSalesShippedAmount: extractBetween(
    '  private sumSalesShippedAmount(',
    '  private sumPurchaseReceivedAmount(',
  ),
  sumPurchaseReceivedAmount: extractBetween(
    '  private sumPurchaseReceivedAmount(',
    '  private assertSalesReturnCreditable(',
  ),
  assertSalesReturnCreditable: extractBetween(
    '  private assertSalesReturnCreditable(',
    '  private assertPurchaseReturnDebitable(',
  ),
  assertPurchaseReturnDebitable: extractBetween(
    '  private assertPurchaseReturnDebitable(',
    '  private sumSalesReturnReceivedAmount(',
  ),
  sumSalesReturnReceivedAmount: extractBetween(
    '  private sumSalesReturnReceivedAmount(',
    '  private sumPurchaseReturnReturnedAmount(',
  ),
  sumPurchaseReturnReturnedAmount: extractBetween(
    '  private sumPurchaseReturnReturnedAmount(',
    '  private applySalesInvoicePaidStatus(',
  ),
  applySalesInvoicePaidStatus: extractBetween(
    '  private applySalesInvoicePaidStatus(',
    '  private applyPurchaseInvoicePaidStatus(',
  ),
  applyPurchaseInvoicePaidStatus: extractBetween(
    '  private applyPurchaseInvoicePaidStatus(',
    '  private applySalesCreditNotePaidStatus(',
  ),
  applySalesCreditNotePaidStatus: extractBetween(
    '  private applySalesCreditNotePaidStatus(',
    '  private applyPurchaseDebitNotePaidStatus(',
  ),
  applyPurchaseDebitNotePaidStatus: extractBetween(
    '  private applyPurchaseDebitNotePaidStatus(',
    '  private normalizeNotes(',
  ),
  toSalesInvoiceDto: extractBetween(
    '  private async toSalesInvoiceDto(',
    '  private toSalesPaymentDto(',
  ),
  toSalesPaymentDto: extractBetween(
    '  private toSalesPaymentDto(',
    '  private async toPurchaseInvoiceDto(',
  ),
  toPurchaseInvoiceDto: extractBetween(
    '  private async toPurchaseInvoiceDto(',
    '  private toPurchasePaymentDto(',
  ),
  toPurchasePaymentDto: extractBetween(
    '  private toPurchasePaymentDto(',
    '  private async toSalesCreditNoteDto(',
  ),
  toSalesCreditNoteDto: extractBetween(
    '  private async toSalesCreditNoteDto(',
    '  private toSalesCreditNotePaymentDto(',
  ),
  toSalesCreditNotePaymentDto: extractBetween(
    '  private toSalesCreditNotePaymentDto(',
    '  private async toPurchaseDebitNoteDto(',
  ),
  toPurchaseDebitNoteDto: extractBetween(
    '  private async toPurchaseDebitNoteDto(',
    '  private toPurchaseDebitNotePaymentDto(',
  ),
  toPurchaseDebitNotePaymentDto: extractBetween(
    '  private toPurchaseDebitNotePaymentDto(',
    '  /**\n   * Net open AR',
  ),
};

const agingBlock = extractBetween('  /**\n   * Net open AR', '\n}\n');

function replaceNormalize(body) {
  return body.replace(/this\.normalizeNotes\(/g, 'normalizeNotes(');
}

const arBody = replaceNormalize(
  [
    arPublic,
    arCredit,
    helpers.assertSalesOrderBillable,
    helpers.assertNoOpenSalesInvoice,
    helpers.sumSalesShippedAmount,
    helpers.assertSalesReturnCreditable,
    helpers.sumSalesReturnReceivedAmount,
    helpers.applySalesInvoicePaidStatus,
    helpers.applySalesCreditNotePaidStatus,
    helpers.toSalesInvoiceDto,
    helpers.toSalesPaymentDto,
    helpers.toSalesCreditNoteDto,
    helpers.toSalesCreditNotePaymentDto,
  ].join(''),
);

const apBody = replaceNormalize(
  [
    apPublic,
    apDebit,
    helpers.assertPurchaseOrderBillable,
    helpers.assertNoOpenPurchaseInvoice,
    helpers.sumPurchaseReceivedAmount,
    helpers.assertPurchaseReturnDebitable,
    helpers.sumPurchaseReturnReturnedAmount,
    helpers.applyPurchaseInvoicePaidStatus,
    helpers.applyPurchaseDebitNotePaidStatus,
    helpers.toPurchaseInvoiceDto,
    helpers.toPurchasePaymentDto,
    helpers.toPurchaseDebitNoteDto,
    helpers.toPurchaseDebitNotePaymentDto,
  ].join(''),
);

const arService = `import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Not, Repository } from 'typeorm';
import {
  DEFAULT_PAGE_SIZE,
  MAX_PAGE_SIZE,
  SalesCreditNoteStatus,
  SalesInvoiceStatus,
  SalesOrderStatus,
  SalesReturnStatus,
} from '@silky/common';
import type {
  CreateSalesCreditNoteRequest,
  CreateSalesInvoiceRequest,
  ListSalesCreditNotesQuery,
  ListSalesInvoicesQuery,
  PageMeta,
  SalesCreditNoteDto,
  SalesCreditNotePaymentDto,
  SalesInvoiceDto,
  SalesPaymentDto,
  RecordSalesCreditNotePaymentRequest,
  RecordSalesPaymentRequest,
  UpdateSalesCreditNoteRequest,
  UpdateSalesInvoiceRequest,
} from '@silky/contracts';
import {
  SalesCreditNoteEntity,
  SalesCreditNotePaymentEntity,
  SalesInvoiceEntity,
  SalesOrderEntity,
  SalesOrderLineEntity,
  SalesPaymentEntity,
  SalesReturnEntity,
  SalesReturnLineEntity,
} from '@silky/database';
import { nextDocumentNumber } from '../../common/document-number.js';
import { findOneForUpdate } from '../../common/entity-lock.js';
import { normalizeNotes } from './finance-notes.util.js';
import { GlService } from './gl.service.js';

@Injectable()
export class ArDocumentService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly glService: GlService,
    @InjectRepository(SalesInvoiceEntity)
    private readonly salesInvoices: Repository<SalesInvoiceEntity>,
    @InjectRepository(SalesPaymentEntity)
    private readonly salesPayments: Repository<SalesPaymentEntity>,
    @InjectRepository(SalesOrderEntity)
    private readonly salesOrders: Repository<SalesOrderEntity>,
    @InjectRepository(SalesOrderLineEntity)
    private readonly salesOrderLines: Repository<SalesOrderLineEntity>,
    @InjectRepository(SalesReturnEntity)
    private readonly salesReturns: Repository<SalesReturnEntity>,
    @InjectRepository(SalesReturnLineEntity)
    private readonly salesReturnLines: Repository<SalesReturnLineEntity>,
    @InjectRepository(SalesCreditNoteEntity)
    private readonly salesCreditNotes: Repository<SalesCreditNoteEntity>,
    @InjectRepository(SalesCreditNotePaymentEntity)
    private readonly salesCreditNotePayments: Repository<SalesCreditNotePaymentEntity>,
  ) {}

${arBody}}
`;

const apService = `import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Not, Repository } from 'typeorm';
import {
  DEFAULT_PAGE_SIZE,
  MAX_PAGE_SIZE,
  PurchaseDebitNoteStatus,
  PurchaseInvoiceStatus,
  PurchaseOrderStatus,
  PurchaseReturnStatus,
} from '@silky/common';
import type {
  CreatePurchaseDebitNoteRequest,
  CreatePurchaseInvoiceRequest,
  ListPurchaseDebitNotesQuery,
  ListPurchaseInvoicesQuery,
  PageMeta,
  PurchaseDebitNoteDto,
  PurchaseDebitNotePaymentDto,
  PurchaseInvoiceDto,
  PurchasePaymentDto,
  RecordPurchaseDebitNotePaymentRequest,
  RecordPurchasePaymentRequest,
  UpdatePurchaseDebitNoteRequest,
  UpdatePurchaseInvoiceRequest,
} from '@silky/contracts';
import {
  PurchaseDebitNoteEntity,
  PurchaseDebitNotePaymentEntity,
  PurchaseInvoiceEntity,
  PurchaseOrderEntity,
  PurchaseOrderLineEntity,
  PurchasePaymentEntity,
  PurchaseReturnEntity,
  PurchaseReturnLineEntity,
} from '@silky/database';
import { nextDocumentNumber } from '../../common/document-number.js';
import { findOneForUpdate } from '../../common/entity-lock.js';
import { normalizeNotes } from './finance-notes.util.js';
import { GlService } from './gl.service.js';

@Injectable()
export class ApDocumentService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly glService: GlService,
    @InjectRepository(PurchaseInvoiceEntity)
    private readonly purchaseInvoices: Repository<PurchaseInvoiceEntity>,
    @InjectRepository(PurchasePaymentEntity)
    private readonly purchasePayments: Repository<PurchasePaymentEntity>,
    @InjectRepository(PurchaseOrderEntity)
    private readonly purchaseOrders: Repository<PurchaseOrderEntity>,
    @InjectRepository(PurchaseOrderLineEntity)
    private readonly purchaseOrderLines: Repository<PurchaseOrderLineEntity>,
    @InjectRepository(PurchaseReturnEntity)
    private readonly purchaseReturns: Repository<PurchaseReturnEntity>,
    @InjectRepository(PurchaseReturnLineEntity)
    private readonly purchaseReturnLines: Repository<PurchaseReturnLineEntity>,
    @InjectRepository(PurchaseDebitNoteEntity)
    private readonly purchaseDebitNotes: Repository<PurchaseDebitNoteEntity>,
    @InjectRepository(PurchaseDebitNotePaymentEntity)
    private readonly purchaseDebitNotePayments: Repository<PurchaseDebitNotePaymentEntity>,
  ) {}

${apBody}}
`;

const agingService = `import {
  BadRequestException,
  Injectable,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import {
  PurchaseDebitNoteStatus,
  PurchaseInvoiceStatus,
  SalesCreditNoteStatus,
  SalesInvoiceStatus,
} from '@silky/common';
import type {
  FinanceAgingBucket,
  FinanceAgingDocType,
  FinanceAgingLineDto,
  FinanceAgingQuery,
  FinanceAgingSummaryDto,
} from '@silky/contracts';
import {
  PurchaseDebitNoteEntity,
  PurchaseInvoiceEntity,
  SalesCreditNoteEntity,
  SalesInvoiceEntity,
} from '@silky/database';

@Injectable()
export class AgingService {
  constructor(
    @InjectRepository(SalesInvoiceEntity)
    private readonly salesInvoices: Repository<SalesInvoiceEntity>,
    @InjectRepository(SalesCreditNoteEntity)
    private readonly salesCreditNotes: Repository<SalesCreditNoteEntity>,
    @InjectRepository(PurchaseInvoiceEntity)
    private readonly purchaseInvoices: Repository<PurchaseInvoiceEntity>,
    @InjectRepository(PurchaseDebitNoteEntity)
    private readonly purchaseDebitNotes: Repository<PurchaseDebitNoteEntity>,
  ) {}

${agingBlock}}
`;

const facade = `import { Injectable } from '@nestjs/common';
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

  listSalesInvoices(tenantId: string, query: ListSalesInvoicesQuery = {}) {
    return this.arDocuments.listSalesInvoices(tenantId, query);
  }

  getSalesInvoice(tenantId: string, id: string) {
    return this.arDocuments.getSalesInvoice(tenantId, id);
  }

  createSalesInvoice(tenantId: string, input: CreateSalesInvoiceRequest) {
    return this.arDocuments.createSalesInvoice(tenantId, input);
  }

  updateSalesInvoice(
    tenantId: string,
    id: string,
    input: UpdateSalesInvoiceRequest,
  ) {
    return this.arDocuments.updateSalesInvoice(tenantId, id, input);
  }

  deleteSalesInvoice(tenantId: string, id: string) {
    return this.arDocuments.deleteSalesInvoice(tenantId, id);
  }

  issueSalesInvoice(tenantId: string, id: string) {
    return this.arDocuments.issueSalesInvoice(tenantId, id);
  }

  cancelSalesInvoice(tenantId: string, id: string) {
    return this.arDocuments.cancelSalesInvoice(tenantId, id);
  }

  recordSalesPayment(
    tenantId: string,
    id: string,
    input: RecordSalesPaymentRequest,
  ) {
    return this.arDocuments.recordSalesPayment(tenantId, id, input);
  }

  listSalesCreditNotes(tenantId: string, query: ListSalesCreditNotesQuery = {}) {
    return this.arDocuments.listSalesCreditNotes(tenantId, query);
  }

  getSalesCreditNote(tenantId: string, id: string) {
    return this.arDocuments.getSalesCreditNote(tenantId, id);
  }

  createSalesCreditNote(tenantId: string, input: CreateSalesCreditNoteRequest) {
    return this.arDocuments.createSalesCreditNote(tenantId, input);
  }

  updateSalesCreditNote(
    tenantId: string,
    id: string,
    input: UpdateSalesCreditNoteRequest,
  ) {
    return this.arDocuments.updateSalesCreditNote(tenantId, id, input);
  }

  deleteSalesCreditNote(tenantId: string, id: string) {
    return this.arDocuments.deleteSalesCreditNote(tenantId, id);
  }

  issueSalesCreditNote(tenantId: string, id: string) {
    return this.arDocuments.issueSalesCreditNote(tenantId, id);
  }

  cancelSalesCreditNote(tenantId: string, id: string) {
    return this.arDocuments.cancelSalesCreditNote(tenantId, id);
  }

  recordSalesCreditNotePayment(
    tenantId: string,
    id: string,
    input: RecordSalesCreditNotePaymentRequest,
  ) {
    return this.arDocuments.recordSalesCreditNotePayment(tenantId, id, input);
  }

  listPurchaseInvoices(tenantId: string, query: ListPurchaseInvoicesQuery = {}) {
    return this.apDocuments.listPurchaseInvoices(tenantId, query);
  }

  getPurchaseInvoice(tenantId: string, id: string) {
    return this.apDocuments.getPurchaseInvoice(tenantId, id);
  }

  createPurchaseInvoice(tenantId: string, input: CreatePurchaseInvoiceRequest) {
    return this.apDocuments.createPurchaseInvoice(tenantId, input);
  }

  updatePurchaseInvoice(
    tenantId: string,
    id: string,
    input: UpdatePurchaseInvoiceRequest,
  ) {
    return this.apDocuments.updatePurchaseInvoice(tenantId, id, input);
  }

  deletePurchaseInvoice(tenantId: string, id: string) {
    return this.apDocuments.deletePurchaseInvoice(tenantId, id);
  }

  issuePurchaseInvoice(tenantId: string, id: string) {
    return this.apDocuments.issuePurchaseInvoice(tenantId, id);
  }

  cancelPurchaseInvoice(tenantId: string, id: string) {
    return this.apDocuments.cancelPurchaseInvoice(tenantId, id);
  }

  recordPurchasePayment(
    tenantId: string,
    id: string,
    input: RecordPurchasePaymentRequest,
  ) {
    return this.apDocuments.recordPurchasePayment(tenantId, id, input);
  }

  listPurchaseDebitNotes(
    tenantId: string,
    query: ListPurchaseDebitNotesQuery = {},
  ) {
    return this.apDocuments.listPurchaseDebitNotes(tenantId, query);
  }

  getPurchaseDebitNote(tenantId: string, id: string) {
    return this.apDocuments.getPurchaseDebitNote(tenantId, id);
  }

  createPurchaseDebitNote(
    tenantId: string,
    input: CreatePurchaseDebitNoteRequest,
  ) {
    return this.apDocuments.createPurchaseDebitNote(tenantId, input);
  }

  updatePurchaseDebitNote(
    tenantId: string,
    id: string,
    input: UpdatePurchaseDebitNoteRequest,
  ) {
    return this.apDocuments.updatePurchaseDebitNote(tenantId, id, input);
  }

  deletePurchaseDebitNote(tenantId: string, id: string) {
    return this.apDocuments.deletePurchaseDebitNote(tenantId, id);
  }

  issuePurchaseDebitNote(tenantId: string, id: string) {
    return this.apDocuments.issuePurchaseDebitNote(tenantId, id);
  }

  cancelPurchaseDebitNote(tenantId: string, id: string) {
    return this.apDocuments.cancelPurchaseDebitNote(tenantId, id);
  }

  recordPurchaseDebitNotePayment(
    tenantId: string,
    id: string,
    input: RecordPurchaseDebitNotePaymentRequest,
  ) {
    return this.apDocuments.recordPurchaseDebitNotePayment(tenantId, id, input);
  }

  getCustomerOpenArNet(tenantId: string, customerId: string) {
    return this.aging.getCustomerOpenArNet(tenantId, customerId);
  }

  getArAging(tenantId: string, query: FinanceAgingQuery = {}) {
    return this.aging.getArAging(tenantId, query);
  }

  getApAging(tenantId: string, query: FinanceAgingQuery = {}) {
    return this.aging.getApAging(tenantId, query);
  }
}
`;

fs.writeFileSync('apps/api/src/modules/finance/ar-document.service.ts', arService);
fs.writeFileSync('apps/api/src/modules/finance/ap-document.service.ts', apService);
fs.writeFileSync('apps/api/src/modules/finance/aging.service.ts', agingService);
fs.writeFileSync('apps/api/src/modules/finance/finance.service.ts', facade);

console.log('wrote', {
  arLines: arService.split('\n').length,
  apLines: apService.split('\n').length,
  agingLines: agingService.split('\n').length,
  facadeLines: facade.split('\n').length,
});
