import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import type {
  ApiSuccess,
  CreateCustomerRequest,
  CreateSalesOrderRequest,
  CustomerDto,
  SalesOrderDto,
  ShipSalesOrderRequest,
} from '@silky/contracts';
import { RequestContext } from '../../common/request-context.js';
import { SalesService } from './sales.service.js';

@Controller()
export class SalesController {
  constructor(private readonly salesService: SalesService) {}

  @Get('customers')
  async listCustomers(): Promise<ApiSuccess<CustomerDto[]>> {
    return {
      data: await this.salesService.listCustomers(RequestContext.currentTenantId()),
    };
  }

  @Post('customers')
  async createCustomer(
    @Body() body: CreateCustomerRequest,
  ): Promise<ApiSuccess<CustomerDto>> {
    return {
      data: await this.salesService.createCustomer(RequestContext.currentTenantId(), body),
    };
  }

  @Get('sales-orders')
  async listSalesOrders(): Promise<ApiSuccess<SalesOrderDto[]>> {
    return {
      data: await this.salesService.listSalesOrders(RequestContext.currentTenantId()),
    };
  }

  @Post('sales-orders')
  async createSalesOrder(
    @Body() body: CreateSalesOrderRequest,
  ): Promise<ApiSuccess<SalesOrderDto>> {
    return {
      data: await this.salesService.createSalesOrder(RequestContext.currentTenantId(), body),
    };
  }

  @Post('sales-orders/:id/ship')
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
}
