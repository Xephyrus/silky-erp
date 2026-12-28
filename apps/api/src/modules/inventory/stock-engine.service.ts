import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  Injectable,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, Repository } from 'typeorm';
import {
  DEFAULT_PAGE_SIZE,
  ErrorCode,
  MAX_PAGE_SIZE,
  SerialNumberSourceType,
  SilkyError,
  StockMovementType,
} from '@silky/common';
import {
  excludeBlockedLotSlices,
  isBlockedLotStatus,
  isExpiredLotDate,
  sortSlicesFefoThenFifo,
} from './lot-filter.util.js';
import { businessTodayIsoDate } from '../../common/business-date.js';
import type {
  AdjustStockRequest,
  ListStockLevelsQuery,
  ListStockMovementsQuery,
  PageMeta,
  Paginated,
  StockLevelDto,
  StockMovementDto,
} from '@silky/contracts';
import {
  LotEntity,
  StockLevelEntity,
  StockMovementEntity,
} from '@silky/database';
import { findOneForUpdate } from '../../common/entity-lock.js';
import { InventoryItemService } from './inventory-item.service.js';
import { InventoryLocationService } from './inventory-location.service.js';
import { InventoryLotService } from './inventory-lot.service.js';
import {
  SerialNumberService,
  type SerialOutboundAllocation,
} from './serial-number.service.js';

export interface StockAdjustInput {
  tenantId: string;
  itemId: string;
  warehouseId: string;
  /** Required for inbound; optional for outbound (omit → FIFO across slices). */
  binId?: string;
  lotCode?: string;
  quantity: number;
  type: StockMovementType;
  referenceType: string;
  referenceId: string;
  reason?: string | null;
  /** When set on INBOUND for serialTracked items, registers AVAILABLE codes. */
  serialNumbers?: string[];
  /** Optional inbound source line for serial register (e.g. PO line id). */
  sourceLineId?: string | null;
  manager?: EntityManager;
}

@Injectable()
export class StockEngineService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly items: InventoryItemService,
    private readonly locations: InventoryLocationService,
    private readonly lotMaster: InventoryLotService,
    private readonly serials: SerialNumberService,
    @InjectRepository(LotEntity)
    private readonly lots: Repository<LotEntity>,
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
        throw new BadRequestException({ message: 'inventory.movement.invalidType', args: { type: query.type } });
      }
      qb.andWhere('m.type = :type', { type: query.type });
    }
    if (query.from) {
      const from = new Date(query.from);
      if (Number.isNaN(from.getTime())) {
        throw new BadRequestException({ message: 'inventory.query.invalidFromDatetime', args: { from: query.from } });
      }
      qb.andWhere('m.occurredAt >= :from', { from });
    }
    if (query.to) {
      const to = new Date(query.to);
      if (Number.isNaN(to.getTime())) {
        throw new BadRequestException({ message: 'inventory.query.invalidToDatetime', args: { to: query.to } });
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

  async adjustStock(input: StockAdjustInput): Promise<void> {
    if (!Number.isFinite(input.quantity) || input.quantity <= 0) {
      throw new BadRequestException('inventory.stock.quantityMustBePositive');
    }

    const run = async (manager: EntityManager) => {
      const hasBin = Boolean(input.binId?.trim());
      const hasLot = input.lotCode !== undefined && input.lotCode !== null;
      const sliceSpecified = hasBin && hasLot;
      const isOutbound = input.type === StockMovementType.OUTBOUND;
      if (hasBin) {
        await this.locations.assertBin(
          input.tenantId,
          input.warehouseId,
          input.binId!.trim(),
        );
      }

      if (isOutbound && !sliceSpecified) {
        await this.applyOutboundFifo(manager, {
          tenantId: input.tenantId,
          itemId: input.itemId,
          warehouseId: input.warehouseId,
          quantity: input.quantity,
          ...(hasBin ? { binId: input.binId!.trim() } : {}),
          ...(hasLot
            ? { lotCode: this.lotMaster.normalizeLotCode(input.lotCode) }
            : {}),
          movementType: input.type,
          referenceType: input.referenceType,
          referenceId: input.referenceId,
          reason: input.reason ?? null,
        });
        return;
      }

      const lotCode = this.lotMaster.normalizeLotCode(input.lotCode);
      const binId =
        input.binId?.trim() ||
        (await this.locations.getDefaultBin(input.tenantId, input.warehouseId, manager)).id;
      if (input.binId?.trim()) {
        await this.locations.assertBin(input.tenantId, input.warehouseId, binId);
      }

      if (!isOutbound) {
        const sourceType = this.serialSourceTypeForReference(input.referenceType);
        if (sourceType) {
          await this.serials.registerInbound(input.tenantId, {
            itemId: input.itemId,
            warehouseId: input.warehouseId,
            binId,
            lotCode,
            quantity: input.quantity,
            serialNumbers: input.serialNumbers,
            sourceType,
            sourceId: input.referenceId,
            sourceLineId: input.sourceLineId,
            manager,
          });
        } else if (input.serialNumbers?.length) {
          throw new BadRequestException('inventory.serial.notTracked');
        }
      }

      const delta = isOutbound ? -input.quantity : input.quantity;
      await this.applyLevelDelta(manager, {
        tenantId: input.tenantId,
        itemId: input.itemId,
        warehouseId: input.warehouseId,
        binId,
        lotCode,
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

  async adjustStockManual(
    tenantId: string,
    input: AdjustStockRequest,
  ): Promise<StockLevelDto> {
    if (!Number.isFinite(input.quantity) || input.quantity === 0) {
      throw new BadRequestException('inventory.adjust.quantityNonZero');
    }

    const reason = input.reason?.trim() ?? '';
    if (!reason) {
      throw new BadRequestException('inventory.adjust.reasonRequired');
    }
    if (reason.length > 200) {
      throw new BadRequestException('inventory.adjust.reasonTooLong');
    }

    await this.items.assertItem(tenantId, input.itemId);
    await this.locations.assertFulfillmentWarehouse(tenantId, input.warehouseId);

    const referenceId = randomUUID();
    const lotCode = this.lotMaster.normalizeLotCode(input.lotCode);

    return this.dataSource.transaction(async (manager) => {
      const binId =
        input.binId?.trim() ||
        (await this.locations.getDefaultBin(tenantId, input.warehouseId, manager)).id;
      if (input.binId?.trim()) {
        await this.locations.assertBin(tenantId, input.warehouseId, binId);
      }

      const absQty = Math.abs(input.quantity);
      let serialAllocations: SerialOutboundAllocation[] = [];
      if (input.quantity > 0) {
        await this.serials.registerInbound(tenantId, {
          itemId: input.itemId,
          warehouseId: input.warehouseId,
          binId,
          lotCode,
          quantity: absQty,
          serialNumbers: input.serialNumbers,
          sourceType: SerialNumberSourceType.STOCK_ADJUSTMENT,
          sourceId: referenceId,
          manager,
        });
      } else {
        serialAllocations = await this.serials.consumeOutbound(tenantId, {
          itemId: input.itemId,
          warehouseId: input.warehouseId,
          quantity: absQty,
          serialNumbers: input.serialNumbers,
          sourceType: SerialNumberSourceType.STOCK_ADJUSTMENT,
          sourceId: referenceId,
          ...(input.binId?.trim() ? { binId: input.binId.trim() } : {}),
          ...(input.lotCode != null ? { lotCode } : {}),
          manager,
        });
      }

      if (input.quantity < 0 && serialAllocations.length > 0) {
        for (const allocation of serialAllocations) {
          await this.applyOutboundFifo(manager, {
            tenantId,
            itemId: input.itemId,
            warehouseId: input.warehouseId,
            binId: allocation.binId,
            lotCode: allocation.lotCode,
            quantity: allocation.quantity,
            movementType: StockMovementType.ADJUSTMENT,
            referenceType: 'stock_adjustment',
            referenceId,
            reason,
          });
        }
        const levels = await manager.getRepository(StockLevelEntity).find({
          where: { tenantId, itemId: input.itemId, warehouseId: input.warehouseId },
          order: { createdAt: 'ASC' },
        });
        const first = levels[0];
        if (!first) {
          throw new BadRequestException('inventory.adjust.noLevelsAfter');
        }
        return this.toStockLevelDto(first);
      }

      if (input.quantity < 0 && !input.binId?.trim() && input.lotCode == null) {
        await this.applyOutboundFifo(manager, {
          tenantId,
          itemId: input.itemId,
          warehouseId: input.warehouseId,
          quantity: absQty,
          movementType: StockMovementType.ADJUSTMENT,
          referenceType: 'stock_adjustment',
          referenceId,
          reason,
        });
        const levels = await manager.getRepository(StockLevelEntity).find({
          where: { tenantId, itemId: input.itemId, warehouseId: input.warehouseId },
          order: { createdAt: 'ASC' },
        });
        const first = levels[0];
        if (!first) {
          throw new BadRequestException('inventory.adjust.noLevelsAfter');
        }
        return this.toStockLevelDto(first);
      }

      const level = await this.applyLevelDelta(manager, {
        tenantId,
        itemId: input.itemId,
        warehouseId: input.warehouseId,
        binId,
        lotCode,
        delta: input.quantity,
        movementType: StockMovementType.ADJUSTMENT,
        referenceType: 'stock_adjustment',
        referenceId,
        reason,
      });
      return this.toStockLevelDto(level);
    });
  }

  async reserveStock(input: {
    tenantId: string;
    itemId: string;
    warehouseId: string;
    quantity: number;
    manager: EntityManager;
    binId?: string;
    lotCode?: string;
  }): Promise<StockLevelEntity> {
    if (!Number.isFinite(input.quantity) || input.quantity <= 0) {
      throw new BadRequestException('inventory.reserve.quantityMustBePositive');
    }

    const sliceSpecified =
      Boolean(input.binId?.trim()) && input.lotCode !== undefined;
    if (sliceSpecified) {
      const binId = input.binId!.trim();
      const lotCode = this.lotMaster.normalizeLotCode(input.lotCode);
      await this.locations.assertBin(input.tenantId, input.warehouseId, binId);
      await this.assertLotNotClosed(
        input.tenantId,
        input.itemId,
        lotCode,
        input.manager,
      );
      const levelsRepo = input.manager.getRepository(StockLevelEntity);
      let locked = await this.findStockLevelLocked(input.manager, {
        tenantId: input.tenantId,
        itemId: input.itemId,
        warehouseId: input.warehouseId,
        binId,
        lotCode,
      });
      const onHand = locked ? Number(locked.quantity) : 0;
      const reserved = locked ? Number(locked.reservedQuantity ?? 0) : 0;
      const free = onHand - reserved;
      if (input.quantity > free + 1e-9) {
        throw new SilkyError(
          ErrorCode.INSUFFICIENT_STOCK,
          `Insufficient available stock for item ${input.itemId} on bin/lot`,
          {
            itemId: input.itemId,
            warehouseId: input.warehouseId,
            binId,
            lotCode,
            available: Math.max(0, free),
            requested: input.quantity,
          },
        );
      }
      if (!locked) {
        locked = levelsRepo.create({
          tenantId: input.tenantId,
          itemId: input.itemId,
          warehouseId: input.warehouseId,
          binId,
          lotCode,
          quantity: '0',
          reservedQuantity: String(input.quantity),
        });
      } else {
        locked.reservedQuantity = String(reserved + input.quantity);
      }
      return levelsRepo.save(locked);
    }

    const levelsRepo = input.manager.getRepository(StockLevelEntity);
    const rows = await this.loadPickableLevels(input.manager, {
      tenantId: input.tenantId,
      itemId: input.itemId,
      warehouseId: input.warehouseId,
    });

    let availableTotal = 0;
    for (const row of rows) {
      availableTotal += Number(row.quantity) - Number(row.reservedQuantity ?? 0);
    }
    if (input.quantity > availableTotal + 1e-9) {
      throw new SilkyError(
        ErrorCode.INSUFFICIENT_STOCK,
        `Insufficient available stock for item ${input.itemId}`,
        {
          itemId: input.itemId,
          warehouseId: input.warehouseId,
          available: Math.max(0, availableTotal),
          requested: input.quantity,
        },
      );
    }

    let left = input.quantity;
    let last: StockLevelEntity | null = null;
    for (const row of rows) {
      if (left <= 1e-9) break;
      const locked = await this.findStockLevelLocked(input.manager, {
        tenantId: input.tenantId,
        itemId: input.itemId,
        warehouseId: input.warehouseId,
        binId: row.binId,
        lotCode: row.lotCode ?? '',
      });
      if (!locked) continue;
      const free =
        Number(locked.quantity) - Number(locked.reservedQuantity ?? 0);
      if (free <= 1e-9) continue;
      const take = Math.min(left, free);
      locked.reservedQuantity = String(
        Number(locked.reservedQuantity ?? 0) + take,
      );
      last = await levelsRepo.save(locked);
      left -= take;
    }

    if (left > 1e-9 || !last) {
      throw new SilkyError(
        ErrorCode.INSUFFICIENT_STOCK,
        `Insufficient available stock for item ${input.itemId}`,
        {
          itemId: input.itemId,
          warehouseId: input.warehouseId,
          available: Math.max(0, availableTotal),
          requested: input.quantity,
        },
      );
    }
    return last;
  }

  async releaseReservation(input: {
    tenantId: string;
    itemId: string;
    warehouseId: string;
    quantity: number;
    manager: EntityManager;
    binId?: string;
    lotCode?: string;
  }): Promise<StockLevelEntity> {
    if (!Number.isFinite(input.quantity) || input.quantity <= 0) {
      throw new BadRequestException('inventory.release.quantityMustBePositive');
    }

    const sliceSpecified =
      Boolean(input.binId?.trim()) && input.lotCode !== undefined;
    if (sliceSpecified) {
      const binId = input.binId!.trim();
      const lotCode = this.lotMaster.normalizeLotCode(input.lotCode);
      await this.locations.assertBin(input.tenantId, input.warehouseId, binId);
      const locked = await this.findStockLevelLocked(input.manager, {
        tenantId: input.tenantId,
        itemId: input.itemId,
        warehouseId: input.warehouseId,
        binId,
        lotCode,
      });
      const reserved = locked ? Number(locked.reservedQuantity ?? 0) : 0;
      if (!locked || input.quantity > reserved + 1e-9) {
        throw new BadRequestException({
          message: 'inventory.release.exceedsSliceReserved',
          args: { quantity: input.quantity, reserved },
        });
      }
      locked.reservedQuantity = String(reserved - input.quantity);
      return input.manager.getRepository(StockLevelEntity).save(locked);
    }

    const levelsRepo = input.manager.getRepository(StockLevelEntity);
    const rows = await levelsRepo.find({
      where: {
        tenantId: input.tenantId,
        itemId: input.itemId,
        warehouseId: input.warehouseId,
      },
      order: { createdAt: 'ASC' },
    });

    const reservedTotal = rows.reduce(
      (sum, row) => sum + Number(row.reservedQuantity ?? 0),
      0,
    );
    if (input.quantity > reservedTotal + 1e-9) {
      throw new BadRequestException({
        message: 'inventory.release.exceedsReserved',
        args: { quantity: input.quantity, reserved: reservedTotal },
      });
    }

    let left = input.quantity;
    let last: StockLevelEntity | null = null;
    for (const row of rows) {
      if (left <= 1e-9) break;
      const locked = await this.findStockLevelLocked(input.manager, {
        tenantId: input.tenantId,
        itemId: input.itemId,
        warehouseId: input.warehouseId,
        binId: row.binId,
        lotCode: row.lotCode ?? '',
      });
      if (!locked) continue;
      const reserved = Number(locked.reservedQuantity ?? 0);
      if (reserved <= 1e-9) continue;
      const take = Math.min(left, reserved);
      locked.reservedQuantity = String(reserved - take);
      last = await levelsRepo.save(locked);
      left -= take;
    }

    if (left > 1e-9 || !last) {
      throw new BadRequestException({
        message: 'inventory.release.exceedsReserved',
        args: { quantity: input.quantity, reserved: reservedTotal },
      });
    }
    return last;
  }

  async reversePriorInbound(input: {
    tenantId: string;
    itemId: string;
    warehouseId: string;
    quantity: number;
    inboundReferenceType: string;
    reverseReferenceType: string;
    referenceId: string;
    manager: EntityManager;
    binId?: string;
    lotCode?: string;
    reason?: string | null;
  }): Promise<void> {
    if (input.quantity <= 0) {
      throw new BadRequestException('inventory.stock.quantityMustBePositive');
    }
    const sliceSpecified =
      Boolean(input.binId?.trim()) && input.lotCode !== undefined;
    if (sliceSpecified) {
      await this.adjustStock({
        tenantId: input.tenantId,
        itemId: input.itemId,
        warehouseId: input.warehouseId,
        binId: input.binId!.trim(),
        lotCode: input.lotCode,
        quantity: input.quantity,
        type: StockMovementType.OUTBOUND,
        referenceType: input.reverseReferenceType,
        referenceId: input.referenceId,
        reason: input.reason ?? null,
        manager: input.manager,
      });
      return;
    }

    const slices = await this.remainingMovementSlices(input.manager, {
      tenantId: input.tenantId,
      itemId: input.itemId,
      warehouseId: input.warehouseId,
      forwardType: StockMovementType.INBOUND,
      forwardReferenceType: input.inboundReferenceType,
      reverseType: StockMovementType.OUTBOUND,
      reverseReferenceType: input.reverseReferenceType,
      referenceId: input.referenceId,
    });

    let left = input.quantity;
    for (let i = slices.length - 1; i >= 0 && left > 1e-9; i -= 1) {
      const slice = slices[i]!;
      const take = Math.min(left, slice.quantity);
      if (take <= 1e-9) continue;
      await this.applyLevelDelta(input.manager, {
        tenantId: input.tenantId,
        itemId: input.itemId,
        warehouseId: input.warehouseId,
        binId: slice.binId,
        lotCode: slice.lotCode,
        delta: -take,
        movementType: StockMovementType.OUTBOUND,
        referenceType: input.reverseReferenceType,
        referenceId: input.referenceId,
        reason: input.reason ?? null,
      });
      left -= take;
    }
    if (left > 1e-9) {
      throw new SilkyError(
        ErrorCode.INSUFFICIENT_STOCK,
        `Cannot reverse inbound; remaining matched qty too low for item ${input.itemId}`,
        {
          itemId: input.itemId,
          warehouseId: input.warehouseId,
          requested: input.quantity,
          shortfall: left,
        },
      );
    }
  }

  async reversePriorOutbound(input: {
    tenantId: string;
    itemId: string;
    warehouseId: string;
    quantity: number;
    outboundReferenceType: string;
    reverseReferenceType: string;
    referenceId: string;
    manager: EntityManager;
    binId?: string;
    lotCode?: string;
    reason?: string | null;
  }): Promise<Array<{ binId: string; lotCode: string; quantity: number }>> {
    if (input.quantity <= 0) {
      throw new BadRequestException('inventory.stock.quantityMustBePositive');
    }
    const sliceSpecified =
      Boolean(input.binId?.trim()) && input.lotCode !== undefined;
    if (sliceSpecified) {
      const binId = input.binId!.trim();
      const lotCode = this.lotMaster.normalizeLotCode(input.lotCode);
      await this.adjustStock({
        tenantId: input.tenantId,
        itemId: input.itemId,
        warehouseId: input.warehouseId,
        binId,
        lotCode,
        quantity: input.quantity,
        type: StockMovementType.INBOUND,
        referenceType: input.reverseReferenceType,
        referenceId: input.referenceId,
        reason: input.reason ?? null,
        manager: input.manager,
      });
      return [{ binId, lotCode, quantity: input.quantity }];
    }

    const slices = await this.remainingMovementSlices(input.manager, {
      tenantId: input.tenantId,
      itemId: input.itemId,
      warehouseId: input.warehouseId,
      forwardType: StockMovementType.OUTBOUND,
      forwardReferenceType: input.outboundReferenceType,
      reverseType: StockMovementType.INBOUND,
      reverseReferenceType: input.reverseReferenceType,
      referenceId: input.referenceId,
    });

    const applied: Array<{ binId: string; lotCode: string; quantity: number }> =
      [];
    let left = input.quantity;
    for (let i = slices.length - 1; i >= 0 && left > 1e-9; i -= 1) {
      const slice = slices[i]!;
      const take = Math.min(left, slice.quantity);
      if (take <= 1e-9) continue;
      await this.applyLevelDelta(input.manager, {
        tenantId: input.tenantId,
        itemId: input.itemId,
        warehouseId: input.warehouseId,
        binId: slice.binId,
        lotCode: slice.lotCode,
        delta: take,
        movementType: StockMovementType.INBOUND,
        referenceType: input.reverseReferenceType,
        referenceId: input.referenceId,
        reason: input.reason ?? null,
      });
      applied.push({
        binId: slice.binId,
        lotCode: slice.lotCode,
        quantity: take,
      });
      left -= take;
    }
    if (left > 1e-9) {
      // Legacy fallback: DEFAULT / unlotted when outbound history missing.
      const defaultBin = await this.locations.getDefaultBin(
        input.tenantId,
        input.warehouseId,
        input.manager,
      );
      await this.applyLevelDelta(input.manager, {
        tenantId: input.tenantId,
        itemId: input.itemId,
        warehouseId: input.warehouseId,
        binId: defaultBin.id,
        lotCode: '',
        delta: left,
        movementType: StockMovementType.INBOUND,
        referenceType: input.reverseReferenceType,
        referenceId: input.referenceId,
        reason: input.reason ?? null,
      });
      applied.push({ binId: defaultBin.id, lotCode: '', quantity: left });
    }
    return applied;
  }
  async assertLotNotClosed(
    tenantId: string,
    itemId: string,
    lotCode: string | null | undefined,
    manager?: EntityManager,
  ): Promise<void> {
    const code = this.lotMaster.normalizeLotCode(lotCode);
    if (!code) {
      return;
    }
    const lots = manager ? manager.getRepository(LotEntity) : this.lots;
    const row = await lots.findOne({ where: { tenantId, itemId, code } });
    if (isBlockedLotStatus(row?.status)) {
      throw new BadRequestException({
        message: 'inventory.lot.blockedCannotMove',
        args: { code, status: row?.status },
      });
    }
    if (isExpiredLotDate(row?.expiryDate, businessTodayIsoDate())) {
      throw new BadRequestException({
        message: 'inventory.lot.expiredCannotMove',
        args: { code, expiryDate: row?.expiryDate },
      });
    }
  }

  async blockedLotCodes(
    tenantId: string,
    itemId: string,
    manager: EntityManager,
  ): Promise<Set<string>> {
    const rows = await manager.getRepository(LotEntity).find({
      where: { tenantId, itemId },
      select: ['code', 'status', 'expiryDate'],
    });
    const today = businessTodayIsoDate();
    return new Set(
      rows
        .filter(
          (row) =>
            isBlockedLotStatus(row.status) ||
            isExpiredLotDate(row.expiryDate, today),
        )
        .map((row) => row.code),
    );
  }

  /** @deprecated Prefer blockedLotCodes. */
  async closedLotCodes(
    tenantId: string,
    itemId: string,
    manager: EntityManager,
  ): Promise<Set<string>> {
    return this.blockedLotCodes(tenantId, itemId, manager);
  }

  private async lotExpiryByCode(
    tenantId: string,
    itemId: string,
    manager: EntityManager,
  ): Promise<Map<string, string | null>> {
    const rows = await manager.getRepository(LotEntity).find({
      where: { tenantId, itemId },
      select: ['code', 'expiryDate'],
    });
    return new Map(rows.map((row) => [row.code, row.expiryDate ?? null]));
  }

  private async loadPickableLevels(
    manager: EntityManager,
    params: {
      tenantId: string;
      itemId: string;
      warehouseId: string;
      binId?: string;
      lotCode?: string;
    },
  ): Promise<StockLevelEntity[]> {
    const levelsRepo = manager.getRepository(StockLevelEntity);
    const blockedLots = await this.blockedLotCodes(
      params.tenantId,
      params.itemId,
      manager,
    );
    const rows = excludeBlockedLotSlices(
      await levelsRepo.find({
        where: {
          tenantId: params.tenantId,
          itemId: params.itemId,
          warehouseId: params.warehouseId,
          ...(params.binId ? { binId: params.binId } : {}),
          ...(params.lotCode !== undefined ? { lotCode: params.lotCode } : {}),
        },
        order: { createdAt: 'ASC' },
      }),
      blockedLots,
    );
    const expiryByCode = await this.lotExpiryByCode(
      params.tenantId,
      params.itemId,
      manager,
    );
    return sortSlicesFefoThenFifo(rows, expiryByCode);
  }

  async findStockLevelLocked(
    manager: EntityManager,
    where: {
      tenantId: string;
      itemId: string;
      warehouseId: string;
      binId: string;
      lotCode: string;
    },
  ): Promise<StockLevelEntity | null> {
    return findOneForUpdate(manager, manager.getRepository(StockLevelEntity), {
      tenantId: where.tenantId,
      itemId: where.itemId,
      warehouseId: where.warehouseId,
      binId: where.binId,
      lotCode: where.lotCode,
    });
  }

  private async remainingMovementSlices(
    manager: EntityManager,
    params: {
      tenantId: string;
      itemId: string;
      warehouseId: string;
      forwardType: StockMovementType;
      forwardReferenceType: string;
      reverseType: StockMovementType;
      reverseReferenceType: string;
      referenceId: string;
    },
  ): Promise<Array<{ binId: string; lotCode: string; quantity: number }>> {
    const movements = manager.getRepository(StockMovementEntity);
    const forwardMoves = await movements.find({
      where: {
        tenantId: params.tenantId,
        itemId: params.itemId,
        warehouseId: params.warehouseId,
        type: params.forwardType,
        referenceType: params.forwardReferenceType,
        referenceId: params.referenceId,
      },
      order: { occurredAt: 'ASC', createdAt: 'ASC' },
    });
    const reverseMoves = await movements.find({
      where: {
        tenantId: params.tenantId,
        itemId: params.itemId,
        warehouseId: params.warehouseId,
        type: params.reverseType,
        referenceType: params.reverseReferenceType,
        referenceId: params.referenceId,
      },
    });

    const reverseByKey = new Map<string, number>();
    for (const move of reverseMoves) {
      const key = `${move.binId}::${move.lotCode ?? ''}`;
      reverseByKey.set(key, (reverseByKey.get(key) ?? 0) + Number(move.quantity));
    }

    const remaining: Array<{ binId: string; lotCode: string; quantity: number }> =
      [];
    for (const move of forwardMoves) {
      const lotCode = move.lotCode ?? '';
      const key = `${move.binId}::${lotCode}`;
      const already = reverseByKey.get(key) ?? 0;
      const moveQty = Number(move.quantity);
      const consumed = Math.min(already, moveQty);
      reverseByKey.set(key, already - consumed);
      const left = moveQty - consumed;
      if (left > 1e-9) {
        remaining.push({ binId: move.binId, lotCode, quantity: left });
      }
    }
    return remaining;
  }
  async applyOutboundFifo(
    manager: EntityManager,
    params: {
      tenantId: string;
      itemId: string;
      warehouseId: string;
      quantity: number;
      binId?: string;
      lotCode?: string;
      movementType: StockMovementType;
      referenceType: string;
      referenceId: string;
      reason?: string | null;
    },
  ): Promise<Array<{ binId: string; lotCode: string; quantity: number }>> {
    const rows = await this.loadPickableLevels(manager, {
      tenantId: params.tenantId,
      itemId: params.itemId,
      warehouseId: params.warehouseId,
      binId: params.binId,
      lotCode: params.lotCode,
    });

    let availableTotal = 0;
    for (const row of rows) {
      availableTotal += Number(row.quantity) - Number(row.reservedQuantity ?? 0);
    }
    // For ship-after-release, reserved may already be released on some rows; still allow
    // depleting on-hand as long as next >= remaining reserved on each slice.
    const onHandTotal = rows.reduce((sum, row) => sum + Number(row.quantity), 0);
    if (params.quantity > onHandTotal + 1e-9) {
      throw new SilkyError(
        ErrorCode.INSUFFICIENT_STOCK,
        `Insufficient stock for item ${params.itemId}`,
        {
          itemId: params.itemId,
          warehouseId: params.warehouseId,
          available: Math.max(0, availableTotal),
          onHand: onHandTotal,
          requested: params.quantity,
        },
      );
    }

    const applied: Array<{ binId: string; lotCode: string; quantity: number }> =
      [];
    let left = params.quantity;
    for (const row of rows) {
      if (left <= 1e-9) break;
      const onHand = Number(row.quantity);
      const reserved = Number(row.reservedQuantity ?? 0);
      const free = onHand - reserved;
      // Prefer free qty first; if caller already released reservation, free includes it.
      if (free <= 1e-9) continue;
      const take = Math.min(left, free);
      await this.applyLevelDelta(manager, {
        tenantId: params.tenantId,
        itemId: params.itemId,
        warehouseId: params.warehouseId,
        binId: row.binId,
        lotCode: row.lotCode ?? '',
        delta: -take,
        movementType: params.movementType,
        referenceType: params.referenceType,
        referenceId: params.referenceId,
        reason: params.reason ?? null,
      });
      applied.push({
        binId: row.binId,
        lotCode: row.lotCode ?? '',
        quantity: take,
      });
      left -= take;
    }

    if (left > 1e-9) {
      throw new SilkyError(
        ErrorCode.INSUFFICIENT_STOCK,
        `Insufficient stock for item ${params.itemId}`,
        {
          itemId: params.itemId,
          warehouseId: params.warehouseId,
          available: Math.max(0, availableTotal),
          onHand: onHandTotal,
          requested: params.quantity,
        },
      );
    }
    return applied;
  }
  async applyLevelDelta(
    manager: EntityManager,
    params: {
      tenantId: string;
      itemId: string;
      warehouseId: string;
      binId: string;
      lotCode: string;
      delta: number;
      movementType: StockMovementType;
      referenceType: string;
      referenceId: string;
      reason?: string | null;
    },
  ): Promise<StockLevelEntity> {
    if (!Number.isFinite(params.delta)) {
      throw new BadRequestException('inventory.stock.quantityMustBePositive');
    }
    const levels = manager.getRepository(StockLevelEntity);
    const movements = manager.getRepository(StockMovementEntity);
    const lotCode = this.lotMaster.normalizeLotCode(params.lotCode);

    if (params.delta > 0 && lotCode) {
      await this.lotMaster.ensureLot(params.tenantId, params.itemId, lotCode, undefined, manager);
    }
    if (lotCode) {
      await this.assertLotNotClosed(
        params.tenantId,
        params.itemId,
        lotCode,
        manager,
      );
    }

    let level = await this.findStockLevelLocked(manager, {
      tenantId: params.tenantId,
      itemId: params.itemId,
      warehouseId: params.warehouseId,
      binId: params.binId,
      lotCode,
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
          binId: params.binId,
          lotCode,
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
        binId: params.binId,
        lotCode,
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
        binId: params.binId,
        lotCode,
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

  private serialSourceTypeForReference(
    referenceType: string,
  ): SerialNumberSourceType | null {
    switch (referenceType) {
      case 'work_order':
        return SerialNumberSourceType.WORK_ORDER;
      case 'subcontract_order':
        return SerialNumberSourceType.SUBCONTRACT_ORDER;
      case 'purchase_order':
        return SerialNumberSourceType.PURCHASE_ORDER;
      case 'stock_adjustment':
        return SerialNumberSourceType.STOCK_ADJUSTMENT;
      default:
        return null;
    }
  }
}
