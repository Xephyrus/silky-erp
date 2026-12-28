import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, IsNull, Not, Repository } from 'typeorm';
import {
  DEFAULT_PAGE_SIZE,
  LotStatus,
  MAX_PAGE_SIZE,
  SalesOrderStatus,
  WorkOrderStatus,
} from '@silky/common';
import type {
  CreateItemRequest,
  ItemDto,
  ListMasterQuery,
  ListReorderSuggestionsQuery,
  Paginated,
  ReorderSuggestionDto,
  UpdateItemRequest,
} from '@silky/contracts';
import {
  BomEntity,
  BomLineEntity,
  ItemEntity,
  LotEntity,
  PurchaseOrderEntity,
  PurchaseOrderLineEntity,
  SalesOrderEntity,
  SalesOrderLineEntity,
  StockLevelEntity,
  WarehouseEntity,
  WorkOrderEntity,
  WorkOrderLineEntity,
} from '@silky/database';
import { createReferenceCache } from '../../common/ttl-cache.js';
import {
  OPEN_PURCHASE_SUPPLY_STATUSES,
  openPurchaseRemaining,
} from '../purchase/open-purchase-supply.util.js';
import { InventoryLocationService } from './inventory-location.service.js';

@Injectable()
export class InventoryItemService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly locations: InventoryLocationService,
    @InjectRepository(ItemEntity)
    private readonly items: Repository<ItemEntity>,
    @InjectRepository(LotEntity)
    private readonly lots: Repository<LotEntity>,
    @InjectRepository(WarehouseEntity)
    private readonly warehouses: Repository<WarehouseEntity>,
    @InjectRepository(StockLevelEntity)
    private readonly stockLevels: Repository<StockLevelEntity>,
  ) {}

  private readonly referenceCache = createReferenceCache();

  async listItems(
    tenantId: string,
    query: ListMasterQuery = {},
  ): Promise<Paginated<ItemDto>> {
    const page = Math.max(1, Number(query.page) || 1);
    const pageSize = Math.min(
      MAX_PAGE_SIZE,
      Math.max(1, Number(query.pageSize) || DEFAULT_PAGE_SIZE),
    );
    const deletedOnly = Boolean(query.deletedOnly);
    return this.referenceCache.getOrLoad(
      `items:${tenantId}:${deletedOnly ? 'deleted' : 'active'}:p${page}:s${pageSize}`,
      async () => {
        const [rows, total] = await this.items.findAndCount({
          where: deletedOnly
            ? { tenantId, deletedAt: Not(IsNull()) }
            : { tenantId },
          withDeleted: deletedOnly,
          order: { sku: 'ASC' },
          skip: (page - 1) * pageSize,
          take: pageSize,
        });
        return {
          items: rows.map((row) => this.toItemDto(row)),
          meta: {
            page,
            pageSize,
            total,
            totalPages: Math.max(1, Math.ceil(total / pageSize)),
          },
        };
      },
    );
  }

  async getItem(tenantId: string, itemId: string): Promise<ItemDto> {
    const row = await this.items.findOne({ where: { id: itemId, tenantId } });
    if (!row) {
      throw new NotFoundException('inventory.item.notFound');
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
      inspectionRequired: Boolean(input.inspectionRequired),
      serialTracked: Boolean(input.serialTracked),
    });
    const saved = await this.items.save(entity);
    this.referenceCache.deletePrefix(`items:${tenantId}:`);
    return this.toItemDto(saved);
  }

  async updateItem(
    tenantId: string,
    itemId: string,
    input: UpdateItemRequest,
  ): Promise<ItemDto> {
    const row = await this.items.findOne({ where: { id: itemId, tenantId } });
    if (!row) {
      throw new NotFoundException('inventory.item.notFound');
    }
    if (
      input.sku === undefined &&
      input.name === undefined &&
      input.unit === undefined &&
      input.category === undefined &&
      input.safetyStock === undefined &&
      input.reorderPoint === undefined &&
      input.isActive === undefined &&
      input.inspectionRequired === undefined &&
      input.serialTracked === undefined
    ) {
      throw new BadRequestException('common.atLeastOneField');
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
    if (input.inspectionRequired !== undefined) {
      row.inspectionRequired = Boolean(input.inspectionRequired);
    }
    if (input.serialTracked !== undefined) {
      row.serialTracked = Boolean(input.serialTracked);
    }
    const saved = await this.items.save(row);
    this.referenceCache.deletePrefix(`items:${tenantId}:`);
    return this.toItemDto(saved);
  }

  async deleteItem(tenantId: string, itemId: string): Promise<void> {
    const row = await this.items.findOne({ where: { id: itemId, tenantId } });
    if (!row) {
      throw new NotFoundException('inventory.item.notFound');
    }

    const levels = await this.stockLevels.find({ where: { tenantId, itemId } });
    if (levels.some((level) => Number(level.quantity) > 0)) {
      throw new BadRequestException('inventory.item.cannotDeleteWithStock');
    }

    const openPoLines = await this.dataSource
      .getRepository(PurchaseOrderLineEntity)
      .createQueryBuilder('line')
      .innerJoin(PurchaseOrderEntity, 'po', 'po.id = line.purchaseOrderId')
      .where('line.tenantId = :tenantId', { tenantId })
      .andWhere('line.itemId = :itemId', { itemId })
      .andWhere('po.status IN (:...statuses)', {
        statuses: OPEN_PURCHASE_SUPPLY_STATUSES,
      })
      .getCount();
    if (openPoLines > 0) {
      throw new BadRequestException('inventory.item.cannotDeleteOpenPo');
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
      throw new BadRequestException('inventory.item.cannotDeleteOpenSo');
    }

    const activeBomAsFg = await this.dataSource.getRepository(BomEntity).count({
      where: { tenantId, itemId, isActive: true },
    });
    if (activeBomAsFg > 0) {
      throw new BadRequestException('inventory.item.cannotDeleteActiveBomFg');
    }
    const activeBomAsComponent = await this.dataSource
      .getRepository(BomLineEntity)
      .createQueryBuilder('line')
      .innerJoin(BomEntity, 'bom', 'bom.id = line.bomId')
      .where('line.tenantId = :tenantId', { tenantId })
      .andWhere('line.componentItemId = :itemId', { itemId })
      .andWhere('bom.isActive = :active', { active: true })
      .getCount();
    if (activeBomAsComponent > 0) {
      throw new BadRequestException('inventory.item.cannotDeleteActiveBomComponent');
    }

    const openWoStatuses = [
      WorkOrderStatus.DRAFT,
      WorkOrderStatus.RELEASED,
      WorkOrderStatus.IN_PROGRESS,
    ];
    const openWoAsFg = await this.dataSource.getRepository(WorkOrderEntity).count({
      where: { tenantId, itemId, status: In(openWoStatuses) },
    });
    if (openWoAsFg > 0) {
      throw new BadRequestException('inventory.item.cannotDeleteOpenWo');
    }
    const openWoAsComponent = await this.dataSource
      .getRepository(WorkOrderLineEntity)
      .createQueryBuilder('line')
      .innerJoin(WorkOrderEntity, 'wo', 'wo.id = line.workOrderId')
      .where('line.tenantId = :tenantId', { tenantId })
      .andWhere('line.componentItemId = :itemId', { itemId })
      .andWhere('wo.status IN (:...statuses)', { statuses: openWoStatuses })
      .getCount();
    if (openWoAsComponent > 0) {
      throw new BadRequestException('inventory.item.cannotDeleteOpenWoComponent');
    }

    await this.items.softRemove(row);
    this.referenceCache.deletePrefix(`items:${tenantId}:`);
  }

  async restoreItem(tenantId: string, itemId: string): Promise<ItemDto> {
    const row = await this.items.findOne({
      where: { id: itemId, tenantId },
      withDeleted: true,
    });
    if (!row) {
      throw new NotFoundException('inventory.item.notFound');
    }
    if (!row.deletedAt) {
      throw new BadRequestException('inventory.item.notDeleted');
    }
    await this.assertUniqueItemSku(tenantId, row.sku, itemId);
    await this.items.recover(row);
    this.referenceCache.deletePrefix(`items:${tenantId}:`);
    return this.toItemDto(row);
  }

  async assertItem(
    tenantId: string,
    itemId: string,
    options?: { requireActive?: boolean },
  ): Promise<ItemEntity> {
    const item = await this.items.findOne({ where: { id: itemId, tenantId } });
    if (!item) {
      throw new NotFoundException('inventory.item.notFound');
    }
    if (options?.requireActive && !item.isActive) {
      throw new BadRequestException({ message: 'inventory.item.inactive', args: { sku: item.sku } });
    }
    return item;
  }

  async listReorderSuggestions(
    tenantId: string,
    query: ListReorderSuggestionsQuery = {},
  ): Promise<Paginated<ReorderSuggestionDto>> {
    const page = Math.max(1, Number(query.page) || 1);
    const pageSize = Math.min(
      MAX_PAGE_SIZE,
      Math.max(1, Number(query.pageSize) || DEFAULT_PAGE_SIZE),
    );
    const ctx = await this.loadReorderContext(tenantId, query);
    if (!ctx) {
      return {
        items: [],
        meta: { page, pageSize, total: 0, totalPages: 1 },
      };
    }

    const suggestions: ReorderSuggestionDto[] = [];
    for (const item of ctx.candidates) {
      const hit = this.reorderHit(item, ctx.totals, ctx.openPoByItem);
      if (!hit) continue;
      const dto: ReorderSuggestionDto = {
        itemId: item.id,
        sku: item.sku,
        name: item.name,
        unit: item.unit,
        safetyStock: hit.safetyStock,
        reorderPoint: hit.reorderPoint,
        onHandQuantity: hit.onHandQuantity,
        reservedQuantity: hit.reservedQuantity,
        availableQuantity: hit.availableQuantity,
        openPurchaseQuantity: hit.openPurchaseQuantity,
        projectedAvailableQuantity: hit.projectedAvailableQuantity,
        suggestedQuantity: hit.suggestedQuantity,
        belowSafety: hit.belowSafety,
      };
      if (query.warehouseId) {
        dto.warehouseId = query.warehouseId;
      }
      suggestions.push(dto);
    }
    const total = suggestions.length;
    const start = (page - 1) * pageSize;
    return {
      items: suggestions.slice(start, start + pageSize),
      meta: {
        page,
        pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / pageSize)),
      },
    };
  }

  /** Dashboard-only: same ATP/reorder rules without allocating suggestion DTOs. */
  async countReorderSuggestions(
    tenantId: string,
    query: ListReorderSuggestionsQuery = {},
  ): Promise<number> {
    const ctx = await this.loadReorderContext(tenantId, query);
    if (!ctx) return 0;
    let count = 0;
    for (const item of ctx.candidates) {
      if (this.reorderHit(item, ctx.totals, ctx.openPoByItem)) {
        count += 1;
      }
    }
    return count;
  }

  private reorderHit(
    item: { id: string; reorderPoint: string | null; safetyStock: string | null },
    totals: Map<string, { onHand: number; reserved: number; available: number }>,
    openPoByItem: Map<string, number>,
  ): {
    safetyStock: number | null;
    reorderPoint: number;
    onHandQuantity: number;
    reservedQuantity: number;
    availableQuantity: number;
    openPurchaseQuantity: number;
    projectedAvailableQuantity: number;
    suggestedQuantity: number;
    belowSafety: boolean;
  } | null {
    const reorderPoint = Number(item.reorderPoint);
    if (!Number.isFinite(reorderPoint)) return null;
    const agg = totals.get(item.id) ?? {
      onHand: 0,
      reserved: 0,
      available: 0,
    };
    const openPurchaseQuantity = openPoByItem.get(item.id) ?? 0;
    const projectedAvailableQuantity = agg.available + openPurchaseQuantity;
    if (projectedAvailableQuantity + 1e-9 >= reorderPoint) return null;
    const safetyStock =
      item.safetyStock == null ? null : Number(item.safetyStock);
    return {
      safetyStock,
      reorderPoint,
      onHandQuantity: agg.onHand,
      reservedQuantity: agg.reserved,
      availableQuantity: agg.available,
      openPurchaseQuantity,
      projectedAvailableQuantity,
      suggestedQuantity: reorderPoint - projectedAvailableQuantity,
      belowSafety: safetyStock != null && agg.available + 1e-9 < safetyStock,
    };
  }

  private async loadReorderContext(
    tenantId: string,
    query: ListReorderSuggestionsQuery = {},
  ): Promise<{
    candidates: Array<{
      id: string;
      sku: string;
      name: string;
      unit: string;
      reorderPoint: string | null;
      safetyStock: string | null;
    }>;
    totals: Map<string, { onHand: number; reserved: number; available: number }>;
    openPoByItem: Map<string, number>;
  } | null> {
    if (query.warehouseId) {
      await this.locations.assertFulfillmentWarehouse(tenantId, query.warehouseId);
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
      return null;
    }

    const levelWhere: { tenantId: string; warehouseId?: string } = { tenantId };
    if (query.warehouseId) {
      levelWhere.warehouseId = query.warehouseId;
    }
    const levels = await this.stockLevels.find({ where: levelWhere });
    const closedLots = await this.lots.find({
      where: {
        tenantId,
        itemId: In(candidates.map((item) => item.id)),
        status: LotStatus.CLOSED,
      },
      select: ['itemId', 'code'],
    });
    const closedKeys = new Set(
      closedLots.map((lot) => `${lot.itemId}::${lot.code}`),
    );
    const transitIds = new Set(
      (
        await this.warehouses.find({
          where: { tenantId, isTransit: true },
          select: ['id'],
        })
      ).map((row) => row.id),
    );
    const totals = new Map<
      string,
      { onHand: number; reserved: number; available: number }
    >();
    for (const level of levels) {
      if (!query.warehouseId && transitIds.has(level.warehouseId)) {
        continue;
      }
      if (
        level.lotCode &&
        closedKeys.has(`${level.itemId}::${level.lotCode}`)
      ) {
        continue;
      }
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

    const openPoByItem = await this.sumOpenPurchaseByItem(
      tenantId,
      query.warehouseId,
    );

    return { candidates, totals, openPoByItem };
  }

  private async sumOpenPurchaseByItem(
    tenantId: string,
    warehouseId?: string,
  ): Promise<Map<string, number>> {
    const poRepo = this.dataSource.getRepository(PurchaseOrderEntity);
    const lineRepo = this.dataSource.getRepository(PurchaseOrderLineEntity);
    const openOrders = await poRepo.find({
      where: warehouseId
        ? {
            tenantId,
            warehouseId,
            status: In(OPEN_PURCHASE_SUPPLY_STATUSES),
          }
        : {
            tenantId,
            status: In(OPEN_PURCHASE_SUPPLY_STATUSES),
          },
      select: ['id'],
    });
    const map = new Map<string, number>();
    if (openOrders.length === 0) {
      return map;
    }
    const lines = await lineRepo.find({
      where: {
        tenantId,
        purchaseOrderId: In(openOrders.map((row) => row.id)),
      },
      select: ['itemId', 'quantity', 'receivedQuantity'],
    });
    for (const line of lines) {
      const open = openPurchaseRemaining(line.quantity, line.receivedQuantity);
      if (open <= 0) continue;
      map.set(line.itemId, (map.get(line.itemId) ?? 0) + open);
    }
    return map;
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
    });
    if (existing) {
      throw new BadRequestException({
        message: 'inventory.item.skuExists',
        args: { sku },
      });
    }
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
      throw new BadRequestException({ message: 'inventory.validation.textTooLong', args: { maxLen } });
    }
    return trimmed;
  }

  private normalizeItemPlanning(input: {
    safetyStock?: number | null;
    reorderPoint?: number | null;
  }): { safetyStock: string | null; reorderPoint: string | null } {
    const toQty = (
      value: number | null | undefined,
      label: string,
    ): string | null => {
      if (value == null) {
        return null;
      }
      if (!Number.isFinite(value) || value < 0) {
        throw new BadRequestException({ message: 'inventory.validation.nonNegativeNumber', args: { label } });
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
      throw new BadRequestException('inventory.item.reorderPointBelowSafetyStock');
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
      unitCost: Number(row.unitCost ?? 0),
      isActive: row.isActive,
      inspectionRequired: Boolean(row.inspectionRequired),
      serialTracked: Boolean(row.serialTracked),
    };
  }
}
