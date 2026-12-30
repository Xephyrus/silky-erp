import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, Repository } from 'typeorm';
import {
  ApprovalDocumentType,
  QualityInspectionSourceType,
  SerialNumberSourceType,
  StockMovementType,
  WorkOrderOperationStatus,
  WorkOrderStatus,
} from '@silky/common';
import type {
  CompleteWorkOrderOperationRequest,
  CompleteWorkOrderRequest,
  ScrapWorkOrderRequest,
  UncompleteWorkOrderRequest,
  UnscrapWorkOrderRequest,
  WorkOrderDto,
} from '@silky/contracts';
import {
  EmployeeEntity,
  ItemEntity,
  StockLevelEntity,
  WorkOrderEntity,
  WorkOrderLineEntity,
  WorkOrderOperationEntity,
} from '@silky/database';
import { businessTodayIsoDate } from '../../../common/business-date.js';
import { findOneForUpdate } from '../../../common/entity-lock.js';
import { ApprovalWriterService } from '../../approval/approval-writer.service.js';
import { GlService } from '../../finance/gl/gl.service.js';
import { InventoryService } from '../../inventory/inventory.service.js';
import { blendUnitCost, roundUnitCost, unblendUnitCost } from '../../inventory/unit-cost.util.js';
import { backflushIssueQuantity } from './backflush.util.js';
import { parseBooleanFlag } from './boolean-input.util.js';
import { expectedIssuedSerialCount } from './issued-serial-count.util.js';
import {
  countPendingOperations,
  laborCostAmount,
  plannedOperationMinutes,
} from '../resources/routing-time.util.js';
import {
  appendWipReleaseCostLayer,
  nextGlEventSourceId,
  planWipReleaseReversal,
  releaseWipAmount,
  roundWipAmount,
} from './wo-cost.util.js';
import { requirePositiveQty, round4, WorkOrderSupportService } from './work-order-support.js';

@Injectable()
export class WorkOrderFulfillmentService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly inventoryService: InventoryService,
    private readonly approvalWriter: ApprovalWriterService,
    private readonly glService: GlService,
    private readonly support: WorkOrderSupportService,
    @InjectRepository(WorkOrderEntity)
    private readonly workOrders: Repository<WorkOrderEntity>,
    @InjectRepository(EmployeeEntity)
    private readonly employees: Repository<EmployeeEntity>,
  ) {}

  /**
   * Mark a snapshot routing step DONE (posts labor at actual minutes).
   * FG complete requires all ops DONE. Optional employeeId feeds payroll hours.
   */
  async completeWorkOrderOperation(
    tenantId: string,
    workOrderId: string,
    operationId: string,
    input: CompleteWorkOrderOperationRequest = {},
  ): Promise<WorkOrderDto> {
    return this.dataSource.transaction(async (manager) => {
      const workOrders = manager.getRepository(WorkOrderEntity);
      const workOrderOps = manager.getRepository(WorkOrderOperationEntity);
      const row = await findOneForUpdate(manager, workOrders, {
        id: workOrderId,
        tenantId,
      });
      if (!row) {
        throw new NotFoundException('manufacturing.workOrder.notFound');
      }
      if (row.status !== WorkOrderStatus.RELEASED && row.status !== WorkOrderStatus.IN_PROGRESS) {
        throw new BadRequestException({
          message: 'manufacturing.workOrder.cannotCompleteOpStatus',
          args: { status: row.status },
        });
      }
      const op = await findOneForUpdate(manager, workOrderOps, {
        id: operationId,
        tenantId,
        workOrderId: row.id,
      });
      if (!op) {
        throw new NotFoundException('manufacturing.workOrder.operationNotFound');
      }
      if (op.status === WorkOrderOperationStatus.DONE) {
        return this.support.toWorkOrderDto(
          row,
          manager.getRepository(WorkOrderLineEntity),
          undefined,
          manager.getRepository(WorkOrderOperationEntity),
        );
      }

      const plannedMinutes = plannedOperationMinutes({
        setupMinutes: Number(op.setupMinutes),
        runMinutesPerUnit: Number(op.runMinutesPerUnit),
        plannedQuantity: Number(row.plannedQuantity),
      });
      let actualMinutes = plannedMinutes;
      if (input.actualMinutes !== undefined && input.actualMinutes !== null) {
        const raw = Number(input.actualMinutes);
        if (!Number.isFinite(raw) || raw < 0) {
          throw new BadRequestException({
            message: 'manufacturing.workCenter.rateNonNegative',
            args: { field: 'actualMinutes' },
          });
        }
        actualMinutes = round4(raw);
      }
      let employeeId: string | null = null;
      if (input.employeeId != null && String(input.employeeId).trim()) {
        employeeId = String(input.employeeId).trim();
        const emp = await this.employees.findOne({
          where: { id: employeeId, tenantId },
        });
        if (!emp) {
          throw new NotFoundException('hr.employee.notFound');
        }
      }

      op.status = WorkOrderOperationStatus.DONE;
      op.actualMinutes = String(actualMinutes);
      op.employeeId = employeeId;
      op.completedAt = businessTodayIsoDate();
      await workOrderOps.save(op);

      const laborAmount = laborCostAmount({
        plannedMinutes: actualMinutes,
        laborRatePerHour: Number(op.laborRatePerHour ?? 0),
      });
      if (laborAmount > 0) {
        const nextSeq = Number(row.glEventSeq ?? 0) + 1;
        const sourceId = nextGlEventSourceId(row.id, nextSeq);
        await this.glService.postWorkOrderLabor(
          tenantId,
          {
            workOrderId: row.id,
            number: row.number,
            sourceId,
            amount: laborAmount,
            operationName: op.name,
          },
          manager,
        );
        row.glEventSeq = nextSeq;
        row.wipAmount = String(roundWipAmount(Number(row.wipAmount ?? 0) + laborAmount));
      }

      if (row.status === WorkOrderStatus.RELEASED) {
        row.status = WorkOrderStatus.IN_PROGRESS;
      }
      await workOrders.save(row);
      return this.support.toWorkOrderDto(
        row,
        manager.getRepository(WorkOrderLineEntity),
        undefined,
        manager.getRepository(WorkOrderOperationEntity),
      );
    });
  }

  /**
   * Reverse a DONE routing step: clear report fields and reverse labor WIP.
   * Allowed only before FG complete/scrap.
   */
  async uncompleteWorkOrderOperation(
    tenantId: string,
    workOrderId: string,
    operationId: string,
  ): Promise<WorkOrderDto> {
    return this.dataSource.transaction(async (manager) => {
      const workOrders = manager.getRepository(WorkOrderEntity);
      const workOrderOps = manager.getRepository(WorkOrderOperationEntity);
      const workOrderLines = manager.getRepository(WorkOrderLineEntity);
      const row = await findOneForUpdate(manager, workOrders, {
        id: workOrderId,
        tenantId,
      });
      if (!row) {
        throw new NotFoundException('manufacturing.workOrder.notFound');
      }
      if (row.status !== WorkOrderStatus.RELEASED && row.status !== WorkOrderStatus.IN_PROGRESS) {
        throw new BadRequestException({
          message: 'manufacturing.workOrder.cannotUncompleteOpStatus',
          args: { status: row.status },
        });
      }
      if (Number(row.completedQuantity) > 1e-9 || Number(row.scrapedQuantity ?? 0) > 1e-9) {
        throw new BadRequestException('manufacturing.workOrder.cannotUncompleteOpAfterComplete');
      }

      const op = await findOneForUpdate(manager, workOrderOps, {
        id: operationId,
        tenantId,
        workOrderId: row.id,
      });
      if (!op) {
        throw new NotFoundException('manufacturing.workOrder.operationNotFound');
      }
      if (op.status !== WorkOrderOperationStatus.DONE) {
        return this.support.toWorkOrderDto(row, workOrderLines, undefined, workOrderOps);
      }

      const laborAmount = laborCostAmount({
        plannedMinutes: Number(op.actualMinutes ?? 0),
        laborRatePerHour: Number(op.laborRatePerHour ?? 0),
      });
      const wipAmount = roundWipAmount(Number(row.wipAmount ?? 0));
      const reverseAmount = roundWipAmount(Math.min(laborAmount, Math.max(0, wipAmount)));
      if (reverseAmount > 0) {
        const nextSeq = Number(row.glEventSeq ?? 0) + 1;
        await this.glService.postWorkOrderLaborReverse(
          tenantId,
          {
            workOrderId: row.id,
            number: row.number,
            sourceId: nextGlEventSourceId(row.id, nextSeq),
            amount: reverseAmount,
            operationName: op.name,
          },
          manager,
        );
        row.glEventSeq = nextSeq;
        row.wipAmount = String(roundWipAmount(wipAmount - reverseAmount));
      }

      op.status = WorkOrderOperationStatus.PENDING;
      op.actualMinutes = null;
      op.employeeId = null;
      op.completedAt = null;
      await workOrderOps.save(op);

      const lines = await workOrderLines.find({
        where: { workOrderId: row.id, tenantId },
        select: ['issuedQuantity'],
      });
      const anyIssued = lines.some((line) => Number(line.issuedQuantity) > 1e-9);
      const remainingOps = await workOrderOps.find({
        where: { workOrderId: row.id, tenantId },
        select: ['id', 'status'],
      });
      const anyDoneOp = remainingOps.some(
        (entry) => entry.id !== op.id && entry.status === WorkOrderOperationStatus.DONE,
      );
      row.status =
        !anyIssued && !anyDoneOp ? WorkOrderStatus.RELEASED : WorkOrderStatus.IN_PROGRESS;
      await workOrders.save(row);
      return this.support.toWorkOrderDto(row, workOrderLines, undefined, workOrderOps);
    });
  }

  async completeWorkOrder(
    tenantId: string,
    workOrderId: string,
    input: CompleteWorkOrderRequest,
    idempotencyKey?: string,
  ): Promise<WorkOrderDto> {
    const qty = requirePositiveQty(input.quantity, 'quantity');
    const backflush = parseBooleanFlag(input.backflush, 'backflush');

    return this.dataSource.transaction(async (manager) => {
      const workOrders = manager.getRepository(WorkOrderEntity);
      const workOrderLines = manager.getRepository(WorkOrderLineEntity);
      const workOrderOps = manager.getRepository(WorkOrderOperationEntity);
      const row = await findOneForUpdate(manager, workOrders, {
        id: workOrderId,
        tenantId,
      });
      if (!row) {
        throw new NotFoundException('manufacturing.workOrder.notFound');
      }
      const requestKey = this.support.normalizeIdempotencyKey(idempotencyKey);
      if (
        requestKey &&
        (await this.support.hasActionRequest(manager, tenantId, row.id, 'complete', requestKey))
      ) {
        return this.support.toWorkOrderDto(row, workOrderLines, undefined, workOrderOps);
      }
      if (row.status !== WorkOrderStatus.RELEASED && row.status !== WorkOrderStatus.IN_PROGRESS) {
        throw new BadRequestException({
          message: 'manufacturing.workOrder.cannotCompleteStatus',
          args: { status: row.status },
        });
      }

      const planned = Number(row.plannedQuantity);
      const completed = Number(row.completedQuantity);
      const scraped = Number(row.scrapedQuantity ?? 0);
      const remaining = round4(planned - completed - scraped);
      if (qty > remaining + 1e-9) {
        throw new BadRequestException({
          message: 'manufacturing.workOrder.completeExceedsPlanned',
          args: { qty, remaining },
        });
      }

      const completedAfter = round4(completed + qty);
      const accountedAfter = round4(completedAfter + scraped);
      const lines = await workOrderLines.find({
        where: { workOrderId: row.id, tenantId },
      });
      const ops = await workOrderOps.find({
        where: { workOrderId: row.id, tenantId },
        select: ['status'],
      });
      const pendingOps = countPendingOperations(ops);
      if (pendingOps > 0) {
        throw new BadRequestException({
          message: 'manufacturing.workOrder.operationsPending',
          args: { pending: pendingOps },
        });
      }

      if (backflush) {
        const backflushEntries: Array<{
          line: WorkOrderLineEntity;
          quantity: number;
        }> = [];
        for (const line of lines) {
          const required = Number(line.requiredQuantity);
          const issued = Number(line.issuedQuantity);
          const shortfall = backflushIssueQuantity({
            requiredQuantity: required,
            issuedQuantity: issued,
            plannedQuantity: planned,
            accountedAfter,
          });
          if (shortfall <= 0) continue;
          await this.support.consumeLineReservation(tenantId, row, line, shortfall, manager);
          // Backflush has no serial codes; serialTracked components reject here.
          await this.inventoryService.consumeSerialOutbound(tenantId, {
            itemId: line.componentItemId,
            warehouseId: row.warehouseId,
            quantity: shortfall,
            sourceType: SerialNumberSourceType.WORK_ORDER,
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
            referenceType: 'work_order',
            referenceId: row.id,
            reason: `WO backflush ${row.number}`,
            manager,
          });
          line.issuedQuantity = String(round4(issued + shortfall));
          backflushEntries.push({ line, quantity: shortfall });
        }
        await this.support.postIssueWipGl(tenantId, row, backflushEntries, manager);
        await workOrderLines.save(lines);
      } else {
        for (const line of lines) {
          const required = Number(line.requiredQuantity);
          const issued = Number(line.issuedQuantity);
          const needed = round4((required * accountedAfter) / planned);
          if (issued + 1e-9 < needed) {
            throw new BadRequestException({
              message: 'manufacturing.workOrder.insufficientIssued',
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
        referenceType: 'work_order',
        referenceId: row.id,
        reason: `WO complete ${row.number}`,
        serialNumbers: input.serialNumbers,
        manager,
      });
      await this.inventoryService.holdQualityAfterInbound(tenantId, {
        warehouseId: row.warehouseId,
        itemId: row.itemId,
        quantity: qty,
        sourceType: QualityInspectionSourceType.WORK_ORDER,
        sourceId: row.id,
        serialNumbers: input.serialNumbers,
        manager,
      });

      const released = await this.postCompleteWipGl(
        tenantId,
        row,
        {
          plannedQuantity: planned,
          accountedBefore: round4(completed + scraped),
          completeQty: qty,
        },
        manager,
      );
      if (released > 0) {
        await this.applyManufactureUnitCost(tenantId, row.itemId, qty, released, manager);
      }
      row.completedCostLayers = appendWipReleaseCostLayer({
        layers: row.completedCostLayers,
        quantity: qty,
        costAmount: released,
      });
      row.completedCostAmount = String(
        roundWipAmount(Number(row.completedCostAmount ?? 0) + released),
      );

      row.completedQuantity = String(completedAfter);
      row.status =
        accountedAfter + 1e-9 >= planned ? WorkOrderStatus.COMPLETED : WorkOrderStatus.IN_PROGRESS;
      // Drop leftover kit locks so COMPLETED WOs cannot pin ATP forever
      // (unlockKit only allows RELEASED/IN_PROGRESS).
      if (row.status === WorkOrderStatus.COMPLETED) {
        await this.support.releaseAllLineReservations(tenantId, row, lines, manager);
        row.kitLocked = false;
      }
      await workOrderLines.save(lines);
      const saved = await workOrders.save(row);
      if (requestKey) {
        await this.support.recordActionRequest(manager, tenantId, saved.id, 'complete', requestKey);
      }
      return this.support.toWorkOrderDto(
        saved,
        workOrderLines,
        lines,
        manager.getRepository(WorkOrderOperationEntity),
      );
    });
  }

  /**
   * Reverse prior FG complete: void serials, reverse inbound stock, restore WIP
   * (Dr 1403/Cr 1405), unblend unitCost. Does not unissue components.
   */
  async uncompleteWorkOrder(
    tenantId: string,
    workOrderId: string,
    input: UncompleteWorkOrderRequest,
  ): Promise<WorkOrderDto> {
    const qty = requirePositiveQty(input.quantity, 'quantity');

    return this.dataSource.transaction(async (manager) => {
      const workOrders = manager.getRepository(WorkOrderEntity);
      const workOrderLines = manager.getRepository(WorkOrderLineEntity);
      const workOrderOps = manager.getRepository(WorkOrderOperationEntity);
      const row = await findOneForUpdate(manager, workOrders, {
        id: workOrderId,
        tenantId,
      });
      if (!row) {
        throw new NotFoundException('manufacturing.workOrder.notFound');
      }
      if (
        row.status !== WorkOrderStatus.IN_PROGRESS &&
        row.status !== WorkOrderStatus.COMPLETED
      ) {
        throw new BadRequestException({
          message: 'manufacturing.workOrder.cannotUncompleteStatus',
          args: { status: row.status },
        });
      }

      const completed = Number(row.completedQuantity);
      if (qty > completed + 1e-9) {
        throw new BadRequestException({
          message: 'manufacturing.workOrder.uncompleteExceedsCompleted',
          args: { qty, completed },
        });
      }

      await this.inventoryService.assertNoPendingQualityForSource(
        tenantId,
        QualityInspectionSourceType.WORK_ORDER,
        row.id,
        manager,
      );

      const completedCost = Number(row.completedCostAmount ?? 0);
      const costPlan = planWipReleaseReversal({
        layers: row.completedCostLayers,
        quantity: qty,
      });
      // Only quantity backed by actual post-migration completion layers can be
      // reversed. Legacy completions (and legacy quantity mixed with newer
      // completions) must not be valued by averaging newer costs.
      if (costPlan.uncoveredQuantity > 1e-9) {
        throw new BadRequestException('manufacturing.workOrder.uncompleteRequiresCostSnapshot');
      }
      const releasePortion = costPlan.removeAmount;

      await this.inventoryService.voidSerialInbound(tenantId, {
        itemId: row.itemId,
        warehouseId: row.warehouseId,
        quantity: qty,
        serialNumbers: input.serialNumbers,
        sourceType: SerialNumberSourceType.WORK_ORDER,
        sourceId: row.id,
        manager,
      });

      await this.inventoryService.reversePriorInbound({
        tenantId,
        itemId: row.itemId,
        warehouseId: row.warehouseId,
        quantity: qty,
        inboundReferenceType: 'work_order',
        reverseReferenceType: 'work_order_uncomplete',
        referenceId: row.id,
        reason: `WO uncomplete ${row.number}`,
        manager,
      });

      if (releasePortion > 0) {
        const nextSeq = Number(row.glEventSeq ?? 0) + 1;
        await this.glService.postWorkOrderUncomplete(
          tenantId,
          {
            workOrderId: row.id,
            number: row.number,
            sourceId: nextGlEventSourceId(row.id, nextSeq),
            amount: releasePortion,
          },
          manager,
        );
        row.glEventSeq = nextSeq;
        row.wipAmount = String(
          roundWipAmount(Number(row.wipAmount ?? 0) + releasePortion),
        );
        await this.unblendManufactureUnitCost(
          tenantId,
          row.itemId,
          qty,
          releasePortion,
          manager,
        );
      }

      const completedAfter = round4(completed - qty);
      const scraped = Number(row.scrapedQuantity ?? 0);
      const planned = Number(row.plannedQuantity);
      row.completedQuantity = String(completedAfter);
      row.completedCostLayers =
        costPlan.nextLayers.length > 0 ? costPlan.nextLayers : null;
      row.completedCostAmount = String(
        roundWipAmount(Math.max(0, completedCost - releasePortion)),
      );
      const remaining = round4(planned - completedAfter - scraped);
      row.status =
        remaining > 1e-9 ? WorkOrderStatus.IN_PROGRESS : WorkOrderStatus.COMPLETED;

      const saved = await workOrders.save(row);
      return this.support.toWorkOrderDto(saved, workOrderLines, undefined, workOrderOps);
    });
  }

  /**
   * Scrap planned FG qty: ensure component issue coverage (optional backflush),
   * write off proportional WIP to expense (no FG inbound).
   */
  async scrapWorkOrder(
    tenantId: string,
    workOrderId: string,
    input: ScrapWorkOrderRequest,
    idempotencyKey?: string,
  ): Promise<WorkOrderDto> {
    const qty = requirePositiveQty(input.quantity, 'quantity');
    const backflush = parseBooleanFlag(input.backflush, 'backflush');

    return this.dataSource.transaction(async (manager) => {
      const workOrders = manager.getRepository(WorkOrderEntity);
      const workOrderLines = manager.getRepository(WorkOrderLineEntity);
      const row = await findOneForUpdate(manager, workOrders, {
        id: workOrderId,
        tenantId,
      });
      if (!row) {
        throw new NotFoundException('manufacturing.workOrder.notFound');
      }
      const requestKey = this.support.normalizeIdempotencyKey(idempotencyKey);
      if (
        requestKey &&
        (await this.support.hasActionRequest(manager, tenantId, row.id, 'scrap', requestKey))
      ) {
        return this.support.toWorkOrderDto(row, workOrderLines);
      }
      if (row.status !== WorkOrderStatus.RELEASED && row.status !== WorkOrderStatus.IN_PROGRESS) {
        throw new BadRequestException({
          message: 'manufacturing.workOrder.cannotScrapStatus',
          args: { status: row.status },
        });
      }

      const planned = Number(row.plannedQuantity);
      const completed = Number(row.completedQuantity);
      const scraped = Number(row.scrapedQuantity ?? 0);
      const remaining = round4(planned - completed - scraped);
      if (qty > remaining + 1e-9) {
        throw new BadRequestException({
          message: 'manufacturing.workOrder.scrapExceedsRemaining',
          args: { qty, remaining },
        });
      }

      const scrapedAfter = round4(scraped + qty);
      const accountedAfter = round4(completed + scrapedAfter);
      const lines = await workOrderLines.find({
        where: { workOrderId: row.id, tenantId },
      });

      if (backflush) {
        const backflushEntries: Array<{
          line: WorkOrderLineEntity;
          quantity: number;
        }> = [];
        for (const line of lines) {
          const required = Number(line.requiredQuantity);
          const issued = Number(line.issuedQuantity);
          const shortfall = backflushIssueQuantity({
            requiredQuantity: required,
            issuedQuantity: issued,
            plannedQuantity: planned,
            accountedAfter,
          });
          if (shortfall <= 0) continue;
          await this.support.consumeLineReservation(tenantId, row, line, shortfall, manager);
          // Backflush has no serial codes; serialTracked components reject here.
          await this.inventoryService.consumeSerialOutbound(tenantId, {
            itemId: line.componentItemId,
            warehouseId: row.warehouseId,
            quantity: shortfall,
            sourceType: SerialNumberSourceType.WORK_ORDER,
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
            referenceType: 'work_order',
            referenceId: row.id,
            reason: `WO scrap backflush ${row.number}`,
            manager,
          });
          line.issuedQuantity = String(round4(issued + shortfall));
          backflushEntries.push({ line, quantity: shortfall });
        }
        await this.support.postIssueWipGl(tenantId, row, backflushEntries, manager);
        await workOrderLines.save(lines);
      } else {
        for (const line of lines) {
          const required = Number(line.requiredQuantity);
          const issued = Number(line.issuedQuantity);
          const needed = round4((required * accountedAfter) / planned);
          if (issued + 1e-9 < needed) {
            throw new BadRequestException({
              message: 'manufacturing.workOrder.insufficientIssued',
              args: {
                componentItemId: line.componentItemId,
                needed,
                issued,
              },
            });
          }
        }
      }

      const released = await this.postScrapWipGl(
        tenantId,
        row,
        {
          plannedQuantity: planned,
          accountedBefore: round4(completed + scraped),
          scrapQty: qty,
        },
        manager,
      );
      row.scrapedCostLayers = appendWipReleaseCostLayer({
        layers: row.scrapedCostLayers,
        quantity: qty,
        costAmount: released,
      });
      row.scrapedCostAmount = String(
        roundWipAmount(Number(row.scrapedCostAmount ?? 0) + released),
      );

      row.scrapedQuantity = String(scrapedAfter);
      if (input.notes !== undefined) {
        row.notes = this.support.normalizeNotes(input.notes);
      }
      row.status =
        accountedAfter + 1e-9 >= planned ? WorkOrderStatus.COMPLETED : WorkOrderStatus.IN_PROGRESS;
      if (row.status === WorkOrderStatus.COMPLETED) {
        await this.support.releaseAllLineReservations(tenantId, row, lines, manager);
        row.kitLocked = false;
      }
      await workOrderLines.save(lines);
      const saved = await workOrders.save(row);
      if (requestKey) {
        await this.support.recordActionRequest(manager, tenantId, saved.id, 'scrap', requestKey);
      }
      return this.support.toWorkOrderDto(
        saved,
        workOrderLines,
        lines,
        manager.getRepository(WorkOrderOperationEntity),
      );
    });
  }

  /**
   * Reverse prior scrap WIP write-off: restore WIP (Dr 1403/Cr 6401).
   * Does not unissue components or touch FG stock.
   */
  async unscrapWorkOrder(
    tenantId: string,
    workOrderId: string,
    input: UnscrapWorkOrderRequest,
  ): Promise<WorkOrderDto> {
    const qty = requirePositiveQty(input.quantity, 'quantity');

    return this.dataSource.transaction(async (manager) => {
      const workOrders = manager.getRepository(WorkOrderEntity);
      const workOrderLines = manager.getRepository(WorkOrderLineEntity);
      const workOrderOps = manager.getRepository(WorkOrderOperationEntity);
      const row = await findOneForUpdate(manager, workOrders, {
        id: workOrderId,
        tenantId,
      });
      if (!row) {
        throw new NotFoundException('manufacturing.workOrder.notFound');
      }
      if (
        row.status !== WorkOrderStatus.IN_PROGRESS &&
        row.status !== WorkOrderStatus.COMPLETED
      ) {
        throw new BadRequestException({
          message: 'manufacturing.workOrder.cannotUnscrapStatus',
          args: { status: row.status },
        });
      }

      const scraped = Number(row.scrapedQuantity ?? 0);
      if (qty > scraped + 1e-9) {
        throw new BadRequestException({
          message: 'manufacturing.workOrder.unscrapExceedsScraped',
          args: { qty, scraped },
        });
      }

      const scrapedCost = Number(row.scrapedCostAmount ?? 0);
      const costPlan = planWipReleaseReversal({
        layers: row.scrapedCostLayers,
        quantity: qty,
      });
      if (costPlan.uncoveredQuantity > 1e-9) {
        throw new BadRequestException('manufacturing.workOrder.unscrapRequiresCostSnapshot');
      }

      const releasePortion = costPlan.removeAmount;
      if (releasePortion > 0) {
        const nextSeq = Number(row.glEventSeq ?? 0) + 1;
        await this.glService.postWorkOrderScrapReverse(
          tenantId,
          {
            workOrderId: row.id,
            number: row.number,
            sourceId: nextGlEventSourceId(row.id, nextSeq),
            amount: releasePortion,
          },
          manager,
        );
        row.glEventSeq = nextSeq;
        row.wipAmount = String(
          roundWipAmount(Number(row.wipAmount ?? 0) + releasePortion),
        );
      }

      const scrapedAfter = round4(scraped - qty);
      const completed = Number(row.completedQuantity);
      const planned = Number(row.plannedQuantity);
      row.scrapedQuantity = String(scrapedAfter);
      row.scrapedCostLayers =
        costPlan.nextLayers.length > 0 ? costPlan.nextLayers : null;
      row.scrapedCostAmount = String(
        roundWipAmount(Math.max(0, scrapedCost - releasePortion)),
      );
      const remaining = round4(planned - completed - scrapedAfter);
      row.status =
        remaining > 1e-9 ? WorkOrderStatus.IN_PROGRESS : WorkOrderStatus.COMPLETED;

      const saved = await workOrders.save(row);
      return this.support.toWorkOrderDto(saved, workOrderLines, undefined, workOrderOps);
    });
  }

  async cancelWorkOrder(tenantId: string, workOrderId: string): Promise<WorkOrderDto> {
    return this.dataSource.transaction(async (manager) => {
      const workOrders = manager.getRepository(WorkOrderEntity);
      const workOrderLines = manager.getRepository(WorkOrderLineEntity);
      const row = await findOneForUpdate(manager, workOrders, {
        id: workOrderId,
        tenantId,
      });
      if (!row) {
        throw new NotFoundException('manufacturing.workOrder.notFound');
      }
      if (
        row.status !== WorkOrderStatus.DRAFT &&
        row.status !== WorkOrderStatus.PENDING_APPROVAL &&
        row.status !== WorkOrderStatus.RELEASED &&
        row.status !== WorkOrderStatus.IN_PROGRESS
      ) {
        throw new BadRequestException({
          message: 'manufacturing.workOrder.cannotCancelStatus',
          args: { status: row.status },
        });
      }
      if (Number(row.completedQuantity) > 0 || Number(row.scrapedQuantity ?? 0) > 0) {
        throw new BadRequestException('manufacturing.workOrder.cannotCancelCompleted');
      }
      const lines = await workOrderLines.find({
        where: { workOrderId: row.id, tenantId },
      });
      if (row.status === WorkOrderStatus.PENDING_APPROVAL) {
        await this.approvalWriter.cancelPendingForDocument(
          tenantId,
          ApprovalDocumentType.WORK_ORDER,
          row.id,
          manager,
        );
      }
      await this.support.releaseAllLineReservations(tenantId, row, lines, manager);
      row.kitLocked = false;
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
        // Same pattern as SO unship: restore CONSUMED → AVAILABLE before stock reverse.
        const restored = await this.inventoryService.restoreAllSerialsForOutboundSource(tenantId, {
          warehouseId: row.warehouseId,
          sourceType: SerialNumberSourceType.WORK_ORDER,
          sourceId: row.id,
          manager,
        });
        // Pre-upgrade issues have no outbound serial records. A shortfall can
        // therefore be legacy data and must not block cancellation; only
        // restoring more serials than were issued indicates corruption.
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
          outboundReferenceType: 'work_order',
          reverseReferenceType: 'work_order_cancel',
          referenceId: row.id,
          reason: `WO cancel ${row.number}`,
          manager,
        });
        line.issuedQuantity = '0';
        line.issuedWipAmount = '0';
        line.issuedWipLayers = null;
      }
      await workOrderLines.save(lines);

      const ops = await manager.getRepository(WorkOrderOperationEntity).find({
        where: { workOrderId: row.id, tenantId },
      });
      const laborWip = roundWipAmount(
        ops
          .filter((op) => op.status === WorkOrderOperationStatus.DONE)
          .reduce(
            (sum, op) =>
              sum +
              laborCostAmount({
                plannedMinutes: Number(op.actualMinutes ?? 0),
                laborRatePerHour: Number(op.laborRatePerHour ?? 0),
              }),
            0,
          ),
      );
      const wipAmount = roundWipAmount(Number(row.wipAmount ?? 0));
      const laborAmount = roundWipAmount(Math.min(laborWip, wipAmount));
      const materialAmount = roundWipAmount(wipAmount - laborAmount);
      if (wipAmount > 0) {
        const nextSeq = Number(row.glEventSeq ?? 0) + 1;
        await this.glService.postWorkOrderCancelWip(
          tenantId,
          {
            workOrderId: row.id,
            number: row.number,
            sourceId: nextGlEventSourceId(row.id, nextSeq),
            materialAmount,
            laborAmount,
          },
          manager,
        );
        row.glEventSeq = nextSeq;
        row.wipAmount = '0';
      }
      row.status = WorkOrderStatus.CANCELLED;
      const saved = await workOrders.save(row);
      return this.support.toWorkOrderDto(
        saved,
        workOrderLines,
        lines,
        manager.getRepository(WorkOrderOperationEntity),
      );
    });
  }

  /**
   * Transfer WIP into FG: Dr 1405 / Cr 1403.
   * Mutates row.wipAmount / row.glEventSeq when release > 0.
   * @returns released amount (0 when skipped).
   */
  private async postCompleteWipGl(
    tenantId: string,
    row: WorkOrderEntity,
    input: {
      plannedQuantity: number;
      /** Prefer accountedBefore (= completed + scraped before). */
      completedBefore?: number;
      accountedBefore?: number;
      completeQty: number;
    },
    manager: EntityManager,
  ): Promise<number> {
    const release = releaseWipAmount({
      wipAmount: Number(row.wipAmount ?? 0),
      plannedQuantity: input.plannedQuantity,
      accountedBefore: input.accountedBefore ?? input.completedBefore ?? 0,
      completeQty: input.completeQty,
    });
    if (!(release > 0)) return 0;

    const nextSeq = Number(row.glEventSeq ?? 0) + 1;
    const sourceId = nextGlEventSourceId(row.id, nextSeq);
    await this.glService.postWorkOrderComplete(
      tenantId,
      {
        workOrderId: row.id,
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

  /**
   * Write off WIP on scrap: Dr 6401 / Cr 1403.
   * Mutates row.wipAmount / row.glEventSeq when release > 0.
   */
  private async postScrapWipGl(
    tenantId: string,
    row: WorkOrderEntity,
    input: {
      plannedQuantity: number;
      accountedBefore: number;
      scrapQty: number;
    },
    manager: EntityManager,
  ): Promise<number> {
    const release = releaseWipAmount({
      wipAmount: Number(row.wipAmount ?? 0),
      plannedQuantity: input.plannedQuantity,
      accountedBefore: input.accountedBefore,
      completeQty: input.scrapQty,
    });
    if (!(release > 0)) return 0;

    const nextSeq = Number(row.glEventSeq ?? 0) + 1;
    const sourceId = nextGlEventSourceId(row.id, nextSeq);
    await this.glService.postWorkOrderScrap(
      tenantId,
      {
        workOrderId: row.id,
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

  /**
   * Blend FG inventory unit cost after manufacture receipt (for ship COGS).
   * priorQty = on-hand after inbound − completeQty.
   */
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

  /** Roll back moving-average unitCost after FG uncomplete (stock already reversed). */
  private async unblendManufactureUnitCost(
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
}
