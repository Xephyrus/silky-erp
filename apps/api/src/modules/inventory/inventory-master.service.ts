import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, IsNull, Not, Repository } from 'typeorm';
import {
  DEFAULT_PAGE_SIZE,
  LotStatus,
  MAX_PAGE_SIZE,
  SalesOrderStatus,
  WorkOrderStatus,
} from '@silky/common';
import type {
  CreateItemRequest,
  CreateLotRequest,
  CreateWarehouseBinRequest,
  CreateWarehouseRequest,
  ItemDto,
  ListLotsQuery,
  ListMasterQuery,
  ListReorderSuggestionsQuery,
  LotDto,
  Paginated,
  ReorderSuggestionDto,
  UpdateItemRequest,
  UpdateLotRequest,
  UpdateWarehouseBinRequest,
  UpdateWarehouseRequest,
  WarehouseBinDto,
  WarehouseDto,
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
  WarehouseBinEntity,
  WarehouseEntity,
  WorkOrderEntity,
  WorkOrderLineEntity,
} from '@silky/database';
import { createReferenceCache } from '../../common/ttl-cache.js';
import {
  OPEN_PURCHASE_SUPPLY_STATUSES,
  openPurchaseRemaining,
} from '../purchase/open-purchase-supply.util.js';

const DEFAULT_BIN_CODE = 'DEFAULT';
const TRANSIT_WAREHOUSE_CODE = 'IN_TRANSIT';

@Injectable()
export class InventoryMasterService {
  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(ItemEntity)
    private readonly items: Repository<ItemEntity>,
    @InjectRepository(WarehouseEntity)
    private readonly warehouses: Repository<WarehouseEntity>,
    @InjectRepository(WarehouseBinEntity)
    private readonly warehouseBins: Repository<WarehouseBinEntity>,
    @InjectRepository(LotEntity)
    private readonly lots: Repository<LotEntity>,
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

  async listWarehouses(
    tenantId: string,
    query: ListMasterQuery = {},
  ): Promise<Paginated<WarehouseDto>> {
    const page = Math.max(1, Number(query.page) || 1);
    const pageSize = Math.min(
      MAX_PAGE_SIZE,
      Math.max(1, Number(query.pageSize) || DEFAULT_PAGE_SIZE),
    );
    const deletedOnly = Boolean(query.deletedOnly);
    return this.referenceCache.getOrLoad(
      `warehouses:${tenantId}:${deletedOnly ? 'deleted' : 'active'}:p${page}:s${pageSize}`,
      async () => {
        const [rows, total] = await this.warehouses.findAndCount({
          where: deletedOnly
            ? { tenantId, deletedAt: Not(IsNull()) }
            : { tenantId },
          withDeleted: deletedOnly,
          order: { code: 'ASC' },
          skip: (page - 1) * pageSize,
          take: pageSize,
        });
        return {
          items: rows.map((row) => this.toWarehouseDto(row)),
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

  async getWarehouse(tenantId: string, warehouseId: string): Promise<WarehouseDto> {
    const row = await this.warehouses.findOne({ where: { id: warehouseId, tenantId } });
    if (!row) {
      throw new NotFoundException('inventory.warehouse.notFound');
    }
    return this.toWarehouseDto(row);
  }

  async createWarehouse(
    tenantId: string,
    input: CreateWarehouseRequest,
  ): Promise<WarehouseDto> {
    const code = input.code.trim();
    if (code.toUpperCase() === TRANSIT_WAREHOUSE_CODE) {
      throw new BadRequestException('inventory.warehouse.reservedTransitCode');
    }
    await this.assertUniqueWarehouseCode(tenantId, code);
    const saved = await this.dataSource.transaction(async (manager) => {
      const warehouses = manager.getRepository(WarehouseEntity);
      const bins = manager.getRepository(WarehouseBinEntity);
      const entity = await warehouses.save(
        warehouses.create({
          tenantId,
          code,
          name: input.name.trim(),
          isTransit: false,
        }),
      );
      await bins.save(
        bins.create({
          tenantId,
          warehouseId: entity.id,
          code: DEFAULT_BIN_CODE,
          name: 'Default',
          isDefault: true,
        }),
      );
      return this.toWarehouseDto(entity);
    });
    this.referenceCache.deletePrefix(`warehouses:${tenantId}:`);
    return saved;
  }

  async listWarehouseBins(
    tenantId: string,
    warehouseId: string,
  ): Promise<WarehouseBinDto[]> {
    await this.assertWarehouse(tenantId, warehouseId);
    await this.getDefaultBin(tenantId, warehouseId);
    const rows = await this.warehouseBins.find({
      where: { tenantId, warehouseId },
      order: { isDefault: 'DESC', code: 'ASC' },
    });
    return rows.map((row) => this.toWarehouseBinDto(row));
  }

  async createWarehouseBin(
    tenantId: string,
    warehouseId: string,
    input: CreateWarehouseBinRequest,
  ): Promise<WarehouseBinDto> {
    await this.assertWarehouse(tenantId, warehouseId);
    const code = input.code.trim();
    if (!code) {
      throw new BadRequestException('inventory.bin.codeRequired');
    }
    await this.assertUniqueBinCode(tenantId, warehouseId, code);
    const entity = this.warehouseBins.create({
      tenantId,
      warehouseId,
      code,
      name: input.name.trim() || code,
      isDefault: false,
    });
    return this.toWarehouseBinDto(await this.warehouseBins.save(entity));
  }

  async updateWarehouseBin(
    tenantId: string,
    warehouseId: string,
    binId: string,
    input: UpdateWarehouseBinRequest,
  ): Promise<WarehouseBinDto> {
    const row = await this.warehouseBins.findOne({
      where: { id: binId, warehouseId, tenantId },
    });
    if (!row) {
      throw new NotFoundException('inventory.bin.notFound');
    }
    if (input.code === undefined && input.name === undefined) {
      throw new BadRequestException('common.atLeastOneField');
    }
    if (input.code !== undefined) {
      const code = input.code.trim();
      if (!code) {
        throw new BadRequestException('inventory.bin.codeRequired');
      }
      if (row.isDefault && code !== DEFAULT_BIN_CODE) {
        throw new BadRequestException('inventory.bin.cannotRenameDefault');
      }
      await this.assertUniqueBinCode(tenantId, warehouseId, code, binId);
      row.code = code;
    }
    if (input.name !== undefined) {
      row.name = input.name.trim() || row.code;
    }
    return this.toWarehouseBinDto(await this.warehouseBins.save(row));
  }

  async deleteWarehouseBin(
    tenantId: string,
    warehouseId: string,
    binId: string,
  ): Promise<void> {
    const row = await this.warehouseBins.findOne({
      where: { id: binId, warehouseId, tenantId },
    });
    if (!row) {
      throw new NotFoundException('inventory.bin.notFound');
    }
    if (row.isDefault) {
      throw new BadRequestException('inventory.bin.cannotDeleteDefault');
    }
    const levels = await this.stockLevels.find({
      where: { tenantId, warehouseId, binId },
    });
    if (levels.some((level) => Number(level.quantity) > 0 || Number(level.reservedQuantity) > 0)) {
      throw new BadRequestException('inventory.bin.cannotDeleteWithStock');
    }
    await this.warehouseBins.softRemove(row);
  }

  async listLots(
    tenantId: string,
    query: ListLotsQuery = {},
  ): Promise<Paginated<LotDto>> {
    const page = Math.max(1, Number(query.page) || 1);
    const pageSize = Math.min(
      MAX_PAGE_SIZE,
      Math.max(1, Number(query.pageSize) || DEFAULT_PAGE_SIZE),
    );
    const where: Record<string, unknown> = { tenantId };
    if (query.itemId) where.itemId = query.itemId;
    if (query.status) where.status = query.status;
    if (query.code !== undefined) {
      where.code = this.normalizeLotCode(query.code);
    }
    if (query.deletedOnly) {
      where.deletedAt = Not(IsNull());
    }
    const [rows, total] = await this.lots.findAndCount({
      where,
      withDeleted: Boolean(query.deletedOnly),
      order: { itemId: 'ASC', code: 'ASC' },
      skip: (page - 1) * pageSize,
      take: pageSize,
    });
    return {
      items: rows.map((row) => this.toLotDto(row)),
      meta: {
        page,
        pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / pageSize)),
      },
    };
  }

  async getLot(tenantId: string, lotId: string): Promise<LotDto> {
    const row = await this.lots.findOne({ where: { id: lotId, tenantId } });
    if (!row) {
      throw new NotFoundException('inventory.lot.notFound');
    }
    return this.toLotDto(row);
  }

  async createLot(tenantId: string, input: CreateLotRequest): Promise<LotDto> {
    await this.assertItem(tenantId, input.itemId);
    const code = this.normalizeLotCode(input.code);
    if (!code) {
      throw new BadRequestException('inventory.lot.codeRequired');
    }
    await this.assertUniqueLotCode(tenantId, input.itemId, code);
    const entity = this.lots.create({
      tenantId,
      itemId: input.itemId,
      code,
      expiryDate: this.normalizeExpiryDate(input.expiryDate),
      status: this.normalizeLotStatus(input.status),
      notes: this.normalizeOptionalText(input.notes, 500),
    });
    return this.toLotDto(await this.lots.save(entity));
  }

  async updateLot(
    tenantId: string,
    lotId: string,
    input: UpdateLotRequest,
  ): Promise<LotDto> {
    const row = await this.lots.findOne({ where: { id: lotId, tenantId } });
    if (!row) {
      throw new NotFoundException('inventory.lot.notFound');
    }
    if (
      input.code === undefined &&
      input.expiryDate === undefined &&
      input.status === undefined &&
      input.notes === undefined
    ) {
      throw new BadRequestException('common.atLeastOneField');
    }
    if (input.code !== undefined) {
      const code = this.normalizeLotCode(input.code);
      if (!code) {
        throw new BadRequestException('inventory.lot.codeRequired');
      }
      await this.assertUniqueLotCode(tenantId, row.itemId, code, lotId);
      row.code = code;
    }
    if (input.expiryDate !== undefined) {
      row.expiryDate = this.normalizeExpiryDate(input.expiryDate);
    }
    if (input.status !== undefined) {
      row.status = this.normalizeLotStatus(input.status);
    }
    if (input.notes !== undefined) {
      row.notes = this.normalizeOptionalText(input.notes, 500);
    }
    return this.toLotDto(await this.lots.save(row));
  }

  async deleteLot(tenantId: string, lotId: string): Promise<void> {
    const row = await this.lots.findOne({ where: { id: lotId, tenantId } });
    if (!row) {
      throw new NotFoundException('inventory.lot.notFound');
    }
    const levels = await this.stockLevels.find({
      where: { tenantId, itemId: row.itemId, lotCode: row.code },
    });
    if (
      levels.some(
        (level) => Number(level.quantity) > 0 || Number(level.reservedQuantity) > 0,
      )
    ) {
      throw new BadRequestException('inventory.lot.cannotDeleteWithStock');
    }
    await this.lots.softRemove(row);
  }

  async restoreLot(tenantId: string, lotId: string): Promise<LotDto> {
    const row = await this.lots.findOne({
      where: { id: lotId, tenantId },
      withDeleted: true,
    });
    if (!row) {
      throw new NotFoundException('inventory.lot.notFound');
    }
    if (!row.deletedAt) {
      throw new BadRequestException('inventory.lot.notDeleted');
    }
    await this.assertUniqueLotCode(tenantId, row.itemId, row.code, lotId);
    await this.lots.recover(row);
    return this.toLotDto(row);
  }

  async ensureLot(
    tenantId: string,
    itemId: string,
    code: string | null | undefined,
    extras?: {
      expiryDate?: string | null;
      status?: LotStatus;
      notes?: string | null;
    },
    manager?: EntityManager,
  ): Promise<LotEntity | null> {
    const lotCode = this.normalizeLotCode(code);
    if (!lotCode) {
      return null;
    }
    await this.assertItem(tenantId, itemId);
    const lots = manager ? manager.getRepository(LotEntity) : this.lots;
    let row = await lots.findOne({
      where: { tenantId, itemId, code: lotCode },
    });
    if (!row) {
      const deleted = await lots.findOne({
        where: {
          tenantId,
          itemId,
          code: lotCode,
          deletedAt: Not(IsNull()),
        },
        withDeleted: true,
      });
      if (deleted) {
        await lots.recover(deleted);
        row = await lots.findOneOrFail({
          where: { id: deleted.id, tenantId },
        });
      }
    }
    if (!row) {
      row = lots.create({
        tenantId,
        itemId,
        code: lotCode,
        expiryDate:
          extras?.expiryDate !== undefined
            ? this.normalizeExpiryDate(extras.expiryDate)
            : null,
        status:
          extras?.status !== undefined
            ? this.normalizeLotStatus(extras.status)
            : LotStatus.ACTIVE,
        notes:
          extras?.notes !== undefined
            ? this.normalizeOptionalText(extras.notes, 500)
            : null,
      });
    } else {
      if (extras?.expiryDate !== undefined) {
        row.expiryDate = this.normalizeExpiryDate(extras.expiryDate);
      }
      if (extras?.status !== undefined) {
        row.status = this.normalizeLotStatus(extras.status);
      }
      if (extras?.notes !== undefined) {
        row.notes = this.normalizeOptionalText(extras.notes, 500);
      }
    }
    return lots.save(row);
  }

  async updateWarehouse(
    tenantId: string,
    warehouseId: string,
    input: UpdateWarehouseRequest,
  ): Promise<WarehouseDto> {
    const row = await this.warehouses.findOne({ where: { id: warehouseId, tenantId } });
    if (!row) {
      throw new NotFoundException('inventory.warehouse.notFound');
    }
    if (row.isTransit) {
      throw new BadRequestException('inventory.warehouse.cannotUpdateTransit');
    }
    if (input.code === undefined && input.name === undefined) {
      throw new BadRequestException('common.atLeastOneField');
    }
    if (input.code !== undefined) {
      const code = input.code.trim();
      if (code.toUpperCase() === TRANSIT_WAREHOUSE_CODE) {
        throw new BadRequestException('inventory.warehouse.reservedTransitCode');
      }
      await this.assertUniqueWarehouseCode(tenantId, code, warehouseId);
      row.code = code;
    }
    if (input.name !== undefined) {
      row.name = input.name.trim();
    }
    const saved = await this.warehouses.save(row);
    this.referenceCache.deletePrefix(`warehouses:${tenantId}:`);
    return this.toWarehouseDto(saved);
  }

  async deleteWarehouse(tenantId: string, warehouseId: string): Promise<void> {
    const row = await this.warehouses.findOne({ where: { id: warehouseId, tenantId } });
    if (!row) {
      throw new NotFoundException('inventory.warehouse.notFound');
    }
    if (row.isTransit) {
      throw new BadRequestException('inventory.warehouse.cannotDeleteTransit');
    }

    const levels = await this.stockLevels.find({ where: { tenantId, warehouseId } });
    if (levels.some((level) => Number(level.quantity) > 0)) {
      throw new BadRequestException('inventory.warehouse.cannotDeleteWithStock');
    }

    await this.warehouses.softRemove(row);
    this.referenceCache.deletePrefix(`warehouses:${tenantId}:`);
  }

  async restoreWarehouse(tenantId: string, warehouseId: string): Promise<WarehouseDto> {
    const row = await this.warehouses.findOne({
      where: { id: warehouseId, tenantId },
      withDeleted: true,
    });
    if (!row) {
      throw new NotFoundException('inventory.warehouse.notFound');
    }
    if (!row.deletedAt) {
      throw new BadRequestException('inventory.warehouse.notDeleted');
    }
    await this.assertUniqueWarehouseCode(tenantId, row.code, warehouseId);
    await this.warehouses.recover(row);
    this.referenceCache.deletePrefix(`warehouses:${tenantId}:`);
    return this.toWarehouseDto(row);
  }

  async assertWarehouse(tenantId: string, warehouseId: string): Promise<WarehouseEntity> {
    const warehouse = await this.warehouses.findOne({
      where: { id: warehouseId, tenantId },
    });
    if (!warehouse) {
      throw new NotFoundException('inventory.warehouse.notFound');
    }
    return warehouse;
  }

  async assertFulfillmentWarehouse(
    tenantId: string,
    warehouseId: string,
  ): Promise<WarehouseEntity> {
    const warehouse = await this.assertWarehouse(tenantId, warehouseId);
    if (warehouse.isTransit) {
      throw new BadRequestException('inventory.warehouse.transitCannotFulfill');
    }
    return warehouse;
  }

  async ensureTransitWarehouse(
    tenantId: string,
    manager?: EntityManager,
  ): Promise<WarehouseEntity> {
    const warehouses = manager
      ? manager.getRepository(WarehouseEntity)
      : this.warehouses;
    const bins = manager
      ? manager.getRepository(WarehouseBinEntity)
      : this.warehouseBins;

    let row = await warehouses.findOne({
      where: { tenantId, isTransit: true },
    });
    let changed = false;
    if (!row) {
      row = await warehouses.findOne({
        where: { tenantId, code: TRANSIT_WAREHOUSE_CODE },
        withDeleted: true,
      });
      if (row?.deletedAt) {
        await warehouses.recover(row);
        row = await warehouses.findOneOrFail({ where: { id: row.id, tenantId } });
        changed = true;
      }
    }
    if (!row) {
      row = await warehouses.save(
        warehouses.create({
          tenantId,
          code: TRANSIT_WAREHOUSE_CODE,
          name: '在途',
          isTransit: true,
        }),
      );
      changed = true;
    } else if (!row.isTransit) {
      row.isTransit = true;
      row.name = row.name?.trim() || '在途';
      row = await warehouses.save(row);
      changed = true;
    }

    let bin = await bins.findOne({
      where: { tenantId, warehouseId: row.id, isDefault: true },
    });
    if (!bin) {
      await bins.save(
        bins.create({
          tenantId,
          warehouseId: row.id,
          code: DEFAULT_BIN_CODE,
          name: 'Default',
          isDefault: true,
        }),
      );
    }
    if (changed) {
      this.referenceCache.deletePrefix(`warehouses:${tenantId}:`);
    }
    return row;
  }

  async assertBin(
    tenantId: string,
    warehouseId: string,
    binId: string,
  ): Promise<WarehouseBinEntity> {
    const bin = await this.warehouseBins.findOne({
      where: { id: binId, warehouseId, tenantId },
    });
    if (!bin) {
      throw new NotFoundException('inventory.bin.notFound');
    }
    return bin;
  }

  async getDefaultBin(
    tenantId: string,
    warehouseId: string,
    manager?: EntityManager,
  ): Promise<WarehouseBinEntity> {
    const bins = manager
      ? manager.getRepository(WarehouseBinEntity)
      : this.warehouseBins;
    let bin = await bins.findOne({
      where: { tenantId, warehouseId, isDefault: true },
    });
    if (!bin) {
      // Backfill for warehouses created before bins existed.
      bin = await bins.save(
        bins.create({
          tenantId,
          warehouseId,
          code: DEFAULT_BIN_CODE,
          name: 'Default',
          isDefault: true,
        }),
      );
    }
    return bin;
  }

  normalizeLotCode(lotCode?: string | null): string {
    if (lotCode == null) return '';
    const trimmed = lotCode.trim();
    if (trimmed.length > 64) {
      throw new BadRequestException('inventory.lot.codeTooLong');
    }
    return trimmed;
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

  private async assertUniqueLotCode(
    tenantId: string,
    itemId: string,
    code: string,
    excludeId?: string,
  ): Promise<void> {
    const existing = await this.lots.findOne({
      where: excludeId
        ? { tenantId, itemId, code, id: Not(excludeId) }
        : { tenantId, itemId, code },
    });
    if (existing) {
      throw new BadRequestException('inventory.lot.codeExists');
    }
  }

  private normalizeLotStatus(status?: LotStatus): LotStatus {
    if (status == null) {
      return LotStatus.ACTIVE;
    }
    if (!Object.values(LotStatus).includes(status)) {
      throw new BadRequestException('inventory.lot.invalidStatus');
    }
    return status;
  }

  private normalizeExpiryDate(value?: string | null): string | null {
    if (value == null) {
      return null;
    }
    const trimmed = value.trim();
    if (!trimmed) {
      return null;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
      throw new BadRequestException('inventory.lot.expiryDateFormat');
    }
    const parsed = new Date(`${trimmed}T00:00:00.000Z`);
    if (Number.isNaN(parsed.getTime())) {
      throw new BadRequestException('inventory.lot.expiryDateInvalid');
    }
    return trimmed;
  }

  private toLotDto(row: LotEntity): LotDto {
    return {
      id: row.id,
      tenantId: row.tenantId,
      itemId: row.itemId,
      code: row.code,
      expiryDate: row.expiryDate,
      status: row.status,
      notes: row.notes,
    };
  }

  private async assertUniqueBinCode(
    tenantId: string,
    warehouseId: string,
    code: string,
    excludeId?: string,
  ): Promise<void> {
    const existing = await this.warehouseBins.findOne({
      where: excludeId
        ? { tenantId, warehouseId, code, id: Not(excludeId) }
        : { tenantId, warehouseId, code },
    });
    if (existing) {
      throw new BadRequestException({
        message: 'inventory.bin.codeExists',
        args: { code },
      });
    }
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

  private async assertUniqueWarehouseCode(
    tenantId: string,
    code: string,
    excludeId?: string,
  ): Promise<void> {
    const existing = await this.warehouses.findOne({
      where: excludeId
        ? { tenantId, code, id: Not(excludeId) }
        : { tenantId, code },
    });
    if (existing) {
      throw new BadRequestException({
        message: 'inventory.warehouse.codeExists',
        args: { code },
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

  private toWarehouseDto(row: WarehouseEntity): WarehouseDto {
    return {
      id: row.id,
      tenantId: row.tenantId,
      code: row.code,
      name: row.name,
      isTransit: Boolean(row.isTransit),
    };
  }

  private toWarehouseBinDto(row: WarehouseBinEntity): WarehouseBinDto {
    return {
      id: row.id,
      tenantId: row.tenantId,
      warehouseId: row.warehouseId,
      code: row.code,
      name: row.name,
      isDefault: row.isDefault,
    };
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
      await this.assertFulfillmentWarehouse(tenantId, query.warehouseId);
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
}
