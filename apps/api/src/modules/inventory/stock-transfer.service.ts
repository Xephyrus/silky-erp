import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, Repository } from 'typeorm';
import {
  ApprovalDocumentType,
  DEFAULT_PAGE_SIZE,
  MAX_PAGE_SIZE,
  SerialNumberStatus,
  StockMovementType,
  StockTransferStatus,
} from '@silky/common';
import type {
  CreateStockTransferRequest,
  ListStockTransfersQuery,
  PageMeta,
  ReceiveStockTransferRequest,
  StockLevelDto,
  StockTransferDto,
  TransferStockRequest,
  TransferStockResult,
  UnissueStockTransferRequest,
  UnreceiveStockTransferRequest,
  UpdateStockTransferRequest,
} from '@silky/contracts';
import {
  SerialNumberEntity,
  StockLevelEntity,
  StockMovementEntity,
  StockTransferEntity,
  StockTransferLineEntity,
} from '@silky/database';
import { nextDocumentNumber } from '../../common/document-number.js';
import { findOneForUpdate } from '../../common/entity-lock.js';
import { ApprovalWriterService } from '../approval/approval-writer.service.js';
import { InventoryItemService } from './inventory-item.service.js';
import { InventoryLocationService } from './inventory-location.service.js';
import { SerialNumberService } from './serial-number.service.js';
import { StockEngineService } from './stock-engine.service.js';

@Injectable()
export class StockTransferService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly items: InventoryItemService,
    private readonly locations: InventoryLocationService,
    private readonly engine: StockEngineService,
    private readonly serials: SerialNumberService,
    private readonly approvalWriter: ApprovalWriterService,
    @InjectRepository(StockLevelEntity)
    private readonly stockLevels: Repository<StockLevelEntity>,
    @InjectRepository(StockTransferEntity)
    private readonly stockTransfers: Repository<StockTransferEntity>,
    @InjectRepository(StockTransferLineEntity)
    private readonly stockTransferLines: Repository<StockTransferLineEntity>,
  ) {}

  private async listStockLevelsLocal(
    tenantId: string,
    query: { itemId?: string; warehouseId?: string },
  ): Promise<StockLevelDto[]> {
    const where: {
      tenantId: string;
      itemId?: string;
      warehouseId?: string;
    } = { tenantId };
    if (query.itemId) where.itemId = query.itemId;
    if (query.warehouseId) where.warehouseId = query.warehouseId;
    const rows = await this.stockLevels.find({
      where,
      order: { itemId: 'ASC', warehouseId: 'ASC', binId: 'ASC', lotCode: 'ASC' },
    });
    return rows.map((row) => this.engine.toStockLevelDto(row));
  }

  private normalizeOptionalText(value: string | null | undefined, maxLen: number): string | null {
    if (value == null) {
      return null;
    }
    const trimmed = value.trim();
    if (!trimmed) {
      return null;
    }
    if (trimmed.length > maxLen) {
      throw new BadRequestException({
        message: 'inventory.validation.textTooLong',
        args: { maxLen },
      });
    }
    return trimmed;
  }

  async transferStock(tenantId: string, input: TransferStockRequest): Promise<TransferStockResult> {
    if (!Number.isFinite(input.quantity) || input.quantity <= 0) {
      throw new BadRequestException('inventory.transfer.quantityMustBePositive');
    }

    const doc = await this.dataSource.transaction(async (manager) => {
      const created = await this.createStockTransfer(
        tenantId,
        {
          fromWarehouseId: input.fromWarehouseId,
          toWarehouseId: input.toWarehouseId,
          lines: [
            {
              itemId: input.itemId,
              quantity: input.quantity,
              serialNumbers: input.serialNumbers,
            },
          ],
        },
        manager,
      );
      // Instant transfer bypasses approval: create, issue and receive are one
      // atomic operation so a failure cannot leave an orphan DRAFT/IN_TRANSIT.
      await this.executeIssue(tenantId, created.id, manager, StockTransferStatus.DRAFT);
      await this.receiveStockTransfer(tenantId, created.id, {}, manager);
      return created;
    });

    const [fromLevels, toLevels] = await Promise.all([
      this.listStockLevelsLocal(tenantId, {
        itemId: input.itemId,
        warehouseId: input.fromWarehouseId,
      }),
      this.listStockLevelsLocal(tenantId, {
        itemId: input.itemId,
        warehouseId: input.toWarehouseId,
      }),
    ]);
    return {
      from: this.aggregateLevelsDto(tenantId, input.itemId, input.fromWarehouseId, fromLevels),
      to: this.aggregateLevelsDto(tenantId, input.itemId, input.toWarehouseId, toLevels),
    };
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
        throw new BadRequestException({
          message: 'inventory.transfer.invalidStatus',
          args: { status: query.status },
        });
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
        throw new BadRequestException({
          message: 'inventory.query.invalidFromDatetime',
          args: { from: query.from },
        });
      }
      qb.andWhere('tr.createdAt >= :from', { from });
    }
    if (query.to) {
      const to = new Date(query.to);
      if (Number.isNaN(to.getTime())) {
        throw new BadRequestException({
          message: 'inventory.query.invalidToDatetime',
          args: { to: query.to },
        });
      }
      qb.andWhere('tr.createdAt <= :to', { to });
    }

    qb.orderBy('tr.createdAt', 'DESC')
      .skip((page - 1) * pageSize)
      .take(pageSize);

    const [rows, total] = await qb.getManyAndCount();
    const transferIds = rows.map((row) => row.id);
    const allLines =
      transferIds.length === 0
        ? []
        : await this.stockTransferLines.find({
            where: { tenantId, stockTransferId: In(transferIds) },
          });
    const linesByTransferId = new Map<string, typeof allLines>();
    for (const line of allLines) {
      const bucket = linesByTransferId.get(line.stockTransferId);
      if (bucket) {
        bucket.push(line);
      } else {
        linesByTransferId.set(line.stockTransferId, [line]);
      }
    }
    const items = await Promise.all(
      rows.map((row) => this.toStockTransferDto(row, linesByTransferId.get(row.id) ?? [])),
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

  async getStockTransfer(tenantId: string, transferId: string): Promise<StockTransferDto> {
    const row = await this.stockTransfers.findOne({ where: { id: transferId, tenantId } });
    if (!row) {
      throw new NotFoundException('inventory.transfer.notFound');
    }
    return this.toStockTransferDto(row);
  }

  async createStockTransfer(
    tenantId: string,
    input: CreateStockTransferRequest,
    manager?: EntityManager,
  ): Promise<StockTransferDto> {
    this.assertTransferLines(input.lines);
    if (input.fromWarehouseId === input.toWarehouseId) {
      throw new BadRequestException('inventory.transfer.warehousesMustDiffer');
    }
    await this.locations.assertWarehouse(tenantId, input.fromWarehouseId);
    await this.locations.assertWarehouse(tenantId, input.toWarehouseId);

    const lineSerialJson: Array<string | null> = [];
    const itemIds = new Set<string>();
    for (const line of input.lines) {
      if (itemIds.has(line.itemId)) {
        throw new BadRequestException('inventory.transfer.duplicateItem');
      }
      itemIds.add(line.itemId);
      await this.items.assertItem(tenantId, line.itemId, { requireActive: true });
      const item = await this.items.getItem(tenantId, line.itemId);
      lineSerialJson.push(
        this.encodeLineSerialNumbers(item.serialTracked, line.quantity, line.serialNumbers),
      );
    }

    const reason = this.normalizeTransferReason(input.reason);

    const run = async (manager: EntityManager): Promise<StockTransferDto> => {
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
        input.lines.map((line, index) =>
          linesRepo.create({
            tenantId,
            stockTransferId: doc.id,
            itemId: line.itemId,
            quantity: String(line.quantity),
            shippedQuantity: '0',
            receivedQuantity: '0',
            serialNumbersJson: lineSerialJson[index] ?? null,
          }),
        ),
      );

      return this.toStockTransferDto(
        doc,
        await linesRepo.find({ where: { stockTransferId: doc.id, tenantId } }),
      );
    };

    if (manager) return run(manager);
    return this.dataSource.transaction(run);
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
      throw new BadRequestException('common.atLeastOneField');
    }
    if (input.lines !== undefined) {
      this.assertTransferLines(input.lines);
    }

    return this.dataSource.transaction(async (manager) => {
      const headers = manager.getRepository(StockTransferEntity);
      const linesRepo = manager.getRepository(StockTransferLineEntity);

      const doc = await headers.findOne({ where: { id: transferId, tenantId } });
      if (!doc) {
        throw new NotFoundException('inventory.transfer.notFound');
      }
      if (doc.status !== StockTransferStatus.DRAFT) {
        throw new BadRequestException({
          message: 'inventory.transfer.cannotUpdateStatus',
          args: { status: doc.status },
        });
      }

      if (input.fromWarehouseId !== undefined) {
        await this.locations.assertFulfillmentWarehouse(tenantId, input.fromWarehouseId);
        doc.fromWarehouseId = input.fromWarehouseId;
      }
      if (input.toWarehouseId !== undefined) {
        await this.locations.assertFulfillmentWarehouse(tenantId, input.toWarehouseId);
        doc.toWarehouseId = input.toWarehouseId;
      }
      if (doc.fromWarehouseId === doc.toWarehouseId) {
        throw new BadRequestException('inventory.transfer.warehousesMustDiffer');
      }
      if (input.reason !== undefined) {
        doc.reason = this.normalizeTransferReason(input.reason);
      }
      await headers.save(doc);

      if (input.lines !== undefined) {
        const lineSerialJson: Array<string | null> = [];
        const itemIds = new Set<string>();
        for (const line of input.lines) {
          if (itemIds.has(line.itemId)) {
            throw new BadRequestException('inventory.transfer.duplicateItem');
          }
          itemIds.add(line.itemId);
          await this.items.assertItem(tenantId, line.itemId, { requireActive: true });
          const item = await this.items.getItem(tenantId, line.itemId);
          lineSerialJson.push(
            this.encodeLineSerialNumbers(item.serialTracked, line.quantity, line.serialNumbers),
          );
        }
        await linesRepo.delete({ stockTransferId: doc.id, tenantId });
        await linesRepo.save(
          input.lines.map((line, index) =>
            linesRepo.create({
              tenantId,
              stockTransferId: doc.id,
              itemId: line.itemId,
              quantity: String(line.quantity),
              shippedQuantity: '0',
              receivedQuantity: '0',
              serialNumbersJson: lineSerialJson[index] ?? null,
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
        throw new NotFoundException('inventory.transfer.notFound');
      }
      if (doc.status !== StockTransferStatus.DRAFT) {
        throw new BadRequestException({
          message: 'inventory.transfer.cannotDeleteStatus',
          args: { status: doc.status },
        });
      }
      await linesRepo.delete({ stockTransferId: doc.id, tenantId });
      await headers.remove(doc);
    });
  }

  async submitStockTransfer(tenantId: string, transferId: string): Promise<StockTransferDto> {
    return this.dataSource.transaction(async (manager) => {
      const headers = manager.getRepository(StockTransferEntity);
      const linesRepo = manager.getRepository(StockTransferLineEntity);
      const doc = await findOneForUpdate(manager, headers, { id: transferId, tenantId });
      if (!doc) {
        throw new NotFoundException('inventory.transfer.notFound');
      }
      if (doc.status !== StockTransferStatus.DRAFT) {
        throw new BadRequestException({
          message: 'inventory.transfer.cannotSubmitStatus',
          args: { status: doc.status },
        });
      }
      const lines = await linesRepo.find({
        where: { stockTransferId: doc.id, tenantId },
      });
      if (!lines.length) {
        throw new BadRequestException('inventory.transfer.hasNoLines');
      }
      doc.status = StockTransferStatus.PENDING_APPROVAL;
      await headers.save(doc);
      await this.approvalWriter.createPending(
        tenantId,
        {
          documentType: ApprovalDocumentType.STOCK_TRANSFER,
          documentId: doc.id,
          documentAmount: null,
        },
        manager,
      );
      return this.toStockTransferDto(doc, lines);
    });
  }

  async cancelStockTransfer(tenantId: string, transferId: string): Promise<StockTransferDto> {
    return this.dataSource.transaction(async (manager) => {
      const headers = manager.getRepository(StockTransferEntity);
      const linesRepo = manager.getRepository(StockTransferLineEntity);
      const doc = await findOneForUpdate(manager, headers, { id: transferId, tenantId });
      if (!doc) {
        throw new NotFoundException('inventory.transfer.notFound');
      }
      if (
        doc.status !== StockTransferStatus.DRAFT &&
        doc.status !== StockTransferStatus.PENDING_APPROVAL
      ) {
        throw new BadRequestException({
          message: 'inventory.transfer.cannotCancelStatus',
          args: { status: doc.status },
        });
      }
      if (doc.status === StockTransferStatus.PENDING_APPROVAL) {
        await this.approvalWriter.cancelPendingForDocument(
          tenantId,
          ApprovalDocumentType.STOCK_TRANSFER,
          doc.id,
          manager,
        );
      }
      const lines = await linesRepo.find({
        where: { stockTransferId: doc.id, tenantId },
      });
      doc.status = StockTransferStatus.CANCELLED;
      await headers.save(doc);
      return this.toStockTransferDto(doc, lines);
    });
  }

  /** Direct issue is disabled; use submit + approval. */
  async issueStockTransfer(_tenantId: string, _transferId: string): Promise<StockTransferDto> {
    throw new BadRequestException('inventory.transfer.mustSubmitForApproval');
  }

  async applyApprovedStockTransfer(
    tenantId: string,
    transferId: string,
    manager: EntityManager,
  ): Promise<void> {
    await this.executeIssue(tenantId, transferId, manager, StockTransferStatus.PENDING_APPROVAL);
  }

  /** Issue outbound→transit from DRAFT (instant) or PENDING_APPROVAL (approve). */
  private async executeIssue(
    tenantId: string,
    transferId: string,
    manager: EntityManager,
    expectedStatus: StockTransferStatus,
  ): Promise<void> {
    const headers = manager.getRepository(StockTransferEntity);
    const linesRepo = manager.getRepository(StockTransferLineEntity);

    const doc = await findOneForUpdate(manager, headers, { id: transferId, tenantId });
    if (!doc) {
      throw new NotFoundException('inventory.transfer.notFound');
    }
    if (doc.status !== expectedStatus) {
      throw new BadRequestException({
        message: 'inventory.transfer.cannotIssueStatus',
        args: { status: doc.status },
      });
    }

    const lines = await linesRepo.find({
      where: { stockTransferId: doc.id, tenantId },
    });
    if (!lines.length) {
      throw new BadRequestException('inventory.transfer.hasNoLines');
    }

    const transit = await this.locations.ensureTransitWarehouse(tenantId, manager);
    const transitBin = await this.locations.getDefaultBin(tenantId, transit.id, manager);

    for (const line of lines) {
      const qty = Number(line.quantity);
      const serialCodes = this.parseLineSerialNumbers(line.serialNumbersJson);
      const slices = await this.engine.applyOutboundFifo(manager, {
        tenantId,
        itemId: line.itemId,
        warehouseId: doc.fromWarehouseId,
        quantity: qty,
        movementType: StockMovementType.TRANSFER,
        referenceType: 'stock_transfer',
        referenceId: doc.id,
        reason: doc.reason,
      });
      for (const slice of slices) {
        await this.engine.applyLevelDelta(manager, {
          tenantId,
          itemId: line.itemId,
          warehouseId: transit.id,
          binId: transitBin.id,
          lotCode: slice.lotCode,
          delta: slice.quantity,
          movementType: StockMovementType.INBOUND,
          referenceType: 'stock_transfer',
          referenceId: doc.id,
          reason: doc.reason,
        });
      }
      if (serialCodes.length > 0) {
        await this.serials.relocateTransfer(tenantId, {
          itemId: line.itemId,
          fromWarehouseId: doc.fromWarehouseId,
          toWarehouseId: transit.id,
          toBinId: transitBin.id,
          quantity: qty,
          serialNumbers: serialCodes,
          manager,
        });
      }
      line.shippedQuantity = String(qty);
    }
    await linesRepo.save(lines);

    doc.status = StockTransferStatus.ISSUED;
    doc.issuedAt = new Date();
    await headers.save(doc);
  }

  async revertStockTransferApproval(
    tenantId: string,
    transferId: string,
    manager: EntityManager,
  ): Promise<void> {
    const headers = manager.getRepository(StockTransferEntity);
    const doc = await findOneForUpdate(manager, headers, { id: transferId, tenantId });
    if (!doc) {
      throw new NotFoundException('inventory.transfer.notFound');
    }
    if (doc.status !== StockTransferStatus.PENDING_APPROVAL) {
      throw new BadRequestException({
        message: 'inventory.transfer.cannotRevertApprovalStatus',
        args: { status: doc.status },
      });
    }
    doc.status = StockTransferStatus.DRAFT;
    await headers.save(doc);
  }

  async receiveStockTransfer(
    tenantId: string,
    transferId: string,
    input: ReceiveStockTransferRequest,
    manager?: EntityManager,
  ): Promise<StockTransferDto> {
    const run = async (manager: EntityManager): Promise<StockTransferDto> => {
      const headers = manager.getRepository(StockTransferEntity);
      const linesRepo = manager.getRepository(StockTransferLineEntity);

      const doc = await findOneForUpdate(manager, headers, { id: transferId, tenantId });
      if (!doc) {
        throw new NotFoundException('inventory.transfer.notFound');
      }
      if (
        doc.status !== StockTransferStatus.ISSUED &&
        doc.status !== StockTransferStatus.PARTIALLY_RECEIVED
      ) {
        throw new BadRequestException({
          message: 'inventory.transfer.cannotReceiveStatus',
          args: { status: doc.status },
        });
      }

      const lines = await linesRepo.find({
        where: { stockTransferId: doc.id, tenantId },
      });
      if (!lines.length) {
        throw new BadRequestException('inventory.transfer.hasNoLines');
      }

      const lineById = new Map(lines.map((line) => [line.id, line]));
      const receivePlan: Array<{
        lineId: string;
        quantity: number;
        serialNumbers?: string[];
      }> =
        input.lines ??
        lines
          .map((line) => ({
            lineId: line.id,
            quantity: Number(line.shippedQuantity) - Number(line.receivedQuantity),
          }))
          .filter((line) => line.quantity > 1e-9);

      if (!receivePlan.length) {
        throw new BadRequestException('inventory.transfer.nothingLeftToReceive');
      }

      const transit = await this.locations.ensureTransitWarehouse(tenantId, manager);
      const transitBin = await this.locations.getDefaultBin(tenantId, transit.id, manager);
      const defaultBin = await this.locations.getDefaultBin(tenantId, doc.toWarehouseId, manager);
      // Remaining in-transit lots = INBOUND to transit − OUTBOUND from transit for this doc.
      const remainingByItem = new Map<string, Array<{ lotCode: string; quantity: number }>>();
      const itemIds = [...new Set(lines.map((line) => line.itemId))];
      const moveRepo = manager.getRepository(StockMovementEntity);
      for (const itemId of itemIds) {
        const transitIn = await moveRepo.find({
          where: {
            tenantId,
            itemId,
            warehouseId: transit.id,
            type: StockMovementType.INBOUND,
            referenceType: 'stock_transfer',
            referenceId: doc.id,
          },
          order: { occurredAt: 'ASC', createdAt: 'ASC' },
        });
        const transitOut = await moveRepo.find({
          where: {
            tenantId,
            itemId,
            warehouseId: transit.id,
            type: StockMovementType.OUTBOUND,
            referenceType: 'stock_transfer',
            referenceId: doc.id,
          },
        });
        const outByLot = new Map<string, number>();
        for (const move of transitOut) {
          const key = move.lotCode ?? '';
          outByLot.set(key, (outByLot.get(key) ?? 0) + Number(move.quantity));
        }
        const remaining: Array<{ lotCode: string; quantity: number }> = [];
        for (const move of transitIn) {
          const lotCode = move.lotCode ?? '';
          const alreadyOut = outByLot.get(lotCode) ?? 0;
          const moveQty = Number(move.quantity);
          const consumed = Math.min(alreadyOut, moveQty);
          outByLot.set(lotCode, alreadyOut - consumed);
          const left = moveQty - consumed;
          if (left > 1e-9) {
            remaining.push({ lotCode, quantity: left });
          }
        }
        remainingByItem.set(itemId, remaining);
      }

      for (const plan of receivePlan) {
        if (!Number.isFinite(plan.quantity) || plan.quantity <= 0) {
          throw new BadRequestException('inventory.transfer.receiveQtyMustBePositive');
        }
        const line = lineById.get(plan.lineId);
        if (!line) {
          throw new BadRequestException({
            message: 'inventory.transfer.lineNotFound',
            args: { lineId: plan.lineId },
          });
        }
        const shipped = Number(line.shippedQuantity);
        const received = Number(line.receivedQuantity);
        const remaining = shipped - received;
        if (plan.quantity > remaining + 1e-9) {
          throw new BadRequestException({
            message: 'inventory.transfer.receiveExceedsRemaining',
            args: { quantity: plan.quantity, remaining },
          });
        }

        const remainingSlices = remainingByItem.get(line.itemId) ?? [];
        let left = plan.quantity;
        for (const slice of remainingSlices) {
          if (left <= 1e-9) break;
          if (slice.quantity <= 1e-9) continue;
          const take = Math.min(left, slice.quantity);
          await this.engine.applyLevelDelta(manager, {
            tenantId,
            itemId: line.itemId,
            warehouseId: transit.id,
            binId: transitBin.id,
            lotCode: slice.lotCode,
            delta: -take,
            movementType: StockMovementType.OUTBOUND,
            referenceType: 'stock_transfer',
            referenceId: doc.id,
            reason: doc.reason,
          });
          await this.engine.applyLevelDelta(manager, {
            tenantId,
            itemId: line.itemId,
            warehouseId: doc.toWarehouseId,
            binId: defaultBin.id,
            lotCode: slice.lotCode,
            delta: take,
            movementType: StockMovementType.TRANSFER,
            referenceType: 'stock_transfer',
            referenceId: doc.id,
            reason: doc.reason,
          });
          slice.quantity -= take;
          left -= take;
        }
        if (left > 1e-9) {
          // Fallback: unlotted transit DEFAULT if history missing (legacy).
          await this.engine.applyLevelDelta(manager, {
            tenantId,
            itemId: line.itemId,
            warehouseId: transit.id,
            binId: transitBin.id,
            lotCode: '',
            delta: -left,
            movementType: StockMovementType.OUTBOUND,
            referenceType: 'stock_transfer',
            referenceId: doc.id,
            reason: doc.reason,
          });
          await this.engine.applyLevelDelta(manager, {
            tenantId,
            itemId: line.itemId,
            warehouseId: doc.toWarehouseId,
            binId: defaultBin.id,
            lotCode: '',
            delta: left,
            movementType: StockMovementType.TRANSFER,
            referenceType: 'stock_transfer',
            referenceId: doc.id,
            reason: doc.reason,
          });
        }

        const lineCodes = this.parseLineSerialNumbers(line.serialNumbersJson);
        if (lineCodes.length > 0) {
          const receiveCodes = await this.resolveReceiveSerialCodes(
            tenantId,
            {
              itemId: line.itemId,
              transitWarehouseId: transit.id,
              lockedCodes: lineCodes,
              quantity: plan.quantity,
              remainingQty: remaining,
              explicitCodes: plan.serialNumbers,
            },
            manager,
          );
          await this.serials.relocateTransfer(tenantId, {
            itemId: line.itemId,
            fromWarehouseId: transit.id,
            toWarehouseId: doc.toWarehouseId,
            toBinId: defaultBin.id,
            quantity: plan.quantity,
            serialNumbers: receiveCodes,
            manager,
          });
        } else if (plan.serialNumbers?.length) {
          throw new BadRequestException('inventory.serial.notTracked');
        }

        line.receivedQuantity = String(received + plan.quantity);
      }
      await linesRepo.save(lines);

      if (!doc.receivedAt) {
        doc.receivedAt = new Date();
      }
      this.applyStockTransferReceivedStatus(doc, lines);
      await headers.save(doc);
      return this.toStockTransferDto(doc, lines);
    };

    if (manager) return run(manager);
    return this.dataSource.transaction(run);
  }

  /**
   * Dest → in-transit. RECEIVED | PARTIALLY_RECEIVED.
   * Omit lines to reverse all currently received qty.
   */
  async unreceiveStockTransfer(
    tenantId: string,
    transferId: string,
    input: UnreceiveStockTransferRequest,
  ): Promise<StockTransferDto> {
    return this.dataSource.transaction(async (manager) => {
      const headers = manager.getRepository(StockTransferEntity);
      const linesRepo = manager.getRepository(StockTransferLineEntity);

      const doc = await findOneForUpdate(manager, headers, { id: transferId, tenantId });
      if (!doc) {
        throw new NotFoundException('inventory.transfer.notFound');
      }
      if (
        doc.status !== StockTransferStatus.RECEIVED &&
        doc.status !== StockTransferStatus.PARTIALLY_RECEIVED
      ) {
        throw new BadRequestException({
          message: 'inventory.transfer.cannotUnreceiveStatus',
          args: { status: doc.status },
        });
      }

      const lines = await linesRepo.find({
        where: { stockTransferId: doc.id, tenantId },
      });
      if (!lines.length) {
        throw new BadRequestException('inventory.transfer.hasNoLines');
      }

      const lineById = new Map(lines.map((line) => [line.id, line]));
      const plan: Array<{ lineId: string; quantity: number; serialNumbers?: string[] }> =
        input.lines ??
        lines
          .map((line) => ({
            lineId: line.id,
            quantity: Number(line.receivedQuantity),
          }))
          .filter((line) => line.quantity > 1e-9);

      if (!plan.length) {
        throw new BadRequestException('inventory.transfer.nothingLeftToUnreceive');
      }

      const transit = await this.locations.ensureTransitWarehouse(tenantId, manager);
      const transitBin = await this.locations.getDefaultBin(tenantId, transit.id, manager);

      for (const entry of plan) {
        if (!Number.isFinite(entry.quantity) || entry.quantity <= 0) {
          throw new BadRequestException('inventory.transfer.unreceiveQtyMustBePositive');
        }
        const line = lineById.get(entry.lineId);
        if (!line) {
          throw new BadRequestException({
            message: 'inventory.transfer.lineNotFound',
            args: { lineId: entry.lineId },
          });
        }
        const received = Number(line.receivedQuantity);
        if (entry.quantity > received + 1e-9) {
          throw new BadRequestException({
            message: 'inventory.transfer.unreceiveExceedsReceived',
            args: { quantity: entry.quantity, received },
          });
        }

        const slices = await this.engine.reversePriorInbound({
          tenantId,
          itemId: line.itemId,
          warehouseId: doc.toWarehouseId,
          quantity: entry.quantity,
          inboundMovementType: StockMovementType.TRANSFER,
          inboundReferenceType: 'stock_transfer',
          reverseReferenceType: 'stock_transfer',
          referenceId: doc.id,
          reason: doc.reason,
          manager,
        });
        for (const slice of slices) {
          await this.engine.applyLevelDelta(manager, {
            tenantId,
            itemId: line.itemId,
            warehouseId: transit.id,
            binId: transitBin.id,
            lotCode: slice.lotCode,
            delta: slice.quantity,
            movementType: StockMovementType.INBOUND,
            referenceType: 'stock_transfer',
            referenceId: doc.id,
            reason: doc.reason,
          });
        }

        const lineCodes = this.parseLineSerialNumbers(line.serialNumbersJson);
        if (lineCodes.length > 0) {
          const codes = await this.resolveReverseSerialCodes(
            tenantId,
            {
              itemId: line.itemId,
              warehouseId: doc.toWarehouseId,
              lockedCodes: lineCodes,
              quantity: entry.quantity,
              remainingQty: received,
              explicitCodes: entry.serialNumbers,
            },
            manager,
          );
          await this.serials.relocateTransfer(tenantId, {
            itemId: line.itemId,
            fromWarehouseId: doc.toWarehouseId,
            toWarehouseId: transit.id,
            toBinId: transitBin.id,
            quantity: entry.quantity,
            serialNumbers: codes,
            manager,
          });
        } else if (entry.serialNumbers?.length) {
          throw new BadRequestException('inventory.serial.notTracked');
        }

        line.receivedQuantity = String(received - entry.quantity);
      }
      await linesRepo.save(lines);

      if (!lines.some((line) => Number(line.receivedQuantity) > 1e-9)) {
        doc.receivedAt = null;
      }
      this.applyStockTransferReceivedStatus(doc, lines);
      await headers.save(doc);
      return this.toStockTransferDto(doc, lines);
    });
  }

  /**
   * In-transit → source. ISSUED, or PARTIALLY_RECEIVED leftover transit only.
   * Qty capped at shipped − received. All shipped=0 (received already 0) → DRAFT.
   */
  async unissueStockTransfer(
    tenantId: string,
    transferId: string,
    input: UnissueStockTransferRequest,
  ): Promise<StockTransferDto> {
    return this.dataSource.transaction(async (manager) => {
      const headers = manager.getRepository(StockTransferEntity);
      const linesRepo = manager.getRepository(StockTransferLineEntity);

      const doc = await findOneForUpdate(manager, headers, { id: transferId, tenantId });
      if (!doc) {
        throw new NotFoundException('inventory.transfer.notFound');
      }
      if (
        doc.status !== StockTransferStatus.ISSUED &&
        doc.status !== StockTransferStatus.PARTIALLY_RECEIVED
      ) {
        throw new BadRequestException({
          message: 'inventory.transfer.cannotUnissueStatus',
          args: { status: doc.status },
        });
      }

      const lines = await linesRepo.find({
        where: { stockTransferId: doc.id, tenantId },
      });
      if (!lines.length) {
        throw new BadRequestException('inventory.transfer.hasNoLines');
      }

      const lineById = new Map(lines.map((line) => [line.id, line]));
      const plan: Array<{ lineId: string; quantity: number; serialNumbers?: string[] }> =
        input.lines ??
        lines
          .map((line) => ({
            lineId: line.id,
            quantity: Number(line.shippedQuantity) - Number(line.receivedQuantity),
          }))
          .filter((line) => line.quantity > 1e-9);

      if (!plan.length) {
        throw new BadRequestException('inventory.transfer.nothingLeftToUnissue');
      }

      const transit = await this.locations.ensureTransitWarehouse(tenantId, manager);
      const transitBin = await this.locations.getDefaultBin(tenantId, transit.id, manager);

      for (const entry of plan) {
        if (!Number.isFinite(entry.quantity) || entry.quantity <= 0) {
          throw new BadRequestException('inventory.transfer.unissueQtyMustBePositive');
        }
        const line = lineById.get(entry.lineId);
        if (!line) {
          throw new BadRequestException({
            message: 'inventory.transfer.lineNotFound',
            args: { lineId: entry.lineId },
          });
        }
        const shipped = Number(line.shippedQuantity);
        const received = Number(line.receivedQuantity);
        const inTransit = shipped - received;
        if (entry.quantity > inTransit + 1e-9) {
          throw new BadRequestException({
            message: 'inventory.transfer.unissueExceedsInTransit',
            args: { quantity: entry.quantity, remaining: inTransit },
          });
        }

        const restored = await this.engine.reversePriorOutbound({
          tenantId,
          itemId: line.itemId,
          warehouseId: doc.fromWarehouseId,
          quantity: entry.quantity,
          outboundMovementType: StockMovementType.TRANSFER,
          outboundReferenceType: 'stock_transfer',
          reverseReferenceType: 'stock_transfer',
          referenceId: doc.id,
          reason: doc.reason,
          manager,
        });
        for (const slice of restored) {
          await this.engine.applyLevelDelta(manager, {
            tenantId,
            itemId: line.itemId,
            warehouseId: transit.id,
            binId: transitBin.id,
            lotCode: slice.lotCode,
            delta: -slice.quantity,
            movementType: StockMovementType.OUTBOUND,
            referenceType: 'stock_transfer',
            referenceId: doc.id,
            reason: doc.reason,
          });
        }

        const lineCodes = this.parseLineSerialNumbers(line.serialNumbersJson);
        if (lineCodes.length > 0) {
          const codes = await this.resolveReverseSerialCodes(
            tenantId,
            {
              itemId: line.itemId,
              warehouseId: transit.id,
              lockedCodes: lineCodes,
              quantity: entry.quantity,
              remainingQty: inTransit,
              explicitCodes: entry.serialNumbers,
            },
            manager,
          );
          // Stock is restored to the exact original bin/lot slices. Move each serial
          // back to the same slice instead of collapsing them onto the DEFAULT bin.
          await this.relocateSerialsToRestoredSlices(
            tenantId,
            {
              itemId: line.itemId,
              fromWarehouseId: transit.id,
              toWarehouseId: doc.fromWarehouseId,
              slices: restored,
              serialNumbers: codes,
            },
            manager,
          );
        } else if (entry.serialNumbers?.length) {
          throw new BadRequestException('inventory.serial.notTracked');
        }

        line.shippedQuantity = String(shipped - entry.quantity);
      }
      await linesRepo.save(lines);

      const allUnissued = lines.every((line) => Number(line.shippedQuantity) <= 1e-9);
      if (allUnissued) {
        const anyReceived = lines.some((line) => Number(line.receivedQuantity) > 1e-9);
        if (anyReceived) {
          throw new BadRequestException('inventory.transfer.unissueRequiresZeroReceived');
        }
        doc.status = StockTransferStatus.DRAFT;
        doc.issuedAt = null;
        doc.receivedAt = null;
      } else {
        this.applyStockTransferReceivedStatus(doc, lines);
      }
      await headers.save(doc);
      return this.toStockTransferDto(doc, lines);
    });
  }

  private aggregateLevelsDto(
    tenantId: string,
    itemId: string,
    warehouseId: string,
    levels: StockLevelDto[],
  ): StockLevelDto {
    const quantity = levels.reduce((sum, row) => sum + row.quantity, 0);
    const reservedQuantity = levels.reduce((sum, row) => sum + row.reservedQuantity, 0);
    return {
      id: levels[0]?.id ?? `${warehouseId}:${itemId}`,
      tenantId,
      itemId,
      warehouseId,
      binId: '',
      lotCode: '',
      quantity,
      reservedQuantity,
      availableQuantity: quantity - reservedQuantity,
    };
  }

  /**
   * Match in-transit serials to the stock slices restored by reversePriorOutbound.
   * Every serial must land on a slice with the same normalized lot code and bin.
   */
  private async relocateSerialsToRestoredSlices(
    tenantId: string,
    input: {
      itemId: string;
      fromWarehouseId: string;
      toWarehouseId: string;
      slices: Array<{ binId: string; lotCode: string; quantity: number }>;
      serialNumbers: string[];
    },
    manager: EntityManager,
  ): Promise<void> {
    const serials = manager.getRepository(SerialNumberEntity);
    const rows = await serials.find({
      where: {
        tenantId,
        itemId: input.itemId,
        warehouseId: input.fromWarehouseId,
        code: In(input.serialNumbers),
        status: SerialNumberStatus.AVAILABLE,
      },
    });
    if (rows.length !== input.serialNumbers.length) {
      const found = new Set(rows.map((row) => row.code));
      const missing = input.serialNumbers.filter((code) => !found.has(code));
      throw new BadRequestException({
        message: 'inventory.serial.notAvailable',
        args: { codes: missing.join(', ') },
      });
    }

    const normalizeLot = (lotCode: string | null | undefined) => String(lotCode ?? '').trim();
    const codesByLot = new Map<string, string[]>();
    for (const row of [...rows].sort((left, right) => left.code.localeCompare(right.code))) {
      const key = normalizeLot(row.lotCode);
      const list = codesByLot.get(key);
      if (list) list.push(row.code);
      else codesByLot.set(key, [row.code]);
    }
    const slicesByLot = new Map<
      string,
      Array<{ binId: string; lotCode: string; quantity: number }>
    >();
    for (const slice of input.slices) {
      const key = normalizeLot(slice.lotCode);
      const list = slicesByLot.get(key);
      if (list) list.push(slice);
      else slicesByLot.set(key, [slice]);
    }

    const lots = new Set([...codesByLot.keys(), ...slicesByLot.keys()]);
    const plan: Array<{
      binId: string;
      lotCode: string;
      quantity: number;
      serialNumbers: string[];
    }> = [];
    for (const lot of lots) {
      const lotSerials = codesByLot.get(lot) ?? [];
      const lotSlices = slicesByLot.get(lot) ?? [];
      const sliceQty = lotSlices.reduce((sum, slice) => sum + slice.quantity, 0);
      const roundedSliceQty = Math.round(sliceQty);
      if (
        Math.abs(sliceQty - roundedSliceQty) > 1e-9 ||
        roundedSliceQty !== lotSerials.length ||
        lotSerials.length === 0 ||
        lotSlices.length === 0
      ) {
        throw new BadRequestException('inventory.transfer.serialSliceMismatch');
      }
      let offset = 0;
      for (const slice of lotSlices) {
        const take = Math.round(slice.quantity);
        if (take <= 0) continue;
        plan.push({
          binId: slice.binId,
          lotCode: slice.lotCode,
          quantity: take,
          serialNumbers: lotSerials.slice(offset, offset + take),
        });
        offset += take;
      }
      if (offset !== lotSerials.length) {
        throw new BadRequestException('inventory.transfer.serialSliceMismatch');
      }
    }

    for (const group of plan) {
      await this.serials.relocateTransfer(tenantId, {
        itemId: input.itemId,
        fromWarehouseId: input.fromWarehouseId,
        toWarehouseId: input.toWarehouseId,
        toBinId: group.binId,
        toLotCode: group.lotCode,
        quantity: group.quantity,
        serialNumbers: group.serialNumbers,
        manager,
      });
    }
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
        serialNumbers: this.parseLineSerialNumbers(line.serialNumbersJson),
      })),
    };
  }

  private assertTransferLines(lines: Array<{ itemId: string; quantity: number }>): void {
    if (!lines.length) {
      throw new BadRequestException('inventory.transfer.requiresAtLeastOneLine');
    }
    for (const line of lines) {
      if (!Number.isFinite(line.quantity) || line.quantity <= 0) {
        throw new BadRequestException('inventory.transfer.lineQtyMustBePositive');
      }
    }
  }

  private normalizeTransferReason(reason?: string | null): string | null {
    return this.normalizeOptionalText(reason, 200);
  }

  private encodeLineSerialNumbers(
    serialTracked: boolean,
    quantity: number,
    serialNumbers?: string[],
  ): string | null {
    const codes = (serialNumbers ?? []).map((code) => String(code ?? '').trim()).filter(Boolean);
    if (!serialTracked) {
      if (codes.length > 0) {
        throw new BadRequestException('inventory.serial.notTracked');
      }
      return null;
    }
    if (!Number.isFinite(quantity) || quantity <= 0) {
      throw new BadRequestException('inventory.serial.qtyMustBeInteger');
    }
    if (Math.abs(quantity - Math.round(quantity)) > 1e-9) {
      throw new BadRequestException('inventory.serial.qtyMustBeInteger');
    }
    const qty = Math.round(quantity);
    if (codes.length !== qty) {
      throw new BadRequestException({
        message: 'inventory.serial.countMismatch',
        args: { expected: qty, actual: codes.length },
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

  private parseLineSerialNumbers(raw: string | null | undefined): string[] {
    if (!raw?.trim()) return [];
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (!Array.isArray(parsed)) return [];
      return parsed.map((code) => String(code ?? '').trim()).filter(Boolean);
    } catch {
      return [];
    }
  }

  /**
   * Full remaining receive may omit codes and use line-locked codes still in transit.
   * Partial receive requires an explicit equal-length subset.
   */
  private async resolveReceiveSerialCodes(
    tenantId: string,
    input: {
      itemId: string;
      transitWarehouseId: string;
      lockedCodes: string[];
      quantity: number;
      remainingQty: number;
      explicitCodes?: string[];
    },
    manager: EntityManager,
  ): Promise<string[]> {
    return this.resolveReverseSerialCodes(
      tenantId,
      {
        itemId: input.itemId,
        warehouseId: input.transitWarehouseId,
        lockedCodes: input.lockedCodes,
        quantity: input.quantity,
        remainingQty: input.remainingQty,
        explicitCodes: input.explicitCodes,
      },
      manager,
    );
  }

  /**
   * Full remaining reverse may omit codes and use line-locked codes still at warehouse.
   * Partial reverse requires an explicit equal-length subset.
   */
  private async resolveReverseSerialCodes(
    tenantId: string,
    input: {
      itemId: string;
      warehouseId: string;
      lockedCodes: string[];
      quantity: number;
      remainingQty: number;
      explicitCodes?: string[];
    },
    manager: EntityManager,
  ): Promise<string[]> {
    const qty = Math.round(input.quantity);
    if (!Number.isFinite(input.quantity) || Math.abs(input.quantity - qty) > 1e-9 || qty <= 0) {
      throw new BadRequestException('inventory.serial.qtyMustBeInteger');
    }

    const explicit = (input.explicitCodes ?? [])
      .map((code) => String(code ?? '').trim())
      .filter(Boolean);
    if (explicit.length > 0) {
      if (explicit.length !== qty) {
        throw new BadRequestException({
          message: 'inventory.serial.countMismatch',
          args: { expected: qty, actual: explicit.length },
        });
      }
      const locked = new Set(input.lockedCodes);
      const notOnLine = explicit.filter((code) => !locked.has(code));
      if (notOnLine.length > 0) {
        throw new BadRequestException({
          message: 'inventory.serial.notAvailable',
          args: { codes: notOnLine.join(', ') },
        });
      }
      return explicit;
    }

    const isFullRemaining = Math.abs(input.quantity - input.remainingQty) <= 1e-9;
    if (!isFullRemaining) {
      throw new BadRequestException('inventory.serial.codesRequired');
    }

    const snRepo = manager.getRepository(SerialNumberEntity);
    const rows = await snRepo.find({
      where: {
        tenantId,
        itemId: input.itemId,
        warehouseId: input.warehouseId,
        code: In(input.lockedCodes),
        status: SerialNumberStatus.AVAILABLE,
      },
    });
    if (rows.length !== qty) {
      throw new BadRequestException({
        message: 'inventory.serial.countMismatch',
        args: { expected: qty, actual: rows.length },
      });
    }
    return rows.map((row) => row.code);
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
}
