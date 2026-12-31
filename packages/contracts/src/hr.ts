import type {
  AttendanceStatus,
  EmployeeStatus,
  LeaveAccrualMode,
  LeaveDaySession,
  LeaveRequestStatus,
  LeaveType,
  OvertimeRequestStatus,
  PayrollRunStatus,
} from '@silky/common';
import type { ListMasterQuery, PageQuery, TenantScoped } from './common.js';

export interface EmployeeDto extends TenantScoped {
  id: string;
  code: string;
  name: string;
  organizationId: string;
  userId: string | null;
  status: EmployeeStatus;
  hireDate: string | null;
  terminationDate: string | null;
  phone: string | null;
  email: string | null;
  notes: string | null;
  /** Monthly base salary; null/0 with no pieceRate = excluded from payroll. */
  baseSalary: number | null;
  /** Pay per DONE WO operation; null/0 = no piece pay. */
  pieceRate: number | null;
  /** Percent 0–100 of productionPay; null/0 = no commission. */
  commissionRate: number | null;
  /** SI/HF contribution base; null → use baseSalary. */
  contributionBase: number | null;
  /** Employee social-insurance rate percent 0–100. */
  siEmployeeRate: number | null;
  /** Employer social-insurance rate percent 0–100. */
  siEmployerRate: number | null;
  /** Employee housing-fund rate percent 0–100. */
  hfEmployeeRate: number | null;
  /** Employer housing-fund rate percent 0–100. */
  hfEmployerRate: number | null;
  /** Default work shift for shift-attendance compare. */
  defaultShiftId: string | null;
}

export interface CreateEmployeeRequest {
  code: string;
  name: string;
  organizationId: string;
  userId?: string | null;
  status?: EmployeeStatus;
  hireDate?: string | null;
  terminationDate?: string | null;
  phone?: string;
  email?: string;
  notes?: string;
  baseSalary?: number | null;
  pieceRate?: number | null;
  commissionRate?: number | null;
  contributionBase?: number | null;
  siEmployeeRate?: number | null;
  siEmployerRate?: number | null;
  hfEmployeeRate?: number | null;
  hfEmployerRate?: number | null;
  defaultShiftId?: string | null;
}

/** At least one field required. code must stay unique within tenant. */
export interface UpdateEmployeeRequest {
  code?: string;
  name?: string;
  organizationId?: string;
  userId?: string | null;
  status?: EmployeeStatus;
  hireDate?: string | null;
  terminationDate?: string | null;
  phone?: string | null;
  email?: string | null;
  notes?: string | null;
  baseSalary?: number | null;
  pieceRate?: number | null;
  commissionRate?: number | null;
  contributionBase?: number | null;
  siEmployeeRate?: number | null;
  siEmployerRate?: number | null;
  hfEmployeeRate?: number | null;
  hfEmployerRate?: number | null;
  defaultShiftId?: string | null;
}

export type ListEmployeesQuery = ListMasterQuery & {
  page?: number;
  pageSize?: number;
};

export interface AttendanceRecordDto extends TenantScoped {
  id: string;
  employeeId: string;
  workDate: string;
  status: AttendanceStatus;
  hours: number | null;
  notes: string | null;
}

export interface CreateAttendanceRecordRequest {
  employeeId: string;
  workDate: string;
  status: AttendanceStatus;
  hours?: number | null;
  notes?: string;
}

/** At least one field required. */
export interface UpdateAttendanceRecordRequest {
  workDate?: string;
  status?: AttendanceStatus;
  hours?: number | null;
  notes?: string | null;
}

export interface ListAttendanceRecordsQuery extends PageQuery {
  employeeId?: string;
  from?: string;
  to?: string;
}

/** Raw punch-clock event (generic import placeholder). */
export interface PunchEventDto extends TenantScoped {
  id: string;
  employeeId: string;
  punchedAt: string;
  workDate: string;
  source: string;
  externalKey: string | null;
}

export interface ImportPunchEventRow {
  employeeCode: string;
  /** ISO datetime. */
  punchedAt: string;
  externalKey?: string | null;
}

/**
 * Import punches: provide `rows` and/or `csv`/`text`/`payload`
 * (`employeeCode,punchedAt[,externalKey]` for GENERIC; ATTLOG/HIK_JSON via format).
 */
export interface ImportPunchEventsRequest {
  rows?: ImportPunchEventRow[];
  csv?: string;
  /** Raw ATTLOG / CSV text when format is ATTLOG or GENERIC. */
  text?: string;
  /** Vendor JSON body when format is HIK_JSON (or GENERIC object). */
  payload?: unknown;
  /** Defaults to GENERIC. */
  format?: 'GENERIC' | 'ATTLOG' | 'HIK_JSON';
}

export interface ImportPunchEventsResult {
  imported: number;
  skipped: number;
  attendanceUpserted: number;
  errors: Array<{ line: number; message: string }>;
}

/** Punch-clock device registry (token shown only on create/rotate). */
export interface PunchDeviceDto extends TenantScoped {
  id: string;
  code: string;
  name: string;
  vendorFormat: 'GENERIC' | 'ATTLOG' | 'HIK_JSON';
  isActive: boolean;
}

export type ListPunchDevicesQuery = PageQuery;

export interface PunchDeviceWithTokenDto extends PunchDeviceDto {
  /** Plaintext token — returned once on create / rotate-token. */
  plainToken: string;
}

export interface CreatePunchDeviceRequest {
  code: string;
  name: string;
  vendorFormat?: 'GENERIC' | 'ATTLOG' | 'HIK_JSON';
  isActive?: boolean;
}

export interface UpdatePunchDeviceRequest {
  code?: string;
  name?: string;
  vendorFormat?: 'GENERIC' | 'ATTLOG' | 'HIK_JSON';
  isActive?: boolean;
}

export interface ListPunchEventsQuery extends PageQuery {
  employeeId?: string;
  from?: string;
  to?: string;
}

/** Work-shift template (attendance compare lite). */
/** Effective-dated penalty-relevant fields of a work shift. */
export interface WorkShiftRuleVersionDto {
  /** Inclusive ISO date from which this version applies. */
  effectiveFrom: string;
  startTime: string;
  endTime: string;
  breakMinutes: number;
  lateGraceMinutes: number;
  earlyLeaveGraceMinutes: number;
  workWeekdays: number;
  payrollDeductAnomalies: boolean;
}

export interface WorkShiftDto extends TenantScoped {
  id: string;
  code: string;
  name: string;
  startTime: string;
  endTime: string;
  breakMinutes: number;
  lateGraceMinutes: number;
  earlyLeaveGraceMinutes: number;
  /** bit0=Mon … bit6=Sun; default Mon–Fri = 31. */
  workWeekdays: number;
  isActive: boolean;
  /** When true, late/early/missing minutes deduct from payroll gross. */
  payrollDeductAnomalies: boolean;
  /** Rule versions (oldest first); legacy rows yield one version from 1970-01-01. */
  ruleHistory: WorkShiftRuleVersionDto[];
}

export type ListWorkShiftsQuery = PageQuery;

export interface CreateWorkShiftRequest {
  code: string;
  name: string;
  startTime: string;
  endTime: string;
  breakMinutes?: number;
  lateGraceMinutes?: number;
  earlyLeaveGraceMinutes?: number;
  workWeekdays?: number;
  isActive?: boolean;
  /** Default false; enabling it lets shift anomalies deduct from payroll gross. */
  payrollDeductAnomalies?: boolean;
}

export interface UpdateWorkShiftRequest {
  code?: string;
  name?: string;
  startTime?: string;
  endTime?: string;
  breakMinutes?: number;
  lateGraceMinutes?: number;
  earlyLeaveGraceMinutes?: number;
  workWeekdays?: number;
  isActive?: boolean;
  payrollDeductAnomalies?: boolean;
  /**
   * Effective date for a new rule version when penalty-relevant fields change.
   * Defaults to today's business date; must not precede the latest version.
   */
  ruleEffectiveFrom?: string;
}

export type ShiftAttendanceKind =
  | 'OFF'
  | 'HOLIDAY'
  | 'NO_PUNCH'
  | 'OK'
  | 'LATE'
  | 'EARLY_LEAVE'
  | 'LATE_AND_EARLY'
  | 'MISSING_OUT'
  | 'NO_SHIFT';

/** How the compare day resolved its shift window. */
export type ShiftResolveSource = 'ROSTER' | 'DEFAULT' | 'OFF' | 'NO_SHIFT' | 'HOLIDAY';

export interface ShiftAttendanceReportRowDto {
  employeeId: string;
  employeeCode: string;
  employeeName: string;
  workDate: string;
  shiftId: string | null;
  shiftCode: string | null;
  /** ROSTER override, DEFAULT employee shift, OFF rest, or NO_SHIFT. */
  source: ShiftResolveSource;
  kind: ShiftAttendanceKind;
  firstPunchAt: string | null;
  lastPunchAt: string | null;
  lateMinutes: number;
  earlyLeaveMinutes: number;
  workedMinutes: number;
  expectedMinutes: number;
  /** Rule version in effect for this work date; false rows are excluded from payroll deduction. */
  payrollDeductAnomalies: boolean;
}

export interface HrHolidayDto extends TenantScoped {
  id: string;
  /** Inclusive ISO date (YYYY-MM-DD). */
  holidayDate: string;
  name: string;
}

export interface ListHrHolidaysQuery {
  from?: string;
  to?: string;
}

export interface CreateHrHolidayRequest {
  holidayDate: string;
  name?: string;
}

export interface ShiftRosterEntryDto extends TenantScoped {
  id: string;
  employeeId: string;
  workDate: string;
  /** Null = explicit rest day. */
  shiftId: string | null;
  shiftCode: string | null;
}

export interface ListShiftRosterQuery {
  from: string;
  to: string;
  employeeId?: string;
}

export interface UpsertShiftRosterEntryInput {
  employeeId: string;
  workDate: string;
  /** Null or omit-as-null = explicit OFF; string = shift id. */
  shiftId: string | null;
}

export interface UpsertShiftRosterRequest {
  entries: UpsertShiftRosterEntryInput[];
}

export interface ClearShiftRosterRequest {
  from: string;
  to: string;
  employeeId?: string;
}

export interface ListShiftAttendanceReportQuery {
  from: string;
  to: string;
  employeeId?: string;
}

export interface LeaveRequestDto extends TenantScoped {
  id: string;
  number: string;
  employeeId: string;
  leaveType: LeaveType;
  startDate: string;
  endDate: string;
  days: number;
  /** FULL | AM | PM — AM/PM require same-day days=0.5. */
  daySession: LeaveDaySession;
  reason: string | null;
  status: LeaveRequestStatus;
}

export interface CreateLeaveRequestRequest {
  employeeId: string;
  leaveType: LeaveType;
  startDate: string;
  endDate: string;
  days: number;
  /** Defaults to FULL when omitted. */
  daySession?: LeaveDaySession;
  reason?: string;
}

/** At least one field required. Only DRAFT. */
export interface UpdateLeaveRequestRequest {
  leaveType?: LeaveType;
  startDate?: string;
  endDate?: string;
  days?: number;
  daySession?: LeaveDaySession;
  reason?: string | null;
}

export interface ListLeaveRequestsQuery extends PageQuery {
  employeeId?: string;
  status?: LeaveRequestStatus;
  from?: string;
  to?: string;
}

export interface LeavePolicyDto extends TenantScoped {
  id: string;
  leaveType: LeaveType;
  annualDays: number;
  accrualMode: LeaveAccrualMode;
  /** Max remaining days carried into next year (0 = none). */
  carryoverMaxDays: number;
}

export type ListLeavePoliciesQuery = PageQuery;

export interface CreateLeavePolicyRequest {
  leaveType: LeaveType;
  annualDays: number;
  accrualMode?: LeaveAccrualMode;
  carryoverMaxDays?: number;
}

export interface UpdateLeavePolicyRequest {
  annualDays?: number;
  accrualMode?: LeaveAccrualMode;
  carryoverMaxDays?: number;
}

export interface LeaveEntitlementDto extends TenantScoped {
  id: string;
  employeeId: string;
  leaveType: LeaveType;
  annualDays: number;
}

export interface UpsertLeaveEntitlementRequest {
  employeeId: string;
  leaveType: LeaveType;
  annualDays: number;
}

export interface ListLeaveEntitlementsQuery {
  employeeId?: string;
  leaveType?: LeaveType;
}

export interface LeaveBalanceDto extends TenantScoped {
  id: string;
  employeeId: string;
  leaveType: LeaveType;
  year: number;
  grantedDays: number;
  usedDays: number;
  remainingDays: number;
  carriedInDays: number;
  accruedThroughMonth: number;
}

export interface ListLeaveBalancesQuery {
  employeeId?: string;
  year?: number;
  leaveType?: LeaveType;
  page?: number;
  pageSize?: number;
}

export interface AccrueLeaveBalancesRequest {
  year: number;
  /** 1–12; defaults to current UTC month when omitted on the server. */
  month?: number;
  employeeId?: string;
}

export interface AccrueLeaveBalancesResult {
  year: number;
  month: number;
  updated: number;
}

export interface CarryoverLeaveBalancesRequest {
  fromYear: number;
  employeeId?: string;
}

export interface CarryoverLeaveBalancesResult {
  fromYear: number;
  toYear: number;
  updated: number;
}

export interface OvertimeRequestDto extends TenantScoped {
  id: string;
  number: string;
  employeeId: string;
  workDate: string;
  hours: number;
  reason: string | null;
  status: OvertimeRequestStatus;
}

export interface CreateOvertimeRequestRequest {
  employeeId: string;
  workDate: string;
  hours: number;
  reason?: string;
}

/** At least one field required. Only DRAFT. */
export interface UpdateOvertimeRequestRequest {
  workDate?: string;
  hours?: number;
  reason?: string | null;
}

export interface ListOvertimeRequestsQuery extends PageQuery {
  employeeId?: string;
  status?: OvertimeRequestStatus;
  from?: string;
  to?: string;
}

export interface PayrollLineDto {
  id: string;
  employeeId: string;
  baseSalary: number;
  overtimeHours: number;
  overtimePay: number;
  unpaidLeaveDays: number;
  unpaidLeaveDeduction: number;
  /** Hours from WO op reports in the run month. */
  productionHours: number;
  /** Regular-rate pay for production hours. */
  productionPay: number;
  /** DONE WO op count attributed to the employee. */
  pieceQuantity: number;
  /** pieceRate × pieceQuantity. */
  piecePay: number;
  /** productionPay × commissionRate/100. */
  commissionPay: number;
  /** Late/early/missing minutes from shift-compare (deduct-enabled shifts). */
  shiftAnomalyMinutes: number;
  /** minuteRate × shiftAnomalyMinutes. */
  shiftAnomalyDeduction: number;
  grossPay: number;
  employeeSi: number;
  employerSi: number;
  employeeHf: number;
  employerHf: number;
  /** grossPay − employeeSi − employeeHf. */
  netPay: number;
}

/** One net payout event derived from GL `payroll_run_payout` / `{runId}#{seq}`. */
export interface PayrollPayoutEventDto {
  seq: number;
  amount: number;
  /** True when a POSTED journal_reverse points at this payout journal. */
  reversed: boolean;
  /** ISO timestamp of the original payout journal post, when available. */
  paidAt: string | null;
  /** Journal entryDate YYYY-MM-DD. */
  entryDate: string | null;
}

export interface PayrollRunDto extends TenantScoped {
  id: string;
  number: string;
  year: number;
  month: number;
  status: PayrollRunStatus;
  postedAt: string | null;
  paidAt: string | null;
  /** Σ line grossPay for the run. */
  grossPay: number;
  /** Σ line netPay (take-home after employee SI/HF). */
  netPay: number;
  /** Σ employer SI + HF. */
  employerContribution: number;
  /** Cumulative bank payout amount against netPay. */
  paidAmount: number;
  /** Remaining = netPay − paidAmount. */
  openAmount: number;
  /** Monotonic payout event counter (sourceId suffix); never decreases on reverse. */
  payoutEventSeq: number;
  /** Last bank account used for payout; null when credited default 1001. */
  bankAccountId: string | null;
  payoutNotes: string | null;
  /** Payout events 1..payoutEventSeq (includes reversed). */
  payouts: PayrollPayoutEventDto[];
  lines: PayrollLineDto[];
}

export interface CreatePayrollRunRequest {
  year: number;
  month: number;
}

/** Tenant GL accounts used by payroll post / payout. */
export interface PayrollGlMappingDto extends TenantScoped {
  id: string;
  expenseAccountId: string;
  wagesPayableAccountId: string;
  socialPayableAccountId: string;
  /** Denormalized for UI. */
  expenseAccountCode: string;
  wagesPayableAccountCode: string;
  socialPayableAccountCode: string;
}

export interface UpdatePayrollGlMappingRequest {
  expenseAccountId: string;
  wagesPayableAccountId: string;
  socialPayableAccountId: string;
}

/**
 * Bank payout clearing wages payable (Dr 2211 / Cr bank or 1001).
 * Omit `amount` (or set to remaining) to clear the open balance in one shot.
 */
export interface PayoutPayrollRunRequest {
  /** Positive amount ≤ remaining open; default = remaining. */
  amount?: number;
  /** Optional active bank account; omit → credit GL 1001. */
  bankAccountId?: string;
  /** ISO date YYYY-MM-DD; defaults to today. */
  entryDate?: string;
  notes?: string;
}

export interface ListPayrollRunsQuery extends PageQuery {
  year?: number;
  month?: number;
  status?: PayrollRunStatus;
}
