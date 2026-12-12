import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import type {
  CreateWorkCenterRequest,
  UpdateWorkCenterRequest,
  WorkCenterDto,
} from '@silky/contracts';
import { WorkCenterEntity } from '@silky/database';
import { isUniqueViolation } from '../../common/db-error.util.js';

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
  return Math.round(n * 10000) / 10000;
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
  ) {}

  async listWorkCenters(tenantId: string): Promise<WorkCenterDto[]> {
    const rows = await this.workCenters.find({
      where: { tenantId },
      order: { code: 'ASC' },
    });
    return rows.map((row) => this.toDto(row));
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
    try {
      const saved = await this.workCenters.save(
        this.workCenters.create({
          tenantId,
          code,
          name,
          isActive,
          laborRatePerHour: String(laborRatePerHour),
          capacityMinutesPerDay: String(capacityMinutesPerDay),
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
      input.capacityMinutesPerDay === undefined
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
    await this.workCenters.softRemove(row);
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
    };
  }
}
