import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  ItemEntity,
  LotEntity,
  QualityInspectionEntity,
  SerialNumberEntity,
  StockLevelEntity,
  StockMovementEntity,
  StockTransferEntity,
  StockTransferLineEntity,
  StocktakeEntity,
  StocktakeLineEntity,
  WarehouseBinEntity,
  WarehouseEntity,
} from '@silky/database';
import { ApprovalModule } from '../approval/approval.module.js';
import { InventoryController } from './inventory.controller.js';
import { InventoryItemService } from './inventory-item.service.js';
import { InventoryLocationService } from './inventory-location.service.js';
import { InventoryLotService } from './inventory-lot.service.js';
import { InventoryService } from './inventory.service.js';
import { QualityInspectionService } from './quality-inspection.service.js';
import { SerialNumberService } from './serial-number.service.js';
import { StockEngineService } from './stock-engine.service.js';
import { StockQueryService } from './stock-query.service.js';
import { StockTransferService } from './stock-transfer.service.js';
import { StocktakeService } from './stocktake.service.js';

@Module({
  imports: [
    forwardRef(() => ApprovalModule),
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
      QualityInspectionEntity,
      SerialNumberEntity,
    ]),
  ],
  controllers: [InventoryController],
  providers: [
    InventoryItemService,
    InventoryLocationService,
    InventoryLotService,
    StockQueryService,
    StockEngineService,
    StockTransferService,
    StocktakeService,
    QualityInspectionService,
    SerialNumberService,
    InventoryService,
  ],
  exports: [InventoryService],
})
export class InventoryModule {}
