import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, Repository } from 'typeorm';
import { ErrorCode, SilkyError, StockMovementType } from '@silky/common';
import type {
  CreateItemRequest,
  CreateWarehouseRequest,
  ItemDto,
  StockLevelDto,
  StockMovementDto,
  WarehouseDto,
} from '@silky/contracts';
import {
  ItemEntity,
  StockLevelEntity,
  StockMovementEntity,
  WarehouseEntity,
} from '@silky/database';

export interface StockAdjustInput {
  tenantId: string;
  itemId: string;
  warehouseId: string;
  quantity: number;
  type: StockMovementType;
  referenceType: string;
  referenceId: string;
  manager?: EntityManager;
}

@Injectable()
export class InventoryService {
  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(ItemEntity)
    private readonly items: Repository<ItemEntity>,
    @InjectRepository(WarehouseEntity)
    private readonly warehouses: Repository<WarehouseEntity>,
    @InjectRepository(StockLevelEntity)
    private readonly stockLevels: Repository<StockLevelEntity>,
    @InjectRepository(StockMovementEntity)
    private readonly stockMovements: Repository<StockMovementEntity>,
  ) {}

  async listItems(tenantId: string): Promise<ItemDto[]> {
    const rows = await this.items.find({ where: { tenantId } });
    return rows.map((row) => this.toItemDto(row));
  }

  async createItem(tenantId: string, input: CreateItemRequest): Promise<ItemDto> {
    const entity = this.items.create({
      tenantId,
      sku: input.sku.trim(),
      name: input.name.trim(),
      unit: input.unit.trim(),
      isActive: true,
    });
    return this.toItemDto(await this.items.save(entity));
  }

  async listWarehouses(tenantId: string): Promise<WarehouseDto[]> {
    const rows = await this.warehouses.find({ where: { tenantId } });
    return rows.map((row) => ({
      id: row.id,
      tenantId: row.tenantId,
      code: row.code,
      name: row.name,
    }));
  }

  async createWarehouse(
    tenantId: string,
    input: CreateWarehouseRequest,
  ): Promise<WarehouseDto> {
    const entity = this.warehouses.create({
      tenantId,
      code: input.code.trim(),
      name: input.name.trim(),
    });
    const saved = await this.warehouses.save(entity);
    return {
      id: saved.id,
      tenantId: saved.tenantId,
      code: saved.code,
      name: saved.name,
    };
  }

  async listStockLevels(tenantId: string): Promise<StockLevelDto[]> {
    const rows = await this.stockLevels.find({ where: { tenantId } });
    return rows.map((row) => ({
      id: row.id,
      tenantId: row.tenantId,
      itemId: row.itemId,
      warehouseId: row.warehouseId,
      quantity: Number(row.quantity),
    }));
  }

  async listMovements(tenantId: string): Promise<StockMovementDto[]> {
    const rows = await this.stockMovements.find({
      where: { tenantId },
      order: { occurredAt: 'DESC' },
      take: 100,
    });
    return rows.map((row) => ({
      id: row.id,
      tenantId: row.tenantId,
      itemId: row.itemId,
      warehouseId: row.warehouseId,
      type: row.type,
      quantity: Number(row.quantity),
      referenceType: row.referenceType,
      referenceId: row.referenceId,
      occurredAt: row.occurredAt.toISOString(),
    }));
  }

  async assertWarehouse(tenantId: string, warehouseId: string): Promise<WarehouseEntity> {
    const warehouse = await this.warehouses.findOne({
      where: { id: warehouseId, tenantId },
    });
    if (!warehouse) {
      throw new NotFoundException('Warehouse not found');
    }
    return warehouse;
  }

  async adjustStock(input: StockAdjustInput): Promise<void> {
    if (input.quantity <= 0) {
      throw new BadRequestException('Quantity must be positive');
    }

    const run = async (manager: EntityManager) => {
      const levels = manager.getRepository(StockLevelEntity);
      const movements = manager.getRepository(StockMovementEntity);

      let level = await levels.findOne({
        where: {
          tenantId: input.tenantId,
          itemId: input.itemId,
          warehouseId: input.warehouseId,
        },
      });

      const delta =
        input.type === StockMovementType.OUTBOUND ? -input.quantity : input.quantity;
      const current = level ? Number(level.quantity) : 0;
      const next = current + delta;

      if (next < 0) {
        throw new SilkyError(
          ErrorCode.INSUFFICIENT_STOCK,
          `Insufficient stock for item ${input.itemId}`,
          { itemId: input.itemId, available: current, requested: input.quantity },
        );
      }

      if (!level) {
        level = levels.create({
          tenantId: input.tenantId,
          itemId: input.itemId,
          warehouseId: input.warehouseId,
          quantity: String(next),
        });
      } else {
        level.quantity = String(next);
      }
      await levels.save(level);

      await movements.save(
        movements.create({
          tenantId: input.tenantId,
          itemId: input.itemId,
          warehouseId: input.warehouseId,
          type: input.type,
          quantity: String(input.quantity),
          referenceType: input.referenceType,
          referenceId: input.referenceId,
          occurredAt: new Date(),
        }),
      );
    };

    if (input.manager) {
      await run(input.manager);
      return;
    }

    await this.dataSource.transaction(async (manager) => run(manager));
  }

  private toItemDto(row: ItemEntity): ItemDto {
    return {
      id: row.id,
      tenantId: row.tenantId,
      sku: row.sku,
      name: row.name,
      unit: row.unit,
      isActive: row.isActive,
    };
  }
}
