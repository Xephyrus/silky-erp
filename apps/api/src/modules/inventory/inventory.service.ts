import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import type { LotStatus } from '@silky/common';
import type {
  AdjustStockRequest,
  CreateItemRequest,
  CreateLotRequest,
  CreateStockTransferRequest,
  CreateStocktakeRequest,
  CreateWarehouseBinRequest,
  CreateWarehouseRequest,
  DecideQualityInspectionRequest,
  ListLotsQuery,
  ListMasterQuery,
  ListQualityInspectionsQuery,
  ListReorderSuggestionsQuery,
  ListSerialNumbersQuery,
  ListStockLevelsQuery,
  ListStockMovementsQuery,
  ListStockTransfersQuery,
  ListStocktakesQuery,
  ReceiveStockTransferRequest,
  TransferStockRequest,
  UpdateItemRequest,
  UpdateLotRequest,
  UpdateStockTransferRequest,
  UpdateStocktakeRequest,
  UpdateWarehouseBinRequest,
  UpdateWarehouseRequest,
} from '@silky/contracts';
import { InventoryMasterService } from './inventory-master.service.js';
import {
  QualityInspectionService,
  type QualityHoldInboundInput,
} from './quality-inspection.service.js';
import {
  SerialNumberService,
  type SerialInboundInput,
  type SerialOutboundInput,
} from './serial-number.service.js';
import {
  StockEngineService,
  type StockAdjustInput,
} from './stock-engine.service.js';
import { StockTransferService } from './stock-transfer.service.js';
import { StocktakeService } from './stocktake.service.js';

export type {
  StockAdjustInput,
  QualityHoldInboundInput,
  SerialInboundInput,
  SerialOutboundInput,
};

@Injectable()
export class InventoryService {
  constructor(
    private readonly master: InventoryMasterService,
    private readonly engine: StockEngineService,
    private readonly transfer: StockTransferService,
    private readonly stocktake: StocktakeService,
    private readonly quality: QualityInspectionService,
    private readonly serials: SerialNumberService,
  ) {}

  // --- queries ---
  listStockLevels(
    tenantId: string,
    query: ListStockLevelsQuery = {},
  ): ReturnType<StockEngineService['listStockLevels']> {
    return this.engine.listStockLevels(tenantId, query);
  }
  listAllStockLevels(
    tenantId: string,
    query: ListStockLevelsQuery = {},
  ): ReturnType<StockEngineService['listAllStockLevels']> {
    return this.engine.listAllStockLevels(tenantId, query);
  }
  listReorderSuggestions(
    tenantId: string,
    query: ListReorderSuggestionsQuery = {},
  ): ReturnType<InventoryMasterService['listReorderSuggestions']> {
    return this.master.listReorderSuggestions(tenantId, query);
  }
  countReorderSuggestions(
    tenantId: string,
    query: ListReorderSuggestionsQuery = {},
  ): ReturnType<InventoryMasterService['countReorderSuggestions']> {
    return this.master.countReorderSuggestions(tenantId, query);
  }
  listMovements(
    tenantId: string,
    query: ListStockMovementsQuery = {},
  ): ReturnType<StockEngineService['listMovements']> {
    return this.engine.listMovements(tenantId, query);
  }

  // --- master ---
  listItems(
    tenantId: string,
    query: ListMasterQuery = {},
  ): ReturnType<InventoryMasterService['listItems']> {
    return this.master.listItems(tenantId, query);
  }
  getItem(
    tenantId: string,
    itemId: string,
  ): ReturnType<InventoryMasterService['getItem']> {
    return this.master.getItem(tenantId, itemId);
  }
  createItem(
    tenantId: string,
    input: CreateItemRequest,
  ): ReturnType<InventoryMasterService['createItem']> {
    return this.master.createItem(tenantId, input);
  }
  updateItem(
    tenantId: string,
    itemId: string,
    input: UpdateItemRequest,
  ): ReturnType<InventoryMasterService['updateItem']> {
    return this.master.updateItem(tenantId, itemId, input);
  }
  deleteItem(
    tenantId: string,
    itemId: string,
  ): ReturnType<InventoryMasterService['deleteItem']> {
    return this.master.deleteItem(tenantId, itemId);
  }
  restoreItem(
    tenantId: string,
    itemId: string,
  ): ReturnType<InventoryMasterService['restoreItem']> {
    return this.master.restoreItem(tenantId, itemId);
  }
  listWarehouses(
    tenantId: string,
    query: ListMasterQuery = {},
  ): ReturnType<InventoryMasterService['listWarehouses']> {
    return this.master.listWarehouses(tenantId, query);
  }
  getWarehouse(
    tenantId: string,
    warehouseId: string,
  ): ReturnType<InventoryMasterService['getWarehouse']> {
    return this.master.getWarehouse(tenantId, warehouseId);
  }
  createWarehouse(
    tenantId: string,
    input: CreateWarehouseRequest,
  ): ReturnType<InventoryMasterService['createWarehouse']> {
    return this.master.createWarehouse(tenantId, input);
  }
  updateWarehouse(
    tenantId: string,
    warehouseId: string,
    input: UpdateWarehouseRequest,
  ): ReturnType<InventoryMasterService['updateWarehouse']> {
    return this.master.updateWarehouse(tenantId, warehouseId, input);
  }
  deleteWarehouse(
    tenantId: string,
    warehouseId: string,
  ): ReturnType<InventoryMasterService['deleteWarehouse']> {
    return this.master.deleteWarehouse(tenantId, warehouseId);
  }
  restoreWarehouse(
    tenantId: string,
    warehouseId: string,
  ): ReturnType<InventoryMasterService['restoreWarehouse']> {
    return this.master.restoreWarehouse(tenantId, warehouseId);
  }
  listWarehouseBins(
    tenantId: string,
    warehouseId: string,
  ): ReturnType<InventoryMasterService['listWarehouseBins']> {
    return this.master.listWarehouseBins(tenantId, warehouseId);
  }
  createWarehouseBin(
    tenantId: string,
    warehouseId: string,
    input: CreateWarehouseBinRequest,
  ): ReturnType<InventoryMasterService['createWarehouseBin']> {
    return this.master.createWarehouseBin(tenantId, warehouseId, input);
  }
  updateWarehouseBin(
    tenantId: string,
    warehouseId: string,
    binId: string,
    input: UpdateWarehouseBinRequest,
  ): ReturnType<InventoryMasterService['updateWarehouseBin']> {
    return this.master.updateWarehouseBin(tenantId, warehouseId, binId, input);
  }
  deleteWarehouseBin(
    tenantId: string,
    warehouseId: string,
    binId: string,
  ): ReturnType<InventoryMasterService['deleteWarehouseBin']> {
    return this.master.deleteWarehouseBin(tenantId, warehouseId, binId);
  }
  listLots(
    tenantId: string,
    query: ListLotsQuery = {},
  ): ReturnType<InventoryMasterService['listLots']> {
    return this.master.listLots(tenantId, query);
  }
  getLot(
    tenantId: string,
    lotId: string,
  ): ReturnType<InventoryMasterService['getLot']> {
    return this.master.getLot(tenantId, lotId);
  }
  createLot(
    tenantId: string,
    input: CreateLotRequest,
  ): ReturnType<InventoryMasterService['createLot']> {
    return this.master.createLot(tenantId, input);
  }
  updateLot(
    tenantId: string,
    lotId: string,
    input: UpdateLotRequest,
  ): ReturnType<InventoryMasterService['updateLot']> {
    return this.master.updateLot(tenantId, lotId, input);
  }
  deleteLot(
    tenantId: string,
    lotId: string,
  ): ReturnType<InventoryMasterService['deleteLot']> {
    return this.master.deleteLot(tenantId, lotId);
  }
  restoreLot(
    tenantId: string,
    lotId: string,
  ): ReturnType<InventoryMasterService['restoreLot']> {
    return this.master.restoreLot(tenantId, lotId);
  }
  ensureLot(
    tenantId: string,
    itemId: string,
    code: string | null | undefined,
    extras?: {
      expiryDate?: string | null;
      status?: LotStatus;
      notes?: string | null;
    },
    manager?: EntityManager,
  ): ReturnType<InventoryMasterService['ensureLot']> {
    return this.master.ensureLot(tenantId, itemId, code, extras, manager);
  }
  assertWarehouse(
    tenantId: string,
    warehouseId: string,
  ): ReturnType<InventoryMasterService['assertWarehouse']> {
    return this.master.assertWarehouse(tenantId, warehouseId);
  }
  assertFulfillmentWarehouse(
    tenantId: string,
    warehouseId: string,
  ): ReturnType<InventoryMasterService['assertFulfillmentWarehouse']> {
    return this.master.assertFulfillmentWarehouse(tenantId, warehouseId);
  }
  ensureTransitWarehouse(
    tenantId: string,
    manager?: EntityManager,
  ): ReturnType<InventoryMasterService['ensureTransitWarehouse']> {
    return this.master.ensureTransitWarehouse(tenantId, manager);
  }
  assertBin(
    tenantId: string,
    warehouseId: string,
    binId: string,
  ): ReturnType<InventoryMasterService['assertBin']> {
    return this.master.assertBin(tenantId, warehouseId, binId);
  }
  getDefaultBin(
    tenantId: string,
    warehouseId: string,
    manager?: EntityManager,
  ): ReturnType<InventoryMasterService['getDefaultBin']> {
    return this.master.getDefaultBin(tenantId, warehouseId, manager);
  }
  normalizeLotCode(
    lotCode?: string | null,
  ): ReturnType<InventoryMasterService['normalizeLotCode']> {
    return this.master.normalizeLotCode(lotCode);
  }
  assertItem(
    tenantId: string,
    itemId: string,
    options?: { requireActive?: boolean },
  ): ReturnType<InventoryMasterService['assertItem']> {
    return this.master.assertItem(tenantId, itemId, options);
  }

  // --- engine ---
  adjustStock(
    input: StockAdjustInput,
  ): ReturnType<StockEngineService['adjustStock']> {
    return this.engine.adjustStock(input);
  }
  adjustStockManual(
    tenantId: string,
    input: AdjustStockRequest,
  ): ReturnType<StockEngineService['adjustStockManual']> {
    return this.engine.adjustStockManual(tenantId, input);
  }
  reserveStock(
    input: Parameters<StockEngineService['reserveStock']>[0],
  ): ReturnType<StockEngineService['reserveStock']> {
    return this.engine.reserveStock(input);
  }
  releaseReservation(
    input: Parameters<StockEngineService['releaseReservation']>[0],
  ): ReturnType<StockEngineService['releaseReservation']> {
    return this.engine.releaseReservation(input);
  }
  reversePriorInbound(
    input: Parameters<StockEngineService['reversePriorInbound']>[0],
  ): ReturnType<StockEngineService['reversePriorInbound']> {
    return this.engine.reversePriorInbound(input);
  }
  reversePriorOutbound(
    input: Parameters<StockEngineService['reversePriorOutbound']>[0],
  ): ReturnType<StockEngineService['reversePriorOutbound']> {
    return this.engine.reversePriorOutbound(input);
  }

  // --- transfer ---
  transferStock(
    tenantId: string,
    input: TransferStockRequest,
  ): ReturnType<StockTransferService['transferStock']> {
    return this.transfer.transferStock(tenantId, input);
  }
  listStockTransfers(
    tenantId: string,
    query: ListStockTransfersQuery = {},
  ): ReturnType<StockTransferService['listStockTransfers']> {
    return this.transfer.listStockTransfers(tenantId, query);
  }
  getStockTransfer(
    tenantId: string,
    transferId: string,
  ): ReturnType<StockTransferService['getStockTransfer']> {
    return this.transfer.getStockTransfer(tenantId, transferId);
  }
  createStockTransfer(
    tenantId: string,
    input: CreateStockTransferRequest,
  ): ReturnType<StockTransferService['createStockTransfer']> {
    return this.transfer.createStockTransfer(tenantId, input);
  }
  updateStockTransfer(
    tenantId: string,
    transferId: string,
    input: UpdateStockTransferRequest,
  ): ReturnType<StockTransferService['updateStockTransfer']> {
    return this.transfer.updateStockTransfer(tenantId, transferId, input);
  }
  deleteStockTransfer(
    tenantId: string,
    transferId: string,
  ): ReturnType<StockTransferService['deleteStockTransfer']> {
    return this.transfer.deleteStockTransfer(tenantId, transferId);
  }
  cancelStockTransfer(
    tenantId: string,
    transferId: string,
  ): ReturnType<StockTransferService['cancelStockTransfer']> {
    return this.transfer.cancelStockTransfer(tenantId, transferId);
  }
  submitStockTransfer(
    tenantId: string,
    transferId: string,
  ): ReturnType<StockTransferService['submitStockTransfer']> {
    return this.transfer.submitStockTransfer(tenantId, transferId);
  }
  issueStockTransfer(
    tenantId: string,
    transferId: string,
  ): ReturnType<StockTransferService['issueStockTransfer']> {
    return this.transfer.issueStockTransfer(tenantId, transferId);
  }
  applyApprovedStockTransfer(
    tenantId: string,
    transferId: string,
    manager: EntityManager,
  ): ReturnType<StockTransferService['applyApprovedStockTransfer']> {
    return this.transfer.applyApprovedStockTransfer(tenantId, transferId, manager);
  }
  revertStockTransferApproval(
    tenantId: string,
    transferId: string,
    manager: EntityManager,
  ): ReturnType<StockTransferService['revertStockTransferApproval']> {
    return this.transfer.revertStockTransferApproval(tenantId, transferId, manager);
  }
  receiveStockTransfer(
    tenantId: string,
    transferId: string,
    input: ReceiveStockTransferRequest,
  ): ReturnType<StockTransferService['receiveStockTransfer']> {
    return this.transfer.receiveStockTransfer(tenantId, transferId, input);
  }

  // --- stocktake ---
  listStocktakes(
    tenantId: string,
    query: ListStocktakesQuery = {},
  ): ReturnType<StocktakeService['listStocktakes']> {
    return this.stocktake.listStocktakes(tenantId, query);
  }
  getStocktake(
    tenantId: string,
    stocktakeId: string,
  ): ReturnType<StocktakeService['getStocktake']> {
    return this.stocktake.getStocktake(tenantId, stocktakeId);
  }
  createStocktake(
    tenantId: string,
    input: CreateStocktakeRequest,
  ): ReturnType<StocktakeService['createStocktake']> {
    return this.stocktake.createStocktake(tenantId, input);
  }
  updateStocktake(
    tenantId: string,
    stocktakeId: string,
    input: UpdateStocktakeRequest,
  ): ReturnType<StocktakeService['updateStocktake']> {
    return this.stocktake.updateStocktake(tenantId, stocktakeId, input);
  }
  deleteStocktake(
    tenantId: string,
    stocktakeId: string,
  ): ReturnType<StocktakeService['deleteStocktake']> {
    return this.stocktake.deleteStocktake(tenantId, stocktakeId);
  }
  submitStocktake(
    tenantId: string,
    stocktakeId: string,
  ): ReturnType<StocktakeService['submitStocktake']> {
    return this.stocktake.submitStocktake(tenantId, stocktakeId);
  }
  cancelStocktake(
    tenantId: string,
    stocktakeId: string,
  ): ReturnType<StocktakeService['cancelStocktake']> {
    return this.stocktake.cancelStocktake(tenantId, stocktakeId);
  }
  refreshStocktakeSystem(
    tenantId: string,
    stocktakeId: string,
  ): ReturnType<StocktakeService['refreshStocktakeSystem']> {
    return this.stocktake.refreshStocktakeSystem(tenantId, stocktakeId);
  }
  postStocktake(
    tenantId: string,
    stocktakeId: string,
  ): ReturnType<StocktakeService['postStocktake']> {
    return this.stocktake.postStocktake(tenantId, stocktakeId);
  }

  // --- quality inspection ---
  listQualityInspections(
    tenantId: string,
    query: ListQualityInspectionsQuery = {},
  ): ReturnType<QualityInspectionService['list']> {
    return this.quality.list(tenantId, query);
  }
  getQualityInspection(
    tenantId: string,
    id: string,
  ): ReturnType<QualityInspectionService['get']> {
    return this.quality.get(tenantId, id);
  }
  holdQualityAfterInbound(
    tenantId: string,
    input: QualityHoldInboundInput,
  ): ReturnType<QualityInspectionService['holdAfterInbound']> {
    return this.quality.holdAfterInbound(tenantId, input);
  }
  assertNoPendingQualityForSource(
    tenantId: string,
    sourceType: Parameters<
      QualityInspectionService['assertNoPendingForSource']
    >[1],
    sourceId: string,
    manager?: EntityManager,
  ): ReturnType<QualityInspectionService['assertNoPendingForSource']> {
    return this.quality.assertNoPendingForSource(
      tenantId,
      sourceType,
      sourceId,
      manager,
    );
  }
  passQualityInspection(
    tenantId: string,
    id: string,
    input: DecideQualityInspectionRequest = {},
  ): ReturnType<QualityInspectionService['pass']> {
    return this.quality.pass(tenantId, id, input);
  }
  failQualityInspection(
    tenantId: string,
    id: string,
    input: DecideQualityInspectionRequest = {},
  ): ReturnType<QualityInspectionService['fail']> {
    return this.quality.fail(tenantId, id, input);
  }

  // --- serial numbers ---
  listSerialNumbers(
    tenantId: string,
    query: ListSerialNumbersQuery = {},
  ): ReturnType<SerialNumberService['list']> {
    return this.serials.list(tenantId, query);
  }
  getSerialNumber(
    tenantId: string,
    id: string,
  ): ReturnType<SerialNumberService['get']> {
    return this.serials.get(tenantId, id);
  }
  registerSerialInbound(
    tenantId: string,
    input: SerialInboundInput,
  ): ReturnType<SerialNumberService['registerInbound']> {
    return this.serials.registerInbound(tenantId, input);
  }
  voidSerialInbound(
    tenantId: string,
    input: SerialOutboundInput,
  ): ReturnType<SerialNumberService['voidInbound']> {
    return this.serials.voidInbound(tenantId, input);
  }
  consumeSerialOutbound(
    tenantId: string,
    input: SerialOutboundInput,
  ): ReturnType<SerialNumberService['consumeOutbound']> {
    return this.serials.consumeOutbound(tenantId, input);
  }
  restoreSerialOutbound(
    tenantId: string,
    input: SerialOutboundInput,
  ): ReturnType<SerialNumberService['restoreOutbound']> {
    return this.serials.restoreOutbound(tenantId, input);
  }
  restoreAllSerialsForOutboundSource(
    tenantId: string,
    input: Parameters<SerialNumberService['restoreAllForOutboundSource']>[1],
  ): ReturnType<SerialNumberService['restoreAllForOutboundSource']> {
    return this.serials.restoreAllForOutboundSource(tenantId, input);
  }
  relocateSerialTransfer(
    tenantId: string,
    input: Parameters<SerialNumberService['relocateTransfer']>[1],
  ): ReturnType<SerialNumberService['relocateTransfer']> {
    return this.serials.relocateTransfer(tenantId, input);
  }
  restoreSerialConsumed(
    tenantId: string,
    input: Parameters<SerialNumberService['restoreConsumed']>[1],
  ): ReturnType<SerialNumberService['restoreConsumed']> {
    return this.serials.restoreConsumed(tenantId, input);
  }
}
