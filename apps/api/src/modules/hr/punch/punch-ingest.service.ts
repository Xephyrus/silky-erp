import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, Repository } from 'typeorm';
import {
  AttendanceStatus,
  DEFAULT_PAGE_SIZE,
  EmployeeStatus,
  MAX_PAGE_SIZE,
  PunchVendorFormat,
} from '@silky/common';
import type {
  ImportPunchEventsRequest,
  ImportPunchEventsResult,
  ListPunchEventsQuery,
  PageMeta,
  PunchEventDto,
} from '@silky/contracts';
import { AttendanceRecordEntity, EmployeeEntity, PunchEventEntity } from '@silky/database';
import { isUniqueViolation } from '../../../common/db-error.util.js';
import { yearMonthOf } from '../hr-date.util.js';
import {
  PAYROLL_ACTIVE_STATUSES,
  findPayrollMonthLock,
} from '../payroll/payroll-month-lock.util.js';
import { uniqueEmployeeWorkDates, type ParsedPunchRow } from './punch-ingest.util.js';
import { PunchDeviceService } from './punch-device.service.js';
import {
  devicePunchSource,
  normalizeVendorFormat,
  parseVendorPunchPayload,
} from './punch-vendor.util.js';

@Injectable()
export class PunchIngestService {
  constructor(
    @InjectRepository(PunchEventEntity)
    private readonly punches: Repository<PunchEventEntity>,
    @InjectRepository(EmployeeEntity)
    private readonly employees: Repository<EmployeeEntity>,
    @InjectRepository(AttendanceRecordEntity)
    private readonly attendanceRecords: Repository<AttendanceRecordEntity>,
    private readonly devices: PunchDeviceService,
  ) {}

  async listPunchEvents(
    tenantId: string,
    query: ListPunchEventsQuery = {},
  ): Promise<{ items: PunchEventDto[]; meta: PageMeta }> {
    const page = Math.max(1, Number(query.page) || 1);
    const pageSize = Math.min(
      MAX_PAGE_SIZE,
      Math.max(1, Number(query.pageSize) || DEFAULT_PAGE_SIZE),
    );
    const qb = this.punches
      .createQueryBuilder('p')
      .where('p.tenantId = :tenantId', { tenantId })
      .orderBy('p.punchedAt', 'DESC')
      .addOrderBy('p.createdAt', 'DESC');
    if (query.employeeId) {
      qb.andWhere('p.employeeId = :employeeId', {
        employeeId: query.employeeId,
      });
    }
    if (query.from) {
      qb.andWhere('p.workDate >= :from', { from: query.from.trim() });
    }
    if (query.to) {
      qb.andWhere('p.workDate <= :to', { to: query.to.trim() });
    }
    const total = await qb.getCount();
    const rows = await qb
      .skip((page - 1) * pageSize)
      .take(pageSize)
      .getMany();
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

  async importPunchEvents(
    tenantId: string,
    input: ImportPunchEventsRequest,
  ): Promise<ImportPunchEventsResult> {
    let format: PunchVendorFormat;
    try {
      format = normalizeVendorFormat(input.format ?? PunchVendorFormat.GENERIC);
    } catch {
      throw new BadRequestException('hr.punch.invalidVendorFormat');
    }
    const hasRows = Array.isArray(input.rows) && input.rows.length > 0;
    const hasCsv = typeof input.csv === 'string' && input.csv.trim().length > 0;
    const hasText = typeof input.text === 'string' && input.text.trim().length > 0;
    const hasPayload = input.payload !== undefined && input.payload !== null;
    if (!hasRows && !hasCsv && !hasText && !hasPayload) {
      throw new BadRequestException('hr.punch.rowsOrCsvRequired');
    }

    const parsed = parseVendorPunchPayload(format, {
      rows: input.rows,
      csv: input.csv,
      text: input.text,
      payload: input.payload,
    });

    return this.persistParsed(tenantId, parsed.rows, parsed.errors, 'IMPORT', 'punch_import');
  }

  /**
   * Public device push: authenticate via X-Punch-Device-Token, parse by device format.
   */
  async deviceIngest(plainToken: string, body: unknown): Promise<ImportPunchEventsResult> {
    const device = await this.devices.requireActiveByToken(plainToken);
    const format = normalizeVendorFormat(device.vendorFormat);
    const envelope =
      body && typeof body === 'object' && !Array.isArray(body)
        ? (body as Record<string, unknown>)
        : null;

    const parsed = parseVendorPunchPayload(format, {
      rows: Array.isArray(envelope?.rows)
        ? (envelope!.rows as ImportPunchEventsRequest['rows'])
        : undefined,
      csv: typeof envelope?.csv === 'string' ? envelope.csv : undefined,
      text:
        typeof envelope?.text === 'string'
          ? envelope.text
          : typeof body === 'string'
            ? body
            : undefined,
      payload:
        envelope?.payload !== undefined
          ? envelope.payload
          : format === PunchVendorFormat.HIK_JSON
            ? body
            : undefined,
      body,
    });

    if (
      parsed.rows.length === 0 &&
      parsed.errors.length === 0 &&
      format === PunchVendorFormat.GENERIC
    ) {
      throw new BadRequestException('hr.punch.rowsOrCsvRequired');
    }

    return this.persistParsed(
      device.tenantId,
      parsed.rows,
      parsed.errors,
      devicePunchSource(device.code),
      'punch_device',
    );
  }

  private async persistParsed(
    tenantId: string,
    parsed: ParsedPunchRow[],
    errors: Array<{ line: number; message: string }>,
    source: string,
    attendanceNotes: string,
  ): Promise<ImportPunchEventsResult> {
    if (parsed.length === 0) {
      return {
        imported: 0,
        skipped: 0,
        attendanceUpserted: 0,
        errors,
      };
    }

    const activeEmployees = await this.employees.find({
      where: {
        tenantId,
        status: EmployeeStatus.ACTIVE,
        deletedAt: IsNull(),
      },
    });
    const byCode = new Map(activeEmployees.map((emp) => [emp.code.trim().toUpperCase(), emp]));

    const externalKeys = [
      ...new Set(parsed.map((row) => row.externalKey).filter((key): key is string => Boolean(key))),
    ];
    const existingKeys =
      externalKeys.length === 0
        ? new Set<string>()
        : new Set(
            (
              await this.punches.find({
                where: {
                  tenantId,
                  externalKey: In(externalKeys),
                },
                select: ['externalKey'],
              })
            )
              .map((row) => row.externalKey)
              .filter((key): key is string => Boolean(key)),
          );

    let imported = 0;
    let skipped = 0;
    const importedForAttendance: ParsedPunchRow[] = [];
    const monthLockCache = new Map<string, boolean>();

    for (const row of parsed) {
      const employee = byCode.get(row.employeeCode);
      if (!employee) {
        errors.push({
          line: row.line,
          message: 'hr.punch.employeeNotFoundOrInactive',
        });
        continue;
      }
      const { year, month } = yearMonthOf(row.workDate);
      const monthKey = `${year}-${month}`;
      let monthLocked = monthLockCache.get(monthKey);
      if (monthLocked === undefined) {
        const lock = await findPayrollMonthLock(
          tenantId,
          row.workDate,
          this.punches.manager,
          PAYROLL_ACTIVE_STATUSES,
        );
        monthLocked = Boolean(lock);
        monthLockCache.set(monthKey, monthLocked);
      }
      if (monthLocked) {
        errors.push({
          line: row.line,
          message: 'hr.punch.payrollMonthLock',
        });
        continue;
      }
      if (row.externalKey && existingKeys.has(row.externalKey)) {
        skipped += 1;
        continue;
      }
      try {
        await this.punches.save(
          this.punches.create({
            tenantId,
            employeeId: employee.id,
            punchedAt: row.punchedAt,
            workDate: row.workDate,
            source,
            externalKey: row.externalKey,
          }),
        );
        if (row.externalKey) {
          existingKeys.add(row.externalKey);
        }
        imported += 1;
        importedForAttendance.push(row);
      } catch (err) {
        if (isUniqueViolation(err)) {
          skipped += 1;
          continue;
        }
        errors.push({
          line: row.line,
          message: 'hr.punch.saveFailed',
        });
      }
    }

    const attendanceUpserted = await this.upsertPresentAttendance(
      tenantId,
      importedForAttendance,
      byCode,
      attendanceNotes,
    );

    return { imported, skipped, attendanceUpserted, errors };
  }

  private async upsertPresentAttendance(
    tenantId: string,
    rows: ParsedPunchRow[],
    byCode: Map<string, EmployeeEntity>,
    notes: string,
  ): Promise<number> {
    const pairs = uniqueEmployeeWorkDates(rows);
    let upserted = 0;
    for (const pair of pairs) {
      const employee = byCode.get(pair.employeeCode);
      if (!employee) continue;
      const existing = await this.attendanceRecords.findOne({
        where: {
          tenantId,
          employeeId: employee.id,
          workDate: pair.workDate,
        },
      });
      if (existing) continue;
      await this.attendanceRecords.save(
        this.attendanceRecords.create({
          tenantId,
          employeeId: employee.id,
          workDate: pair.workDate,
          status: AttendanceStatus.PRESENT,
          hours: null,
          notes,
        }),
      );
      upserted += 1;
    }
    return upserted;
  }

  private toDto(row: PunchEventEntity): PunchEventDto {
    return {
      id: row.id,
      tenantId: row.tenantId,
      employeeId: row.employeeId,
      punchedAt: row.punchedAt.toISOString(),
      workDate: row.workDate,
      source: row.source,
      externalKey: row.externalKey ?? null,
    };
  }
}
