import { Body, Controller, Delete, Get, Param, Post, Put, Query } from '@nestjs/common';
import type {
  PurchaseDebitNoteStatus,
  PurchaseInvoiceStatus,
  SalesCreditNoteStatus,
  SalesInvoiceStatus,
} from '@silky/common';
import type {
  ApiSuccess,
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
} from '@silky/contracts';
import { RequirePermissions } from '../../common/permissions.decorator.js';
import { RequestContext } from '../../common/request-context.js';
import { FinanceService } from './finance.service.js';

@Controller()
export class FinanceController {
  constructor(private readonly financeService: FinanceService) {}

  @Get('finance/ar-aging')
  @RequirePermissions('sales_invoice:read')
  async getArAging(
    @Query('asOf') asOf?: string,
  ): Promise<ApiSuccess<FinanceAgingSummaryDto>> {
    return {
      data: await this.financeService.getArAging(RequestContext.currentTenantId(), {
        asOf: asOf || undefined,
      }),
    };
  }

  @Get('finance/ap-aging')
  @RequirePermissions('purchase_invoice:read')
  async getApAging(
    @Query('asOf') asOf?: string,
  ): Promise<ApiSuccess<FinanceAgingSummaryDto>> {
    return {
      data: await this.financeService.getApAging(RequestContext.currentTenantId(), {
        asOf: asOf || undefined,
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
}
