import { Body, Controller, Delete, Get, Param, Post, Put, Query } from '@nestjs/common';
import type {
  PurchaseOrderStatus,
  PurchaseReturnStatus,
  PurchaseRfqStatus,
} from '@silky/common';
import type {
  ApiSuccess,
  ConvertPurchaseRfqResult,
  CreatePurchaseOrderRequest,
  CreatePurchaseReturnRequest,
  CreatePurchaseRfqRequest,
  CreateVendorRequest,
  PageMeta,
  PostPurchaseReturnRequest,
  PurchaseOrderDto,
  PurchaseReturnDto,
  PurchaseRfqDto,
  ReceivePurchaseOrderRequest,
  UnreceivePurchaseOrderRequest,
  UpdatePurchaseOrderRequest,
  UpdatePurchaseReturnRequest,
  UpdatePurchaseRfqRequest,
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
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ): Promise<{ data: VendorDto[]; meta: PageMeta }> {
    const result = await this.purchaseService.listVendors(
      RequestContext.currentTenantId(),
      {
        deletedOnly: deletedOnly === 'true' || deletedOnly === '1',
        page: page ? Number(page) : undefined,
        pageSize: pageSize ? Number(pageSize) : undefined,
      },
    );
    return { data: result.items, meta: result.meta };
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
    @Query('salesOrderId') salesOrderId?: string,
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
        salesOrderId: salesOrderId || undefined,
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

  @Get('purchase-rfqs')
  @RequirePermissions('purchase_rfq:read')
  async listPurchaseRfqs(
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
    @Query('status') status?: string,
    @Query('number') number?: string,
    @Query('vendorId') vendorId?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ): Promise<{ data: PurchaseRfqDto[]; meta: PageMeta }> {
    const result = await this.purchaseService.listPurchaseRfqs(
      RequestContext.currentTenantId(),
      {
        page: page ? Number(page) : undefined,
        pageSize: pageSize ? Number(pageSize) : undefined,
        status: (status as PurchaseRfqStatus) || undefined,
        number: number || undefined,
        vendorId: vendorId || undefined,
        from: from || undefined,
        to: to || undefined,
      },
    );
    return { data: result.items, meta: result.meta };
  }

  @Get('purchase-rfqs/:id')
  @RequirePermissions('purchase_rfq:read')
  async getPurchaseRfq(@Param('id') id: string): Promise<ApiSuccess<PurchaseRfqDto>> {
    return {
      data: await this.purchaseService.getPurchaseRfq(
        RequestContext.currentTenantId(),
        id,
      ),
    };
  }

  @Post('purchase-rfqs')
  @RequirePermissions('purchase_rfq:create')
  async createPurchaseRfq(
    @Body() body: CreatePurchaseRfqRequest,
  ): Promise<ApiSuccess<PurchaseRfqDto>> {
    return {
      data: await this.purchaseService.createPurchaseRfq(
        RequestContext.currentTenantId(),
        body,
      ),
    };
  }

  @Put('purchase-rfqs/:id')
  @RequirePermissions('purchase_rfq:update')
  async updatePurchaseRfq(
    @Param('id') id: string,
    @Body() body: UpdatePurchaseRfqRequest,
  ): Promise<ApiSuccess<PurchaseRfqDto>> {
    return {
      data: await this.purchaseService.updatePurchaseRfq(
        RequestContext.currentTenantId(),
        id,
        body,
      ),
    };
  }

  @Delete('purchase-rfqs/:id')
  @RequirePermissions('purchase_rfq:delete')
  async deletePurchaseRfq(@Param('id') id: string): Promise<ApiSuccess<{ ok: true }>> {
    await this.purchaseService.deletePurchaseRfq(RequestContext.currentTenantId(), id);
    return { data: { ok: true } };
  }

  @Post('purchase-rfqs/:id/send')
  @RequirePermissions('purchase_rfq:update')
  async sendPurchaseRfq(@Param('id') id: string): Promise<ApiSuccess<PurchaseRfqDto>> {
    return {
      data: await this.purchaseService.sendPurchaseRfq(
        RequestContext.currentTenantId(),
        id,
      ),
    };
  }

  @Post('purchase-rfqs/:id/accept')
  @RequirePermissions('purchase_rfq:update')
  async acceptPurchaseRfq(@Param('id') id: string): Promise<ApiSuccess<PurchaseRfqDto>> {
    return {
      data: await this.purchaseService.acceptPurchaseRfq(
        RequestContext.currentTenantId(),
        id,
      ),
    };
  }

  @Post('purchase-rfqs/:id/reject')
  @RequirePermissions('purchase_rfq:update')
  async rejectPurchaseRfq(@Param('id') id: string): Promise<ApiSuccess<PurchaseRfqDto>> {
    return {
      data: await this.purchaseService.rejectPurchaseRfq(
        RequestContext.currentTenantId(),
        id,
      ),
    };
  }

  @Post('purchase-rfqs/:id/cancel')
  @RequirePermissions('purchase_rfq:update')
  async cancelPurchaseRfq(@Param('id') id: string): Promise<ApiSuccess<PurchaseRfqDto>> {
    return {
      data: await this.purchaseService.cancelPurchaseRfq(
        RequestContext.currentTenantId(),
        id,
      ),
    };
  }

  @Post('purchase-rfqs/:id/convert')
  @RequirePermissions('purchase_rfq:update')
  async convertPurchaseRfq(
    @Param('id') id: string,
  ): Promise<ApiSuccess<ConvertPurchaseRfqResult>> {
    return {
      data: await this.purchaseService.convertPurchaseRfq(
        RequestContext.currentTenantId(),
        id,
      ),
    };
  }

  @Get('purchase-returns')
  @RequirePermissions('purchase_return:read')
  async listPurchaseReturns(
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
    @Query('status') status?: string,
    @Query('number') number?: string,
    @Query('vendorId') vendorId?: string,
    @Query('purchaseOrderId') purchaseOrderId?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ): Promise<{ data: PurchaseReturnDto[]; meta: PageMeta }> {
    const result = await this.purchaseService.listPurchaseReturns(
      RequestContext.currentTenantId(),
      {
        page: page ? Number(page) : undefined,
        pageSize: pageSize ? Number(pageSize) : undefined,
        status: (status as PurchaseReturnStatus) || undefined,
        number: number || undefined,
        vendorId: vendorId || undefined,
        purchaseOrderId: purchaseOrderId || undefined,
        from: from || undefined,
        to: to || undefined,
      },
    );
    return { data: result.items, meta: result.meta };
  }

  @Get('purchase-returns/:id')
  @RequirePermissions('purchase_return:read')
  async getPurchaseReturn(@Param('id') id: string): Promise<ApiSuccess<PurchaseReturnDto>> {
    return {
      data: await this.purchaseService.getPurchaseReturn(
        RequestContext.currentTenantId(),
        id,
      ),
    };
  }

  @Post('purchase-returns')
  @RequirePermissions('purchase_return:create')
  async createPurchaseReturn(
    @Body() body: CreatePurchaseReturnRequest,
  ): Promise<ApiSuccess<PurchaseReturnDto>> {
    return {
      data: await this.purchaseService.createPurchaseReturn(
        RequestContext.currentTenantId(),
        body,
      ),
    };
  }

  @Put('purchase-returns/:id')
  @RequirePermissions('purchase_return:update')
  async updatePurchaseReturn(
    @Param('id') id: string,
    @Body() body: UpdatePurchaseReturnRequest,
  ): Promise<ApiSuccess<PurchaseReturnDto>> {
    return {
      data: await this.purchaseService.updatePurchaseReturn(
        RequestContext.currentTenantId(),
        id,
        body,
      ),
    };
  }

  @Delete('purchase-returns/:id')
  @RequirePermissions('purchase_return:delete')
  async deletePurchaseReturn(
    @Param('id') id: string,
  ): Promise<ApiSuccess<{ ok: true }>> {
    await this.purchaseService.deletePurchaseReturn(
      RequestContext.currentTenantId(),
      id,
    );
    return { data: { ok: true } };
  }

  @Post('purchase-returns/:id/submit')
  @RequirePermissions('purchase_return:update')
  async submitPurchaseReturn(
    @Param('id') id: string,
  ): Promise<ApiSuccess<PurchaseReturnDto>> {
    return {
      data: await this.purchaseService.submitPurchaseReturn(
        RequestContext.currentTenantId(),
        id,
      ),
    };
  }

  @Post('purchase-returns/:id/cancel')
  @RequirePermissions('purchase_return:update')
  async cancelPurchaseReturn(
    @Param('id') id: string,
  ): Promise<ApiSuccess<PurchaseReturnDto>> {
    return {
      data: await this.purchaseService.cancelPurchaseReturn(
        RequestContext.currentTenantId(),
        id,
      ),
    };
  }

  @Post('purchase-returns/:id/return')
  @RequirePermissions('purchase_return:update')
  async postPurchaseReturn(
    @Param('id') id: string,
    @Body() body: PostPurchaseReturnRequest,
  ): Promise<ApiSuccess<PurchaseReturnDto>> {
    return {
      data: await this.purchaseService.postPurchaseReturn(
        RequestContext.currentTenantId(),
        id,
        body,
      ),
    };
  }
}
