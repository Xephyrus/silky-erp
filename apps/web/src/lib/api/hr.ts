import type {
  AttendanceRecordDto,
  CreateAttendanceRecordRequest,
  ImportPunchEventsRequest,
  ImportPunchEventsResult,
  ListPunchEventsQuery,
  PunchEventDto,
  CreateEmployeeRequest,
  CreateHrHolidayRequest,
  ClearShiftRosterRequest,
  CreatePunchDeviceRequest,
  CreateWorkShiftRequest,
  ListLeavePoliciesQuery,
  ListPunchDevicesQuery,
  ListShiftRosterQuery,
  ListWorkShiftsQuery,
  PunchDeviceDto,
  PunchDeviceWithTokenDto,
  ShiftRosterEntryDto,
  UpdatePunchDeviceRequest,
  UpsertShiftRosterRequest,
  AccrueLeaveBalancesRequest,
  AccrueLeaveBalancesResult,
  CarryoverLeaveBalancesRequest,
  CarryoverLeaveBalancesResult,
  CreateLeavePolicyRequest,
  CreateLeaveRequestRequest,
  CreateOvertimeRequestRequest,
  CreatePayrollRunRequest,
  PayoutPayrollRunRequest,
  PayrollGlMappingDto,
  UpdatePayrollGlMappingRequest,
  EmployeeDto,
  HrHolidayDto,
  LeaveBalanceDto,
  LeaveEntitlementDto,
  LeavePolicyDto,
  LeaveRequestDto,
  ListLeaveBalancesQuery,
  ListLeaveEntitlementsQuery,
  ListLeaveRequestsQuery,
  ListHrHolidaysQuery,
  ListOvertimeRequestsQuery,
  ListPayrollRunsQuery,
  OvertimeRequestDto,
  PayrollRunDto,
  UpdateLeavePolicyRequest,
  UpdateLeaveRequestRequest,
  UpdateOvertimeRequestRequest,
  UpsertLeaveEntitlementRequest,
  ListAttendanceRecordsQuery,
  ListShiftAttendanceReportQuery,
  UpdateAttendanceRecordRequest,
  UpdateEmployeeRequest,
  UpdateWorkShiftRequest,
  ShiftAttendanceReportRowDto,
  WorkShiftDto,
  ListEmployeesQuery,
} from '@silky/contracts';
import { apiDelete, apiGet, apiPost, apiPut, requestPaged } from './client';

function attendanceListQuery(params?: ListAttendanceRecordsQuery): string {
  if (!params) return '';
  const q = new URLSearchParams();
  if (params.page != null) q.set('page', String(params.page));
  if (params.pageSize != null) q.set('pageSize', String(params.pageSize));
  if (params.employeeId) q.set('employeeId', params.employeeId);
  if (params.from) q.set('from', params.from);
  if (params.to) q.set('to', params.to);
  const s = q.toString();
  return s ? `?${s}` : '';
}

function employeeListQuery(params?: ListEmployeesQuery): string {
  const q = new URLSearchParams();
  if (params?.deletedOnly) q.set('deletedOnly', 'true');
  if (params?.page != null) q.set('page', String(params.page));
  if (params?.pageSize != null) q.set('pageSize', String(params.pageSize));
  const s = q.toString();
  return s ? `?${s}` : '';
}

function punchListQuery(params?: ListPunchEventsQuery): string {
  if (!params) return '';
  const q = new URLSearchParams();
  if (params.page != null) q.set('page', String(params.page));
  if (params.pageSize != null) q.set('pageSize', String(params.pageSize));
  if (params.employeeId) q.set('employeeId', params.employeeId);
  if (params.from) q.set('from', params.from);
  if (params.to) q.set('to', params.to);
  const s = q.toString();
  return s ? `?${s}` : '';
}

function punchDeviceListQuery(params?: ListPunchDevicesQuery): string {
  const q = new URLSearchParams();
  if (params?.page != null) q.set('page', String(params.page));
  if (params?.pageSize != null) q.set('pageSize', String(params.pageSize));
  const s = q.toString();
  return s ? `?${s}` : '';
}

function shiftReportQuery(params?: ListShiftAttendanceReportQuery): string {
  if (!params) return '';
  const q = new URLSearchParams();
  if (params.from) q.set('from', params.from);
  if (params.to) q.set('to', params.to);
  if (params.employeeId) q.set('employeeId', params.employeeId);
  const s = q.toString();
  return s ? `?${s}` : '';
}

function workShiftListQuery(params?: ListWorkShiftsQuery): string {
  const q = new URLSearchParams();
  if (params?.page != null) q.set('page', String(params.page));
  if (params?.pageSize != null) q.set('pageSize', String(params.pageSize));
  const s = q.toString();
  return s ? `?${s}` : '';
}

function shiftRosterQuery(params?: ListShiftRosterQuery): string {
  if (!params) return '';
  const q = new URLSearchParams();
  if (params.from) q.set('from', params.from);
  if (params.to) q.set('to', params.to);
  if (params.employeeId) q.set('employeeId', params.employeeId);
  const s = q.toString();
  return s ? `?${s}` : '';
}

function leaveListQuery(params?: ListLeaveRequestsQuery): string {
  if (!params) return '';
  const q = new URLSearchParams();
  if (params.page != null) q.set('page', String(params.page));
  if (params.pageSize != null) q.set('pageSize', String(params.pageSize));
  if (params.employeeId) q.set('employeeId', params.employeeId);
  if (params.status) q.set('status', params.status);
  if (params.from) q.set('from', params.from);
  if (params.to) q.set('to', params.to);
  const s = q.toString();
  return s ? `?${s}` : '';
}

function overtimeListQuery(params?: ListOvertimeRequestsQuery): string {
  if (!params) return '';
  const q = new URLSearchParams();
  if (params.page != null) q.set('page', String(params.page));
  if (params.pageSize != null) q.set('pageSize', String(params.pageSize));
  if (params.employeeId) q.set('employeeId', params.employeeId);
  if (params.status) q.set('status', params.status);
  if (params.from) q.set('from', params.from);
  if (params.to) q.set('to', params.to);
  const s = q.toString();
  return s ? `?${s}` : '';
}

function payrollListQuery(params?: ListPayrollRunsQuery): string {
  if (!params) return '';
  const q = new URLSearchParams();
  if (params.page != null) q.set('page', String(params.page));
  if (params.pageSize != null) q.set('pageSize', String(params.pageSize));
  if (params.year != null) q.set('year', String(params.year));
  if (params.month != null) q.set('month', String(params.month));
  if (params.status) q.set('status', params.status);
  const s = q.toString();
  return s ? `?${s}` : '';
}

function leavePolicyListQuery(params?: ListLeavePoliciesQuery): string {
  const q = new URLSearchParams();
  if (params?.page != null) q.set('page', String(params.page));
  if (params?.pageSize != null) q.set('pageSize', String(params.pageSize));
  const s = q.toString();
  return s ? `?${s}` : '';
}

function leaveEntitlementQuery(params?: ListLeaveEntitlementsQuery): string {
  if (!params) return '';
  const q = new URLSearchParams();
  if (params.employeeId) q.set('employeeId', params.employeeId);
  if (params.leaveType) q.set('leaveType', params.leaveType);
  const s = q.toString();
  return s ? `?${s}` : '';
}

function leaveBalanceQuery(params?: ListLeaveBalancesQuery): string {
  if (!params) return '';
  const q = new URLSearchParams();
  if (params.employeeId) q.set('employeeId', params.employeeId);
  if (params.year != null) q.set('year', String(params.year));
  if (params.leaveType) q.set('leaveType', params.leaveType);
  if (params.page != null) q.set('page', String(params.page));
  if (params.pageSize != null) q.set('pageSize', String(params.pageSize));
  const s = q.toString();
  return s ? `?${s}` : '';
}

export const employeeApi = {
  list: (params?: ListEmployeesQuery) =>
    requestPaged<EmployeeDto>(`/employees${employeeListQuery(params)}`),
  get: (id: string) => apiGet<EmployeeDto>(`/employees/${id}`),
  create: (body: CreateEmployeeRequest) => apiPost<EmployeeDto>('/employees', body),
  update: (id: string, body: UpdateEmployeeRequest) =>
    apiPut<EmployeeDto>(`/employees/${id}`, body),
  delete: (id: string) => apiDelete(`/employees/${id}`),
  restore: (id: string) => apiPost<EmployeeDto>(`/employees/${id}/restore`, {}),
};

export const attendanceApi = {
  list: (params?: ListAttendanceRecordsQuery) =>
    requestPaged<AttendanceRecordDto>(`/attendance-records${attendanceListQuery(params)}`),
  create: (body: CreateAttendanceRecordRequest) =>
    apiPost<AttendanceRecordDto>('/attendance-records', body),
  update: (id: string, body: UpdateAttendanceRecordRequest) =>
    apiPut<AttendanceRecordDto>(`/attendance-records/${id}`, body),
  delete: (id: string) => apiDelete(`/attendance-records/${id}`),
};

export const punchApi = {
  list: (params?: ListPunchEventsQuery) =>
    requestPaged<PunchEventDto>(`/attendance/punches${punchListQuery(params)}`),
  import: (body: ImportPunchEventsRequest) =>
    apiPost<ImportPunchEventsResult>('/attendance/punches/import', body),
};

export const punchDeviceApi = {
  list: (params?: ListPunchDevicesQuery) =>
    requestPaged<PunchDeviceDto>(`/punch-devices${punchDeviceListQuery(params)}`),
  create: (body: CreatePunchDeviceRequest) =>
    apiPost<PunchDeviceWithTokenDto>('/punch-devices', body),
  update: (id: string, body: UpdatePunchDeviceRequest) =>
    apiPut<PunchDeviceDto>(`/punch-devices/${id}`, body),
  delete: (id: string) => apiDelete(`/punch-devices/${id}`),
  rotateToken: (id: string) =>
    apiPost<PunchDeviceWithTokenDto>(`/punch-devices/${id}/rotate-token`, {}),
};

export const workShiftApi = {
  list: (params?: ListWorkShiftsQuery) =>
    requestPaged<WorkShiftDto>(`/work-shifts${workShiftListQuery(params)}`),
  create: (body: CreateWorkShiftRequest) => apiPost<WorkShiftDto>('/work-shifts', body),
  update: (id: string, body: UpdateWorkShiftRequest) =>
    apiPut<WorkShiftDto>(`/work-shifts/${id}`, body),
  delete: (id: string) => apiDelete(`/work-shifts/${id}`),
  report: (params: ListShiftAttendanceReportQuery) =>
    apiGet<ShiftAttendanceReportRowDto[]>(`/attendance/shift-report${shiftReportQuery(params)}`),
};

export const hrHolidayApi = {
  list: (params?: ListHrHolidaysQuery) => {
    const q = new URLSearchParams();
    if (params?.from) q.set('from', params.from);
    if (params?.to) q.set('to', params.to);
    const s = q.toString();
    return apiGet<HrHolidayDto[]>(`/hr-holidays${s ? `?${s}` : ''}`);
  },
  create: (body: CreateHrHolidayRequest) => apiPost<HrHolidayDto>('/hr-holidays', body),
  delete: (id: string) => apiDelete(`/hr-holidays/${id}`),
};

export const shiftRosterApi = {
  list: (params: ListShiftRosterQuery) =>
    apiGet<ShiftRosterEntryDto[]>(`/shift-roster${shiftRosterQuery(params)}`),
  upsert: (body: UpsertShiftRosterRequest) => apiPut<ShiftRosterEntryDto[]>('/shift-roster', body),
  clear: (body: ClearShiftRosterRequest) =>
    apiPost<{ deleted: number }>('/shift-roster/clear', body),
};

export const leaveRequestApi = {
  list: (params?: ListLeaveRequestsQuery) =>
    requestPaged<LeaveRequestDto>(`/leave-requests${leaveListQuery(params)}`),
  get: (id: string) => apiGet<LeaveRequestDto>(`/leave-requests/${id}`),
  create: (body: CreateLeaveRequestRequest) => apiPost<LeaveRequestDto>('/leave-requests', body),
  update: (id: string, body: UpdateLeaveRequestRequest) =>
    apiPut<LeaveRequestDto>(`/leave-requests/${id}`, body),
  delete: (id: string) => apiDelete(`/leave-requests/${id}`),
  submit: (id: string) => apiPost<LeaveRequestDto>(`/leave-requests/${id}/submit`, {}),
  approve: (id: string) => apiPost<LeaveRequestDto>(`/leave-requests/${id}/approve`, {}),
  reject: (id: string) => apiPost<LeaveRequestDto>(`/leave-requests/${id}/reject`, {}),
  cancel: (id: string) => apiPost<LeaveRequestDto>(`/leave-requests/${id}/cancel`, {}),
};

export const leavePolicyApi = {
  list: (params?: ListLeavePoliciesQuery) =>
    requestPaged<LeavePolicyDto>(`/leave-policies${leavePolicyListQuery(params)}`),
  create: (body: CreateLeavePolicyRequest) => apiPost<LeavePolicyDto>('/leave-policies', body),
  update: (id: string, body: UpdateLeavePolicyRequest) =>
    apiPut<LeavePolicyDto>(`/leave-policies/${id}`, body),
  delete: (id: string) => apiDelete(`/leave-policies/${id}`),
};

export const leaveEntitlementApi = {
  list: (params?: ListLeaveEntitlementsQuery) =>
    apiGet<LeaveEntitlementDto[]>(`/leave-entitlements${leaveEntitlementQuery(params)}`),
  upsert: (body: UpsertLeaveEntitlementRequest) =>
    apiPut<LeaveEntitlementDto>('/leave-entitlements', body),
  delete: (id: string) => apiDelete(`/leave-entitlements/${id}`),
};

export const leaveBalanceApi = {
  list: (params?: ListLeaveBalancesQuery) =>
    requestPaged<LeaveBalanceDto>(`/leave-balances${leaveBalanceQuery(params)}`),
  accrue: (body: AccrueLeaveBalancesRequest) =>
    apiPost<AccrueLeaveBalancesResult>('/leave-balances/accrue', body),
  carryover: (body: CarryoverLeaveBalancesRequest) =>
    apiPost<CarryoverLeaveBalancesResult>('/leave-balances/carryover', body),
};

export const overtimeRequestApi = {
  list: (params?: ListOvertimeRequestsQuery) =>
    requestPaged<OvertimeRequestDto>(`/overtime-requests${overtimeListQuery(params)}`),
  get: (id: string) => apiGet<OvertimeRequestDto>(`/overtime-requests/${id}`),
  create: (body: CreateOvertimeRequestRequest) =>
    apiPost<OvertimeRequestDto>('/overtime-requests', body),
  update: (id: string, body: UpdateOvertimeRequestRequest) =>
    apiPut<OvertimeRequestDto>(`/overtime-requests/${id}`, body),
  delete: (id: string) => apiDelete(`/overtime-requests/${id}`),
  submit: (id: string) => apiPost<OvertimeRequestDto>(`/overtime-requests/${id}/submit`, {}),
  approve: (id: string) => apiPost<OvertimeRequestDto>(`/overtime-requests/${id}/approve`, {}),
  reject: (id: string) => apiPost<OvertimeRequestDto>(`/overtime-requests/${id}/reject`, {}),
  cancel: (id: string) => apiPost<OvertimeRequestDto>(`/overtime-requests/${id}/cancel`, {}),
};

export const payrollRunApi = {
  list: (params?: ListPayrollRunsQuery) =>
    requestPaged<PayrollRunDto>(`/payroll-runs${payrollListQuery(params)}`),
  get: (id: string) => apiGet<PayrollRunDto>(`/payroll-runs/${id}`),
  create: (body: CreatePayrollRunRequest) => apiPost<PayrollRunDto>('/payroll-runs', body),
  recalculate: (id: string) => apiPost<PayrollRunDto>(`/payroll-runs/${id}/recalculate`, {}),
  post: (id: string) => apiPost<PayrollRunDto>(`/payroll-runs/${id}/post`, {}),
  payout: (id: string, body: PayoutPayrollRunRequest = {}) =>
    apiPost<PayrollRunDto>(`/payroll-runs/${id}/payout`, body),
  reversePayout: (id: string, seq: number) =>
    apiPost<PayrollRunDto>(`/payroll-runs/${id}/payouts/${seq}/reverse`, {}),
  unpost: (id: string) => apiPost<PayrollRunDto>(`/payroll-runs/${id}/unpost`, {}),
  cancel: (id: string) => apiPost<PayrollRunDto>(`/payroll-runs/${id}/cancel`, {}),
};

export const payrollGlMappingApi = {
  get: () => apiGet<PayrollGlMappingDto>('/payroll-gl-mapping'),
  update: (body: UpdatePayrollGlMappingRequest) =>
    apiPut<PayrollGlMappingDto>('/payroll-gl-mapping', body),
};
