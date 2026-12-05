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
  StockTransferStatus,
  StocktakeStatus,
} from '@silky/common';
import type {
  AdjustStockRequest,
  CreateItemRequest,
  CreateStockTransferRequest,
  CreateStocktakeRequest,
  CreateWarehouseRequest,
  ItemDto,
  ListMasterQuery,
  ListReorderSuggestionsQuery,
  ListStockLevelsQuery,
  ListStockMovementsQuery,
  ListStockTransfersQuery,
  ListStocktakesQuery,
  PageMeta,
  ReceiveStockTransferRequest,
  ReorderSuggestionDto,
  StockLevelDto,
  StockMovementDto,
  StockTransferDto,
  StocktakeDto,
  TransferStockRequest,
  TransferStockResult,
  UpdateItemRequest,
  UpdateStockTransferRequest,
  UpdateStocktakeRequest,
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
  StockTransferEntity,
  StockTransferLineEntity,
  StocktakeEntity,
  StocktakeLineEntity,
  WarehouseEntity,
} from '@silky/database';
import { nextDocumentNumber } from '../../common/document-number.js';
import { findOneForUpdate } from '../../common/entity-lock.js';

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
    @InjectRepository(StocktakeEntity)
    private readonly stocktakes: Repository<StocktakeEntity>,
    @InjectRepository(StocktakeLineEntity)
    private readonly stocktakeLines: Repository<StocktakeLineEntity>,
    @InjectRepository(StockTransferEntity)
    private readonly stockTransfers: Repository<StockTransferEntity>,
    @InjectRepository(StockTransferLineEntity)
    private readonly stockTransferLines: Repository<StockTransferLineEntity>,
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
    const planning = this.normalizeItemPlanning({
      safetyStock: input.safetyStock,
      reorderPoint: input.reorderPoint,
    });
    const entity = this.items.create({
      tenantId,
      sku,
      name: input.name.trim(),
      unit: input.unit.trim(),
      category: this.normalizeOptionalText(input.category, 64),
      safetyStock: planning.safetyStock,
      reorderPoint: planning.reorderPoint,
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
      input.category === undefined &&
      input.safetyStock === undefined &&
      input.reorderPoint === undefined &&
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
    if (input.category !== undefined) {
      row.category = this.normalizeOptionalText(input.category, 64);
    }
    if (input.safetyStock !== undefined || input.reorderPoint !== undefined) {
      const planning = this.normalizeItemPlanning({
        safetyStock:
          input.safetyStock !== undefined
            ? input.safetyStock
            : row.safetyStock == null
              ? null
              : Number(row.safetyStock),
        reorderPoint:
          input.reorderPoint !== undefined
            ? input.reorderPoint
            : row.reorderPoint == null
              ? null
              : Number(row.reorderPoint),
      });
      if (input.safetyStock !== undefined) {
        row.safetyStock = planning.safetyStock;
      }
      if (input.reorderPoint !== undefined) {
        row.reorderPoint = planning.reorderPoint;
      }
      // Re-validate pair when only one side is patched against existing other.
      this.normalizeItemPlanning({
        safetyStock: row.safetyStock == null ? null : Number(row.safetyStock),
        reorderPoint: row.reorderPoint == null ? null : Number(row.reorderPoint),
      });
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

  async listReorderSuggestions(
    tenantId: string,
    query: ListReorderSuggestionsQuery = {},
  ): Promise<ReorderSuggestionDto[]> {
    if (query.warehouseId) {
      await this.assertWarehouse(tenantId, query.warehouseId);
    }

    const candidates = await this.items.find({
      where: {
        tenantId,
        isActive: true,
        reorderPoint: Not(IsNull()),
      },
      order: { sku: 'ASC' },
    });
    if (candidates.length === 0) {
      return [];
    }

    const levelWhere: { tenantId: string; warehouseId?: string } = { tenantId };
    if (query.warehouseId) {
      levelWhere.warehouseId = query.warehouseId;
    }
    const levels = await this.stockLevels.find({ where: levelWhere });
    const totals = new Map<
      string,
      { onHand: number; reserved: number; available: number }
    >();
    for (const level of levels) {
      const onHand = Number(level.quantity);
      const reserved = Number(level.reservedQuantity ?? 0);
      const prev = totals.get(level.itemId) ?? {
        onHand: 0,
        reserved: 0,
        available: 0,
      };
      totals.set(level.itemId, {
        onHand: prev.onHand + onHand,
        reserved: prev.reserved + reserved,
        available: prev.available + (onHand - reserved),
      });
    }

    const suggestions: ReorderSuggestionDto[] = [];
    for (const item of candidates) {
      const reorderPoint = Number(item.reorderPoint);
      if (!Number.isFinite(reorderPoint)) continue;
      const agg = totals.get(item.id) ?? {
        onHand: 0,
        reserved: 0,
        available: 0,
      };
      if (agg.available + 1e-9 >= reorderPoint) continue;

      const safetyStock =
        item.safetyStock == null ? null : Number(item.safetyStock);
      const suggestedQuantity = reorderPoint - agg.available;
      const dto: ReorderSuggestionDto = {
        itemId: item.id,
        sku: item.sku,
        name: item.name,
        unit: item.unit,
        safetyStock,
        reorderPoint,
        onHandQuantity: agg.onHand,
        reservedQuantity: agg.reserved,
        availableQuantity: agg.available,
        suggestedQuantity,
        belowSafety:
          safetyStock != null && agg.available + 1e-9 < safetyStock,
      };
      if (query.warehouseId) {
        dto.warehouseId = query.warehouseId;
      }
      suggestions.push(dto);
    }
    return suggestions;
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

  async assertItem(
    tenantId: string,
    itemId: string,
    options?: { requireActive?: boolean },
  ): Promise<ItemEntity> {
    const item = await this.items.findOne({ where: { id: itemId, tenantId } });
    if (!item) {
      throw new NotFoundException('Item not found');
    }
    if (options?.requireActive && !item.isActive) {
      throw new BadRequestException(`Item ${item.sku} is inactive`);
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

  /** Instant transfer: create DRAFT doc → issue → receive (compat wrapper). */
  async transferStock(
    tenantId: string,
    input: TransferStockRequest,
  ): Promise<TransferStockResult> {
    if (!Number.isFinite(input.quantity) || input.quantity <= 0) {
      throw new BadRequestException('Transfer quantity must be positive');
    }

    const doc = await this.createStockTransfer(tenantId, {
      fromWarehouseId: input.fromWarehouseId,
      toWarehouseId: input.toWarehouseId,
      lines: [{ itemId: input.itemId, quantity: input.quantity }],
    });
    await this.issueStockTransfer(tenantId, doc.id);
    await this.receiveStockTransfer(tenantId, doc.id, {});

    const [fromLevels, toLevels] = await Promise.all([
      this.listStockLevels(tenantId, {
        itemId: input.itemId,
        warehouseId: input.fromWarehouseId,
      }),
      this.listStockLevels(tenantId, {
        itemId: input.itemId,
        warehouseId: input.toWarehouseId,
      }),
    ]);
    const from = fromLevels[0];
    const to = toLevels[0];
    if (!from || !to) {
      throw new NotFoundException('Stock levels not found after transfer');
    }
    return { from, to };
  }

  async listStockTransfers(
    tenantId: string,
    query: ListStockTransfersQuery = {},
  ): Promise<{ items: StockTransferDto[]; meta: PageMeta }> {
    const page = Math.max(1, Number(query.page) || 1);
    const pageSize = Math.min(
      MAX_PAGE_SIZE,
      Math.max(1, Number(query.pageSize) || DEFAULT_PAGE_SIZE),
    );

    const qb = this.stockTransfers
      .createQueryBuilder('tr')
      .where('tr.tenantId = :tenantId', { tenantId });

    if (query.status) {
      if (!Object.values(StockTransferStatus).includes(query.status)) {
        throw new BadRequestException(`Invalid status: ${query.status}`);
      }
      qb.andWhere('tr.status = :status', { status: query.status });
    }
    const number = query.number?.trim();
    if (number) {
      qb.andWhere('LOWER(tr.number) LIKE :number', {
        number: `%${number.toLowerCase()}%`,
      });
    }
    if (query.fromWarehouseId) {
      qb.andWhere('tr.fromWarehouseId = :fromWarehouseId', {
        fromWarehouseId: query.fromWarehouseId,
      });
    }
    if (query.toWarehouseId) {
      qb.andWhere('tr.toWarehouseId = :toWarehouseId', {
        toWarehouseId: query.toWarehouseId,
      });
    }
    if (query.from) {
      const from = new Date(query.from);
      if (Number.isNaN(from.getTime())) {
        throw new BadRequestException(`Invalid from datetime: ${query.from}`);
      }
      qb.andWhere('tr.createdAt >= :from', { from });
    }
    if (query.to) {
      const to = new Date(query.to);
      if (Number.isNaN(to.getTime())) {
        throw new BadRequestException(`Invalid to datetime: ${query.to}`);
      }
      qb.andWhere('tr.createdAt <= :to', { to });
    }

    qb.orderBy('tr.createdAt', 'DESC')
      .skip((page - 1) * pageSize)
      .take(pageSize);

    const [rows, total] = await qb.getManyAndCount();
    const items = await Promise.all(rows.map((row) => this.toStockTransferDto(row)));
    return {
      items,
      meta: {
        page,
        pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / pageSize)),
      },
    };
  }

  async getStockTransfer(tenantId: string, transferId: string): Promise<StockTransferDto> {
    const row = await this.stockTransfers.findOne({ where: { id: transferId, tenantId } });
    if (!row) {
      throw new NotFoundException('Stock transfer not found');
    }
    return this.toStockTransferDto(row);
  }

  async createStockTransfer(
    tenantId: string,
    input: CreateStockTransferRequest,
  ): Promise<StockTransferDto> {
    this.assertTransferLines(input.lines);
    if (input.fromWarehouseId === input.toWarehouseId) {
      throw new BadRequestException('Transfer requires two different warehouses');
    }
    await this.assertWarehouse(tenantId, input.fromWarehouseId);
    await this.assertWarehouse(tenantId, input.toWarehouseId);

    const itemIds = new Set<string>();
    for (const line of input.lines) {
      if (itemIds.has(line.itemId)) {
        throw new BadRequestException('Duplicate item on transfer lines');
      }
      itemIds.add(line.itemId);
      await this.assertItem(tenantId, line.itemId, { requireActive: true });
    }

    const reason = this.normalizeTransferReason(input.reason);

    return this.dataSource.transaction(async (manager) => {
      const headers = manager.getRepository(StockTransferEntity);
      const linesRepo = manager.getRepository(StockTransferLineEntity);

      const doc = await headers.save(
        headers.create({
          tenantId,
          number: nextDocumentNumber('TRF'),
          fromWarehouseId: input.fromWarehouseId,
          toWarehouseId: input.toWarehouseId,
          status: StockTransferStatus.DRAFT,
          reason,
          issuedAt: null,
          receivedAt: null,
        }),
      );

      await linesRepo.save(
        input.lines.map((line) =>
          linesRepo.create({
            tenantId,
            stockTransferId: doc.id,
            itemId: line.itemId,
            quantity: String(line.quantity),
            shippedQuantity: '0',
            receivedQuantity: '0',
          }),
        ),
      );

      return this.toStockTransferDto(
        doc,
        await linesRepo.find({ where: { stockTransferId: doc.id, tenantId } }),
      );
    });
  }

  async updateStockTransfer(
    tenantId: string,
    transferId: string,
    input: UpdateStockTransferRequest,
  ): Promise<StockTransferDto> {
    if (
      input.fromWarehouseId === undefined &&
      input.toWarehouseId === undefined &&
      input.reason === undefined &&
      input.lines === undefined
    ) {
      throw new BadRequestException('At least one field is required');
    }
    if (input.lines !== undefined) {
      this.assertTransferLines(input.lines);
    }

    return this.dataSource.transaction(async (manager) => {
      const headers = manager.getRepository(StockTransferEntity);
      const linesRepo = manager.getRepository(StockTransferLineEntity);

      const doc = await headers.findOne({ where: { id: transferId, tenantId } });
      if (!doc) {
        throw new NotFoundException('Stock transfer not found');
      }
      if (doc.status !== StockTransferStatus.DRAFT) {
        throw new BadRequestException(`Cannot update transfer in status ${doc.status}`);
      }

      if (input.fromWarehouseId !== undefined) {
        await this.assertWarehouse(tenantId, input.fromWarehouseId);
        doc.fromWarehouseId = input.fromWarehouseId;
      }
      if (input.toWarehouseId !== undefined) {
        await this.assertWarehouse(tenantId, input.toWarehouseId);
        doc.toWarehouseId = input.toWarehouseId;
      }
      if (doc.fromWarehouseId === doc.toWarehouseId) {
        throw new BadRequestException('Transfer requires two different warehouses');
      }
      if (input.reason !== undefined) {
        doc.reason = this.normalizeTransferReason(input.reason);
      }
      await headers.save(doc);

      if (input.lines !== undefined) {
        const itemIds = new Set<string>();
        for (const line of input.lines) {
          if (itemIds.has(line.itemId)) {
            throw new BadRequestException('Duplicate item on transfer lines');
          }
          itemIds.add(line.itemId);
          await this.assertItem(tenantId, line.itemId, { requireActive: true });
        }
        await linesRepo.delete({ stockTransferId: doc.id, tenantId });
        await linesRepo.save(
          input.lines.map((line) =>
            linesRepo.create({
              tenantId,
              stockTransferId: doc.id,
              itemId: line.itemId,
              quantity: String(line.quantity),
              shippedQuantity: '0',
              receivedQuantity: '0',
            }),
          ),
        );
      }

      return this.toStockTransferDto(
        doc,
        await linesRepo.find({ where: { stockTransferId: doc.id, tenantId } }),
      );
    });
  }

  async deleteStockTransfer(tenantId: string, transferId: string): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const headers = manager.getRepository(StockTransferEntity);
      const linesRepo = manager.getRepository(StockTransferLineEntity);
      const doc = await headers.findOne({ where: { id: transferId, tenantId } });
      if (!doc) {
        throw new NotFoundException('Stock transfer not found');
      }
      if (doc.status !== StockTransferStatus.DRAFT) {
        throw new BadRequestException(`Cannot delete transfer in status ${doc.status}`);
      }
      await linesRepo.delete({ stockTransferId: doc.id, tenantId });
      await headers.remove(doc);
    });
  }

  async cancelStockTransfer(tenantId: string, transferId: string): Promise<StockTransferDto> {
    const doc = await this.stockTransfers.findOne({ where: { id: transferId, tenantId } });
    if (!doc) {
      throw new NotFoundException('Stock transfer not found');
    }
    if (doc.status !== StockTransferStatus.DRAFT) {
      throw new BadRequestException(`Cannot cancel transfer in status ${doc.status}`);
    }
    doc.status = StockTransferStatus.CANCELLED;
    await this.stockTransfers.save(doc);
    return this.toStockTransferDto(doc);
  }

  async issueStockTransfer(tenantId: string, transferId: string): Promise<StockTransferDto> {
    return this.dataSource.transaction(async (manager) => {
      const headers = manager.getRepository(StockTransferEntity);
      const linesRepo = manager.getRepository(StockTransferLineEntity);

      const doc = await findOneForUpdate(manager, headers, { id: transferId, tenantId });
      if (!doc) {
        throw new NotFoundException('Stock transfer not found');
      }
      if (doc.status !== StockTransferStatus.DRAFT) {
        throw new BadRequestException(`Cannot issue transfer in status ${doc.status}`);
      }

      const lines = await linesRepo.find({
        where: { stockTransferId: doc.id, tenantId },
      });
      if (!lines.length) {
        throw new BadRequestException('Stock transfer has no lines');
      }

      for (const line of lines) {
        const qty = Number(line.quantity);
        await this.applyLevelDelta(manager, {
          tenantId,
          itemId: line.itemId,
          warehouseId: doc.fromWarehouseId,
          delta: -qty,
          movementType: StockMovementType.TRANSFER,
          referenceType: 'stock_transfer',
          referenceId: doc.id,
          reason: doc.reason,
        });
        line.shippedQuantity = String(qty);
      }
      await linesRepo.save(lines);

      doc.status = StockTransferStatus.ISSUED;
      doc.issuedAt = new Date();
      await headers.save(doc);
      return this.toStockTransferDto(doc, lines);
    });
  }

  async receiveStockTransfer(
    tenantId: string,
    transferId: string,
    input: ReceiveStockTransferRequest,
  ): Promise<StockTransferDto> {
    return this.dataSource.transaction(async (manager) => {
      const headers = manager.getRepository(StockTransferEntity);
      const linesRepo = manager.getRepository(StockTransferLineEntity);

      const doc = await findOneForUpdate(manager, headers, { id: transferId, tenantId });
      if (!doc) {
        throw new NotFoundException('Stock transfer not found');
      }
      if (
        doc.status !== StockTransferStatus.ISSUED &&
        doc.status !== StockTransferStatus.PARTIALLY_RECEIVED
      ) {
        throw new BadRequestException(`Cannot receive transfer in status ${doc.status}`);
      }

      const lines = await linesRepo.find({
        where: { stockTransferId: doc.id, tenantId },
      });
      if (!lines.length) {
        throw new BadRequestException('Stock transfer has no lines');
      }

      const lineById = new Map(lines.map((line) => [line.id, line]));
      const receivePlan =
        input.lines ??
        lines
          .map((line) => ({
            lineId: line.id,
            quantity: Number(line.shippedQuantity) - Number(line.receivedQuantity),
          }))
          .filter((line) => line.quantity > 1e-9);

      if (!receivePlan.length) {
        throw new BadRequestException('Nothing left to receive on this transfer');
      }

      for (const plan of receivePlan) {
        if (!Number.isFinite(plan.quantity) || plan.quantity <= 0) {
          throw new BadRequestException('Receive quantity must be positive');
        }
        const line = lineById.get(plan.lineId);
        if (!line) {
          throw new BadRequestException(`Transfer line not found: ${plan.lineId}`);
        }
        const shipped = Number(line.shippedQuantity);
        const received = Number(line.receivedQuantity);
        const remaining = shipped - received;
        if (plan.quantity > remaining + 1e-9) {
          throw new BadRequestException(
            `Receive quantity ${plan.quantity} exceeds remaining ${remaining}`,
          );
        }

        await this.applyLevelDelta(manager, {
          tenantId,
          itemId: line.itemId,
          warehouseId: doc.toWarehouseId,
          delta: plan.quantity,
          movementType: StockMovementType.TRANSFER,
          referenceType: 'stock_transfer',
          referenceId: doc.id,
          reason: doc.reason,
        });
        line.receivedQuantity = String(received + plan.quantity);
      }
      await linesRepo.save(lines);

      if (!doc.receivedAt) {
        doc.receivedAt = new Date();
      }
      this.applyStockTransferReceivedStatus(doc, lines);
      await headers.save(doc);
      return this.toStockTransferDto(doc, lines);
    });
  }

  async listStocktakes(
    tenantId: string,
    query: ListStocktakesQuery = {},
  ): Promise<{ items: StocktakeDto[]; meta: PageMeta }> {
    const page = Math.max(1, Number(query.page) || 1);
    const pageSize = Math.min(
      MAX_PAGE_SIZE,
      Math.max(1, Number(query.pageSize) || DEFAULT_PAGE_SIZE),
    );

    const qb = this.stocktakes
      .createQueryBuilder('st')
      .where('st.tenantId = :tenantId', { tenantId });

    if (query.status) {
      if (!Object.values(StocktakeStatus).includes(query.status)) {
        throw new BadRequestException(`Invalid status: ${query.status}`);
      }
      qb.andWhere('st.status = :status', { status: query.status });
    }

    const number = query.number?.trim();
    if (number) {
      qb.andWhere('LOWER(st.number) LIKE :number', {
        number: `%${number.toLowerCase()}%`,
      });
    }

    if (query.warehouseId) {
      qb.andWhere('st.warehouseId = :warehouseId', { warehouseId: query.warehouseId });
    }

    if (query.from) {
      const from = new Date(query.from);
      if (Number.isNaN(from.getTime())) {
        throw new BadRequestException(`Invalid from datetime: ${query.from}`);
      }
      qb.andWhere('st.createdAt >= :from', { from });
    }

    if (query.to) {
      const to = new Date(query.to);
      if (Number.isNaN(to.getTime())) {
        throw new BadRequestException(`Invalid to datetime: ${query.to}`);
      }
      qb.andWhere('st.createdAt <= :to', { to });
    }

    qb.orderBy('st.createdAt', 'DESC')
      .skip((page - 1) * pageSize)
      .take(pageSize);

    const [rows, total] = await qb.getManyAndCount();
    const items = await Promise.all(rows.map((row) => this.toStocktakeDto(row)));
    return {
      items,
      meta: {
        page,
        pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / pageSize)),
      },
    };
  }

  async getStocktake(tenantId: string, stocktakeId: string): Promise<StocktakeDto> {
    const row = await this.stocktakes.findOne({ where: { id: stocktakeId, tenantId } });
    if (!row) {
      throw new NotFoundException('Stocktake not found');
    }
    return this.toStocktakeDto(row);
  }

  async createStocktake(
    tenantId: string,
    input: CreateStocktakeRequest,
  ): Promise<StocktakeDto> {
    if (!input.lines?.length) {
      throw new BadRequestException('Stocktake requires at least one line');
    }
    await this.assertWarehouse(tenantId, input.warehouseId);

    const itemIds = new Set<string>();
    for (const line of input.lines) {
      if (itemIds.has(line.itemId)) {
        throw new BadRequestException('Duplicate item on stocktake lines');
      }
      itemIds.add(line.itemId);
      await this.assertItem(tenantId, line.itemId, { requireActive: true });
      if (
        line.countedQuantity !== undefined &&
        (!Number.isFinite(line.countedQuantity) || line.countedQuantity < 0)
      ) {
        throw new BadRequestException('Counted quantity must be a non-negative number');
      }
    }

    const reason = input.reason?.trim() || null;
    if (reason && reason.length > 200) {
      throw new BadRequestException('Reason must be at most 200 characters');
    }

    return this.dataSource.transaction(async (manager) => {
      const headers = manager.getRepository(StocktakeEntity);
      const linesRepo = manager.getRepository(StocktakeLineEntity);
      const levels = manager.getRepository(StockLevelEntity);

      const doc = await headers.save(
        headers.create({
          tenantId,
          number: nextDocumentNumber('STK'),
          warehouseId: input.warehouseId,
          status: StocktakeStatus.DRAFT,
          reason,
          postedAt: null,
        }),
      );

      const lineRows = [];
      for (const line of input.lines) {
        const level = await levels.findOne({
          where: {
            tenantId,
            itemId: line.itemId,
            warehouseId: input.warehouseId,
          },
        });
        const systemQuantity = level ? Number(level.quantity) : 0;
        lineRows.push(
          linesRepo.create({
            tenantId,
            stocktakeId: doc.id,
            itemId: line.itemId,
            systemQuantity: String(systemQuantity),
            countedQuantity:
              line.countedQuantity === undefined ? null : String(line.countedQuantity),
          }),
        );
      }
      await linesRepo.save(lineRows);

      return this.toStocktakeDto(
        doc,
        await linesRepo.find({ where: { stocktakeId: doc.id, tenantId } }),
      );
    });
  }

  async updateStocktake(
    tenantId: string,
    stocktakeId: string,
    input: UpdateStocktakeRequest,
  ): Promise<StocktakeDto> {
    if (input.reason === undefined && input.lines === undefined) {
      throw new BadRequestException('At least one field is required');
    }
    if (input.lines !== undefined && input.lines.length === 0) {
      throw new BadRequestException('Stocktake requires at least one line');
    }

    return this.dataSource.transaction(async (manager) => {
      const headers = manager.getRepository(StocktakeEntity);
      const linesRepo = manager.getRepository(StocktakeLineEntity);
      const levels = manager.getRepository(StockLevelEntity);

      const doc = await headers.findOne({ where: { id: stocktakeId, tenantId } });
      if (!doc) {
        throw new NotFoundException('Stocktake not found');
      }
      if (doc.status !== StocktakeStatus.DRAFT) {
        throw new BadRequestException(`Cannot update stocktake in status ${doc.status}`);
      }

      if (input.reason !== undefined) {
        const reason = input.reason?.trim() || null;
        if (reason && reason.length > 200) {
          throw new BadRequestException('Reason must be at most 200 characters');
        }
        doc.reason = reason;
        await headers.save(doc);
      }

      if (input.lines !== undefined) {
        const itemIds = new Set<string>();
        for (const line of input.lines) {
          if (itemIds.has(line.itemId)) {
            throw new BadRequestException('Duplicate item on stocktake lines');
          }
          itemIds.add(line.itemId);
          await this.assertItem(tenantId, line.itemId, { requireActive: true });
          if (
            line.countedQuantity !== undefined &&
            (!Number.isFinite(line.countedQuantity) || line.countedQuantity < 0)
          ) {
            throw new BadRequestException('Counted quantity must be a non-negative number');
          }
        }

        await linesRepo.delete({ stocktakeId: doc.id, tenantId });
        const lineRows = [];
        for (const line of input.lines) {
          const level = await levels.findOne({
            where: {
              tenantId,
              itemId: line.itemId,
              warehouseId: doc.warehouseId,
            },
          });
          const systemQuantity = level ? Number(level.quantity) : 0;
          lineRows.push(
            linesRepo.create({
              tenantId,
              stocktakeId: doc.id,
              itemId: line.itemId,
              systemQuantity: String(systemQuantity),
              countedQuantity:
                line.countedQuantity === undefined ? null : String(line.countedQuantity),
            }),
          );
        }
        await linesRepo.save(lineRows);
      }

      return this.toStocktakeDto(
        doc,
        await linesRepo.find({ where: { stocktakeId: doc.id, tenantId } }),
      );
    });
  }

  async deleteStocktake(tenantId: string, stocktakeId: string): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const headers = manager.getRepository(StocktakeEntity);
      const linesRepo = manager.getRepository(StocktakeLineEntity);
      const doc = await headers.findOne({ where: { id: stocktakeId, tenantId } });
      if (!doc) {
        throw new NotFoundException('Stocktake not found');
      }
      if (doc.status !== StocktakeStatus.DRAFT) {
        throw new BadRequestException(`Cannot delete stocktake in status ${doc.status}`);
      }
      await linesRepo.delete({ stocktakeId: doc.id, tenantId });
      await headers.remove(doc);
    });
  }

  async submitStocktake(tenantId: string, stocktakeId: string): Promise<StocktakeDto> {
    const doc = await this.stocktakes.findOne({ where: { id: stocktakeId, tenantId } });
    if (!doc) {
      throw new NotFoundException('Stocktake not found');
    }
    if (doc.status !== StocktakeStatus.DRAFT) {
      throw new BadRequestException(`Cannot submit stocktake in status ${doc.status}`);
    }

    const lines = await this.stocktakeLines.find({
      where: { stocktakeId: doc.id, tenantId },
    });
    if (!lines.length) {
      throw new BadRequestException('Stocktake has no lines');
    }
    for (const line of lines) {
      if (line.countedQuantity == null) {
        throw new BadRequestException('All lines must have a counted quantity before submit');
      }
    }

    doc.status = StocktakeStatus.COUNTED;
    await this.stocktakes.save(doc);
    return this.toStocktakeDto(doc, lines);
  }

  async cancelStocktake(tenantId: string, stocktakeId: string): Promise<StocktakeDto> {
    const doc = await this.stocktakes.findOne({ where: { id: stocktakeId, tenantId } });
    if (!doc) {
      throw new NotFoundException('Stocktake not found');
    }
    if (
      doc.status !== StocktakeStatus.DRAFT &&
      doc.status !== StocktakeStatus.COUNTED
    ) {
      throw new BadRequestException(`Cannot cancel stocktake in status ${doc.status}`);
    }

    doc.status = StocktakeStatus.CANCELLED;
    await this.stocktakes.save(doc);
    return this.toStocktakeDto(doc);
  }

  async refreshStocktakeSystem(
    tenantId: string,
    stocktakeId: string,
  ): Promise<StocktakeDto> {
    return this.dataSource.transaction(async (manager) => {
      const headers = manager.getRepository(StocktakeEntity);
      const linesRepo = manager.getRepository(StocktakeLineEntity);
      const levels = manager.getRepository(StockLevelEntity);

      const doc = await headers.findOne({ where: { id: stocktakeId, tenantId } });
      if (!doc) {
        throw new NotFoundException('Stocktake not found');
      }
      if (doc.status !== StocktakeStatus.DRAFT) {
        throw new BadRequestException(
          `Cannot refresh system quantities in status ${doc.status}`,
        );
      }

      const lines = await linesRepo.find({ where: { stocktakeId: doc.id, tenantId } });
      for (const line of lines) {
        const level = await levels.findOne({
          where: {
            tenantId,
            itemId: line.itemId,
            warehouseId: doc.warehouseId,
          },
        });
        line.systemQuantity = String(level ? Number(level.quantity) : 0);
      }
      await linesRepo.save(lines);
      return this.toStocktakeDto(doc, lines);
    });
  }

  async postStocktake(tenantId: string, stocktakeId: string): Promise<StocktakeDto> {
    return this.dataSource.transaction(async (manager) => {
      const headers = manager.getRepository(StocktakeEntity);
      const linesRepo = manager.getRepository(StocktakeLineEntity);

      const doc = await headers.findOne({ where: { id: stocktakeId, tenantId } });
      if (!doc) {
        throw new NotFoundException('Stocktake not found');
      }
      if (doc.status !== StocktakeStatus.COUNTED) {
        throw new BadRequestException(`Cannot post stocktake in status ${doc.status}`);
      }

      const lines = await linesRepo.find({ where: { stocktakeId: doc.id, tenantId } });
      const reason =
        doc.reason?.trim() ||
        `Stocktake ${doc.number}`.slice(0, 200);

      // Refresh system qty from current on-hand so post is not based on a stale COUNTED snapshot.
      for (const line of lines) {
        if (line.countedQuantity == null) {
          throw new BadRequestException('Counted quantity is required on every line');
        }
        const level = await this.findStockLevelLocked(manager, {
          tenantId,
          itemId: line.itemId,
          warehouseId: doc.warehouseId,
        });
        const systemQuantity = level ? Number(level.quantity) : 0;
        line.systemQuantity = String(systemQuantity);
        const countedQuantity = Number(line.countedQuantity);
        const variance = countedQuantity - systemQuantity;
        if (Math.abs(variance) <= 1e-9) {
          continue;
        }

        await this.applyLevelDelta(manager, {
          tenantId,
          itemId: line.itemId,
          warehouseId: doc.warehouseId,
          delta: variance,
          movementType: StockMovementType.ADJUSTMENT,
          referenceType: 'stocktake',
          referenceId: doc.id,
          reason,
        });
      }
      await linesRepo.save(lines);

      doc.status = StocktakeStatus.POSTED;
      doc.postedAt = new Date();
      await headers.save(doc);
      return this.toStocktakeDto(doc, lines);
    });
  }

  private async toStocktakeDto(
    row: StocktakeEntity,
    lines?: StocktakeLineEntity[],
  ): Promise<StocktakeDto> {
    const resolvedLines =
      lines ??
      (await this.stocktakeLines.find({
        where: { stocktakeId: row.id, tenantId: row.tenantId },
      }));

    return {
      id: row.id,
      tenantId: row.tenantId,
      number: row.number,
      warehouseId: row.warehouseId,
      status: row.status,
      reason: row.reason ?? null,
      postedAt: row.postedAt?.toISOString() ?? null,
      lines: resolvedLines.map((line) => {
        const systemQuantity = Number(line.systemQuantity);
        const countedQuantity =
          line.countedQuantity == null ? null : Number(line.countedQuantity);
        return {
          id: line.id,
          itemId: line.itemId,
          systemQuantity,
          countedQuantity,
          variance:
            countedQuantity == null ? 0 : countedQuantity - systemQuantity,
        };
      }),
    };
  }

  private async toStockTransferDto(
    row: StockTransferEntity,
    lines?: StockTransferLineEntity[],
  ): Promise<StockTransferDto> {
    const resolvedLines =
      lines ??
      (await this.stockTransferLines.find({
        where: { stockTransferId: row.id, tenantId: row.tenantId },
      }));

    return {
      id: row.id,
      tenantId: row.tenantId,
      number: row.number,
      fromWarehouseId: row.fromWarehouseId,
      toWarehouseId: row.toWarehouseId,
      status: row.status,
      reason: row.reason ?? null,
      issuedAt: row.issuedAt?.toISOString() ?? null,
      receivedAt: row.receivedAt?.toISOString() ?? null,
      lines: resolvedLines.map((line) => ({
        id: line.id,
        itemId: line.itemId,
        quantity: Number(line.quantity),
        shippedQuantity: Number(line.shippedQuantity),
        receivedQuantity: Number(line.receivedQuantity),
      })),
    };
  }

  private assertTransferLines(
    lines: Array<{ itemId: string; quantity: number }>,
  ): void {
    if (!lines.length) {
      throw new BadRequestException('Stock transfer requires at least one line');
    }
    for (const line of lines) {
      if (!Number.isFinite(line.quantity) || line.quantity <= 0) {
        throw new BadRequestException('Transfer line quantity must be positive');
      }
    }
  }

  private normalizeTransferReason(reason?: string | null): string | null {
    return this.normalizeOptionalText(reason, 200);
  }

  private applyStockTransferReceivedStatus(
    doc: StockTransferEntity,
    lines: StockTransferLineEntity[],
  ): void {
    const allReceived = lines.every(
      (line) => Number(line.receivedQuantity) + 1e-9 >= Number(line.shippedQuantity),
    );
    const anyReceived = lines.some((line) => Number(line.receivedQuantity) > 1e-9);
    if (allReceived) {
      doc.status = StockTransferStatus.RECEIVED;
    } else if (anyReceived) {
      doc.status = StockTransferStatus.PARTIALLY_RECEIVED;
    } else {
      doc.status = StockTransferStatus.ISSUED;
    }
  }

  /**
   * Reserve available stock for a confirmed sales order (no stock_movements row).
   * Must run inside the caller's transaction when `manager` is provided.
   */
  async reserveStock(input: {
    tenantId: string;
    itemId: string;
    warehouseId: string;
    quantity: number;
    manager: EntityManager;
  }): Promise<StockLevelEntity> {
    if (!Number.isFinite(input.quantity) || input.quantity <= 0) {
      throw new BadRequestException('Reserve quantity must be positive');
    }

    const levels = input.manager.getRepository(StockLevelEntity);
    let level = await this.findStockLevelLocked(input.manager, {
      tenantId: input.tenantId,
      itemId: input.itemId,
      warehouseId: input.warehouseId,
    });

    const onHand = level ? Number(level.quantity) : 0;
    const reserved = level ? Number(level.reservedQuantity) : 0;
    const available = onHand - reserved;

    if (input.quantity > available + 1e-9) {
      throw new SilkyError(
        ErrorCode.INSUFFICIENT_STOCK,
        `Insufficient available stock for item ${input.itemId}`,
        {
          itemId: input.itemId,
          warehouseId: input.warehouseId,
          available,
          requested: input.quantity,
        },
      );
    }

    if (!level) {
      level = levels.create({
        tenantId: input.tenantId,
        itemId: input.itemId,
        warehouseId: input.warehouseId,
        quantity: '0',
        reservedQuantity: String(input.quantity),
      });
    } else {
      level.reservedQuantity = String(reserved + input.quantity);
    }
    return levels.save(level);
  }

  /** Release previously reserved qty (no stock_movements row). */
  async releaseReservation(input: {
    tenantId: string;
    itemId: string;
    warehouseId: string;
    quantity: number;
    manager: EntityManager;
  }): Promise<StockLevelEntity> {
    if (!Number.isFinite(input.quantity) || input.quantity <= 0) {
      throw new BadRequestException('Release quantity must be positive');
    }

    const level = await this.findStockLevelLocked(input.manager, {
      tenantId: input.tenantId,
      itemId: input.itemId,
      warehouseId: input.warehouseId,
    });

    const reserved = level ? Number(level.reservedQuantity) : 0;
    if (!level || input.quantity > reserved + 1e-9) {
      throw new BadRequestException(
        `Cannot release reservation ${input.quantity}; reserved is ${reserved}`,
      );
    }

    level.reservedQuantity = String(reserved - input.quantity);
    return input.manager.getRepository(StockLevelEntity).save(level);
  }

  /** Lock stock level row when the driver supports it (postgres); sql.js relies on single-writer. */
  private async findStockLevelLocked(
    manager: EntityManager,
    where: { tenantId: string; itemId: string; warehouseId: string },
  ): Promise<StockLevelEntity | null> {
    return findOneForUpdate(manager, manager.getRepository(StockLevelEntity), where);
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

    let level = await this.findStockLevelLocked(manager, {
      tenantId: params.tenantId,
      itemId: params.itemId,
      warehouseId: params.warehouseId,
    });

    const current = level ? Number(level.quantity) : 0;
    const reserved = level ? Number(level.reservedQuantity) : 0;
    const next = current + params.delta;

    if (next < 0 || next + 1e-9 < reserved) {
      const available = current - reserved;
      throw new SilkyError(
        ErrorCode.INSUFFICIENT_STOCK,
        `Insufficient stock for item ${params.itemId}`,
        {
          itemId: params.itemId,
          warehouseId: params.warehouseId,
          available: Math.max(0, available),
          onHand: current,
          reserved,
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
        reservedQuantity: '0',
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

  private normalizeOptionalText(
    value: string | null | undefined,
    maxLen: number,
  ): string | null {
    if (value == null) {
      return null;
    }
    const trimmed = value.trim();
    if (!trimmed) {
      return null;
    }
    if (trimmed.length > maxLen) {
      throw new BadRequestException(`Text must be at most ${maxLen} characters`);
    }
    return trimmed;
  }

  private normalizeItemPlanning(input: {
    safetyStock?: number | null;
    reorderPoint?: number | null;
  }): { safetyStock: string | null; reorderPoint: string | null } {
    const toQty = (value: number | null | undefined, label: string): string | null => {
      if (value == null) {
        return null;
      }
      if (!Number.isFinite(value) || value < 0) {
        throw new BadRequestException(`${label} must be a non-negative number`);
      }
      return String(value);
    };

    const safetyStock = toQty(input.safetyStock, 'safetyStock');
    const reorderPoint = toQty(input.reorderPoint, 'reorderPoint');
    if (
      safetyStock != null &&
      reorderPoint != null &&
      Number(reorderPoint) + 1e-9 < Number(safetyStock)
    ) {
      throw new BadRequestException('reorderPoint must be >= safetyStock');
    }
    return { safetyStock, reorderPoint };
  }

  private toItemDto(row: ItemEntity): ItemDto {
    return {
      id: row.id,
      tenantId: row.tenantId,
      sku: row.sku,
      name: row.name,
      unit: row.unit,
      category: row.category ?? null,
      safetyStock: row.safetyStock == null ? null : Number(row.safetyStock),
      reorderPoint: row.reorderPoint == null ? null : Number(row.reorderPoint),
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
    const quantity = Number(row.quantity);
    const reservedQuantity = Number(row.reservedQuantity ?? 0);
    return {
      id: row.id,
      tenantId: row.tenantId,
      itemId: row.itemId,
      warehouseId: row.warehouseId,
      quantity,
      reservedQuantity,
      availableQuantity: quantity - reservedQuantity,
    };
  }
}
