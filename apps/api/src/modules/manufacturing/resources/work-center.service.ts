import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Not, Repository } from 'typeorm';
import { DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE } from '@silky/common';
import type {
  CreateWorkCenterChangeoverRuleRequest,
  CreateWorkCenterRequest,
  ListWorkCentersQuery,
  Paginated,
  UpdateWorkCenterChangeoverRuleRequest,
  UpdateWorkCenterRequest,
  WorkCenterChangeoverRuleDto,
  WorkCenterDto,
} from '@silky/contracts';
import {
  ItemEntity,
  WorkCenterChangeoverRuleEntity,
  WorkCenterEntity,
} from '@silky/database';
import { isUniqueViolation } from '../../../common/db-error.util.js';
import {
  CHANGEOVER_ITEM_ANY,
  normalizeChangeoverItemKey,
} from './changeover.util.js';

function requireTrimmed(value: unknown, field: string): string {
  if (typeof value !== 'string') {
    throw new BadRequestException({
      message: 'manufacturing.workCenter.fieldRequired',
      args: { field },
    });
  }
  const trimmed = value.trim();
  if (!trimmed) {
    throw new BadRequestException({
      message: 'manufacturing.workCenter.fieldRequired',
      args: { field },
    });
  }
  return trimmed;
}

function requireNonNegativeRate(value: unknown, field: string): number {
  if (value === undefined || value === null || value === '') {
    return 0;
  }
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) {
    throw new BadRequestException({
      message: 'manufacturing.workCenter.rateNonNegative',
      args: { field },
    });
  }
  return Math.round((n + Number.EPSILON) * 10000) / 10000;
}

const DEFAULT_CAPACITY_MINUTES_PER_DAY = 480;

function requireNonNegativeCapacity(value: unknown, field: string): number {
  if (value === undefined || value === null || value === '') {
    return DEFAULT_CAPACITY_MINUTES_PER_DAY;
  }
  return requireNonNegativeRate(value, field);
}

@Injectable()
export class WorkCenterService {
  constructor(
    @InjectRepository(WorkCenterEntity)
    private readonly workCenters: Repository<WorkCenterEntity>,
    @InjectRepository(WorkCenterChangeoverRuleEntity)
    private readonly changeoverRules: Repository<WorkCenterChangeoverRuleEntity>,
    @InjectRepository(ItemEntity)
    private readonly items: Repository<ItemEntity>,
  ) {}

  async listWorkCenters(
    tenantId: string,
    query: ListWorkCentersQuery = {},
  ): Promise<Paginated<WorkCenterDto>> {
    const page = Math.max(1, Number(query.page) || 1);
    const pageSize = Math.min(
      MAX_PAGE_SIZE,
      Math.max(1, Number(query.pageSize) || DEFAULT_PAGE_SIZE),
    );
    const [rows, total] = await this.workCenters.findAndCount({
      where: { tenantId },
      order: { code: 'ASC' },
      skip: (page - 1) * pageSize,
      take: pageSize,
    });
    return {
      items: rows.map((row) => this.toDto(row)),
      meta: {
        page,
        pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / pageSize)),
      },
    };
  }

  async getWorkCenter(tenantId: string, id: string): Promise<WorkCenterDto> {
    const row = await this.requireWorkCenter(tenantId, id);
    return this.toDto(row);
  }

  async createWorkCenter(
    tenantId: string,
    input: CreateWorkCenterRequest,
  ): Promise<WorkCenterDto> {
    const code = requireTrimmed(input.code, 'code');
    const name = requireTrimmed(input.name, 'name');
    const isActive =
      input.isActive === undefined ? true : Boolean(input.isActive);
    const laborRatePerHour = requireNonNegativeRate(
      input.laborRatePerHour,
      'laborRatePerHour',
    );
    const capacityMinutesPerDay = requireNonNegativeCapacity(
      input.capacityMinutesPerDay,
      'capacityMinutesPerDay',
    );
    const changeoverMinutes = requireNonNegativeRate(
      input.changeoverMinutes,
      'changeoverMinutes',
    );
    try {
      const saved = await this.workCenters.save(
        this.workCenters.create({
          tenantId,
          code,
          name,
          isActive,
          laborRatePerHour: String(laborRatePerHour),
          capacityMinutesPerDay: String(capacityMinutesPerDay),
          changeoverMinutes: String(changeoverMinutes),
        }),
      );
      return this.toDto(saved);
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new BadRequestException('manufacturing.workCenter.codeTaken');
      }
      throw error;
    }
  }

  async updateWorkCenter(
    tenantId: string,
    id: string,
    input: UpdateWorkCenterRequest,
  ): Promise<WorkCenterDto> {
    if (
      input.code === undefined &&
      input.name === undefined &&
      input.isActive === undefined &&
      input.laborRatePerHour === undefined &&
      input.capacityMinutesPerDay === undefined &&
      input.changeoverMinutes === undefined
    ) {
      throw new BadRequestException('common.atLeastOneField');
    }
    const row = await this.requireWorkCenter(tenantId, id);
    if (input.code !== undefined) {
      row.code = requireTrimmed(input.code, 'code');
    }
    if (input.name !== undefined) {
      row.name = requireTrimmed(input.name, 'name');
    }
    if (input.isActive !== undefined) {
      row.isActive = Boolean(input.isActive);
    }
    if (input.laborRatePerHour !== undefined) {
      row.laborRatePerHour = String(
        requireNonNegativeRate(input.laborRatePerHour, 'laborRatePerHour'),
      );
    }
    if (input.capacityMinutesPerDay !== undefined) {
      row.capacityMinutesPerDay = String(
        requireNonNegativeRate(
          input.capacityMinutesPerDay,
          'capacityMinutesPerDay',
        ),
      );
    }
    if (input.changeoverMinutes !== undefined) {
      row.changeoverMinutes = String(
        requireNonNegativeRate(input.changeoverMinutes, 'changeoverMinutes'),
      );
    }
    try {
      const saved = await this.workCenters.save(row);
      return this.toDto(saved);
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new BadRequestException('manufacturing.workCenter.codeTaken');
      }
      throw error;
    }
  }

  async deleteWorkCenter(tenantId: string, id: string): Promise<void> {
    const row = await this.requireWorkCenter(tenantId, id);
    const rules = await this.changeoverRules.find({
      where: { tenantId, workCenterId: id },
    });
    if (rules.length > 0) {
      await this.changeoverRules.softRemove(rules);
    }
    await this.workCenters.softRemove(row);
  }

  async listChangeoverRules(
    tenantId: string,
    workCenterId: string,
  ): Promise<WorkCenterChangeoverRuleDto[]> {
    await this.requireWorkCenter(tenantId, workCenterId);
    const rows = await this.changeoverRules.find({
      where: { tenantId, workCenterId },
      order: { fromItemId: 'ASC', toItemId: 'ASC' },
    });
    return rows.map((row) => this.toRuleDto(row));
  }

  async createChangeoverRule(
    tenantId: string,
    workCenterId: string,
    input: CreateWorkCenterChangeoverRuleRequest,
  ): Promise<WorkCenterChangeoverRuleDto> {
    await this.requireWorkCenter(tenantId, workCenterId);
    const fromItemId = await this.requireChangeoverItemKey(
      tenantId,
      input.fromItemId,
      'fromItemId',
    );
    const toItemId = await this.requireChangeoverItemKey(
      tenantId,
      input.toItemId,
      'toItemId',
    );
    const minutes = requireNonNegativeRate(input.minutes, 'minutes');
    await this.assertUniqueChangeoverRule(
      tenantId,
      workCenterId,
      fromItemId,
      toItemId,
    );
    try {
      const saved = await this.changeoverRules.save(
        this.changeoverRules.create({
          tenantId,
          workCenterId,
          fromItemId,
          toItemId,
          minutes: String(minutes),
        }),
      );
      return this.toRuleDto(saved);
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new BadRequestException(
          'manufacturing.workCenter.changeoverRuleTaken',
        );
      }
      throw error;
    }
  }

  async updateChangeoverRule(
    tenantId: string,
    workCenterId: string,
    ruleId: string,
    input: UpdateWorkCenterChangeoverRuleRequest,
  ): Promise<WorkCenterChangeoverRuleDto> {
    if (
      input.fromItemId === undefined &&
      input.toItemId === undefined &&
      input.minutes === undefined
    ) {
      throw new BadRequestException('common.atLeastOneField');
    }
    await this.requireWorkCenter(tenantId, workCenterId);
    const row = await this.requireChangeoverRule(
      tenantId,
      workCenterId,
      ruleId,
    );
    if (input.fromItemId !== undefined) {
      row.fromItemId = await this.requireChangeoverItemKey(
        tenantId,
        input.fromItemId,
        'fromItemId',
      );
    }
    if (input.toItemId !== undefined) {
      row.toItemId = await this.requireChangeoverItemKey(
        tenantId,
        input.toItemId,
        'toItemId',
      );
    }
    if (input.minutes !== undefined) {
      row.minutes = String(requireNonNegativeRate(input.minutes, 'minutes'));
    }
    await this.assertUniqueChangeoverRule(
      tenantId,
      workCenterId,
      row.fromItemId,
      row.toItemId,
      row.id,
    );
    try {
      const saved = await this.changeoverRules.save(row);
      return this.toRuleDto(saved);
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new BadRequestException(
          'manufacturing.workCenter.changeoverRuleTaken',
        );
      }
      throw error;
    }
  }

  async deleteChangeoverRule(
    tenantId: string,
    workCenterId: string,
    ruleId: string,
  ): Promise<void> {
    await this.requireWorkCenter(tenantId, workCenterId);
    const row = await this.requireChangeoverRule(
      tenantId,
      workCenterId,
      ruleId,
    );
    await this.changeoverRules.softRemove(row);
  }

  async requireWorkCenter(
    tenantId: string,
    id: string,
  ): Promise<WorkCenterEntity> {
    const row = await this.workCenters.findOne({ where: { id, tenantId } });
    if (!row) {
      throw new NotFoundException('manufacturing.workCenter.notFound');
    }
    return row;
  }

  private async requireChangeoverRule(
    tenantId: string,
    workCenterId: string,
    ruleId: string,
  ): Promise<WorkCenterChangeoverRuleEntity> {
    const row = await this.changeoverRules.findOne({
      where: { id: ruleId, tenantId, workCenterId },
    });
    if (!row) {
      throw new NotFoundException(
        'manufacturing.workCenter.changeoverRuleNotFound',
      );
    }
    return row;
  }

  private async requireChangeoverItemKey(
    tenantId: string,
    value: unknown,
    field: string,
  ): Promise<string> {
    const key = normalizeChangeoverItemKey(
      typeof value === 'string' ? value : String(value ?? ''),
    );
    if (key === CHANGEOVER_ITEM_ANY) {
      return CHANGEOVER_ITEM_ANY;
    }
    const item = await this.items.findOne({ where: { id: key, tenantId } });
    if (!item) {
      throw new BadRequestException({
        message: 'manufacturing.workCenter.changeoverItemNotFound',
        args: { field },
      });
    }
    return key;
  }

  private async assertUniqueChangeoverRule(
    tenantId: string,
    workCenterId: string,
    fromItemId: string,
    toItemId: string,
    excludeId?: string,
  ): Promise<void> {
    const existing = await this.changeoverRules.findOne({
      where: {
        tenantId,
        workCenterId,
        fromItemId,
        toItemId,
        ...(excludeId ? { id: Not(excludeId) } : {}),
        deletedAt: IsNull(),
      },
    });
    if (existing) {
      throw new BadRequestException(
        'manufacturing.workCenter.changeoverRuleTaken',
      );
    }
  }

  private toDto(row: WorkCenterEntity): WorkCenterDto {
    return {
      id: row.id,
      tenantId: row.tenantId,
      code: row.code,
      name: row.name,
      isActive: row.isActive,
      laborRatePerHour: Number(row.laborRatePerHour ?? 0),
      capacityMinutesPerDay: Number(
        row.capacityMinutesPerDay ?? DEFAULT_CAPACITY_MINUTES_PER_DAY,
      ),
      changeoverMinutes: Number(row.changeoverMinutes ?? 0),
    };
  }

  private toRuleDto(
    row: WorkCenterChangeoverRuleEntity,
  ): WorkCenterChangeoverRuleDto {
    return {
      id: row.id,
      tenantId: row.tenantId,
      workCenterId: row.workCenterId,
      fromItemId: row.fromItemId,
      toItemId: row.toItemId,
      minutes: Number(row.minutes ?? 0),
    };
  }
}
