import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  ItemEntity,
  LotEntity,
  StockLevelEntity,
  StockMovementEntity,
  StockTransferEntity,
  StockTransferLineEntity,
  StocktakeEntity,
  StocktakeLineEntity,
  WarehouseBinEntity,
  WarehouseEntity,
} from '@silky/database';
import { InventoryController } from './inventory.controller.js';
import { InventoryMasterService } from './inventory-master.service.js';
import { InventoryService } from './inventory.service.js';
import { StockEngineService } from './stock-engine.service.js';
import { StockTransferService } from './stock-transfer.service.js';
import { StocktakeService } from './stocktake.service.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      ItemEntity,
      WarehouseEntity,
      WarehouseBinEntity,
      LotEntity,
      StockLevelEntity,
      StockMovementEntity,
      StocktakeEntity,
      StocktakeLineEntity,
      StockTransferEntity,
      StockTransferLineEntity,
    ]),
  ],
  controllers: [InventoryController],
  providers: [
    InventoryMasterService,
    StockEngineService,
    StockTransferService,
    StocktakeService,
    InventoryService,
  ],
  exports: [InventoryService],
})
export class InventoryModule {}
