import { Body, Controller, Get, Param, Post, Put } from '@nestjs/common';
import type {
  AdjustStockRequest,
  ApiSuccess,
  CreateItemRequest,
  CreateWarehouseRequest,
  ItemDto,
  StockLevelDto,
  StockMovementDto,
  TransferStockRequest,
  TransferStockResult,
  UpdateItemRequest,
  UpdateWarehouseRequest,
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
  async listItems(): Promise<ApiSuccess<ItemDto[]>> {
    return {
      data: await this.inventoryService.listItems(RequestContext.currentTenantId()),
    };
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
      data: await this.inventoryService.updateItem(
        RequestContext.currentTenantId(),
        id,
        body,
      ),
    };
  }

  @Get('warehouses')
  @RequirePermissions('warehouse:read')
  async listWarehouses(): Promise<ApiSuccess<WarehouseDto[]>> {
    return {
      data: await this.inventoryService.listWarehouses(RequestContext.currentTenantId()),
    };
  }

  @Get('warehouses/:id')
  @RequirePermissions('warehouse:read')
  async getWarehouse(@Param('id') id: string): Promise<ApiSuccess<WarehouseDto>> {
    return {
      data: await this.inventoryService.getWarehouse(
        RequestContext.currentTenantId(),
        id,
      ),
    };
  }

  @Post('warehouses')
  @RequirePermissions('warehouse:create')
  async createWarehouse(
    @Body() body: CreateWarehouseRequest,
  ): Promise<ApiSuccess<WarehouseDto>> {
    return {
      data: await this.inventoryService.createWarehouse(
        RequestContext.currentTenantId(),
        body,
      ),
    };
  }

  @Put('warehouses/:id')
  @RequirePermissions('warehouse:update')
  async updateWarehouse(
    @Param('id') id: string,
    @Body() body: UpdateWarehouseRequest,
  ): Promise<ApiSuccess<WarehouseDto>> {
    return {
      data: await this.inventoryService.updateWarehouse(
        RequestContext.currentTenantId(),
        id,
        body,
      ),
    };
  }

  @Get('stock-levels')
  @RequirePermissions('stock:read')
  async listStockLevels(): Promise<ApiSuccess<StockLevelDto[]>> {
    return {
      data: await this.inventoryService.listStockLevels(RequestContext.currentTenantId()),
    };
  }

  @Get('stock-movements')
  @RequirePermissions('stock:read')
  async listMovements(): Promise<ApiSuccess<StockMovementDto[]>> {
    return {
      data: await this.inventoryService.listMovements(RequestContext.currentTenantId()),
    };
  }

  @Post('stock-adjustments')
  @RequirePermissions('stock:update')
  async adjustStock(
    @Body() body: AdjustStockRequest,
  ): Promise<ApiSuccess<StockLevelDto>> {
    return {
      data: await this.inventoryService.adjustStockManual(
        RequestContext.currentTenantId(),
        body,
      ),
    };
  }

  @Post('stock-transfers')
  @RequirePermissions('stock:update')
  async transferStock(
    @Body() body: TransferStockRequest,
  ): Promise<ApiSuccess<TransferStockResult>> {
    return {
      data: await this.inventoryService.transferStock(
        RequestContext.currentTenantId(),
        body,
      ),
    };
  }
}
