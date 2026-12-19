import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import type {
  AccountingPeriodStatus,
  GlJournalStatus,
  PurchaseDebitNoteStatus,
  PurchaseInvoiceStatus,
  SalesCreditNoteStatus,
  SalesInvoiceStatus,
} from '@silky/common';
import type {
  AccountingPeriodDto,
  ApiSuccess,
  BankAccountDto,
  BankReconCandidateDto,
  BankStatementDto,
  CashFlowAccountMappingDto,
  CashFlowStatementDto,
  CreateCashFlowAccountMappingRequest,
  FxExposureDto,
  FxRevaluationRequest,
  CreateBankAccountRequest,
  UpdateCashFlowAccountMappingRequest,
  CreateBankStatementRequest,
  CreateGlAccountRequest,
  ImportBankStatementRequest,
  CreateGlJournalRequest,
  CreatePurchaseDebitNoteRequest,
  CreatePurchaseInvoiceRequest,
  CreateSalesCreditNoteRequest,
  CreateSalesInvoiceRequest,
  CreateTaxRateRequest,
  EnsureAccountingPeriodsYearRequest,
  FinanceAgingSummaryDto,
  GlAccountBalanceDto,
  GlAccountDto,
  GlJournalDto,
  MatchBankStatementLineRequest,
  PageMeta,
  PurchaseDebitNoteDto,
  PurchaseInvoiceDto,
  RecordPurchaseDebitNotePaymentRequest,
  RecordPurchasePaymentRequest,
  RecordSalesCreditNotePaymentRequest,
  RecordSalesPaymentRequest,
  ReverseGlJournalRequest,
  SalesCreditNoteDto,
  SalesInvoiceDto,
  TaxRateDto,
  MonthEndPlCloseRequest,
  YearEndPlCloseRequest,
  UpdateBankAccountRequest,
  UpdateBankStatementRequest,
  UpdateGlAccountRequest,
  UpdateGlJournalRequest,
  UpdatePurchaseDebitNoteRequest,
  UpdatePurchaseInvoiceRequest,
  UpdateSalesCreditNoteRequest,
  UpdateSalesInvoiceRequest,
  UpdateTaxRateRequest,
} from '@silky/contracts';
import { RequirePermissions } from '../../common/permissions.decorator.js';
import { RequestContext } from '../../common/request-context.js';
import { AccountingPeriodService } from './accounting-period.service.js';
import { BankReconService } from './bank-recon.service.js';
import { FinanceService } from './finance.service.js';
import { GlService } from './gl.service.js';

@Controller()
export class FinanceController {
  constructor(
    private readonly financeService: FinanceService,
    private readonly glService: GlService,
    private readonly accountingPeriods: AccountingPeriodService,
    private readonly bankRecon: BankReconService,
  ) {}

  @Get('finance/ar-aging')
  @RequirePermissions('sales_invoice:read')
  async getArAging(
    @Query('asOf') asOf?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ): Promise<ApiSuccess<FinanceAgingSummaryDto>> {
    return {
      data: await this.financeService.getArAging(RequestContext.currentTenantId(), {
        asOf: asOf || undefined,
        page: page ? Number(page) : undefined,
        pageSize: pageSize ? Number(pageSize) : undefined,
      }),
    };
  }

  @Get('finance/ap-aging')
  @RequirePermissions('purchase_invoice:read')
  async getApAging(
    @Query('asOf') asOf?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ): Promise<ApiSuccess<FinanceAgingSummaryDto>> {
    return {
      data: await this.financeService.getApAging(RequestContext.currentTenantId(), {
        asOf: asOf || undefined,
        page: page ? Number(page) : undefined,
        pageSize: pageSize ? Number(pageSize) : undefined,
      }),
    };
  }

  @Get('sales-invoices')
  @RequirePermissions('sales_invoice:read')
  async listSalesInvoices(
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
    @Query('status') status?: string,
    @Query('number') number?: string,
    @Query('customerId') customerId?: string,
    @Query('salesOrderId') salesOrderId?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ): Promise<{ data: SalesInvoiceDto[]; meta: PageMeta }> {
    const result = await this.financeService.listSalesInvoices(
      RequestContext.currentTenantId(),
      {
        page: page ? Number(page) : undefined,
        pageSize: pageSize ? Number(pageSize) : undefined,
        status: (status as SalesInvoiceStatus) || undefined,
        number: number || undefined,
        customerId: customerId || undefined,
        salesOrderId: salesOrderId || undefined,
        from: from || undefined,
        to: to || undefined,
      },
    );
    return { data: result.items, meta: result.meta };
  }

  @Get('sales-invoices/:id')
  @RequirePermissions('sales_invoice:read')
  async getSalesInvoice(@Param('id') id: string): Promise<ApiSuccess<SalesInvoiceDto>> {
    return {
      data: await this.financeService.getSalesInvoice(
        RequestContext.currentTenantId(),
        id,
      ),
    };
  }

  @Post('sales-invoices')
  @RequirePermissions('sales_invoice:create')
  async createSalesInvoice(
    @Body() body: CreateSalesInvoiceRequest,
  ): Promise<ApiSuccess<SalesInvoiceDto>> {
    return {
      data: await this.financeService.createSalesInvoice(
        RequestContext.currentTenantId(),
        body,
      ),
    };
  }

  @Put('sales-invoices/:id')
  @RequirePermissions('sales_invoice:update')
  async updateSalesInvoice(
    @Param('id') id: string,
    @Body() body: UpdateSalesInvoiceRequest,
  ): Promise<ApiSuccess<SalesInvoiceDto>> {
    return {
      data: await this.financeService.updateSalesInvoice(
        RequestContext.currentTenantId(),
        id,
        body,
      ),
    };
  }

  @Delete('sales-invoices/:id')
  @RequirePermissions('sales_invoice:delete')
  async deleteSalesInvoice(@Param('id') id: string): Promise<ApiSuccess<{ ok: true }>> {
    await this.financeService.deleteSalesInvoice(RequestContext.currentTenantId(), id);
    return { data: { ok: true } };
  }

  @Post('sales-invoices/:id/issue')
  @RequirePermissions('sales_invoice:update')
  async issueSalesInvoice(@Param('id') id: string): Promise<ApiSuccess<SalesInvoiceDto>> {
    return {
      data: await this.financeService.issueSalesInvoice(
        RequestContext.currentTenantId(),
        id,
      ),
    };
  }

  @Post('sales-invoices/:id/submit')
  @RequirePermissions('sales_invoice:update')
  async submitSalesInvoice(
    @Param('id') id: string,
  ): Promise<ApiSuccess<SalesInvoiceDto>> {
    return {
      data: await this.financeService.submitSalesInvoice(
        RequestContext.currentTenantId(),
        id,
      ),
    };
  }

  @Post('sales-invoices/:id/cancel')
  @RequirePermissions('sales_invoice:update')
  async cancelSalesInvoice(@Param('id') id: string): Promise<ApiSuccess<SalesInvoiceDto>> {
    return {
      data: await this.financeService.cancelSalesInvoice(
        RequestContext.currentTenantId(),
        id,
      ),
    };
  }

  @Post('sales-invoices/:id/void')
  @RequirePermissions('sales_invoice:update')
  async voidSalesInvoice(@Param('id') id: string): Promise<ApiSuccess<SalesInvoiceDto>> {
    return {
      data: await this.financeService.voidSalesInvoice(
        RequestContext.currentTenantId(),
        id,
      ),
    };
  }

  @Post('sales-invoices/:id/payments')
  @RequirePermissions('sales_invoice:update')
  async recordSalesPayment(
    @Param('id') id: string,
    @Body() body: RecordSalesPaymentRequest,
  ): Promise<ApiSuccess<SalesInvoiceDto>> {
    return {
      data: await this.financeService.recordSalesPayment(
        RequestContext.currentTenantId(),
        id,
        body,
      ),
    };
  }

  @Get('purchase-invoices')
  @RequirePermissions('purchase_invoice:read')
  async listPurchaseInvoices(
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
    @Query('status') status?: string,
    @Query('number') number?: string,
    @Query('vendorId') vendorId?: string,
    @Query('purchaseOrderId') purchaseOrderId?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ): Promise<{ data: PurchaseInvoiceDto[]; meta: PageMeta }> {
    const result = await this.financeService.listPurchaseInvoices(
      RequestContext.currentTenantId(),
      {
        page: page ? Number(page) : undefined,
        pageSize: pageSize ? Number(pageSize) : undefined,
        status: (status as PurchaseInvoiceStatus) || undefined,
        number: number || undefined,
        vendorId: vendorId || undefined,
        purchaseOrderId: purchaseOrderId || undefined,
        from: from || undefined,
        to: to || undefined,
      },
    );
    return { data: result.items, meta: result.meta };
  }

  @Get('purchase-invoices/:id')
  @RequirePermissions('purchase_invoice:read')
  async getPurchaseInvoice(
    @Param('id') id: string,
  ): Promise<ApiSuccess<PurchaseInvoiceDto>> {
    return {
      data: await this.financeService.getPurchaseInvoice(
        RequestContext.currentTenantId(),
        id,
      ),
    };
  }

  @Post('purchase-invoices')
  @RequirePermissions('purchase_invoice:create')
  async createPurchaseInvoice(
    @Body() body: CreatePurchaseInvoiceRequest,
  ): Promise<ApiSuccess<PurchaseInvoiceDto>> {
    return {
      data: await this.financeService.createPurchaseInvoice(
        RequestContext.currentTenantId(),
        body,
      ),
    };
  }

  @Put('purchase-invoices/:id')
  @RequirePermissions('purchase_invoice:update')
  async updatePurchaseInvoice(
    @Param('id') id: string,
    @Body() body: UpdatePurchaseInvoiceRequest,
  ): Promise<ApiSuccess<PurchaseInvoiceDto>> {
    return {
      data: await this.financeService.updatePurchaseInvoice(
        RequestContext.currentTenantId(),
        id,
        body,
      ),
    };
  }

  @Delete('purchase-invoices/:id')
  @RequirePermissions('purchase_invoice:delete')
  async deletePurchaseInvoice(
    @Param('id') id: string,
  ): Promise<ApiSuccess<{ ok: true }>> {
    await this.financeService.deletePurchaseInvoice(
      RequestContext.currentTenantId(),
      id,
    );
    return { data: { ok: true } };
  }

  @Post('purchase-invoices/:id/issue')
  @RequirePermissions('purchase_invoice:update')
  async issuePurchaseInvoice(
    @Param('id') id: string,
  ): Promise<ApiSuccess<PurchaseInvoiceDto>> {
    return {
      data: await this.financeService.issuePurchaseInvoice(
        RequestContext.currentTenantId(),
        id,
      ),
    };
  }

  @Post('purchase-invoices/:id/submit')
  @RequirePermissions('purchase_invoice:update')
  async submitPurchaseInvoice(
    @Param('id') id: string,
  ): Promise<ApiSuccess<PurchaseInvoiceDto>> {
    return {
      data: await this.financeService.submitPurchaseInvoice(
        RequestContext.currentTenantId(),
        id,
      ),
    };
  }

  @Post('purchase-invoices/:id/cancel')
  @RequirePermissions('purchase_invoice:update')
  async cancelPurchaseInvoice(
    @Param('id') id: string,
  ): Promise<ApiSuccess<PurchaseInvoiceDto>> {
    return {
      data: await this.financeService.cancelPurchaseInvoice(
        RequestContext.currentTenantId(),
        id,
      ),
    };
  }

  @Post('purchase-invoices/:id/void')
  @RequirePermissions('purchase_invoice:update')
  async voidPurchaseInvoice(@Param('id') id: string): Promise<ApiSuccess<PurchaseInvoiceDto>> {
    return {
      data: await this.financeService.voidPurchaseInvoice(
        RequestContext.currentTenantId(),
        id,
      ),
    };
  }

  @Post('purchase-invoices/:id/payments')
  @RequirePermissions('purchase_invoice:update')
  async recordPurchasePayment(
    @Param('id') id: string,
    @Body() body: RecordPurchasePaymentRequest,
  ): Promise<ApiSuccess<PurchaseInvoiceDto>> {
    return {
      data: await this.financeService.recordPurchasePayment(
        RequestContext.currentTenantId(),
        id,
        body,
      ),
    };
  }

  @Get('sales-credit-notes')
  @RequirePermissions('sales_credit_note:read')
  async listSalesCreditNotes(
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
    @Query('status') status?: string,
    @Query('number') number?: string,
    @Query('customerId') customerId?: string,
    @Query('salesReturnId') salesReturnId?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ): Promise<{ data: SalesCreditNoteDto[]; meta: PageMeta }> {
    const result = await this.financeService.listSalesCreditNotes(
      RequestContext.currentTenantId(),
      {
        page: page ? Number(page) : undefined,
        pageSize: pageSize ? Number(pageSize) : undefined,
        status: (status as SalesCreditNoteStatus) || undefined,
        number: number || undefined,
        customerId: customerId || undefined,
        salesReturnId: salesReturnId || undefined,
        from: from || undefined,
        to: to || undefined,
      },
    );
    return { data: result.items, meta: result.meta };
  }

  @Get('sales-credit-notes/:id')
  @RequirePermissions('sales_credit_note:read')
  async getSalesCreditNote(
    @Param('id') id: string,
  ): Promise<ApiSuccess<SalesCreditNoteDto>> {
    return {
      data: await this.financeService.getSalesCreditNote(
        RequestContext.currentTenantId(),
        id,
      ),
    };
  }

  @Post('sales-credit-notes')
  @RequirePermissions('sales_credit_note:create')
  async createSalesCreditNote(
    @Body() body: CreateSalesCreditNoteRequest,
  ): Promise<ApiSuccess<SalesCreditNoteDto>> {
    return {
      data: await this.financeService.createSalesCreditNote(
        RequestContext.currentTenantId(),
        body,
      ),
    };
  }

  @Put('sales-credit-notes/:id')
  @RequirePermissions('sales_credit_note:update')
  async updateSalesCreditNote(
    @Param('id') id: string,
    @Body() body: UpdateSalesCreditNoteRequest,
  ): Promise<ApiSuccess<SalesCreditNoteDto>> {
    return {
      data: await this.financeService.updateSalesCreditNote(
        RequestContext.currentTenantId(),
        id,
        body,
      ),
    };
  }

  @Delete('sales-credit-notes/:id')
  @RequirePermissions('sales_credit_note:delete')
  async deleteSalesCreditNote(
    @Param('id') id: string,
  ): Promise<ApiSuccess<{ ok: true }>> {
    await this.financeService.deleteSalesCreditNote(
      RequestContext.currentTenantId(),
      id,
    );
    return { data: { ok: true } };
  }

  @Post('sales-credit-notes/:id/issue')
  @RequirePermissions('sales_credit_note:update')
  async issueSalesCreditNote(
    @Param('id') id: string,
  ): Promise<ApiSuccess<SalesCreditNoteDto>> {
    return {
      data: await this.financeService.issueSalesCreditNote(
        RequestContext.currentTenantId(),
        id,
      ),
    };
  }

  @Post('sales-credit-notes/:id/submit')
  @RequirePermissions('sales_credit_note:update')
  async submitSalesCreditNote(
    @Param('id') id: string,
  ): Promise<ApiSuccess<SalesCreditNoteDto>> {
    return {
      data: await this.financeService.submitSalesCreditNote(
        RequestContext.currentTenantId(),
        id,
      ),
    };
  }

  @Post('sales-credit-notes/:id/cancel')
  @RequirePermissions('sales_credit_note:update')
  async cancelSalesCreditNote(
    @Param('id') id: string,
  ): Promise<ApiSuccess<SalesCreditNoteDto>> {
    return {
      data: await this.financeService.cancelSalesCreditNote(
        RequestContext.currentTenantId(),
        id,
      ),
    };
  }

  @Post('sales-credit-notes/:id/payments')
  @RequirePermissions('sales_credit_note:update')
  async recordSalesCreditNotePayment(
    @Param('id') id: string,
    @Body() body: RecordSalesCreditNotePaymentRequest,
  ): Promise<ApiSuccess<SalesCreditNoteDto>> {
    return {
      data: await this.financeService.recordSalesCreditNotePayment(
        RequestContext.currentTenantId(),
        id,
        body,
      ),
    };
  }

  @Get('purchase-debit-notes')
  @RequirePermissions('purchase_debit_note:read')
  async listPurchaseDebitNotes(
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
    @Query('status') status?: string,
    @Query('number') number?: string,
    @Query('vendorId') vendorId?: string,
    @Query('purchaseReturnId') purchaseReturnId?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ): Promise<{ data: PurchaseDebitNoteDto[]; meta: PageMeta }> {
    const result = await this.financeService.listPurchaseDebitNotes(
      RequestContext.currentTenantId(),
      {
        page: page ? Number(page) : undefined,
        pageSize: pageSize ? Number(pageSize) : undefined,
        status: (status as PurchaseDebitNoteStatus) || undefined,
        number: number || undefined,
        vendorId: vendorId || undefined,
        purchaseReturnId: purchaseReturnId || undefined,
        from: from || undefined,
        to: to || undefined,
      },
    );
    return { data: result.items, meta: result.meta };
  }

  @Get('purchase-debit-notes/:id')
  @RequirePermissions('purchase_debit_note:read')
  async getPurchaseDebitNote(
    @Param('id') id: string,
  ): Promise<ApiSuccess<PurchaseDebitNoteDto>> {
    return {
      data: await this.financeService.getPurchaseDebitNote(
        RequestContext.currentTenantId(),
        id,
      ),
    };
  }

  @Post('purchase-debit-notes')
  @RequirePermissions('purchase_debit_note:create')
  async createPurchaseDebitNote(
    @Body() body: CreatePurchaseDebitNoteRequest,
  ): Promise<ApiSuccess<PurchaseDebitNoteDto>> {
    return {
      data: await this.financeService.createPurchaseDebitNote(
        RequestContext.currentTenantId(),
        body,
      ),
    };
  }

  @Put('purchase-debit-notes/:id')
  @RequirePermissions('purchase_debit_note:update')
  async updatePurchaseDebitNote(
    @Param('id') id: string,
    @Body() body: UpdatePurchaseDebitNoteRequest,
  ): Promise<ApiSuccess<PurchaseDebitNoteDto>> {
    return {
      data: await this.financeService.updatePurchaseDebitNote(
        RequestContext.currentTenantId(),
        id,
        body,
      ),
    };
  }

  @Delete('purchase-debit-notes/:id')
  @RequirePermissions('purchase_debit_note:delete')
  async deletePurchaseDebitNote(
    @Param('id') id: string,
  ): Promise<ApiSuccess<{ ok: true }>> {
    await this.financeService.deletePurchaseDebitNote(
      RequestContext.currentTenantId(),
      id,
    );
    return { data: { ok: true } };
  }

  @Post('purchase-debit-notes/:id/issue')
  @RequirePermissions('purchase_debit_note:update')
  async issuePurchaseDebitNote(
    @Param('id') id: string,
  ): Promise<ApiSuccess<PurchaseDebitNoteDto>> {
    return {
      data: await this.financeService.issuePurchaseDebitNote(
        RequestContext.currentTenantId(),
        id,
      ),
    };
  }

  @Post('purchase-debit-notes/:id/submit')
  @RequirePermissions('purchase_debit_note:update')
  async submitPurchaseDebitNote(
    @Param('id') id: string,
  ): Promise<ApiSuccess<PurchaseDebitNoteDto>> {
    return {
      data: await this.financeService.submitPurchaseDebitNote(
        RequestContext.currentTenantId(),
        id,
      ),
    };
  }

  @Post('purchase-debit-notes/:id/cancel')
  @RequirePermissions('purchase_debit_note:update')
  async cancelPurchaseDebitNote(
    @Param('id') id: string,
  ): Promise<ApiSuccess<PurchaseDebitNoteDto>> {
    return {
      data: await this.financeService.cancelPurchaseDebitNote(
        RequestContext.currentTenantId(),
        id,
      ),
    };
  }

  @Post('purchase-debit-notes/:id/payments')
  @RequirePermissions('purchase_debit_note:update')
  async recordPurchaseDebitNotePayment(
    @Param('id') id: string,
    @Body() body: RecordPurchaseDebitNotePaymentRequest,
  ): Promise<ApiSuccess<PurchaseDebitNoteDto>> {
    return {
      data: await this.financeService.recordPurchaseDebitNotePayment(
        RequestContext.currentTenantId(),
        id,
        body,
      ),
    };
  }

  @Get('tax-rates')
  @RequirePermissions('tax_rate:read')
  async listTaxRates(
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ): Promise<{ data: TaxRateDto[]; meta: PageMeta }> {
    const result = await this.glService.listTaxRates(
      RequestContext.currentTenantId(),
      {
        page: page ? Number(page) : undefined,
        pageSize: pageSize ? Number(pageSize) : undefined,
      },
    );
    return { data: result.items, meta: result.meta };
  }

  @Post('tax-rates')
  @RequirePermissions('tax_rate:create')
  async createTaxRate(
    @Body() body: CreateTaxRateRequest,
  ): Promise<ApiSuccess<TaxRateDto>> {
    return {
      data: await this.glService.createTaxRate(
        RequestContext.currentTenantId(),
        body,
      ),
    };
  }

  @Put('tax-rates/:id')
  @RequirePermissions('tax_rate:update')
  async updateTaxRate(
    @Param('id') id: string,
    @Body() body: UpdateTaxRateRequest,
  ): Promise<ApiSuccess<TaxRateDto>> {
    return {
      data: await this.glService.updateTaxRate(
        RequestContext.currentTenantId(),
        id,
        body,
      ),
    };
  }

  @Delete('tax-rates/:id')
  @RequirePermissions('tax_rate:delete')
  async deleteTaxRate(@Param('id') id: string): Promise<ApiSuccess<{ ok: true }>> {
    await this.glService.deleteTaxRate(RequestContext.currentTenantId(), id);
    return { data: { ok: true } };
  }

  @Get('gl/accounts')
  @RequirePermissions('gl_account:read')
  async listGlAccounts(
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ): Promise<{ data: GlAccountDto[]; meta: PageMeta }> {
    const result = await this.glService.listAccounts(
      RequestContext.currentTenantId(),
      {
        page: page ? Number(page) : undefined,
        pageSize: pageSize ? Number(pageSize) : undefined,
      },
    );
    return { data: result.items, meta: result.meta };
  }

  @Post('gl/accounts')
  @RequirePermissions('gl_account:create')
  async createGlAccount(
    @Body() body: CreateGlAccountRequest,
  ): Promise<ApiSuccess<GlAccountDto>> {
    return {
      data: await this.glService.createAccount(
        RequestContext.currentTenantId(),
        body,
      ),
    };
  }

  @Put('gl/accounts/:id')
  @RequirePermissions('gl_account:update')
  async updateGlAccount(
    @Param('id') id: string,
    @Body() body: UpdateGlAccountRequest,
  ): Promise<ApiSuccess<GlAccountDto>> {
    return {
      data: await this.glService.updateAccount(
        RequestContext.currentTenantId(),
        id,
        body,
      ),
    };
  }

  @Delete('gl/accounts/:id')
  @RequirePermissions('gl_account:delete')
  async deleteGlAccount(@Param('id') id: string): Promise<ApiSuccess<{ ok: true }>> {
    await this.glService.deleteAccount(RequestContext.currentTenantId(), id);
    return { data: { ok: true } };
  }

  @Get('gl/account-balances')
  @RequirePermissions('gl_account:read')
  async getGlAccountBalances(
    @Query('asOf') asOf?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ): Promise<{ data: GlAccountBalanceDto[]; meta: PageMeta }> {
    const result = await this.glService.getAccountBalances(
      RequestContext.currentTenantId(),
      {
        asOf: asOf || undefined,
        page: page ? Number(page) : undefined,
        pageSize: pageSize ? Number(pageSize) : undefined,
      },
    );
    return { data: result.items, meta: result.meta };
  }

  @Get('gl/journals')
  @RequirePermissions('gl_journal:read')
  async listGlJournals(
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
    @Query('status') status?: string,
    @Query('sourceType') sourceType?: string,
    @Query('sourceId') sourceId?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ): Promise<{ data: GlJournalDto[]; meta: PageMeta }> {
    const result = await this.glService.listJournals(
      RequestContext.currentTenantId(),
      {
        page: page ? Number(page) : undefined,
        pageSize: pageSize ? Number(pageSize) : undefined,
        status: (status as GlJournalStatus) || undefined,
        sourceType: sourceType || undefined,
        sourceId: sourceId || undefined,
        from: from || undefined,
        to: to || undefined,
      },
    );
    return { data: result.items, meta: result.meta };
  }

  @Get('gl/journals/:id')
  @RequirePermissions('gl_journal:read')
  async getGlJournal(@Param('id') id: string): Promise<ApiSuccess<GlJournalDto>> {
    return {
      data: await this.glService.getJournal(RequestContext.currentTenantId(), id),
    };
  }

  @Post('gl/journals')
  @RequirePermissions('gl_journal:create')
  async createGlJournal(
    @Body() body: CreateGlJournalRequest,
  ): Promise<ApiSuccess<GlJournalDto>> {
    return {
      data: await this.glService.createJournal(
        RequestContext.currentTenantId(),
        body,
      ),
    };
  }

  @Put('gl/journals/:id')
  @RequirePermissions('gl_journal:update')
  async updateGlJournal(
    @Param('id') id: string,
    @Body() body: UpdateGlJournalRequest,
  ): Promise<ApiSuccess<GlJournalDto>> {
    return {
      data: await this.glService.updateJournal(
        RequestContext.currentTenantId(),
        id,
        body,
      ),
    };
  }

  @Delete('gl/journals/:id')
  @RequirePermissions('gl_journal:delete')
  async deleteGlJournal(@Param('id') id: string): Promise<ApiSuccess<{ ok: true }>> {
    await this.glService.deleteJournal(RequestContext.currentTenantId(), id);
    return { data: { ok: true } };
  }

  @Post('gl/journals/:id/post')
  @RequirePermissions('gl_journal:update')
  async postGlJournal(@Param('id') id: string): Promise<ApiSuccess<GlJournalDto>> {
    return {
      data: await this.glService.postJournal(RequestContext.currentTenantId(), id),
    };
  }

  @Post('gl/journals/:id/submit')
  @RequirePermissions('gl_journal:update')
  async submitGlJournal(
    @Param('id') id: string,
  ): Promise<ApiSuccess<GlJournalDto>> {
    return {
      data: await this.glService.submitJournal(
        RequestContext.currentTenantId(),
        id,
      ),
    };
  }

  @Post('gl/journals/:id/reverse')
  @RequirePermissions('gl_journal:create')
  async reverseGlJournal(
    @Param('id') id: string,
    @Body() body: ReverseGlJournalRequest,
  ): Promise<ApiSuccess<GlJournalDto>> {
    return {
      data: await this.glService.reverseJournal(
        RequestContext.currentTenantId(),
        id,
        body ?? {},
      ),
    };
  }

  @Post('gl/year-end-close')
  @RequirePermissions('gl_journal:create')
  async yearEndPlClose(
    @Body() body: YearEndPlCloseRequest,
  ): Promise<ApiSuccess<GlJournalDto>> {
    return {
      data: await this.glService.postYearEndPlClose(
        RequestContext.currentTenantId(),
        body,
      ),
    };
  }

  @Post('gl/month-end-close')
  @RequirePermissions('gl_journal:create')
  async monthEndPlClose(
    @Body() body: MonthEndPlCloseRequest,
  ): Promise<ApiSuccess<GlJournalDto>> {
    return {
      data: await this.glService.postMonthEndPlClose(
        RequestContext.currentTenantId(),
        body,
      ),
    };
  }

  @Get('gl/fx-exposure')
  @RequirePermissions('gl_journal:read')
  async getFxExposure(
    @Query('asOf') asOf?: string,
    @Query('rates') ratesJson?: string,
  ): Promise<ApiSuccess<FxExposureDto>> {
    let rates: FxRevaluationRequest['rates'] | undefined;
    if (ratesJson?.trim()) {
      try {
        const parsed = JSON.parse(ratesJson) as unknown;
        if (!Array.isArray(parsed)) {
          throw new BadRequestException('finance.fxReval.ratesInvalid');
        }
        rates = parsed as FxRevaluationRequest['rates'];
      } catch (err) {
        if (err instanceof BadRequestException) throw err;
        throw new BadRequestException('finance.fxReval.ratesInvalid');
      }
    }
    return {
      data: await this.glService.getFxExposure(
        RequestContext.currentTenantId(),
        { asOf, rates },
      ),
    };
  }

  @Post('gl/fx-revaluation')
  @RequirePermissions('gl_journal:create')
  async postFxRevaluation(
    @Body() body: FxRevaluationRequest,
  ): Promise<ApiSuccess<GlJournalDto>> {
    return {
      data: await this.glService.postFxRevaluation(
        RequestContext.currentTenantId(),
        body,
      ),
    };
  }

  @Get('gl/cash-flow')
  @RequirePermissions('gl_journal:read')
  async getCashFlow(
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('method') method?: string,
  ): Promise<ApiSuccess<CashFlowStatementDto>> {
    if (!from || !to) {
      throw new BadRequestException('finance.cashFlow.fromAndToRequired');
    }
    return {
      data: await this.glService.getCashFlowStatement(
        RequestContext.currentTenantId(),
        { from, to, method },
      ),
    };
  }

  @Get('gl/cash-flow-mappings')
  @RequirePermissions('gl_journal:read')
  async listCashFlowMappings(
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ): Promise<{ data: CashFlowAccountMappingDto[]; meta: PageMeta }> {
    const result = await this.glService.listCashFlowAccountMappings(
      RequestContext.currentTenantId(),
      {
        page: page ? Number(page) : undefined,
        pageSize: pageSize ? Number(pageSize) : undefined,
      },
    );
    return { data: result.items, meta: result.meta };
  }

  @Post('gl/cash-flow-mappings')
  @RequirePermissions('gl_journal:create')
  async createCashFlowMapping(
    @Body() body: CreateCashFlowAccountMappingRequest,
  ): Promise<ApiSuccess<CashFlowAccountMappingDto>> {
    return {
      data: await this.glService.createCashFlowAccountMapping(
        RequestContext.currentTenantId(),
        body,
      ),
    };
  }

  @Put('gl/cash-flow-mappings/:id')
  @RequirePermissions('gl_journal:update')
  async updateCashFlowMapping(
    @Param('id') id: string,
    @Body() body: UpdateCashFlowAccountMappingRequest,
  ): Promise<ApiSuccess<CashFlowAccountMappingDto>> {
    return {
      data: await this.glService.updateCashFlowAccountMapping(
        RequestContext.currentTenantId(),
        id,
        body,
      ),
    };
  }

  @Delete('gl/cash-flow-mappings/:id')
  @RequirePermissions('gl_journal:delete')
  async deleteCashFlowMapping(
    @Param('id') id: string,
  ): Promise<ApiSuccess<{ id: string }>> {
    await this.glService.deleteCashFlowAccountMapping(
      RequestContext.currentTenantId(),
      id,
    );
    return { data: { id } };
  }

  @Get('accounting-periods')
  @RequirePermissions('accounting_period:read')
  async listAccountingPeriods(
    @Query('year') year?: string,
    @Query('status') status?: string,
  ): Promise<ApiSuccess<AccountingPeriodDto[]>> {
    return {
      data: await this.accountingPeriods.list(RequestContext.currentTenantId(), {
        year: year ? Number(year) : undefined,
        status: (status as AccountingPeriodStatus) || undefined,
      }),
    };
  }

  @Post('accounting-periods/ensure-year')
  @RequirePermissions('accounting_period:create')
  async ensureAccountingPeriodsYear(
    @Body() body: EnsureAccountingPeriodsYearRequest,
  ): Promise<ApiSuccess<AccountingPeriodDto[]>> {
    return {
      data: await this.accountingPeriods.ensureYear(
        RequestContext.currentTenantId(),
        body.year,
      ),
    };
  }

  @Post('accounting-periods/:id/close')
  @RequirePermissions('accounting_period:update')
  async closeAccountingPeriod(
    @Param('id') id: string,
  ): Promise<ApiSuccess<AccountingPeriodDto>> {
    return {
      data: await this.accountingPeriods.close(
        RequestContext.currentTenantId(),
        id,
      ),
    };
  }

  @Post('accounting-periods/:id/reopen')
  @RequirePermissions('accounting_period:update')
  async reopenAccountingPeriod(
    @Param('id') id: string,
  ): Promise<ApiSuccess<AccountingPeriodDto>> {
    return {
      data: await this.accountingPeriods.reopen(
        RequestContext.currentTenantId(),
        id,
      ),
    };
  }

  @Get('bank-accounts')
  @RequirePermissions('bank_account:read')
  async listBankAccounts(
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ): Promise<{ data: BankAccountDto[]; meta: PageMeta }> {
    const result = await this.bankRecon.listBankAccounts(
      RequestContext.currentTenantId(),
      {
        page: page ? Number(page) : undefined,
        pageSize: pageSize ? Number(pageSize) : undefined,
      },
    );
    return { data: result.items, meta: result.meta };
  }

  @Post('bank-accounts')
  @RequirePermissions('bank_account:create')
  async createBankAccount(
    @Body() body: CreateBankAccountRequest,
  ): Promise<ApiSuccess<BankAccountDto>> {
    return {
      data: await this.bankRecon.createBankAccount(
        RequestContext.currentTenantId(),
        body,
      ),
    };
  }

  @Put('bank-accounts/:id')
  @RequirePermissions('bank_account:update')
  async updateBankAccount(
    @Param('id') id: string,
    @Body() body: UpdateBankAccountRequest,
  ): Promise<ApiSuccess<BankAccountDto>> {
    return {
      data: await this.bankRecon.updateBankAccount(
        RequestContext.currentTenantId(),
        id,
        body,
      ),
    };
  }

  @Delete('bank-accounts/:id')
  @RequirePermissions('bank_account:delete')
  async deleteBankAccount(
    @Param('id') id: string,
  ): Promise<ApiSuccess<{ ok: true }>> {
    await this.bankRecon.deleteBankAccount(
      RequestContext.currentTenantId(),
      id,
    );
    return { data: { ok: true } };
  }

  @Get('bank-accounts/:id/recon-candidates')
  @RequirePermissions('bank_statement:read')
  async listBankReconCandidates(
    @Param('id') id: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ): Promise<ApiSuccess<BankReconCandidateDto[]>> {
    return {
      data: await this.bankRecon.listCandidates(
        RequestContext.currentTenantId(),
        id,
        { from: from || undefined, to: to || undefined },
      ),
    };
  }

  @Get('bank-statements')
  @RequirePermissions('bank_statement:read')
  async listBankStatements(
    @Query('bankAccountId') bankAccountId?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ): Promise<{ data: BankStatementDto[]; meta: PageMeta }> {
    const result = await this.bankRecon.listStatements(
      RequestContext.currentTenantId(),
      {
        bankAccountId: bankAccountId || undefined,
        page: page ? Number(page) : undefined,
        pageSize: pageSize ? Number(pageSize) : undefined,
      },
    );
    return { data: result.items, meta: result.meta };
  }

  @Get('bank-statements/:id')
  @RequirePermissions('bank_statement:read')
  async getBankStatement(
    @Param('id') id: string,
  ): Promise<ApiSuccess<BankStatementDto>> {
    return {
      data: await this.bankRecon.getStatement(
        RequestContext.currentTenantId(),
        id,
      ),
    };
  }

  @Post('bank-statements')
  @RequirePermissions('bank_statement:create')
  async createBankStatement(
    @Body() body: CreateBankStatementRequest,
  ): Promise<ApiSuccess<BankStatementDto>> {
    return {
      data: await this.bankRecon.createStatement(
        RequestContext.currentTenantId(),
        body,
      ),
    };
  }

  @Put('bank-statements/:id')
  @RequirePermissions('bank_statement:update')
  async updateBankStatement(
    @Param('id') id: string,
    @Body() body: UpdateBankStatementRequest,
  ): Promise<ApiSuccess<BankStatementDto>> {
    return {
      data: await this.bankRecon.updateStatement(
        RequestContext.currentTenantId(),
        id,
        body,
      ),
    };
  }

  @Delete('bank-statements/:id')
  @RequirePermissions('bank_statement:delete')
  async deleteBankStatement(
    @Param('id') id: string,
  ): Promise<ApiSuccess<{ ok: true }>> {
    await this.bankRecon.deleteStatement(
      RequestContext.currentTenantId(),
      id,
    );
    return { data: { ok: true } };
  }

  @Post('bank-statements/:id/import')
  @RequirePermissions('bank_statement:update')
  async importBankStatementLines(
    @Param('id') id: string,
    @Body() body: ImportBankStatementRequest,
  ): Promise<ApiSuccess<BankStatementDto>> {
    return {
      data: await this.bankRecon.importLines(
        RequestContext.currentTenantId(),
        id,
        body,
      ),
    };
  }

  @Post('bank-statements/:id/match')
  @RequirePermissions('bank_statement:update')
  async matchBankStatementLine(
    @Param('id') id: string,
    @Body() body: MatchBankStatementLineRequest,
  ): Promise<ApiSuccess<BankStatementDto>> {
    return {
      data: await this.bankRecon.matchLine(
        RequestContext.currentTenantId(),
        id,
        body,
      ),
    };
  }

  @Post('bank-statements/:id/unmatch')
  @RequirePermissions('bank_statement:update')
  async unmatchBankStatementLine(
    @Param('id') id: string,
    @Body() body: { lineId: string },
  ): Promise<ApiSuccess<BankStatementDto>> {
    return {
      data: await this.bankRecon.unmatchLine(
        RequestContext.currentTenantId(),
        id,
        body.lineId,
      ),
    };
  }

  @Post('bank-statements/:id/complete')
  @RequirePermissions('bank_statement:update')
  async completeBankStatement(
    @Param('id') id: string,
  ): Promise<ApiSuccess<BankStatementDto>> {
    return {
      data: await this.bankRecon.completeStatement(
        RequestContext.currentTenantId(),
        id,
      ),
    };
  }

  @Post('bank-statements/:id/reopen')
  @RequirePermissions('bank_statement:update')
  async reopenBankStatement(
    @Param('id') id: string,
  ): Promise<ApiSuccess<BankStatementDto>> {
    return {
      data: await this.bankRecon.reopenStatement(
        RequestContext.currentTenantId(),
        id,
      ),
    };
  }
}
