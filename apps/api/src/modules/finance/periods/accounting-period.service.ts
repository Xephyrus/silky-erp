import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, type EntityManager, Repository } from 'typeorm';
import { AccountingPeriodStatus } from '@silky/common';
import type { AccountingPeriodDto, ListAccountingPeriodsQuery } from '@silky/contracts';
import { AccountingPeriodEntity } from '@silky/database';
import { businessIsoDate } from '../../../common/business-date.js';
import { findOneForUpdate } from '../../../common/entity-lock.js';

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function periodCode(year: number, month: number): string {
  return `${year}-${pad2(month)}`;
}

export function toIsoDateOnly(value: Date | string = new Date()): string {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (ISO_DATE.test(trimmed.slice(0, 10))) {
      return trimmed.slice(0, 10);
    }
    const parsed = new Date(trimmed);
    if (Number.isNaN(parsed.getTime())) {
      throw new BadRequestException('finance.period.invalidDate');
    }
    return businessIsoDate(parsed);
  }
  if (Number.isNaN(value.getTime())) {
    throw new BadRequestException('finance.period.invalidDate');
  }
  return businessIsoDate(value);
}

export function requireIsoDate(value: unknown, field = 'date'): string {
  if (typeof value !== 'string' || !ISO_DATE.test(value.trim())) {
    throw new BadRequestException({ message: 'hr.date.invalidFormat', args: { field: field } });
  }
  const trimmed = value.trim();
  const [y, m, d] = trimmed.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) {
    throw new BadRequestException({ message: 'hr.date.invalidCalendar', args: { field: field } });
  }
  return trimmed;
}

@Injectable()
export class AccountingPeriodService {
  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(AccountingPeriodEntity)
    private readonly periods: Repository<AccountingPeriodEntity>,
  ) {}

  async list(
    tenantId: string,
    query: ListAccountingPeriodsQuery = {},
  ): Promise<AccountingPeriodDto[]> {
    const where: {
      tenantId: string;
      year?: number;
      status?: AccountingPeriodStatus;
    } = { tenantId };
    if (query.year !== undefined) {
      if (!Number.isInteger(query.year) || query.year < 1970 || query.year > 2100) {
        throw new BadRequestException('finance.period.yearRange');
      }
      where.year = query.year;
    }
    if (query.status !== undefined) {
      if (!Object.values(AccountingPeriodStatus).includes(query.status)) {
        throw new BadRequestException({
          message: 'finance.period.invalidStatus',
          args: { status: query.status },
        });
      }
      where.status = query.status;
    }
    const rows = await this.periods.find({
      where,
      order: { year: 'ASC', month: 'ASC' },
    });
    return rows.map((row) => this.toDto(row));
  }

  async ensureYear(tenantId: string, year: number): Promise<AccountingPeriodDto[]> {
    if (!Number.isInteger(year) || year < 1970 || year > 2100) {
      throw new BadRequestException('finance.period.yearRange');
    }
    await this.dataSource.transaction(async (manager) => {
      await this.ensureYearInternal(tenantId, year, manager);
    });
    return this.list(tenantId, { year });
  }

  async close(tenantId: string, periodId: string): Promise<AccountingPeriodDto> {
    return this.dataSource.transaction(async (manager) => {
      const periods = manager.getRepository(AccountingPeriodEntity);
      const row = await findOneForUpdate(manager, periods, {
        id: periodId,
        tenantId,
      });
      if (!row) {
        throw new NotFoundException('finance.period.notFound');
      }
      if (row.status === AccountingPeriodStatus.CLOSED) {
        throw new BadRequestException('finance.period.alreadyClosed');
      }
      row.status = AccountingPeriodStatus.CLOSED;
      row.closedAt = new Date();
      return this.toDto(await periods.save(row));
    });
  }

  async reopen(tenantId: string, periodId: string): Promise<AccountingPeriodDto> {
    return this.dataSource.transaction(async (manager) => {
      const periods = manager.getRepository(AccountingPeriodEntity);
      const row = await findOneForUpdate(manager, periods, {
        id: periodId,
        tenantId,
      });
      if (!row) {
        throw new NotFoundException('finance.period.notFound');
      }
      if (row.status !== AccountingPeriodStatus.CLOSED) {
        throw new BadRequestException('finance.period.onlyClosedCanReopen');
      }
      row.status = AccountingPeriodStatus.OPEN;
      row.closedAt = null;
      return this.toDto(await periods.save(row));
    });
  }

  /**
   * Ensure year periods exist and take a pessimistic lock on the month row
   * for entryDate (serializes P&L close / posting for that period).
   */
  async lockPeriodForDate(
    tenantId: string,
    dateInput: string | Date,
    manager: EntityManager,
  ): Promise<AccountingPeriodEntity> {
    const entryDate =
      typeof dateInput === 'string'
        ? requireIsoDate(dateInput, 'entryDate')
        : toIsoDateOnly(dateInput);
    const year = Number(entryDate.slice(0, 4));
    const month = Number(entryDate.slice(5, 7));
    await this.ensureYearInternal(tenantId, year, manager);
    const periods = manager.getRepository(AccountingPeriodEntity);
    const code = periodCode(year, month);
    const row = await findOneForUpdate(manager, periods, { tenantId, code });
    if (!row) {
      throw new NotFoundException({
        message: 'finance.period.notFoundByCode',
        args: { code },
      });
    }
    return row;
  }

  async assertOpenForDate(
    tenantId: string,
    dateInput: string | Date,
    manager?: EntityManager,
  ): Promise<void> {
    const entryDate =
      typeof dateInput === 'string'
        ? requireIsoDate(dateInput, 'entryDate')
        : toIsoDateOnly(dateInput);

    const run = async (mgr: EntityManager) => {
      const row = await this.lockPeriodForDate(tenantId, entryDate, mgr);
      if (row.status === AccountingPeriodStatus.CLOSED) {
        throw new BadRequestException({
          message: 'finance.period.closedCannotPost',
          args: { code: row.code, entryDate },
        });
      }
    };

    if (manager) {
      await run(manager);
      return;
    }
    await this.dataSource.transaction(async (mgr) => run(mgr));
  }

  private async ensureYearInternal(
    tenantId: string,
    year: number,
    manager: EntityManager,
  ): Promise<void> {
    const periods = manager.getRepository(AccountingPeriodEntity);
    const existing = await periods.find({ where: { tenantId, year } });
    const have = new Set(existing.map((row) => row.month));
    const toCreate: AccountingPeriodEntity[] = [];
    for (let month = 1; month <= 12; month += 1) {
      if (have.has(month)) continue;
      const startDate = `${year}-${pad2(month)}-01`;
      const endDate = `${year}-${pad2(month)}-${pad2(daysInMonth(year, month))}`;
      toCreate.push(
        periods.create({
          tenantId,
          code: periodCode(year, month),
          year,
          month,
          startDate,
          endDate,
          status: AccountingPeriodStatus.OPEN,
          closedAt: null,
        }),
      );
    }
    if (toCreate.length > 0) {
      await periods.save(toCreate);
    }
  }

  private toDto(row: AccountingPeriodEntity): AccountingPeriodDto {
    return {
      id: row.id,
      tenantId: row.tenantId,
      code: row.code,
      year: row.year,
      month: row.month,
      startDate: row.startDate,
      endDate: row.endDate,
      status: row.status,
      closedAt: row.closedAt?.toISOString() ?? null,
    };
  }
}
