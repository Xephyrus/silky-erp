import type {
  BomDto,
  ListBomsQuery,
  ListRoutingsQuery,
  ListWorkCentersQuery,
  CapacityCalendarDto,
  CapacityCalendarQuery,
  CapacityLoadDto,
  CapacityLoadQuery,
  CapacityScheduleDto,
  CapacityScheduleRequest,
  CompleteWorkOrderOperationRequest,
  CompleteWorkOrderRequest,
  ScrapWorkOrderRequest,
  UnscrapWorkOrderRequest,
  CreateBomRequest,
  CreateRoutingRequest,
  CreateWorkCenterChangeoverRuleRequest,
  CreateWorkCenterRequest,
  CreateMrpPurchaseOrderRequest,
  CreateMrpPurchaseOrderResultDto,
  CreateMrpWorkOrderRequest,
  CreateMrpWorkOrderResultDto,
  CreateWorkOrderRequest,
  IssueWorkOrderRequest,
  UncompleteWorkOrderRequest,
  UnissueWorkOrderRequest,
  ListWorkOrdersQuery,
  ListSubcontractOrdersQuery,
  CreateSubcontractOrderRequest,
  UpdateSubcontractOrderRequest,
  IssueSubcontractOrderRequest,
  UnissueSubcontractOrderRequest,
  ReceiveSubcontractOrderRequest,
  UnreceiveSubcontractOrderRequest,
  SubcontractOrderDto,
  MrpDemandNetRequirementsDto,
  MrpDemandNetRequirementsRequest,
  MrpNetRequirementsDto,
  MrpNetRequirementsRequest,
  UpdateBomRequest,
  UpdateRoutingRequest,
  UpdateWorkCenterChangeoverRuleRequest,
  UpdateWorkCenterRequest,
  UpdateWorkOrderRequest,
  RoutingDto,
  WorkCenterChangeoverRuleDto,
  WorkCenterDto,
  WorkOrderDto,
  WorkOrderKitStatusDto,
} from '@silky/contracts';
import { apiDelete, apiGet, apiPost, apiPut, requestPaged } from './client';

function workOrderListQuery(params?: ListWorkOrdersQuery): string {
  if (!params) return '';
  const q = new URLSearchParams();
  if (params.page != null) q.set('page', String(params.page));
  if (params.pageSize != null) q.set('pageSize', String(params.pageSize));
  if (params.search) q.set('search', params.search);
  if (params.status) q.set('status', params.status);
  if (params.itemId) q.set('itemId', params.itemId);
  if (params.warehouseId) q.set('warehouseId', params.warehouseId);
  const s = q.toString();
  return s ? `?${s}` : '';
}

function bomListQuery(params?: ListBomsQuery): string {
  const q = new URLSearchParams();
  if (params?.page != null) q.set('page', String(params.page));
  if (params?.pageSize != null) q.set('pageSize', String(params.pageSize));
  const s = q.toString();
  return s ? `?${s}` : '';
}

function workCenterListQuery(params?: ListWorkCentersQuery): string {
  const q = new URLSearchParams();
  if (params?.page != null) q.set('page', String(params.page));
  if (params?.pageSize != null) q.set('pageSize', String(params.pageSize));
  const s = q.toString();
  return s ? `?${s}` : '';
}

function capacityQuery(params?: CapacityLoadQuery | CapacityCalendarQuery): string {
  if (!params) return '';
  const q = new URLSearchParams();
  if ('startDate' in params && params.startDate) {
    q.set('startDate', params.startDate);
  }
  if (params.horizonDays != null) q.set('horizonDays', String(params.horizonDays));
  if (params.warehouseId) q.set('warehouseId', params.warehouseId);
  const s = q.toString();
  return s ? `?${s}` : '';
}

function routingListQuery(params?: ListRoutingsQuery): string {
  const q = new URLSearchParams();
  if (params?.page != null) q.set('page', String(params.page));
  if (params?.pageSize != null) q.set('pageSize', String(params.pageSize));
  const s = q.toString();
  return s ? `?${s}` : '';
}

function subcontractListQuery(params?: ListSubcontractOrdersQuery): string {
  if (!params) return '';
  const q = new URLSearchParams();
  if (params.page != null) q.set('page', String(params.page));
  if (params.pageSize != null) q.set('pageSize', String(params.pageSize));
  if (params.search) q.set('search', params.search);
  if (params.status) q.set('status', params.status);
  if (params.vendorId) q.set('vendorId', params.vendorId);
  if (params.itemId) q.set('itemId', params.itemId);
  if (params.warehouseId) q.set('warehouseId', params.warehouseId);
  const s = q.toString();
  return s ? `?${s}` : '';
}

export const bomApi = {
  list: (params?: ListBomsQuery) => requestPaged<BomDto>(`/boms${bomListQuery(params)}`),
  get: (id: string) => apiGet<BomDto>(`/boms/${id}`),
  create: (body: CreateBomRequest) => apiPost<BomDto>('/boms', body),
  update: (id: string, body: UpdateBomRequest) => apiPut<BomDto>(`/boms/${id}`, body),
  delete: (id: string) => apiDelete(`/boms/${id}`),
};

export const workCenterApi = {
  list: (params?: ListWorkCentersQuery) =>
    requestPaged<WorkCenterDto>(`/work-centers${workCenterListQuery(params)}`),
  get: (id: string) => apiGet<WorkCenterDto>(`/work-centers/${id}`),
  create: (body: CreateWorkCenterRequest) => apiPost<WorkCenterDto>('/work-centers', body),
  update: (id: string, body: UpdateWorkCenterRequest) =>
    apiPut<WorkCenterDto>(`/work-centers/${id}`, body),
  delete: (id: string) => apiDelete(`/work-centers/${id}`),
  listChangeoverRules: (id: string) =>
    apiGet<WorkCenterChangeoverRuleDto[]>(`/work-centers/${id}/changeover-rules`),
  createChangeoverRule: (id: string, body: CreateWorkCenterChangeoverRuleRequest) =>
    apiPost<WorkCenterChangeoverRuleDto>(`/work-centers/${id}/changeover-rules`, body),
  updateChangeoverRule: (id: string, ruleId: string, body: UpdateWorkCenterChangeoverRuleRequest) =>
    apiPut<WorkCenterChangeoverRuleDto>(`/work-centers/${id}/changeover-rules/${ruleId}`, body),
  deleteChangeoverRule: (id: string, ruleId: string) =>
    apiDelete(`/work-centers/${id}/changeover-rules/${ruleId}`),
};

export const capacityApi = {
  load: (params?: CapacityLoadQuery) =>
    apiGet<CapacityLoadDto>(`/capacity/load${capacityQuery(params)}`),
  calendar: (params?: CapacityCalendarQuery) =>
    apiGet<CapacityCalendarDto>(`/capacity/calendar${capacityQuery(params)}`),
  schedule: (body: CapacityScheduleRequest = {}) =>
    apiPost<CapacityScheduleDto>('/capacity/schedule', body),
};

export const routingApi = {
  list: (params?: ListRoutingsQuery) =>
    requestPaged<RoutingDto>(`/routings${routingListQuery(params)}`),
  get: (id: string) => apiGet<RoutingDto>(`/routings/${id}`),
  create: (body: CreateRoutingRequest) => apiPost<RoutingDto>('/routings', body),
  update: (id: string, body: UpdateRoutingRequest) => apiPut<RoutingDto>(`/routings/${id}`, body),
  delete: (id: string) => apiDelete(`/routings/${id}`),
};

export const workOrderApi = {
  list: (params?: ListWorkOrdersQuery) =>
    requestPaged<WorkOrderDto>(`/work-orders${workOrderListQuery(params)}`),
  get: (id: string) => apiGet<WorkOrderDto>(`/work-orders/${id}`),
  create: (body: CreateWorkOrderRequest) => apiPost<WorkOrderDto>('/work-orders', body),
  update: (id: string, body: UpdateWorkOrderRequest) =>
    apiPut<WorkOrderDto>(`/work-orders/${id}`, body),
  delete: (id: string) => apiDelete(`/work-orders/${id}`),
  submit: (id: string) => apiPost<WorkOrderDto>(`/work-orders/${id}/submit`, {}),
  release: (id: string) => apiPost<WorkOrderDto>(`/work-orders/${id}/release`, {}),
  issue: (id: string, body: IssueWorkOrderRequest) =>
    apiPost<WorkOrderDto>(`/work-orders/${id}/issue`, body),
  unissue: (id: string, body: UnissueWorkOrderRequest) =>
    apiPost<WorkOrderDto>(`/work-orders/${id}/unissue`, body),
  kitStatus: (id: string) => apiGet<WorkOrderKitStatusDto>(`/work-orders/${id}/kit-status`),
  lockKit: (id: string) => apiPost<WorkOrderDto>(`/work-orders/${id}/kit-lock`, {}),
  unlockKit: (id: string) => apiPost<WorkOrderDto>(`/work-orders/${id}/kit-unlock`, {}),
  complete: (id: string, body: CompleteWorkOrderRequest) =>
    apiPost<WorkOrderDto>(`/work-orders/${id}/complete`, body),
  uncomplete: (id: string, body: UncompleteWorkOrderRequest) =>
    apiPost<WorkOrderDto>(`/work-orders/${id}/uncomplete`, body),
  scrap: (id: string, body: ScrapWorkOrderRequest) =>
    apiPost<WorkOrderDto>(`/work-orders/${id}/scrap`, body),
  unscrap: (id: string, body: UnscrapWorkOrderRequest) =>
    apiPost<WorkOrderDto>(`/work-orders/${id}/unscrap`, body),
  cancel: (id: string) => apiPost<WorkOrderDto>(`/work-orders/${id}/cancel`, {}),
  completeOperation: (
    id: string,
    operationId: string,
    body: CompleteWorkOrderOperationRequest = {},
  ) => apiPost<WorkOrderDto>(`/work-orders/${id}/operations/${operationId}/complete`, body),
  uncompleteOperation: (id: string, operationId: string) =>
    apiPost<WorkOrderDto>(`/work-orders/${id}/operations/${operationId}/uncomplete`, {}),
};

export const subcontractOrderApi = {
  list: (params?: ListSubcontractOrdersQuery) =>
    requestPaged<SubcontractOrderDto>(`/subcontract-orders${subcontractListQuery(params)}`),
  get: (id: string) => apiGet<SubcontractOrderDto>(`/subcontract-orders/${id}`),
  create: (body: CreateSubcontractOrderRequest) =>
    apiPost<SubcontractOrderDto>('/subcontract-orders', body),
  update: (id: string, body: UpdateSubcontractOrderRequest) =>
    apiPut<SubcontractOrderDto>(`/subcontract-orders/${id}`, body),
  delete: (id: string) => apiDelete(`/subcontract-orders/${id}`),
  submit: (id: string) => apiPost<SubcontractOrderDto>(`/subcontract-orders/${id}/submit`, {}),
  issue: (id: string, body: IssueSubcontractOrderRequest) =>
    apiPost<SubcontractOrderDto>(`/subcontract-orders/${id}/issue`, body),
  unissue: (id: string, body: UnissueSubcontractOrderRequest) =>
    apiPost<SubcontractOrderDto>(`/subcontract-orders/${id}/unissue`, body),
  receive: (id: string, body: ReceiveSubcontractOrderRequest) =>
    apiPost<SubcontractOrderDto>(`/subcontract-orders/${id}/receive`, body),
  unreceive: (id: string, body: UnreceiveSubcontractOrderRequest) =>
    apiPost<SubcontractOrderDto>(`/subcontract-orders/${id}/unreceive`, body),
  cancel: (id: string) => apiPost<SubcontractOrderDto>(`/subcontract-orders/${id}/cancel`, {}),
};

export const mrpApi = {
  netRequirements: (body: MrpNetRequirementsRequest) =>
    apiPost<MrpNetRequirementsDto>('/mrp/net-requirements', body),
  demandNetRequirements: (body: MrpDemandNetRequirementsRequest) =>
    apiPost<MrpDemandNetRequirementsDto>('/mrp/demand-net-requirements', body),
  createPurchaseOrder: (body: CreateMrpPurchaseOrderRequest) =>
    apiPost<CreateMrpPurchaseOrderResultDto>('/mrp/purchase-orders', body),
  createWorkOrders: (body: CreateMrpWorkOrderRequest) =>
    apiPost<CreateMrpWorkOrderResultDto>('/mrp/work-orders', body),
};
