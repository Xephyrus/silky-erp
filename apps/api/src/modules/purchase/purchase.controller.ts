import { Body, Controller, Delete, Get, Param, Post, Put, Query } from '@nestjs/common';
import type { PurchaseOrderStatus } from '@silky/common';
import type {
  ApiSuccess,
  CreatePurchaseOrderRequest,
  CreateVendorRequest,
  PageMeta,
  PurchaseOrderDto,
  ReceivePurchaseOrderRequest,
  UnreceivePurchaseOrderRequest,
  UpdatePurchaseOrderRequest,
  UpdateVendorRequest,
  VendorDto,
} from '@silky/contracts';
import { RequirePermissions } from '../../common/permissions.decorator.js';
import { RequestContext } from '../../common/request-context.js';
import { PurchaseService } from './purchase.service.js';

@Controller()
export class PurchaseController {
  constructor(private readonly purchaseService: PurchaseService) {}

  @Get('vendors')
  @RequirePermissions('vendor:read')
  async listVendors(
    @Query('deletedOnly') deletedOnly?: string,
  ): Promise<ApiSuccess<VendorDto[]>> {
    return {
      data: await this.purchaseService.listVendors(RequestContext.currentTenantId(), {
        deletedOnly: deletedOnly === 'true' || deletedOnly === '1',
      }),
    };
  }

  @Get('vendors/:id')
  @RequirePermissions('vendor:read')
  async getVendor(@Param('id') id: string): Promise<ApiSuccess<VendorDto>> {
    return {
      data: await this.purchaseService.getVendor(RequestContext.currentTenantId(), id),
    };
  }

  @Post('vendors')
  @RequirePermissions('vendor:create')
  async createVendor(@Body() body: CreateVendorRequest): Promise<ApiSuccess<VendorDto>> {
    return {
      data: await this.purchaseService.createVendor(RequestContext.currentTenantId(), body),
    };
  }

  @Put('vendors/:id')
  @RequirePermissions('vendor:update')
  async updateVendor(
    @Param('id') id: string,
    @Body() body: UpdateVendorRequest,
  ): Promise<ApiSuccess<VendorDto>> {
    return {
      data: await this.purchaseService.updateVendor(
        RequestContext.currentTenantId(),
        id,
        body,
      ),
    };
  }

  @Delete('vendors/:id')
  @RequirePermissions('vendor:delete')
  async deleteVendor(@Param('id') id: string): Promise<ApiSuccess<{ ok: true }>> {
    await this.purchaseService.deleteVendor(RequestContext.currentTenantId(), id);
    return { data: { ok: true } };
  }

  @Post('vendors/:id/restore')
  @RequirePermissions('vendor:update')
  async restoreVendor(@Param('id') id: string): Promise<ApiSuccess<VendorDto>> {
    return {
      data: await this.purchaseService.restoreVendor(
        RequestContext.currentTenantId(),
        id,
      ),
    };
  }

  @Get('purchase-orders')
  @RequirePermissions('purchase_order:read')
  async listPurchaseOrders(
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
    @Query('status') status?: string,
    @Query('number') number?: string,
    @Query('vendorId') vendorId?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ): Promise<{ data: PurchaseOrderDto[]; meta: PageMeta }> {
    const result = await this.purchaseService.listPurchaseOrders(
      RequestContext.currentTenantId(),
      {
        page: page ? Number(page) : undefined,
        pageSize: pageSize ? Number(pageSize) : undefined,
        status: (status as PurchaseOrderStatus) || undefined,
        number: number || undefined,
        vendorId: vendorId || undefined,
        from: from || undefined,
        to: to || undefined,
      },
    );
    return { data: result.items, meta: result.meta };
  }

  @Get('purchase-orders/:id')
  @RequirePermissions('purchase_order:read')
  async getPurchaseOrder(@Param('id') id: string): Promise<ApiSuccess<PurchaseOrderDto>> {
    return {
      data: await this.purchaseService.getPurchaseOrder(
        RequestContext.currentTenantId(),
        id,
      ),
    };
  }

  @Post('purchase-orders')
  @RequirePermissions('purchase_order:create')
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

  @Put('purchase-orders/:id')
  @RequirePermissions('purchase_order:update')
  async updatePurchaseOrder(
    @Param('id') id: string,
    @Body() body: UpdatePurchaseOrderRequest,
  ): Promise<ApiSuccess<PurchaseOrderDto>> {
    return {
      data: await this.purchaseService.updatePurchaseOrder(
        RequestContext.currentTenantId(),
        id,
        body,
      ),
    };
  }

  @Delete('purchase-orders/:id')
  @RequirePermissions('purchase_order:delete')
  async deletePurchaseOrder(
    @Param('id') id: string,
  ): Promise<ApiSuccess<{ ok: true }>> {
    await this.purchaseService.deletePurchaseOrder(
      RequestContext.currentTenantId(),
      id,
    );
    return { data: { ok: true } };
  }

  @Post('purchase-orders/:id/submit')
  @RequirePermissions('purchase_order:update')
  async submitPurchaseOrder(
    @Param('id') id: string,
  ): Promise<ApiSuccess<PurchaseOrderDto>> {
    return {
      data: await this.purchaseService.submitPurchaseOrder(
        RequestContext.currentTenantId(),
        id,
      ),
    };
  }

  @Post('purchase-orders/:id/cancel')
  @RequirePermissions('purchase_order:update')
  async cancelPurchaseOrder(
    @Param('id') id: string,
  ): Promise<ApiSuccess<PurchaseOrderDto>> {
    return {
      data: await this.purchaseService.cancelPurchaseOrder(
        RequestContext.currentTenantId(),
        id,
      ),
    };
  }

  @Post('purchase-orders/:id/receive')
  @RequirePermissions('purchase_order:update')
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

  @Post('purchase-orders/:id/unreceive')
  @RequirePermissions('purchase_order:update')
  async unreceivePurchaseOrder(
    @Param('id') id: string,
    @Body() body: UnreceivePurchaseOrderRequest,
  ): Promise<ApiSuccess<PurchaseOrderDto>> {
    return {
      data: await this.purchaseService.unreceivePurchaseOrder(
        RequestContext.currentTenantId(),
        id,
        body,
      ),
    };
  }
}
