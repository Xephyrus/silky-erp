import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import type {
  CapacityCalendarQuery,
  CapacityLoadQuery,
  CapacityScheduleRequest,
  CompleteWorkOrderOperationRequest,
  CompleteWorkOrderRequest,
  CreateBomRequest,
  ScrapWorkOrderRequest,
  UnscrapWorkOrderRequest,
  CreateMrpPurchaseOrderRequest,
  CreateMrpWorkOrderRequest,
  CreateRoutingRequest,
  CreateSubcontractOrderRequest,
  CreateWorkCenterChangeoverRuleRequest,
  CreateWorkCenterRequest,
  CreateWorkOrderRequest,
  IssueSubcontractOrderRequest,
  IssueWorkOrderRequest,
  ListBomsQuery,
  ListRoutingsQuery,
  ListSubcontractOrdersQuery,
  ListWorkCentersQuery,
  ListWorkOrdersQuery,
  MrpDemandNetRequirementsRequest,
  MrpNetRequirementsRequest,
  ReceiveSubcontractOrderRequest,
  UncompleteWorkOrderRequest,
  UnissueSubcontractOrderRequest,
  UnissueWorkOrderRequest,
  UnreceiveSubcontractOrderRequest,
  UpdateBomRequest,
  UpdateRoutingRequest,
  UpdateSubcontractOrderRequest,
  UpdateWorkCenterChangeoverRuleRequest,
  UpdateWorkCenterRequest,
  UpdateWorkOrderRequest,
  WorkOrderKitStatusDto,
} from '@silky/contracts';
import { BomService } from './resources/bom.service.js';
import { CapacityService } from './resources/capacity.service.js';
import { MrpService } from './mrp.service.js';
import { RoutingService } from './resources/routing.service.js';
import { SubcontractOrderFulfillmentService } from './sco/subcontract-order-fulfillment.service.js';
import { SubcontractOrderIssueService } from './sco/subcontract-order-issue.service.js';
import { SubcontractOrderService } from './sco/subcontract-order.service.js';
import { WorkCenterService } from './resources/work-center.service.js';
import { WorkOrderFulfillmentService } from './wo/work-order-fulfillment.service.js';
import { WorkOrderIssueService } from './wo/work-order-issue.service.js';
import { WorkOrderService } from './wo/work-order.service.js';

@Injectable()
export class ManufacturingService {
  constructor(
    private readonly boms: BomService,
    private readonly workCenters: WorkCenterService,
    private readonly capacity: CapacityService,
    private readonly routings: RoutingService,
    private readonly workOrders: WorkOrderService,
    private readonly workOrderIssue: WorkOrderIssueService,
    private readonly workOrderFulfillment: WorkOrderFulfillmentService,
    private readonly subcontractOrders: SubcontractOrderService,
    private readonly subcontractOrderIssue: SubcontractOrderIssueService,
    private readonly subcontractOrderFulfillment: SubcontractOrderFulfillmentService,
    private readonly mrp: MrpService,
  ) {}

  listBoms(tenantId: string, query: ListBomsQuery = {}) {
    return this.boms.listBoms(tenantId, query);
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

  listWorkCenters(tenantId: string, query: ListWorkCentersQuery = {}) {
    return this.workCenters.listWorkCenters(tenantId, query);
  }
  getWorkCenter(tenantId: string, id: string) {
    return this.workCenters.getWorkCenter(tenantId, id);
  }
  createWorkCenter(tenantId: string, input: CreateWorkCenterRequest) {
    return this.workCenters.createWorkCenter(tenantId, input);
  }
  updateWorkCenter(tenantId: string, id: string, input: UpdateWorkCenterRequest) {
    return this.workCenters.updateWorkCenter(tenantId, id, input);
  }
  deleteWorkCenter(tenantId: string, id: string) {
    return this.workCenters.deleteWorkCenter(tenantId, id);
  }
  listChangeoverRules(tenantId: string, workCenterId: string) {
    return this.workCenters.listChangeoverRules(tenantId, workCenterId);
  }
  createChangeoverRule(
    tenantId: string,
    workCenterId: string,
    input: CreateWorkCenterChangeoverRuleRequest,
  ) {
    return this.workCenters.createChangeoverRule(tenantId, workCenterId, input);
  }
  updateChangeoverRule(
    tenantId: string,
    workCenterId: string,
    ruleId: string,
    input: UpdateWorkCenterChangeoverRuleRequest,
  ) {
    return this.workCenters.updateChangeoverRule(tenantId, workCenterId, ruleId, input);
  }
  deleteChangeoverRule(tenantId: string, workCenterId: string, ruleId: string) {
    return this.workCenters.deleteChangeoverRule(tenantId, workCenterId, ruleId);
  }

  loadCapacity(tenantId: string, query: CapacityLoadQuery = {}) {
    return this.capacity.loadCapacity(tenantId, query);
  }
  scheduleCapacity(tenantId: string, input: CapacityScheduleRequest = {}) {
    return this.capacity.scheduleCapacity(tenantId, input);
  }
  calendarCapacity(tenantId: string, query: CapacityCalendarQuery = {}) {
    return this.capacity.calendarCapacity(tenantId, query);
  }

  listRoutings(tenantId: string, query: ListRoutingsQuery = {}) {
    return this.routings.listRoutings(tenantId, query);
  }
  getRouting(tenantId: string, id: string) {
    return this.routings.getRouting(tenantId, id);
  }
  createRouting(tenantId: string, input: CreateRoutingRequest) {
    return this.routings.createRouting(tenantId, input);
  }
  updateRouting(tenantId: string, id: string, input: UpdateRoutingRequest) {
    return this.routings.updateRouting(tenantId, id, input);
  }
  deleteRouting(tenantId: string, id: string) {
    return this.routings.deleteRouting(tenantId, id);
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
  updateWorkOrder(tenantId: string, workOrderId: string, input: UpdateWorkOrderRequest) {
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
  applyApprovedWorkOrder(tenantId: string, workOrderId: string, manager: EntityManager) {
    return this.workOrders.applyApprovedWorkOrder(tenantId, workOrderId, manager);
  }
  revertWorkOrderApproval(tenantId: string, workOrderId: string, manager: EntityManager) {
    return this.workOrders.revertWorkOrderApproval(tenantId, workOrderId, manager);
  }
  getWorkOrderKitStatus(tenantId: string, workOrderId: string): Promise<WorkOrderKitStatusDto> {
    return this.workOrderIssue.getKitStatus(tenantId, workOrderId);
  }
  lockKit(tenantId: string, workOrderId: string) {
    return this.workOrderIssue.lockKit(tenantId, workOrderId);
  }
  unlockKit(tenantId: string, workOrderId: string) {
    return this.workOrderIssue.unlockKit(tenantId, workOrderId);
  }
  issueWorkOrder(
    tenantId: string,
    workOrderId: string,
    input: IssueWorkOrderRequest,
    idempotencyKey?: string,
  ) {
    return this.workOrderIssue.issueWorkOrder(tenantId, workOrderId, input, idempotencyKey);
  }
  unissueWorkOrder(tenantId: string, workOrderId: string, input: UnissueWorkOrderRequest) {
    return this.workOrderIssue.unissueWorkOrder(tenantId, workOrderId, input);
  }
  completeWorkOrder(
    tenantId: string,
    workOrderId: string,
    input: CompleteWorkOrderRequest,
    idempotencyKey?: string,
  ) {
    return this.workOrderFulfillment.completeWorkOrder(
      tenantId,
      workOrderId,
      input,
      idempotencyKey,
    );
  }
  uncompleteWorkOrder(
    tenantId: string,
    workOrderId: string,
    input: UncompleteWorkOrderRequest,
  ) {
    return this.workOrderFulfillment.uncompleteWorkOrder(tenantId, workOrderId, input);
  }
  scrapWorkOrder(
    tenantId: string,
    workOrderId: string,
    input: ScrapWorkOrderRequest,
    idempotencyKey?: string,
  ) {
    return this.workOrderFulfillment.scrapWorkOrder(tenantId, workOrderId, input, idempotencyKey);
  }
  unscrapWorkOrder(tenantId: string, workOrderId: string, input: UnscrapWorkOrderRequest) {
    return this.workOrderFulfillment.unscrapWorkOrder(tenantId, workOrderId, input);
  }
  cancelWorkOrder(tenantId: string, workOrderId: string) {
    return this.workOrderFulfillment.cancelWorkOrder(tenantId, workOrderId);
  }
  completeWorkOrderOperation(
    tenantId: string,
    workOrderId: string,
    operationId: string,
    input: CompleteWorkOrderOperationRequest = {},
  ) {
    return this.workOrderFulfillment.completeWorkOrderOperation(
      tenantId,
      workOrderId,
      operationId,
      input,
    );
  }
  uncompleteWorkOrderOperation(tenantId: string, workOrderId: string, operationId: string) {
    return this.workOrderFulfillment.uncompleteWorkOrderOperation(
      tenantId,
      workOrderId,
      operationId,
    );
  }

  mrpNetRequirements(tenantId: string, input: MrpNetRequirementsRequest) {
    return this.mrp.netRequirements(tenantId, input);
  }
  mrpDemandNetRequirements(tenantId: string, input: MrpDemandNetRequirementsRequest) {
    return this.mrp.demandNetRequirements(tenantId, input);
  }
  createMrpPurchaseOrder(tenantId: string, input: CreateMrpPurchaseOrderRequest) {
    return this.mrp.createPurchaseOrder(tenantId, input);
  }
  createMrpWorkOrders(tenantId: string, input: CreateMrpWorkOrderRequest) {
    return this.mrp.createWorkOrders(tenantId, input);
  }

  listSubcontractOrders(tenantId: string, query: ListSubcontractOrdersQuery = {}) {
    return this.subcontractOrders.listSubcontractOrders(tenantId, query);
  }
  getSubcontractOrder(tenantId: string, id: string) {
    return this.subcontractOrders.getSubcontractOrder(tenantId, id);
  }
  createSubcontractOrder(tenantId: string, input: CreateSubcontractOrderRequest) {
    return this.subcontractOrders.createSubcontractOrder(tenantId, input);
  }
  updateSubcontractOrder(tenantId: string, id: string, input: UpdateSubcontractOrderRequest) {
    return this.subcontractOrders.updateSubcontractOrder(tenantId, id, input);
  }
  deleteSubcontractOrder(tenantId: string, id: string) {
    return this.subcontractOrders.deleteSubcontractOrder(tenantId, id);
  }
  submitSubcontractOrder(tenantId: string, id: string) {
    return this.subcontractOrders.submitSubcontractOrder(tenantId, id);
  }
  applyApprovedSubcontractOrder(tenantId: string, id: string, manager: EntityManager) {
    return this.subcontractOrders.applyApprovedSubcontractOrder(tenantId, id, manager);
  }
  revertSubcontractOrderApproval(tenantId: string, id: string, manager: EntityManager) {
    return this.subcontractOrders.revertSubcontractOrderApproval(tenantId, id, manager);
  }
  issueSubcontractOrder(tenantId: string, id: string, input: IssueSubcontractOrderRequest) {
    return this.subcontractOrderIssue.issueSubcontractOrder(tenantId, id, input);
  }
  unissueSubcontractOrder(tenantId: string, id: string, input: UnissueSubcontractOrderRequest) {
    return this.subcontractOrderIssue.unissueSubcontractOrder(tenantId, id, input);
  }
  receiveSubcontractOrder(tenantId: string, id: string, input: ReceiveSubcontractOrderRequest) {
    return this.subcontractOrderFulfillment.receiveSubcontractOrder(tenantId, id, input);
  }
  unreceiveSubcontractOrder(
    tenantId: string,
    id: string,
    input: UnreceiveSubcontractOrderRequest,
  ) {
    return this.subcontractOrderFulfillment.unreceiveSubcontractOrder(tenantId, id, input);
  }
  cancelSubcontractOrder(tenantId: string, id: string) {
    return this.subcontractOrderFulfillment.cancelSubcontractOrder(tenantId, id);
  }
}
