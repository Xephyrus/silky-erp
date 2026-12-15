import { Body, Controller, Delete, Get, Param, Post, Put, Query } from '@nestjs/common';
import type {
  SalesOrderStatus,
  SalesQuoteStatus,
  SalesReturnStatus,
} from '@silky/common';
import type {
  ApiSuccess,
  ConfirmSalesOrderRequest,
  ConvertSalesQuoteResult,
  SubmitSalesOrderRequest,
  CreateCustomerRequest,
  CreateSalesOrderPurchaseRequest,
  CreateSalesOrderRequest,
  CreateSalesQuoteRequest,
  CustomerDto,
  PageMeta,
  PriceListDto,
  PurchaseOrderDto,
  ResolveSalesPriceDto,
  ResolveSalesPriceRequest,
  SalesOrderDto,
  SalesOrderPurchaseShortageDto,
  SalesQuoteDto,
  SalesReturnDto,
  ShipSalesOrderRequest,
  UnshipSalesOrderRequest,
  UpdateCustomerRequest,
  UpdateSalesOrderRequest,
  UpdateSalesQuoteRequest,
} from '@silky/contracts';
import { RequirePermissions } from '../../common/permissions.decorator.js';
import { RequestContext } from '../../common/request-context.js';
import {
  CreatePriceListDto,
  UpdatePriceListDto,
} from './dto/price-list.dto.js';
import {
  ConfirmSalesReturnDto,
  CreateSalesReturnDto,
  ReceiveSalesReturnDto,
  UpdateSalesReturnDto,
} from './dto/sales-return.dto.js';
import { SalesService } from './sales.service.js';

@Controller()
export class SalesController {
  constructor(private readonly salesService: SalesService) {}

  @Get('customers')
  @RequirePermissions('customer:read')
  async listCustomers(
    @Query('deletedOnly') deletedOnly?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ): Promise<{ data: CustomerDto[]; meta: PageMeta }> {
    const result = await this.salesService.listCustomers(
      RequestContext.currentTenantId(),
      {
        deletedOnly: deletedOnly === 'true' || deletedOnly === '1',
        page: page ? Number(page) : undefined,
        pageSize: pageSize ? Number(pageSize) : undefined,
      },
    );
    return { data: result.items, meta: result.meta };
  }

  @Get('customers/:id')
  @RequirePermissions('customer:read')
  async getCustomer(@Param('id') id: string): Promise<ApiSuccess<CustomerDto>> {
    return {
      data: await this.salesService.getCustomer(RequestContext.currentTenantId(), id),
    };
  }

  @Post('customers')
  @RequirePermissions('customer:create')
  async createCustomer(
    @Body() body: CreateCustomerRequest,
  ): Promise<ApiSuccess<CustomerDto>> {
    return {
      data: await this.salesService.createCustomer(RequestContext.currentTenantId(), body),
    };
  }

  @Put('customers/:id')
  @RequirePermissions('customer:update')
  async updateCustomer(
    @Param('id') id: string,
    @Body() body: UpdateCustomerRequest,
  ): Promise<ApiSuccess<CustomerDto>> {
    return {
      data: await this.salesService.updateCustomer(
        RequestContext.currentTenantId(),
        id,
        body,
      ),
    };
  }

  @Delete('customers/:id')
  @RequirePermissions('customer:delete')
  async deleteCustomer(@Param('id') id: string): Promise<ApiSuccess<{ ok: true }>> {
    await this.salesService.deleteCustomer(RequestContext.currentTenantId(), id);
    return { data: { ok: true } };
  }

  @Post('customers/:id/restore')
  @RequirePermissions('customer:update')
  async restoreCustomer(@Param('id') id: string): Promise<ApiSuccess<CustomerDto>> {
    return {
      data: await this.salesService.restoreCustomer(
        RequestContext.currentTenantId(),
        id,
      ),
    };
  }

  @Get('price-lists')
  @RequirePermissions('customer:read')
  async listPriceLists(
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ): Promise<{ data: PriceListDto[]; meta: PageMeta }> {
    const result = await this.salesService.listPriceLists(
      RequestContext.currentTenantId(),
      {
        page: page ? Number(page) : undefined,
        pageSize: pageSize ? Number(pageSize) : undefined,
      },
    );
    return { data: result.items, meta: result.meta };
  }

  @Get('price-lists/:id')
  @RequirePermissions('customer:read')
  async getPriceList(@Param('id') id: string): Promise<ApiSuccess<PriceListDto>> {
    return {
      data: await this.salesService.getPriceList(
        RequestContext.currentTenantId(),
        id,
      ),
    };
  }

  @Post('price-lists')
  @RequirePermissions('customer:create')
  async createPriceList(
    @Body() body: CreatePriceListDto,
  ): Promise<ApiSuccess<PriceListDto>> {
    return {
      data: await this.salesService.createPriceList(
        RequestContext.currentTenantId(),
        body,
      ),
    };
  }

  @Put('price-lists/:id')
  @RequirePermissions('customer:update')
  async updatePriceList(
    @Param('id') id: string,
    @Body() body: UpdatePriceListDto,
  ): Promise<ApiSuccess<PriceListDto>> {
    return {
      data: await this.salesService.updatePriceList(
        RequestContext.currentTenantId(),
        id,
        body,
      ),
    };
  }

  @Delete('price-lists/:id')
  @RequirePermissions('customer:delete')
  async deletePriceList(@Param('id') id: string): Promise<ApiSuccess<{ ok: true }>> {
    await this.salesService.deletePriceList(RequestContext.currentTenantId(), id);
    return { data: { ok: true } };
  }

  @Post('sales-prices/resolve')
  @RequirePermissions('sales_order:read')
  async resolveSalesPrice(
    @Body() body: ResolveSalesPriceRequest,
  ): Promise<ApiSuccess<ResolveSalesPriceDto>> {
    return {
      data: await this.salesService.resolveSalesPrice(
        RequestContext.currentTenantId(),
        body,
      ),
    };
  }

  @Get('sales-orders')
  @RequirePermissions('sales_order:read')
  async listSalesOrders(
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
    @Query('status') status?: string,
    @Query('number') number?: string,
    @Query('customerId') customerId?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ): Promise<{ data: SalesOrderDto[]; meta: PageMeta }> {
    const result = await this.salesService.listSalesOrders(
      RequestContext.currentTenantId(),
      {
        page: page ? Number(page) : undefined,
        pageSize: pageSize ? Number(pageSize) : undefined,
        status: (status as SalesOrderStatus) || undefined,
        number: number || undefined,
        customerId: customerId || undefined,
        from: from || undefined,
        to: to || undefined,
      },
    );
    return { data: result.items, meta: result.meta };
  }

  @Get('sales-orders/:id')
  @RequirePermissions('sales_order:read')
  async getSalesOrder(@Param('id') id: string): Promise<ApiSuccess<SalesOrderDto>> {
    return {
      data: await this.salesService.getSalesOrder(RequestContext.currentTenantId(), id),
    };
  }

  @Post('sales-orders')
  @RequirePermissions('sales_order:create')
  async createSalesOrder(
    @Body() body: CreateSalesOrderRequest,
  ): Promise<ApiSuccess<SalesOrderDto>> {
    return {
      data: await this.salesService.createSalesOrder(RequestContext.currentTenantId(), body),
    };
  }

  @Put('sales-orders/:id')
  @RequirePermissions('sales_order:update')
  async updateSalesOrder(
    @Param('id') id: string,
    @Body() body: UpdateSalesOrderRequest,
  ): Promise<ApiSuccess<SalesOrderDto>> {
    return {
      data: await this.salesService.updateSalesOrder(
        RequestContext.currentTenantId(),
        id,
        body,
      ),
    };
  }

  @Delete('sales-orders/:id')
  @RequirePermissions('sales_order:delete')
  async deleteSalesOrder(@Param('id') id: string): Promise<ApiSuccess<{ ok: true }>> {
    await this.salesService.deleteSalesOrder(RequestContext.currentTenantId(), id);
    return { data: { ok: true } };
  }

  @Post('sales-orders/:id/submit')
  @RequirePermissions('sales_order:update')
  async submitSalesOrder(
    @Param('id') id: string,
    @Body() body: SubmitSalesOrderRequest,
  ): Promise<ApiSuccess<SalesOrderDto>> {
    return {
      data: await this.salesService.submitSalesOrder(
        RequestContext.currentTenantId(),
        id,
        body,
      ),
    };
  }

  @Post('sales-orders/:id/confirm')
  @RequirePermissions('sales_order:update')
  async confirmSalesOrder(
    @Param('id') id: string,
    @Body() body: ConfirmSalesOrderRequest,
  ): Promise<ApiSuccess<SalesOrderDto>> {
    return {
      data: await this.salesService.confirmSalesOrder(
        RequestContext.currentTenantId(),
        id,
        body,
      ),
    };
  }

  @Post('sales-orders/:id/cancel')
  @RequirePermissions('sales_order:update')
  async cancelSalesOrder(@Param('id') id: string): Promise<ApiSuccess<SalesOrderDto>> {
    return {
      data: await this.salesService.cancelSalesOrder(RequestContext.currentTenantId(), id),
    };
  }

  @Post('sales-orders/:id/ship')
  @RequirePermissions('sales_order:update')
  async shipSalesOrder(
    @Param('id') id: string,
    @Body() body: ShipSalesOrderRequest,
  ): Promise<ApiSuccess<SalesOrderDto>> {
    return {
      data: await this.salesService.shipSalesOrder(
        RequestContext.currentTenantId(),
        id,
        body,
      ),
    };
  }

  @Post('sales-orders/:id/unship')
  @RequirePermissions('sales_order:update')
  async unshipSalesOrder(
    @Param('id') id: string,
    @Body() body: UnshipSalesOrderRequest,
  ): Promise<ApiSuccess<SalesOrderDto>> {
    return {
      data: await this.salesService.unshipSalesOrder(
        RequestContext.currentTenantId(),
        id,
        body,
      ),
    };
  }

  @Get('sales-orders/:id/purchase-shortage')
  @RequirePermissions('sales_order:read')
  async getSalesOrderPurchaseShortage(
    @Param('id') id: string,
    @Query('warehouseId') warehouseId?: string,
  ): Promise<ApiSuccess<SalesOrderPurchaseShortageDto>> {
    return {
      data: await this.salesService.getSalesOrderPurchaseShortage(
        RequestContext.currentTenantId(),
        id,
        warehouseId ?? '',
      ),
    };
  }

  @Post('sales-orders/:id/purchase-orders')
  @RequirePermissions('purchase_order:create')
  async createPurchaseOrderFromSalesOrder(
    @Param('id') id: string,
    @Body() body: CreateSalesOrderPurchaseRequest,
  ): Promise<ApiSuccess<PurchaseOrderDto>> {
    return {
      data: await this.salesService.createPurchaseOrderFromSalesOrder(
        RequestContext.currentTenantId(),
        id,
        body,
      ),
    };
  }

  @Get('sales-returns')
  @RequirePermissions('sales_return:read')
  async listSalesReturns(
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
    @Query('status') status?: string,
    @Query('number') number?: string,
    @Query('customerId') customerId?: string,
    @Query('salesOrderId') salesOrderId?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ): Promise<{ data: SalesReturnDto[]; meta: PageMeta }> {
    const result = await this.salesService.listSalesReturns(
      RequestContext.currentTenantId(),
      {
        page: page ? Number(page) : undefined,
        pageSize: pageSize ? Number(pageSize) : undefined,
        status: (status as SalesReturnStatus) || undefined,
        number: number || undefined,
        customerId: customerId || undefined,
        salesOrderId: salesOrderId || undefined,
        from: from || undefined,
        to: to || undefined,
      },
    );
    return { data: result.items, meta: result.meta };
  }

  @Get('sales-returns/:id')
  @RequirePermissions('sales_return:read')
  async getSalesReturn(@Param('id') id: string): Promise<ApiSuccess<SalesReturnDto>> {
    return {
      data: await this.salesService.getSalesReturn(RequestContext.currentTenantId(), id),
    };
  }

  @Post('sales-returns')
  @RequirePermissions('sales_return:create')
  async createSalesReturn(
    @Body() body: CreateSalesReturnDto,
  ): Promise<ApiSuccess<SalesReturnDto>> {
    return {
      data: await this.salesService.createSalesReturn(
        RequestContext.currentTenantId(),
        body,
      ),
    };
  }

  @Put('sales-returns/:id')
  @RequirePermissions('sales_return:update')
  async updateSalesReturn(
    @Param('id') id: string,
    @Body() body: UpdateSalesReturnDto,
  ): Promise<ApiSuccess<SalesReturnDto>> {
    return {
      data: await this.salesService.updateSalesReturn(
        RequestContext.currentTenantId(),
        id,
        body,
      ),
    };
  }

  @Delete('sales-returns/:id')
  @RequirePermissions('sales_return:delete')
  async deleteSalesReturn(@Param('id') id: string): Promise<ApiSuccess<{ ok: true }>> {
    await this.salesService.deleteSalesReturn(RequestContext.currentTenantId(), id);
    return { data: { ok: true } };
  }

  @Post('sales-returns/:id/submit')
  @RequirePermissions('sales_return:update')
  async submitSalesReturn(
    @Param('id') id: string,
    @Body() body: ConfirmSalesReturnDto,
  ): Promise<ApiSuccess<SalesReturnDto>> {
    return {
      data: await this.salesService.submitSalesReturn(
        RequestContext.currentTenantId(),
        id,
        body,
      ),
    };
  }

  @Post('sales-returns/:id/confirm')
  @RequirePermissions('sales_return:update')
  async confirmSalesReturn(
    @Param('id') id: string,
    @Body() body: ConfirmSalesReturnDto,
  ): Promise<ApiSuccess<SalesReturnDto>> {
    return {
      data: await this.salesService.confirmSalesReturn(
        RequestContext.currentTenantId(),
        id,
        body,
      ),
    };
  }

  @Post('sales-returns/:id/cancel')
  @RequirePermissions('sales_return:update')
  async cancelSalesReturn(@Param('id') id: string): Promise<ApiSuccess<SalesReturnDto>> {
    return {
      data: await this.salesService.cancelSalesReturn(
        RequestContext.currentTenantId(),
        id,
      ),
    };
  }

  @Post('sales-returns/:id/receive')
  @RequirePermissions('sales_return:update')
  async receiveSalesReturn(
    @Param('id') id: string,
    @Body() body: ReceiveSalesReturnDto,
  ): Promise<ApiSuccess<SalesReturnDto>> {
    return {
      data: await this.salesService.receiveSalesReturn(
        RequestContext.currentTenantId(),
        id,
        body,
      ),
    };
  }

  @Get('sales-quotes')
  @RequirePermissions('sales_quote:read')
  async listSalesQuotes(
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
    @Query('status') status?: string,
    @Query('number') number?: string,
    @Query('customerId') customerId?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ): Promise<{ data: SalesQuoteDto[]; meta: PageMeta }> {
    const result = await this.salesService.listSalesQuotes(
      RequestContext.currentTenantId(),
      {
        page: page ? Number(page) : undefined,
        pageSize: pageSize ? Number(pageSize) : undefined,
        status: (status as SalesQuoteStatus) || undefined,
        number: number || undefined,
        customerId: customerId || undefined,
        from: from || undefined,
        to: to || undefined,
      },
    );
    return { data: result.items, meta: result.meta };
  }

  @Get('sales-quotes/:id')
  @RequirePermissions('sales_quote:read')
  async getSalesQuote(@Param('id') id: string): Promise<ApiSuccess<SalesQuoteDto>> {
    return {
      data: await this.salesService.getSalesQuote(RequestContext.currentTenantId(), id),
    };
  }

  @Post('sales-quotes')
  @RequirePermissions('sales_quote:create')
  async createSalesQuote(
    @Body() body: CreateSalesQuoteRequest,
  ): Promise<ApiSuccess<SalesQuoteDto>> {
    return {
      data: await this.salesService.createSalesQuote(
        RequestContext.currentTenantId(),
        body,
      ),
    };
  }

  @Put('sales-quotes/:id')
  @RequirePermissions('sales_quote:update')
  async updateSalesQuote(
    @Param('id') id: string,
    @Body() body: UpdateSalesQuoteRequest,
  ): Promise<ApiSuccess<SalesQuoteDto>> {
    return {
      data: await this.salesService.updateSalesQuote(
        RequestContext.currentTenantId(),
        id,
        body,
      ),
    };
  }

  @Delete('sales-quotes/:id')
  @RequirePermissions('sales_quote:delete')
  async deleteSalesQuote(@Param('id') id: string): Promise<ApiSuccess<{ ok: true }>> {
    await this.salesService.deleteSalesQuote(RequestContext.currentTenantId(), id);
    return { data: { ok: true } };
  }

  @Post('sales-quotes/:id/send')
  @RequirePermissions('sales_quote:update')
  async sendSalesQuote(@Param('id') id: string): Promise<ApiSuccess<SalesQuoteDto>> {
    return {
      data: await this.salesService.sendSalesQuote(RequestContext.currentTenantId(), id),
    };
  }

  @Post('sales-quotes/:id/accept')
  @RequirePermissions('sales_quote:update')
  async acceptSalesQuote(@Param('id') id: string): Promise<ApiSuccess<SalesQuoteDto>> {
    return {
      data: await this.salesService.acceptSalesQuote(
        RequestContext.currentTenantId(),
        id,
      ),
    };
  }

  @Post('sales-quotes/:id/reject')
  @RequirePermissions('sales_quote:update')
  async rejectSalesQuote(@Param('id') id: string): Promise<ApiSuccess<SalesQuoteDto>> {
    return {
      data: await this.salesService.rejectSalesQuote(
        RequestContext.currentTenantId(),
        id,
      ),
    };
  }

  @Post('sales-quotes/:id/cancel')
  @RequirePermissions('sales_quote:update')
  async cancelSalesQuote(@Param('id') id: string): Promise<ApiSuccess<SalesQuoteDto>> {
    return {
      data: await this.salesService.cancelSalesQuote(
        RequestContext.currentTenantId(),
        id,
      ),
    };
  }

  @Post('sales-quotes/:id/convert')
  @RequirePermissions('sales_quote:update')
  async convertSalesQuote(
    @Param('id') id: string,
  ): Promise<ApiSuccess<ConvertSalesQuoteResult>> {
    return {
      data: await this.salesService.convertSalesQuote(
        RequestContext.currentTenantId(),
        id,
      ),
    };
  }
}
