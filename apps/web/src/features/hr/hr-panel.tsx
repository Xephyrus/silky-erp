'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type SubmitEvent,
} from 'react';
import {
  AttendanceStatus,
  EmployeeStatus,
  GlAccountType,
  LeaveAccrualMode,
  LeaveRequestStatus,
  LeaveType,
  OvertimeRequestStatus,
  PayrollRunStatus,
  PunchVendorFormat,
} from '@silky/common';
import {
  Button,
  Checkbox,
  Field,
  FieldLabel,
  FieldLegend,
  FieldSet,
  Input,
  NativeSelect,
  NativeSelectOption,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Textarea,
} from '@silky/ui';
import { PageHeaderHeading } from '../../components/console-icons';
import { PageContentLoading, TableSkeleton } from '../../components/page-loading';
import { Pager } from '../../components/pager';
import { StatusBanner } from '../../components/status-banner';
import { StatusBadge } from '../../components/status-badge';
import type {
  AttendanceRecordDto,
  BankAccountDto,
  EmployeeDto,
  GlAccountDto,
  LeaveBalanceDto,
  LeavePolicyDto,
  LeaveRequestDto,
  OrganizationDto,
  OvertimeRequestDto,
  PageMeta,
  PayrollGlMappingDto,
  PayrollRunDto,
  PunchDeviceDto,
  PunchEventDto,
  ShiftAttendanceKind,
  ShiftAttendanceReportRowDto,
  ShiftResolveSource,
  ShiftRosterEntryDto,
  UserDto,
  WorkShiftDto,
} from '@silky/contracts';
import type { MessageKey } from '@silky/i18n';
import {
  attendanceApi,
  bankAccountApi,
  employeeApi,
  glAccountApi,
  leaveBalanceApi,
  leavePolicyApi,
  leaveRequestApi,
  organizationApi,
  overtimeRequestApi,
  payrollGlMappingApi,
  payrollRunApi,
  punchApi,
  punchDeviceApi,
  shiftRosterApi,
  usersApi,
  workShiftApi,
} from '../../lib/api';
import { formatPanelError } from '../i18n/format-panel-error';
import { useT } from '../i18n/locale-provider';

const POLICY_LEAVE_TYPES = [LeaveType.ANNUAL, LeaveType.SICK, LeaveType.PERSONAL] as const;

const EMPLOYEE_STATUSES = Object.values(EmployeeStatus);
const ATTENDANCE_STATUSES = Object.values(AttendanceStatus);
const LEAVE_TYPES = Object.values(LeaveType);

const ATTENDANCE_STATUS_KEYS: Record<AttendanceStatus, MessageKey> = {
  [AttendanceStatus.PRESENT]: 'hr.attendance.PRESENT',
  [AttendanceStatus.ABSENT]: 'hr.attendance.ABSENT',
  [AttendanceStatus.HALF_DAY]: 'hr.attendance.HALF_DAY',
  [AttendanceStatus.REMOTE]: 'hr.attendance.REMOTE',
};

const LEAVE_TYPE_KEYS: Record<LeaveType, MessageKey> = {
  [LeaveType.ANNUAL]: 'hr.leaveType.ANNUAL',
  [LeaveType.SICK]: 'hr.leaveType.SICK',
  [LeaveType.PERSONAL]: 'hr.leaveType.PERSONAL',
  [LeaveType.UNPAID]: 'hr.leaveType.UNPAID',
};

const ACCRUAL_MODE_KEYS: Record<LeaveAccrualMode, MessageKey> = {
  [LeaveAccrualMode.FULL]: 'hr.accrualMode.FULL',
  [LeaveAccrualMode.MONTHLY]: 'hr.accrualMode.MONTHLY',
};

const VENDOR_FORMAT_KEYS: Record<PunchVendorFormat, MessageKey> = {
  [PunchVendorFormat.GENERIC]: 'hr.punch.device.format.GENERIC',
  [PunchVendorFormat.ATTLOG]: 'hr.punch.device.format.ATTLOG',
  [PunchVendorFormat.HIK_JSON]: 'hr.punch.device.format.HIK_JSON',
};

const VENDOR_FORMATS = Object.values(PunchVendorFormat);

const EMPLOYEE_STATUS_KEYS: Record<EmployeeStatus, MessageKey> = {
  [EmployeeStatus.ACTIVE]: 'hr.employee.status.ACTIVE',
  [EmployeeStatus.INACTIVE]: 'hr.employee.status.INACTIVE',
};

const SHIFT_KIND_KEYS: Record<ShiftAttendanceKind, MessageKey> = {
  OFF: 'hr.shift.kind.OFF',
  NO_PUNCH: 'hr.shift.kind.NO_PUNCH',
  OK: 'hr.shift.kind.OK',
  LATE: 'hr.shift.kind.LATE',
  EARLY_LEAVE: 'hr.shift.kind.EARLY_LEAVE',
  LATE_AND_EARLY: 'hr.shift.kind.LATE_AND_EARLY',
  MISSING_OUT: 'hr.shift.kind.MISSING_OUT',
  NO_SHIFT: 'hr.shift.kind.NO_SHIFT',
};

const SHIFT_SOURCE_KEYS: Record<ShiftResolveSource, MessageKey> = {
  ROSTER: 'hr.roster.source.ROSTER',
  DEFAULT: 'hr.roster.source.DEFAULT',
  OFF: 'hr.roster.source.OFF',
  NO_SHIFT: 'hr.roster.source.NO_SHIFT',
};

const WEEKDAY_KEYS = [
  'hr.shift.weekday.mon',
  'hr.shift.weekday.tue',
  'hr.shift.weekday.wed',
  'hr.shift.weekday.thu',
  'hr.shift.weekday.fri',
  'hr.shift.weekday.sat',
  'hr.shift.weekday.sun',
] as const satisfies readonly MessageKey[];

function todayIsoDate(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function WorkdayMaskPicker({
  mask,
  onChange,
}: {
  mask: number;
  onChange: (mask: number) => void;
}) {
  const t = useT();
  const dragRef = useRef<{
    pointerId: number;
    startIndex: number;
    lastIndex: number;
    direction: number;
    initialMask: number;
    currentMask: number;
    selected: boolean;
    moved: boolean;
  } | null>(null);
  const suppressClickRef = useRef(false);

  useEffect(() => {
    const finishPointer = (event: PointerEvent) => {
      const drag = dragRef.current;
      if (!drag || drag.pointerId !== event.pointerId) return;

      dragRef.current = null;
      if (drag.moved) {
        suppressClickRef.current = true;
        window.setTimeout(() => {
          suppressClickRef.current = false;
        }, 0);
      }
    };

    const cancelPointer = (event: PointerEvent) => {
      if (dragRef.current?.pointerId === event.pointerId) {
        dragRef.current = null;
      }
    };

    window.addEventListener('pointerup', finishPointer);
    window.addEventListener('pointercancel', cancelPointer);
    return () => {
      window.removeEventListener('pointerup', finishPointer);
      window.removeEventListener('pointercancel', cancelPointer);
    };
  }, []);

  function applyRange(index: number) {
    const drag = dragRef.current;
    if (!drag || index === drag.lastIndex) return;

    const direction = Math.sign(index - drag.lastIndex);
    if (drag.direction !== 0 && direction !== drag.direction) {
      drag.startIndex = drag.lastIndex;
      drag.initialMask = drag.currentMask;
      drag.selected = (drag.currentMask & (1 << drag.lastIndex)) === 0;
    }
    drag.direction = direction;
    drag.lastIndex = index;
    drag.moved = true;
    const start = Math.min(drag.startIndex, index);
    const end = Math.max(drag.startIndex, index);
    let nextMask = drag.initialMask;
    for (let day = start; day <= end; day += 1) {
      const bit = 1 << day;
      nextMask = drag.selected ? nextMask | bit : nextMask & ~bit;
    }
    drag.currentMask = nextMask;
    onChange(nextMask);
  }

  return (
    <FieldSet
      className="col-span-full min-w-0"
      onClickCapture={(event) => {
        if (!suppressClickRef.current) return;
        event.preventDefault();
        event.stopPropagation();
        suppressClickRef.current = false;
      }}
    >
      <FieldLegend variant="label">{t('hr.shift.workWeekdays')}</FieldLegend>
      <div className="flex min-w-0 flex-wrap gap-2">
        {WEEKDAY_KEYS.map((key, index) => {
          const bit = 1 << index;
          const checked = (mask & bit) !== 0;
          return (
            <label
              key={key}
              className="flex w-20 shrink-0 cursor-pointer select-none items-center justify-center gap-2 rounded-md border border-input px-2 py-2 hover:bg-muted/50 has-[data-checked]:border-primary/40 has-[data-checked]:bg-primary/5"
              onPointerDown={(event) => {
                if (event.button !== 0) return;
                dragRef.current = {
                  pointerId: event.pointerId,
                  startIndex: index,
                  lastIndex: index,
                  direction: 0,
                  initialMask: mask,
                  currentMask: mask,
                  selected: !checked,
                  moved: false,
                };
              }}
              onPointerEnter={(event) => {
                if (dragRef.current?.pointerId === event.pointerId) {
                  applyRange(index);
                }
              }}
            >
              <Checkbox
                checked={checked}
                onCheckedChange={(nextChecked) => {
                  onChange(
                    nextChecked === true ? mask | bit : mask & ~bit,
                  );
                }}
              />
              <span className="text-sm">{t(key)}</span>
            </label>
          );
        })}
      </div>
      <p className="status-msg">{t('hr.shift.workWeekdaysHint')}</p>
    </FieldSet>
  );
}

function currentYearMonth(): { year: number; month: number } {
  const d = new Date();
  return { year: d.getFullYear(), month: d.getMonth() + 1 };
}

export function HrPanel() {
  const t = useT();
  const leaveTypeLabel = useCallback((type: LeaveType) => t(LEAVE_TYPE_KEYS[type]), [t]);
  const accrualModeLabel = useCallback((mode: LeaveAccrualMode) => t(ACCRUAL_MODE_KEYS[mode]), [t]);
  const attendanceStatusLabel = useCallback(
    (status: AttendanceStatus) => t(ATTENDANCE_STATUS_KEYS[status]),
    [t],
  );
  const employeeStatusLabel = useCallback(
    (status: EmployeeStatus) => t(EMPLOYEE_STATUS_KEYS[status]),
    [t],
  );
  const shiftKindLabel = useCallback((kind: ShiftAttendanceKind) => t(SHIFT_KIND_KEYS[kind]), [t]);

  const [employees, setEmployees] = useState<EmployeeDto[]>([]);
  const [employeePage, setEmployeePage] = useState(1);
  const [employeeMeta, setEmployeeMeta] = useState<PageMeta | null>(null);
  const [liveEmployees, setLiveEmployees] = useState<EmployeeDto[]>([]);
  const [orgs, setOrgs] = useState<OrganizationDto[]>([]);
  const [users, setUsers] = useState<UserDto[]>([]);
  const [records, setRecords] = useState<AttendanceRecordDto[]>([]);
  const [leaveRequests, setLeaveRequests] = useState<LeaveRequestDto[]>([]);
  const [leavePage, setLeavePage] = useState(1);
  const [leaveMeta, setLeaveMeta] = useState<PageMeta | null>(null);
  const [pageBusy, setPageBusy] = useState<string | null>(null);
  const [leavePolicies, setLeavePolicies] = useState<LeavePolicyDto[]>([]);
  const [leavePolicyPage, setLeavePolicyPage] = useState(1);
  const [leavePolicyMeta, setLeavePolicyMeta] = useState<PageMeta | null>(null);
  const [leaveBalances, setLeaveBalances] = useState<LeaveBalanceDto[]>([]);
  const [overtimeRequests, setOvertimeRequests] = useState<OvertimeRequestDto[]>([]);
  const [otPage, setOtPage] = useState(1);
  const [otMeta, setOtMeta] = useState<PageMeta | null>(null);
  const [payrollRuns, setPayrollRuns] = useState<PayrollRunDto[]>([]);
  const [payrollPage, setPayrollPage] = useState(1);
  const [payrollMeta, setPayrollMeta] = useState<PageMeta | null>(null);
  const [loading, setLoading] = useState(true);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [showDeletedEmployees, setShowDeletedEmployees] = useState(false);

  const [empCode, setEmpCode] = useState('');
  const [empName, setEmpName] = useState('');
  const [empOrgId, setEmpOrgId] = useState('');
  const [empUserId, setEmpUserId] = useState('');
  const [empStatus, setEmpStatus] = useState<EmployeeStatus>(EmployeeStatus.ACTIVE);
  const [empHireDate, setEmpHireDate] = useState('');
  const [empTerminationDate, setEmpTerminationDate] = useState('');
  const [empPhone, setEmpPhone] = useState('');
  const [empEmail, setEmpEmail] = useState('');
  const [empNotes, setEmpNotes] = useState('');
  const [empBaseSalary, setEmpBaseSalary] = useState('');
  const [empPieceRate, setEmpPieceRate] = useState('');
  const [empCommissionRate, setEmpCommissionRate] = useState('');
  const [empContributionBase, setEmpContributionBase] = useState('');
  const [empSiEmployeeRate, setEmpSiEmployeeRate] = useState('');
  const [empSiEmployerRate, setEmpSiEmployerRate] = useState('');
  const [empHfEmployeeRate, setEmpHfEmployeeRate] = useState('');
  const [empHfEmployerRate, setEmpHfEmployerRate] = useState('');
  const [editingEmployeeId, setEditingEmployeeId] = useState<string | null>(null);

  const [attEmployeeId, setAttEmployeeId] = useState('');
  const [attWorkDate, setAttWorkDate] = useState(() => todayIsoDate());
  const [attStatus, setAttStatus] = useState<AttendanceStatus>(AttendanceStatus.PRESENT);
  const [attHours, setAttHours] = useState('');
  const [attNotes, setAttNotes] = useState('');
  const [attFrom, setAttFrom] = useState('');
  const [attTo, setAttTo] = useState('');
  const [attFilterEmployeeId, setAttFilterEmployeeId] = useState('');
  const [punchCsv, setPunchCsv] = useState('employeeCode,punchedAt,externalKey\n');
  const [punches, setPunches] = useState<PunchEventDto[]>([]);
  const [punchDevices, setPunchDevices] = useState<PunchDeviceDto[]>([]);
  const [punchDevicePage, setPunchDevicePage] = useState(1);
  const [punchDeviceMeta, setPunchDeviceMeta] = useState<PageMeta | null>(null);
  const [editingDeviceId, setEditingDeviceId] = useState<string | null>(null);
  const [deviceCode, setDeviceCode] = useState('');
  const [deviceName, setDeviceName] = useState('');
  const [deviceFormat, setDeviceFormat] = useState<PunchVendorFormat>(PunchVendorFormat.GENERIC);
  const [deviceActive, setDeviceActive] = useState(true);
  const [lastDeviceToken, setLastDeviceToken] = useState<string | null>(null);

  const [workShifts, setWorkShifts] = useState<WorkShiftDto[]>([]);
  const [liveWorkShifts, setLiveWorkShifts] = useState<WorkShiftDto[]>([]);
  const [workShiftPage, setWorkShiftPage] = useState(1);
  const [workShiftMeta, setWorkShiftMeta] = useState<PageMeta | null>(null);
  const [editingShiftId, setEditingShiftId] = useState<string | null>(null);
  const [shiftCode, setShiftCode] = useState('');
  const [shiftName, setShiftName] = useState('');
  const [shiftStart, setShiftStart] = useState('09:00');
  const [shiftEnd, setShiftEnd] = useState('18:00');
  const [shiftBreak, setShiftBreak] = useState('60');
  const [shiftLateGrace, setShiftLateGrace] = useState('0');
  const [shiftEarlyGrace, setShiftEarlyGrace] = useState('0');
  const [shiftWeekdays, setShiftWeekdays] = useState('31');
  const [shiftActive, setShiftActive] = useState(true);
  const [empDefaultShiftId, setEmpDefaultShiftId] = useState('');
  const [shiftReportFrom, setShiftReportFrom] = useState(() => todayIsoDate());
  const [shiftReportTo, setShiftReportTo] = useState(() => todayIsoDate());
  const [shiftReportEmployeeId, setShiftReportEmployeeId] = useState('');
  const [shiftReportRows, setShiftReportRows] = useState<ShiftAttendanceReportRowDto[]>([]);
  const [rosterFrom, setRosterFrom] = useState(() => todayIsoDate());
  const [rosterTo, setRosterTo] = useState(() => todayIsoDate());
  const [rosterEmployeeId, setRosterEmployeeId] = useState('');
  const [rosterWorkDate, setRosterWorkDate] = useState(() => todayIsoDate());
  const [rosterShiftId, setRosterShiftId] = useState('');
  const [rosterEntries, setRosterEntries] = useState<ShiftRosterEntryDto[]>([]);

  const [leaveEmployeeId, setLeaveEmployeeId] = useState('');
  const [leaveType, setLeaveType] = useState<LeaveType>(LeaveType.ANNUAL);
  const [leaveStart, setLeaveStart] = useState(() => todayIsoDate());
  const [leaveEnd, setLeaveEnd] = useState(() => todayIsoDate());
  const [leaveDays, setLeaveDays] = useState('1');
  const [leaveReason, setLeaveReason] = useState('');

  const [policyType, setPolicyType] = useState<LeaveType>(LeaveType.ANNUAL);
  const [policyDays, setPolicyDays] = useState('10');
  const [policyAccrualMode, setPolicyAccrualMode] = useState<LeaveAccrualMode>(
    LeaveAccrualMode.FULL,
  );
  const [policyCarryoverMax, setPolicyCarryoverMax] = useState('0');
  const [balanceEmployeeId, setBalanceEmployeeId] = useState('');
  const [balanceYear, setBalanceYear] = useState(String(new Date().getFullYear()));
  const [balanceYearDraft, setBalanceYearDraft] = useState(String(new Date().getFullYear()));
  const [accrueMonth, setAccrueMonth] = useState(String(currentYearMonth().month));

  const [otEmployeeId, setOtEmployeeId] = useState('');
  const [otWorkDate, setOtWorkDate] = useState(() => todayIsoDate());
  const [otHours, setOtHours] = useState('2');
  const [otReason, setOtReason] = useState('');

  const nowYm = currentYearMonth();
  const [payYear, setPayYear] = useState(String(nowYm.year));
  const [payMonth, setPayMonth] = useState(String(nowYm.month));
  const [selectedPayrollId, setSelectedPayrollId] = useState<string | null>(null);
  const [bankAccounts, setBankAccounts] = useState<BankAccountDto[]>([]);
  const [glAccounts, setGlAccounts] = useState<GlAccountDto[]>([]);
  const [payrollGlMapping, setPayrollGlMapping] = useState<PayrollGlMappingDto | null>(null);
  const [mapExpenseId, setMapExpenseId] = useState('');
  const [mapWagesId, setMapWagesId] = useState('');
  const [mapSocialId, setMapSocialId] = useState('');
  const [payoutAmountById, setPayoutAmountById] = useState<Record<string, string>>({});
  const [payoutBankById, setPayoutBankById] = useState<Record<string, string>>({});

  const orgMap = useMemo(() => new Map(orgs.map((row) => [row.id, row])), [orgs]);
  const userMap = useMemo(() => new Map(users.map((row) => [row.id, row])), [users]);
  const employeeMap = useMemo(() => {
    const map = new Map(liveEmployees.map((row) => [row.id, row]));
    for (const row of employees) map.set(row.id, row);
    return map;
  }, [employees, liveEmployees]);
  const activeEmployees = useMemo(
    () => liveEmployees.filter((row) => row.status === EmployeeStatus.ACTIVE),
    [liveEmployees],
  );
  const expenseAccounts = useMemo(
    () => glAccounts.filter((row) => row.isPostable && row.type === GlAccountType.EXPENSE),
    [glAccounts],
  );
  const liabilityAccounts = useMemo(
    () => glAccounts.filter((row) => row.isPostable && row.type === GlAccountType.LIABILITY),
    [glAccounts],
  );
  const selectedPayroll = useMemo(
    () => payrollRuns.find((row) => row.id === selectedPayrollId) ?? null,
    [payrollRuns, selectedPayrollId],
  );

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [
        nextOrgs,
        nextUsers,
        nextLiveEmployees,
        nextEmployees,
        pagedAttendance,
        pagedPunches,
        pagedDevices,
        pagedShifts,
        liveShiftPage,
        pagedLeave,
        pagedPolicies,
        pagedOt,
        pagedPayroll,
        nextBanks,
        nextGlAccounts,
        nextPayrollMapping,
      ] = await Promise.all([
        organizationApi.listOrganizations(),
        usersApi.listUsers({ page: 1, pageSize: 100 }).then((paged) => paged.items),
        employeeApi.list({ page: 1, pageSize: 100 }),
        employeeApi.list({
          page: 1,
          pageSize: 20,
          deletedOnly: showDeletedEmployees || undefined,
        }),
        attendanceApi.list({
          page: 1,
          pageSize: 20,
          employeeId: attFilterEmployeeId || undefined,
          from: attFrom || undefined,
          to: attTo || undefined,
        }),
        punchApi.list({ page: 1, pageSize: 20 }),
        punchDeviceApi
          .list({ page: 1, pageSize: 20 })
          .catch(() => ({
            items: [] as PunchDeviceDto[],
            meta: { page: 1, pageSize: 20, total: 0, totalPages: 1 },
          })),
        workShiftApi
          .list({ page: 1, pageSize: 20 })
          .catch(() => ({
            items: [] as WorkShiftDto[],
            meta: { page: 1, pageSize: 20, total: 0, totalPages: 1 },
          })),
        workShiftApi
          .list({ page: 1, pageSize: 100 })
          .catch(() => ({
            items: [] as WorkShiftDto[],
            meta: { page: 1, pageSize: 100, total: 0, totalPages: 1 },
          })),
        leaveRequestApi.list({ page: 1, pageSize: 30 }),
        leavePolicyApi.list({ page: 1, pageSize: 20 }),
        overtimeRequestApi.list({ page: 1, pageSize: 30 }),
        payrollRunApi.list({ page: 1, pageSize: 20 }),
        bankAccountApi
          .list({ page: 1, pageSize: 100 })
          .then((paged) => paged.items)
          .catch(() => [] as BankAccountDto[]),
        glAccountApi
          .list({ page: 1, pageSize: 100 })
          .then((paged) => paged.items)
          .catch(() => [] as GlAccountDto[]),
        payrollGlMappingApi.get().catch(() => null),
      ]);
      setOrgs(nextOrgs);
      setUsers(nextUsers);
      setLiveEmployees(nextLiveEmployees.items);
      setEmployees(nextEmployees.items);
      setEmployeePage(1);
      setEmployeeMeta(nextEmployees.meta);
      setRecords(pagedAttendance.items);
      setPunches(pagedPunches.items);
      setPunchDevices(pagedDevices.items);
      setPunchDevicePage(1);
      setPunchDeviceMeta(pagedDevices.meta);
      setWorkShifts(pagedShifts.items);
      setWorkShiftPage(1);
      setWorkShiftMeta(pagedShifts.meta);
      setLiveWorkShifts(liveShiftPage.items);
      setLeaveRequests(pagedLeave.items);
      setLeavePage(1);
      setLeaveMeta(pagedLeave.meta);
      setLeavePolicies(pagedPolicies.items);
      setLeavePolicyPage(1);
      setLeavePolicyMeta(pagedPolicies.meta);
      setOvertimeRequests(pagedOt.items);
      setOtPage(1);
      setOtMeta(pagedOt.meta);
      setPayrollRuns(pagedPayroll.items);
      setPayrollPage(1);
      setPayrollMeta(pagedPayroll.meta);
      setBankAccounts(nextBanks.filter((row) => row.isActive));
      setGlAccounts(nextGlAccounts);
      setPayrollGlMapping(nextPayrollMapping);
      if (nextPayrollMapping) {
        setMapExpenseId(nextPayrollMapping.expenseAccountId);
        setMapWagesId(nextPayrollMapping.wagesPayableAccountId);
        setMapSocialId(nextPayrollMapping.socialPayableAccountId);
      }
      setEmpOrgId((value) => value || nextOrgs[0]?.id || '');
      const firstActive =
        nextLiveEmployees.items.find((row) => row.status === EmployeeStatus.ACTIVE)?.id || '';
      setAttEmployeeId((value) => value || firstActive);
      setLeaveEmployeeId((value) => value || firstActive);
      setBalanceEmployeeId((value) => value || firstActive);
      setOtEmployeeId((value) => value || firstActive);
      setSelectedPayrollId((value) => {
        if (value && pagedPayroll.items.some((row) => row.id === value)) return value;
        return pagedPayroll.items[0]?.id ?? null;
      });
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setLoading(false);
      setHasLoaded(true);
    }
  }, [attFilterEmployeeId, attFrom, attTo, showDeletedEmployees, t]);

  async function loadEmployeePage(page: number) {
    setPageBusy('employees');
    setError(null);
    try {
      const paged = await employeeApi.list({
        page,
        pageSize: 20,
        deletedOnly: showDeletedEmployees || undefined,
      });
      setEmployees(paged.items);
      setEmployeePage(page);
      setEmployeeMeta(paged.meta);
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setPageBusy(null);
    }
  }

  async function loadPunchDevicesPage(page: number) {
    setPageBusy('punch-devices');
    setError(null);
    try {
      const paged = await punchDeviceApi.list({ page, pageSize: 20 });
      setPunchDevices(paged.items);
      setPunchDevicePage(page);
      setPunchDeviceMeta(paged.meta);
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setPageBusy(null);
    }
  }

  async function loadWorkShiftsPage(page: number) {
    setPageBusy('work-shifts');
    setError(null);
    try {
      const paged = await workShiftApi.list({ page, pageSize: 20 });
      setWorkShifts(paged.items);
      setWorkShiftPage(page);
      setWorkShiftMeta(paged.meta);
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setPageBusy(null);
    }
  }

  async function loadLeavePoliciesPage(page: number) {
    setPageBusy('leave-policies');
    setError(null);
    try {
      const paged = await leavePolicyApi.list({ page, pageSize: 20 });
      setLeavePolicies(paged.items);
      setLeavePolicyPage(page);
      setLeavePolicyMeta(paged.meta);
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setPageBusy(null);
    }
  }

  async function loadLeavePage(page: number) {
    setPageBusy('leave');
    setError(null);
    try {
      const paged = await leaveRequestApi.list({ page, pageSize: 30 });
      setLeaveRequests(paged.items);
      setLeavePage(page);
      setLeaveMeta(paged.meta);
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setPageBusy(null);
    }
  }

  async function loadOvertimePage(page: number) {
    setPageBusy('overtime');
    setError(null);
    try {
      const paged = await overtimeRequestApi.list({ page, pageSize: 30 });
      setOvertimeRequests(paged.items);
      setOtPage(page);
      setOtMeta(paged.meta);
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setPageBusy(null);
    }
  }

  async function loadPayrollPage(page: number) {
    setPageBusy('payroll');
    setError(null);
    try {
      const paged = await payrollRunApi.list({ page, pageSize: 20 });
      setPayrollRuns(paged.items);
      setPayrollPage(page);
      setPayrollMeta(paged.meta);
      setSelectedPayrollId(paged.items[0]?.id ?? null);
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setPageBusy(null);
    }
  }

  const refreshBalances = useCallback(async () => {
    const emp =
      balanceEmployeeId || employees.find((row) => row.status === EmployeeStatus.ACTIVE)?.id || '';
    if (!emp) {
      setLeaveBalances([]);
      return;
    }
    const yearNum = Number(balanceYear) || new Date().getFullYear();
    try {
      // List is read-only; ensure/catch-up happens on query (Load) or Accrue.
      const paged = await leaveBalanceApi.list({
        employeeId: emp,
        year: yearNum,
        page: 1,
        pageSize: 100,
      });
      setLeaveBalances(paged.items);
    } catch (err) {
      setError(formatPanelError(err, t));
    }
  }, [balanceEmployeeId, balanceYear, employees, t]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    void refreshBalances();
  }, [refreshBalances]);

  function resetEmployeeForm() {
    setEditingEmployeeId(null);
    setEmpCode('');
    setEmpName('');
    setEmpUserId('');
    setEmpStatus(EmployeeStatus.ACTIVE);
    setEmpHireDate('');
    setEmpTerminationDate('');
    setEmpPhone('');
    setEmpEmail('');
    setEmpNotes('');
    setEmpBaseSalary('');
    setEmpPieceRate('');
    setEmpCommissionRate('');
    setEmpContributionBase('');
    setEmpSiEmployeeRate('');
    setEmpSiEmployerRate('');
    setEmpHfEmployeeRate('');
    setEmpHfEmployerRate('');
    setEmpDefaultShiftId('');
    setEmpOrgId(orgs[0]?.id || '');
  }

  function resetShiftForm() {
    setEditingShiftId(null);
    setShiftCode('');
    setShiftName('');
    setShiftStart('09:00');
    setShiftEnd('18:00');
    setShiftBreak('60');
    setShiftLateGrace('0');
    setShiftEarlyGrace('0');
    setShiftWeekdays('31');
    setShiftActive(true);
  }

  function startEditShift(row: WorkShiftDto) {
    setEditingShiftId(row.id);
    setShiftCode(row.code);
    setShiftName(row.name);
    setShiftStart(row.startTime);
    setShiftEnd(row.endTime);
    setShiftBreak(String(row.breakMinutes));
    setShiftLateGrace(String(row.lateGraceMinutes));
    setShiftEarlyGrace(String(row.earlyLeaveGraceMinutes));
    setShiftWeekdays(String(row.workWeekdays));
    setShiftActive(row.isActive);
  }

  function startEditEmployee(row: EmployeeDto) {
    setEditingEmployeeId(row.id);
    setEmpCode(row.code);
    setEmpName(row.name);
    setEmpOrgId(row.organizationId);
    setEmpUserId(row.userId ?? '');
    setEmpStatus(row.status);
    setEmpHireDate(row.hireDate ?? '');
    setEmpTerminationDate(row.terminationDate ?? '');
    setEmpPhone(row.phone ?? '');
    setEmpEmail(row.email ?? '');
    setEmpNotes(row.notes ?? '');
    setEmpBaseSalary(row.baseSalary == null ? '' : String(row.baseSalary));
    setEmpPieceRate(row.pieceRate == null ? '' : String(row.pieceRate));
    setEmpCommissionRate(row.commissionRate == null ? '' : String(row.commissionRate));
    setEmpContributionBase(row.contributionBase == null ? '' : String(row.contributionBase));
    setEmpSiEmployeeRate(row.siEmployeeRate == null ? '' : String(row.siEmployeeRate));
    setEmpSiEmployerRate(row.siEmployerRate == null ? '' : String(row.siEmployerRate));
    setEmpHfEmployeeRate(row.hfEmployeeRate == null ? '' : String(row.hfEmployeeRate));
    setEmpHfEmployerRate(row.hfEmployerRate == null ? '' : String(row.hfEmployerRate));
    setEmpDefaultShiftId(row.defaultShiftId ?? '');
  }

  async function onSubmitEmployee(event: SubmitEvent) {
    event.preventDefault();
    setError(null);
    setMessage(null);
    if (!empCode.trim() || !empName.trim() || !empOrgId) {
      setError(t('hr.employeeCodeNameOrgRequired'));
      return;
    }
    let baseSalary: number | null | undefined;
    if (empBaseSalary.trim() === '') {
      baseSalary = null;
    } else {
      const n = Number(empBaseSalary);
      if (!Number.isFinite(n) || n < 0) {
        setError(t('hr.baseSalaryNonNegative'));
        return;
      }
      baseSalary = n;
    }
    let pieceRate: number | null | undefined;
    if (empPieceRate.trim() === '') {
      pieceRate = null;
    } else {
      const n = Number(empPieceRate);
      if (!Number.isFinite(n) || n < 0) {
        setError(t('hr.pieceRateNonNegative'));
        return;
      }
      pieceRate = n;
    }
    let commissionRate: number | null | undefined;
    if (empCommissionRate.trim() === '') {
      commissionRate = null;
    } else {
      const n = Number(empCommissionRate);
      if (!Number.isFinite(n) || n < 0 || n > 100) {
        setError(t('hr.commissionRateRange'));
        return;
      }
      commissionRate = n;
    }
    let contributionBase: number | null | undefined;
    if (empContributionBase.trim() === '') {
      contributionBase = null;
    } else {
      const n = Number(empContributionBase);
      if (!Number.isFinite(n) || n < 0) {
        setError(t('hr.contributionBaseNonNegative'));
        return;
      }
      contributionBase = n;
    }
    const parsePercent = (raw: string, errorKey: MessageKey): number | null | undefined => {
      if (raw.trim() === '') return null;
      const n = Number(raw);
      if (!Number.isFinite(n) || n < 0 || n > 100) {
        setError(t(errorKey));
        return undefined;
      }
      return n;
    };
    const siEmployeeRate = parsePercent(empSiEmployeeRate, 'hr.siRateRange');
    if (siEmployeeRate === undefined) return;
    const siEmployerRate = parsePercent(empSiEmployerRate, 'hr.siRateRange');
    if (siEmployerRate === undefined) return;
    const hfEmployeeRate = parsePercent(empHfEmployeeRate, 'hr.hfRateRange');
    if (hfEmployeeRate === undefined) return;
    const hfEmployerRate = parsePercent(empHfEmployerRate, 'hr.hfRateRange');
    if (hfEmployerRate === undefined) return;
    setBusyId(editingEmployeeId ? `emp-edit-${editingEmployeeId}` : 'create-emp');
    try {
      const body = {
        code: empCode.trim(),
        name: empName.trim(),
        organizationId: empOrgId,
        userId: empUserId || null,
        status: empStatus,
        hireDate: empHireDate || null,
        terminationDate: empTerminationDate || null,
        phone: empPhone.trim() || undefined,
        email: empEmail.trim() || undefined,
        notes: empNotes.trim() || undefined,
        baseSalary,
        pieceRate,
        commissionRate,
        contributionBase,
        siEmployeeRate,
        siEmployerRate,
        hfEmployeeRate,
        hfEmployerRate,
        defaultShiftId: empDefaultShiftId || null,
      };
      if (editingEmployeeId) {
        const updated = await employeeApi.update(editingEmployeeId, body);
        setMessage(t('hr.employeeUpdated', { code: updated.code }));
      } else {
        const created = await employeeApi.create(body);
        setMessage(t('hr.employeeCreated', { code: created.code }));
      }
      resetEmployeeForm();
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onSubmitShift(event: SubmitEvent) {
    event.preventDefault();
    setError(null);
    setMessage(null);
    if (!shiftCode.trim() || !shiftStart.trim() || !shiftEnd.trim()) {
      setError(t('hr.shift.codeTimeRequired'));
      return;
    }
    const breakMinutes = Number(shiftBreak || '0');
    const lateGraceMinutes = Number(shiftLateGrace || '0');
    const earlyLeaveGraceMinutes = Number(shiftEarlyGrace || '0');
    const workWeekdays = Number(shiftWeekdays || '31');
    if (
      ![breakMinutes, lateGraceMinutes, earlyLeaveGraceMinutes, workWeekdays].every(
        (n) => Number.isInteger(n) && n >= 0,
      ) ||
      workWeekdays > 127
    ) {
      setError(t('hr.shift.invalidWeekdays'));
      return;
    }
    setBusyId(editingShiftId ? `shift-edit-${editingShiftId}` : 'create-shift');
    try {
      const body = {
        code: shiftCode.trim(),
        name: shiftName.trim() || shiftCode.trim(),
        startTime: shiftStart.trim(),
        endTime: shiftEnd.trim(),
        breakMinutes,
        lateGraceMinutes,
        earlyLeaveGraceMinutes,
        workWeekdays,
        isActive: shiftActive,
      };
      if (editingShiftId) {
        const updated = await workShiftApi.update(editingShiftId, body);
        setMessage(t('hr.shift.updated', { code: updated.code }));
      } else {
        const created = await workShiftApi.create(body);
        setMessage(t('hr.shift.created', { code: created.code }));
      }
      resetShiftForm();
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onDeleteShift(row: WorkShiftDto) {
    if (!window.confirm(t('hr.shift.confirmDelete', { code: row.code }))) return;
    setBusyId(`shift-del-${row.id}`);
    setError(null);
    setMessage(null);
    try {
      await workShiftApi.delete(row.id);
      setMessage(t('hr.shift.deleted'));
      if (editingShiftId === row.id) resetShiftForm();
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onQueryShiftReport(event: SubmitEvent) {
    event.preventDefault();
    setError(null);
    setMessage(null);
    if (!shiftReportFrom || !shiftReportTo) {
      setError(t('hr.shift.reportRangeRequired'));
      return;
    }
    setBusyId('shift-report');
    try {
      const rows = await workShiftApi.report({
        from: shiftReportFrom,
        to: shiftReportTo,
        employeeId: shiftReportEmployeeId || undefined,
      });
      setShiftReportRows(rows);
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onLoadRoster(event?: SubmitEvent) {
    event?.preventDefault();
    setError(null);
    setMessage(null);
    if (!rosterFrom || !rosterTo) {
      setError(t('hr.roster.rangeRequired'));
      return;
    }
    setBusyId('roster-load');
    try {
      const rows = await shiftRosterApi.list({
        from: rosterFrom,
        to: rosterTo,
        employeeId: rosterEmployeeId || undefined,
      });
      setRosterEntries(rows);
      setMessage(t('hr.roster.loaded', { count: rows.length }));
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onSaveRosterDay(event: SubmitEvent) {
    event.preventDefault();
    setError(null);
    setMessage(null);
    if (!rosterEmployeeId || !rosterWorkDate) {
      setError(t('hr.roster.employeeDateRequired'));
      return;
    }
    setBusyId('roster-save');
    try {
      await shiftRosterApi.upsert({
        entries: [
          {
            employeeId: rosterEmployeeId,
            workDate: rosterWorkDate,
            shiftId: rosterShiftId.trim() ? rosterShiftId : null,
          },
        ],
      });
      setMessage(t('hr.roster.saved'));
      await onLoadRoster();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onClearRoster() {
    if (!rosterFrom || !rosterTo) {
      setError(t('hr.roster.rangeRequired'));
      return;
    }
    if (!window.confirm(t('hr.roster.confirmClear'))) return;
    setError(null);
    setMessage(null);
    setBusyId('roster-clear');
    try {
      const result = await shiftRosterApi.clear({
        from: rosterFrom,
        to: rosterTo,
        employeeId: rosterEmployeeId || undefined,
      });
      setMessage(t('hr.roster.cleared', { deleted: result.deleted }));
      await onLoadRoster();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onDeleteEmployee(row: EmployeeDto) {
    if (!window.confirm(t('hr.confirmDeleteEmployee', { code: row.code }))) return;
    setBusyId(row.id);
    setError(null);
    setMessage(null);
    try {
      await employeeApi.delete(row.id);
      setMessage(t('hr.employeeDeleted', { code: row.code }));
      if (editingEmployeeId === row.id) resetEmployeeForm();
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onRestoreEmployee(row: EmployeeDto) {
    setBusyId(row.id);
    setError(null);
    setMessage(null);
    try {
      const restored = await employeeApi.restore(row.id);
      setMessage(t('hr.employeeRestored', { code: restored.code }));
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onCreateAttendance(event: SubmitEvent) {
    event.preventDefault();
    setError(null);
    setMessage(null);
    if (!attEmployeeId || !attWorkDate) {
      setError(t('hr.attendanceEmployeeDateRequired'));
      return;
    }
    const hours = attHours.trim() === '' ? undefined : Number(attHours);
    if (hours !== undefined && (!Number.isFinite(hours) || hours < 0)) {
      setError(t('hr.hoursNonNegative'));
      return;
    }
    setBusyId('create-att');
    try {
      const created = await attendanceApi.create({
        employeeId: attEmployeeId,
        workDate: attWorkDate,
        status: attStatus,
        hours: hours ?? null,
        notes: attNotes.trim() || undefined,
      });
      setMessage(
        t('hr.attendanceCreated', {
          workDate: created.workDate,
          status: attendanceStatusLabel(created.status),
        }),
      );
      setAttNotes('');
      setAttHours('');
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onDeleteAttendance(row: AttendanceRecordDto) {
    if (!window.confirm(t('hr.confirmDeleteAttendance', { workDate: row.workDate }))) {
      return;
    }
    setBusyId(row.id);
    setError(null);
    setMessage(null);
    try {
      await attendanceApi.delete(row.id);
      setMessage(t('hr.attendanceDeleted'));
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onImportPunches(event: SubmitEvent) {
    event.preventDefault();
    setError(null);
    setMessage(null);
    if (!punchCsv.trim()) {
      setError(t('hr.punch.csvRequired'));
      return;
    }
    setBusyId('import-punches');
    try {
      const result = await punchApi.import({ csv: punchCsv });
      setMessage(
        t('hr.punch.imported', {
          imported: result.imported,
          skipped: result.skipped,
          attendance: result.attendanceUpserted,
          errors: result.errors.length,
        }),
      );
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  function resetDeviceForm() {
    setEditingDeviceId(null);
    setDeviceCode('');
    setDeviceName('');
    setDeviceFormat(PunchVendorFormat.GENERIC);
    setDeviceActive(true);
  }

  function startEditDevice(row: PunchDeviceDto) {
    setEditingDeviceId(row.id);
    setDeviceCode(row.code);
    setDeviceName(row.name);
    setDeviceFormat(row.vendorFormat as PunchVendorFormat);
    setDeviceActive(row.isActive);
    setLastDeviceToken(null);
  }

  async function onSubmitDevice(event: SubmitEvent) {
    event.preventDefault();
    setError(null);
    setMessage(null);
    if (!deviceCode.trim() || !deviceName.trim()) {
      setError(t('hr.punch.device.codeNameRequired'));
      return;
    }
    setBusyId('save-device');
    try {
      const body = {
        code: deviceCode.trim(),
        name: deviceName.trim(),
        vendorFormat: deviceFormat,
        isActive: deviceActive,
      };
      if (editingDeviceId) {
        const updated = await punchDeviceApi.update(editingDeviceId, body);
        setMessage(t('hr.punch.device.updated', { code: updated.code }));
        setLastDeviceToken(null);
      } else {
        const created = await punchDeviceApi.create(body);
        setMessage(t('hr.punch.device.created', { code: created.code }));
        setLastDeviceToken(created.plainToken);
      }
      resetDeviceForm();
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onRotateDeviceToken(row: PunchDeviceDto) {
    setError(null);
    setMessage(null);
    setBusyId(`rotate-${row.id}`);
    try {
      const rotated = await punchDeviceApi.rotateToken(row.id);
      setLastDeviceToken(rotated.plainToken);
      setMessage(t('hr.punch.device.tokenRotated', { code: rotated.code }));
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onDeleteDevice(row: PunchDeviceDto) {
    if (!window.confirm(t('hr.punch.device.confirmDelete', { code: row.code }))) {
      return;
    }
    setError(null);
    setMessage(null);
    setBusyId(row.id);
    try {
      await punchDeviceApi.delete(row.id);
      setMessage(t('hr.punch.device.deleted'));
      if (editingDeviceId === row.id) resetDeviceForm();
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onCreateLeave(event: SubmitEvent) {
    event.preventDefault();
    setError(null);
    setMessage(null);
    if (!leaveEmployeeId || !leaveStart || !leaveEnd) {
      setError(t('hr.leaveEmployeeDatesRequired'));
      return;
    }
    const days = Number(leaveDays);
    if (!Number.isFinite(days) || days <= 0) {
      setError(t('hr.leaveDaysPositive'));
      return;
    }
    setBusyId('create-leave');
    try {
      const created = await leaveRequestApi.create({
        employeeId: leaveEmployeeId,
        leaveType,
        startDate: leaveStart,
        endDate: leaveEnd,
        days,
        reason: leaveReason.trim() || undefined,
      });
      setMessage(t('hr.leaveCreated', { number: created.number }));
      setLeaveReason('');
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onCreatePolicy(event: SubmitEvent) {
    event.preventDefault();
    setError(null);
    setMessage(null);
    const days = Number(policyDays);
    if (!Number.isFinite(days) || days <= 0) {
      setError(t('hr.annualDaysPositive'));
      return;
    }
    const carry = Number(policyCarryoverMax);
    if (!Number.isFinite(carry) || carry < 0) {
      setError(t('hr.annualDaysPositive'));
      return;
    }
    setBusyId('create-policy');
    try {
      const created = await leavePolicyApi.create({
        leaveType: policyType,
        annualDays: days,
        accrualMode: policyAccrualMode,
        carryoverMaxDays: carry,
      });
      setMessage(
        t('hr.policySaved', {
          type: leaveTypeLabel(created.leaveType),
          days: created.annualDays,
          mode: accrualModeLabel(created.accrualMode),
          carry: created.carryoverMaxDays,
        }),
      );
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onDeletePolicy(row: LeavePolicyDto) {
    if (!window.confirm(t('hr.confirmDeletePolicy', { type: leaveTypeLabel(row.leaveType) }))) {
      return;
    }
    setBusyId(`del-policy-${row.id}`);
    setError(null);
    setMessage(null);
    try {
      await leavePolicyApi.delete(row.id);
      setMessage(t('hr.policyDeleted'));
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onLoadBalances() {
    if (!balanceEmployeeId) {
      setError(t('hr.selectEmployeeForBalance'));
      return;
    }
    const yearNum = Number(balanceYear);
    const monthNum = Number(accrueMonth) || new Date().getMonth() + 1;
    if (!Number.isInteger(yearNum) || yearNum < 2000) {
      setError(t('hr.invalidYear'));
      return;
    }
    setBusyId('load-balances');
    setError(null);
    setMessage(null);
    try {
      await leaveBalanceApi.accrue({
        year: yearNum,
        month: monthNum,
        employeeId: balanceEmployeeId,
      });
      const paged = await leaveBalanceApi.list({
        employeeId: balanceEmployeeId,
        year: yearNum,
        page: 1,
        pageSize: 100,
      });
      setLeaveBalances(paged.items);
      setMessage(
        t('hr.balancesLoaded', { year: yearNum, count: paged.items.length }),
      );
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onAccrueBalances() {
    if (!balanceEmployeeId) {
      setError(t('hr.selectEmployeeForBalance'));
      return;
    }
    const yearNum = Number(balanceYear);
    const monthNum = Number(accrueMonth);
    if (!Number.isInteger(yearNum) || yearNum < 2000) {
      setError(t('hr.invalidYear'));
      return;
    }
    if (!Number.isInteger(monthNum) || monthNum < 1 || monthNum > 12) {
      setError(t('hr.invalidYear'));
      return;
    }
    setBusyId('accrue-balances');
    setError(null);
    setMessage(null);
    try {
      const result = await leaveBalanceApi.accrue({
        year: yearNum,
        month: monthNum,
        employeeId: balanceEmployeeId,
      });
      const paged = await leaveBalanceApi.list({
        employeeId: balanceEmployeeId,
        year: yearNum,
        page: 1,
        pageSize: 100,
      });
      setLeaveBalances(paged.items);
      setMessage(
        t('hr.accrueDone', {
          year: result.year,
          month: result.month,
          updated: result.updated,
        }),
      );
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onCarryoverBalances() {
    if (!balanceEmployeeId) {
      setError(t('hr.selectEmployeeForBalance'));
      return;
    }
    const yearNum = Number(balanceYear);
    if (!Number.isInteger(yearNum) || yearNum < 2000) {
      setError(t('hr.invalidYear'));
      return;
    }
    setBusyId('carryover-balances');
    setError(null);
    setMessage(null);
    try {
      const result = await leaveBalanceApi.carryover({
        fromYear: yearNum,
        employeeId: balanceEmployeeId,
      });
      const paged = await leaveBalanceApi.list({
        employeeId: balanceEmployeeId,
        year: result.toYear,
        page: 1,
        pageSize: 100,
      });
      setLeaveBalances(paged.items);
      setBalanceYear(String(result.toYear));
      setBalanceYearDraft(String(result.toYear));
      setMessage(
        t('hr.carryoverDone', {
          fromYear: result.fromYear,
          toYear: result.toYear,
          updated: result.updated,
        }),
      );
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function runLeaveAction(
    row: LeaveRequestDto,
    action: 'submit' | 'approve' | 'reject' | 'cancel' | 'delete',
  ) {
    setBusyId(`${action}-leave-${row.id}`);
    setError(null);
    setMessage(null);
    try {
      if (action === 'delete') {
        if (!window.confirm(t('hr.confirmDeleteLeave', { number: row.number }))) {
          return;
        }
        await leaveRequestApi.delete(row.id);
        setMessage(t('hr.leaveDeleted', { number: row.number }));
      } else {
        const updated = await leaveRequestApi[action](row.id);
        setMessage(
          t('hr.statusChanged', {
            number: updated.number,
            status: updated.status,
          }),
        );
      }
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onCreateOvertime(event: SubmitEvent) {
    event.preventDefault();
    setError(null);
    setMessage(null);
    if (!otEmployeeId || !otWorkDate) {
      setError(t('hr.otEmployeeDateRequired'));
      return;
    }
    const hours = Number(otHours);
    if (!Number.isFinite(hours) || hours <= 0) {
      setError(t('hr.otHoursPositive'));
      return;
    }
    setBusyId('create-ot');
    try {
      const created = await overtimeRequestApi.create({
        employeeId: otEmployeeId,
        workDate: otWorkDate,
        hours,
        reason: otReason.trim() || undefined,
      });
      setMessage(t('hr.otCreated', { number: created.number }));
      setOtReason('');
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function runOtAction(
    row: OvertimeRequestDto,
    action: 'submit' | 'approve' | 'reject' | 'cancel' | 'delete',
  ) {
    setBusyId(`${action}-ot-${row.id}`);
    setError(null);
    setMessage(null);
    try {
      if (action === 'delete') {
        if (!window.confirm(t('hr.confirmDeleteOt', { number: row.number }))) {
          return;
        }
        await overtimeRequestApi.delete(row.id);
        setMessage(t('hr.otDeleted', { number: row.number }));
      } else {
        const updated = await overtimeRequestApi[action](row.id);
        setMessage(
          t('hr.statusChanged', {
            number: updated.number,
            status: updated.status,
          }),
        );
      }
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onSavePayrollGlMapping(event: SubmitEvent) {
    event.preventDefault();
    setError(null);
    setMessage(null);
    if (!mapExpenseId || !mapWagesId || !mapSocialId) {
      setError(t('hr.payrollMappingRequired'));
      return;
    }
    setBusyId('save-payroll-mapping');
    try {
      const saved = await payrollGlMappingApi.update({
        expenseAccountId: mapExpenseId,
        wagesPayableAccountId: mapWagesId,
        socialPayableAccountId: mapSocialId,
      });
      setPayrollGlMapping(saved);
      setMapExpenseId(saved.expenseAccountId);
      setMapWagesId(saved.wagesPayableAccountId);
      setMapSocialId(saved.socialPayableAccountId);
      setMessage(
        t('hr.payrollMappingSaved', {
          expense: saved.expenseAccountCode,
          wages: saved.wagesPayableAccountCode,
          social: saved.socialPayableAccountCode,
        }),
      );
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onCreatePayroll(event: SubmitEvent) {
    event.preventDefault();
    setError(null);
    setMessage(null);
    const year = Number(payYear);
    const month = Number(payMonth);
    if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) {
      setError(t('hr.validYearMonthRequired'));
      return;
    }
    setBusyId('create-payroll');
    try {
      const created = await payrollRunApi.create({ year, month });
      setMessage(
        t('hr.payrollCreated', {
          number: created.number,
          year: created.year,
          month: String(created.month).padStart(2, '0'),
        }),
      );
      setSelectedPayrollId(created.id);
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function runPayrollAction(
    row: PayrollRunDto,
    action: 'recalculate' | 'post' | 'payout' | 'cancel',
  ) {
    setBusyId(`${action}-pay-${row.id}`);
    setError(null);
    setMessage(null);
    try {
      if (
        action === 'cancel' &&
        !window.confirm(t('hr.confirmCancelPayroll', { number: row.number }))
      ) {
        return;
      }
      let payoutAmount: number | undefined;
      let payoutBankId: string | undefined;
      if (action === 'payout') {
        const open = Number(row.openAmount ?? 0);
        const rawAmount = (payoutAmountById[row.id] ?? '').trim();
        if (rawAmount) {
          payoutAmount = Number(rawAmount);
          if (!Number.isFinite(payoutAmount) || payoutAmount <= 0) {
            throw new Error(t('hr.payroll.payoutAmountPositive'));
          }
        } else {
          payoutAmount = open > 0 ? open : undefined;
        }
        const amountLabel = payoutAmount != null ? String(payoutAmount) : String(open);
        if (
          !window.confirm(
            t('hr.confirmPayoutPartial', {
              number: row.number,
              amount: amountLabel,
              open: String(open),
            }),
          )
        ) {
          return;
        }
        payoutBankId = payoutBankById[row.id]?.trim() || undefined;
      }
      const updated =
        action === 'payout'
          ? await payrollRunApi.payout(row.id, {
              amount: payoutAmount,
              bankAccountId: payoutBankId,
            })
          : await payrollRunApi[action](row.id);
      setMessage(
        t('hr.statusChanged', {
          number: updated.number,
          status: updated.status,
        }),
      );
      setSelectedPayrollId(updated.id);
      if (action === 'payout') {
        setPayoutAmountById((prev) => {
          const next = { ...prev };
          delete next[row.id];
          return next;
        });
      }
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  if (!hasLoaded && loading) {
    return (
      <div className="page">
        <div className="page-header">
          <div>
            <PageHeaderHeading href="/hr">{t('hr.pageTitle')}</PageHeaderHeading>
            <p className="lede">{t('hr.pageLedeShort')}</p>
          </div>
        </div>
        <StatusBanner error={error} message={message} loading={t('hr.loading')} />
        <PageContentLoading />
      </div>
    );
  }

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <PageHeaderHeading href="/hr">{t('hr.pageTitle')}</PageHeaderHeading>
          <p className="lede">{t('hr.pageLede')}</p>
        </div>
        <Button type="button" variant="secondary" onClick={() => void refresh()}>
          {t('common.refresh')}
        </Button>
      </div>

      <StatusBanner message={message} error={error} loading={loading ? t('hr.loading') : null} />

      <div className="panel">
        <div className="panel-toolbar">
          <h2>{t('hr.employeesTitle')}</h2>
          <Field orientation="horizontal" className="w-auto items-center gap-2">
            <Checkbox
              id="show-deleted-employees"
              checked={showDeletedEmployees}
              onCheckedChange={(checked) => setShowDeletedEmployees(checked === true)}
            />
            <FieldLabel htmlFor="show-deleted-employees">{t('hr.showDeleted')}</FieldLabel>
          </Field>
        </div>

        {!showDeletedEmployees ? (
          <form className="form-grid mb-4" onSubmit={onSubmitEmployee}>
            <label>
              {t('common.code')}
              <Input
                className="field"
                value={empCode}
                onChange={(e) => setEmpCode(e.target.value)}
                required
              />
            </label>
            <label>
              {t('common.name')}
              <Input
                className="field"
                value={empName}
                onChange={(e) => setEmpName(e.target.value)}
                required
              />
            </label>
            <label>
              {t('rbac.organization')}
              <NativeSelect
                className="w-full"
                value={empOrgId}
                onChange={(e) => setEmpOrgId(e.target.value)}
                required
              >
                <NativeSelectOption value="">{t('hr.selectOrganization')}</NativeSelectOption>
                {orgs.map((org) => (
                  <NativeSelectOption key={org.id} value={org.id}>
                    {org.code} · {org.name}
                    {org.type === 'DEPARTMENT' ? t('hr.departmentParen') : ''}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </label>
            <label>
              {t('hr.linkedUser')}
              <NativeSelect
                className="w-full"
                value={empUserId}
                onChange={(e) => setEmpUserId(e.target.value)}
              >
                <NativeSelectOption value="">{t('common.none')}</NativeSelectOption>
                {users.map((user) => (
                  <NativeSelectOption key={user.id} value={user.id}>
                    {user.email}
                    {user.isActive ? '' : t('common.inactiveParen')}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </label>
            <label>
              {t('common.status')}
              <NativeSelect
                className="w-full"
                value={empStatus}
                onChange={(e) => setEmpStatus(e.target.value as EmployeeStatus)}
              >
                {EMPLOYEE_STATUSES.map((status) => (
                  <NativeSelectOption key={status} value={status}>
                    {employeeStatusLabel(status)}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </label>
            <label>
              {t('hr.hireDate')}
              <Input
                className="field"
                type="date"
                value={empHireDate}
                onChange={(e) => setEmpHireDate(e.target.value)}
              />
            </label>
            <label>
              {t('hr.terminationDate')}
              <Input
                className="field"
                type="date"
                value={empTerminationDate}
                onChange={(e) => setEmpTerminationDate(e.target.value)}
              />
            </label>
            <label>
              {t('hr.baseSalary')}
              <Input
                className="field num"
                type="number"
                min="0"
                step="any"
                value={empBaseSalary}
                onChange={(e) => setEmpBaseSalary(e.target.value)}
                placeholder={t('hr.baseSalaryPlaceholder')}
              />
            </label>
            <label>
              {t('hr.pieceRate')}
              <Input
                className="field num"
                type="number"
                min="0"
                step="any"
                value={empPieceRate}
                onChange={(e) => setEmpPieceRate(e.target.value)}
                placeholder={t('hr.pieceRatePlaceholder')}
              />
            </label>
            <label>
              {t('hr.commissionRate')}
              <Input
                className="field num"
                type="number"
                min="0"
                max="100"
                step="any"
                value={empCommissionRate}
                onChange={(e) => setEmpCommissionRate(e.target.value)}
                placeholder={t('hr.commissionRatePlaceholder')}
              />
            </label>
            <label>
              {t('hr.contributionBase')}
              <Input
                className="field num"
                type="number"
                min="0"
                step="any"
                value={empContributionBase}
                onChange={(e) => setEmpContributionBase(e.target.value)}
                placeholder={t('hr.contributionBasePlaceholder')}
              />
            </label>
            <label>
              {t('hr.siEmployeeRate')}
              <Input
                className="field num"
                type="number"
                min="0"
                max="100"
                step="any"
                value={empSiEmployeeRate}
                onChange={(e) => setEmpSiEmployeeRate(e.target.value)}
              />
            </label>
            <label>
              {t('hr.siEmployerRate')}
              <Input
                className="field num"
                type="number"
                min="0"
                max="100"
                step="any"
                value={empSiEmployerRate}
                onChange={(e) => setEmpSiEmployerRate(e.target.value)}
              />
            </label>
            <label>
              {t('hr.hfEmployeeRate')}
              <Input
                className="field num"
                type="number"
                min="0"
                max="100"
                step="any"
                value={empHfEmployeeRate}
                onChange={(e) => setEmpHfEmployeeRate(e.target.value)}
              />
            </label>
            <label>
              {t('hr.hfEmployerRate')}
              <Input
                className="field num"
                type="number"
                min="0"
                max="100"
                step="any"
                value={empHfEmployerRate}
                onChange={(e) => setEmpHfEmployerRate(e.target.value)}
              />
            </label>
            <label>
              {t('hr.shift.defaultShift')}
              <NativeSelect
                className="w-full"
                value={empDefaultShiftId}
                onChange={(e) => setEmpDefaultShiftId(e.target.value)}
              >
                <NativeSelectOption value="">{t('hr.shift.none')}</NativeSelectOption>
                {liveWorkShifts.map((row) => (
                  <NativeSelectOption key={row.id} value={row.id}>
                    {row.code} · {row.name}
                    {row.isActive ? '' : ` (${t('common.inactive')})`}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </label>
            <label>
              {t('common.phone')}
              <Input
                className="field"
                value={empPhone}
                onChange={(e) => setEmpPhone(e.target.value)}
              />
            </label>
            <label>
              {t('common.email')}
              <Input
                className="field"
                type="email"
                value={empEmail}
                onChange={(e) => setEmpEmail(e.target.value)}
              />
            </label>
            <label className="col-span-full">
              {t('common.notes')}
              <Input
                className="field"
                value={empNotes}
                onChange={(e) => setEmpNotes(e.target.value)}
              />
            </label>
            <div className="form-actions col-span-full">
              <Button
                type="submit"
                disabled={
                  busyId === 'create-emp' ||
                  (editingEmployeeId != null && busyId === `emp-edit-${editingEmployeeId}`)
                }
              >
                {editingEmployeeId ? t('hr.saveEmployee') : t('hr.createEmployee')}
              </Button>
              {editingEmployeeId ? (
                <Button type="button" variant="secondary" onClick={resetEmployeeForm}>
                  {t('hr.cancelEdit')}
                </Button>
              ) : null}
            </div>
          </form>
        ) : null}

        {loading && !employees.length ? (
          <TableSkeleton />
        ) : employees.length === 0 ? (
          <p className="status-msg">
            {showDeletedEmployees ? t('hr.emptyDeletedEmployees') : t('hr.emptyEmployees')}
          </p>
        ) : (
          <Table className="table">
            <TableHeader>
              <TableRow>
                <TableHead>{t('common.code')}</TableHead>
                <TableHead>{t('common.name')}</TableHead>
                <TableHead>{t('rbac.organization')}</TableHead>
                <TableHead>{t('hr.linkedUser')}</TableHead>
                <TableHead>{t('common.status')}</TableHead>
                <TableHead className="num">{t('hr.baseSalary')}</TableHead>
                <TableHead className="num">{t('hr.pieceRate')}</TableHead>
                <TableHead className="num">{t('hr.commissionRate')}</TableHead>
                <TableHead className="num">{t('hr.siEmployeeRate')}</TableHead>
                <TableHead className="num">{t('hr.hfEmployeeRate')}</TableHead>
                <TableHead>{t('hr.hireDate')}</TableHead>
                <TableHead>{t('hr.terminationDate')}</TableHead>
                <TableHead>{t('common.actions')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {employees.map((row) => {
                const org = orgMap.get(row.organizationId);
                const user = row.userId ? userMap.get(row.userId) : null;
                return (
                  <TableRow key={row.id}>
                    <TableCell className="mono">{row.code}</TableCell>
                    <TableCell>{row.name}</TableCell>
                    <TableCell>
                      {org ? `${org.code} · ${org.name}` : row.organizationId.slice(0, 8)}
                    </TableCell>
                    <TableCell>
                      {user ? user.email : row.userId ? row.userId.slice(0, 8) : '—'}
                    </TableCell>
                    <TableCell>
                      <StatusBadge status={row.status} />
                    </TableCell>
                    <TableCell className="num">
                      {row.baseSalary == null ? '—' : row.baseSalary}
                    </TableCell>
                    <TableCell className="num">
                      {row.pieceRate == null ? '—' : row.pieceRate}
                    </TableCell>
                    <TableCell className="num">
                      {row.commissionRate == null ? '—' : row.commissionRate}
                    </TableCell>
                    <TableCell className="num">
                      {row.siEmployeeRate == null ? '—' : row.siEmployeeRate}
                    </TableCell>
                    <TableCell className="num">
                      {row.hfEmployeeRate == null ? '—' : row.hfEmployeeRate}
                    </TableCell>
                    <TableCell className="mono">{row.hireDate ?? '—'}</TableCell>
                    <TableCell className="mono">{row.terminationDate ?? '—'}</TableCell>
                    <TableCell>
                      <div className="form-actions">
                        {showDeletedEmployees ? (
                          <Button
                            type="button"
                            variant="secondary"
                            disabled={busyId === row.id}
                            onClick={() => void onRestoreEmployee(row)}
                          >
                            {t('common.restore')}
                          </Button>
                        ) : (
                          <>
                            <Button
                              type="button"
                              variant="secondary"
                              onClick={() => startEditEmployee(row)}
                            >
                              {t('common.edit')}
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              disabled={busyId === row.id}
                              onClick={() => void onDeleteEmployee(row)}
                            >
                              {t('common.delete')}
                            </Button>
                          </>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
        <Pager
          page={employeePage}
          totalPages={employeeMeta?.totalPages ?? 1}
          total={employeeMeta?.total ?? employees.length}
          busy={pageBusy === 'employees'}
          onChange={(page) => void loadEmployeePage(page)}
        />
      </div>

      <div className="panel">
        <h2>{t('hr.attendanceTitle')}</h2>
        <p className="status-msg mt-0">{t('hr.attendanceLede')}</p>
        <form className="form-grid mb-4" onSubmit={onCreateAttendance}>
          <label>
            {t('common.employee')}
            <NativeSelect
              className="w-full"
              value={attEmployeeId}
              onChange={(e) => setAttEmployeeId(e.target.value)}
              required
            >
              <NativeSelectOption value="">{t('common.selectEmployee')}</NativeSelectOption>
              {activeEmployees.map((row) => (
                <NativeSelectOption key={row.id} value={row.id}>
                  {row.code} · {row.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <label>
            {t('hr.workDate')}
            <Input
              className="field"
              type="date"
              value={attWorkDate}
              onChange={(e) => setAttWorkDate(e.target.value)}
              required
            />
          </label>
          <label>
            {t('common.status')}
            <NativeSelect
              className="w-full"
              value={attStatus}
              onChange={(e) => setAttStatus(e.target.value as AttendanceStatus)}
            >
              {ATTENDANCE_STATUSES.map((status) => (
                <NativeSelectOption key={status} value={status}>
                  {attendanceStatusLabel(status)}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <label>
            {t('hr.hours')}
            <Input
              className="field num"
              type="number"
              min="0"
              step="any"
              value={attHours}
              onChange={(e) => setAttHours(e.target.value)}
              placeholder={t('common.optional')}
            />
          </label>
          <label>
            {t('common.notes')}
            <Input
              className="field"
              value={attNotes}
              onChange={(e) => setAttNotes(e.target.value)}
              placeholder={t('common.optional')}
            />
          </label>
          <div className="form-actions">
            <Button type="submit" disabled={busyId === 'create-att'}>
              {t('hr.recordAttendance')}
            </Button>
          </div>
        </form>

        <form
          className="form-grid mb-4"
          onSubmit={(event) => {
            event.preventDefault();
            void refresh();
          }}
        >
          <label>
            {t('hr.filterEmployee')}
            <NativeSelect
              className="w-full"
              value={attFilterEmployeeId}
              onChange={(e) => setAttFilterEmployeeId(e.target.value)}
            >
              <NativeSelectOption value="">{t('common.all')}</NativeSelectOption>
              {liveEmployees.map((row) => (
                <NativeSelectOption key={row.id} value={row.id}>
                  {row.code} · {row.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <label>
            {t('common.from')}
            <Input
              className="field"
              type="date"
              value={attFrom}
              onChange={(e) => setAttFrom(e.target.value)}
            />
          </label>
          <label>
            {t('common.to')}
            <Input
              className="field"
              type="date"
              value={attTo}
              onChange={(e) => setAttTo(e.target.value)}
            />
          </label>
          <div className="form-actions">
            <Button type="submit" variant="secondary">
              {t('common.applyFilter')}
            </Button>
          </div>
        </form>

        {loading && !records.length ? (
          <TableSkeleton />
        ) : records.length === 0 ? (
          <p className="status-msg">{t('hr.emptyAttendance')}</p>
        ) : (
          <Table className="table">
            <TableHeader>
              <TableRow>
                <TableHead>{t('hr.workDate')}</TableHead>
                <TableHead>{t('common.employee')}</TableHead>
                <TableHead>{t('common.status')}</TableHead>
                <TableHead className="num">{t('hr.hours')}</TableHead>
                <TableHead>{t('common.notes')}</TableHead>
                <TableHead>{t('common.actions')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {records.map((row) => {
                const emp = employeeMap.get(row.employeeId);
                return (
                  <TableRow key={row.id}>
                    <TableCell className="mono">{row.workDate}</TableCell>
                    <TableCell>
                      {emp ? `${emp.code} · ${emp.name}` : row.employeeId.slice(0, 8)}
                    </TableCell>
                    <TableCell>
                      <StatusBadge status={row.status} />
                    </TableCell>
                    <TableCell className="num">{row.hours ?? '—'}</TableCell>
                    <TableCell>{row.notes ?? '—'}</TableCell>
                    <TableCell>
                      <Button
                        type="button"
                        variant="ghost"
                        disabled={busyId === row.id}
                        onClick={() => void onDeleteAttendance(row)}
                      >
                        {t('common.delete')}
                      </Button>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </div>

      <div className="panel">
        <h2>{t('hr.punch.device.title')}</h2>
        <p className="status-msg mt-0">{t('hr.punch.device.lede')}</p>
        <form className="form-grid mb-4" onSubmit={(e) => void onSubmitDevice(e)}>
          <label>
            {t('hr.punch.device.code')}
            <Input
              className="field"
              value={deviceCode}
              onChange={(e) => setDeviceCode(e.target.value)}
              required
            />
          </label>
          <label>
            {t('hr.punch.device.name')}
            <Input
              className="field"
              value={deviceName}
              onChange={(e) => setDeviceName(e.target.value)}
              required
            />
          </label>
          <label>
            {t('hr.punch.device.format')}
            <NativeSelect
              className="w-full"
              value={deviceFormat}
              onChange={(e) => setDeviceFormat(e.target.value as PunchVendorFormat)}
            >
              {VENDOR_FORMATS.map((fmt) => (
                <NativeSelectOption key={fmt} value={fmt}>
                  {t(VENDOR_FORMAT_KEYS[fmt])}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <label className="flex items-center gap-2">
            <Checkbox
              checked={deviceActive}
              onCheckedChange={(checked) => setDeviceActive(checked === true)}
            />
            {t('hr.punch.device.active')}
          </label>
          <div className="form-actions col-span-full">
            <Button type="submit" disabled={busyId === 'save-device'}>
              {editingDeviceId ? t('hr.punch.device.save') : t('hr.punch.device.create')}
            </Button>
            {editingDeviceId ? (
              <Button type="button" variant="ghost" onClick={resetDeviceForm}>
                {t('common.cancel')}
              </Button>
            ) : null}
          </div>
        </form>
        {lastDeviceToken ? (
          <p className="status-msg mono">
            {t('hr.punch.device.tokenOnce', { token: lastDeviceToken })}
          </p>
        ) : null}
        <p className="status-msg mt-0">{t('hr.punch.device.ingestHint')}</p>
        {punchDevices.length === 0 ? (
          <p className="status-msg">{t('hr.punch.device.empty')}</p>
        ) : (
          <Table className="table">
            <TableHeader>
              <TableRow>
                <TableHead>{t('hr.punch.device.code')}</TableHead>
                <TableHead>{t('hr.punch.device.name')}</TableHead>
                <TableHead>{t('hr.punch.device.format')}</TableHead>
                <TableHead>{t('hr.punch.device.active')}</TableHead>
                <TableHead>{t('common.actions')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {punchDevices.map((row) => (
                <TableRow key={row.id}>
                  <TableCell className="mono">{row.code}</TableCell>
                  <TableCell>{row.name}</TableCell>
                  <TableCell>
                    {t(VENDOR_FORMAT_KEYS[row.vendorFormat as PunchVendorFormat])}
                  </TableCell>
                  <TableCell>{row.isActive ? t('common.yes') : t('common.no')}</TableCell>
                  <TableCell className="flex flex-wrap gap-1">
                    <Button
                      type="button"
                      variant="ghost"
                      disabled={busyId === row.id}
                      onClick={() => startEditDevice(row)}
                    >
                      {t('common.edit')}
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      disabled={busyId === `rotate-${row.id}`}
                      onClick={() => void onRotateDeviceToken(row)}
                    >
                      {t('hr.punch.device.rotateToken')}
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      disabled={busyId === row.id}
                      onClick={() => void onDeleteDevice(row)}
                    >
                      {t('common.delete')}
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        <Pager
          page={punchDevicePage}
          totalPages={punchDeviceMeta?.totalPages ?? 1}
          total={punchDeviceMeta?.total ?? punchDevices.length}
          busy={pageBusy === 'punch-devices'}
          onChange={(page) => void loadPunchDevicesPage(page)}
        />
      </div>

      <div className="panel">
        <h2>{t('hr.punch.title')}</h2>
        <p className="status-msg mt-0">{t('hr.punch.lede')}</p>
        <form className="form-grid mb-4" onSubmit={(e) => void onImportPunches(e)}>
          <label className="col-span-full">
            {t('hr.punch.csv')}
            <Textarea
              className="field font-mono"
              rows={6}
              value={punchCsv}
              onChange={(e) => setPunchCsv(e.target.value)}
              placeholder={t('hr.punch.csvPlaceholder')}
            />
          </label>
          <div className="form-actions">
            <Button type="submit" disabled={busyId === 'import-punches'}>
              {t('hr.punch.import')}
            </Button>
          </div>
        </form>
        {punches.length === 0 ? (
          <p className="status-msg">{t('hr.punch.empty')}</p>
        ) : (
          <Table className="table">
            <TableHeader>
              <TableRow>
                <TableHead>{t('hr.punch.punchedAt')}</TableHead>
                <TableHead>{t('hr.workDate')}</TableHead>
                <TableHead>{t('common.employee')}</TableHead>
                <TableHead>{t('hr.punch.source')}</TableHead>
                <TableHead>{t('hr.punch.externalKey')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {punches.map((row) => {
                const emp = employeeMap.get(row.employeeId);
                return (
                  <TableRow key={row.id}>
                    <TableCell className="mono">{row.punchedAt}</TableCell>
                    <TableCell className="mono">{row.workDate}</TableCell>
                    <TableCell>
                      {emp ? `${emp.code} · ${emp.name}` : row.employeeId.slice(0, 8)}
                    </TableCell>
                    <TableCell className="mono">{row.source}</TableCell>
                    <TableCell className="mono">{row.externalKey ?? '—'}</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </div>

      <div className="panel">
        <h2>{t('hr.shift.title')}</h2>
        <p className="status-msg mt-0">{t('hr.shift.lede')}</p>
        <form className="form-grid mb-4" onSubmit={(e) => void onSubmitShift(e)}>
          <label>
            {t('hr.shift.code')}
            <Input
              className="field"
              value={shiftCode}
              onChange={(e) => setShiftCode(e.target.value)}
              required
            />
          </label>
          <label>
            {t('hr.shift.name')}
            <Input
              className="field"
              value={shiftName}
              onChange={(e) => setShiftName(e.target.value)}
            />
          </label>
          <label>
            {t('hr.shift.startTime')}
            <Input
              className="field mono"
              value={shiftStart}
              onChange={(e) => setShiftStart(e.target.value)}
              placeholder="09:00"
              required
            />
          </label>
          <label>
            {t('hr.shift.endTime')}
            <Input
              className="field mono"
              value={shiftEnd}
              onChange={(e) => setShiftEnd(e.target.value)}
              placeholder="18:00"
              required
            />
          </label>
          <label>
            {t('hr.shift.breakMinutes')}
            <Input
              className="field num"
              type="number"
              min="0"
              step="1"
              value={shiftBreak}
              onChange={(e) => setShiftBreak(e.target.value)}
            />
          </label>
          <label>
            {t('hr.shift.lateGrace')}
            <Input
              className="field num"
              type="number"
              min="0"
              step="1"
              value={shiftLateGrace}
              onChange={(e) => setShiftLateGrace(e.target.value)}
            />
          </label>
          <label>
            {t('hr.shift.earlyGrace')}
            <Input
              className="field num"
              type="number"
              min="0"
              step="1"
              value={shiftEarlyGrace}
              onChange={(e) => setShiftEarlyGrace(e.target.value)}
            />
          </label>
          <label className="flex h-9 items-center gap-2">
            <Checkbox checked={shiftActive} onCheckedChange={(v) => setShiftActive(v === true)} />
            {t('hr.shift.active')}
          </label>
          <div className="form-actions">
            <Button
              type="submit"
              disabled={
                busyId === 'create-shift' ||
                Boolean(editingShiftId && busyId === `shift-edit-${editingShiftId}`)
              }
            >
              {t('hr.shift.save')}
            </Button>
            {editingShiftId ? (
              <Button type="button" variant="secondary" onClick={resetShiftForm}>
                {t('common.cancel')}
              </Button>
            ) : null}
          </div>
          <WorkdayMaskPicker
            mask={Number(shiftWeekdays)}
            onChange={(mask) => setShiftWeekdays(String(mask))}
          />
        </form>
        {workShifts.length === 0 ? (
          <p className="status-msg">{t('hr.shift.empty')}</p>
        ) : (
          <Table className="table">
            <TableHeader>
              <TableRow>
                <TableHead>{t('hr.shift.code')}</TableHead>
                <TableHead>{t('hr.shift.name')}</TableHead>
                <TableHead>{t('hr.shift.startTime')}</TableHead>
                <TableHead>{t('hr.shift.endTime')}</TableHead>
                <TableHead className="num">{t('hr.shift.lateGrace')}</TableHead>
                <TableHead>{t('common.status')}</TableHead>
                <TableHead>{t('common.actions')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {workShifts.map((row) => (
                <TableRow key={row.id}>
                  <TableCell className="mono">{row.code}</TableCell>
                  <TableCell>{row.name}</TableCell>
                  <TableCell className="mono">{row.startTime}</TableCell>
                  <TableCell className="mono">{row.endTime}</TableCell>
                  <TableCell className="num">{row.lateGraceMinutes}</TableCell>
                  <TableCell>{row.isActive ? t('common.active') : t('common.inactive')}</TableCell>
                  <TableCell>
                    <div className="flex gap-2">
                      <Button type="button" variant="ghost" onClick={() => startEditShift(row)}>
                        {t('common.edit')}
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        disabled={busyId === `shift-del-${row.id}`}
                        onClick={() => void onDeleteShift(row)}
                      >
                        {t('common.delete')}
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        <Pager
          page={workShiftPage}
          totalPages={workShiftMeta?.totalPages ?? 1}
          total={workShiftMeta?.total ?? workShifts.length}
          busy={pageBusy === 'work-shifts'}
          onChange={(page) => void loadWorkShiftsPage(page)}
        />
      </div>

      <div className="panel">
        <h2>{t('hr.roster.title')}</h2>
        <p className="status-msg mt-0">{t('hr.roster.lede')}</p>
        <form className="form-grid mb-4" onSubmit={(e) => void onLoadRoster(e)}>
          <label>
            {t('common.from')}
            <Input
              className="field"
              type="date"
              value={rosterFrom}
              onChange={(e) => setRosterFrom(e.target.value)}
              required
            />
          </label>
          <label>
            {t('common.to')}
            <Input
              className="field"
              type="date"
              value={rosterTo}
              onChange={(e) => setRosterTo(e.target.value)}
              required
            />
          </label>
          <label>
            {t('hr.filterEmployee')}
            <NativeSelect
              className="w-full"
              value={rosterEmployeeId}
              onChange={(e) => setRosterEmployeeId(e.target.value)}
            >
              <NativeSelectOption value="">{t('common.all')}</NativeSelectOption>
              {activeEmployees.map((row) => (
                <NativeSelectOption key={row.id} value={row.id}>
                  {row.code} · {row.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <div className="form-actions">
            <Button type="submit" disabled={busyId === 'roster-load'}>
              {t('hr.roster.load')}
            </Button>
            <Button
              type="button"
              variant="ghost"
              disabled={busyId === 'roster-clear'}
              onClick={() => void onClearRoster()}
            >
              {t('hr.roster.clear')}
            </Button>
          </div>
        </form>
        <form className="form-grid mb-4" onSubmit={(e) => void onSaveRosterDay(e)}>
          <label>
            {t('common.employee')}
            <NativeSelect
              className="w-full"
              value={rosterEmployeeId}
              onChange={(e) => setRosterEmployeeId(e.target.value)}
              required
            >
              <NativeSelectOption value="">{t('common.employee')}</NativeSelectOption>
              {activeEmployees.map((row) => (
                <NativeSelectOption key={row.id} value={row.id}>
                  {row.code} · {row.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <label>
            {t('hr.workDate')}
            <Input
              className="field"
              type="date"
              value={rosterWorkDate}
              onChange={(e) => setRosterWorkDate(e.target.value)}
              required
            />
          </label>
          <label>
            {t('hr.shift.code')}
            <NativeSelect
              className="w-full"
              value={rosterShiftId}
              onChange={(e) => setRosterShiftId(e.target.value)}
            >
              <NativeSelectOption value="">{t('hr.roster.restDay')}</NativeSelectOption>
              {liveWorkShifts
                .filter((s) => s.isActive)
                .map((row) => (
                  <NativeSelectOption key={row.id} value={row.id}>
                    {row.code} · {row.name}
                  </NativeSelectOption>
                ))}
            </NativeSelect>
          </label>
          <div className="form-actions">
            <Button type="submit" disabled={busyId === 'roster-save'}>
              {t('hr.roster.saveDay')}
            </Button>
          </div>
        </form>
        {rosterEntries.length === 0 ? (
          <p className="status-msg">{t('hr.roster.empty')}</p>
        ) : (
          <Table className="table">
            <TableHeader>
              <TableRow>
                <TableHead>{t('hr.workDate')}</TableHead>
                <TableHead>{t('common.employee')}</TableHead>
                <TableHead>{t('hr.shift.code')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rosterEntries.map((row) => {
                const emp = employeeMap.get(row.employeeId);
                return (
                  <TableRow key={row.id}>
                    <TableCell className="mono">{row.workDate}</TableCell>
                    <TableCell>
                      {emp ? `${emp.code} · ${emp.name}` : row.employeeId.slice(0, 8)}
                    </TableCell>
                    <TableCell className="mono">
                      {row.shiftId == null
                        ? t('hr.roster.restDay')
                        : (row.shiftCode ?? row.shiftId.slice(0, 8))}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </div>

      <div className="panel">
        <h2>{t('hr.shift.reportTitle')}</h2>
        <p className="status-msg mt-0">{t('hr.shift.reportLede')}</p>
        <form className="form-grid mb-4" onSubmit={(e) => void onQueryShiftReport(e)}>
          <label>
            {t('common.from')}
            <Input
              className="field"
              type="date"
              value={shiftReportFrom}
              onChange={(e) => setShiftReportFrom(e.target.value)}
              required
            />
          </label>
          <label>
            {t('common.to')}
            <Input
              className="field"
              type="date"
              value={shiftReportTo}
              onChange={(e) => setShiftReportTo(e.target.value)}
              required
            />
          </label>
          <label>
            {t('hr.filterEmployee')}
            <NativeSelect
              className="w-full"
              value={shiftReportEmployeeId}
              onChange={(e) => setShiftReportEmployeeId(e.target.value)}
            >
              <NativeSelectOption value="">{t('common.all')}</NativeSelectOption>
              {activeEmployees.map((row) => (
                <NativeSelectOption key={row.id} value={row.id}>
                  {row.code} · {row.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <div className="form-actions">
            <Button type="submit" disabled={busyId === 'shift-report'}>
              {t('hr.shift.reportQuery')}
            </Button>
          </div>
        </form>
        {shiftReportRows.length === 0 ? (
          <p className="status-msg">{t('hr.shift.reportEmpty')}</p>
        ) : (
          <Table className="table">
            <TableHeader>
              <TableRow>
                <TableHead>{t('hr.workDate')}</TableHead>
                <TableHead>{t('common.employee')}</TableHead>
                <TableHead>{t('hr.shift.code')}</TableHead>
                <TableHead>{t('hr.roster.source')}</TableHead>
                <TableHead>{t('hr.shift.kind')}</TableHead>
                <TableHead>{t('hr.shift.firstPunch')}</TableHead>
                <TableHead>{t('hr.shift.lastPunch')}</TableHead>
                <TableHead className="num">{t('hr.shift.lateMinutes')}</TableHead>
                <TableHead className="num">{t('hr.shift.earlyMinutes')}</TableHead>
                <TableHead className="num">{t('hr.shift.workedMinutes')}</TableHead>
                <TableHead className="num">{t('hr.shift.expectedMinutes')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {shiftReportRows.map((row) => (
                <TableRow key={`${row.employeeId}-${row.workDate}`}>
                  <TableCell className="mono">{row.workDate}</TableCell>
                  <TableCell>
                    {row.employeeCode} · {row.employeeName}
                  </TableCell>
                  <TableCell className="mono">{row.shiftCode ?? '—'}</TableCell>
                  <TableCell>{t(SHIFT_SOURCE_KEYS[row.source ?? 'DEFAULT'])}</TableCell>
                  <TableCell>{shiftKindLabel(row.kind)}</TableCell>
                  <TableCell className="mono">{row.firstPunchAt ?? '—'}</TableCell>
                  <TableCell className="mono">{row.lastPunchAt ?? '—'}</TableCell>
                  <TableCell className="num">{row.lateMinutes}</TableCell>
                  <TableCell className="num">{row.earlyLeaveMinutes}</TableCell>
                  <TableCell className="num">{row.workedMinutes}</TableCell>
                  <TableCell className="num">{row.expectedMinutes}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </div>

      <div className="panel">
        <h2>{t('hr.balanceTitle')}</h2>
        <p className="status-msg mt-0">{t('hr.balanceLede')}</p>
        <form className="form-grid mb-4" onSubmit={onCreatePolicy}>
          <label>
            {t('common.type')}
            <NativeSelect
              className="w-full"
              value={policyType}
              onChange={(e) => setPolicyType(e.target.value as LeaveType)}
            >
              {POLICY_LEAVE_TYPES.map((type) => (
                <NativeSelectOption key={type} value={type}>
                  {leaveTypeLabel(type)}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <label>
            {t('hr.annualDays')}
            <Input
              className="field num"
              type="number"
              min="0.5"
              step="0.5"
              value={policyDays}
              onChange={(e) => setPolicyDays(e.target.value)}
              required
            />
          </label>
          <label>
            {t('hr.accrualMode')}
            <NativeSelect
              className="w-full"
              value={policyAccrualMode}
              onChange={(e) => setPolicyAccrualMode(e.target.value as LeaveAccrualMode)}
            >
              {Object.values(LeaveAccrualMode).map((mode) => (
                <NativeSelectOption key={mode} value={mode}>
                  {accrualModeLabel(mode)}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <label>
            {t('hr.carryoverMaxDays')}
            <Input
              className="field num"
              type="number"
              min="0"
              step="0.5"
              value={policyCarryoverMax}
              onChange={(e) => setPolicyCarryoverMax(e.target.value)}
            />
          </label>
          <div className="form-actions">
            <Button type="submit" disabled={busyId === 'create-policy'}>
              {t('hr.savePolicy')}
            </Button>
          </div>
        </form>
        {leavePolicies.length === 0 ? (
          <p className="status-msg">{t('hr.emptyPolicies')}</p>
        ) : (
          <Table className="table mb-4">
            <TableHeader>
              <TableRow>
                <TableHead>{t('common.type')}</TableHead>
                <TableHead className="num">{t('hr.annualQuota')}</TableHead>
                <TableHead>{t('hr.accrualMode')}</TableHead>
                <TableHead className="num">{t('hr.carryoverMaxDays')}</TableHead>
                <TableHead>{t('common.actions')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {leavePolicies.map((row) => (
                <TableRow key={row.id}>
                  <TableCell>{leaveTypeLabel(row.leaveType)}</TableCell>
                  <TableCell className="num">{row.annualDays}</TableCell>
                  <TableCell>{accrualModeLabel(row.accrualMode)}</TableCell>
                  <TableCell className="num">{row.carryoverMaxDays}</TableCell>
                  <TableCell>
                    <Button
                      type="button"
                      variant="ghost"
                      disabled={busyId === `del-policy-${row.id}`}
                      onClick={() => void onDeletePolicy(row)}
                    >
                      {t('common.delete')}
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        <Pager
          page={leavePolicyPage}
          totalPages={leavePolicyMeta?.totalPages ?? 1}
          total={leavePolicyMeta?.total ?? leavePolicies.length}
          busy={pageBusy === 'leave-policies'}
          onChange={(page) => void loadLeavePoliciesPage(page)}
        />
        <form
          className="form-grid mb-4"
          onSubmit={(event) => {
            event.preventDefault();
            void onLoadBalances();
          }}
        >
          <label>
            {t('common.employee')}
            <NativeSelect
              className="w-full"
              value={balanceEmployeeId}
              onChange={(e) => setBalanceEmployeeId(e.target.value)}
            >
              <NativeSelectOption value="">{t('common.selectEmployee')}</NativeSelectOption>
              {activeEmployees.map((row) => (
                <NativeSelectOption key={row.id} value={row.id}>
                  {row.code} · {row.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <label>
            {t('common.year')}
            <Input
              className="field num"
              type="number"
              min="2000"
              step="1"
              value={balanceYearDraft}
              onChange={(e) => setBalanceYearDraft(e.target.value)}
              onBlur={() => {
                const year = Number(balanceYearDraft);
                if (Number.isInteger(year) && year >= 2000 && year <= 2100) {
                  setBalanceYear(String(year));
                } else {
                  setBalanceYearDraft(balanceYear);
                }
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') e.currentTarget.blur();
              }}
            />
          </label>
          <label>
            {t('common.month')}
            <Input
              className="field num"
              type="number"
              min="1"
              max="12"
              step="1"
              value={accrueMonth}
              onChange={(e) => setAccrueMonth(e.target.value)}
            />
          </label>
          <div className="form-actions">
            <Button type="submit" variant="secondary" disabled={busyId === 'load-balances'}>
              {t('hr.queryBalance')}
            </Button>
            <Button
              type="button"
              variant="secondary"
              disabled={busyId === 'accrue-balances'}
              onClick={() => void onAccrueBalances()}
            >
              {t('hr.accrueBalances')}
            </Button>
            <Button
              type="button"
              variant="secondary"
              disabled={busyId === 'carryover-balances'}
              onClick={() => void onCarryoverBalances()}
            >
              {t('hr.carryoverBalances')}
            </Button>
          </div>
        </form>
        {leaveBalances.length === 0 ? (
          <p className="status-msg">{t('hr.emptyBalances')}</p>
        ) : (
          <Table className="table">
            <TableHeader>
              <TableRow>
                <TableHead>{t('common.type')}</TableHead>
                <TableHead>{t('common.year')}</TableHead>
                <TableHead className="num">{t('hr.granted')}</TableHead>
                <TableHead className="num">{t('hr.carriedIn')}</TableHead>
                <TableHead className="num">{t('hr.used')}</TableHead>
                <TableHead className="num">{t('hr.remaining')}</TableHead>
                <TableHead className="num">{t('hr.accruedThrough')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {leaveBalances.map((row) => (
                <TableRow key={row.id}>
                  <TableCell>{leaveTypeLabel(row.leaveType)}</TableCell>
                  <TableCell className="mono">{row.year}</TableCell>
                  <TableCell className="num">{row.grantedDays}</TableCell>
                  <TableCell className="num">{row.carriedInDays}</TableCell>
                  <TableCell className="num">{row.usedDays}</TableCell>
                  <TableCell className="num">{row.remainingDays}</TableCell>
                  <TableCell className="num">{row.accruedThroughMonth}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </div>

      <div className="panel">
        <h2>{t('hr.leaveTitle')}</h2>
        <p className="status-msg mt-0">{t('hr.leaveLede')}</p>
        <form className="form-grid mb-4" onSubmit={onCreateLeave}>
          <label>
            {t('common.employee')}
            <NativeSelect
              className="w-full"
              value={leaveEmployeeId}
              onChange={(e) => setLeaveEmployeeId(e.target.value)}
              required
            >
              <NativeSelectOption value="">{t('common.selectEmployee')}</NativeSelectOption>
              {activeEmployees.map((row) => (
                <NativeSelectOption key={row.id} value={row.id}>
                  {row.code} · {row.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <label>
            {t('common.type')}
            <NativeSelect
              className="w-full"
              value={leaveType}
              onChange={(e) => setLeaveType(e.target.value as LeaveType)}
            >
              {LEAVE_TYPES.map((type) => (
                <NativeSelectOption key={type} value={type}>
                  {leaveTypeLabel(type)}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <label>
            {t('common.start')}
            <Input
              className="field"
              type="date"
              value={leaveStart}
              onChange={(e) => setLeaveStart(e.target.value)}
              required
            />
          </label>
          <label>
            {t('common.end')}
            <Input
              className="field"
              type="date"
              value={leaveEnd}
              onChange={(e) => setLeaveEnd(e.target.value)}
              required
            />
          </label>
          <label>
            {t('hr.days')}
            <Input
              className="field num"
              type="number"
              min="0.5"
              step="0.5"
              value={leaveDays}
              onChange={(e) => setLeaveDays(e.target.value)}
              required
            />
          </label>
          <label>
            {t('common.reason')}
            <Input
              className="field"
              value={leaveReason}
              onChange={(e) => setLeaveReason(e.target.value)}
              placeholder={t('common.optional')}
            />
          </label>
          <div className="form-actions">
            <Button type="submit" disabled={busyId === 'create-leave'}>
              {t('hr.createLeave')}
            </Button>
          </div>
        </form>

        {loading && !leaveRequests.length ? (
          <TableSkeleton />
        ) : leaveRequests.length === 0 ? (
          <p className="status-msg">{t('hr.emptyLeave')}</p>
        ) : (
          <Table className="table">
            <TableHeader>
              <TableRow>
                <TableHead>{t('hr.number')}</TableHead>
                <TableHead>{t('common.employee')}</TableHead>
                <TableHead>{t('common.type')}</TableHead>
                <TableHead>{t('hr.range')}</TableHead>
                <TableHead className="num">{t('hr.days')}</TableHead>
                <TableHead>{t('common.status')}</TableHead>
                <TableHead>{t('common.actions')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {leaveRequests.map((row) => {
                const emp = employeeMap.get(row.employeeId);
                return (
                  <TableRow key={row.id}>
                    <TableCell className="mono">{row.number}</TableCell>
                    <TableCell>
                      {emp ? `${emp.code} · ${emp.name}` : row.employeeId.slice(0, 8)}
                    </TableCell>
                    <TableCell>{leaveTypeLabel(row.leaveType)}</TableCell>
                    <TableCell className="mono">
                      {row.startDate} → {row.endDate}
                    </TableCell>
                    <TableCell className="num">{row.days}</TableCell>
                    <TableCell>
                      <StatusBadge status={row.status} />
                    </TableCell>
                    <TableCell>
                      <div className="form-actions">
                        {row.status === LeaveRequestStatus.DRAFT ? (
                          <>
                            <Button
                              type="button"
                              variant="secondary"
                              disabled={busyId === `submit-leave-${row.id}`}
                              onClick={() => void runLeaveAction(row, 'submit')}
                            >
                              {t('common.submit')}
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              disabled={busyId === `delete-leave-${row.id}`}
                              onClick={() => void runLeaveAction(row, 'delete')}
                            >
                              {t('common.delete')}
                            </Button>
                          </>
                        ) : null}
                        {row.status === LeaveRequestStatus.SUBMITTED ? (
                          <>
                            <Button
                              type="button"
                              variant="secondary"
                              disabled={busyId === `approve-leave-${row.id}`}
                              onClick={() => void runLeaveAction(row, 'approve')}
                            >
                              {t('hr.approve')}
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              disabled={busyId === `reject-leave-${row.id}`}
                              onClick={() => void runLeaveAction(row, 'reject')}
                            >
                              {t('hr.reject')}
                            </Button>
                          </>
                        ) : null}
                        {row.status === LeaveRequestStatus.DRAFT ||
                        row.status === LeaveRequestStatus.SUBMITTED ||
                        row.status === LeaveRequestStatus.APPROVED ? (
                          <Button
                            type="button"
                            variant="ghost"
                            disabled={busyId === `cancel-leave-${row.id}`}
                            onClick={() => void runLeaveAction(row, 'cancel')}
                          >
                            {t('common.cancel')}
                          </Button>
                        ) : null}
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
        <Pager
          page={leavePage}
          totalPages={leaveMeta?.totalPages ?? 1}
          total={leaveMeta?.total ?? leaveRequests.length}
          busy={pageBusy === 'leave'}
          onChange={(page) => void loadLeavePage(page)}
        />
      </div>

      <div className="panel">
        <h2>{t('hr.overtimeTitle')}</h2>
        <p className="status-msg mt-0">{t('hr.overtimeLede')}</p>
        <form className="form-grid mb-4" onSubmit={onCreateOvertime}>
          <label>
            {t('common.employee')}
            <NativeSelect
              className="w-full"
              value={otEmployeeId}
              onChange={(e) => setOtEmployeeId(e.target.value)}
              required
            >
              <NativeSelectOption value="">{t('common.selectEmployee')}</NativeSelectOption>
              {activeEmployees.map((row) => (
                <NativeSelectOption key={row.id} value={row.id}>
                  {row.code} · {row.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <label>
            {t('hr.overtimeDate')}
            <Input
              className="field"
              type="date"
              value={otWorkDate}
              onChange={(e) => setOtWorkDate(e.target.value)}
              required
            />
          </label>
          <label>
            {t('hr.otHours')}
            <Input
              className="field num"
              type="number"
              min="0.5"
              step="0.5"
              value={otHours}
              onChange={(e) => setOtHours(e.target.value)}
              required
            />
          </label>
          <label>
            {t('common.reason')}
            <Input
              className="field"
              value={otReason}
              onChange={(e) => setOtReason(e.target.value)}
              placeholder={t('common.optional')}
            />
          </label>
          <div className="form-actions">
            <Button type="submit" disabled={busyId === 'create-ot'}>
              {t('hr.createOvertime')}
            </Button>
          </div>
        </form>

        {loading && !overtimeRequests.length ? (
          <TableSkeleton />
        ) : overtimeRequests.length === 0 ? (
          <p className="status-msg">{t('hr.emptyOvertime')}</p>
        ) : (
          <Table className="table">
            <TableHeader>
              <TableRow>
                <TableHead>{t('hr.number')}</TableHead>
                <TableHead>{t('common.employee')}</TableHead>
                <TableHead>{t('hr.overtimeDate')}</TableHead>
                <TableHead className="num">{t('hr.otHours')}</TableHead>
                <TableHead>{t('common.status')}</TableHead>
                <TableHead>{t('common.actions')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {overtimeRequests.map((row) => {
                const emp = employeeMap.get(row.employeeId);
                return (
                  <TableRow key={row.id}>
                    <TableCell className="mono">{row.number}</TableCell>
                    <TableCell>
                      {emp ? `${emp.code} · ${emp.name}` : row.employeeId.slice(0, 8)}
                    </TableCell>
                    <TableCell className="mono">{row.workDate}</TableCell>
                    <TableCell className="num">{row.hours}</TableCell>
                    <TableCell>
                      <StatusBadge status={row.status} />
                    </TableCell>
                    <TableCell>
                      <div className="form-actions">
                        {row.status === OvertimeRequestStatus.DRAFT ? (
                          <>
                            <Button
                              type="button"
                              variant="secondary"
                              disabled={busyId === `submit-ot-${row.id}`}
                              onClick={() => void runOtAction(row, 'submit')}
                            >
                              {t('common.submit')}
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              disabled={busyId === `delete-ot-${row.id}`}
                              onClick={() => void runOtAction(row, 'delete')}
                            >
                              {t('common.delete')}
                            </Button>
                          </>
                        ) : null}
                        {row.status === OvertimeRequestStatus.SUBMITTED ? (
                          <>
                            <Button
                              type="button"
                              variant="secondary"
                              disabled={busyId === `approve-ot-${row.id}`}
                              onClick={() => void runOtAction(row, 'approve')}
                            >
                              {t('hr.approve')}
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              disabled={busyId === `reject-ot-${row.id}`}
                              onClick={() => void runOtAction(row, 'reject')}
                            >
                              {t('hr.reject')}
                            </Button>
                          </>
                        ) : null}
                        {row.status === OvertimeRequestStatus.DRAFT ||
                        row.status === OvertimeRequestStatus.SUBMITTED ||
                        row.status === OvertimeRequestStatus.APPROVED ? (
                          <Button
                            type="button"
                            variant="ghost"
                            disabled={busyId === `cancel-ot-${row.id}`}
                            onClick={() => void runOtAction(row, 'cancel')}
                          >
                            {t('common.cancel')}
                          </Button>
                        ) : null}
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
        <Pager
          page={otPage}
          totalPages={otMeta?.totalPages ?? 1}
          total={otMeta?.total ?? overtimeRequests.length}
          busy={pageBusy === 'overtime'}
          onChange={(page) => void loadOvertimePage(page)}
        />
      </div>

      <div className="panel">
        <h2>{t('hr.payrollTitle')}</h2>
        <p className="status-msg mt-0">{t('hr.payrollLede')}</p>
        <h3 className="mt-0">{t('hr.payrollMappingTitle')}</h3>
        <p className="status-msg mt-0">{t('hr.payrollMappingLede')}</p>
        <form className="form-grid mb-4" onSubmit={onSavePayrollGlMapping}>
          <label>
            {t('hr.payrollMappingExpense')}
            <NativeSelect
              className="w-full"
              value={mapExpenseId}
              onChange={(e) => setMapExpenseId(e.target.value)}
              required
            >
              <NativeSelectOption value="">{t('hr.selectGlAccount')}</NativeSelectOption>
              {expenseAccounts.map((row) => (
                <NativeSelectOption key={row.id} value={row.id}>
                  {row.code} · {row.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <label>
            {t('hr.payrollMappingWages')}
            <NativeSelect
              className="w-full"
              value={mapWagesId}
              onChange={(e) => setMapWagesId(e.target.value)}
              required
            >
              <NativeSelectOption value="">{t('hr.selectGlAccount')}</NativeSelectOption>
              {liabilityAccounts.map((row) => (
                <NativeSelectOption key={row.id} value={row.id}>
                  {row.code} · {row.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <label>
            {t('hr.payrollMappingSocial')}
            <NativeSelect
              className="w-full"
              value={mapSocialId}
              onChange={(e) => setMapSocialId(e.target.value)}
              required
            >
              <NativeSelectOption value="">{t('hr.selectGlAccount')}</NativeSelectOption>
              {liabilityAccounts.map((row) => (
                <NativeSelectOption key={row.id} value={row.id}>
                  {row.code} · {row.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <div className="form-actions">
            <Button type="submit" variant="secondary" disabled={busyId === 'save-payroll-mapping'}>
              {t('hr.savePayrollMapping')}
            </Button>
          </div>
        </form>
        {payrollGlMapping ? (
          <p className="status-msg mb-4">
            {t('hr.payrollMappingCurrent', {
              expense: payrollGlMapping.expenseAccountCode,
              wages: payrollGlMapping.wagesPayableAccountCode,
              social: payrollGlMapping.socialPayableAccountCode,
            })}
          </p>
        ) : null}
        <form className="form-grid mb-4" onSubmit={onCreatePayroll}>
          <label>
            {t('common.year')}
            <Input
              className="field num"
              type="number"
              min="2000"
              step="1"
              value={payYear}
              onChange={(e) => setPayYear(e.target.value)}
              required
            />
          </label>
          <label>
            {t('common.month')}
            <Input
              className="field num"
              type="number"
              min="1"
              max="12"
              step="1"
              value={payMonth}
              onChange={(e) => setPayMonth(e.target.value)}
              required
            />
          </label>
          <div className="form-actions">
            <Button type="submit" disabled={busyId === 'create-payroll'}>
              {t('hr.createPayroll')}
            </Button>
          </div>
        </form>

        {loading && !payrollRuns.length ? (
          <TableSkeleton />
        ) : payrollRuns.length === 0 ? (
          <p className="status-msg">{t('hr.emptyPayroll')}</p>
        ) : (
          <Table className="table">
            <TableHeader>
              <TableRow>
                <TableHead>{t('hr.number')}</TableHead>
                <TableHead>{t('hr.yearMonth')}</TableHead>
                <TableHead>{t('common.status')}</TableHead>
                <TableHead className="num">{t('hr.lineGross')}</TableHead>
                <TableHead className="num">{t('hr.lineNet')}</TableHead>
                <TableHead className="num">{t('hr.employerContribution')}</TableHead>
                <TableHead className="num">{t('hr.paidAmount')}</TableHead>
                <TableHead className="num">{t('hr.openAmount')}</TableHead>
                <TableHead>{t('hr.postedPaid')}</TableHead>
                <TableHead>{t('common.actions')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {payrollRuns.map((row) => {
                const canPayout =
                  row.status === PayrollRunStatus.POSTED ||
                  row.status === PayrollRunStatus.PARTIALLY_PAID;
                return (
                  <TableRow key={row.id}>
                    <TableCell className="mono">{row.number}</TableCell>
                    <TableCell className="mono">
                      {row.year}-{String(row.month).padStart(2, '0')}
                    </TableCell>
                    <TableCell>
                      <StatusBadge status={row.status} />
                    </TableCell>
                    <TableCell className="num">{row.grossPay ?? 0}</TableCell>
                    <TableCell className="num">{row.netPay ?? 0}</TableCell>
                    <TableCell className="num">{row.employerContribution ?? 0}</TableCell>
                    <TableCell className="num">{row.paidAmount ?? 0}</TableCell>
                    <TableCell className="num">{row.openAmount ?? 0}</TableCell>
                    <TableCell className="mono">
                      {row.paidAt
                        ? t('hr.paidAt', { at: row.paidAt })
                        : row.postedAt
                          ? t('hr.postedAt', { at: row.postedAt })
                          : '—'}
                    </TableCell>
                    <TableCell>
                      <div className="form-actions flex-col items-stretch gap-2">
                        <Button
                          type="button"
                          variant="secondary"
                          onClick={() => setSelectedPayrollId(row.id)}
                        >
                          {t('common.details')}
                        </Button>
                        {row.status === PayrollRunStatus.DRAFT ? (
                          <>
                            <Button
                              type="button"
                              variant="secondary"
                              disabled={busyId === `recalculate-pay-${row.id}`}
                              onClick={() => void runPayrollAction(row, 'recalculate')}
                            >
                              {t('hr.recalculate')}
                            </Button>
                            <Button
                              type="button"
                              disabled={busyId === `post-pay-${row.id}`}
                              onClick={() => void runPayrollAction(row, 'post')}
                            >
                              {t('hr.post')}
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              disabled={busyId === `cancel-pay-${row.id}`}
                              onClick={() => void runPayrollAction(row, 'cancel')}
                            >
                              {t('common.cancel')}
                            </Button>
                          </>
                        ) : null}
                        {canPayout ? (
                          <div className="flex flex-wrap items-end gap-2">
                            <Field className="min-w-28">
                              <FieldLabel>{t('hr.payoutAmount')}</FieldLabel>
                              <Input
                                type="number"
                                min="0"
                                step="any"
                                className="field w-28"
                                placeholder={String(row.openAmount ?? 0)}
                                value={payoutAmountById[row.id] ?? ''}
                                onChange={(e) =>
                                  setPayoutAmountById((prev) => ({
                                    ...prev,
                                    [row.id]: e.target.value,
                                  }))
                                }
                              />
                            </Field>
                            <Field className="min-w-40">
                              <FieldLabel>{t('hr.payoutBank')}</FieldLabel>
                              <NativeSelect
                                value={payoutBankById[row.id] ?? ''}
                                onChange={(e) =>
                                  setPayoutBankById((prev) => ({
                                    ...prev,
                                    [row.id]: e.target.value,
                                  }))
                                }
                              >
                                <NativeSelectOption value="">
                                  {t('hr.payoutBankDefault')}
                                </NativeSelectOption>
                                {bankAccounts.map((bank) => (
                                  <NativeSelectOption key={bank.id} value={bank.id}>
                                    {bank.code} · {bank.name}
                                  </NativeSelectOption>
                                ))}
                              </NativeSelect>
                            </Field>
                            <Button
                              type="button"
                              disabled={busyId === `payout-pay-${row.id}`}
                              onClick={() => void runPayrollAction(row, 'payout')}
                            >
                              {t('hr.payout')}
                            </Button>
                          </div>
                        ) : null}
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
        <Pager
          page={payrollPage}
          totalPages={payrollMeta?.totalPages ?? 1}
          total={payrollMeta?.total ?? payrollRuns.length}
          busy={pageBusy === 'payroll'}
          onChange={(page) => void loadPayrollPage(page)}
        />

        {selectedPayroll ? (
          <div className="mt-4">
            <h3 className="mt-0">
              {t('hr.payrollLinesTitle', {
                number: selectedPayroll.number,
                year: selectedPayroll.year,
                month: String(selectedPayroll.month).padStart(2, '0'),
              })}
            </h3>
            {selectedPayroll.lines.length === 0 ? (
              <p className="status-msg">{t('hr.emptyPayrollLines')}</p>
            ) : (
              <Table className="table">
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('common.employee')}</TableHead>
                    <TableHead className="num">{t('hr.lineBase')}</TableHead>
                    <TableHead className="num">{t('hr.lineOtHours')}</TableHead>
                    <TableHead className="num">{t('hr.lineOtPay')}</TableHead>
                    <TableHead className="num">{t('hr.lineUnpaidDays')}</TableHead>
                    <TableHead className="num">{t('hr.lineUnpaidDeduction')}</TableHead>
                    <TableHead className="num">{t('hr.lineProdHours')}</TableHead>
                    <TableHead className="num">{t('hr.lineProdPay')}</TableHead>
                    <TableHead className="num">{t('hr.linePieceQty')}</TableHead>
                    <TableHead className="num">{t('hr.linePiecePay')}</TableHead>
                    <TableHead className="num">{t('hr.lineCommissionPay')}</TableHead>
                    <TableHead className="num">{t('hr.lineGross')}</TableHead>
                    <TableHead className="num">{t('hr.lineEmployeeSi')}</TableHead>
                    <TableHead className="num">{t('hr.lineEmployeeHf')}</TableHead>
                    <TableHead className="num">{t('hr.lineEmployerSi')}</TableHead>
                    <TableHead className="num">{t('hr.lineEmployerHf')}</TableHead>
                    <TableHead className="num">{t('hr.lineNet')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {selectedPayroll.lines.map((line) => {
                    const emp = employeeMap.get(line.employeeId);
                    return (
                      <TableRow key={line.id}>
                        <TableCell>
                          {emp ? `${emp.code} · ${emp.name}` : line.employeeId.slice(0, 8)}
                        </TableCell>
                        <TableCell className="num">{line.baseSalary}</TableCell>
                        <TableCell className="num">{line.overtimeHours}</TableCell>
                        <TableCell className="num">{line.overtimePay}</TableCell>
                        <TableCell className="num">{line.unpaidLeaveDays}</TableCell>
                        <TableCell className="num">{line.unpaidLeaveDeduction}</TableCell>
                        <TableCell className="num">{line.productionHours ?? 0}</TableCell>
                        <TableCell className="num">{line.productionPay ?? 0}</TableCell>
                        <TableCell className="num">{line.pieceQuantity ?? 0}</TableCell>
                        <TableCell className="num">{line.piecePay ?? 0}</TableCell>
                        <TableCell className="num">{line.commissionPay ?? 0}</TableCell>
                        <TableCell className="num">{line.grossPay}</TableCell>
                        <TableCell className="num">{line.employeeSi ?? 0}</TableCell>
                        <TableCell className="num">{line.employeeHf ?? 0}</TableCell>
                        <TableCell className="num">{line.employerSi ?? 0}</TableCell>
                        <TableCell className="num">{line.employerHf ?? 0}</TableCell>
                        <TableCell className="num">{line.netPay ?? 0}</TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            )}
          </div>
        ) : null}
      </div>
    </div>
  );
}
