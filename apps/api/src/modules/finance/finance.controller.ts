import { Body, Controller, Delete, Get, Param, Post, Put, Query } from '@nestjs/common';
import type { PurchaseInvoiceStatus, SalesInvoiceStatus } from '@silky/common';
import type {
  ApiSuccess,
  CreatePurchaseInvoiceRequest,
  CreateSalesInvoiceRequest,
  PageMeta,
  PurchaseInvoiceDto,
  RecordPurchasePaymentRequest,
  RecordSalesPaymentRequest,
  SalesInvoiceDto,
  UpdatePurchaseInvoiceRequest,
  UpdateSalesInvoiceRequest,
} from '@silky/contracts';
import { RequirePermissions } from '../../common/permissions.decorator.js';
import { RequestContext } from '../../common/request-context.js';
import { FinanceService } from './finance.service.js';

@Controller()
export class FinanceController {
  constructor(private readonly financeService: FinanceService) {}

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
}
