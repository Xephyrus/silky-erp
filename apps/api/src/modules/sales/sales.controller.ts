import { Body, Controller, Delete, Get, Param, Post, Put, Query } from '@nestjs/common';
import type { SalesOrderStatus } from '@silky/common';
import type {
  ApiSuccess,
  CreateCustomerRequest,
  CreateSalesOrderRequest,
  CustomerDto,
  PageMeta,
  SalesOrderDto,
  ShipSalesOrderRequest,
  UnshipSalesOrderRequest,
  UpdateCustomerRequest,
  UpdateSalesOrderRequest,
} from '@silky/contracts';
import { RequirePermissions } from '../../common/permissions.decorator.js';
import { RequestContext } from '../../common/request-context.js';
import { SalesService } from './sales.service.js';

@Controller()
export class SalesController {
  constructor(private readonly salesService: SalesService) {}

  @Get('customers')
  @RequirePermissions('customer:read')
  async listCustomers(
    @Query('deletedOnly') deletedOnly?: string,
  ): Promise<ApiSuccess<CustomerDto[]>> {
    return {
      data: await this.salesService.listCustomers(RequestContext.currentTenantId(), {
        deletedOnly: deletedOnly === 'true' || deletedOnly === '1',
      }),
    };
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

  @Post('sales-orders/:id/confirm')
  @RequirePermissions('sales_order:update')
  async confirmSalesOrder(@Param('id') id: string): Promise<ApiSuccess<SalesOrderDto>> {
    return {
      data: await this.salesService.confirmSalesOrder(
        RequestContext.currentTenantId(),
        id,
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
}
