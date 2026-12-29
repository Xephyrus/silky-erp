import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import type { CreateHrHolidayRequest, HrHolidayDto, ListHrHolidaysQuery } from '@silky/contracts';
import { HrHolidayEntity } from '@silky/database';
import { isUniqueViolation } from '../../../common/db-error.util.js';

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function requireIsoDate(value: string): string {
  const v = String(value ?? '').trim();
  const parsed = new Date(`${v}T00:00:00.000Z`);
  if (
    !ISO_DATE.test(v) ||
    Number.isNaN(parsed.getTime()) ||
    parsed.toISOString().slice(0, 10) !== v
  ) {
    throw new BadRequestException('hr.holiday.invalidDate');
  }
  return v;
}

@Injectable()
export class HrHolidayService {
  constructor(
    @InjectRepository(HrHolidayEntity)
    private readonly holidays: Repository<HrHolidayEntity>,
  ) {}

  async list(tenantId: string, query: ListHrHolidaysQuery = {}): Promise<HrHolidayDto[]> {
    const from = query.from ? requireIsoDate(query.from) : null;
    const to = query.to ? requireIsoDate(query.to) : null;
    if (from && to && from > to) {
      throw new BadRequestException('hr.holiday.invalidRange');
    }
    const rows = await this.holidays.find({
      where: { tenantId },
      order: { holidayDate: 'ASC' },
    });
    return rows
      .filter((row) => (!from || row.holidayDate >= from) && (!to || row.holidayDate <= to))
      .map((row) => this.toDto(row));
  }

  async create(tenantId: string, input: CreateHrHolidayRequest): Promise<HrHolidayDto> {
    const holidayDate = requireIsoDate(input.holidayDate);
    const name = String(input.name ?? '').trim() || holidayDate;
    if (name.length > 120) {
      throw new BadRequestException('hr.holiday.nameTooLong');
    }
    try {
      const saved = await this.holidays.save(this.holidays.create({ tenantId, holidayDate, name }));
      return this.toDto(saved);
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw new BadRequestException('hr.holiday.exists');
      }
      throw err;
    }
  }

  async delete(tenantId: string, id: string): Promise<void> {
    const row = await this.holidays.findOne({ where: { id, tenantId } });
    if (!row) {
      throw new NotFoundException('hr.holiday.notFound');
    }
    await this.holidays.remove(row);
  }

  /** Set of holiday dates (ISO) within an inclusive range, for shift comparison. */
  async dateSet(tenantId: string, from: string, to: string): Promise<Set<string>> {
    const rows = await this.holidays
      .createQueryBuilder('h')
      .where('h.tenantId = :tenantId', { tenantId })
      .andWhere('h.holidayDate >= :from', { from })
      .andWhere('h.holidayDate <= :to', { to })
      .select(['h.holidayDate'])
      .getMany();
    return new Set(rows.map((row) => row.holidayDate));
  }

  private toDto(row: HrHolidayEntity): HrHolidayDto {
    return {
      id: row.id,
      tenantId: row.tenantId,
      holidayDate: row.holidayDate,
      name: row.name,
    };
  }
}
