import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, Repository } from 'typeorm';
import {
  ApprovalDocumentType,
  BomExplosionMode,
  DEFAULT_PAGE_SIZE,
  MAX_PAGE_SIZE,
  QualityInspectionSourceType,
  SerialNumberSourceType,
  StockMovementType,
  SubcontractOrderStatus,
} from '@silky/common';
import type {
  CreateSubcontractOrderRequest,
  IssueSubcontractOrderRequest,
  ListSubcontractOrdersQuery,
  PageMeta,
  ReceiveSubcontractOrderRequest,
  SubcontractOrderDto,
  SubcontractOrderLineDto,
  UnissueSubcontractOrderRequest,
  UpdateSubcontractOrderRequest,
} from '@silky/contracts';
import {
  BomEntity,
  ItemEntity,
  PurchaseOrderEntity,
  PurchaseOrderLineEntity,
  StockLevelEntity,
  SubcontractOrderEntity,
  SubcontractOrderLineEntity,
  VendorEntity,
} from '@silky/database';
import { nextDocumentNumber } from '../../common/document-number.js';
import { findOneForUpdate } from '../../common/entity-lock.js';
import { requireNonNegativeNumber } from '../../common/number-guard.js';
import { ApprovalWriterService } from '../approval/approval-writer.service.js';
import { moneyProduct, round4 } from '../finance/gl-math.util.js';
import { GlService } from '../finance/gl.service.js';
import { InventoryService } from '../inventory/inventory.service.js';
import { blendUnitCost, roundUnitCost } from '../inventory/unit-cost.util.js';
import { PurchaseService } from '../purchase/purchase.service.js';
import { BomService } from './bom.service.js';
import { backflushIssueQuantity } from './backflush.util.js';
import { parseBooleanFlag } from './boolean-input.util.js';
import { expectedIssuedSerialCount } from './issued-serial-count.util.js';
import {
  BomExplodeError,
  explodeBomToLeaves,
} from './bom-explode.util.js';
import {
  addIssuedWipCostLayer,
  allocateWipReversalAmounts,
  issueLineAmount,
  nextGlEventSourceId,
  pickLatestPurchaseUnitPrices,
  planIssuedWipReversal,
  releaseWipAmount,
  roundWipAmount,
  settleIssuedWipReversal,
  WIP_MATERIAL_PO_STATUSES,
} from './wo-cost.util.js';

function rethrowBomExplode(error: unknown): never {
  if (error instanceof BomExplodeError) {
    throw new BadRequestException(
      error.args
        ? { message: error.message, args: error.args }
        : error.message,
    );
  }
  throw error;
}

function requirePositiveQty(value: unknown, field: string): number {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) {
    throw new BadRequestException({
      message: 'manufacturing.subcontract.positiveQtyRequired',
      args: { field },
    });
  }
  return round4(n);
}

@Injectable()
export class SubcontractOrderService {
  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(SubcontractOrderEntity)
    private readonly orders: Repository<SubcontractOrderEntity>,
    @InjectRepository(SubcontractOrderLineEntity)
    private readonly orderLines: Repository<SubcontractOrderLineEntity>,
    @InjectRepository(BomEntity)
    private readonly boms: Repository<BomEntity>,
    @InjectRepository(VendorEntity)
    private readonly vendors: Repository<VendorEntity>,
    private readonly bomService: BomService,
    private readonly inventoryService: InventoryService,
    private readonly glService: GlService,
    private readonly purchaseService: PurchaseService,
    private readonly approvalWriter: ApprovalWriterService,
  ) {}

  async listSubcontractOrders(
    tenantId: string,
    query: ListSubcontractOrdersQuery = {},
  ): Promise<{ items: SubcontractOrderDto[]; meta: PageMeta }> {
    const page = Math.max(1, Number(query.page) || 1);
    const pageSize = Math.min(
      MAX_PAGE_SIZE,
      Math.max(1, Number(query.pageSize) || DEFAULT_PAGE_SIZE),
    );
    const qb = this.orders
      .createQueryBuilder('sco')
      .where('sco.tenantId = :tenantId', { tenantId });
    if (query.status) {
      if (
        !Object.values(SubcontractOrderStatus).includes(query.status)
      ) {
        throw new BadRequestException({
          message: 'manufacturing.subcontract.invalidStatus',
          args: { status: query.status },
        });
      }
      qb.andWhere('sco.status = :status', { status: query.status });
    }
    if (query.vendorId) {
      qb.andWhere('sco.vendorId = :vendorId', { vendorId: query.vendorId });
    }
    if (query.itemId) {
      qb.andWhere('sco.itemId = :itemId', { itemId: query.itemId });
    }
    if (query.warehouseId) {
      qb.andWhere('sco.warehouseId = :warehouseId', {
        warehouseId: query.warehouseId,
      });
    }
    if (query.search?.trim()) {
      qb.andWhere('LOWER(sco.number) LIKE :search', {
        search: `%${query.search.trim().toLowerCase()}%`,
      });
    }
    const total = await qb.getCount();
    const rows = await qb
      .orderBy('sco.createdAt', 'DESC')
      .skip((page - 1) * pageSize)
      .take(pageSize)
      .getMany();
    const ids = rows.map((row) => row.id);
    const allLines =
      ids.length === 0
        ? []
        : await this.orderLines.find({
            where: { tenantId, subcontractOrderId: In(ids) },
            order: { createdAt: 'ASC' },
          });
    const linesById = new Map<string, SubcontractOrderLineEntity[]>();
    for (const line of allLines) {
      const bucket = linesById.get(line.subcontractOrderId);
      if (bucket) bucket.push(line);
      else linesById.set(line.subcontractOrderId, [line]);
    }
    return {
      items: await Promise.all(
        rows.map((row) => this.toDto(row, linesById.get(row.id) ?? [])),
      ),
      meta: {
        page,
        pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / pageSize)),
      },
    };
  }

  async getSubcontractOrder(
    tenantId: string,
    id: string,
  ): Promise<SubcontractOrderDto> {
    const row = await this.orders.findOne({ where: { id, tenantId } });
    if (!row) {
      throw new NotFoundException('manufacturing.subcontract.notFound');
    }
    return this.toDto(row);
  }

  async createSubcontractOrder(
    tenantId: string,
    input: CreateSubcontractOrderRequest,
  ): Promise<SubcontractOrderDto> {
    const bomId = String(input.bomId ?? '').trim();
    if (!bomId) {
      throw new BadRequestException('manufacturing.subcontract.bomIdRequired');
    }
    const vendorId = String(input.vendorId ?? '').trim();
    if (!vendorId) {
      throw new BadRequestException('manufacturing.subcontract.vendorIdRequired');
    }
    const warehouseId = String(input.warehouseId ?? '').trim();
    if (!warehouseId) {
      throw new BadRequestException(
        'manufacturing.subcontract.warehouseIdRequired',
      );
    }
    const plannedQuantity = requirePositiveQty(
      input.plannedQuantity,
      'plannedQuantity',
    );
    const processingUnitPrice = requireNonNegativeNumber(
      input.processingUnitPrice,
      'manufacturing.subcontract.processingPriceInvalid',
    );
    await this.inventoryService.assertFulfillmentWarehouse(tenantId, warehouseId);
    const vendor = await this.vendors.findOne({
      where: { id: vendorId, tenantId },
    });
    if (!vendor) {
      throw new NotFoundException('purchase.vendor.notFound');
    }
    const bom = await this.boms.findOne({ where: { id: bomId, tenantId } });
    if (!bom) {
      throw new NotFoundException('manufacturing.bom.notFound');
    }
    if (!bom.isActive) {
      throw new BadRequestException('manufacturing.bom.notActive');
    }
    await this.inventoryService.assertItem(tenantId, bom.itemId);

    return this.dataSource.transaction(async (manager) => {
      const leafLines = await this.explodeLeafRequirements(
        tenantId,
        bom.itemId,
        plannedQuantity,
        bom.explosionMode,
        manager,
      );
      const orders = manager.getRepository(SubcontractOrderEntity);
      const lines = manager.getRepository(SubcontractOrderLineEntity);
      const saved = await orders.save(
        orders.create({
          tenantId,
          number: nextDocumentNumber('SCO'),
          vendorId,
          warehouseId,
          itemId: bom.itemId,
          bomId: bom.id,
          status: SubcontractOrderStatus.DRAFT,
          plannedQuantity: String(plannedQuantity),
          completedQuantity: '0',
          processingUnitPrice: String(round4(processingUnitPrice)),
          wipAmount: '0',
          glEventSeq: 0,
          purchaseOrderId: null,
          notes: this.normalizeNotes(input.notes),
          dueDate: this.normalizeDueDate(input.dueDate),
        }),
      );
      await lines.save(
        leafLines.map((line) =>
          lines.create({
            tenantId,
            subcontractOrderId: saved.id,
            componentItemId: line.itemId,
            requiredQuantity: String(line.quantity),
            issuedQuantity: '0',
            issuedWipAmount: '0',
          }),
        ),
      );
      return this.toDto(
        saved,
        await lines.find({
          where: { subcontractOrderId: saved.id, tenantId },
          order: { createdAt: 'ASC' },
        }),
      );
    });
  }

  async updateSubcontractOrder(
    tenantId: string,
    id: string,
    input: UpdateSubcontractOrderRequest,
  ): Promise<SubcontractOrderDto> {
    if (
      input.bomId === undefined &&
      input.vendorId === undefined &&
      input.warehouseId === undefined &&
      input.plannedQuantity === undefined &&
      input.processingUnitPrice === undefined &&
      input.notes === undefined &&
      input.dueDate === undefined
    ) {
      throw new BadRequestException('common.atLeastOneField');
    }

    return this.dataSource.transaction(async (manager) => {
      const orders = manager.getRepository(SubcontractOrderEntity);
      const linesRepo = manager.getRepository(SubcontractOrderLineEntity);
      const row = await findOneForUpdate(manager, orders, { id, tenantId });
      if (!row) {
        throw new NotFoundException('manufacturing.subcontract.notFound');
      }
      if (row.status !== SubcontractOrderStatus.DRAFT) {
        throw new BadRequestException({
          message: 'manufacturing.subcontract.cannotUpdateStatus',
          args: { status: row.status },
        });
      }

      let bom = await manager.getRepository(BomEntity).findOne({
        where: { id: row.bomId, tenantId },
      });
      if (!bom) {
        throw new NotFoundException('manufacturing.bom.notFound');
      }

      if (input.bomId !== undefined) {
        const bomId = String(input.bomId).trim();
        if (!bomId) {
          throw new BadRequestException(
            'manufacturing.subcontract.bomIdRequired',
          );
        }
        const nextBom = await manager.getRepository(BomEntity).findOne({
          where: { id: bomId, tenantId },
        });
        if (!nextBom) {
          throw new NotFoundException('manufacturing.bom.notFound');
        }
        if (!nextBom.isActive) {
          throw new BadRequestException('manufacturing.bom.notActive');
        }
        await this.inventoryService.assertItem(tenantId, nextBom.itemId);
        bom = nextBom;
        row.bomId = nextBom.id;
        row.itemId = nextBom.itemId;
      }

      if (input.vendorId !== undefined) {
        const vendorId = String(input.vendorId).trim();
        if (!vendorId) {
          throw new BadRequestException(
            'manufacturing.subcontract.vendorIdRequired',
          );
        }
        const vendor = await manager.getRepository(VendorEntity).findOne({
          where: { id: vendorId, tenantId },
        });
        if (!vendor) {
          throw new NotFoundException('purchase.vendor.notFound');
        }
        row.vendorId = vendorId;
      }

      if (input.warehouseId !== undefined) {
        const warehouseId = String(input.warehouseId).trim();
        if (!warehouseId) {
          throw new BadRequestException(
            'manufacturing.subcontract.warehouseIdRequired',
          );
        }
        await this.inventoryService.assertFulfillmentWarehouse(
          tenantId,
          warehouseId,
        );
        row.warehouseId = warehouseId;
      }

      if (input.plannedQuantity !== undefined) {
        row.plannedQuantity = String(
          requirePositiveQty(input.plannedQuantity, 'plannedQuantity'),
        );
      }

      if (input.processingUnitPrice !== undefined) {
        row.processingUnitPrice = String(
          round4(
            requireNonNegativeNumber(
              input.processingUnitPrice,
              'manufacturing.subcontract.processingPriceInvalid',
            ),
          ),
        );
      }

      if (input.notes !== undefined) {
        row.notes = this.normalizeNotes(input.notes);
      }
      if (input.dueDate !== undefined) {
        row.dueDate = this.normalizeDueDate(input.dueDate);
      }

      const leafLines = await this.explodeLeafRequirements(
        tenantId,
        bom.itemId,
        Number(row.plannedQuantity),
        bom.explosionMode,
        manager,
      );
      await linesRepo.delete({ subcontractOrderId: row.id, tenantId });
      await linesRepo.save(
        leafLines.map((line) =>
          linesRepo.create({
            tenantId,
            subcontractOrderId: row.id,
            componentItemId: line.itemId,
            requiredQuantity: String(line.quantity),
            issuedQuantity: '0',
            issuedWipAmount: '0',
          }),
        ),
      );
      const saved = await orders.save(row);
      return this.toDto(
        saved,
        await linesRepo.find({
          where: { subcontractOrderId: saved.id, tenantId },
          order: { createdAt: 'ASC' },
        }),
      );
    });
  }

  async deleteSubcontractOrder(tenantId: string, id: string): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const orders = manager.getRepository(SubcontractOrderEntity);
      const lines = manager.getRepository(SubcontractOrderLineEntity);
      const row = await orders.findOne({ where: { id, tenantId } });
      if (!row) {
        throw new NotFoundException('manufacturing.subcontract.notFound');
      }
      if (row.status !== SubcontractOrderStatus.DRAFT) {
        throw new BadRequestException({
          message: 'manufacturing.subcontract.cannotDeleteStatus',
          args: { status: row.status },
        });
      }
      await lines.delete({ subcontractOrderId: row.id, tenantId });
      await orders.remove(row);
    });
  }

  async submitSubcontractOrder(
    tenantId: string,
    id: string,
  ): Promise<SubcontractOrderDto> {
    return this.dataSource.transaction(async (manager) => {
      const orders = manager.getRepository(SubcontractOrderEntity);
      const linesRepo = manager.getRepository(SubcontractOrderLineEntity);
      const row = await findOneForUpdate(manager, orders, { id, tenantId });
      if (!row) {
        throw new NotFoundException('manufacturing.subcontract.notFound');
      }
      if (row.status !== SubcontractOrderStatus.DRAFT) {
        throw new BadRequestException({
          message: 'manufacturing.subcontract.cannotSubmitStatus',
          args: { status: row.status },
        });
      }
      const lines = await linesRepo.find({
        where: { subcontractOrderId: row.id, tenantId },
      });
      if (lines.length === 0) {
        throw new BadRequestException('manufacturing.subcontract.noLines');
      }
      row.status = SubcontractOrderStatus.PENDING_APPROVAL;
      const saved = await orders.save(row);
      const documentAmount = moneyProduct(
        Number(row.plannedQuantity),
        Number(row.processingUnitPrice),
      );
      await this.approvalWriter.createPending(
        tenantId,
        {
          documentType: ApprovalDocumentType.SUBCONTRACT_ORDER,
          documentId: saved.id,
          documentAmount: documentAmount > 0 ? documentAmount : null,
        },
        manager,
      );
      return this.toDto(saved, lines);
    });
  }

  async applyApprovedSubcontractOrder(
    tenantId: string,
    id: string,
    manager: EntityManager,
  ): Promise<void> {
    const orders = manager.getRepository(SubcontractOrderEntity);
    const linesRepo = manager.getRepository(SubcontractOrderLineEntity);
    const row = await findOneForUpdate(manager, orders, { id, tenantId });
    if (!row) {
      throw new NotFoundException('manufacturing.subcontract.notFound');
    }
    if (row.status !== SubcontractOrderStatus.PENDING_APPROVAL) {
      throw new BadRequestException({
        message: 'manufacturing.subcontract.cannotApproveStatus',
        args: { status: row.status },
      });
    }
    const lines = await linesRepo.find({
      where: { subcontractOrderId: row.id, tenantId },
    });
    if (lines.length === 0) {
      throw new BadRequestException('manufacturing.subcontract.noLines');
    }
    const po = await this.purchaseService.createLinkedSubcontractPo(
      tenantId,
      {
        subcontractOrderId: row.id,
        vendorId: row.vendorId,
        warehouseId: row.warehouseId,
        itemId: row.itemId,
        quantity: Number(row.plannedQuantity),
        unitPrice: Number(row.processingUnitPrice),
      },
      manager,
    );
    row.purchaseOrderId = po.id;
    row.status = SubcontractOrderStatus.RELEASED;
    await orders.save(row);
  }

  async revertSubcontractOrderApproval(
    tenantId: string,
    id: string,
    manager: EntityManager,
  ): Promise<void> {
    const orders = manager.getRepository(SubcontractOrderEntity);
    const row = await findOneForUpdate(manager, orders, { id, tenantId });
    if (!row) {
      throw new NotFoundException('manufacturing.subcontract.notFound');
    }
    if (row.status !== SubcontractOrderStatus.PENDING_APPROVAL) {
      throw new BadRequestException({
        message: 'manufacturing.subcontract.cannotRevertStatus',
        args: { status: row.status },
      });
    }
    row.status = SubcontractOrderStatus.DRAFT;
    await orders.save(row);
  }

  async issueSubcontractOrder(
    tenantId: string,
    id: string,
    input: IssueSubcontractOrderRequest,
  ): Promise<SubcontractOrderDto> {
    if (!Array.isArray(input.lines) || input.lines.length === 0) {
      throw new BadRequestException('manufacturing.subcontract.issueLinesRequired');
    }

    return this.dataSource.transaction(async (manager) => {
      const orders = manager.getRepository(SubcontractOrderEntity);
      const linesRepo = manager.getRepository(SubcontractOrderLineEntity);
      const row = await findOneForUpdate(manager, orders, { id, tenantId });
      if (!row) {
        throw new NotFoundException('manufacturing.subcontract.notFound');
      }
      if (
        row.status !== SubcontractOrderStatus.RELEASED &&
        row.status !== SubcontractOrderStatus.IN_PROGRESS
      ) {
        throw new BadRequestException({
          message: 'manufacturing.subcontract.cannotIssueStatus',
          args: { status: row.status },
        });
      }

      const lines = await linesRepo.find({
        where: { subcontractOrderId: row.id, tenantId },
      });
      const lineMap = new Map(lines.map((line) => [line.id, line]));
      const seen = new Set<string>();
      const issueEntries: Array<{
        line: SubcontractOrderLineEntity;
        quantity: number;
      }> = [];

      for (const [index, entry] of input.lines.entries()) {
        const label = `lines[${index}]`;
        const lineId = String(entry.subcontractOrderLineId ?? '').trim();
        if (!lineId) {
          throw new BadRequestException({
            message: 'manufacturing.subcontract.lineIdRequired',
            args: { label },
          });
        }
        if (seen.has(lineId)) {
          throw new BadRequestException({
            message: 'manufacturing.subcontract.duplicateLine',
            args: { lineId },
          });
        }
        seen.add(lineId);
        const line = lineMap.get(lineId);
        if (!line) {
          throw new BadRequestException({
            message: 'manufacturing.subcontract.lineNotOnDoc',
            args: { lineId },
          });
        }
        const qty = requirePositiveQty(entry.quantity, `${label}.quantity`);
        const required = Number(line.requiredQuantity);
        const issued = Number(line.issuedQuantity);
        const remaining = round4(required - issued);
        if (qty > remaining + 1e-9) {
          throw new BadRequestException({
            message: 'manufacturing.subcontract.issueExceedsRemaining',
            args: { qty, remaining, lineId },
          });
        }

        // Deduct the exact bin/lot slices of the selected serials.
        const serialAllocations =
          await this.inventoryService.consumeSerialOutbound(tenantId, {
            itemId: line.componentItemId,
            warehouseId: row.warehouseId,
            quantity: qty,
            serialNumbers: entry.serialNumbers,
            sourceType: SerialNumberSourceType.SUBCONTRACT_ORDER,
            sourceId: row.id,
            sourceLineId: line.id,
            manager,
          });
        if (serialAllocations.length > 0) {
          for (const allocation of serialAllocations) {
            await this.inventoryService.adjustStock({
              tenantId,
              itemId: line.componentItemId,
              warehouseId: row.warehouseId,
              binId: allocation.binId,
              lotCode: allocation.lotCode,
              quantity: allocation.quantity,
              type: StockMovementType.OUTBOUND,
              referenceType: 'subcontract_order',
              referenceId: row.id,
              reason: `SCO issue ${row.number}`,
              manager,
            });
          }
        } else {
          await this.inventoryService.adjustStock({
            tenantId,
            itemId: line.componentItemId,
            warehouseId: row.warehouseId,
            quantity: qty,
            type: StockMovementType.OUTBOUND,
            referenceType: 'subcontract_order',
            referenceId: row.id,
            reason: `SCO issue ${row.number}`,
            manager,
          });
        }
        line.issuedQuantity = String(round4(issued + qty));
        issueEntries.push({ line, quantity: qty });
      }

      await this.postIssueWipGl(tenantId, row, issueEntries, manager);
      await linesRepo.save(lines);
      row.status = SubcontractOrderStatus.IN_PROGRESS;
      const saved = await orders.save(row);
      return this.toDto(saved, lines);
    });
  }

  /**
   * Return previously issued components before any FG receive.
   * Restores serials, reverses stock + material WIP (SO-unship style).
   */
  async unissueSubcontractOrder(
    tenantId: string,
    id: string,
    input: UnissueSubcontractOrderRequest,
  ): Promise<SubcontractOrderDto> {
    if (!Array.isArray(input.lines) || input.lines.length === 0) {
      throw new BadRequestException(
        'manufacturing.subcontract.unissueLinesRequired',
      );
    }

    return this.dataSource.transaction(async (manager) => {
      const orders = manager.getRepository(SubcontractOrderEntity);
      const linesRepo = manager.getRepository(SubcontractOrderLineEntity);
      const row = await findOneForUpdate(manager, orders, { id, tenantId });
      if (!row) {
        throw new NotFoundException('manufacturing.subcontract.notFound');
      }
      if (
        row.status !== SubcontractOrderStatus.RELEASED &&
        row.status !== SubcontractOrderStatus.IN_PROGRESS
      ) {
        throw new BadRequestException({
          message: 'manufacturing.subcontract.cannotUnissueStatus',
          args: { status: row.status },
        });
      }
      if (Number(row.completedQuantity) > 1e-9) {
        throw new BadRequestException(
          'manufacturing.subcontract.cannotUnissueAfterReceive',
        );
      }

      const lines = await linesRepo.find({
        where: { subcontractOrderId: row.id, tenantId },
      });
      const lineMap = new Map(lines.map((line) => [line.id, line]));
      const seen = new Set<string>();
      const unissueEntries: Array<{
        line: SubcontractOrderLineEntity;
        quantity: number;
        issuedBefore: number;
      }> = [];

      for (const [index, entry] of input.lines.entries()) {
        const label = `lines[${index}]`;
        const lineId = String(entry.subcontractOrderLineId ?? '').trim();
        if (!lineId) {
          throw new BadRequestException({
            message: 'manufacturing.subcontract.lineIdRequired',
            args: { label },
          });
        }
        if (seen.has(lineId)) {
          throw new BadRequestException({
            message: 'manufacturing.subcontract.duplicateLine',
            args: { lineId },
          });
        }
        seen.add(lineId);
        const line = lineMap.get(lineId);
        if (!line) {
          throw new BadRequestException({
            message: 'manufacturing.subcontract.lineNotOnDoc',
            args: { lineId },
          });
        }
        const qty = requirePositiveQty(entry.quantity, `${label}.quantity`);
        const issued = Number(line.issuedQuantity);
        if (qty > issued + 1e-9) {
          throw new BadRequestException({
            message: 'manufacturing.subcontract.unissueExceedsIssued',
            args: { qty, issued, subcontractOrderLineId: lineId },
          });
        }

        // Restore serials first; reverse stock on those exact bin/lot slices.
        const serialSlices =
          await this.inventoryService.restoreSerialOutbound(tenantId, {
            itemId: line.componentItemId,
            warehouseId: row.warehouseId,
            quantity: qty,
            serialNumbers: entry.serialNumbers,
            sourceType: SerialNumberSourceType.SUBCONTRACT_ORDER,
            sourceId: row.id,
            sourceLineId: line.id,
            manager,
          });
        if (serialSlices.length > 0) {
          for (const slice of serialSlices) {
            await this.inventoryService.reversePriorOutbound({
              tenantId,
              itemId: line.componentItemId,
              warehouseId: row.warehouseId,
              quantity: slice.quantity,
              outboundReferenceType: 'subcontract_order',
              reverseReferenceType: 'subcontract_unissue',
              referenceId: row.id,
              reason: `SCO unissue ${row.number}`,
              manager,
              binId: slice.binId,
              lotCode: slice.lotCode,
            });
          }
        } else {
          await this.inventoryService.reversePriorOutbound({
            tenantId,
            itemId: line.componentItemId,
            warehouseId: row.warehouseId,
            quantity: qty,
            outboundReferenceType: 'subcontract_order',
            reverseReferenceType: 'subcontract_unissue',
            referenceId: row.id,
            reason: `SCO unissue ${row.number}`,
            manager,
          });
        }
        line.issuedQuantity = String(round4(issued - qty));
        unissueEntries.push({ line, quantity: qty, issuedBefore: issued });
      }

      await this.postUnissueWipGl(tenantId, row, unissueEntries, manager);
      await linesRepo.save(lines);

      const anyIssued = lines.some((line) => Number(line.issuedQuantity) > 1e-9);
      row.status = anyIssued
        ? SubcontractOrderStatus.IN_PROGRESS
        : SubcontractOrderStatus.RELEASED;
      const saved = await orders.save(row);
      return this.toDto(saved, lines);
    });
  }

  async receiveSubcontractOrder(
    tenantId: string,
    id: string,
    input: ReceiveSubcontractOrderRequest,
  ): Promise<SubcontractOrderDto> {
    const qty = requirePositiveQty(input.quantity, 'quantity');
    const backflush = parseBooleanFlag(input.backflush, 'backflush');

    return this.dataSource.transaction(async (manager) => {
      const orders = manager.getRepository(SubcontractOrderEntity);
      const linesRepo = manager.getRepository(SubcontractOrderLineEntity);
      const row = await findOneForUpdate(manager, orders, { id, tenantId });
      if (!row) {
        throw new NotFoundException('manufacturing.subcontract.notFound');
      }
      if (
        row.status !== SubcontractOrderStatus.RELEASED &&
        row.status !== SubcontractOrderStatus.IN_PROGRESS
      ) {
        throw new BadRequestException({
          message: 'manufacturing.subcontract.cannotReceiveStatus',
          args: { status: row.status },
        });
      }

      const planned = Number(row.plannedQuantity);
      const completed = Number(row.completedQuantity);
      const remaining = round4(planned - completed);
      if (qty > remaining + 1e-9) {
        throw new BadRequestException({
          message: 'manufacturing.subcontract.receiveExceedsPlanned',
          args: { qty, remaining },
        });
      }

      const completedAfter = round4(completed + qty);
      const lines = await linesRepo.find({
        where: { subcontractOrderId: row.id, tenantId },
      });
      if (backflush) {
        const backflushEntries: Array<{
          line: SubcontractOrderLineEntity;
          quantity: number;
        }> = [];
        for (const line of lines) {
          const required = Number(line.requiredQuantity);
          const issued = Number(line.issuedQuantity);
          const shortfall = backflushIssueQuantity({
            requiredQuantity: required,
            issuedQuantity: issued,
            plannedQuantity: planned,
            completedAfter,
          });
          if (shortfall <= 0) continue;
          // Backflush has no serial codes; serialTracked components reject here.
          await this.inventoryService.consumeSerialOutbound(tenantId, {
            itemId: line.componentItemId,
            warehouseId: row.warehouseId,
            quantity: shortfall,
            sourceType: SerialNumberSourceType.SUBCONTRACT_ORDER,
            sourceId: row.id,
            sourceLineId: line.id,
            manager,
          });
          await this.inventoryService.adjustStock({
            tenantId,
            itemId: line.componentItemId,
            warehouseId: row.warehouseId,
            quantity: shortfall,
            type: StockMovementType.OUTBOUND,
            referenceType: 'subcontract_order',
            referenceId: row.id,
            reason: `SCO backflush ${row.number}`,
            manager,
          });
          line.issuedQuantity = String(round4(issued + shortfall));
          backflushEntries.push({ line, quantity: shortfall });
        }
        await this.postIssueWipGl(tenantId, row, backflushEntries, manager);
        await linesRepo.save(lines);
      } else {
        for (const line of lines) {
          const required = Number(line.requiredQuantity);
          const issued = Number(line.issuedQuantity);
          const needed = round4((required * completedAfter) / planned);
          if (issued + 1e-9 < needed) {
            throw new BadRequestException({
              message: 'manufacturing.subcontract.insufficientIssued',
              args: {
                componentItemId: line.componentItemId,
                needed,
                issued,
              },
            });
          }
        }
      }

      await this.inventoryService.adjustStock({
        tenantId,
        itemId: row.itemId,
        warehouseId: row.warehouseId,
        quantity: qty,
        type: StockMovementType.INBOUND,
        referenceType: 'subcontract_order',
        referenceId: row.id,
        reason: `SCO receive ${row.number}`,
        serialNumbers: input.serialNumbers,
        manager,
      });
      await this.inventoryService.holdQualityAfterInbound(tenantId, {
        warehouseId: row.warehouseId,
        itemId: row.itemId,
        quantity: qty,
        sourceType: QualityInspectionSourceType.SUBCONTRACT_ORDER,
        sourceId: row.id,
        serialNumbers: input.serialNumbers,
        manager,
      });

      const fee = moneyProduct(qty, Number(row.processingUnitPrice));
      if (fee > 0) {
        const nextSeq = Number(row.glEventSeq ?? 0) + 1;
        const sourceId = nextGlEventSourceId(row.id, nextSeq);
        await this.glService.postSubcontractFee(
          tenantId,
          {
            number: row.number,
            sourceId,
            amount: fee,
          },
          manager,
        );
        row.glEventSeq = nextSeq;
        row.wipAmount = String(
          roundWipAmount(Number(row.wipAmount ?? 0) + fee),
        );
      }

      const released = await this.postCompleteWipGl(
        tenantId,
        row,
        {
          plannedQuantity: planned,
          completedBefore: completed,
          completeQty: qty,
        },
        manager,
      );
      if (released > 0) {
        await this.applyManufactureUnitCost(
          tenantId,
          row.itemId,
          qty,
          released,
          manager,
        );
      }

      if (row.purchaseOrderId) {
        await this.purchaseService.markReceivedFromSubcontract(
          tenantId,
          row.purchaseOrderId,
          qty,
          manager,
        );
      }

      row.completedQuantity = String(completedAfter);
      row.status =
        completedAfter + 1e-9 >= planned
          ? SubcontractOrderStatus.COMPLETED
          : SubcontractOrderStatus.IN_PROGRESS;
      const saved = await orders.save(row);
      return this.toDto(saved, lines);
    });
  }

  async cancelSubcontractOrder(
    tenantId: string,
    id: string,
  ): Promise<SubcontractOrderDto> {
    return this.dataSource.transaction(async (manager) => {
      const orders = manager.getRepository(SubcontractOrderEntity);
      const linesRepo = manager.getRepository(SubcontractOrderLineEntity);
      const row = await findOneForUpdate(manager, orders, { id, tenantId });
      if (!row) {
        throw new NotFoundException('manufacturing.subcontract.notFound');
      }
      if (
        row.status !== SubcontractOrderStatus.DRAFT &&
        row.status !== SubcontractOrderStatus.PENDING_APPROVAL &&
        row.status !== SubcontractOrderStatus.RELEASED &&
        row.status !== SubcontractOrderStatus.IN_PROGRESS
      ) {
        throw new BadRequestException({
          message: 'manufacturing.subcontract.cannotCancelStatus',
          args: { status: row.status },
        });
      }
      if (Number(row.completedQuantity) > 1e-9) {
        throw new BadRequestException(
          'manufacturing.subcontract.cannotCancelAfterReceive',
        );
      }
      const lines = await linesRepo.find({
        where: { subcontractOrderId: row.id, tenantId },
      });
      if (row.status === SubcontractOrderStatus.PENDING_APPROVAL) {
        await this.approvalWriter.cancelPendingForDocument(
          tenantId,
          ApprovalDocumentType.SUBCONTRACT_ORDER,
          row.id,
          manager,
        );
      }

      const issuedByItem = new Map<string, number>();
      for (const line of lines) {
        const issued = Number(line.issuedQuantity);
        if (!(issued > 1e-9)) continue;
        issuedByItem.set(
          line.componentItemId,
          round4((issuedByItem.get(line.componentItemId) ?? 0) + issued),
        );
      }
      if (issuedByItem.size > 0) {
        const expectedSerials = await expectedIssuedSerialCount(
          tenantId,
          issuedByItem,
          manager,
        );
        // Same pattern as WO cancel / SO unship: restore SN then reverse stock.
        const restored =
          await this.inventoryService.restoreAllSerialsForOutboundSource(
            tenantId,
            {
              warehouseId: row.warehouseId,
              sourceType: SerialNumberSourceType.SUBCONTRACT_ORDER,
              sourceId: row.id,
              manager,
            },
          );
        // Legacy issues may have no serial outbound records; allow restoring
        // fewer than issued, but never more than issued.
        if (restored > expectedSerials) {
          throw new BadRequestException({
            message: 'inventory.serial.cancelRestoreMismatch',
            args: { expected: expectedSerials, actual: restored },
          });
        }
      }
      for (const line of lines) {
        const issued = Number(line.issuedQuantity);
        if (!(issued > 0)) continue;
        await this.inventoryService.reversePriorOutbound({
          tenantId,
          itemId: line.componentItemId,
          warehouseId: row.warehouseId,
          quantity: issued,
          outboundReferenceType: 'subcontract_order',
          reverseReferenceType: 'subcontract_cancel',
          referenceId: row.id,
          reason: `SCO cancel ${row.number}`,
          manager,
        });
        line.issuedQuantity = '0';
        line.issuedWipAmount = '0';
        line.issuedWipLayers = null;
      }
      await linesRepo.save(lines);

      const wipAmount = roundWipAmount(Number(row.wipAmount ?? 0));
      if (wipAmount > 0) {
        const nextSeq = Number(row.glEventSeq ?? 0) + 1;
        await this.glService.postSubcontractCancelWip(
          tenantId,
          {
            number: row.number,
            sourceId: nextGlEventSourceId(row.id, nextSeq),
            amount: wipAmount,
          },
          manager,
        );
        row.glEventSeq = nextSeq;
        row.wipAmount = '0';
      }

      if (row.purchaseOrderId) {
        await this.purchaseService.cancelLinkedSubcontractPo(
          tenantId,
          row.purchaseOrderId,
          manager,
        );
      }

      row.status = SubcontractOrderStatus.CANCELLED;
      const saved = await orders.save(row);
      return this.toDto(saved, lines);
    });
  }

  /**
   * Capitalize issued materials and snapshot line `issuedWipAmount`
   * at the firm PO price used for this issue.
   */
  private async postIssueWipGl(
    tenantId: string,
    row: SubcontractOrderEntity,
    issueEntries: Array<{ line: SubcontractOrderLineEntity; quantity: number }>,
    manager: EntityManager,
  ): Promise<void> {
    if (issueEntries.length === 0) return;
    const prices = await this.resolveLastPurchaseUnitPrices(
      tenantId,
      issueEntries.map((entry) => entry.line.componentItemId),
      manager,
    );
    let amount = 0;
    for (const entry of issueEntries) {
      const lineAmount = issueLineAmount(
        entry.quantity,
        prices.get(entry.line.componentItemId) ?? 0,
      );
      const snapshot = addIssuedWipCostLayer({
        issuedWipLayers: entry.line.issuedWipLayers,
        issuedQuantityBefore: roundWipAmount(
          Math.max(
            0,
            Number(entry.line.issuedQuantity) - Number(entry.quantity),
          ),
        ),
        issuedWipAmountBefore: Number(entry.line.issuedWipAmount ?? 0),
        quantity: entry.quantity,
        wipAmount: lineAmount,
      });
      entry.line.issuedWipLayers = snapshot.layers;
      entry.line.issuedWipAmount = String(snapshot.totalAmount);
      amount = roundWipAmount(amount + lineAmount);
    }
    if (!(amount > 0)) return;

    const nextSeq = Number(row.glEventSeq ?? 0) + 1;
    const sourceId = nextGlEventSourceId(row.id, nextSeq);
    await this.glService.postSubcontractIssue(
      tenantId,
      {
        number: row.number,
        sourceId,
        amount,
      },
      manager,
    );
    row.glEventSeq = nextSeq;
    row.wipAmount = String(
      roundWipAmount(Number(row.wipAmount ?? 0) + amount),
    );
  }

  /** Reverse material WIP from LIFO cost layers (legacy fallback only). */
  private async postUnissueWipGl(
    tenantId: string,
    row: SubcontractOrderEntity,
    unissueEntries: Array<{
      line: SubcontractOrderLineEntity;
      quantity: number;
      issuedBefore: number;
    }>,
    manager: EntityManager,
  ): Promise<void> {
    if (unissueEntries.length === 0) return;

    const prices = await this.resolveLastPurchaseUnitPrices(
      tenantId,
      unissueEntries.map((entry) => entry.line.componentItemId),
      manager,
    );

    const parts: Array<{
      line: SubcontractOrderLineEntity;
      plan: ReturnType<typeof planIssuedWipReversal>;
    }> = [];
    let rawAmount = 0;
    for (const entry of unissueEntries) {
      const plan = planIssuedWipReversal({
        issuedQuantity: entry.issuedBefore,
        issuedWipAmount: Number(entry.line.issuedWipAmount ?? 0),
        issuedWipLayers: entry.line.issuedWipLayers,
        unissueQuantity: entry.quantity,
        fallbackUnitPrice: prices.get(entry.line.componentItemId) ?? 0,
      });
      parts.push({ line: entry.line, plan });
      rawAmount = roundWipAmount(rawAmount + plan.rawAmount);
    }

    const wipAmount = roundWipAmount(Number(row.wipAmount ?? 0));
    const amount = roundWipAmount(Math.min(rawAmount, wipAmount));
    const appliedAmounts = allocateWipReversalAmounts(
      parts.map((part) => part.plan.rawAmount),
      amount,
    );
    parts.forEach((part, index) => {
      // Consume zero-cost layers too; otherwise a later priced issue could
      // incorrectly reverse against a stale zero batch.
      const settled = settleIssuedWipReversal(
        part.plan,
        appliedAmounts[index] ?? 0,
      );
      part.line.issuedWipLayers = settled.layers;
      part.line.issuedWipAmount = String(settled.remainingSnapshotAmount);
    });
    if (!(amount > 0)) return;

    const nextSeq = Number(row.glEventSeq ?? 0) + 1;
    await this.glService.postSubcontractUnissue(
      tenantId,
      {
        number: row.number,
        sourceId: nextGlEventSourceId(row.id, nextSeq),
        amount,
      },
      manager,
    );
    row.glEventSeq = nextSeq;
    row.wipAmount = String(roundWipAmount(wipAmount - amount));
  }

  private async postCompleteWipGl(
    tenantId: string,
    row: SubcontractOrderEntity,
    input: {
      plannedQuantity: number;
      completedBefore: number;
      completeQty: number;
    },
    manager: EntityManager,
  ): Promise<number> {
    const release = releaseWipAmount({
      wipAmount: Number(row.wipAmount ?? 0),
      plannedQuantity: input.plannedQuantity,
      completedBefore: input.completedBefore,
      completeQty: input.completeQty,
    });
    if (!(release > 0)) return 0;

    const nextSeq = Number(row.glEventSeq ?? 0) + 1;
    const sourceId = nextGlEventSourceId(row.id, nextSeq);
    await this.glService.postSubcontractComplete(
      tenantId,
      {
        number: row.number,
        sourceId,
        amount: release,
      },
      manager,
    );
    row.glEventSeq = nextSeq;
    row.wipAmount = String(
      roundWipAmount(Math.max(0, Number(row.wipAmount ?? 0) - release)),
    );
    return release;
  }

  private async applyManufactureUnitCost(
    tenantId: string,
    itemId: string,
    completeQty: number,
    releaseAmount: number,
    manager: EntityManager,
  ): Promise<void> {
    if (!(completeQty > 0) || !(releaseAmount > 0)) return;
    const items = manager.getRepository(ItemEntity);
    const item = await findOneForUpdate(manager, items, { id: itemId, tenantId });
    if (!item) return;
    const levels = await manager.getRepository(StockLevelEntity).find({
      where: { tenantId, itemId },
      select: ['quantity'],
    });
    const onHandAfter = roundUnitCost(
      levels.reduce(
        (sum, row) => roundUnitCost(sum + Number(row.quantity)),
        0,
      ),
    );
    const priorQty = roundUnitCost(Math.max(0, onHandAfter - completeQty));
    item.unitCost = String(
      blendUnitCost({
        priorQty,
        priorUnitCost: Number(item.unitCost ?? 0),
        addQty: completeQty,
        addAmount: releaseAmount,
      }),
    );
    await items.save(item);
  }

  private async resolveLastPurchaseUnitPrices(
    tenantId: string,
    itemIds: string[],
    manager: EntityManager,
  ): Promise<Map<string, number>> {
    const unique = [
      ...new Set(itemIds.map((id) => String(id).trim()).filter(Boolean)),
    ];
    if (unique.length === 0) {
      return new Map();
    }
    const lines = await manager
      .getRepository(PurchaseOrderLineEntity)
      .createQueryBuilder('line')
      .innerJoin(
        PurchaseOrderEntity,
        'po',
        'po.id = line.purchaseOrderId AND po.tenantId = line.tenantId',
      )
      .select('line.itemId', 'itemId')
      .addSelect('line.unitPrice', 'unitPrice')
      .addSelect('po.createdAt', 'poCreatedAt')
      .where('line.tenantId = :tenantId', { tenantId })
      .andWhere('line.itemId IN (:...itemIds)', { itemIds: unique })
      .andWhere('po.status IN (:...firmStatuses)', {
        firmStatuses: WIP_MATERIAL_PO_STATUSES,
      })
      .getRawMany<{
        itemId: string;
        unitPrice: string | number;
        poCreatedAt: Date | string;
      }>();

    return pickLatestPurchaseUnitPrices(
      lines.map((row) => ({
        itemId: row.itemId,
        unitPrice: Number(row.unitPrice),
        poCreatedAt: row.poCreatedAt,
      })),
    );
  }

  private async explodeLeafRequirements(
    tenantId: string,
    finishedItemId: string,
    plannedQuantity: number,
    explosionMode: BomExplosionMode | null | undefined,
    manager: EntityManager,
  ): Promise<Array<{ itemId: string; quantity: number }>> {
    const mode = explosionMode ?? BomExplosionMode.LEAF;
    const graph = await this.bomService.loadActiveBomGraph(tenantId, manager);
    try {
      const leaves = explodeBomToLeaves(
        graph,
        finishedItemId,
        plannedQuantity,
        mode,
      );
      if (leaves.length === 0) {
        throw new BadRequestException('manufacturing.bom.explodeEmpty');
      }
      return leaves;
    } catch (error) {
      rethrowBomExplode(error);
      throw error;
    }
  }

  private normalizeNotes(value: string | null | undefined): string | null {
    if (value == null) return null;
    const trimmed = value.trim();
    if (!trimmed) return null;
    if (trimmed.length > 200) {
      throw new BadRequestException('manufacturing.subcontract.notesMax');
    }
    return trimmed;
  }

  private normalizeDueDate(value: string | null | undefined): string | null {
    if (value == null) return null;
    const trimmed = String(value).trim();
    if (!trimmed) return null;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
      throw new BadRequestException({
        message: 'manufacturing.subcontract.invalidDueDate',
        args: { field: 'dueDate' },
      });
    }
    return trimmed;
  }

  private async toDto(
    row: SubcontractOrderEntity,
    lines?: SubcontractOrderLineEntity[],
  ): Promise<SubcontractOrderDto> {
    const resolved =
      lines ??
      (await this.orderLines.find({
        where: { subcontractOrderId: row.id, tenantId: row.tenantId },
        order: { createdAt: 'ASC' },
      }));
    return {
      id: row.id,
      tenantId: row.tenantId,
      number: row.number,
      vendorId: row.vendorId,
      warehouseId: row.warehouseId,
      itemId: row.itemId,
      bomId: row.bomId,
      status: row.status,
      plannedQuantity: round4(Number(row.plannedQuantity)),
      completedQuantity: round4(Number(row.completedQuantity)),
      processingUnitPrice: round4(Number(row.processingUnitPrice)),
      wipAmount: round4(Number(row.wipAmount ?? 0)),
      purchaseOrderId: row.purchaseOrderId ?? null,
      notes: row.notes ?? null,
      dueDate: row.dueDate ?? null,
      lines: resolved.map(
        (line): SubcontractOrderLineDto => ({
          id: line.id,
          componentItemId: line.componentItemId,
          requiredQuantity: round4(Number(line.requiredQuantity)),
          issuedQuantity: round4(Number(line.issuedQuantity)),
          issuedWipAmount: round4(Number(line.issuedWipAmount ?? 0)),
        }),
      ),
    };
  }
}
