import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import {
  SerialNumberSourceType,
  StockMovementType,
  SubcontractOrderStatus,
} from '@silky/common';
import type {
  IssueSubcontractOrderRequest,
  SubcontractOrderDto,
  UnissueSubcontractOrderRequest,
} from '@silky/contracts';
import {
  SubcontractOrderEntity,
  SubcontractOrderLineEntity,
} from '@silky/database';
import { findOneForUpdate } from '../../../common/entity-lock.js';
import { round4 } from '../../finance/gl/gl-math.util.js';
import { InventoryService } from '../../inventory/inventory.service.js';
import { expectedIssuedSerialCount } from '../wo/issued-serial-count.util.js';
import {
  addIssuedWipCostLayer,
  issueLineAmount,
  roundWipAmount,
} from '../wo/wo-cost.util.js';
import {
  requirePositiveQty,
  SubcontractOrderSupportService,
} from './subcontract-order-support.js';

@Injectable()
export class SubcontractOrderIssueService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly support: SubcontractOrderSupportService,
    private readonly inventoryService: InventoryService,
  ) {}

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

      await this.support.postIssueWipGl(tenantId, row, issueEntries, manager);
      await linesRepo.save(lines);
      row.status = SubcontractOrderStatus.IN_PROGRESS;
      const saved = await orders.save(row);
      return this.support.toDto(saved, lines);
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

      await this.support.postUnissueWipGl(tenantId, row, unissueEntries, manager);
      await linesRepo.save(lines);

      const anyIssued = lines.some((line) => Number(line.issuedQuantity) > 1e-9);
      row.status = anyIssued
        ? SubcontractOrderStatus.IN_PROGRESS
        : SubcontractOrderStatus.RELEASED;
      const saved = await orders.save(row);
      return this.support.toDto(saved, lines);
    });
  }

}
