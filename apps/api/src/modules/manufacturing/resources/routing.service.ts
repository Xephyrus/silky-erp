import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, Not, Repository } from 'typeorm';
import { DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE } from '@silky/common';
import type {
  CreateRoutingRequest,
  ListRoutingsQuery,
  Paginated,
  RoutingDto,
  RoutingOperationDto,
  RoutingOperationInput,
  UpdateRoutingRequest,
} from '@silky/contracts';
import {
  ItemEntity,
  RoutingEntity,
  RoutingOperationEntity,
  WorkCenterEntity,
} from '@silky/database';
import { isUniqueViolation } from '../../../common/db-error.util.js';
import { findOneForUpdate } from '../../../common/entity-lock.js';
import { InventoryService } from '../../inventory/inventory.service.js';
import { roundMinutes } from './routing-time.util.js';

function requireTrimmed(value: unknown, field: string): string {
  if (typeof value !== 'string') {
    throw new BadRequestException({
      message: 'manufacturing.routing.fieldRequired',
      args: { field },
    });
  }
  const trimmed = value.trim();
  if (!trimmed) {
    throw new BadRequestException({
      message: 'manufacturing.routing.fieldRequired',
      args: { field },
    });
  }
  return trimmed;
}

function requireNonNegativeMinutes(value: unknown, field: string): number {
  if (value === undefined || value === null || value === '') {
    return 0;
  }
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) {
    throw new BadRequestException({
      message: 'manufacturing.routing.minutesNonNegative',
      args: { field },
    });
  }
  return roundMinutes(n);
}

@Injectable()
export class RoutingService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly inventoryService: InventoryService,
    @InjectRepository(RoutingEntity)
    private readonly routings: Repository<RoutingEntity>,
    @InjectRepository(RoutingOperationEntity)
    private readonly routingOps: Repository<RoutingOperationEntity>,
    @InjectRepository(WorkCenterEntity)
    private readonly workCenters: Repository<WorkCenterEntity>,
  ) {}

  async listRoutings(
    tenantId: string,
    query: ListRoutingsQuery = {},
  ): Promise<Paginated<RoutingDto>> {
    const page = Math.max(1, Number(query.page) || 1);
    const pageSize = Math.min(
      MAX_PAGE_SIZE,
      Math.max(1, Number(query.pageSize) || DEFAULT_PAGE_SIZE),
    );
    const [rows, total] = await this.routings.findAndCount({
      where: { tenantId },
      order: { code: 'ASC' },
      skip: (page - 1) * pageSize,
      take: pageSize,
    });
    const routingIds = rows.map((row) => row.id);
    const allOps =
      routingIds.length === 0
        ? []
        : await this.routingOps.find({
            where: { tenantId, routingId: In(routingIds) },
            order: { sequence: 'ASC' },
          });
    const opsByRoutingId = new Map<string, typeof allOps>();
    for (const op of allOps) {
      const bucket = opsByRoutingId.get(op.routingId);
      if (bucket) {
        bucket.push(op);
      } else {
        opsByRoutingId.set(op.routingId, [op]);
      }
    }
    const items = await Promise.all(
      rows.map((row) =>
        this.toDto(row, undefined, opsByRoutingId.get(row.id) ?? []),
      ),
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

  async getRouting(tenantId: string, id: string): Promise<RoutingDto> {
    const row = await this.routings.findOne({ where: { id, tenantId } });
    if (!row) {
      throw new NotFoundException('manufacturing.routing.notFound');
    }
    return this.toDto(row);
  }

  async findActiveRoutingForItem(
    tenantId: string,
    itemId: string,
    manager?: EntityManager,
  ): Promise<RoutingEntity | null> {
    const repo = manager
      ? manager.getRepository(RoutingEntity)
      : this.routings;
    return repo.findOne({
      where: { tenantId, itemId, isActive: true },
    });
  }

  async listOperationsForRouting(
    tenantId: string,
    routingId: string,
    manager?: EntityManager,
  ): Promise<RoutingOperationEntity[]> {
    const repo = manager
      ? manager.getRepository(RoutingOperationEntity)
      : this.routingOps;
    return repo.find({
      where: { tenantId, routingId },
      order: { sequence: 'ASC' },
    });
  }

  async createRouting(
    tenantId: string,
    input: CreateRoutingRequest,
  ): Promise<RoutingDto> {
    const code = requireTrimmed(input.code, 'code');
    const name = requireTrimmed(input.name, 'name');
    const itemId = requireTrimmed(input.itemId, 'itemId');
    const isActive =
      input.isActive === undefined ? true : Boolean(input.isActive);
    const operations = this.normalizeOperations(input.operations);
    await this.inventoryService.assertItem(tenantId, itemId);

    return this.dataSource.transaction(async (manager) => {
      await this.assertWorkCenters(tenantId, operations, manager);
      if (isActive) {
        await this.deactivateOtherActive(tenantId, itemId, null, manager);
      }
      const routings = manager.getRepository(RoutingEntity);
      const opsRepo = manager.getRepository(RoutingOperationEntity);
      let saved: RoutingEntity;
      try {
        saved = await routings.save(
          routings.create({
            tenantId,
            code,
            name,
            itemId,
            isActive,
          }),
        );
      } catch (error) {
        if (isUniqueViolation(error)) {
          throw new BadRequestException('manufacturing.routing.codeTaken');
        }
        throw error;
      }
      await opsRepo.save(
        operations.map((op) =>
          opsRepo.create({
            tenantId,
            routingId: saved.id,
            sequence: op.sequence,
            workCenterId: op.workCenterId,
            name: op.name,
            setupMinutes: String(op.setupMinutes),
            runMinutesPerUnit: String(op.runMinutesPerUnit),
          }),
        ),
      );
      return this.toDto(saved, opsRepo);
    });
  }

  async updateRouting(
    tenantId: string,
    id: string,
    input: UpdateRoutingRequest,
  ): Promise<RoutingDto> {
    if (
      input.code === undefined &&
      input.name === undefined &&
      input.itemId === undefined &&
      input.isActive === undefined &&
      input.operations === undefined
    ) {
      throw new BadRequestException('common.atLeastOneField');
    }

    return this.dataSource.transaction(async (manager) => {
      const routings = manager.getRepository(RoutingEntity);
      const opsRepo = manager.getRepository(RoutingOperationEntity);
      const row = await findOneForUpdate(manager, routings, { id, tenantId });
      if (!row) {
        throw new NotFoundException('manufacturing.routing.notFound');
      }
      if (input.code !== undefined) {
        row.code = requireTrimmed(input.code, 'code');
      }
      if (input.name !== undefined) {
        row.name = requireTrimmed(input.name, 'name');
      }
      if (input.itemId !== undefined) {
        row.itemId = requireTrimmed(input.itemId, 'itemId');
        await this.inventoryService.assertItem(tenantId, row.itemId);
      }
      if (input.isActive !== undefined) {
        row.isActive = Boolean(input.isActive);
      }
      const nextActive = row.isActive;
      if (nextActive) {
        await this.deactivateOtherActive(
          tenantId,
          row.itemId,
          row.id,
          manager,
        );
      }
      let saved: RoutingEntity;
      try {
        saved = await routings.save(row);
      } catch (error) {
        if (isUniqueViolation(error)) {
          throw new BadRequestException('manufacturing.routing.codeTaken');
        }
        throw error;
      }
      if (input.operations !== undefined) {
        const operations = this.normalizeOperations(input.operations);
        await this.assertWorkCenters(tenantId, operations, manager);
        await opsRepo.delete({ tenantId, routingId: saved.id });
        await opsRepo.save(
          operations.map((op) =>
            opsRepo.create({
              tenantId,
              routingId: saved.id,
              sequence: op.sequence,
              workCenterId: op.workCenterId,
              name: op.name,
              setupMinutes: String(op.setupMinutes),
              runMinutesPerUnit: String(op.runMinutesPerUnit),
            }),
          ),
        );
      }
      return this.toDto(saved, opsRepo);
    });
  }

  async deleteRouting(tenantId: string, id: string): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const routings = manager.getRepository(RoutingEntity);
      const opsRepo = manager.getRepository(RoutingOperationEntity);
      const row = await findOneForUpdate(manager, routings, { id, tenantId });
      if (!row) {
        throw new NotFoundException('manufacturing.routing.notFound');
      }
      const ops = await opsRepo.find({
        where: { tenantId, routingId: row.id },
      });
      if (ops.length > 0) {
        await opsRepo.softRemove(ops);
      }
      await routings.softRemove(row);
    });
  }

  private async deactivateOtherActive(
    tenantId: string,
    itemId: string,
    excludeId: string | null,
    manager: EntityManager,
  ): Promise<void> {
    const items = manager.getRepository(ItemEntity);
    await findOneForUpdate(manager, items, { id: itemId, tenantId });
    const routings = manager.getRepository(RoutingEntity);
    const others = await routings.find({
      where: {
        tenantId,
        itemId,
        isActive: true,
        ...(excludeId ? { id: Not(excludeId) } : {}),
      },
    });
    for (const other of others) {
      other.isActive = false;
    }
    if (others.length > 0) {
      await routings.save(others);
    }
  }

  private normalizeOperations(raw: RoutingOperationInput[] | undefined): Array<{
    sequence: number;
    workCenterId: string;
    name: string;
    setupMinutes: number;
    runMinutesPerUnit: number;
  }> {
    if (!Array.isArray(raw) || raw.length === 0) {
      throw new BadRequestException('manufacturing.routing.operationsRequired');
    }
    const seen = new Set<number>();
    const ops = raw.map((op, index) => {
      const label = `operations[${index}]`;
      const sequence = Number(op?.sequence);
      if (!Number.isInteger(sequence) || sequence < 1) {
        throw new BadRequestException({
          message: 'manufacturing.routing.sequenceInvalid',
          args: { label },
        });
      }
      if (seen.has(sequence)) {
        throw new BadRequestException({
          message: 'manufacturing.routing.sequenceDuplicate',
          args: { sequence },
        });
      }
      seen.add(sequence);
      return {
        sequence,
        workCenterId: requireTrimmed(op.workCenterId, `${label}.workCenterId`),
        name: requireTrimmed(op.name, `${label}.name`),
        setupMinutes: requireNonNegativeMinutes(
          op.setupMinutes,
          `${label}.setupMinutes`,
        ),
        runMinutesPerUnit: requireNonNegativeMinutes(
          op.runMinutesPerUnit,
          `${label}.runMinutesPerUnit`,
        ),
      };
    });
    return ops.sort((a, b) => a.sequence - b.sequence);
  }

  private async assertWorkCenters(
    tenantId: string,
    operations: Array<{ workCenterId: string }>,
    manager: EntityManager,
  ): Promise<void> {
    const ids = [...new Set(operations.map((op) => op.workCenterId))];
    const centers = await manager.getRepository(WorkCenterEntity).find({
      where: { tenantId, id: In(ids) },
    });
    const byId = new Map(centers.map((row) => [row.id, row]));
    for (const id of ids) {
      const center = byId.get(id);
      if (!center) {
        throw new BadRequestException({
          message: 'manufacturing.routing.workCenterNotFound',
          args: { workCenterId: id },
        });
      }
      if (!center.isActive) {
        throw new BadRequestException({
          message: 'manufacturing.routing.workCenterInactive',
          args: { workCenterId: id },
        });
      }
    }
  }

  private async toDto(
    row: RoutingEntity,
    opsRepo?: Repository<RoutingOperationEntity>,
    ops?: RoutingOperationEntity[],
  ): Promise<RoutingDto> {
    const resolved =
      ops ??
      (await (opsRepo ?? this.routingOps).find({
        where: { tenantId: row.tenantId, routingId: row.id },
        order: { sequence: 'ASC' },
      }));
    return {
      id: row.id,
      tenantId: row.tenantId,
      code: row.code,
      name: row.name,
      itemId: row.itemId,
      isActive: row.isActive,
      operations: resolved.map((op) => this.toOpDto(op)),
    };
  }

  private toOpDto(op: RoutingOperationEntity): RoutingOperationDto {
    return {
      id: op.id,
      sequence: op.sequence,
      workCenterId: op.workCenterId,
      name: op.name,
      setupMinutes: Number(op.setupMinutes),
      runMinutesPerUnit: Number(op.runMinutesPerUnit),
    };
  }
}
