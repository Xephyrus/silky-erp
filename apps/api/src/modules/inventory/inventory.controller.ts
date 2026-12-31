import { Body, Controller, Delete, Get, Param, Post, Put, Query } from '@nestjs/common';
import type {
  LotStatus,
  QualityInspectionSourceType,
  QualityInspectionStatus,
  SerialNumberStatus,
  StockMovementType,
  StockTransferStatus,
  StocktakeStatus,
} from '@silky/common';
import type {
  AdjustStockRequest,
  ApiSuccess,
  CreateItemRequest,
  CreateLotRequest,
  CreateStockTransferRequest,
  CreateStocktakeRequest,
  CreateWarehouseBinRequest,
  CreateWarehouseRequest,
  DecideQualityInspectionRequest,
  UndoQualityInspectionRequest,
  ItemDto,
  LotDto,
  PageMeta,
  QualityInspectionDto,
  ReceiveStockTransferRequest,
  UnissueStockTransferRequest,
  UnreceiveStockTransferRequest,
  ReorderSuggestionDto,
  SerialNumberDto,
  StockLevelDto,
  StockMovementDto,
  StockTransferDto,
  StocktakeDto,
  TransferStockRequest,
  TransferStockResult,
  UpdateItemRequest,
  UpdateLotRequest,
  UpdateStockTransferRequest,
  UpdateStocktakeRequest,
  UpdateWarehouseBinRequest,
  UpdateWarehouseRequest,
  WarehouseBinDto,
  WarehouseDto,
} from '@silky/contracts';
import { RequirePermissions } from '../../common/permissions.decorator.js';
import { RequestContext } from '../../common/request-context.js';
import { InventoryService } from './inventory.service.js';

@Controller()
export class InventoryController {
  constructor(private readonly inventoryService: InventoryService) {}

  @Get('items')
  @RequirePermissions('item:read')
  async listItems(
    @Query('deletedOnly') deletedOnly?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ): Promise<{ data: ItemDto[]; meta: PageMeta }> {
    const result = await this.inventoryService.listItems(RequestContext.currentTenantId(), {
      deletedOnly: deletedOnly === 'true' || deletedOnly === '1',
      page: page ? Number(page) : undefined,
      pageSize: pageSize ? Number(pageSize) : undefined,
    });
    return { data: result.items, meta: result.meta };
  }

  @Get('items/:id')
  @RequirePermissions('item:read')
  async getItem(@Param('id') id: string): Promise<ApiSuccess<ItemDto>> {
    return {
      data: await this.inventoryService.getItem(RequestContext.currentTenantId(), id),
    };
  }

  @Post('items')
  @RequirePermissions('item:create')
  async createItem(@Body() body: CreateItemRequest): Promise<ApiSuccess<ItemDto>> {
    return {
      data: await this.inventoryService.createItem(RequestContext.currentTenantId(), body),
    };
  }

  @Put('items/:id')
  @RequirePermissions('item:update')
  async updateItem(
    @Param('id') id: string,
    @Body() body: UpdateItemRequest,
  ): Promise<ApiSuccess<ItemDto>> {
    return {
      data: await this.inventoryService.updateItem(RequestContext.currentTenantId(), id, body),
    };
  }

  @Delete('items/:id')
  @RequirePermissions('item:delete')
  async deleteItem(@Param('id') id: string): Promise<ApiSuccess<{ ok: true }>> {
    await this.inventoryService.deleteItem(RequestContext.currentTenantId(), id);
    return { data: { ok: true } };
  }

  @Post('items/:id/restore')
  @RequirePermissions('item:update')
  async restoreItem(@Param('id') id: string): Promise<ApiSuccess<ItemDto>> {
    return {
      data: await this.inventoryService.restoreItem(RequestContext.currentTenantId(), id),
    };
  }

  @Get('warehouses')
  @RequirePermissions('warehouse:read')
  async listWarehouses(
    @Query('deletedOnly') deletedOnly?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ): Promise<{ data: WarehouseDto[]; meta: PageMeta }> {
    const result = await this.inventoryService.listWarehouses(RequestContext.currentTenantId(), {
      deletedOnly: deletedOnly === 'true' || deletedOnly === '1',
      page: page ? Number(page) : undefined,
      pageSize: pageSize ? Number(pageSize) : undefined,
    });
    return { data: result.items, meta: result.meta };
  }

  @Get('warehouses/:id')
  @RequirePermissions('warehouse:read')
  async getWarehouse(@Param('id') id: string): Promise<ApiSuccess<WarehouseDto>> {
    return {
      data: await this.inventoryService.getWarehouse(RequestContext.currentTenantId(), id),
    };
  }

  @Post('warehouses')
  @RequirePermissions('warehouse:create')
  async createWarehouse(@Body() body: CreateWarehouseRequest): Promise<ApiSuccess<WarehouseDto>> {
    return {
      data: await this.inventoryService.createWarehouse(RequestContext.currentTenantId(), body),
    };
  }

  @Put('warehouses/:id')
  @RequirePermissions('warehouse:update')
  async updateWarehouse(
    @Param('id') id: string,
    @Body() body: UpdateWarehouseRequest,
  ): Promise<ApiSuccess<WarehouseDto>> {
    return {
      data: await this.inventoryService.updateWarehouse(RequestContext.currentTenantId(), id, body),
    };
  }

  @Delete('warehouses/:id')
  @RequirePermissions('warehouse:delete')
  async deleteWarehouse(@Param('id') id: string): Promise<ApiSuccess<{ ok: true }>> {
    await this.inventoryService.deleteWarehouse(RequestContext.currentTenantId(), id);
    return { data: { ok: true } };
  }

  @Post('warehouses/:id/restore')
  @RequirePermissions('warehouse:update')
  async restoreWarehouse(@Param('id') id: string): Promise<ApiSuccess<WarehouseDto>> {
    return {
      data: await this.inventoryService.restoreWarehouse(RequestContext.currentTenantId(), id),
    };
  }

  @Get('warehouses/:id/bins')
  @RequirePermissions('warehouse:read')
  async listWarehouseBins(@Param('id') id: string): Promise<ApiSuccess<WarehouseBinDto[]>> {
    return {
      data: await this.inventoryService.listWarehouseBins(RequestContext.currentTenantId(), id),
    };
  }

  @Post('warehouses/:id/bins')
  @RequirePermissions('warehouse:update')
  async createWarehouseBin(
    @Param('id') id: string,
    @Body() body: CreateWarehouseBinRequest,
  ): Promise<ApiSuccess<WarehouseBinDto>> {
    return {
      data: await this.inventoryService.createWarehouseBin(
        RequestContext.currentTenantId(),
        id,
        body,
      ),
    };
  }

  @Put('warehouses/:id/bins/:binId')
  @RequirePermissions('warehouse:update')
  async updateWarehouseBin(
    @Param('id') id: string,
    @Param('binId') binId: string,
    @Body() body: UpdateWarehouseBinRequest,
  ): Promise<ApiSuccess<WarehouseBinDto>> {
    return {
      data: await this.inventoryService.updateWarehouseBin(
        RequestContext.currentTenantId(),
        id,
        binId,
        body,
      ),
    };
  }

  @Delete('warehouses/:id/bins/:binId')
  @RequirePermissions('warehouse:update')
  async deleteWarehouseBin(
    @Param('id') id: string,
    @Param('binId') binId: string,
  ): Promise<ApiSuccess<{ ok: true }>> {
    await this.inventoryService.deleteWarehouseBin(RequestContext.currentTenantId(), id, binId);
    return { data: { ok: true } };
  }

  @Get('lots')
  @RequirePermissions('stock:read')
  async listLots(
    @Query('itemId') itemId?: string,
    @Query('status') status?: string,
    @Query('code') code?: string,
    @Query('deletedOnly') deletedOnly?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ): Promise<{ data: LotDto[]; meta: PageMeta }> {
    const result = await this.inventoryService.listLots(RequestContext.currentTenantId(), {
      itemId: itemId || undefined,
      status: (status as LotStatus | undefined) || undefined,
      code: code !== undefined ? code : undefined,
      deletedOnly: deletedOnly === 'true' || deletedOnly === '1',
      page: page ? Number(page) : undefined,
      pageSize: pageSize ? Number(pageSize) : undefined,
    });
    return { data: result.items, meta: result.meta };
  }

  @Get('lots/:id')
  @RequirePermissions('stock:read')
  async getLot(@Param('id') id: string): Promise<ApiSuccess<LotDto>> {
    return {
      data: await this.inventoryService.getLot(RequestContext.currentTenantId(), id),
    };
  }

  @Post('lots')
  @RequirePermissions('stock:update')
  async createLot(@Body() body: CreateLotRequest): Promise<ApiSuccess<LotDto>> {
    return {
      data: await this.inventoryService.createLot(RequestContext.currentTenantId(), body),
    };
  }

  @Put('lots/:id')
  @RequirePermissions('stock:update')
  async updateLot(
    @Param('id') id: string,
    @Body() body: UpdateLotRequest,
  ): Promise<ApiSuccess<LotDto>> {
    return {
      data: await this.inventoryService.updateLot(RequestContext.currentTenantId(), id, body),
    };
  }

  @Delete('lots/:id')
  @RequirePermissions('stock:update')
  async deleteLot(@Param('id') id: string): Promise<ApiSuccess<{ ok: true }>> {
    await this.inventoryService.deleteLot(RequestContext.currentTenantId(), id);
    return { data: { ok: true } };
  }

  @Post('lots/:id/restore')
  @RequirePermissions('stock:update')
  async restoreLot(@Param('id') id: string): Promise<ApiSuccess<LotDto>> {
    return {
      data: await this.inventoryService.restoreLot(RequestContext.currentTenantId(), id),
    };
  }

  @Get('stock-levels')
  @RequirePermissions('stock:read')
  async listStockLevels(
    @Query('itemId') itemId?: string,
    @Query('warehouseId') warehouseId?: string,
    @Query('binId') binId?: string,
    @Query('lotCode') lotCode?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ): Promise<{ data: StockLevelDto[]; meta: PageMeta }> {
    const result = await this.inventoryService.listStockLevels(RequestContext.currentTenantId(), {
      itemId: itemId || undefined,
      warehouseId: warehouseId || undefined,
      binId: binId || undefined,
      lotCode: lotCode !== undefined ? lotCode : undefined,
      page: page ? Number(page) : undefined,
      pageSize: pageSize ? Number(pageSize) : undefined,
    });
    return { data: result.items, meta: result.meta };
  }

  @Get('stock-reorder-suggestions')
  @RequirePermissions('stock:read')
  async listReorderSuggestions(
    @Query('warehouseId') warehouseId?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ): Promise<{ data: ReorderSuggestionDto[]; meta: PageMeta }> {
    const result = await this.inventoryService.listReorderSuggestions(
      RequestContext.currentTenantId(),
      {
        warehouseId: warehouseId || undefined,
        page: page ? Number(page) : undefined,
        pageSize: pageSize ? Number(pageSize) : undefined,
      },
    );
    return { data: result.items, meta: result.meta };
  }

  @Get('stock-movements')
  @RequirePermissions('stock:read')
  async listMovements(
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
    @Query('itemId') itemId?: string,
    @Query('warehouseId') warehouseId?: string,
    @Query('binId') binId?: string,
    @Query('lotCode') lotCode?: string,
    @Query('type') type?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ): Promise<{ data: StockMovementDto[]; meta: PageMeta }> {
    const result = await this.inventoryService.listMovements(RequestContext.currentTenantId(), {
      page: page ? Number(page) : undefined,
      pageSize: pageSize ? Number(pageSize) : undefined,
      itemId: itemId || undefined,
      warehouseId: warehouseId || undefined,
      binId: binId || undefined,
      lotCode: lotCode !== undefined ? lotCode : undefined,
      type: (type as StockMovementType) || undefined,
      from: from || undefined,
      to: to || undefined,
    });
    return { data: result.items, meta: result.meta };
  }

  @Post('stock-adjustments')
  @RequirePermissions('stock:update')
  async adjustStock(@Body() body: AdjustStockRequest): Promise<ApiSuccess<StockLevelDto>> {
    return {
      data: await this.inventoryService.adjustStockManual(RequestContext.currentTenantId(), body),
    };
  }

  @Post('stock-transfers')
  @RequirePermissions('stock:update')
  async transferStock(
    @Body() body: TransferStockRequest,
  ): Promise<ApiSuccess<TransferStockResult>> {
    return {
      data: await this.inventoryService.transferStock(RequestContext.currentTenantId(), body),
    };
  }

  @Get('stock-transfer-orders')
  @RequirePermissions('stock_transfer:read')
  async listStockTransfers(
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
    @Query('status') status?: string,
    @Query('number') number?: string,
    @Query('fromWarehouseId') fromWarehouseId?: string,
    @Query('toWarehouseId') toWarehouseId?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ): Promise<{ data: StockTransferDto[]; meta: PageMeta }> {
    const result = await this.inventoryService.listStockTransfers(
      RequestContext.currentTenantId(),
      {
        page: page ? Number(page) : undefined,
        pageSize: pageSize ? Number(pageSize) : undefined,
        status: (status as StockTransferStatus) || undefined,
        number: number || undefined,
        fromWarehouseId: fromWarehouseId || undefined,
        toWarehouseId: toWarehouseId || undefined,
        from: from || undefined,
        to: to || undefined,
      },
    );
    return { data: result.items, meta: result.meta };
  }

  @Get('stock-transfer-orders/:id')
  @RequirePermissions('stock_transfer:read')
  async getStockTransfer(@Param('id') id: string): Promise<ApiSuccess<StockTransferDto>> {
    return {
      data: await this.inventoryService.getStockTransfer(RequestContext.currentTenantId(), id),
    };
  }

  @Post('stock-transfer-orders')
  @RequirePermissions('stock_transfer:create')
  async createStockTransfer(
    @Body() body: CreateStockTransferRequest,
  ): Promise<ApiSuccess<StockTransferDto>> {
    return {
      data: await this.inventoryService.createStockTransfer(RequestContext.currentTenantId(), body),
    };
  }

  @Put('stock-transfer-orders/:id')
  @RequirePermissions('stock_transfer:update')
  async updateStockTransfer(
    @Param('id') id: string,
    @Body() body: UpdateStockTransferRequest,
  ): Promise<ApiSuccess<StockTransferDto>> {
    return {
      data: await this.inventoryService.updateStockTransfer(
        RequestContext.currentTenantId(),
        id,
        body,
      ),
    };
  }

  @Delete('stock-transfer-orders/:id')
  @RequirePermissions('stock_transfer:delete')
  async deleteStockTransfer(@Param('id') id: string): Promise<ApiSuccess<{ ok: true }>> {
    await this.inventoryService.deleteStockTransfer(RequestContext.currentTenantId(), id);
    return { data: { ok: true } };
  }

  @Post('stock-transfer-orders/:id/submit')
  @RequirePermissions('stock_transfer:update')
  async submitStockTransfer(@Param('id') id: string): Promise<ApiSuccess<StockTransferDto>> {
    return {
      data: await this.inventoryService.submitStockTransfer(RequestContext.currentTenantId(), id),
    };
  }

  @Post('stock-transfer-orders/:id/issue')
  @RequirePermissions('stock_transfer:update')
  async issueStockTransfer(@Param('id') id: string): Promise<ApiSuccess<StockTransferDto>> {
    return {
      data: await this.inventoryService.issueStockTransfer(RequestContext.currentTenantId(), id),
    };
  }

  @Post('stock-transfer-orders/:id/receive')
  @RequirePermissions('stock_transfer:update')
  async receiveStockTransfer(
    @Param('id') id: string,
    @Body() body: ReceiveStockTransferRequest,
  ): Promise<ApiSuccess<StockTransferDto>> {
    return {
      data: await this.inventoryService.receiveStockTransfer(
        RequestContext.currentTenantId(),
        id,
        body ?? {},
      ),
    };
  }

  @Post('stock-transfer-orders/:id/unreceive')
  @RequirePermissions('stock_transfer:update')
  async unreceiveStockTransfer(
    @Param('id') id: string,
    @Body() body: UnreceiveStockTransferRequest,
  ): Promise<ApiSuccess<StockTransferDto>> {
    return {
      data: await this.inventoryService.unreceiveStockTransfer(
        RequestContext.currentTenantId(),
        id,
        body ?? {},
      ),
    };
  }

  @Post('stock-transfer-orders/:id/unissue')
  @RequirePermissions('stock_transfer:update')
  async unissueStockTransfer(
    @Param('id') id: string,
    @Body() body: UnissueStockTransferRequest,
  ): Promise<ApiSuccess<StockTransferDto>> {
    return {
      data: await this.inventoryService.unissueStockTransfer(
        RequestContext.currentTenantId(),
        id,
        body ?? {},
      ),
    };
  }

  @Post('stock-transfer-orders/:id/cancel')
  @RequirePermissions('stock_transfer:update')
  async cancelStockTransfer(@Param('id') id: string): Promise<ApiSuccess<StockTransferDto>> {
    return {
      data: await this.inventoryService.cancelStockTransfer(RequestContext.currentTenantId(), id),
    };
  }

  @Get('stocktakes')
  @RequirePermissions('stocktake:read')
  async listStocktakes(
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
    @Query('status') status?: string,
    @Query('number') number?: string,
    @Query('warehouseId') warehouseId?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ): Promise<{ data: StocktakeDto[]; meta: PageMeta }> {
    const result = await this.inventoryService.listStocktakes(RequestContext.currentTenantId(), {
      page: page ? Number(page) : undefined,
      pageSize: pageSize ? Number(pageSize) : undefined,
      status: (status as StocktakeStatus) || undefined,
      number: number || undefined,
      warehouseId: warehouseId || undefined,
      from: from || undefined,
      to: to || undefined,
    });
    return { data: result.items, meta: result.meta };
  }

  @Get('stocktakes/:id')
  @RequirePermissions('stocktake:read')
  async getStocktake(@Param('id') id: string): Promise<ApiSuccess<StocktakeDto>> {
    return {
      data: await this.inventoryService.getStocktake(RequestContext.currentTenantId(), id),
    };
  }

  @Post('stocktakes')
  @RequirePermissions('stocktake:create')
  async createStocktake(@Body() body: CreateStocktakeRequest): Promise<ApiSuccess<StocktakeDto>> {
    return {
      data: await this.inventoryService.createStocktake(RequestContext.currentTenantId(), body),
    };
  }

  @Put('stocktakes/:id')
  @RequirePermissions('stocktake:update')
  async updateStocktake(
    @Param('id') id: string,
    @Body() body: UpdateStocktakeRequest,
  ): Promise<ApiSuccess<StocktakeDto>> {
    return {
      data: await this.inventoryService.updateStocktake(RequestContext.currentTenantId(), id, body),
    };
  }

  @Delete('stocktakes/:id')
  @RequirePermissions('stocktake:delete')
  async deleteStocktake(@Param('id') id: string): Promise<ApiSuccess<{ ok: true }>> {
    await this.inventoryService.deleteStocktake(RequestContext.currentTenantId(), id);
    return { data: { ok: true } };
  }

  @Post('stocktakes/:id/submit')
  @RequirePermissions('stocktake:update')
  async submitStocktake(@Param('id') id: string): Promise<ApiSuccess<StocktakeDto>> {
    return {
      data: await this.inventoryService.submitStocktake(RequestContext.currentTenantId(), id),
    };
  }

  @Post('stocktakes/:id/cancel')
  @RequirePermissions('stocktake:update')
  async cancelStocktake(@Param('id') id: string): Promise<ApiSuccess<StocktakeDto>> {
    return {
      data: await this.inventoryService.cancelStocktake(RequestContext.currentTenantId(), id),
    };
  }

  @Post('stocktakes/:id/refresh-system')
  @RequirePermissions('stocktake:update')
  async refreshStocktakeSystem(@Param('id') id: string): Promise<ApiSuccess<StocktakeDto>> {
    return {
      data: await this.inventoryService.refreshStocktakeSystem(
        RequestContext.currentTenantId(),
        id,
      ),
    };
  }

  @Post('stocktakes/:id/post')
  @RequirePermissions('stocktake:update')
  async postStocktake(@Param('id') id: string): Promise<ApiSuccess<StocktakeDto>> {
    return {
      data: await this.inventoryService.postStocktake(RequestContext.currentTenantId(), id),
    };
  }

  @Post('stocktakes/:id/unpost')
  @RequirePermissions('stocktake:update')
  async unpostStocktake(@Param('id') id: string): Promise<ApiSuccess<StocktakeDto>> {
    return {
      data: await this.inventoryService.unpostStocktake(RequestContext.currentTenantId(), id),
    };
  }

  @Get('quality-inspections')
  @RequirePermissions('quality_inspection:read')
  async listQualityInspections(
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
    @Query('status') status?: QualityInspectionStatus,
    @Query('sourceType') sourceType?: QualityInspectionSourceType,
    @Query('sourceId') sourceId?: string,
    @Query('itemId') itemId?: string,
    @Query('warehouseId') warehouseId?: string,
  ): Promise<{ data: QualityInspectionDto[]; meta: PageMeta }> {
    const result = await this.inventoryService.listQualityInspections(
      RequestContext.currentTenantId(),
      {
        page: page ? Number(page) : undefined,
        pageSize: pageSize ? Number(pageSize) : undefined,
        status,
        sourceType,
        sourceId,
        itemId,
        warehouseId,
      },
    );
    return { data: result.items, meta: result.meta };
  }

  @Get('quality-inspections/:id')
  @RequirePermissions('quality_inspection:read')
  async getQualityInspection(@Param('id') id: string): Promise<ApiSuccess<QualityInspectionDto>> {
    return {
      data: await this.inventoryService.getQualityInspection(RequestContext.currentTenantId(), id),
    };
  }

  @Post('quality-inspections/:id/pass')
  @RequirePermissions('quality_inspection:update')
  async passQualityInspection(
    @Param('id') id: string,
    @Body() body: DecideQualityInspectionRequest,
  ): Promise<ApiSuccess<QualityInspectionDto>> {
    return {
      data: await this.inventoryService.passQualityInspection(
        RequestContext.currentTenantId(),
        id,
        body ?? {},
      ),
    };
  }

  @Post('quality-inspections/:id/fail')
  @RequirePermissions('quality_inspection:update')
  async failQualityInspection(
    @Param('id') id: string,
    @Body() body: DecideQualityInspectionRequest,
  ): Promise<ApiSuccess<QualityInspectionDto>> {
    return {
      data: await this.inventoryService.failQualityInspection(
        RequestContext.currentTenantId(),
        id,
        body ?? {},
      ),
    };
  }

  @Post('quality-inspections/:id/undo-pass')
  @RequirePermissions('quality_inspection:update')
  async undoPassQualityInspection(
    @Param('id') id: string,
    @Body() body: UndoQualityInspectionRequest,
  ): Promise<ApiSuccess<QualityInspectionDto>> {
    return {
      data: await this.inventoryService.undoPassQualityInspection(
        RequestContext.currentTenantId(),
        id,
        body ?? {},
      ),
    };
  }

  @Post('quality-inspections/:id/undo-fail')
  @RequirePermissions('quality_inspection:update')
  async undoFailQualityInspection(
    @Param('id') id: string,
    @Body() body: UndoQualityInspectionRequest,
  ): Promise<ApiSuccess<QualityInspectionDto>> {
    return {
      data: await this.inventoryService.undoFailQualityInspection(
        RequestContext.currentTenantId(),
        id,
        body ?? {},
      ),
    };
  }

  @Get('serial-numbers')
  @RequirePermissions('serial_number:read')
  async listSerialNumbers(
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
    @Query('status') status?: SerialNumberStatus,
    @Query('itemId') itemId?: string,
    @Query('warehouseId') warehouseId?: string,
    @Query('code') code?: string,
  ): Promise<{ data: SerialNumberDto[]; meta: PageMeta }> {
    const result = await this.inventoryService.listSerialNumbers(RequestContext.currentTenantId(), {
      page: page ? Number(page) : undefined,
      pageSize: pageSize ? Number(pageSize) : undefined,
      status,
      itemId,
      warehouseId,
      code,
    });
    return { data: result.items, meta: result.meta };
  }

  @Get('serial-numbers/:id')
  @RequirePermissions('serial_number:read')
  async getSerialNumber(@Param('id') id: string): Promise<ApiSuccess<SerialNumberDto>> {
    return {
      data: await this.inventoryService.getSerialNumber(RequestContext.currentTenantId(), id),
    };
  }
}
