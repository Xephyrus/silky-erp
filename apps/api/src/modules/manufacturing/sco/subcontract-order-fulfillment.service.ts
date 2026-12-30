import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import {
  ApprovalDocumentType,
  QualityInspectionSourceType,
  SerialNumberSourceType,
  StockMovementType,
  SubcontractOrderStatus,
} from '@silky/common';
import type {
  ReceiveSubcontractOrderRequest,
  SubcontractOrderDto,
  UnreceiveSubcontractOrderRequest,
} from '@silky/contracts';
import { SubcontractOrderEntity, SubcontractOrderLineEntity } from '@silky/database';
import { findOneForUpdate } from '../../../common/entity-lock.js';
import { ApprovalWriterService } from '../../approval/approval-writer.service.js';
import { moneyProduct, round4 } from '../../finance/gl/gl-math.util.js';
import { GlService } from '../../finance/gl/gl.service.js';
import { InventoryService } from '../../inventory/inventory.service.js';
import { PurchaseService } from '../../purchase/purchase.service.js';
import { backflushIssueQuantity } from '../wo/backflush.util.js';
import { parseBooleanFlag } from '../wo/boolean-input.util.js';
import { expectedIssuedSerialCount } from '../wo/issued-serial-count.util.js';
import {
  addIssuedWipCostLayer,
  appendWipReleaseCostLayer,
  issueLineAmount,
  nextGlEventSourceId,
  planWipReleaseReversal,
  roundWipAmount,
} from '../wo/wo-cost.util.js';
import { requirePositiveQty, SubcontractOrderSupportService } from './subcontract-order-support.js';

@Injectable()
export class SubcontractOrderFulfillmentService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly support: SubcontractOrderSupportService,
    private readonly inventoryService: InventoryService,
    private readonly glService: GlService,
    private readonly purchaseService: PurchaseService,
    private readonly approvalWriter: ApprovalWriterService,
  ) {}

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
        await this.support.postIssueWipGl(tenantId, row, backflushEntries, manager);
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
        row.wipAmount = String(roundWipAmount(Number(row.wipAmount ?? 0) + fee));
      }

      const released = await this.support.postCompleteWipGl(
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
        await this.support.applyManufactureUnitCost(tenantId, row.itemId, qty, released, manager);
      }
      row.completedCostLayers = appendWipReleaseCostLayer({
        layers: row.completedCostLayers,
        quantity: qty,
        costAmount: released,
      });
      row.completedCostAmount = String(
        roundWipAmount(Number(row.completedCostAmount ?? 0) + released),
      );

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
      return this.support.toDto(saved, lines);
    });
  }

  /**
   * Reverse prior FG receive: void serials, reverse inbound, restore WIP + fee GL,
   * unblend unitCost, roll back linked PO received qty. Does not unissue components.
   */
  async unreceiveSubcontractOrder(
    tenantId: string,
    id: string,
    input: UnreceiveSubcontractOrderRequest,
  ): Promise<SubcontractOrderDto> {
    const qty = requirePositiveQty(input.quantity, 'quantity');

    return this.dataSource.transaction(async (manager) => {
      const orders = manager.getRepository(SubcontractOrderEntity);
      const linesRepo = manager.getRepository(SubcontractOrderLineEntity);
      const row = await findOneForUpdate(manager, orders, { id, tenantId });
      if (!row) {
        throw new NotFoundException('manufacturing.subcontract.notFound');
      }
      if (
        row.status !== SubcontractOrderStatus.IN_PROGRESS &&
        row.status !== SubcontractOrderStatus.COMPLETED
      ) {
        throw new BadRequestException({
          message: 'manufacturing.subcontract.cannotUnreceiveStatus',
          args: { status: row.status },
        });
      }

      const completed = Number(row.completedQuantity);
      if (qty > completed + 1e-9) {
        throw new BadRequestException({
          message: 'manufacturing.subcontract.unreceiveExceedsCompleted',
          args: { qty, completed },
        });
      }

      await this.inventoryService.assertNoPendingQualityForSource(
        tenantId,
        QualityInspectionSourceType.SUBCONTRACT_ORDER,
        row.id,
        manager,
      );

      const completedCost = Number(row.completedCostAmount ?? 0);
      const costPlan = planWipReleaseReversal({
        layers: row.completedCostLayers,
        quantity: qty,
      });
      if (costPlan.uncoveredQuantity > 1e-9) {
        throw new BadRequestException('manufacturing.subcontract.unreceiveRequiresCostSnapshot');
      }
      const releasePortion = costPlan.removeAmount;

      await this.inventoryService.voidSerialInbound(tenantId, {
        itemId: row.itemId,
        warehouseId: row.warehouseId,
        quantity: qty,
        serialNumbers: input.serialNumbers,
        sourceType: SerialNumberSourceType.SUBCONTRACT_ORDER,
        sourceId: row.id,
        manager,
      });

      await this.inventoryService.reversePriorInbound({
        tenantId,
        itemId: row.itemId,
        warehouseId: row.warehouseId,
        quantity: qty,
        inboundReferenceType: 'subcontract_order',
        reverseReferenceType: 'subcontract_order_unreceive',
        referenceId: row.id,
        reason: `SCO unreceive ${row.number}`,
        manager,
      });

      if (releasePortion > 0) {
        const nextSeq = Number(row.glEventSeq ?? 0) + 1;
        await this.glService.postSubcontractUnreceive(
          tenantId,
          {
            number: row.number,
            sourceId: nextGlEventSourceId(row.id, nextSeq),
            amount: releasePortion,
          },
          manager,
        );
        row.glEventSeq = nextSeq;
        row.wipAmount = String(roundWipAmount(Number(row.wipAmount ?? 0) + releasePortion));
        await this.support.unblendManufactureUnitCost(
          tenantId,
          row.itemId,
          qty,
          releasePortion,
          manager,
        );
      }

      const fee = moneyProduct(qty, Number(row.processingUnitPrice));
      if (fee > 0) {
        const nextSeq = Number(row.glEventSeq ?? 0) + 1;
        await this.glService.postSubcontractFeeReverse(
          tenantId,
          {
            number: row.number,
            sourceId: nextGlEventSourceId(row.id, nextSeq),
            amount: fee,
          },
          manager,
        );
        row.glEventSeq = nextSeq;
        row.wipAmount = String(
          roundWipAmount(Math.max(0, Number(row.wipAmount ?? 0) - fee)),
        );
      }

      if (row.purchaseOrderId) {
        await this.purchaseService.markUnreceivedFromSubcontract(
          tenantId,
          row.purchaseOrderId,
          qty,
          manager,
        );
      }

      const completedAfter = round4(completed - qty);
      const planned = Number(row.plannedQuantity);
      row.completedQuantity = String(completedAfter);
      row.completedCostLayers =
        costPlan.nextLayers.length > 0 ? costPlan.nextLayers : null;
      row.completedCostAmount = String(
        roundWipAmount(Math.max(0, completedCost - releasePortion)),
      );
      row.status =
        completedAfter + 1e-9 >= planned
          ? SubcontractOrderStatus.COMPLETED
          : SubcontractOrderStatus.IN_PROGRESS;

      const lines = await linesRepo.find({
        where: { subcontractOrderId: row.id, tenantId },
      });
      const saved = await orders.save(row);
      return this.support.toDto(saved, lines);
    });
  }

  async cancelSubcontractOrder(tenantId: string, id: string): Promise<SubcontractOrderDto> {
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
        throw new BadRequestException('manufacturing.subcontract.cannotCancelAfterReceive');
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
        const expectedSerials = await expectedIssuedSerialCount(tenantId, issuedByItem, manager);
        // Same pattern as WO cancel / SO unship: restore SN then reverse stock.
        const restored = await this.inventoryService.restoreAllSerialsForOutboundSource(tenantId, {
          warehouseId: row.warehouseId,
          sourceType: SerialNumberSourceType.SUBCONTRACT_ORDER,
          sourceId: row.id,
          manager,
        });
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
      return this.support.toDto(saved, lines);
    });
  }

  /**
   * Capitalize issued materials and snapshot line `issuedWipAmount`
   * at the firm PO price used for this issue.
   */
}
