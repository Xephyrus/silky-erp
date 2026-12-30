import { Body, Controller, Delete, Get, Param, Post, Put, Query } from '@nestjs/common';
import type {
  CustomerAdvanceStatus,
  PurchaseDebitNoteStatus,
  PurchaseInvoiceStatus,
  SalesCreditNoteStatus,
  SalesInvoiceStatus,
  VendorAdvanceStatus,
} from '@silky/common';
import type {
  ApiSuccess,
  ApplyCustomerAdvanceRequest,
  ApplyPurchaseDebitNoteRequest,
  ApplySalesCreditNoteRequest,
  ApplyVendorAdvanceRequest,
  CreateCustomerAdvanceRequest,
  CreateVendorAdvanceRequest,
  CustomerAdvanceDto,
  CreatePurchaseDebitNoteRequest,
  CreatePurchaseInvoiceRequest,
  CreateSalesCreditNoteRequest,
  CreateSalesInvoiceRequest,
  FinanceAgingSummaryDto,
  PageMeta,
  PurchaseDebitNoteDto,
  PurchaseInvoiceDto,
  RecordPurchaseDebitNotePaymentRequest,
  RecordPurchasePaymentRequest,
  RecordSalesCreditNotePaymentRequest,
  RecordSalesPaymentRequest,
  SalesCreditNoteDto,
  SalesInvoiceDto,
  UpdatePurchaseDebitNoteRequest,
  UpdatePurchaseInvoiceRequest,
  UpdateSalesCreditNoteRequest,
  UpdateSalesInvoiceRequest,
  VendorAdvanceDto,
} from '@silky/contracts';
import { RequirePermissions } from '../../../common/permissions.decorator.js';
import { RequestContext } from '../../../common/request-context.js';
import { FinanceService } from '../finance.service.js';

@Controller()
export class FinanceArApController {
  constructor(private readonly financeService: FinanceService) {}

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
    const result = await this.financeService.listSalesInvoices(RequestContext.currentTenantId(), {
      page: page ? Number(page) : undefined,
      pageSize: pageSize ? Number(pageSize) : undefined,
      status: (status as SalesInvoiceStatus) || undefined,
      number: number || undefined,
      customerId: customerId || undefined,
      salesOrderId: salesOrderId || undefined,
      from: from || undefined,
      to: to || undefined,
    });
    return { data: result.items, meta: result.meta };
  }

  @Get('sales-invoices/:id')
  @RequirePermissions('sales_invoice:read')
  async getSalesInvoice(@Param('id') id: string): Promise<ApiSuccess<SalesInvoiceDto>> {
    return {
      data: await this.financeService.getSalesInvoice(RequestContext.currentTenantId(), id),
    };
  }

  @Post('sales-invoices')
  @RequirePermissions('sales_invoice:create')
  async createSalesInvoice(
    @Body() body: CreateSalesInvoiceRequest,
  ): Promise<ApiSuccess<SalesInvoiceDto>> {
    return {
      data: await this.financeService.createSalesInvoice(RequestContext.currentTenantId(), body),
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
      data: await this.financeService.issueSalesInvoice(RequestContext.currentTenantId(), id),
    };
  }

  @Post('sales-invoices/:id/submit')
  @RequirePermissions('sales_invoice:update')
  async submitSalesInvoice(@Param('id') id: string): Promise<ApiSuccess<SalesInvoiceDto>> {
    return {
      data: await this.financeService.submitSalesInvoice(RequestContext.currentTenantId(), id),
    };
  }

  @Post('sales-invoices/:id/cancel')
  @RequirePermissions('sales_invoice:update')
  async cancelSalesInvoice(@Param('id') id: string): Promise<ApiSuccess<SalesInvoiceDto>> {
    return {
      data: await this.financeService.cancelSalesInvoice(RequestContext.currentTenantId(), id),
    };
  }

  @Post('sales-invoices/:id/void')
  @RequirePermissions('sales_invoice:update')
  async voidSalesInvoice(@Param('id') id: string): Promise<ApiSuccess<SalesInvoiceDto>> {
    return {
      data: await this.financeService.voidSalesInvoice(RequestContext.currentTenantId(), id),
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

  @Post('sales-invoices/:id/payments/:paymentId/reverse')
  @RequirePermissions('sales_invoice:update')
  async reverseSalesPayment(
    @Param('id') id: string,
    @Param('paymentId') paymentId: string,
  ): Promise<ApiSuccess<SalesInvoiceDto>> {
    return {
      data: await this.financeService.reverseSalesPayment(
        RequestContext.currentTenantId(),
        id,
        paymentId,
      ),
    };
  }

  @Get('customer-advances')
  @RequirePermissions('customer_advance:read')
  async listCustomerAdvances(
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
    @Query('status') status?: string,
    @Query('number') number?: string,
    @Query('customerId') customerId?: string,
    @Query('salesOrderId') salesOrderId?: string,
  ): Promise<{ data: CustomerAdvanceDto[]; meta: PageMeta }> {
    const result = await this.financeService.listCustomerAdvances(
      RequestContext.currentTenantId(),
      {
        page: page ? Number(page) : undefined,
        pageSize: pageSize ? Number(pageSize) : undefined,
        status: (status as CustomerAdvanceStatus) || undefined,
        number: number || undefined,
        customerId: customerId || undefined,
        salesOrderId: salesOrderId || undefined,
      },
    );
    return { data: result.items, meta: result.meta };
  }

  @Get('customer-advances/:id')
  @RequirePermissions('customer_advance:read')
  async getCustomerAdvance(@Param('id') id: string): Promise<ApiSuccess<CustomerAdvanceDto>> {
    return {
      data: await this.financeService.getCustomerAdvance(RequestContext.currentTenantId(), id),
    };
  }

  @Post('customer-advances')
  @RequirePermissions('customer_advance:create')
  async createCustomerAdvance(
    @Body() body: CreateCustomerAdvanceRequest,
  ): Promise<ApiSuccess<CustomerAdvanceDto>> {
    return {
      data: await this.financeService.createCustomerAdvance(RequestContext.currentTenantId(), body),
    };
  }

  @Post('customer-advances/:id/apply')
  @RequirePermissions('customer_advance:update')
  async applyCustomerAdvance(
    @Param('id') id: string,
    @Body() body: ApplyCustomerAdvanceRequest,
  ): Promise<ApiSuccess<CustomerAdvanceDto>> {
    return {
      data: await this.financeService.applyCustomerAdvance(
        RequestContext.currentTenantId(),
        id,
        body,
      ),
    };
  }

  @Post('customer-advances/:id/applications/:applicationId/reverse')
  @RequirePermissions('customer_advance:update')
  async reverseCustomerAdvanceApplication(
    @Param('id') id: string,
    @Param('applicationId') applicationId: string,
  ): Promise<ApiSuccess<CustomerAdvanceDto>> {
    return {
      data: await this.financeService.reverseCustomerAdvanceApplication(
        RequestContext.currentTenantId(),
        id,
        applicationId,
      ),
    };
  }

  @Post('customer-advances/:id/cancel')
  @RequirePermissions('customer_advance:update')
  async cancelCustomerAdvance(@Param('id') id: string): Promise<ApiSuccess<CustomerAdvanceDto>> {
    return {
      data: await this.financeService.cancelCustomerAdvance(RequestContext.currentTenantId(), id),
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
  async getPurchaseInvoice(@Param('id') id: string): Promise<ApiSuccess<PurchaseInvoiceDto>> {
    return {
      data: await this.financeService.getPurchaseInvoice(RequestContext.currentTenantId(), id),
    };
  }

  /** Smoke-only on non-production with `SILKY_SMOKE_HOOKS=1`; otherwise 404. */
  @Post('purchase-invoices/:id/smoke-clear-lines')
  @RequirePermissions('purchase_invoice:update')
  async smokeClearIssuedInvoiceLines(
    @Param('id') id: string,
  ): Promise<ApiSuccess<{ cleared: number }>> {
    return {
      data: await this.financeService.smokeClearIssuedInvoiceLines(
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
      data: await this.financeService.createPurchaseInvoice(RequestContext.currentTenantId(), body),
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
  async deletePurchaseInvoice(@Param('id') id: string): Promise<ApiSuccess<{ ok: true }>> {
    await this.financeService.deletePurchaseInvoice(RequestContext.currentTenantId(), id);
    return { data: { ok: true } };
  }

  @Post('purchase-invoices/:id/issue')
  @RequirePermissions('purchase_invoice:update')
  async issuePurchaseInvoice(@Param('id') id: string): Promise<ApiSuccess<PurchaseInvoiceDto>> {
    return {
      data: await this.financeService.issuePurchaseInvoice(RequestContext.currentTenantId(), id),
    };
  }

  @Post('purchase-invoices/:id/submit')
  @RequirePermissions('purchase_invoice:update')
  async submitPurchaseInvoice(@Param('id') id: string): Promise<ApiSuccess<PurchaseInvoiceDto>> {
    return {
      data: await this.financeService.submitPurchaseInvoice(RequestContext.currentTenantId(), id),
    };
  }

  @Post('purchase-invoices/:id/cancel')
  @RequirePermissions('purchase_invoice:update')
  async cancelPurchaseInvoice(@Param('id') id: string): Promise<ApiSuccess<PurchaseInvoiceDto>> {
    return {
      data: await this.financeService.cancelPurchaseInvoice(RequestContext.currentTenantId(), id),
    };
  }

  @Post('purchase-invoices/:id/void')
  @RequirePermissions('purchase_invoice:update')
  async voidPurchaseInvoice(@Param('id') id: string): Promise<ApiSuccess<PurchaseInvoiceDto>> {
    return {
      data: await this.financeService.voidPurchaseInvoice(RequestContext.currentTenantId(), id),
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

  @Post('purchase-invoices/:id/payments/:paymentId/reverse')
  @RequirePermissions('purchase_invoice:update')
  async reversePurchasePayment(
    @Param('id') id: string,
    @Param('paymentId') paymentId: string,
  ): Promise<ApiSuccess<PurchaseInvoiceDto>> {
    return {
      data: await this.financeService.reversePurchasePayment(
        RequestContext.currentTenantId(),
        id,
        paymentId,
      ),
    };
  }

  @Get('vendor-advances')
  @RequirePermissions('vendor_advance:read')
  async listVendorAdvances(
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
    @Query('status') status?: string,
    @Query('number') number?: string,
    @Query('vendorId') vendorId?: string,
    @Query('purchaseOrderId') purchaseOrderId?: string,
  ): Promise<{ data: VendorAdvanceDto[]; meta: PageMeta }> {
    const result = await this.financeService.listVendorAdvances(RequestContext.currentTenantId(), {
      page: page ? Number(page) : undefined,
      pageSize: pageSize ? Number(pageSize) : undefined,
      status: (status as VendorAdvanceStatus) || undefined,
      number: number || undefined,
      vendorId: vendorId || undefined,
      purchaseOrderId: purchaseOrderId || undefined,
    });
    return { data: result.items, meta: result.meta };
  }

  @Get('vendor-advances/:id')
  @RequirePermissions('vendor_advance:read')
  async getVendorAdvance(@Param('id') id: string): Promise<ApiSuccess<VendorAdvanceDto>> {
    return {
      data: await this.financeService.getVendorAdvance(RequestContext.currentTenantId(), id),
    };
  }

  @Post('vendor-advances')
  @RequirePermissions('vendor_advance:create')
  async createVendorAdvance(
    @Body() body: CreateVendorAdvanceRequest,
  ): Promise<ApiSuccess<VendorAdvanceDto>> {
    return {
      data: await this.financeService.createVendorAdvance(RequestContext.currentTenantId(), body),
    };
  }

  @Post('vendor-advances/:id/apply')
  @RequirePermissions('vendor_advance:update')
  async applyVendorAdvance(
    @Param('id') id: string,
    @Body() body: ApplyVendorAdvanceRequest,
  ): Promise<ApiSuccess<VendorAdvanceDto>> {
    return {
      data: await this.financeService.applyVendorAdvance(
        RequestContext.currentTenantId(),
        id,
        body,
      ),
    };
  }

  @Post('vendor-advances/:id/applications/:applicationId/reverse')
  @RequirePermissions('vendor_advance:update')
  async reverseVendorAdvanceApplication(
    @Param('id') id: string,
    @Param('applicationId') applicationId: string,
  ): Promise<ApiSuccess<VendorAdvanceDto>> {
    return {
      data: await this.financeService.reverseVendorAdvanceApplication(
        RequestContext.currentTenantId(),
        id,
        applicationId,
      ),
    };
  }

  @Post('vendor-advances/:id/cancel')
  @RequirePermissions('vendor_advance:update')
  async cancelVendorAdvance(@Param('id') id: string): Promise<ApiSuccess<VendorAdvanceDto>> {
    return {
      data: await this.financeService.cancelVendorAdvance(RequestContext.currentTenantId(), id),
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
  async getSalesCreditNote(@Param('id') id: string): Promise<ApiSuccess<SalesCreditNoteDto>> {
    return {
      data: await this.financeService.getSalesCreditNote(RequestContext.currentTenantId(), id),
    };
  }

  @Post('sales-credit-notes')
  @RequirePermissions('sales_credit_note:create')
  async createSalesCreditNote(
    @Body() body: CreateSalesCreditNoteRequest,
  ): Promise<ApiSuccess<SalesCreditNoteDto>> {
    return {
      data: await this.financeService.createSalesCreditNote(RequestContext.currentTenantId(), body),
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
  async deleteSalesCreditNote(@Param('id') id: string): Promise<ApiSuccess<{ ok: true }>> {
    await this.financeService.deleteSalesCreditNote(RequestContext.currentTenantId(), id);
    return { data: { ok: true } };
  }

  @Post('sales-credit-notes/:id/issue')
  @RequirePermissions('sales_credit_note:update')
  async issueSalesCreditNote(@Param('id') id: string): Promise<ApiSuccess<SalesCreditNoteDto>> {
    return {
      data: await this.financeService.issueSalesCreditNote(RequestContext.currentTenantId(), id),
    };
  }

  @Post('sales-credit-notes/:id/submit')
  @RequirePermissions('sales_credit_note:update')
  async submitSalesCreditNote(@Param('id') id: string): Promise<ApiSuccess<SalesCreditNoteDto>> {
    return {
      data: await this.financeService.submitSalesCreditNote(RequestContext.currentTenantId(), id),
    };
  }

  @Post('sales-credit-notes/:id/cancel')
  @RequirePermissions('sales_credit_note:update')
  async cancelSalesCreditNote(@Param('id') id: string): Promise<ApiSuccess<SalesCreditNoteDto>> {
    return {
      data: await this.financeService.cancelSalesCreditNote(RequestContext.currentTenantId(), id),
    };
  }

  @Post('sales-credit-notes/:id/apply')
  @RequirePermissions('sales_credit_note:update')
  async applySalesCreditNote(
    @Param('id') id: string,
    @Body() body: ApplySalesCreditNoteRequest,
  ): Promise<ApiSuccess<SalesCreditNoteDto>> {
    return {
      data: await this.financeService.applySalesCreditNote(
        RequestContext.currentTenantId(),
        id,
        body,
      ),
    };
  }

  @Post('sales-credit-notes/:id/applications/:applicationId/reverse')
  @RequirePermissions('sales_credit_note:update')
  async reverseSalesCreditNoteApplication(
    @Param('id') id: string,
    @Param('applicationId') applicationId: string,
  ): Promise<ApiSuccess<SalesCreditNoteDto>> {
    return {
      data: await this.financeService.reverseSalesCreditNoteApplication(
        RequestContext.currentTenantId(),
        id,
        applicationId,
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
  async getPurchaseDebitNote(@Param('id') id: string): Promise<ApiSuccess<PurchaseDebitNoteDto>> {
    return {
      data: await this.financeService.getPurchaseDebitNote(RequestContext.currentTenantId(), id),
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
  async deletePurchaseDebitNote(@Param('id') id: string): Promise<ApiSuccess<{ ok: true }>> {
    await this.financeService.deletePurchaseDebitNote(RequestContext.currentTenantId(), id);
    return { data: { ok: true } };
  }

  @Post('purchase-debit-notes/:id/issue')
  @RequirePermissions('purchase_debit_note:update')
  async issuePurchaseDebitNote(@Param('id') id: string): Promise<ApiSuccess<PurchaseDebitNoteDto>> {
    return {
      data: await this.financeService.issuePurchaseDebitNote(RequestContext.currentTenantId(), id),
    };
  }

  @Post('purchase-debit-notes/:id/submit')
  @RequirePermissions('purchase_debit_note:update')
  async submitPurchaseDebitNote(
    @Param('id') id: string,
  ): Promise<ApiSuccess<PurchaseDebitNoteDto>> {
    return {
      data: await this.financeService.submitPurchaseDebitNote(RequestContext.currentTenantId(), id),
    };
  }

  @Post('purchase-debit-notes/:id/cancel')
  @RequirePermissions('purchase_debit_note:update')
  async cancelPurchaseDebitNote(
    @Param('id') id: string,
  ): Promise<ApiSuccess<PurchaseDebitNoteDto>> {
    return {
      data: await this.financeService.cancelPurchaseDebitNote(RequestContext.currentTenantId(), id),
    };
  }

  @Post('purchase-debit-notes/:id/apply')
  @RequirePermissions('purchase_debit_note:update')
  async applyPurchaseDebitNote(
    @Param('id') id: string,
    @Body() body: ApplyPurchaseDebitNoteRequest,
  ): Promise<ApiSuccess<PurchaseDebitNoteDto>> {
    return {
      data: await this.financeService.applyPurchaseDebitNote(
        RequestContext.currentTenantId(),
        id,
        body,
      ),
    };
  }

  @Post('purchase-debit-notes/:id/applications/:applicationId/reverse')
  @RequirePermissions('purchase_debit_note:update')
  async reversePurchaseDebitNoteApplication(
    @Param('id') id: string,
    @Param('applicationId') applicationId: string,
  ): Promise<ApiSuccess<PurchaseDebitNoteDto>> {
    return {
      data: await this.financeService.reversePurchaseDebitNoteApplication(
        RequestContext.currentTenantId(),
        id,
        applicationId,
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
}
