import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, Repository } from 'typeorm';
import {
  DEFAULT_PAGE_SIZE,
  MAX_PAGE_SIZE,
  SerialNumberSourceType,
  StockMovementType,
  StocktakeStatus,
} from '@silky/common';
import type {
  CreateStocktakeRequest,
  ListStocktakesQuery,
  PageMeta,
  StocktakeDto,
  UpdateStocktakeRequest,
} from '@silky/contracts';
import { StockLevelEntity, StocktakeEntity, StocktakeLineEntity } from '@silky/database';
import { nextDocumentNumber } from '../../common/document-number.js';
import { findOneForUpdate } from '../../common/entity-lock.js';
import { InventoryItemService } from './inventory-item.service.js';
import { InventoryLocationService } from './inventory-location.service.js';
import { InventoryLotService } from './inventory-lot.service.js';
import { SerialNumberService } from './serial-number.service.js';
import { StockEngineService } from './stock-engine.service.js';

@Injectable()
export class StocktakeService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly items: InventoryItemService,
    private readonly locations: InventoryLocationService,
    private readonly lots: InventoryLotService,
    private readonly engine: StockEngineService,
    private readonly serials: SerialNumberService,
    @InjectRepository(StocktakeEntity)
    private readonly stocktakes: Repository<StocktakeEntity>,
    @InjectRepository(StocktakeLineEntity)
    private readonly stocktakeLines: Repository<StocktakeLineEntity>,
  ) {}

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
        throw new BadRequestException({
          message: 'inventory.stocktake.invalidStatus',
          args: { status: query.status },
        });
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
        throw new BadRequestException({
          message: 'inventory.query.invalidFromDatetime',
          args: { from: query.from },
        });
      }
      qb.andWhere('st.createdAt >= :from', { from });
    }

    if (query.to) {
      const to = new Date(query.to);
      if (Number.isNaN(to.getTime())) {
        throw new BadRequestException({
          message: 'inventory.query.invalidToDatetime',
          args: { to: query.to },
        });
      }
      qb.andWhere('st.createdAt <= :to', { to });
    }

    qb.orderBy('st.createdAt', 'DESC')
      .skip((page - 1) * pageSize)
      .take(pageSize);

    const [rows, total] = await qb.getManyAndCount();
    const stocktakeIds = rows.map((row) => row.id);
    const allLines =
      stocktakeIds.length === 0
        ? []
        : await this.stocktakeLines.find({
            where: { tenantId, stocktakeId: In(stocktakeIds) },
          });
    const linesByStocktakeId = new Map<string, typeof allLines>();
    for (const line of allLines) {
      const bucket = linesByStocktakeId.get(line.stocktakeId);
      if (bucket) {
        bucket.push(line);
      } else {
        linesByStocktakeId.set(line.stocktakeId, [line]);
      }
    }
    const items = await Promise.all(
      rows.map((row) => this.toStocktakeDto(row, linesByStocktakeId.get(row.id) ?? [])),
    );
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
      throw new NotFoundException('inventory.stocktake.notFound');
    }
    return this.toStocktakeDto(row);
  }

  async createStocktake(tenantId: string, input: CreateStocktakeRequest): Promise<StocktakeDto> {
    await this.locations.assertWarehouse(tenantId, input.warehouseId);

    const reason = input.reason?.trim() || null;
    if (reason && reason.length > 200) {
      throw new BadRequestException('inventory.stocktake.reasonTooLong');
    }

    return this.dataSource.transaction(async (manager) => {
      const headers = manager.getRepository(StocktakeEntity);
      const linesRepo = manager.getRepository(StocktakeLineEntity);
      const levels = manager.getRepository(StockLevelEntity);
      const defaultBin = await this.locations.getDefaultBin(tenantId, input.warehouseId, manager);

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

      type SliceLine = {
        itemId: string;
        binId: string;
        lotCode: string;
        countedQuantity?: number;
        serialNumbers?: string[];
      };
      let slices: SliceLine[] = [];

      if (!input.lines?.length) {
        const positive = await levels.find({
          where: { tenantId, warehouseId: input.warehouseId },
          order: { itemId: 'ASC', binId: 'ASC', lotCode: 'ASC' },
        });
        slices = positive
          .filter((level) => Number(level.quantity) > 1e-9)
          .map((level) => ({
            itemId: level.itemId,
            binId: level.binId,
            lotCode: level.lotCode ?? '',
          }));
        if (!slices.length) {
          throw new BadRequestException('inventory.stocktake.noSlicesToExpand');
        }
      } else {
        const seen = new Set<string>();
        for (const line of input.lines) {
          await this.items.assertItem(tenantId, line.itemId, { requireActive: true });
          if (
            line.countedQuantity !== undefined &&
            (!Number.isFinite(line.countedQuantity) || line.countedQuantity < 0)
          ) {
            throw new BadRequestException('inventory.stocktake.countedQtyNonNegative');
          }
          const binId = line.binId?.trim() || defaultBin.id;
          if (line.binId?.trim()) {
            await this.locations.assertBin(tenantId, input.warehouseId, binId);
          }
          const lotCode = this.lots.normalizeLotCode(line.lotCode);
          const key = `${line.itemId}::${binId}::${lotCode}`;
          if (seen.has(key)) {
            throw new BadRequestException('inventory.stocktake.duplicateLine');
          }
          seen.add(key);
          slices.push({
            itemId: line.itemId,
            binId,
            lotCode,
            countedQuantity: line.countedQuantity,
            serialNumbers: line.serialNumbers,
          });
        }
      }

      const lineRows = [];
      for (const slice of slices) {
        const level = await levels.findOne({
          where: {
            tenantId,
            itemId: slice.itemId,
            warehouseId: input.warehouseId,
            binId: slice.binId,
            lotCode: slice.lotCode,
          },
        });
        const systemQuantity = level ? Number(level.quantity) : 0;
        const item = await this.items.getItem(tenantId, slice.itemId);
        const serialNumbersJson = this.encodeVarianceSerialNumbers(
          item.serialTracked,
          systemQuantity,
          slice.countedQuantity,
          slice.serialNumbers,
        );
        lineRows.push(
          linesRepo.create({
            tenantId,
            stocktakeId: doc.id,
            itemId: slice.itemId,
            binId: slice.binId,
            lotCode: slice.lotCode,
            systemQuantity: String(systemQuantity),
            countedQuantity:
              slice.countedQuantity === undefined ? null : String(slice.countedQuantity),
            serialNumbersJson,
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
      throw new BadRequestException('common.atLeastOneField');
    }
    if (input.lines !== undefined && input.lines.length === 0) {
      throw new BadRequestException('inventory.stocktake.requiresLines');
    }

    return this.dataSource.transaction(async (manager) => {
      const headers = manager.getRepository(StocktakeEntity);
      const linesRepo = manager.getRepository(StocktakeLineEntity);
      const levels = manager.getRepository(StockLevelEntity);

      const doc = await headers.findOne({ where: { id: stocktakeId, tenantId } });
      if (!doc) {
        throw new NotFoundException('inventory.stocktake.notFound');
      }
      if (doc.status !== StocktakeStatus.DRAFT) {
        throw new BadRequestException({
          message: 'inventory.stocktake.cannotUpdateStatus',
          args: { status: doc.status },
        });
      }

      if (input.reason !== undefined) {
        const reason = input.reason?.trim() || null;
        if (reason && reason.length > 200) {
          throw new BadRequestException('inventory.stocktake.reasonTooLong');
        }
        doc.reason = reason;
        await headers.save(doc);
      }

      if (input.lines !== undefined) {
        const defaultBin = await this.locations.getDefaultBin(tenantId, doc.warehouseId, manager);
        const seen = new Set<string>();
        const slices: Array<{
          itemId: string;
          binId: string;
          lotCode: string;
          countedQuantity?: number;
          serialNumbers?: string[];
        }> = [];
        for (const line of input.lines) {
          await this.items.assertItem(tenantId, line.itemId, { requireActive: true });
          if (
            line.countedQuantity !== undefined &&
            (!Number.isFinite(line.countedQuantity) || line.countedQuantity < 0)
          ) {
            throw new BadRequestException('inventory.stocktake.countedQtyNonNegative');
          }
          const binId = line.binId?.trim() || defaultBin.id;
          if (line.binId?.trim()) {
            await this.locations.assertBin(tenantId, doc.warehouseId, binId);
          }
          const lotCode = this.lots.normalizeLotCode(line.lotCode);
          const key = `${line.itemId}::${binId}::${lotCode}`;
          if (seen.has(key)) {
            throw new BadRequestException('inventory.stocktake.duplicateLine');
          }
          seen.add(key);
          slices.push({
            itemId: line.itemId,
            binId,
            lotCode,
            countedQuantity: line.countedQuantity,
            serialNumbers: line.serialNumbers,
          });
        }

        await linesRepo.delete({ stocktakeId: doc.id, tenantId });
        const lineRows = [];
        for (const slice of slices) {
          const level = await levels.findOne({
            where: {
              tenantId,
              itemId: slice.itemId,
              warehouseId: doc.warehouseId,
              binId: slice.binId,
              lotCode: slice.lotCode,
            },
          });
          const systemQuantity = level ? Number(level.quantity) : 0;
          const item = await this.items.getItem(tenantId, slice.itemId);
          const serialNumbersJson = this.encodeVarianceSerialNumbers(
            item.serialTracked,
            systemQuantity,
            slice.countedQuantity,
            slice.serialNumbers,
          );
          lineRows.push(
            linesRepo.create({
              tenantId,
              stocktakeId: doc.id,
              itemId: slice.itemId,
              binId: slice.binId,
              lotCode: slice.lotCode,
              systemQuantity: String(systemQuantity),
              countedQuantity:
                slice.countedQuantity === undefined ? null : String(slice.countedQuantity),
              serialNumbersJson,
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
        throw new NotFoundException('inventory.stocktake.notFound');
      }
      if (doc.status !== StocktakeStatus.DRAFT) {
        throw new BadRequestException({
          message: 'inventory.stocktake.cannotDeleteStatus',
          args: { status: doc.status },
        });
      }
      await linesRepo.delete({ stocktakeId: doc.id, tenantId });
      await headers.remove(doc);
    });
  }

  async submitStocktake(tenantId: string, stocktakeId: string): Promise<StocktakeDto> {
    const doc = await this.stocktakes.findOne({ where: { id: stocktakeId, tenantId } });
    if (!doc) {
      throw new NotFoundException('inventory.stocktake.notFound');
    }
    if (doc.status !== StocktakeStatus.DRAFT) {
      throw new BadRequestException({
        message: 'inventory.stocktake.cannotSubmitStatus',
        args: { status: doc.status },
      });
    }

    const lines = await this.stocktakeLines.find({
      where: { stocktakeId: doc.id, tenantId },
    });
    if (!lines.length) {
      throw new BadRequestException('inventory.stocktake.hasNoLines');
    }
    for (const line of lines) {
      if (line.countedQuantity == null) {
        throw new BadRequestException('inventory.stocktake.countedRequiredBeforeSubmit');
      }
    }

    doc.status = StocktakeStatus.COUNTED;
    await this.stocktakes.save(doc);
    return this.toStocktakeDto(doc, lines);
  }

  async cancelStocktake(tenantId: string, stocktakeId: string): Promise<StocktakeDto> {
    const doc = await this.stocktakes.findOne({ where: { id: stocktakeId, tenantId } });
    if (!doc) {
      throw new NotFoundException('inventory.stocktake.notFound');
    }
    if (doc.status !== StocktakeStatus.DRAFT && doc.status !== StocktakeStatus.COUNTED) {
      throw new BadRequestException({
        message: 'inventory.stocktake.cannotCancelStatus',
        args: { status: doc.status },
      });
    }

    doc.status = StocktakeStatus.CANCELLED;
    await this.stocktakes.save(doc);
    return this.toStocktakeDto(doc);
  }

  async refreshStocktakeSystem(tenantId: string, stocktakeId: string): Promise<StocktakeDto> {
    return this.dataSource.transaction(async (manager) => {
      const headers = manager.getRepository(StocktakeEntity);
      const linesRepo = manager.getRepository(StocktakeLineEntity);
      const levels = manager.getRepository(StockLevelEntity);

      const doc = await headers.findOne({ where: { id: stocktakeId, tenantId } });
      if (!doc) {
        throw new NotFoundException('inventory.stocktake.notFound');
      }
      if (doc.status !== StocktakeStatus.DRAFT) {
        throw new BadRequestException({
          message: 'inventory.stocktake.cannotRefreshStatus',
          args: { status: doc.status },
        });
      }

      const lines = await linesRepo.find({ where: { stocktakeId: doc.id, tenantId } });
      for (const line of lines) {
        const level = await levels.findOne({
          where: {
            tenantId,
            itemId: line.itemId,
            warehouseId: doc.warehouseId,
            binId: line.binId,
            lotCode: line.lotCode ?? '',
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
        throw new NotFoundException('inventory.stocktake.notFound');
      }
      if (doc.status !== StocktakeStatus.COUNTED) {
        throw new BadRequestException({
          message: 'inventory.stocktake.cannotPostStatus',
          args: { status: doc.status },
        });
      }

      const lines = await linesRepo.find({ where: { stocktakeId: doc.id, tenantId } });
      const reason = doc.reason?.trim() || `Stocktake ${doc.number}`.slice(0, 200);

      // Non-serial lines: refresh system qty from current on-hand before posting.
      // Serial-tracked lines keep the COUNTED snapshot so stored variance codes stay valid.
      for (const line of lines) {
        if (line.countedQuantity == null) {
          throw new BadRequestException('inventory.stocktake.countedRequiredOnEveryLine');
        }
        const item = await this.items.getItem(tenantId, line.itemId);
        const codes = this.parseSerialNumbersJson(line.serialNumbersJson);
        let systemQuantity = Number(line.systemQuantity);
        if (!item.serialTracked) {
          const level = await this.engine.findStockLevelLocked(manager, {
            tenantId,
            itemId: line.itemId,
            warehouseId: doc.warehouseId,
            binId: line.binId,
            lotCode: line.lotCode ?? '',
          });
          systemQuantity = level ? Number(level.quantity) : 0;
          line.systemQuantity = String(systemQuantity);
        } else {
          // Still lock the slice so concurrent movers wait; do not overwrite system qty.
          await this.engine.findStockLevelLocked(manager, {
            tenantId,
            itemId: line.itemId,
            warehouseId: doc.warehouseId,
            binId: line.binId,
            lotCode: line.lotCode ?? '',
          });
        }
        const countedQuantity = Number(line.countedQuantity);
        const variance = countedQuantity - systemQuantity;
        if (Math.abs(variance) <= 1e-9) {
          if (item.serialTracked && codes.length > 0) {
            throw new BadRequestException({
              message: 'inventory.serial.countMismatch',
              args: { expected: 0, actual: codes.length },
            });
          }
          continue;
        }

        if (item.serialTracked) {
          if (!Number.isFinite(variance) || Math.abs(variance - Math.round(variance)) > 1e-9) {
            throw new BadRequestException('inventory.serial.qtyMustBeInteger');
          }
          const absQty = Math.abs(Math.round(variance));
          if (codes.length !== absQty) {
            throw new BadRequestException({
              message: 'inventory.serial.countMismatch',
              args: { expected: absQty, actual: codes.length },
            });
          }
          if (variance > 0) {
            await this.serials.registerInbound(tenantId, {
              itemId: line.itemId,
              warehouseId: doc.warehouseId,
              binId: line.binId,
              lotCode: line.lotCode ?? '',
              quantity: absQty,
              serialNumbers: codes,
              sourceType: SerialNumberSourceType.STOCKTAKE,
              sourceId: doc.id,
              sourceLineId: line.id,
              manager,
            });
          } else {
            await this.serials.consumeOutbound(tenantId, {
              itemId: line.itemId,
              warehouseId: doc.warehouseId,
              binId: line.binId,
              lotCode: line.lotCode ?? '',
              quantity: absQty,
              serialNumbers: codes,
              sourceType: SerialNumberSourceType.STOCKTAKE,
              sourceId: doc.id,
              sourceLineId: line.id,
              manager,
            });
          }
        } else if (codes.length > 0) {
          throw new BadRequestException('inventory.serial.notTracked');
        }

        await this.engine.applyLevelDelta(manager, {
          tenantId,
          itemId: line.itemId,
          warehouseId: doc.warehouseId,
          binId: line.binId,
          lotCode: line.lotCode ?? '',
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

  /**
   * Full reverse of post: undo ADJUSTMENT + serial register/consume → COUNTED.
   * Uses stored system/counted snapshots (do not refresh on-hand).
   */
  async unpostStocktake(tenantId: string, stocktakeId: string): Promise<StocktakeDto> {
    return this.dataSource.transaction(async (manager) => {
      const headers = manager.getRepository(StocktakeEntity);
      const linesRepo = manager.getRepository(StocktakeLineEntity);

      const doc = await findOneForUpdate(manager, headers, { id: stocktakeId, tenantId });
      if (!doc) {
        throw new NotFoundException('inventory.stocktake.notFound');
      }
      if (doc.status !== StocktakeStatus.POSTED) {
        throw new BadRequestException({
          message: 'inventory.stocktake.cannotUnpostStatus',
          args: { status: doc.status },
        });
      }

      const lines = await linesRepo.find({ where: { stocktakeId: doc.id, tenantId } });
      const reason =
        doc.reason?.trim() || `Stocktake ${doc.number} unpost`.slice(0, 200);

      for (const line of lines) {
        if (line.countedQuantity == null) {
          continue;
        }
        const item = await this.items.getItem(tenantId, line.itemId);
        const codes = this.parseSerialNumbersJson(line.serialNumbersJson);
        const systemQuantity = Number(line.systemQuantity);
        const countedQuantity = Number(line.countedQuantity);
        const variance = countedQuantity - systemQuantity;
        if (Math.abs(variance) <= 1e-9) {
          continue;
        }

        await this.engine.findStockLevelLocked(manager, {
          tenantId,
          itemId: line.itemId,
          warehouseId: doc.warehouseId,
          binId: line.binId,
          lotCode: line.lotCode ?? '',
        });

        if (item.serialTracked) {
          if (!Number.isFinite(variance) || Math.abs(variance - Math.round(variance)) > 1e-9) {
            throw new BadRequestException('inventory.serial.qtyMustBeInteger');
          }
          const absQty = Math.abs(Math.round(variance));
          if (codes.length !== absQty) {
            throw new BadRequestException({
              message: 'inventory.serial.countMismatch',
              args: { expected: absQty, actual: codes.length },
            });
          }
          if (variance > 0) {
            // Posted plus: void registered AVAILABLE codes, then remove qty.
            await this.serials.voidInbound(tenantId, {
              itemId: line.itemId,
              warehouseId: doc.warehouseId,
              binId: line.binId,
              lotCode: line.lotCode ?? '',
              quantity: absQty,
              serialNumbers: codes,
              sourceType: SerialNumberSourceType.STOCKTAKE,
              sourceId: doc.id,
              sourceLineId: line.id,
              manager,
            });
          } else {
            // Posted minus: restore CONSUMED codes, then add qty back.
            await this.serials.restoreOutbound(tenantId, {
              itemId: line.itemId,
              warehouseId: doc.warehouseId,
              binId: line.binId,
              lotCode: line.lotCode ?? '',
              quantity: absQty,
              serialNumbers: codes,
              sourceType: SerialNumberSourceType.STOCKTAKE,
              sourceId: doc.id,
              sourceLineId: line.id,
              manager,
            });
          }
        } else if (codes.length > 0) {
          throw new BadRequestException('inventory.serial.notTracked');
        }

        await this.engine.applyLevelDelta(manager, {
          tenantId,
          itemId: line.itemId,
          warehouseId: doc.warehouseId,
          binId: line.binId,
          lotCode: line.lotCode ?? '',
          delta: -variance,
          movementType: StockMovementType.ADJUSTMENT,
          referenceType: 'stocktake',
          referenceId: doc.id,
          reason,
        });
      }

      doc.status = StocktakeStatus.COUNTED;
      doc.postedAt = null;
      await headers.save(doc);
      return this.toStocktakeDto(doc, lines);
    });
  }

  private encodeVarianceSerialNumbers(
    serialTracked: boolean,
    systemQuantity: number,
    countedQuantity: number | undefined,
    serialNumbers?: string[],
  ): string | null {
    const codes = (serialNumbers ?? []).map((code) => String(code ?? '').trim()).filter(Boolean);
    if (!serialTracked) {
      if (codes.length > 0) {
        throw new BadRequestException('inventory.serial.notTracked');
      }
      return null;
    }
    if (countedQuantity === undefined) {
      if (codes.length > 0) {
        throw new BadRequestException('inventory.serial.codesRequired');
      }
      return null;
    }
    const variance = countedQuantity - systemQuantity;
    if (Math.abs(variance) <= 1e-9) {
      if (codes.length > 0) {
        throw new BadRequestException({
          message: 'inventory.serial.countMismatch',
          args: { expected: 0, actual: codes.length },
        });
      }
      return null;
    }
    if (Math.abs(variance - Math.round(variance)) > 1e-9) {
      throw new BadRequestException('inventory.serial.qtyMustBeInteger');
    }
    const absQty = Math.abs(Math.round(variance));
    if (codes.length !== absQty) {
      throw new BadRequestException({
        message: 'inventory.serial.countMismatch',
        args: { expected: absQty, actual: codes.length },
      });
    }
    const seen = new Set<string>();
    for (const code of codes) {
      if (code.length > 128) {
        throw new BadRequestException('inventory.serial.codeTooLong');
      }
      if (seen.has(code)) {
        throw new BadRequestException({
          message: 'inventory.serial.duplicateInRequest',
          args: { code },
        });
      }
      seen.add(code);
    }
    return JSON.stringify(codes);
  }

  private parseSerialNumbersJson(raw: string | null | undefined): string[] {
    if (!raw?.trim()) return [];
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (!Array.isArray(parsed)) return [];
      return parsed.map((code) => String(code ?? '').trim()).filter(Boolean);
    } catch {
      return [];
    }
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
        const countedQuantity = line.countedQuantity == null ? null : Number(line.countedQuantity);
        return {
          id: line.id,
          itemId: line.itemId,
          binId: line.binId,
          lotCode: line.lotCode ?? '',
          systemQuantity,
          countedQuantity,
          variance: countedQuantity == null ? 0 : countedQuantity - systemQuantity,
          serialNumbers: this.parseSerialNumbersJson(line.serialNumbersJson),
        };
      }),
    };
  }
}
