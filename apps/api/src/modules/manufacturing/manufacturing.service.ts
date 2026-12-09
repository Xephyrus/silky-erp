import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import type {
  CompleteWorkOrderRequest,
  CreateBomRequest,
  CreateMrpPurchaseOrderRequest,
  CreateWorkOrderRequest,
  IssueWorkOrderRequest,
  ListWorkOrdersQuery,
  MrpDemandNetRequirementsRequest,
  MrpNetRequirementsRequest,
  UpdateBomRequest,
  UpdateWorkOrderRequest,
} from '@silky/contracts';
import { BomService } from './bom.service.js';
import { MrpService } from './mrp.service.js';
import { WorkOrderService } from './work-order.service.js';

@Injectable()
export class ManufacturingService {
  constructor(
    private readonly boms: BomService,
    private readonly workOrders: WorkOrderService,
    private readonly mrp: MrpService,
  ) {}

  listBoms(tenantId: string) {
    return this.boms.listBoms(tenantId);
  }
  getBom(tenantId: string, bomId: string) {
    return this.boms.getBom(tenantId, bomId);
  }
  createBom(tenantId: string, input: CreateBomRequest) {
    return this.boms.createBom(tenantId, input);
  }
  updateBom(tenantId: string, bomId: string, input: UpdateBomRequest) {
    return this.boms.updateBom(tenantId, bomId, input);
  }
  deleteBom(tenantId: string, bomId: string) {
    return this.boms.deleteBom(tenantId, bomId);
  }

  listWorkOrders(tenantId: string, query: ListWorkOrdersQuery = {}) {
    return this.workOrders.listWorkOrders(tenantId, query);
  }
  getWorkOrder(tenantId: string, workOrderId: string) {
    return this.workOrders.getWorkOrder(tenantId, workOrderId);
  }
  createWorkOrder(tenantId: string, input: CreateWorkOrderRequest) {
    return this.workOrders.createWorkOrder(tenantId, input);
  }
  updateWorkOrder(
    tenantId: string,
    workOrderId: string,
    input: UpdateWorkOrderRequest,
  ) {
    return this.workOrders.updateWorkOrder(tenantId, workOrderId, input);
  }
  deleteWorkOrder(tenantId: string, workOrderId: string) {
    return this.workOrders.deleteWorkOrder(tenantId, workOrderId);
  }
  submitWorkOrder(tenantId: string, workOrderId: string) {
    return this.workOrders.submitWorkOrder(tenantId, workOrderId);
  }
  releaseWorkOrder(tenantId: string, workOrderId: string) {
    return this.workOrders.releaseWorkOrder(tenantId, workOrderId);
  }
  applyApprovedWorkOrder(
    tenantId: string,
    workOrderId: string,
    manager: EntityManager,
  ) {
    return this.workOrders.applyApprovedWorkOrder(tenantId, workOrderId, manager);
  }
  revertWorkOrderApproval(
    tenantId: string,
    workOrderId: string,
    manager: EntityManager,
  ) {
    return this.workOrders.revertWorkOrderApproval(tenantId, workOrderId, manager);
  }
  issueWorkOrder(
    tenantId: string,
    workOrderId: string,
    input: IssueWorkOrderRequest,
  ) {
    return this.workOrders.issueWorkOrder(tenantId, workOrderId, input);
  }
  completeWorkOrder(
    tenantId: string,
    workOrderId: string,
    input: CompleteWorkOrderRequest,
  ) {
    return this.workOrders.completeWorkOrder(tenantId, workOrderId, input);
  }
  cancelWorkOrder(tenantId: string, workOrderId: string) {
    return this.workOrders.cancelWorkOrder(tenantId, workOrderId);
  }

  mrpNetRequirements(tenantId: string, input: MrpNetRequirementsRequest) {
    return this.mrp.netRequirements(tenantId, input);
  }
  mrpDemandNetRequirements(
    tenantId: string,
    input: MrpDemandNetRequirementsRequest,
  ) {
    return this.mrp.demandNetRequirements(tenantId, input);
  }
  createMrpPurchaseOrder(tenantId: string, input: CreateMrpPurchaseOrderRequest) {
    return this.mrp.createPurchaseOrder(tenantId, input);
  }
}
