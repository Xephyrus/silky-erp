import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import { BomExplosionMode } from '@silky/common';
import type { SubcontractOrderDto, SubcontractOrderLineDto } from '@silky/contracts';
import {
  ItemEntity,
  PurchaseOrderEntity,
  PurchaseOrderLineEntity,
  StockLevelEntity,
  SubcontractOrderEntity,
  SubcontractOrderLineEntity,
} from '@silky/database';
import { findOneForUpdate } from '../../../common/entity-lock.js';
import { moneyProduct, round4 } from '../../finance/gl/gl-math.util.js';
import { GlService } from '../../finance/gl/gl.service.js';
import { blendUnitCost, roundUnitCost, unblendUnitCost } from '../../inventory/unit-cost.util.js';
import { BomService } from '../resources/bom.service.js';
import { BomExplodeError, explodeBomToLeaves } from '../resources/bom-explode.util.js';
import {
  addIssuedWipCostLayer,
  allocateWipReversalAmounts,
  issueLineAmount,
  nextGlEventSourceId,
  normalizeWipReleaseCostLayers,
  pickLatestPurchaseUnitPrices,
  planIssuedWipReversal,
  releaseWipAmount,
  roundWipAmount,
  settleIssuedWipReversal,
  sumWipReleaseCostLayerQuantities,
  WIP_MATERIAL_PO_STATUSES,
} from '../wo/wo-cost.util.js';

export function rethrowBomExplode(error: unknown): never {
  if (error instanceof BomExplodeError) {
    throw new BadRequestException(
      error.args ? { message: error.message, args: error.args } : error.message,
    );
  }
  throw error;
}

export function requirePositiveQty(value: unknown, field: string): number {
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
export class SubcontractOrderSupportService {
  constructor(
    private readonly bomService: BomService,
    private readonly glService: GlService,
    @InjectRepository(SubcontractOrderLineEntity)
    private readonly orderLines: Repository<SubcontractOrderLineEntity>,
  ) {}

  async postIssueWipGl(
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
          Math.max(0, Number(entry.line.issuedQuantity) - Number(entry.quantity)),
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
    row.wipAmount = String(roundWipAmount(Number(row.wipAmount ?? 0) + amount));
  }

  /** Reverse material WIP from LIFO cost layers (legacy fallback only). */
  async postUnissueWipGl(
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
      const settled = settleIssuedWipReversal(part.plan, appliedAmounts[index] ?? 0);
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

  async postCompleteWipGl(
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
    row.wipAmount = String(roundWipAmount(Math.max(0, Number(row.wipAmount ?? 0) - release)));
    return release;
  }

  async applyManufactureUnitCost(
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
      levels.reduce((sum, row) => roundUnitCost(sum + Number(row.quantity)), 0),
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

  /** Roll back moving-average unitCost after FG unreceive (stock already reversed). */
  async unblendManufactureUnitCost(
    tenantId: string,
    itemId: string,
    removeQty: number,
    removeAmount: number,
    manager: EntityManager,
  ): Promise<void> {
    if (!(removeQty > 0) || !Number.isFinite(removeAmount) || removeAmount < 0) {
      return;
    }
    const items = manager.getRepository(ItemEntity);
    const item = await findOneForUpdate(manager, items, { id: itemId, tenantId });
    if (!item) return;
    const levels = await manager.getRepository(StockLevelEntity).find({
      where: { tenantId, itemId },
      select: ['quantity'],
    });
    const onHandAfter = roundUnitCost(
      levels.reduce((sum, row) => roundUnitCost(sum + Number(row.quantity)), 0),
    );
    item.unitCost = String(
      unblendUnitCost({
        onHandAfter,
        removeQty,
        currentUnitCost: Number(item.unitCost ?? 0),
        removeAmount,
      }),
    );
    await items.save(item);
  }

  async resolveLastPurchaseUnitPrices(
    tenantId: string,
    itemIds: string[],
    manager: EntityManager,
  ): Promise<Map<string, number>> {
    const unique = [...new Set(itemIds.map((id) => String(id).trim()).filter(Boolean))];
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

  async explodeLeafRequirements(
    tenantId: string,
    finishedItemId: string,
    plannedQuantity: number,
    explosionMode: BomExplosionMode | null | undefined,
    manager: EntityManager,
  ): Promise<Array<{ itemId: string; quantity: number }>> {
    const mode = explosionMode ?? BomExplosionMode.LEAF;
    const graph = await this.bomService.loadActiveBomGraph(tenantId, manager);
    try {
      const leaves = explodeBomToLeaves(graph, finishedItemId, plannedQuantity, mode);
      if (leaves.length === 0) {
        throw new BadRequestException('manufacturing.bom.explodeEmpty');
      }
      return leaves;
    } catch (error) {
      rethrowBomExplode(error);
      throw error;
    }
  }

  normalizeNotes(value: string | null | undefined): string | null {
    if (value == null) return null;
    const trimmed = value.trim();
    if (!trimmed) return null;
    if (trimmed.length > 200) {
      throw new BadRequestException('manufacturing.subcontract.notesMax');
    }
    return trimmed;
  }

  normalizeDueDate(value: string | null | undefined): string | null {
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

  async toDto(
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
      completedCostAmount: round4(Number(row.completedCostAmount ?? 0)),
      completedCostQuantity: round4(
        sumWipReleaseCostLayerQuantities(normalizeWipReleaseCostLayers(row.completedCostLayers)),
      ),
      purchaseOrderId: row.purchaseOrderId ?? null,
      notes: row.notes ?? null,
      dueDate: row.dueDate ?? null,
      lines: resolved.map((line): SubcontractOrderLineDto => ({
        id: line.id,
        componentItemId: line.componentItemId,
        requiredQuantity: round4(Number(line.requiredQuantity)),
        issuedQuantity: round4(Number(line.issuedQuantity)),
        issuedWipAmount: round4(Number(line.issuedWipAmount ?? 0)),
      })),
    };
  }
}
