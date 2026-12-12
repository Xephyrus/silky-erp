import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import {
  WorkOrderOperationStatus,
  WorkOrderStatus,
} from '@silky/common';
import type {
  CapacityCalendarDto,
  CapacityCalendarOperationDto,
  CapacityCalendarQuery,
  CapacityLoadDto,
  CapacityLoadQuery,
  CapacityLoadRowDto,
  CapacityScheduleDto,
  CapacityScheduleOperationDto,
  CapacityScheduleRequest,
} from '@silky/contracts';
import {
  WorkCenterEntity,
  WorkOrderEntity,
  WorkOrderOperationEntity,
} from '@silky/database';
import { businessTodayIsoDate } from '../../common/business-date.js';
import { InventoryService } from '../inventory/inventory.service.js';
import {
  capacityMinutesForHorizon,
  capacityUtilization,
  DEFAULT_CAPACITY_MINUTES_PER_DAY,
  isoDateRange,
  normalizeHorizonDays,
  requireIsoDate,
  scheduleOperationsOntoDays,
} from './capacity.util.js';
import { plannedOperationMinutes, roundMinutes } from './routing-time.util.js';

const FIRM_WORK_ORDER_STATUSES: WorkOrderStatus[] = [
  WorkOrderStatus.RELEASED,
  WorkOrderStatus.IN_PROGRESS,
];

type FirmOpContext = {
  op: WorkOrderOperationEntity;
  wo: WorkOrderEntity;
  plannedMinutes: number;
};

@Injectable()
export class CapacityService {
  constructor(
    @InjectRepository(WorkCenterEntity)
    private readonly workCenters: Repository<WorkCenterEntity>,
    @InjectRepository(WorkOrderEntity)
    private readonly workOrders: Repository<WorkOrderEntity>,
    @InjectRepository(WorkOrderOperationEntity)
    private readonly workOrderOps: Repository<WorkOrderOperationEntity>,
    private readonly inventoryService: InventoryService,
  ) {}

  async loadCapacity(
    tenantId: string,
    query: CapacityLoadQuery = {},
  ): Promise<CapacityLoadDto> {
    const horizonDays = normalizeHorizonDays(query.horizonDays);
    const warehouseId = await this.resolveWarehouseId(
      tenantId,
      query.warehouseId,
    );
    const { centers, firmOps } = await this.loadFirmPendingOps(
      tenantId,
      warehouseId,
    );

    const opsByCenter = this.groupOpsByCenter(firmOps);
    const rows: CapacityLoadRowDto[] = centers.map((center) => {
      const capacityMinutesPerDay = this.centerCapacityMinutes(center);
      const capacityMinutes = capacityMinutesForHorizon(
        capacityMinutesPerDay,
        horizonDays,
      );
      const centerOps = opsByCenter.get(center.id) ?? [];
      const operations = centerOps.map((row) => ({
        workOrderId: row.wo.id,
        workOrderNumber: row.wo.number,
        operationId: row.op.id,
        sequence: row.op.sequence,
        name: row.op.name,
        plannedMinutes: row.plannedMinutes,
        scheduledDate: row.op.scheduledDate ?? null,
      }));
      const loadMinutes = roundMinutes(
        operations.reduce((sum, item) => sum + item.plannedMinutes, 0),
      );
      return {
        workCenterId: center.id,
        workCenterCode: center.code,
        workCenterName: center.name,
        capacityMinutesPerDay,
        horizonDays,
        capacityMinutes,
        loadMinutes,
        utilization: capacityUtilization(loadMinutes, capacityMinutes),
        operations,
      };
    });

    return {
      horizonDays,
      warehouseId,
      rows,
    };
  }

  async scheduleCapacity(
    tenantId: string,
    input: CapacityScheduleRequest = {},
  ): Promise<CapacityScheduleDto> {
    const startDate = this.resolveStartDate(input.startDate);
    const horizonDays = normalizeHorizonDays(input.horizonDays);
    const warehouseId = await this.resolveWarehouseId(
      tenantId,
      input.warehouseId,
    );
    const { centers, firmOps } = await this.loadFirmPendingOps(
      tenantId,
      warehouseId,
    );
    const centerById = new Map(centers.map((row) => [row.id, row]));
    const opsByCenter = this.groupOpsByCenter(firmOps);

    const results: CapacityScheduleOperationDto[] = [];
    const toSave: WorkOrderOperationEntity[] = [];

    for (const center of centers) {
      const packed = scheduleOperationsOntoDays({
        operations: (opsByCenter.get(center.id) ?? []).map((row) => ({
          id: row.op.id,
          plannedMinutes: row.plannedMinutes,
        })),
        capacityMinutesPerDay: this.centerCapacityMinutes(center),
        startDate,
        horizonDays,
      });
      const packedById = new Map(packed.map((row) => [row.id, row]));
      for (const row of opsByCenter.get(center.id) ?? []) {
        const scheduledDate = packedById.get(row.op.id)?.scheduledDate ?? null;
        row.op.scheduledDate = scheduledDate;
        toSave.push(row.op);
        results.push({
          workOrderId: row.wo.id,
          workOrderNumber: row.wo.number,
          operationId: row.op.id,
          workCenterId: center.id,
          workCenterCode: center.code,
          sequence: row.op.sequence,
          name: row.op.name,
          plannedMinutes: row.plannedMinutes,
          scheduledDate,
        });
      }
    }

    // Ops whose work center was deleted still get cleared.
    for (const row of firmOps) {
      if (centerById.has(row.op.workCenterId)) continue;
      row.op.scheduledDate = null;
      toSave.push(row.op);
      results.push({
        workOrderId: row.wo.id,
        workOrderNumber: row.wo.number,
        operationId: row.op.id,
        workCenterId: row.op.workCenterId,
        workCenterCode: row.op.workCenterCode,
        sequence: row.op.sequence,
        name: row.op.name,
        plannedMinutes: row.plannedMinutes,
        scheduledDate: null,
      });
    }

    if (toSave.length > 0) {
      await this.workOrderOps.save(toSave);
    }

    const scheduledCount = results.filter((row) => row.scheduledDate).length;
    return {
      startDate,
      horizonDays,
      warehouseId,
      scheduledCount,
      unscheduledCount: results.length - scheduledCount,
      operations: results,
    };
  }

  async calendarCapacity(
    tenantId: string,
    query: CapacityCalendarQuery = {},
  ): Promise<CapacityCalendarDto> {
    const startDate = this.resolveStartDate(query.startDate);
    const horizonDays = normalizeHorizonDays(query.horizonDays);
    const warehouseId = await this.resolveWarehouseId(
      tenantId,
      query.warehouseId,
    );
    const { centers, firmOps } = await this.loadFirmPendingOps(
      tenantId,
      warehouseId,
    );
    const dates = isoDateRange(startDate, horizonDays);
    const dateSet = new Set(dates);
    const opsByCenter = this.groupOpsByCenter(firmOps);

    const days = dates.map((date) => ({
      date,
      centers: centers.map((center) => {
        const capacityMinutesPerDay = this.centerCapacityMinutes(center);
        const operations = (opsByCenter.get(center.id) ?? [])
          .filter((row) => row.op.scheduledDate === date)
          .map((row) => this.toCalendarOp(row));
        const loadMinutes = roundMinutes(
          operations.reduce((sum, item) => sum + item.plannedMinutes, 0),
        );
        return {
          workCenterId: center.id,
          workCenterCode: center.code,
          workCenterName: center.name,
          capacityMinutesPerDay,
          loadMinutes,
          utilization: capacityUtilization(
            loadMinutes,
            capacityMinutesPerDay,
          ),
          operations,
        };
      }),
    }));

    const unscheduled: (CapacityCalendarOperationDto & {
      workCenterId: string;
      workCenterCode: string;
    })[] = [];
    for (const row of firmOps) {
      const scheduled = row.op.scheduledDate;
      if (scheduled && dateSet.has(scheduled)) continue;
      unscheduled.push({
        ...this.toCalendarOp(row),
        workCenterId: row.op.workCenterId,
        workCenterCode: row.op.workCenterCode,
      });
    }

    return {
      startDate,
      horizonDays,
      warehouseId,
      days,
      unscheduled,
    };
  }

  private toCalendarOp(row: FirmOpContext): CapacityCalendarOperationDto {
    return {
      workOrderId: row.wo.id,
      workOrderNumber: row.wo.number,
      operationId: row.op.id,
      sequence: row.op.sequence,
      name: row.op.name,
      plannedMinutes: row.plannedMinutes,
      scheduledDate: row.op.scheduledDate ?? null,
    };
  }

  private async resolveWarehouseId(
    tenantId: string,
    warehouseId: string | null | undefined,
  ): Promise<string | null> {
    if (warehouseId == null || String(warehouseId).trim() === '') {
      return null;
    }
    const id = String(warehouseId).trim();
    await this.inventoryService.assertFulfillmentWarehouse(tenantId, id);
    return id;
  }

  private resolveStartDate(value: unknown): string {
    if (value === undefined || value === null || value === '') {
      return businessTodayIsoDate();
    }
    try {
      return requireIsoDate(value, 'startDate');
    } catch {
      throw new BadRequestException({
        message: 'manufacturing.capacity.invalidStartDate',
        args: { field: 'startDate' },
      });
    }
  }

  private centerCapacityMinutes(center: WorkCenterEntity): number {
    const capacityMinutesPerDay = Number(
      center.capacityMinutesPerDay ?? DEFAULT_CAPACITY_MINUTES_PER_DAY,
    );
    if (!Number.isFinite(capacityMinutesPerDay) || capacityMinutesPerDay < 0) {
      throw new BadRequestException({
        message: 'manufacturing.workCenter.rateNonNegative',
        args: { field: 'capacityMinutesPerDay' },
      });
    }
    return capacityMinutesPerDay;
  }

  private async loadFirmPendingOps(
    tenantId: string,
    warehouseId: string | null,
  ): Promise<{
    centers: WorkCenterEntity[];
    firmOps: FirmOpContext[];
  }> {
    const centers = await this.workCenters.find({
      where: { tenantId },
      order: { code: 'ASC' },
    });

    const firmOrders = await this.workOrders.find({
      where: {
        tenantId,
        status: In(FIRM_WORK_ORDER_STATUSES),
        ...(warehouseId ? { warehouseId } : {}),
      },
      select: ['id', 'number', 'plannedQuantity', 'warehouseId'],
      order: { number: 'ASC' },
    });
    const orderById = new Map(firmOrders.map((row) => [row.id, row]));

    const ops =
      firmOrders.length === 0
        ? []
        : await this.workOrderOps.find({
            where: {
              tenantId,
              workOrderId: In(firmOrders.map((row) => row.id)),
              status: WorkOrderOperationStatus.PENDING,
            },
            order: { sequence: 'ASC' },
          });

    const firmOps: FirmOpContext[] = [];
    for (const op of ops) {
      const wo = orderById.get(op.workOrderId);
      if (!wo) continue;
      firmOps.push({
        op,
        wo,
        plannedMinutes: plannedOperationMinutes({
          setupMinutes: Number(op.setupMinutes),
          runMinutesPerUnit: Number(op.runMinutesPerUnit),
          plannedQuantity: Number(wo.plannedQuantity ?? 0),
        }),
      });
    }
    firmOps.sort((a, b) => {
      const byWo = a.wo.number.localeCompare(b.wo.number);
      if (byWo !== 0) return byWo;
      return a.op.sequence - b.op.sequence;
    });

    return { centers, firmOps };
  }

  private groupOpsByCenter(
    firmOps: FirmOpContext[],
  ): Map<string, FirmOpContext[]> {
    const opsByCenter = new Map<string, FirmOpContext[]>();
    for (const row of firmOps) {
      const list = opsByCenter.get(row.op.workCenterId) ?? [];
      list.push(row);
      opsByCenter.set(row.op.workCenterId, list);
    }
    return opsByCenter;
  }
}
