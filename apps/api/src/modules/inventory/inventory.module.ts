import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  ItemEntity,
  StockLevelEntity,
  StockMovementEntity,
  StockTransferEntity,
  StockTransferLineEntity,
  StocktakeEntity,
  StocktakeLineEntity,
  WarehouseEntity,
} from '@silky/database';
import { InventoryController } from './inventory.controller.js';
import { InventoryService } from './inventory.service.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      ItemEntity,
      WarehouseEntity,
      StockLevelEntity,
      StockMovementEntity,
      StocktakeEntity,
      StocktakeLineEntity,
      StockTransferEntity,
      StockTransferLineEntity,
    ]),
  ],
  controllers: [InventoryController],
  providers: [InventoryService],
  exports: [InventoryService],
})
export class InventoryModule {}
