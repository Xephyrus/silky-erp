import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, Not, Repository } from 'typeorm';
import {
  DEFAULT_PAGE_SIZE,
  LeaveRequestStatus,
  LeaveType,
  MAX_PAGE_SIZE,
  OvertimeRequestStatus,
  PayrollRunStatus,
  WorkOrderOperationStatus,
} from '@silky/common';
import type {
  CreatePayrollRunRequest,
  ListPayrollRunsQuery,
  PageMeta,
  PayoutPayrollRunRequest,
  PayrollLineDto,
  PayrollPayoutEventDto,
  PayrollRunDto,
} from '@silky/contracts';
import {
  BankAccountEntity,
  EmployeeEntity,
  LeaveRequestEntity,
  OvertimeRequestEntity,
  PayrollLineEntity,
  PayrollRunEntity,
  TenantEntity,
  WorkOrderOperationEntity,
} from '@silky/database';
import { isUniqueViolation } from '../../../common/db-error.util.js';
import { nextDocumentNumber } from '../../../common/document-number.js';
import { findOneForUpdate } from '../../../common/entity-lock.js';
import { businessIsoDate } from '../../../common/business-date.js';
import { requireIsoDate, toIsoDateOnly } from '../../finance/periods/accounting-period.service.js';
import { GlService } from '../../finance/gl/gl.service.js';
import { round4 } from '../hr-date.util.js';
import { WorkShiftService } from '../shifts/work-shift.service.js';
import { PayrollGlMappingService } from './payroll-gl-mapping.service.js';
import {
  capEmployeeContributions,
  contributionAmount,
  daysInCalendarMonth,
  grossPay,
  inclusiveCalendarDays,
  isPayrollEligible,
  minutesToPayrollHours,
  netPay,
  overtimePay,
  commissionPay,
  piecePay,
  productionPay,
  prorateBaseSalaryForMonth,
  resolveContributionBase,
  shiftAnomalyDeduction,
  unpaidLeaveDeduction,
} from './payroll-math.util.js';
import { aggregateShiftAnomalyMinutes, type LeaveDateRange } from './shift-anomaly-payroll.util.js';

function payrollPeriodKey(year: number, month: number): string {
  return `${year}-${String(month).padStart(2, '0')}`;
}

function previousIsoDate(isoDate: string): string {
  const date = new Date(`${isoDate}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() - 1);
  return date.toISOString().slice(0, 10);
}

@Injectable()
export class PayrollService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly glService: GlService,
    private readonly payrollGlMappings: PayrollGlMappingService,
    private readonly workShifts: WorkShiftService,
    @InjectRepository(PayrollRunEntity)
    private readonly payrollRuns: Repository<PayrollRunEntity>,
    @InjectRepository(PayrollLineEntity)
    private readonly payrollLines: Repository<PayrollLineEntity>,
    @InjectRepository(EmployeeEntity)
    private readonly employees: Repository<EmployeeEntity>,
    @InjectRepository(LeaveRequestEntity)
    private readonly leaveRequests: Repository<LeaveRequestEntity>,
    @InjectRepository(OvertimeRequestEntity)
    private readonly overtimeRequests: Repository<OvertimeRequestEntity>,
    @InjectRepository(WorkOrderOperationEntity)
    private readonly workOrderOps: Repository<WorkOrderOperationEntity>,
    @InjectRepository(BankAccountEntity)
    private readonly bankAccounts: Repository<BankAccountEntity>,
  ) {}

  async list(
    tenantId: string,
    query: ListPayrollRunsQuery = {},
  ): Promise<{ items: PayrollRunDto[]; meta: PageMeta }> {
    const page = Math.max(1, Number(query.page) || 1);
    const pageSize = Math.min(
      MAX_PAGE_SIZE,
      Math.max(1, Number(query.pageSize) || DEFAULT_PAGE_SIZE),
    );
    const qb = this.payrollRuns
      .createQueryBuilder('pr')
      .where('pr.tenantId = :tenantId', { tenantId });
    if (query.year != null) {
      qb.andWhere('pr.year = :year', { year: Number(query.year) });
    }
    if (query.month != null) {
      qb.andWhere('pr.month = :month', { month: Number(query.month) });
    }
    if (query.status) {
      if (!Object.values(PayrollRunStatus).includes(query.status)) {
        throw new BadRequestException({
          message: 'hr.payroll.invalidStatus',
          args: { status: query.status },
        });
      }
      qb.andWhere('pr.status = :status', { status: query.status });
    }
    qb.orderBy('pr.year', 'DESC').addOrderBy('pr.month', 'DESC').addOrderBy('pr.createdAt', 'DESC');
    const total = await qb.getCount();
    const rows = await qb
      .skip((page - 1) * pageSize)
      .take(pageSize)
      .getMany();
    const runIds = rows.map((row) => row.id);
    const allLines =
      runIds.length === 0
        ? []
        : await this.payrollLines.find({
            where: { tenantId, payrollRunId: In(runIds) },
            order: { createdAt: 'ASC' },
          });
    const linesByRunId = new Map<string, typeof allLines>();
    for (const line of allLines) {
      const bucket = linesByRunId.get(line.payrollRunId);
      if (bucket) {
        bucket.push(line);
      } else {
        linesByRunId.set(line.payrollRunId, [line]);
      }
    }
    const items = await Promise.all(
      rows.map((row) => this.toDto(row, this.payrollLines, linesByRunId.get(row.id) ?? [])),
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

  async get(tenantId: string, id: string): Promise<PayrollRunDto> {
    const row = await this.payrollRuns.findOne({ where: { id, tenantId } });
    if (!row) throw new NotFoundException('hr.payroll.notFound');
    return this.toDto(row, this.payrollLines);
  }

  async create(tenantId: string, input: CreatePayrollRunRequest): Promise<PayrollRunDto> {
    const year = this.requireYear(input.year);
    const month = this.requireMonth(input.month);

    return this.dataSource.transaction(async (manager) => {
      const runs = manager.getRepository(PayrollRunEntity);
      const linesRepo = manager.getRepository(PayrollLineEntity);
      const existing = await runs.findOne({
        where: {
          tenantId,
          year,
          month,
          status: Not(PayrollRunStatus.CANCELLED),
        },
      });
      if (existing) {
        throw new BadRequestException({
          message: 'hr.payroll.activeExists',
          args: { year, month: String(month).padStart(2, '0') },
        });
      }

      const periodKey = payrollPeriodKey(year, month);
      let run: PayrollRunEntity;
      try {
        run = await runs.save(
          runs.create({
            tenantId,
            number: nextDocumentNumber('PR'),
            year,
            month,
            activePeriodKey: periodKey,
            status: PayrollRunStatus.DRAFT,
            postedAt: null,
            paidAt: null,
            paidAmount: '0',
            bankAccountId: null,
            payoutEventSeq: 0,
            payoutNotes: null,
          }),
        );
      } catch (err) {
        if (isUniqueViolation(err)) {
          throw new ConflictException({
            message: 'hr.payroll.activeExistsPeriod',
            args: { period: periodKey },
          });
        }
        throw err;
      }
      await this.buildLines(tenantId, run, manager);
      return this.toDto(run, linesRepo, undefined, manager);
    });
  }

  async recalculate(tenantId: string, id: string): Promise<PayrollRunDto> {
    return this.dataSource.transaction(async (manager) => {
      const runs = manager.getRepository(PayrollRunEntity);
      const linesRepo = manager.getRepository(PayrollLineEntity);
      const run = await findOneForUpdate(manager, runs, { id, tenantId });
      if (!run) throw new NotFoundException('hr.payroll.notFound');
      if (run.status !== PayrollRunStatus.DRAFT) {
        throw new BadRequestException('hr.payroll.onlyDraftRecalculate');
      }
      await linesRepo.delete({ payrollRunId: run.id, tenantId });
      await this.buildLines(tenantId, run, manager);
      return this.toDto(run, linesRepo, undefined, manager);
    });
  }

  async post(tenantId: string, id: string): Promise<PayrollRunDto> {
    return this.dataSource.transaction(async (manager) => {
      const runs = manager.getRepository(PayrollRunEntity);
      const linesRepo = manager.getRepository(PayrollLineEntity);
      const run = await findOneForUpdate(manager, runs, { id, tenantId });
      if (!run) throw new NotFoundException('hr.payroll.notFound');
      if (run.status !== PayrollRunStatus.DRAFT) {
        throw new BadRequestException({
          message: 'hr.payroll.cannotPost',
          args: { status: run.status },
        });
      }
      const lines = await linesRepo.find({
        where: { payrollRunId: run.id, tenantId },
      });
      if (lines.length === 0) {
        throw new BadRequestException('hr.payroll.noLines');
      }
      const totals = this.sumLineTotals(lines);
      const mapping = await this.payrollGlMappings.requireMapping(tenantId, manager);
      // The first posting keeps the legacy bare run id. A reversed journal stays
      // POSTED, so a repost after unpost must use a new source id or the GL would
      // skip the accrual. Later postings increment `${id}#${seq}`.
      const currentAccrualSeq = Math.max(0, Math.trunc(Number(run.accrualEventSeq ?? 0)) || 0);
      let accrualSeq = currentAccrualSeq;
      let accrualSourceId = run.id;
      if (currentAccrualSeq > 0) {
        accrualSeq = currentAccrualSeq + 1;
        accrualSourceId = `${run.id}#${accrualSeq}`;
      } else {
        const priorAccrual = await this.glService.findDocumentJournalSnapshot(
          tenantId,
          'payroll_run',
          run.id,
          manager,
        );
        if (priorAccrual?.reversed) {
          accrualSeq = 1;
          accrualSourceId = `${run.id}#1`;
        }
      }
      await this.glService.postPayrollRunAccrual(
        tenantId,
        {
          id: run.id,
          sourceId: accrualSourceId,
          number: run.number,
          year: run.year,
          month: run.month,
          grossPay: totals.grossPay,
          netPay: totals.netPay,
          employerContribution: totals.employerContribution,
          employeeWithholding: totals.employeeWithholding,
          expenseAccountId: mapping.expenseAccountId,
          wagesPayableAccountId: mapping.wagesPayableAccountId,
          socialPayableAccountId: mapping.socialPayableAccountId,
        },
        manager,
      );
      run.accrualEventSeq = accrualSeq;
      run.status = PayrollRunStatus.POSTED;
      run.postedAt = new Date();
      const saved = await runs.save(run);
      return this.toDto(saved, linesRepo, lines, manager);
    });
  }

  async cancel(tenantId: string, id: string): Promise<PayrollRunDto> {
    return this.dataSource.transaction(async (manager) => {
      const runs = manager.getRepository(PayrollRunEntity);
      const linesRepo = manager.getRepository(PayrollLineEntity);
      const run = await findOneForUpdate(manager, runs, { id, tenantId });
      if (!run) throw new NotFoundException('hr.payroll.notFound');
      if (run.status !== PayrollRunStatus.DRAFT) {
        throw new BadRequestException('hr.payroll.onlyDraftCancel');
      }
      run.status = PayrollRunStatus.CANCELLED;
      run.activePeriodKey = null;
      const saved = await runs.save(run);
      return this.toDto(saved, linesRepo, undefined, manager);
    });
  }

  async payout(
    tenantId: string,
    id: string,
    input: PayoutPayrollRunRequest = {},
  ): Promise<PayrollRunDto> {
    return this.dataSource.transaction(async (manager) => {
      const runs = manager.getRepository(PayrollRunEntity);
      const linesRepo = manager.getRepository(PayrollLineEntity);
      const banks = manager.getRepository(BankAccountEntity);
      const run = await findOneForUpdate(manager, runs, { id, tenantId });
      if (!run) throw new NotFoundException('hr.payroll.notFound');
      if (run.status === PayrollRunStatus.PAID) {
        throw new BadRequestException('hr.payroll.alreadyPaid');
      }
      if (
        run.status !== PayrollRunStatus.POSTED &&
        run.status !== PayrollRunStatus.PARTIALLY_PAID
      ) {
        throw new BadRequestException({
          message: 'hr.payroll.cannotPayout',
          args: { status: run.status },
        });
      }
      const lines = await linesRepo.find({
        where: { payrollRunId: run.id, tenantId },
      });
      if (lines.length === 0) {
        throw new BadRequestException('hr.payroll.noLines');
      }
      const totals = this.sumLineTotals(lines);
      const alreadyPaid = round4(Number(run.paidAmount ?? 0));
      const remaining = round4(totals.netPay - alreadyPaid);
      if (!(remaining > 0)) {
        throw new BadRequestException('hr.payroll.alreadyPaid');
      }

      let payoutAmount = remaining;
      if (input.amount !== undefined && input.amount !== null) {
        const raw = Number(input.amount);
        if (!Number.isFinite(raw) || raw <= 0) {
          throw new BadRequestException('hr.payroll.payoutAmountPositive');
        }
        payoutAmount = round4(raw);
        if (payoutAmount - remaining > 1e-9) {
          throw new BadRequestException({
            message: 'hr.payroll.payoutExceedsOpen',
            args: { amount: payoutAmount, open: remaining },
          });
        }
      }

      let creditAccountId: string | undefined;
      let bankAccountId: string | null = run.bankAccountId ?? null;
      const requestedBankId =
        input.bankAccountId != null && String(input.bankAccountId).trim()
          ? String(input.bankAccountId).trim()
          : bankAccountId;
      if (requestedBankId) {
        const bank = await banks.findOne({
          where: { id: requestedBankId, tenantId },
        });
        if (!bank) {
          throw new NotFoundException('finance.bank.accountNotFound');
        }
        if (!bank.isActive) {
          throw new BadRequestException('finance.bank.accountInactive');
        }
        const tenant = await manager.getRepository(TenantEntity).findOne({
          where: { id: tenantId },
        });
        const baseCurrency = tenant?.baseCurrency || 'CNY';
        if (bank.currency && bank.currency !== baseCurrency) {
          throw new BadRequestException('hr.payroll.payoutBankBaseCurrencyOnly');
        }
        creditAccountId = bank.glAccountId;
        bankAccountId = bank.id;
      }

      const entryDate =
        input.entryDate != null && String(input.entryDate).trim() !== ''
          ? requireIsoDate(input.entryDate, 'entryDate')
          : toIsoDateOnly(new Date());
      const nextSeq = Number(run.payoutEventSeq ?? 0) + 1;
      const sourceId = `${run.id}#${nextSeq}`;
      const mapping = await this.payrollGlMappings.requireMapping(tenantId, manager);
      await this.glService.postPayrollRunPayout(
        tenantId,
        {
          id: run.id,
          number: run.number,
          amount: payoutAmount,
          sourceId,
          wagesPayableAccountId: mapping.wagesPayableAccountId,
          creditAccountId,
          entryDate,
        },
        manager,
      );

      const notes = input.notes == null ? null : String(input.notes).trim() || null;
      if (notes && notes.length > 500) {
        throw new BadRequestException('hr.payroll.notesTooLong');
      }

      const newPaid = round4(alreadyPaid + payoutAmount);
      run.paidAmount = String(newPaid);
      run.payoutEventSeq = nextSeq;
      run.bankAccountId = bankAccountId;
      run.paidAt = new Date();
      if (notes !== null) {
        run.payoutNotes = notes;
      }
      run.status =
        newPaid + 1e-9 >= totals.netPay ? PayrollRunStatus.PAID : PayrollRunStatus.PARTIALLY_PAID;
      const saved = await runs.save(run);
      return this.toDto(saved, linesRepo, lines, manager);
    });
  }

  async reversePayout(tenantId: string, id: string, seq: number): Promise<PayrollRunDto> {
    const seqInt = Math.trunc(Number(seq));
    if (!Number.isFinite(seqInt) || seqInt < 1) {
      throw new BadRequestException('hr.payroll.payoutSeqInvalid');
    }
    return this.dataSource.transaction(async (manager) => {
      const runs = manager.getRepository(PayrollRunEntity);
      const linesRepo = manager.getRepository(PayrollLineEntity);
      const run = await findOneForUpdate(manager, runs, { id, tenantId });
      if (!run) throw new NotFoundException('hr.payroll.notFound');
      if (
        run.status !== PayrollRunStatus.POSTED &&
        run.status !== PayrollRunStatus.PARTIALLY_PAID &&
        run.status !== PayrollRunStatus.PAID
      ) {
        throw new BadRequestException({
          message: 'hr.payroll.cannotReversePayoutStatus',
          args: { status: run.status },
        });
      }

      const maxSeq = Number(run.payoutEventSeq ?? 0);
      if (seqInt > maxSeq) {
        throw new BadRequestException({
          message: 'hr.payroll.payoutSeqNotFound',
          args: { seq: seqInt },
        });
      }

      const lastActive = await this.findLastActivePayoutSeq(tenantId, run.id, maxSeq, manager);
      if (lastActive <= 0) {
        throw new BadRequestException('hr.payroll.noActivePayoutToReverse');
      }
      if (seqInt !== lastActive) {
        throw new BadRequestException({
          message: 'hr.payroll.payoutReverseMustLifo',
          args: { seq: seqInt, expected: lastActive },
        });
      }

      const sourceId = `${run.id}#${seqInt}`;
      const snap = await this.glService.findDocumentJournalSnapshot(
        tenantId,
        'payroll_run_payout',
        sourceId,
        manager,
      );
      if (!snap || snap.reversed) {
        throw new BadRequestException({
          message: 'hr.payroll.payoutSeqNotFound',
          args: { seq: seqInt },
        });
      }
      const amount = round4(snap.amount);
      if (!(amount > 0)) {
        throw new BadRequestException('hr.payroll.payoutAmountPositive');
      }

      const alreadyPaid = round4(Number(run.paidAmount ?? 0));
      if (amount > alreadyPaid + 1e-9) {
        throw new BadRequestException('hr.payroll.payoutReverseInconsistent');
      }
      const newPaid = round4(alreadyPaid - amount);
      run.paidAmount = String(newPaid);
      if (newPaid <= 1e-9) {
        run.paidAmount = '0';
        run.paidAt = null;
        run.status = PayrollRunStatus.POSTED;
      } else {
        run.status = PayrollRunStatus.PARTIALLY_PAID;
      }

      await this.glService.reverseJournalForDocument(
        tenantId,
        'payroll_run_payout',
        sourceId,
        manager,
      );
      const saved = await runs.save(run);
      return this.toDto(saved, linesRepo, undefined, manager);
    });
  }

  async unpost(tenantId: string, id: string): Promise<PayrollRunDto> {
    return this.dataSource.transaction(async (manager) => {
      const runs = manager.getRepository(PayrollRunEntity);
      const linesRepo = manager.getRepository(PayrollLineEntity);
      const run = await findOneForUpdate(manager, runs, { id, tenantId });
      if (!run) throw new NotFoundException('hr.payroll.notFound');
      if (run.status !== PayrollRunStatus.POSTED) {
        throw new BadRequestException({
          message: 'hr.payroll.cannotUnpostStatus',
          args: { status: run.status },
        });
      }
      if (round4(Number(run.paidAmount ?? 0)) > 1e-9) {
        throw new BadRequestException('hr.payroll.cannotUnpostWithPayouts');
      }
      // Legacy rows (seq 0) posted before event versioning with the bare run id.
      const accrualSeq = Math.max(0, Math.trunc(Number(run.accrualEventSeq ?? 0)) || 0);
      const accrualSourceId = accrualSeq > 0 ? `${run.id}#${accrualSeq}` : run.id;
      const reversed = await this.glService.reverseJournalForDocument(
        tenantId,
        'payroll_run',
        accrualSourceId,
        manager,
      );
      if (!reversed) {
        throw new BadRequestException('hr.payroll.accrualJournalMissing');
      }
      run.status = PayrollRunStatus.DRAFT;
      run.postedAt = null;
      const saved = await runs.save(run);
      return this.toDto(saved, linesRepo, undefined, manager);
    });
  }

  private async findLastActivePayoutSeq(
    tenantId: string,
    runId: string,
    maxSeq: number,
    manager: EntityManager,
  ): Promise<number> {
    for (let seq = maxSeq; seq >= 1; seq--) {
      const snap = await this.glService.findDocumentJournalSnapshot(
        tenantId,
        'payroll_run_payout',
        `${runId}#${seq}`,
        manager,
      );
      if (snap && !snap.reversed) return seq;
    }
    return 0;
  }

  private async loadPayoutEvents(
    tenantId: string,
    runId: string,
    payoutEventSeq: number,
    manager: EntityManager,
  ): Promise<PayrollPayoutEventDto[]> {
    const events: PayrollPayoutEventDto[] = [];
    const maxSeq = Math.max(0, Math.trunc(Number(payoutEventSeq) || 0));
    for (let seq = 1; seq <= maxSeq; seq++) {
      const snap = await this.glService.findDocumentJournalSnapshot(
        tenantId,
        'payroll_run_payout',
        `${runId}#${seq}`,
        manager,
      );
      if (!snap) continue;
      events.push({
        seq,
        amount: snap.amount,
        reversed: snap.reversed,
        paidAt: snap.postedAt ? snap.postedAt.toISOString() : null,
        entryDate: snap.entryDate ?? null,
      });
    }
    return events;
  }

  private async buildLines(
    tenantId: string,
    run: PayrollRunEntity,
    manager: EntityManager,
  ): Promise<void> {
    const employees = manager.getRepository(EmployeeEntity);
    const leaves = manager.getRepository(LeaveRequestEntity);
    const overtime = manager.getRepository(OvertimeRequestEntity);
    const opsRepo = manager.getRepository(WorkOrderOperationEntity);
    const linesRepo = manager.getRepository(PayrollLineEntity);

    const staff = await employees.find({
      where: { tenantId },
      order: { code: 'ASC' },
    });

    const monthPrefix = `${run.year}-${String(run.month).padStart(2, '0')}`;
    const monthStart = `${monthPrefix}-01`;
    const monthEnd = this.lastDayOfMonth(run.year, run.month);

    const eligible = staff.filter((row) => {
      const hasBase = row.baseSalary != null && Number(row.baseSalary) > 0;
      const hasPiece = row.pieceRate != null && Number(row.pieceRate) > 0;
      if (!hasBase && !hasPiece) {
        return false;
      }
      return isPayrollEligible({
        status: row.status,
        hireDate: row.hireDate ?? null,
        terminationDate: row.terminationDate ?? null,
        monthStart,
        monthEnd,
      });
    });
    if (eligible.length === 0) {
      throw new BadRequestException('hr.payroll.noEligibleEmployees');
    }

    const approvedLeaves = await leaves.find({
      where: {
        tenantId,
        status: LeaveRequestStatus.APPROVED,
      },
    });
    const approvedUnpaidLeaves = approvedLeaves.filter((row) => row.leaveType === LeaveType.UNPAID);
    const approvedOt = await overtime.find({
      where: {
        tenantId,
        status: OvertimeRequestStatus.APPROVED,
      },
    });

    const reportedOps = await opsRepo
      .createQueryBuilder('op')
      .where('op.tenantId = :tenantId', { tenantId })
      .andWhere('op.status = :status', {
        status: WorkOrderOperationStatus.DONE,
      })
      .andWhere('op.employeeId IS NOT NULL')
      .andWhere('op.completedAt IS NOT NULL')
      .andWhere('op.completedAt >= :monthStart', { monthStart })
      .andWhere('op.completedAt <= :monthEnd', { monthEnd })
      .getMany();
    const productionMinutesByEmployee = new Map<string, number>();
    const pieceQuantityByEmployee = new Map<string, number>();
    for (const op of reportedOps) {
      const empId = op.employeeId;
      if (!empId) continue;
      const minutes = Math.max(0, Number(op.actualMinutes) || 0);
      productionMinutesByEmployee.set(
        empId,
        (productionMinutesByEmployee.get(empId) ?? 0) + minutes,
      );
      pieceQuantityByEmployee.set(empId, (pieceQuantityByEmployee.get(empId) ?? 0) + 1);
    }

    const shiftRows = await this.workShifts.compareRangeForEmployees(
      tenantId,
      monthStart,
      monthEnd,
      eligible,
      {
        clipToEmployment: true,
        maxDate: previousIsoDate(businessIsoDate(new Date())),
      },
    );
    const leaveRangesByEmployee = new Map<string, LeaveDateRange[]>();
    for (const row of approvedLeaves) {
      const list = leaveRangesByEmployee.get(row.employeeId) ?? [];
      list.push({
        startDate: row.startDate,
        endDate: row.endDate,
        days: Number(row.days),
        session: row.daySession,
      });
      leaveRangesByEmployee.set(row.employeeId, list);
    }
    const anomalyMinutesByEmployee = aggregateShiftAnomalyMinutes({
      rows: shiftRows,
      leaveRangesByEmployee,
    });

    const created: PayrollLineEntity[] = [];
    for (const emp of eligible) {
      const fullBase = Number(emp.baseSalary ?? 0);
      const empPieceRate = Number(emp.pieceRate ?? 0);
      const empCommissionRate = Number(emp.commissionRate ?? 0);
      const proratedBase = prorateBaseSalaryForMonth({
        baseSalary: fullBase,
        hireDate: emp.hireDate ?? null,
        terminationDate: emp.terminationDate ?? null,
        year: run.year,
        month: run.month,
      });
      const otHours = round4(
        approvedOt
          .filter(
            (row) =>
              row.employeeId === emp.id && row.workDate >= monthStart && row.workDate <= monthEnd,
          )
          .reduce((sum, row) => sum + Number(row.hours), 0),
      );
      let unpaidDays = 0;
      for (const row of approvedUnpaidLeaves) {
        if (row.employeeId !== emp.id) continue;
        if (row.endDate < monthStart || row.startDate > monthEnd) continue;
        const spanDays = inclusiveCalendarDays(row.startDate, row.endDate);
        const overlapDays = inclusiveCalendarDays(
          row.startDate > monthStart ? row.startDate : monthStart,
          row.endDate < monthEnd ? row.endDate : monthEnd,
        );
        if (spanDays > 0 && overlapDays > 0) {
          unpaidDays += Number(row.days) * (overlapDays / spanDays);
        }
      }
      unpaidDays = round4(unpaidDays);
      const prodHours = minutesToPayrollHours(productionMinutesByEmployee.get(emp.id) ?? 0);
      const pieceQty = pieceQuantityByEmployee.get(emp.id) ?? 0;
      const anomalyMinutes = round4(anomalyMinutesByEmployee.get(emp.id) ?? 0);
      // OT / unpaid / production / anomaly rates use full monthly base; line stores prorated base.
      const otPay = overtimePay(fullBase, otHours);
      const leaveDeduction = unpaidLeaveDeduction(
        fullBase,
        unpaidDays,
        daysInCalendarMonth(run.year, run.month),
      );
      const anomalyDeduction = shiftAnomalyDeduction(fullBase, anomalyMinutes);
      const prodPay = productionPay(fullBase, prodHours);
      const piecePayAmt = piecePay(empPieceRate, pieceQty);
      const commissionPayAmt = commissionPay(prodPay, empCommissionRate);
      const gross = grossPay(
        proratedBase,
        otPay,
        leaveDeduction,
        prodPay,
        piecePayAmt,
        commissionPayAmt,
        anomalyDeduction,
      );
      const contribBase = resolveContributionBase(
        emp.contributionBase == null ? null : Number(emp.contributionBase),
        fullBase,
      );
      const empSi = contributionAmount(contribBase, Number(emp.siEmployeeRate ?? 0));
      const erSi = contributionAmount(contribBase, Number(emp.siEmployerRate ?? 0));
      const empHf = contributionAmount(contribBase, Number(emp.hfEmployeeRate ?? 0));
      const erHf = contributionAmount(contribBase, Number(emp.hfEmployerRate ?? 0));
      const capped = capEmployeeContributions(gross, empSi, empHf);
      const net = netPay(gross, capped.employeeSi, capped.employeeHf);
      created.push(
        linesRepo.create({
          tenantId,
          payrollRunId: run.id,
          employeeId: emp.id,
          baseSalary: String(round4(proratedBase)),
          overtimeHours: String(otHours),
          overtimePay: String(otPay),
          unpaidLeaveDays: String(unpaidDays),
          unpaidLeaveDeduction: String(leaveDeduction),
          productionHours: String(prodHours),
          productionPay: String(prodPay),
          pieceQuantity: String(round4(pieceQty)),
          piecePay: String(piecePayAmt),
          commissionPay: String(commissionPayAmt),
          shiftAnomalyMinutes: String(anomalyMinutes),
          shiftAnomalyDeduction: String(anomalyDeduction),
          grossPay: String(gross),
          employeeSi: String(capped.employeeSi),
          employerSi: String(erSi),
          employeeHf: String(capped.employeeHf),
          employerHf: String(erHf),
          netPay: String(net),
        }),
      );
    }
    await linesRepo.save(created);
  }

  private lastDayOfMonth(year: number, month: number): string {
    const day = new Date(Date.UTC(year, month, 0)).getUTCDate();
    return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  }

  private requireYear(value: unknown): number {
    const n = Number(value);
    if (!Number.isInteger(n) || n < 2000 || n > 2100) {
      throw new BadRequestException('hr.payroll.yearRange');
    }
    return n;
  }

  private requireMonth(value: unknown): number {
    const n = Number(value);
    if (!Number.isInteger(n) || n < 1 || n > 12) {
      throw new BadRequestException('hr.payroll.monthRange');
    }
    return n;
  }

  private sumLineTotals(lines: PayrollLineEntity[]): {
    grossPay: number;
    netPay: number;
    employerContribution: number;
    employeeWithholding: number;
  } {
    let gross = 0;
    let net = 0;
    let employer = 0;
    let employeeWithholding = 0;
    for (const line of lines) {
      gross = round4(gross + Number(line.grossPay));
      const lineNet =
        line.netPay != null && String(line.netPay) !== ''
          ? Number(line.netPay)
          : Number(line.grossPay);
      net = round4(net + lineNet);
      employer = round4(employer + Number(line.employerSi ?? 0) + Number(line.employerHf ?? 0));
      employeeWithholding = round4(
        employeeWithholding + Number(line.employeeSi ?? 0) + Number(line.employeeHf ?? 0),
      );
    }
    return {
      grossPay: gross,
      netPay: net,
      employerContribution: employer,
      employeeWithholding,
    };
  }

  private async toDto(
    row: PayrollRunEntity,
    linesRepo: Repository<PayrollLineEntity>,
    lines?: PayrollLineEntity[],
    manager?: EntityManager,
  ): Promise<PayrollRunDto> {
    const resolved =
      lines ??
      (await linesRepo.find({
        where: { payrollRunId: row.id, tenantId: row.tenantId },
        order: { createdAt: 'ASC' },
      }));
    const totals = this.sumLineTotals(resolved);
    const paidAmount = round4(Number(row.paidAmount ?? 0));
    const em = manager ?? this.dataSource.manager;
    const payouts = await this.loadPayoutEvents(
      row.tenantId,
      row.id,
      Number(row.payoutEventSeq ?? 0),
      em,
    );
    return {
      id: row.id,
      tenantId: row.tenantId,
      number: row.number,
      year: row.year,
      month: row.month,
      status: row.status,
      postedAt: row.postedAt ? row.postedAt.toISOString() : null,
      paidAt: row.paidAt ? row.paidAt.toISOString() : null,
      grossPay: totals.grossPay,
      netPay: totals.netPay,
      employerContribution: totals.employerContribution,
      paidAmount,
      openAmount: round4(Math.max(0, totals.netPay - paidAmount)),
      payoutEventSeq: Number(row.payoutEventSeq ?? 0),
      bankAccountId: row.bankAccountId ?? null,
      payoutNotes: row.payoutNotes ?? null,
      payouts,
      lines: resolved.map((line) => this.toLineDto(line)),
    };
  }

  private toLineDto(line: PayrollLineEntity): PayrollLineDto {
    const gross = Number(line.grossPay);
    const employeeSi = Number(line.employeeSi ?? 0);
    const employerSi = Number(line.employerSi ?? 0);
    const employeeHf = Number(line.employeeHf ?? 0);
    const employerHf = Number(line.employerHf ?? 0);
    const net =
      line.netPay != null && String(line.netPay) !== ''
        ? Number(line.netPay)
        : netPay(gross, employeeSi, employeeHf);
    return {
      id: line.id,
      employeeId: line.employeeId,
      baseSalary: Number(line.baseSalary),
      overtimeHours: Number(line.overtimeHours),
      overtimePay: Number(line.overtimePay),
      unpaidLeaveDays: Number(line.unpaidLeaveDays),
      unpaidLeaveDeduction: Number(line.unpaidLeaveDeduction),
      productionHours: Number(line.productionHours ?? 0),
      productionPay: Number(line.productionPay ?? 0),
      pieceQuantity: Number(line.pieceQuantity ?? 0),
      piecePay: Number(line.piecePay ?? 0),
      commissionPay: Number(line.commissionPay ?? 0),
      shiftAnomalyMinutes: Number(line.shiftAnomalyMinutes ?? 0),
      shiftAnomalyDeduction: Number(line.shiftAnomalyDeduction ?? 0),
      grossPay: gross,
      employeeSi,
      employerSi,
      employeeHf,
      employerHf,
      netPay: net,
    };
  }
}
