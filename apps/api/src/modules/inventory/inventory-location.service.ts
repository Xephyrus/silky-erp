import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, IsNull, Not, Repository } from 'typeorm';
import {
  DEFAULT_PAGE_SIZE,
  MAX_PAGE_SIZE,
} from '@silky/common';
import type {
  CreateWarehouseBinRequest,
  CreateWarehouseRequest,
  ListMasterQuery,
  Paginated,
  UpdateWarehouseBinRequest,
  UpdateWarehouseRequest,
  WarehouseBinDto,
  WarehouseDto,
} from '@silky/contracts';
import {
  StockLevelEntity,
  WarehouseBinEntity,
  WarehouseEntity,
} from '@silky/database';
import { createReferenceCache } from '../../common/ttl-cache.js';

const DEFAULT_BIN_CODE = 'DEFAULT';
const TRANSIT_WAREHOUSE_CODE = 'IN_TRANSIT';

@Injectable()
export class InventoryLocationService {
  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(WarehouseEntity)
    private readonly warehouses: Repository<WarehouseEntity>,
    @InjectRepository(WarehouseBinEntity)
    private readonly warehouseBins: Repository<WarehouseBinEntity>,
    @InjectRepository(StockLevelEntity)
    private readonly stockLevels: Repository<StockLevelEntity>,
  ) {}

  private readonly referenceCache = createReferenceCache();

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
}
