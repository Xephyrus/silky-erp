import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import type {
  ApiSuccess,
  CreatePurchaseOrderRequest,
  CreateVendorRequest,
  PurchaseOrderDto,
  ReceivePurchaseOrderRequest,
  VendorDto,
} from '@silky/contracts';
import { RequestContext } from '../../common/request-context.js';
import { PurchaseService } from './purchase.service.js';

@Controller()
export class PurchaseController {
  constructor(private readonly purchaseService: PurchaseService) {}

  @Get('vendors')
  async listVendors(): Promise<ApiSuccess<VendorDto[]>> {
    return {
      data: await this.purchaseService.listVendors(RequestContext.currentTenantId()),
    };
  }

  @Post('vendors')
  async createVendor(@Body() body: CreateVendorRequest): Promise<ApiSuccess<VendorDto>> {
    return {
      data: await this.purchaseService.createVendor(RequestContext.currentTenantId(), body),
    };
  }

  @Get('purchase-orders')
  async listPurchaseOrders(): Promise<ApiSuccess<PurchaseOrderDto[]>> {
    return {
      data: await this.purchaseService.listPurchaseOrders(RequestContext.currentTenantId()),
    };
  }

  @Post('purchase-orders')
  async createPurchaseOrder(
    @Body() body: CreatePurchaseOrderRequest,
  ): Promise<ApiSuccess<PurchaseOrderDto>> {
    return {
      data: await this.purchaseService.createPurchaseOrder(
        RequestContext.currentTenantId(),
        body,
      ),
    };
  }

  @Post('purchase-orders/:id/receive')
  async receivePurchaseOrder(
    @Param('id') id: string,
    @Body() body: ReceivePurchaseOrderRequest,
  ): Promise<ApiSuccess<PurchaseOrderDto>> {
    return {
      data: await this.purchaseService.receivePurchaseOrder(
        RequestContext.currentTenantId(),
        id,
        body,
      ),
    };
  }
}
