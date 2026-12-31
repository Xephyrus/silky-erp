import type {
  AdjustStockRequest,
  CreateItemRequest,
  CreateStocktakeRequest,
  CreateStockTransferRequest,
  CreateLotRequest,
  CreateWarehouseBinRequest,
  CreateWarehouseRequest,
  ListLotsQuery,
  LotDto,
  ItemDto,
  DecideQualityInspectionRequest,
  UndoQualityInspectionRequest,
  ListMasterQuery,
  ListQualityInspectionsQuery,
  ListSerialNumbersQuery,
  QualityInspectionDto,
  SerialNumberDto,
  ListReorderSuggestionsQuery,
  ListStockLevelsQuery,
  ListStockMovementsQuery,
  ListStocktakesQuery,
  ListStockTransfersQuery,
  ReceiveStockTransferRequest,
  UnissueStockTransferRequest,
  UnreceiveStockTransferRequest,
  ReorderSuggestionDto,
  StockLevelDto,
  StockMovementDto,
  StocktakeDto,
  StockTransferDto,
  TransferStockRequest,
  TransferStockResult,
  UpdateStocktakeRequest,
  UpdateStockTransferRequest,
  UpdateItemRequest,
  UpdateLotRequest,
  UpdateWarehouseBinRequest,
  UpdateWarehouseRequest,
  WarehouseBinDto,
  WarehouseDto,
} from '@silky/contracts';
import { apiDelete, apiGet, apiPost, apiPut, requestPaged } from './client';

function qualityListQuery(params?: ListQualityInspectionsQuery): string {
  const q = new URLSearchParams();
  if (params?.page != null) q.set('page', String(params.page));
  if (params?.pageSize != null) q.set('pageSize', String(params.pageSize));
  if (params?.status) q.set('status', params.status);
  if (params?.sourceType) q.set('sourceType', params.sourceType);
  if (params?.sourceId) q.set('sourceId', params.sourceId);
  if (params?.itemId) q.set('itemId', params.itemId);
  if (params?.warehouseId) q.set('warehouseId', params.warehouseId);
  const s = q.toString();
  return s ? `?${s}` : '';
}

function serialListQuery(params?: ListSerialNumbersQuery): string {
  const q = new URLSearchParams();
  if (params?.page != null) q.set('page', String(params.page));
  if (params?.pageSize != null) q.set('pageSize', String(params.pageSize));
  if (params?.status) q.set('status', params.status);
  if (params?.itemId) q.set('itemId', params.itemId);
  if (params?.warehouseId) q.set('warehouseId', params.warehouseId);
  if (params?.code) q.set('code', params.code);
  const s = q.toString();
  return s ? `?${s}` : '';
}

function stocktakeListQuery(params?: ListStocktakesQuery): string {
  const q = new URLSearchParams();
  if (params?.page != null) q.set('page', String(params.page));
  if (params?.pageSize != null) q.set('pageSize', String(params.pageSize));
  if (params?.status) q.set('status', params.status);
  if (params?.number) q.set('number', params.number);
  if (params?.warehouseId) q.set('warehouseId', params.warehouseId);
  if (params?.from) q.set('from', params.from);
  if (params?.to) q.set('to', params.to);
  const s = q.toString();
  return s ? `?${s}` : '';
}

function stockTransferListQuery(params?: ListStockTransfersQuery): string {
  const q = new URLSearchParams();
  if (params?.page != null) q.set('page', String(params.page));
  if (params?.pageSize != null) q.set('pageSize', String(params.pageSize));
  if (params?.status) q.set('status', params.status);
  if (params?.number) q.set('number', params.number);
  if (params?.fromWarehouseId) q.set('fromWarehouseId', params.fromWarehouseId);
  if (params?.toWarehouseId) q.set('toWarehouseId', params.toWarehouseId);
  if (params?.from) q.set('from', params.from);
  if (params?.to) q.set('to', params.to);
  const s = q.toString();
  return s ? `?${s}` : '';
}

function masterListQuery(params?: ListMasterQuery): string {
  const q = new URLSearchParams();
  if (params?.deletedOnly) q.set('deletedOnly', 'true');
  if (params?.page != null) q.set('page', String(params.page));
  if (params?.pageSize != null) q.set('pageSize', String(params.pageSize));
  const s = q.toString();
  return s ? `?${s}` : '';
}

function stockLevelsQuery(params?: ListStockLevelsQuery): string {
  const q = new URLSearchParams();
  if (params?.itemId) q.set('itemId', params.itemId);
  if (params?.warehouseId) q.set('warehouseId', params.warehouseId);
  if (params?.binId) q.set('binId', params.binId);
  if (params?.lotCode !== undefined) q.set('lotCode', params.lotCode);
  if (params?.page != null) q.set('page', String(params.page));
  if (params?.pageSize != null) q.set('pageSize', String(params.pageSize));
  const s = q.toString();
  return s ? `?${s}` : '';
}

function lotsListQuery(params?: ListLotsQuery): string {
  const q = new URLSearchParams();
  if (params?.itemId) q.set('itemId', params.itemId);
  if (params?.status) q.set('status', params.status);
  if (params?.code !== undefined) q.set('code', params.code);
  if (params?.deletedOnly) q.set('deletedOnly', 'true');
  if (params?.page != null) q.set('page', String(params.page));
  if (params?.pageSize != null) q.set('pageSize', String(params.pageSize));
  const s = q.toString();
  return s ? `?${s}` : '';
}

function reorderSuggestionsQuery(params?: ListReorderSuggestionsQuery): string {
  const q = new URLSearchParams();
  if (params?.warehouseId) q.set('warehouseId', params.warehouseId);
  if (params?.page != null) q.set('page', String(params.page));
  if (params?.pageSize != null) q.set('pageSize', String(params.pageSize));
  const s = q.toString();
  return s ? `?${s}` : '';
}

function movementListQuery(params?: ListStockMovementsQuery): string {
  const q = new URLSearchParams();
  if (params?.page != null) q.set('page', String(params.page));
  if (params?.pageSize != null) q.set('pageSize', String(params.pageSize));
  if (params?.itemId) q.set('itemId', params.itemId);
  if (params?.warehouseId) q.set('warehouseId', params.warehouseId);
  if (params?.binId) q.set('binId', params.binId);
  if (params?.lotCode !== undefined) q.set('lotCode', params.lotCode);
  if (params?.type) q.set('type', params.type);
  if (params?.from) q.set('from', params.from);
  if (params?.to) q.set('to', params.to);
  const s = q.toString();
  return s ? `?${s}` : '';
}

export const inventoryApi = {
  listItems: (params?: ListMasterQuery) =>
    requestPaged<ItemDto>(`/items${masterListQuery(params)}`),
  getItem: (id: string) => apiGet<ItemDto>(`/items/${id}`),
  createItem: (body: CreateItemRequest) => apiPost<ItemDto>('/items', body),
  updateItem: (id: string, body: UpdateItemRequest) => apiPut<ItemDto>(`/items/${id}`, body),
  deleteItem: (id: string) => apiDelete(`/items/${id}`),
  restoreItem: (id: string) => apiPost<ItemDto>(`/items/${id}/restore`, {}),
  listWarehouses: (params?: ListMasterQuery) =>
    requestPaged<WarehouseDto>(`/warehouses${masterListQuery(params)}`),
  getWarehouse: (id: string) => apiGet<WarehouseDto>(`/warehouses/${id}`),
  createWarehouse: (body: CreateWarehouseRequest) => apiPost<WarehouseDto>('/warehouses', body),
  updateWarehouse: (id: string, body: UpdateWarehouseRequest) =>
    apiPut<WarehouseDto>(`/warehouses/${id}`, body),
  deleteWarehouse: (id: string) => apiDelete(`/warehouses/${id}`),
  restoreWarehouse: (id: string) => apiPost<WarehouseDto>(`/warehouses/${id}/restore`, {}),
  listWarehouseBins: (warehouseId: string) =>
    apiGet<WarehouseBinDto[]>(`/warehouses/${warehouseId}/bins`),
  createWarehouseBin: (warehouseId: string, body: CreateWarehouseBinRequest) =>
    apiPost<WarehouseBinDto>(`/warehouses/${warehouseId}/bins`, body),
  updateWarehouseBin: (warehouseId: string, binId: string, body: UpdateWarehouseBinRequest) =>
    apiPut<WarehouseBinDto>(`/warehouses/${warehouseId}/bins/${binId}`, body),
  deleteWarehouseBin: (warehouseId: string, binId: string) =>
    apiDelete(`/warehouses/${warehouseId}/bins/${binId}`),
  listLots: (params?: ListLotsQuery) => requestPaged<LotDto>(`/lots${lotsListQuery(params)}`),
  getLot: (id: string) => apiGet<LotDto>(`/lots/${id}`),
  createLot: (body: CreateLotRequest) => apiPost<LotDto>('/lots', body),
  updateLot: (id: string, body: UpdateLotRequest) => apiPut<LotDto>(`/lots/${id}`, body),
  deleteLot: (id: string) => apiDelete(`/lots/${id}`),
  restoreLot: (id: string) => apiPost<LotDto>(`/lots/${id}/restore`, {}),
  listStockLevels: (params?: ListStockLevelsQuery) =>
    requestPaged<StockLevelDto>(`/stock-levels${stockLevelsQuery(params)}`),
  listReorderSuggestions: (params?: ListReorderSuggestionsQuery) =>
    requestPaged<ReorderSuggestionDto>(
      `/stock-reorder-suggestions${reorderSuggestionsQuery(params)}`,
    ),
  listMovements: (params?: ListStockMovementsQuery) =>
    requestPaged<StockMovementDto>(`/stock-movements${movementListQuery(params)}`),
  adjustStock: (body: AdjustStockRequest) => apiPost<StockLevelDto>('/stock-adjustments', body),
  transferStock: (body: TransferStockRequest) =>
    apiPost<TransferStockResult>('/stock-transfers', body),
  listQualityInspections: (params?: ListQualityInspectionsQuery) =>
    requestPaged<QualityInspectionDto>(`/quality-inspections${qualityListQuery(params)}`),
  getQualityInspection: (id: string) => apiGet<QualityInspectionDto>(`/quality-inspections/${id}`),
  passQualityInspection: (id: string, body: DecideQualityInspectionRequest = {}) =>
    apiPost<QualityInspectionDto>(`/quality-inspections/${id}/pass`, body),
  failQualityInspection: (id: string, body: DecideQualityInspectionRequest = {}) =>
    apiPost<QualityInspectionDto>(`/quality-inspections/${id}/fail`, body),
  undoPassQualityInspection: (id: string, body: UndoQualityInspectionRequest = {}) =>
    apiPost<QualityInspectionDto>(`/quality-inspections/${id}/undo-pass`, body),
  undoFailQualityInspection: (id: string, body: UndoQualityInspectionRequest = {}) =>
    apiPost<QualityInspectionDto>(`/quality-inspections/${id}/undo-fail`, body),
  listSerialNumbers: (params?: ListSerialNumbersQuery) =>
    requestPaged<SerialNumberDto>(`/serial-numbers${serialListQuery(params)}`),
  getSerialNumber: (id: string) => apiGet<SerialNumberDto>(`/serial-numbers/${id}`),
};

export const stocktakeApi = {
  list: (params?: ListStocktakesQuery) =>
    requestPaged<StocktakeDto>(`/stocktakes${stocktakeListQuery(params)}`),
  create: (body: CreateStocktakeRequest) => apiPost<StocktakeDto>('/stocktakes', body),
  update: (id: string, body: UpdateStocktakeRequest) =>
    apiPut<StocktakeDto>(`/stocktakes/${id}`, body),
  delete: (id: string) => apiDelete(`/stocktakes/${id}`),
  submit: (id: string) => apiPost<StocktakeDto>(`/stocktakes/${id}/submit`, {}),
  cancel: (id: string) => apiPost<StocktakeDto>(`/stocktakes/${id}/cancel`, {}),
  refreshSystem: (id: string) => apiPost<StocktakeDto>(`/stocktakes/${id}/refresh-system`, {}),
  post: (id: string) => apiPost<StocktakeDto>(`/stocktakes/${id}/post`, {}),
  unpost: (id: string) => apiPost<StocktakeDto>(`/stocktakes/${id}/unpost`, {}),
};

export const stockTransferOrderApi = {
  list: (params?: ListStockTransfersQuery) =>
    requestPaged<StockTransferDto>(`/stock-transfer-orders${stockTransferListQuery(params)}`),
  create: (body: CreateStockTransferRequest) =>
    apiPost<StockTransferDto>('/stock-transfer-orders', body),
  update: (id: string, body: UpdateStockTransferRequest) =>
    apiPut<StockTransferDto>(`/stock-transfer-orders/${id}`, body),
  delete: (id: string) => apiDelete(`/stock-transfer-orders/${id}`),
  submit: (id: string) => apiPost<StockTransferDto>(`/stock-transfer-orders/${id}/submit`, {}),
  issue: (id: string) => apiPost<StockTransferDto>(`/stock-transfer-orders/${id}/issue`, {}),
  receive: (id: string, body: ReceiveStockTransferRequest = {}) =>
    apiPost<StockTransferDto>(`/stock-transfer-orders/${id}/receive`, body),
  unreceive: (id: string, body: UnreceiveStockTransferRequest = {}) =>
    apiPost<StockTransferDto>(`/stock-transfer-orders/${id}/unreceive`, body),
  unissue: (id: string, body: UnissueStockTransferRequest = {}) =>
    apiPost<StockTransferDto>(`/stock-transfer-orders/${id}/unissue`, body),
  cancel: (id: string) => apiPost<StockTransferDto>(`/stock-transfer-orders/${id}/cancel`, {}),
};
