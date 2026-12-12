import type {
  AttendanceStatus,
  EmployeeStatus,
  LeaveAccrualMode,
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
}

export type ListEmployeesQuery = ListMasterQuery;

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
 * Import punches: provide `rows` and/or `csv`
 * (`employeeCode,punchedAt[,externalKey]` per line; header optional).
 */
export interface ImportPunchEventsRequest {
  rows?: ImportPunchEventRow[];
  csv?: string;
}

export interface ImportPunchEventsResult {
  imported: number;
  skipped: number;
  attendanceUpserted: number;
  errors: Array<{ line: number; message: string }>;
}

export interface ListPunchEventsQuery extends PageQuery {
  employeeId?: string;
  from?: string;
  to?: string;
}

export interface LeaveRequestDto extends TenantScoped {
  id: string;
  number: string;
  employeeId: string;
  leaveType: LeaveType;
  startDate: string;
  endDate: string;
  days: number;
  reason: string | null;
  status: LeaveRequestStatus;
}

export interface CreateLeaveRequestRequest {
  employeeId: string;
  leaveType: LeaveType;
  startDate: string;
  endDate: string;
  days: number;
  reason?: string;
}

/** At least one field required. Only DRAFT. */
export interface UpdateLeaveRequestRequest {
  leaveType?: LeaveType;
  startDate?: string;
  endDate?: string;
  days?: number;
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
  grossPay: number;
  employeeSi: number;
  employerSi: number;
  employeeHf: number;
  employerHf: number;
  /** grossPay − employeeSi − employeeHf. */
  netPay: number;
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
  /** Last bank account used for payout; null when credited default 1001. */
  bankAccountId: string | null;
  payoutNotes: string | null;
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
