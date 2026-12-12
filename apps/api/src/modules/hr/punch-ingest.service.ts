import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, Repository } from 'typeorm';
import {
  AttendanceStatus,
  DEFAULT_PAGE_SIZE,
  EmployeeStatus,
  MAX_PAGE_SIZE,
} from '@silky/common';
import type {
  ImportPunchEventsRequest,
  ImportPunchEventsResult,
  ListPunchEventsQuery,
  PageMeta,
  PunchEventDto,
} from '@silky/contracts';
import {
  AttendanceRecordEntity,
  EmployeeEntity,
  PunchEventEntity,
} from '@silky/database';
import {
  parsePunchCsv,
  parsePunchRowInput,
  uniqueEmployeeWorkDates,
  type ParsedPunchRow,
} from './punch-ingest.util.js';

@Injectable()
export class PunchIngestService {
  constructor(
    @InjectRepository(PunchEventEntity)
    private readonly punches: Repository<PunchEventEntity>,
    @InjectRepository(EmployeeEntity)
    private readonly employees: Repository<EmployeeEntity>,
    @InjectRepository(AttendanceRecordEntity)
    private readonly attendanceRecords: Repository<AttendanceRecordEntity>,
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
    const hasRows = Array.isArray(input.rows) && input.rows.length > 0;
    const hasCsv = typeof input.csv === 'string' && input.csv.trim().length > 0;
    if (!hasRows && !hasCsv) {
      throw new BadRequestException('hr.punch.rowsOrCsvRequired');
    }

    const errors: Array<{ line: number; message: string }> = [];
    const parsed: ParsedPunchRow[] = [];

    if (hasCsv) {
      const fromCsv = parsePunchCsv(input.csv!);
      parsed.push(...fromCsv.rows);
      errors.push(...fromCsv.errors);
    }

    if (hasRows) {
      input.rows!.forEach((row, index) => {
        const line = index + 1;
        try {
          parsed.push(parsePunchRowInput(row, line));
        } catch (err) {
          errors.push({
            line,
            message:
              err instanceof Error ? err.message : 'hr.punch.parseFailed',
          });
        }
      });
    }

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
    const byCode = new Map(
      activeEmployees.map((emp) => [emp.code.trim().toUpperCase(), emp]),
    );

    const externalKeys = [
      ...new Set(
        parsed
          .map((row) => row.externalKey)
          .filter((key): key is string => Boolean(key)),
      ),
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

    for (const row of parsed) {
      const employee = byCode.get(row.employeeCode);
      if (!employee) {
        errors.push({
          line: row.line,
          message: 'hr.punch.employeeNotFoundOrInactive',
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
            source: 'IMPORT',
            externalKey: row.externalKey,
          }),
        );
        if (row.externalKey) {
          existingKeys.add(row.externalKey);
        }
        imported += 1;
        importedForAttendance.push(row);
      } catch {
        // Race on unique externalKey
        skipped += 1;
      }
    }

    const attendanceUpserted = await this.upsertPresentAttendance(
      tenantId,
      importedForAttendance,
      byCode,
    );

    return { imported, skipped, attendanceUpserted, errors };
  }

  private async upsertPresentAttendance(
    tenantId: string,
    rows: ParsedPunchRow[],
    byCode: Map<string, EmployeeEntity>,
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
          notes: 'punch_import',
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
