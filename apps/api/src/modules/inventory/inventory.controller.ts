import { Body, Controller, Get, Post } from '@nestjs/common';
import type {
  ApiSuccess,
  CreateItemRequest,
  CreateWarehouseRequest,
  ItemDto,
  StockLevelDto,
  StockMovementDto,
  WarehouseDto,
} from '@silky/contracts';
import { RequestContext } from '../../common/request-context.js';
import { InventoryService } from './inventory.service.js';

@Controller()
export class InventoryController {
  constructor(private readonly inventoryService: InventoryService) {}

  @Get('items')
  async listItems(): Promise<ApiSuccess<ItemDto[]>> {
    return {
      data: await this.inventoryService.listItems(RequestContext.currentTenantId()),
    };
  }

  @Post('items')
  async createItem(@Body() body: CreateItemRequest): Promise<ApiSuccess<ItemDto>> {
    return {
      data: await this.inventoryService.createItem(RequestContext.currentTenantId(), body),
    };
  }

  @Get('warehouses')
  async listWarehouses(): Promise<ApiSuccess<WarehouseDto[]>> {
    return {
      data: await this.inventoryService.listWarehouses(RequestContext.currentTenantId()),
    };
  }

  @Post('warehouses')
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

  @Get('stock-levels')
  async listStockLevels(): Promise<ApiSuccess<StockLevelDto[]>> {
    return {
      data: await this.inventoryService.listStockLevels(RequestContext.currentTenantId()),
    };
  }

  @Get('stock-movements')
  async listMovements(): Promise<ApiSuccess<StockMovementDto[]>> {
    return {
      data: await this.inventoryService.listMovements(RequestContext.currentTenantId()),
    };
  }
}
