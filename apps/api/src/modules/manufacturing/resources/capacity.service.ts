import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import {
  CapacityScheduleMode,
  CapacityScheduleObjective,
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
  CapacityScheduleSegmentDto,
} from '@silky/contracts';
import {
  WorkCenterChangeoverRuleEntity,
  WorkCenterEntity,
  WorkOrderEntity,
  WorkOrderOperationEntity,
} from '@silky/database';
import { businessTodayIsoDate } from '../../../common/business-date.js';
import { InventoryService } from '../../inventory/inventory.service.js';
import {
  capacityMinutesForHorizon,
  capacityUtilization,
  DEFAULT_CAPACITY_MINUTES_PER_DAY,
  isoDateRange,
  normalizeHorizonDays,
  normalizeScheduleMode,
  normalizeScheduleObjective,
  orderWorkOrdersForSchedule,
  parseScheduledSegments,
  requireIsoDate,
  scheduleCapacityOperations,
  scoreCapacitySchedule,
  serializeScheduledSegments,
  type ScheduleOpResult,
  type ScheduleSegment,
} from './capacity.util.js';
import type { ChangeoverRuleInput } from './changeover.util.js';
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
    @InjectRepository(WorkCenterChangeoverRuleEntity)
    private readonly changeoverRules: Repository<WorkCenterChangeoverRuleEntity>,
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
      const operations = centerOps.map((row) => this.toLoadOp(row));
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
    let mode: CapacityScheduleMode;
    try {
      mode = normalizeScheduleMode(input.mode);
    } catch {
      throw new BadRequestException('manufacturing.capacity.invalidMode');
    }
    let objective: CapacityScheduleObjective;
    try {
      objective = normalizeScheduleObjective(input.objective);
    } catch {
      throw new BadRequestException('manufacturing.capacity.invalidObjective');
    }
    const optimizeBest = input.optimizeBest === true;
    const allowSplit = input.allowSplit !== false;
    const warehouseId = await this.resolveWarehouseId(
      tenantId,
      input.warehouseId,
    );
    const { centers, firmOps } = await this.loadFirmPendingOps(
      tenantId,
      warehouseId,
    );
    const centerById = new Map(centers.map((row) => [row.id, row]));
    const capacityByCenter = new Map(
      centers.map((center) => [
        center.id,
        this.centerCapacityMinutes(center),
      ]),
    );
    const changeoverByCenter = new Map(
      centers.map((center) => [
        center.id,
        this.centerChangeoverMinutes(center),
      ]),
    );
    const changeoverRulesByCenter = await this.loadChangeoverRulesByCenter(
      tenantId,
      centers.map((center) => center.id),
    );

    // Exclude ops whose work center is missing (soft-deleted) so they do not
    // ghost-consume capacity inside the packer before results are cleared.
    const packableOps = firmOps.filter((row) =>
      centerById.has(row.op.workCenterId),
    );
    const scheduleOps = packableOps.map((row) => ({
      id: row.op.id,
      plannedMinutes: row.plannedMinutes,
      workOrderId: row.wo.id,
      itemId: row.wo.itemId ?? null,
      sequence: row.op.sequence,
      workCenterId: row.op.workCenterId,
      dueDate: row.wo.dueDate ?? null,
    }));

    const primaryCenterByWorkOrder = new Map<string, string>();
    for (const row of packableOps) {
      if (!primaryCenterByWorkOrder.has(row.wo.id)) {
        primaryCenterByWorkOrder.set(row.wo.id, row.op.workCenterId);
      }
    }
    const workOrderMetas = [
      ...new Map(
        packableOps.map((row) => [
          row.wo.id,
          {
            workOrderId: row.wo.id,
            itemId: row.wo.itemId ?? null,
            dueDate: row.wo.dueDate ?? null,
          },
        ]),
      ).values(),
    ];

    const objectivesToTry = optimizeBest
      ? [
          CapacityScheduleObjective.SEQUENCE,
          CapacityScheduleObjective.DUE_DATE,
          CapacityScheduleObjective.MIN_CHANGEOVER,
        ]
      : [objective];

    let bestObjective = objective;
    let bestPacked: ScheduleOpResult[] = [];
    let bestScore = Number.POSITIVE_INFINITY;

    for (const candidate of objectivesToTry) {
      const workOrderOrder = orderWorkOrdersForSchedule({
        workOrders: workOrderMetas,
        objective: candidate,
        changeoverByCenter,
        changeoverRulesByCenter,
        primaryCenterByWorkOrder,
      });
      const packed = scheduleCapacityOperations({
        operations: scheduleOps,
        capacityByCenter,
        changeoverByCenter,
        changeoverRulesByCenter,
        startDate,
        horizonDays,
        mode,
        allowSplit,
        workOrderOrder,
      });
      const metrics = scoreCapacitySchedule({
        operations: scheduleOps,
        results: packed,
      });
      if (metrics.score < bestScore - 1e-9) {
        bestScore = metrics.score;
        bestPacked = packed;
        bestObjective = candidate;
      }
    }

    const packedById = new Map(bestPacked.map((row) => [row.id, row]));
    const metrics = scoreCapacitySchedule({
      operations: scheduleOps,
      results: bestPacked,
    });

    const results: CapacityScheduleOperationDto[] = [];
    const toSave: WorkOrderOperationEntity[] = [];

    for (const row of firmOps) {
      if (!centerById.has(row.op.workCenterId)) {
        row.op.scheduledDate = null;
        row.op.scheduledSegments = null;
        toSave.push(row.op);
        results.push(this.toScheduleOp(row, null, null, null, 0));
        continue;
      }
      const pack = packedById.get(row.op.id);
      const segments = pack?.segments ?? null;
      const scheduledDate = pack?.scheduledDate ?? null;
      row.op.scheduledDate = scheduledDate;
      row.op.scheduledSegments = serializeScheduledSegments(segments);
      toSave.push(row.op);
      results.push(
        this.toScheduleOp(
          row,
          segments,
          scheduledDate,
          pack?.scheduledEndDate ?? null,
          pack?.changeoverMinutesApplied ?? 0,
        ),
      );
    }

    if (toSave.length > 0) {
      await this.workOrderOps.save(toSave);
    }

    const scheduledCount = results.filter((row) => row.scheduledDate).length;
    return {
      startDate,
      horizonDays,
      warehouseId,
      mode,
      allowSplit,
      objective: bestObjective,
      optimizeBest,
      scheduledCount,
      unscheduledCount: results.length - scheduledCount,
      metrics: {
        unscheduledCount: metrics.unscheduledCount,
        tardinessDays: metrics.tardinessDays,
        changeoverMinutes: metrics.changeoverMinutes,
        score: metrics.score,
      },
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
          .map((row) => {
            const segments = this.segmentsFor(row.op, row.plannedMinutes);
            const onDay = segments?.find((seg) => seg.date === date);
            if (!onDay) return null;
            return this.toCalendarOp(row, segments, onDay.minutes);
          })
          .filter((row): row is CapacityCalendarOperationDto => row != null);
        const loadMinutes = roundMinutes(
          operations.reduce((sum, item) => sum + item.minutesOnDay, 0),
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
      const segments = this.segmentsFor(row.op, row.plannedMinutes);
      const touchesWindow =
        segments != null && segments.some((seg) => dateSet.has(seg.date));
      if (touchesWindow) continue;
      unscheduled.push({
        ...this.toCalendarOp(row, segments, 0),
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

  private segmentsFor(
    op: WorkOrderOperationEntity,
    plannedMinutes = 0,
  ): ScheduleSegment[] | null {
    const parsed = parseScheduledSegments(op.scheduledSegments);
    if (parsed) return parsed;
    if (op.scheduledDate) {
      return [{ date: op.scheduledDate, minutes: plannedMinutes }];
    }
    return null;
  }

  private toLoadOp(row: FirmOpContext) {
    const segments = this.segmentsFor(row.op, row.plannedMinutes);
    return {
      workOrderId: row.wo.id,
      workOrderNumber: row.wo.number,
      operationId: row.op.id,
      sequence: row.op.sequence,
      name: row.op.name,
      plannedMinutes: row.plannedMinutes,
      scheduledDate: row.op.scheduledDate ?? null,
      scheduledEndDate: segments?.length
        ? segments[segments.length - 1]!.date
        : null,
      scheduledSegments: segments as CapacityScheduleSegmentDto[] | null,
    };
  }

  private toScheduleOp(
    row: FirmOpContext,
    segments: ScheduleSegment[] | null,
    scheduledDate: string | null,
    scheduledEndDate: string | null,
    changeoverMinutesApplied: number,
  ): CapacityScheduleOperationDto {
    return {
      workOrderId: row.wo.id,
      workOrderNumber: row.wo.number,
      operationId: row.op.id,
      workCenterId: row.op.workCenterId,
      workCenterCode: row.op.workCenterCode,
      sequence: row.op.sequence,
      name: row.op.name,
      plannedMinutes: row.plannedMinutes,
      scheduledDate,
      scheduledEndDate,
      scheduledSegments: segments,
      changeoverMinutesApplied: roundMinutes(
        Math.max(0, Number(changeoverMinutesApplied) || 0),
      ),
    };
  }

  private toCalendarOp(
    row: FirmOpContext,
    segments: ScheduleSegment[] | null,
    minutesOnDay: number,
  ): CapacityCalendarOperationDto {
    return {
      workOrderId: row.wo.id,
      workOrderNumber: row.wo.number,
      operationId: row.op.id,
      sequence: row.op.sequence,
      name: row.op.name,
      plannedMinutes: row.plannedMinutes,
      minutesOnDay,
      scheduledDate: row.op.scheduledDate ?? null,
      scheduledEndDate: segments?.length
        ? segments[segments.length - 1]!.date
        : null,
      scheduledSegments: segments,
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

  private centerChangeoverMinutes(center: WorkCenterEntity): number {
    const changeover = Number(center.changeoverMinutes ?? 0);
    if (!Number.isFinite(changeover) || changeover < 0) {
      return 0;
    }
    return changeover;
  }

  private async loadChangeoverRulesByCenter(
    tenantId: string,
    workCenterIds: string[],
  ): Promise<Map<string, ChangeoverRuleInput[]>> {
    const byCenter = new Map<string, ChangeoverRuleInput[]>();
    for (const id of workCenterIds) {
      byCenter.set(id, []);
    }
    if (workCenterIds.length === 0) return byCenter;
    const rows = await this.changeoverRules.find({
      where: { tenantId, workCenterId: In(workCenterIds) },
    });
    for (const row of rows) {
      const list = byCenter.get(row.workCenterId) ?? [];
      list.push({
        fromItemId: row.fromItemId,
        toItemId: row.toItemId,
        minutes: Number(row.minutes ?? 0),
      });
      byCenter.set(row.workCenterId, list);
    }
    return byCenter;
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
      select: [
        'id',
        'number',
        'plannedQuantity',
        'warehouseId',
        'dueDate',
        'itemId',
      ],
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
