import { Body, Controller, Delete, Get, Headers, Param, Post, Put, Query } from '@nestjs/common';
import type { SubcontractOrderStatus, WorkOrderStatus } from '@silky/common';
import type {
  ApiSuccess,
  BomDto,
  CapacityCalendarDto,
  CapacityLoadDto,
  CapacityScheduleDto,
  CapacityScheduleRequest,
  CompleteWorkOrderOperationRequest,
  CompleteWorkOrderRequest,
  CreateBomRequest,
  ScrapWorkOrderRequest,
  UnscrapWorkOrderRequest,
  CreateMrpPurchaseOrderRequest,
  CreateMrpPurchaseOrderResultDto,
  CreateMrpWorkOrderRequest,
  CreateMrpWorkOrderResultDto,
  CreateRoutingRequest,
  CreateSubcontractOrderRequest,
  CreateWorkCenterChangeoverRuleRequest,
  CreateWorkCenterRequest,
  CreateWorkOrderRequest,
  IssueSubcontractOrderRequest,
  IssueWorkOrderRequest,
  UncompleteWorkOrderRequest,
  UnissueSubcontractOrderRequest,
  UnissueWorkOrderRequest,
  UnreceiveSubcontractOrderRequest,
  MrpDemandNetRequirementsDto,
  MrpDemandNetRequirementsRequest,
  MrpNetRequirementsDto,
  MrpNetRequirementsRequest,
  PageMeta,
  ReceiveSubcontractOrderRequest,
  RoutingDto,
  SubcontractOrderDto,
  UpdateBomRequest,
  UpdateRoutingRequest,
  UpdateSubcontractOrderRequest,
  UpdateWorkCenterChangeoverRuleRequest,
  UpdateWorkCenterRequest,
  UpdateWorkOrderRequest,
  WorkCenterChangeoverRuleDto,
  WorkCenterDto,
  WorkOrderDto,
  WorkOrderKitStatusDto,
} from '@silky/contracts';
import { RequirePermissions } from '../../common/permissions.decorator.js';
import { RequestContext } from '../../common/request-context.js';
import { ManufacturingService } from './manufacturing.service.js';

@Controller()
export class ManufacturingController {
  constructor(private readonly manufacturingService: ManufacturingService) {}

  @Get('boms')
  @RequirePermissions('bom:read')
  async listBoms(
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ): Promise<{ data: BomDto[]; meta: PageMeta }> {
    const result = await this.manufacturingService.listBoms(RequestContext.currentTenantId(), {
      page: page ? Number(page) : undefined,
      pageSize: pageSize ? Number(pageSize) : undefined,
    });
    return { data: result.items, meta: result.meta };
  }

  @Get('boms/:id')
  @RequirePermissions('bom:read')
  async getBom(@Param('id') id: string): Promise<ApiSuccess<BomDto>> {
    return {
      data: await this.manufacturingService.getBom(RequestContext.currentTenantId(), id),
    };
  }

  @Post('boms')
  @RequirePermissions('bom:create')
  async createBom(@Body() body: CreateBomRequest): Promise<ApiSuccess<BomDto>> {
    return {
      data: await this.manufacturingService.createBom(RequestContext.currentTenantId(), body),
    };
  }

  @Put('boms/:id')
  @RequirePermissions('bom:update')
  async updateBom(
    @Param('id') id: string,
    @Body() body: UpdateBomRequest,
  ): Promise<ApiSuccess<BomDto>> {
    return {
      data: await this.manufacturingService.updateBom(RequestContext.currentTenantId(), id, body),
    };
  }

  @Delete('boms/:id')
  @RequirePermissions('bom:delete')
  async deleteBom(@Param('id') id: string): Promise<ApiSuccess<{ ok: true }>> {
    await this.manufacturingService.deleteBom(RequestContext.currentTenantId(), id);
    return { data: { ok: true } };
  }

  @Get('work-centers')
  @RequirePermissions('work_center:read')
  async listWorkCenters(
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ): Promise<{ data: WorkCenterDto[]; meta: PageMeta }> {
    const result = await this.manufacturingService.listWorkCenters(
      RequestContext.currentTenantId(),
      {
        page: page ? Number(page) : undefined,
        pageSize: pageSize ? Number(pageSize) : undefined,
      },
    );
    return { data: result.items, meta: result.meta };
  }

  @Get('work-centers/:id')
  @RequirePermissions('work_center:read')
  async getWorkCenter(@Param('id') id: string): Promise<ApiSuccess<WorkCenterDto>> {
    return {
      data: await this.manufacturingService.getWorkCenter(RequestContext.currentTenantId(), id),
    };
  }

  @Post('work-centers')
  @RequirePermissions('work_center:create')
  async createWorkCenter(
    @Body() body: CreateWorkCenterRequest,
  ): Promise<ApiSuccess<WorkCenterDto>> {
    return {
      data: await this.manufacturingService.createWorkCenter(
        RequestContext.currentTenantId(),
        body,
      ),
    };
  }

  @Put('work-centers/:id')
  @RequirePermissions('work_center:update')
  async updateWorkCenter(
    @Param('id') id: string,
    @Body() body: UpdateWorkCenterRequest,
  ): Promise<ApiSuccess<WorkCenterDto>> {
    return {
      data: await this.manufacturingService.updateWorkCenter(
        RequestContext.currentTenantId(),
        id,
        body,
      ),
    };
  }

  @Delete('work-centers/:id')
  @RequirePermissions('work_center:delete')
  async deleteWorkCenter(@Param('id') id: string): Promise<ApiSuccess<{ ok: true }>> {
    await this.manufacturingService.deleteWorkCenter(RequestContext.currentTenantId(), id);
    return { data: { ok: true } };
  }

  @Get('work-centers/:id/changeover-rules')
  @RequirePermissions('work_center:read')
  async listChangeoverRules(
    @Param('id') id: string,
  ): Promise<ApiSuccess<WorkCenterChangeoverRuleDto[]>> {
    return {
      data: await this.manufacturingService.listChangeoverRules(
        RequestContext.currentTenantId(),
        id,
      ),
    };
  }

  @Post('work-centers/:id/changeover-rules')
  @RequirePermissions('work_center:update')
  async createChangeoverRule(
    @Param('id') id: string,
    @Body() body: CreateWorkCenterChangeoverRuleRequest,
  ): Promise<ApiSuccess<WorkCenterChangeoverRuleDto>> {
    return {
      data: await this.manufacturingService.createChangeoverRule(
        RequestContext.currentTenantId(),
        id,
        body,
      ),
    };
  }

  @Put('work-centers/:id/changeover-rules/:ruleId')
  @RequirePermissions('work_center:update')
  async updateChangeoverRule(
    @Param('id') id: string,
    @Param('ruleId') ruleId: string,
    @Body() body: UpdateWorkCenterChangeoverRuleRequest,
  ): Promise<ApiSuccess<WorkCenterChangeoverRuleDto>> {
    return {
      data: await this.manufacturingService.updateChangeoverRule(
        RequestContext.currentTenantId(),
        id,
        ruleId,
        body,
      ),
    };
  }

  @Delete('work-centers/:id/changeover-rules/:ruleId')
  @RequirePermissions('work_center:update')
  async deleteChangeoverRule(
    @Param('id') id: string,
    @Param('ruleId') ruleId: string,
  ): Promise<ApiSuccess<{ ok: true }>> {
    await this.manufacturingService.deleteChangeoverRule(
      RequestContext.currentTenantId(),
      id,
      ruleId,
    );
    return { data: { ok: true } };
  }

  @Get('capacity/load')
  @RequirePermissions('work_center:read')
  async loadCapacity(
    @Query('horizonDays') horizonDays?: string,
    @Query('warehouseId') warehouseId?: string,
  ): Promise<ApiSuccess<CapacityLoadDto>> {
    return {
      data: await this.manufacturingService.loadCapacity(RequestContext.currentTenantId(), {
        horizonDays: horizonDays == null || horizonDays === '' ? undefined : Number(horizonDays),
        warehouseId: warehouseId || undefined,
      }),
    };
  }

  @Get('capacity/calendar')
  @RequirePermissions('work_center:read')
  async capacityCalendar(
    @Query('startDate') startDate?: string,
    @Query('horizonDays') horizonDays?: string,
    @Query('warehouseId') warehouseId?: string,
  ): Promise<ApiSuccess<CapacityCalendarDto>> {
    return {
      data: await this.manufacturingService.calendarCapacity(RequestContext.currentTenantId(), {
        startDate: startDate || undefined,
        horizonDays: horizonDays == null || horizonDays === '' ? undefined : Number(horizonDays),
        warehouseId: warehouseId || undefined,
      }),
    };
  }

  @Post('capacity/schedule')
  @RequirePermissions('work_order:update')
  async scheduleCapacity(
    @Body() body?: CapacityScheduleRequest,
  ): Promise<ApiSuccess<CapacityScheduleDto>> {
    return {
      data: await this.manufacturingService.scheduleCapacity(
        RequestContext.currentTenantId(),
        body ?? {},
      ),
    };
  }

  @Get('routings')
  @RequirePermissions('routing:read')
  async listRoutings(
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ): Promise<{ data: RoutingDto[]; meta: PageMeta }> {
    const result = await this.manufacturingService.listRoutings(RequestContext.currentTenantId(), {
      page: page ? Number(page) : undefined,
      pageSize: pageSize ? Number(pageSize) : undefined,
    });
    return { data: result.items, meta: result.meta };
  }

  @Get('routings/:id')
  @RequirePermissions('routing:read')
  async getRouting(@Param('id') id: string): Promise<ApiSuccess<RoutingDto>> {
    return {
      data: await this.manufacturingService.getRouting(RequestContext.currentTenantId(), id),
    };
  }

  @Post('routings')
  @RequirePermissions('routing:create')
  async createRouting(@Body() body: CreateRoutingRequest): Promise<ApiSuccess<RoutingDto>> {
    return {
      data: await this.manufacturingService.createRouting(RequestContext.currentTenantId(), body),
    };
  }

  @Put('routings/:id')
  @RequirePermissions('routing:update')
  async updateRouting(
    @Param('id') id: string,
    @Body() body: UpdateRoutingRequest,
  ): Promise<ApiSuccess<RoutingDto>> {
    return {
      data: await this.manufacturingService.updateRouting(
        RequestContext.currentTenantId(),
        id,
        body,
      ),
    };
  }

  @Delete('routings/:id')
  @RequirePermissions('routing:delete')
  async deleteRouting(@Param('id') id: string): Promise<ApiSuccess<{ ok: true }>> {
    await this.manufacturingService.deleteRouting(RequestContext.currentTenantId(), id);
    return { data: { ok: true } };
  }

  @Get('work-orders')
  @RequirePermissions('work_order:read')
  async listWorkOrders(
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
    @Query('search') search?: string,
    @Query('status') status?: string,
    @Query('itemId') itemId?: string,
    @Query('warehouseId') warehouseId?: string,
  ): Promise<{ data: WorkOrderDto[]; meta: PageMeta }> {
    const result = await this.manufacturingService.listWorkOrders(
      RequestContext.currentTenantId(),
      {
        page: page ? Number(page) : undefined,
        pageSize: pageSize ? Number(pageSize) : undefined,
        search: search || undefined,
        status: (status as WorkOrderStatus | undefined) || undefined,
        itemId: itemId || undefined,
        warehouseId: warehouseId || undefined,
      },
    );
    return { data: result.items, meta: result.meta };
  }

  @Get('work-orders/:id')
  @RequirePermissions('work_order:read')
  async getWorkOrder(@Param('id') id: string): Promise<ApiSuccess<WorkOrderDto>> {
    return {
      data: await this.manufacturingService.getWorkOrder(RequestContext.currentTenantId(), id),
    };
  }

  @Get('work-orders/:id/kit-status')
  @RequirePermissions('work_order:read')
  async getWorkOrderKitStatus(@Param('id') id: string): Promise<ApiSuccess<WorkOrderKitStatusDto>> {
    return {
      data: await this.manufacturingService.getWorkOrderKitStatus(
        RequestContext.currentTenantId(),
        id,
      ),
    };
  }

  @Post('work-orders/:id/kit-lock')
  @RequirePermissions('work_order:update')
  async lockWorkOrderKit(@Param('id') id: string): Promise<ApiSuccess<WorkOrderDto>> {
    return {
      data: await this.manufacturingService.lockKit(RequestContext.currentTenantId(), id),
    };
  }

  @Post('work-orders/:id/kit-unlock')
  @RequirePermissions('work_order:update')
  async unlockWorkOrderKit(@Param('id') id: string): Promise<ApiSuccess<WorkOrderDto>> {
    return {
      data: await this.manufacturingService.unlockKit(RequestContext.currentTenantId(), id),
    };
  }

  @Post('work-orders')
  @RequirePermissions('work_order:create')
  async createWorkOrder(@Body() body: CreateWorkOrderRequest): Promise<ApiSuccess<WorkOrderDto>> {
    return {
      data: await this.manufacturingService.createWorkOrder(RequestContext.currentTenantId(), body),
    };
  }

  @Put('work-orders/:id')
  @RequirePermissions('work_order:update')
  async updateWorkOrder(
    @Param('id') id: string,
    @Body() body: UpdateWorkOrderRequest,
  ): Promise<ApiSuccess<WorkOrderDto>> {
    return {
      data: await this.manufacturingService.updateWorkOrder(
        RequestContext.currentTenantId(),
        id,
        body,
      ),
    };
  }

  @Delete('work-orders/:id')
  @RequirePermissions('work_order:delete')
  async deleteWorkOrder(@Param('id') id: string): Promise<ApiSuccess<{ ok: true }>> {
    await this.manufacturingService.deleteWorkOrder(RequestContext.currentTenantId(), id);
    return { data: { ok: true } };
  }

  @Post('work-orders/:id/submit')
  @RequirePermissions('work_order:update')
  async submitWorkOrder(@Param('id') id: string): Promise<ApiSuccess<WorkOrderDto>> {
    return {
      data: await this.manufacturingService.submitWorkOrder(RequestContext.currentTenantId(), id),
    };
  }

  @Post('work-orders/:id/release')
  @RequirePermissions('work_order:update')
  async releaseWorkOrder(@Param('id') id: string): Promise<ApiSuccess<WorkOrderDto>> {
    return {
      data: await this.manufacturingService.releaseWorkOrder(RequestContext.currentTenantId(), id),
    };
  }

  @Post('work-orders/:id/issue')
  @RequirePermissions('work_order:update')
  async issueWorkOrder(
    @Param('id') id: string,
    @Body() body: IssueWorkOrderRequest,
    @Headers('idempotency-key') idempotencyKey?: string,
  ): Promise<ApiSuccess<WorkOrderDto>> {
    return {
      data: await this.manufacturingService.issueWorkOrder(
        RequestContext.currentTenantId(),
        id,
        body,
        idempotencyKey,
      ),
    };
  }

  @Post('work-orders/:id/unissue')
  @RequirePermissions('work_order:update')
  async unissueWorkOrder(
    @Param('id') id: string,
    @Body() body: UnissueWorkOrderRequest,
  ): Promise<ApiSuccess<WorkOrderDto>> {
    return {
      data: await this.manufacturingService.unissueWorkOrder(
        RequestContext.currentTenantId(),
        id,
        body,
      ),
    };
  }

  @Post('work-orders/:id/complete')
  @RequirePermissions('work_order:update')
  async completeWorkOrder(
    @Param('id') id: string,
    @Body() body: CompleteWorkOrderRequest,
    @Headers('idempotency-key') idempotencyKey?: string,
  ): Promise<ApiSuccess<WorkOrderDto>> {
    return {
      data: await this.manufacturingService.completeWorkOrder(
        RequestContext.currentTenantId(),
        id,
        body,
        idempotencyKey,
      ),
    };
  }

  @Post('work-orders/:id/uncomplete')
  @RequirePermissions('work_order:update')
  async uncompleteWorkOrder(
    @Param('id') id: string,
    @Body() body: UncompleteWorkOrderRequest,
  ): Promise<ApiSuccess<WorkOrderDto>> {
    return {
      data: await this.manufacturingService.uncompleteWorkOrder(
        RequestContext.currentTenantId(),
        id,
        body,
      ),
    };
  }

  @Post('work-orders/:id/scrap')
  @RequirePermissions('work_order:update')
  async scrapWorkOrder(
    @Param('id') id: string,
    @Body() body: ScrapWorkOrderRequest,
    @Headers('idempotency-key') idempotencyKey?: string,
  ): Promise<ApiSuccess<WorkOrderDto>> {
    return {
      data: await this.manufacturingService.scrapWorkOrder(
        RequestContext.currentTenantId(),
        id,
        body,
        idempotencyKey,
      ),
    };
  }

  @Post('work-orders/:id/unscrap')
  @RequirePermissions('work_order:update')
  async unscrapWorkOrder(
    @Param('id') id: string,
    @Body() body: UnscrapWorkOrderRequest,
  ): Promise<ApiSuccess<WorkOrderDto>> {
    return {
      data: await this.manufacturingService.unscrapWorkOrder(
        RequestContext.currentTenantId(),
        id,
        body,
      ),
    };
  }

  @Post('work-orders/:id/cancel')
  @RequirePermissions('work_order:update')
  async cancelWorkOrder(@Param('id') id: string): Promise<ApiSuccess<WorkOrderDto>> {
    return {
      data: await this.manufacturingService.cancelWorkOrder(RequestContext.currentTenantId(), id),
    };
  }

  @Post('work-orders/:id/operations/:operationId/complete')
  @RequirePermissions('work_order:update')
  async completeWorkOrderOperation(
    @Param('id') id: string,
    @Param('operationId') operationId: string,
    @Body() body?: CompleteWorkOrderOperationRequest,
  ): Promise<ApiSuccess<WorkOrderDto>> {
    return {
      data: await this.manufacturingService.completeWorkOrderOperation(
        RequestContext.currentTenantId(),
        id,
        operationId,
        body ?? {},
      ),
    };
  }

  @Post('work-orders/:id/operations/:operationId/uncomplete')
  @RequirePermissions('work_order:update')
  async uncompleteWorkOrderOperation(
    @Param('id') id: string,
    @Param('operationId') operationId: string,
  ): Promise<ApiSuccess<WorkOrderDto>> {
    return {
      data: await this.manufacturingService.uncompleteWorkOrderOperation(
        RequestContext.currentTenantId(),
        id,
        operationId,
      ),
    };
  }

  @Post('mrp/net-requirements')
  @RequirePermissions('bom:read')
  async mrpNetRequirements(
    @Body() body: MrpNetRequirementsRequest,
  ): Promise<ApiSuccess<MrpNetRequirementsDto>> {
    return {
      data: await this.manufacturingService.mrpNetRequirements(
        RequestContext.currentTenantId(),
        body ?? ({} as MrpNetRequirementsRequest),
      ),
    };
  }

  @Post('mrp/demand-net-requirements')
  @RequirePermissions('bom:read')
  async mrpDemandNetRequirements(
    @Body() body: MrpDemandNetRequirementsRequest,
  ): Promise<ApiSuccess<MrpDemandNetRequirementsDto>> {
    return {
      data: await this.manufacturingService.mrpDemandNetRequirements(
        RequestContext.currentTenantId(),
        body ?? ({} as MrpDemandNetRequirementsRequest),
      ),
    };
  }

  @Post('mrp/purchase-orders')
  @RequirePermissions('purchase_order:create')
  async createMrpPurchaseOrder(
    @Body() body: CreateMrpPurchaseOrderRequest,
  ): Promise<ApiSuccess<CreateMrpPurchaseOrderResultDto>> {
    return {
      data: await this.manufacturingService.createMrpPurchaseOrder(
        RequestContext.currentTenantId(),
        body ?? ({} as CreateMrpPurchaseOrderRequest),
      ),
    };
  }

  @Post('mrp/work-orders')
  @RequirePermissions('work_order:create')
  async createMrpWorkOrders(
    @Body() body: CreateMrpWorkOrderRequest,
  ): Promise<ApiSuccess<CreateMrpWorkOrderResultDto>> {
    return {
      data: await this.manufacturingService.createMrpWorkOrders(
        RequestContext.currentTenantId(),
        body ?? ({} as CreateMrpWorkOrderRequest),
      ),
    };
  }

  @Get('subcontract-orders')
  @RequirePermissions('subcontract_order:read')
  async listSubcontractOrders(
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
    @Query('status') status?: SubcontractOrderStatus,
    @Query('vendorId') vendorId?: string,
    @Query('itemId') itemId?: string,
    @Query('warehouseId') warehouseId?: string,
    @Query('search') search?: string,
  ): Promise<{ data: SubcontractOrderDto[]; meta: PageMeta }> {
    const result = await this.manufacturingService.listSubcontractOrders(
      RequestContext.currentTenantId(),
      {
        page: page ? Number(page) : undefined,
        pageSize: pageSize ? Number(pageSize) : undefined,
        status,
        vendorId,
        itemId,
        warehouseId,
        search,
      },
    );
    return { data: result.items, meta: result.meta };
  }

  @Get('subcontract-orders/:id')
  @RequirePermissions('subcontract_order:read')
  async getSubcontractOrder(@Param('id') id: string): Promise<ApiSuccess<SubcontractOrderDto>> {
    return {
      data: await this.manufacturingService.getSubcontractOrder(
        RequestContext.currentTenantId(),
        id,
      ),
    };
  }

  @Post('subcontract-orders')
  @RequirePermissions('subcontract_order:create')
  async createSubcontractOrder(
    @Body() body: CreateSubcontractOrderRequest,
  ): Promise<ApiSuccess<SubcontractOrderDto>> {
    return {
      data: await this.manufacturingService.createSubcontractOrder(
        RequestContext.currentTenantId(),
        body,
      ),
    };
  }

  @Put('subcontract-orders/:id')
  @RequirePermissions('subcontract_order:update')
  async updateSubcontractOrder(
    @Param('id') id: string,
    @Body() body: UpdateSubcontractOrderRequest,
  ): Promise<ApiSuccess<SubcontractOrderDto>> {
    return {
      data: await this.manufacturingService.updateSubcontractOrder(
        RequestContext.currentTenantId(),
        id,
        body,
      ),
    };
  }

  @Delete('subcontract-orders/:id')
  @RequirePermissions('subcontract_order:delete')
  async deleteSubcontractOrder(@Param('id') id: string): Promise<ApiSuccess<{ ok: true }>> {
    await this.manufacturingService.deleteSubcontractOrder(RequestContext.currentTenantId(), id);
    return { data: { ok: true } };
  }

  @Post('subcontract-orders/:id/submit')
  @RequirePermissions('subcontract_order:update')
  async submitSubcontractOrder(@Param('id') id: string): Promise<ApiSuccess<SubcontractOrderDto>> {
    return {
      data: await this.manufacturingService.submitSubcontractOrder(
        RequestContext.currentTenantId(),
        id,
      ),
    };
  }

  @Post('subcontract-orders/:id/issue')
  @RequirePermissions('subcontract_order:update')
  async issueSubcontractOrder(
    @Param('id') id: string,
    @Body() body: IssueSubcontractOrderRequest,
  ): Promise<ApiSuccess<SubcontractOrderDto>> {
    return {
      data: await this.manufacturingService.issueSubcontractOrder(
        RequestContext.currentTenantId(),
        id,
        body,
      ),
    };
  }

  @Post('subcontract-orders/:id/unissue')
  @RequirePermissions('subcontract_order:update')
  async unissueSubcontractOrder(
    @Param('id') id: string,
    @Body() body: UnissueSubcontractOrderRequest,
  ): Promise<ApiSuccess<SubcontractOrderDto>> {
    return {
      data: await this.manufacturingService.unissueSubcontractOrder(
        RequestContext.currentTenantId(),
        id,
        body,
      ),
    };
  }

  @Post('subcontract-orders/:id/receive')
  @RequirePermissions('subcontract_order:update')
  async receiveSubcontractOrder(
    @Param('id') id: string,
    @Body() body: ReceiveSubcontractOrderRequest,
  ): Promise<ApiSuccess<SubcontractOrderDto>> {
    return {
      data: await this.manufacturingService.receiveSubcontractOrder(
        RequestContext.currentTenantId(),
        id,
        body,
      ),
    };
  }

  @Post('subcontract-orders/:id/unreceive')
  @RequirePermissions('subcontract_order:update')
  async unreceiveSubcontractOrder(
    @Param('id') id: string,
    @Body() body: UnreceiveSubcontractOrderRequest,
  ): Promise<ApiSuccess<SubcontractOrderDto>> {
    return {
      data: await this.manufacturingService.unreceiveSubcontractOrder(
        RequestContext.currentTenantId(),
        id,
        body,
      ),
    };
  }

  @Post('subcontract-orders/:id/cancel')
  @RequirePermissions('subcontract_order:update')
  async cancelSubcontractOrder(@Param('id') id: string): Promise<ApiSuccess<SubcontractOrderDto>> {
    return {
      data: await this.manufacturingService.cancelSubcontractOrder(
        RequestContext.currentTenantId(),
        id,
      ),
    };
  }
}
