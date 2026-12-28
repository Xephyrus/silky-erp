import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE, StockMovementType } from '@silky/common';
import type {
  ListStockLevelsQuery,
  ListStockMovementsQuery,
  PageMeta,
  Paginated,
  StockLevelDto,
  StockMovementDto,
} from '@silky/contracts';
import { StockLevelEntity, StockMovementEntity } from '@silky/database';
import { InventoryLotService } from './inventory-lot.service.js';

@Injectable()
export class StockQueryService {
  constructor(
    private readonly lotMaster: InventoryLotService,
    @InjectRepository(StockLevelEntity)
    private readonly stockLevels: Repository<StockLevelEntity>,
    @InjectRepository(StockMovementEntity)
    private readonly stockMovements: Repository<StockMovementEntity>,
  ) {}

  private stockLevelWhere(tenantId: string, query: ListStockLevelsQuery = {}) {
    const where: {
      tenantId: string;
      itemId?: string;
      warehouseId?: string;
      binId?: string;
      lotCode?: string;
    } = {
      tenantId,
    };
    if (query.itemId) where.itemId = query.itemId;
    if (query.warehouseId) where.warehouseId = query.warehouseId;
    if (query.binId) where.binId = query.binId;
    if (query.lotCode !== undefined) {
      where.lotCode = this.lotMaster.normalizeLotCode(query.lotCode);
    }
    return where;
  }

  /** Unbounded read for ATP / shortage aggregation — not for HTTP list UIs. */
  async listAllStockLevels(
    tenantId: string,
    query: ListStockLevelsQuery = {},
  ): Promise<StockLevelDto[]> {
    const rows = await this.stockLevels.find({
      where: this.stockLevelWhere(tenantId, query),
      order: { itemId: 'ASC', warehouseId: 'ASC', binId: 'ASC', lotCode: 'ASC' },
    });
    return rows.map((row) => this.toStockLevelDto(row));
  }

  async listStockLevels(
    tenantId: string,
    query: ListStockLevelsQuery = {},
  ): Promise<Paginated<StockLevelDto>> {
    const page = Math.max(1, Number(query.page) || 1);
    const pageSize = Math.min(
      MAX_PAGE_SIZE,
      Math.max(1, Number(query.pageSize) || DEFAULT_PAGE_SIZE),
    );
    const [rows, total] = await this.stockLevels.findAndCount({
      where: this.stockLevelWhere(tenantId, query),
      order: { itemId: 'ASC', warehouseId: 'ASC', binId: 'ASC', lotCode: 'ASC' },
      skip: (page - 1) * pageSize,
      take: pageSize,
    });
    return {
      items: rows.map((row) => this.toStockLevelDto(row)),
      meta: {
        page,
        pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / pageSize)),
      },
    };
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
      qb.andWhere('m.warehouseId = :warehouseId', {
        warehouseId: query.warehouseId,
      });
    }
    if (query.binId) {
      qb.andWhere('m.binId = :binId', { binId: query.binId });
    }
    if (query.lotCode !== undefined) {
      qb.andWhere('m.lotCode = :lotCode', {
        lotCode: this.lotMaster.normalizeLotCode(query.lotCode),
      });
    }
    if (query.type) {
      if (!Object.values(StockMovementType).includes(query.type)) {
        throw new BadRequestException({
          message: 'inventory.movement.invalidType',
          args: { type: query.type },
        });
      }
      qb.andWhere('m.type = :type', { type: query.type });
    }
    if (query.from) {
      const from = new Date(query.from);
      if (Number.isNaN(from.getTime())) {
        throw new BadRequestException({
          message: 'inventory.query.invalidFromDatetime',
          args: { from: query.from },
        });
      }
      qb.andWhere('m.occurredAt >= :from', { from });
    }
    if (query.to) {
      const to = new Date(query.to);
      if (Number.isNaN(to.getTime())) {
        throw new BadRequestException({
          message: 'inventory.query.invalidToDatetime',
          args: { to: query.to },
        });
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

  toStockLevelDto(row: StockLevelEntity): StockLevelDto {
    const quantity = Number(row.quantity);
    const reservedQuantity = Number(row.reservedQuantity ?? 0);
    return {
      id: row.id,
      tenantId: row.tenantId,
      itemId: row.itemId,
      warehouseId: row.warehouseId,
      binId: row.binId,
      lotCode: row.lotCode ?? '',
      quantity,
      reservedQuantity,
      availableQuantity: quantity - reservedQuantity,
    };
  }

  private toMovementDto(row: StockMovementEntity): StockMovementDto {
    return {
      id: row.id,
      tenantId: row.tenantId,
      itemId: row.itemId,
      warehouseId: row.warehouseId,
      binId: row.binId,
      lotCode: row.lotCode ?? '',
      type: row.type,
      quantity: Number(row.quantity),
      referenceType: row.referenceType,
      referenceId: row.referenceId,
      reason: row.reason ?? null,
      occurredAt: row.occurredAt.toISOString(),
    };
  }
}
