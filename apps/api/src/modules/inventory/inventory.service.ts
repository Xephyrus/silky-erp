import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, IsNull, Not, Repository } from 'typeorm';
import {
  DEFAULT_PAGE_SIZE,
  ErrorCode,
  MAX_PAGE_SIZE,
  PurchaseOrderStatus,
  SalesOrderStatus,
  SilkyError,
  StockMovementType,
} from '@silky/common';
import type {
  AdjustStockRequest,
  CreateItemRequest,
  CreateWarehouseRequest,
  ItemDto,
  ListMasterQuery,
  ListStockLevelsQuery,
  ListStockMovementsQuery,
  PageMeta,
  StockLevelDto,
  StockMovementDto,
  TransferStockRequest,
  TransferStockResult,
  UpdateItemRequest,
  UpdateWarehouseRequest,
  WarehouseDto,
} from '@silky/contracts';
import {
  ItemEntity,
  PurchaseOrderEntity,
  PurchaseOrderLineEntity,
  SalesOrderEntity,
  SalesOrderLineEntity,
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
  reason?: string | null;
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

  async listItems(
    tenantId: string,
    query: ListMasterQuery = {},
  ): Promise<ItemDto[]> {
    const rows = await this.items.find({
      where: query.deletedOnly
        ? { tenantId, deletedAt: Not(IsNull()) }
        : { tenantId },
      withDeleted: Boolean(query.deletedOnly),
      order: { sku: 'ASC' },
    });
    return rows.map((row) => this.toItemDto(row));
  }

  async getItem(tenantId: string, itemId: string): Promise<ItemDto> {
    const row = await this.items.findOne({ where: { id: itemId, tenantId } });
    if (!row) {
      throw new NotFoundException('Item not found');
    }
    return this.toItemDto(row);
  }

  async createItem(tenantId: string, input: CreateItemRequest): Promise<ItemDto> {
    const sku = input.sku.trim();
    await this.assertUniqueItemSku(tenantId, sku);
    const entity = this.items.create({
      tenantId,
      sku,
      name: input.name.trim(),
      unit: input.unit.trim(),
      isActive: true,
    });
    return this.toItemDto(await this.items.save(entity));
  }

  async updateItem(
    tenantId: string,
    itemId: string,
    input: UpdateItemRequest,
  ): Promise<ItemDto> {
    const row = await this.items.findOne({ where: { id: itemId, tenantId } });
    if (!row) {
      throw new NotFoundException('Item not found');
    }
    if (
      input.sku === undefined &&
      input.name === undefined &&
      input.unit === undefined &&
      input.isActive === undefined
    ) {
      throw new BadRequestException('At least one field is required');
    }
    if (input.sku !== undefined) {
      const sku = input.sku.trim();
      await this.assertUniqueItemSku(tenantId, sku, itemId);
      row.sku = sku;
    }
    if (input.name !== undefined) {
      row.name = input.name.trim();
    }
    if (input.unit !== undefined) {
      row.unit = input.unit.trim();
    }
    if (input.isActive !== undefined) {
      row.isActive = input.isActive;
    }
    return this.toItemDto(await this.items.save(row));
  }

  async deleteItem(tenantId: string, itemId: string): Promise<void> {
    const row = await this.items.findOne({ where: { id: itemId, tenantId } });
    if (!row) {
      throw new NotFoundException('Item not found');
    }

    const levels = await this.stockLevels.find({ where: { tenantId, itemId } });
    if (levels.some((level) => Number(level.quantity) > 0)) {
      throw new BadRequestException('Cannot delete item with positive stock');
    }

    const openPoStatuses = [
      PurchaseOrderStatus.DRAFT,
      PurchaseOrderStatus.SUBMITTED,
      PurchaseOrderStatus.PARTIALLY_RECEIVED,
    ];
    const openPoLines = await this.dataSource
      .getRepository(PurchaseOrderLineEntity)
      .createQueryBuilder('line')
      .innerJoin(PurchaseOrderEntity, 'po', 'po.id = line.purchaseOrderId')
      .where('line.tenantId = :tenantId', { tenantId })
      .andWhere('line.itemId = :itemId', { itemId })
      .andWhere('po.status IN (:...statuses)', { statuses: openPoStatuses })
      .getCount();
    if (openPoLines > 0) {
      throw new BadRequestException('Cannot delete item referenced by open purchase orders');
    }

    const openSoStatuses = [
      SalesOrderStatus.DRAFT,
      SalesOrderStatus.CONFIRMED,
      SalesOrderStatus.PARTIALLY_SHIPPED,
    ];
    const openSoLines = await this.dataSource
      .getRepository(SalesOrderLineEntity)
      .createQueryBuilder('line')
      .innerJoin(SalesOrderEntity, 'so', 'so.id = line.salesOrderId')
      .where('line.tenantId = :tenantId', { tenantId })
      .andWhere('line.itemId = :itemId', { itemId })
      .andWhere('so.status IN (:...statuses)', { statuses: openSoStatuses })
      .getCount();
    if (openSoLines > 0) {
      throw new BadRequestException('Cannot delete item referenced by open sales orders');
    }

    await this.items.softRemove(row);
  }

  async restoreItem(tenantId: string, itemId: string): Promise<ItemDto> {
    const row = await this.items.findOne({
      where: { id: itemId, tenantId },
      withDeleted: true,
    });
    if (!row) {
      throw new NotFoundException('Item not found');
    }
    if (!row.deletedAt) {
      throw new BadRequestException('Item is not deleted');
    }
    await this.items.recover(row);
    return this.toItemDto(row);
  }

  async listWarehouses(
    tenantId: string,
    query: ListMasterQuery = {},
  ): Promise<WarehouseDto[]> {
    const rows = await this.warehouses.find({
      where: query.deletedOnly
        ? { tenantId, deletedAt: Not(IsNull()) }
        : { tenantId },
      withDeleted: Boolean(query.deletedOnly),
      order: { code: 'ASC' },
    });
    return rows.map((row) => this.toWarehouseDto(row));
  }

  async getWarehouse(tenantId: string, warehouseId: string): Promise<WarehouseDto> {
    const row = await this.warehouses.findOne({ where: { id: warehouseId, tenantId } });
    if (!row) {
      throw new NotFoundException('Warehouse not found');
    }
    return this.toWarehouseDto(row);
  }

  async createWarehouse(
    tenantId: string,
    input: CreateWarehouseRequest,
  ): Promise<WarehouseDto> {
    const code = input.code.trim();
    await this.assertUniqueWarehouseCode(tenantId, code);
    const entity = this.warehouses.create({
      tenantId,
      code,
      name: input.name.trim(),
    });
    return this.toWarehouseDto(await this.warehouses.save(entity));
  }

  async updateWarehouse(
    tenantId: string,
    warehouseId: string,
    input: UpdateWarehouseRequest,
  ): Promise<WarehouseDto> {
    const row = await this.warehouses.findOne({ where: { id: warehouseId, tenantId } });
    if (!row) {
      throw new NotFoundException('Warehouse not found');
    }
    if (input.code === undefined && input.name === undefined) {
      throw new BadRequestException('At least one field is required');
    }
    if (input.code !== undefined) {
      const code = input.code.trim();
      await this.assertUniqueWarehouseCode(tenantId, code, warehouseId);
      row.code = code;
    }
    if (input.name !== undefined) {
      row.name = input.name.trim();
    }
    return this.toWarehouseDto(await this.warehouses.save(row));
  }

  async deleteWarehouse(tenantId: string, warehouseId: string): Promise<void> {
    const row = await this.warehouses.findOne({ where: { id: warehouseId, tenantId } });
    if (!row) {
      throw new NotFoundException('Warehouse not found');
    }

    const levels = await this.stockLevels.find({ where: { tenantId, warehouseId } });
    if (levels.some((level) => Number(level.quantity) > 0)) {
      throw new BadRequestException('Cannot delete warehouse with positive stock');
    }

    await this.warehouses.softRemove(row);
  }

  async restoreWarehouse(tenantId: string, warehouseId: string): Promise<WarehouseDto> {
    const row = await this.warehouses.findOne({
      where: { id: warehouseId, tenantId },
      withDeleted: true,
    });
    if (!row) {
      throw new NotFoundException('Warehouse not found');
    }
    if (!row.deletedAt) {
      throw new BadRequestException('Warehouse is not deleted');
    }
    await this.warehouses.recover(row);
    return this.toWarehouseDto(row);
  }

  private async assertUniqueItemSku(
    tenantId: string,
    sku: string,
    excludeId?: string,
  ): Promise<void> {
    const existing = await this.items.findOne({
      where: excludeId
        ? { tenantId, sku, id: Not(excludeId) }
        : { tenantId, sku },
      withDeleted: true,
    });
    if (existing) {
      throw new BadRequestException(`Item SKU already exists: ${sku}`);
    }
  }

  private async assertUniqueWarehouseCode(
    tenantId: string,
    code: string,
    excludeId?: string,
  ): Promise<void> {
    const existing = await this.warehouses.findOne({
      where: excludeId
        ? { tenantId, code, id: Not(excludeId) }
        : { tenantId, code },
      withDeleted: true,
    });
    if (existing) {
      throw new BadRequestException(`Warehouse code already exists: ${code}`);
    }
  }

  async listStockLevels(
    tenantId: string,
    query: ListStockLevelsQuery = {},
  ): Promise<StockLevelDto[]> {
    const where: { tenantId: string; itemId?: string; warehouseId?: string } = {
      tenantId,
    };
    if (query.itemId) where.itemId = query.itemId;
    if (query.warehouseId) where.warehouseId = query.warehouseId;
    const rows = await this.stockLevels.find({
      where,
      order: { itemId: 'ASC', warehouseId: 'ASC' },
    });
    return rows.map((row) => this.toStockLevelDto(row));
  }

  async listMovements(
    tenantId: string,
    query: ListStockMovementsQuery = {},
  ): Promise<{ items: StockMovementDto[]; meta: PageMeta }> {
    const page = Math.max(1, Number(query.page) || 1);
    const pageSize = Math.min(
      MAX_PAGE_SIZE,
      Math.max(1, Number(query.pageSize) || DEFAULT_PAGE_SIZE),
    );

    const qb = this.stockMovements
      .createQueryBuilder('m')
      .where('m.tenantId = :tenantId', { tenantId });

    if (query.itemId) {
      qb.andWhere('m.itemId = :itemId', { itemId: query.itemId });
    }
    if (query.warehouseId) {
      qb.andWhere('m.warehouseId = :warehouseId', { warehouseId: query.warehouseId });
    }
    if (query.type) {
      if (!Object.values(StockMovementType).includes(query.type)) {
        throw new BadRequestException(`Invalid movement type: ${query.type}`);
      }
      qb.andWhere('m.type = :type', { type: query.type });
    }
    if (query.from) {
      const from = new Date(query.from);
      if (Number.isNaN(from.getTime())) {
        throw new BadRequestException(`Invalid from datetime: ${query.from}`);
      }
      qb.andWhere('m.occurredAt >= :from', { from });
    }
    if (query.to) {
      const to = new Date(query.to);
      if (Number.isNaN(to.getTime())) {
        throw new BadRequestException(`Invalid to datetime: ${query.to}`);
      }
      qb.andWhere('m.occurredAt <= :to', { to });
    }

    qb.orderBy('m.occurredAt', 'DESC')
      .skip((page - 1) * pageSize)
      .take(pageSize);

    const [rows, total] = await qb.getManyAndCount();
    return {
      items: rows.map((row) => this.toMovementDto(row)),
      meta: {
        page,
        pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / pageSize)),
      },
    };
  }

  private toMovementDto(row: StockMovementEntity): StockMovementDto {
    return {
      id: row.id,
      tenantId: row.tenantId,
      itemId: row.itemId,
      warehouseId: row.warehouseId,
      type: row.type,
      quantity: Number(row.quantity),
      referenceType: row.referenceType,
      referenceId: row.referenceId,
      reason: row.reason ?? null,
      occurredAt: row.occurredAt.toISOString(),
    };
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

  async assertItem(tenantId: string, itemId: string): Promise<ItemEntity> {
    const item = await this.items.findOne({ where: { id: itemId, tenantId } });
    if (!item) {
      throw new NotFoundException('Item not found');
    }
    return item;
  }

  /** Internal helper for purchase receive / sales ship (positive qty only). */
  async adjustStock(input: StockAdjustInput): Promise<void> {
    if (input.quantity <= 0) {
      throw new BadRequestException('Quantity must be positive');
    }

    const run = async (manager: EntityManager) => {
      const delta =
        input.type === StockMovementType.OUTBOUND ? -input.quantity : input.quantity;
      await this.applyLevelDelta(manager, {
        tenantId: input.tenantId,
        itemId: input.itemId,
        warehouseId: input.warehouseId,
        delta,
        movementType: input.type,
        referenceType: input.referenceType,
        referenceId: input.referenceId,
        reason: input.reason ?? null,
      });
    };

    if (input.manager) {
      await run(input.manager);
      return;
    }

    await this.dataSource.transaction(async (manager) => run(manager));
  }

  /** Manual signed adjustment: >0 increase, <0 decrease. */
  async adjustStockManual(
    tenantId: string,
    input: AdjustStockRequest,
  ): Promise<StockLevelDto> {
    if (!Number.isFinite(input.quantity) || input.quantity === 0) {
      throw new BadRequestException('Adjustment quantity must be a non-zero number');
    }

    const reason = input.reason?.trim() ?? '';
    if (!reason) {
      throw new BadRequestException('Adjustment reason is required');
    }
    if (reason.length > 200) {
      throw new BadRequestException('Adjustment reason must be at most 200 characters');
    }

    await this.assertItem(tenantId, input.itemId);
    await this.assertWarehouse(tenantId, input.warehouseId);

    const referenceId = randomUUID();

    return this.dataSource.transaction(async (manager) => {
      const level = await this.applyLevelDelta(manager, {
        tenantId,
        itemId: input.itemId,
        warehouseId: input.warehouseId,
        delta: input.quantity,
        movementType: StockMovementType.ADJUSTMENT,
        referenceType: 'stock_adjustment',
        referenceId,
        reason,
      });
      return this.toStockLevelDto(level);
    });
  }

  async transferStock(
    tenantId: string,
    input: TransferStockRequest,
  ): Promise<TransferStockResult> {
    if (!Number.isFinite(input.quantity) || input.quantity <= 0) {
      throw new BadRequestException('Transfer quantity must be positive');
    }
    if (input.fromWarehouseId === input.toWarehouseId) {
      throw new BadRequestException('Transfer requires two different warehouses');
    }

    await this.assertItem(tenantId, input.itemId);
    await this.assertWarehouse(tenantId, input.fromWarehouseId);
    await this.assertWarehouse(tenantId, input.toWarehouseId);

    const referenceId = randomUUID();

    return this.dataSource.transaction(async (manager) => {
      const from = await this.applyLevelDelta(manager, {
        tenantId,
        itemId: input.itemId,
        warehouseId: input.fromWarehouseId,
        delta: -input.quantity,
        movementType: StockMovementType.TRANSFER,
        referenceType: 'stock_transfer',
        referenceId,
      });
      const to = await this.applyLevelDelta(manager, {
        tenantId,
        itemId: input.itemId,
        warehouseId: input.toWarehouseId,
        delta: input.quantity,
        movementType: StockMovementType.TRANSFER,
        referenceType: 'stock_transfer',
        referenceId,
      });
      return {
        from: this.toStockLevelDto(from),
        to: this.toStockLevelDto(to),
      };
    });
  }

  private async applyLevelDelta(
    manager: EntityManager,
    params: {
      tenantId: string;
      itemId: string;
      warehouseId: string;
      delta: number;
      movementType: StockMovementType;
      referenceType: string;
      referenceId: string;
      reason?: string | null;
    },
  ): Promise<StockLevelEntity> {
    const levels = manager.getRepository(StockLevelEntity);
    const movements = manager.getRepository(StockMovementEntity);

    let level = await levels.findOne({
      where: {
        tenantId: params.tenantId,
        itemId: params.itemId,
        warehouseId: params.warehouseId,
      },
    });

    const current = level ? Number(level.quantity) : 0;
    const next = current + params.delta;

    if (next < 0) {
      throw new SilkyError(
        ErrorCode.INSUFFICIENT_STOCK,
        `Insufficient stock for item ${params.itemId}`,
        {
          itemId: params.itemId,
          warehouseId: params.warehouseId,
          available: current,
          requested: Math.abs(params.delta),
        },
      );
    }

    if (!level) {
      level = levels.create({
        tenantId: params.tenantId,
        itemId: params.itemId,
        warehouseId: params.warehouseId,
        quantity: String(next),
      });
    } else {
      level.quantity = String(next);
    }
    await levels.save(level);

    await movements.save(
      movements.create({
        tenantId: params.tenantId,
        itemId: params.itemId,
        warehouseId: params.warehouseId,
        type: params.movementType,
        quantity: String(Math.abs(params.delta)),
        referenceType: params.referenceType,
        referenceId: params.referenceId,
        reason: params.reason ?? null,
        occurredAt: new Date(),
      }),
    );

    return level;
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

  private toWarehouseDto(row: WarehouseEntity): WarehouseDto {
    return {
      id: row.id,
      tenantId: row.tenantId,
      code: row.code,
      name: row.name,
    };
  }

  private toStockLevelDto(row: StockLevelEntity): StockLevelDto {
    return {
      id: row.id,
      tenantId: row.tenantId,
      itemId: row.itemId,
      warehouseId: row.warehouseId,
      quantity: Number(row.quantity),
    };
  }
}
