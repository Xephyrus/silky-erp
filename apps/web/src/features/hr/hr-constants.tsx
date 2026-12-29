'use client';

import { useEffect, useRef } from 'react';
import {
  AttendanceStatus,
  EmployeeStatus,
  LeaveAccrualMode,
  LeaveDaySession,
  LeaveType,
  PunchVendorFormat,
} from '@silky/common';
import { Checkbox, FieldLegend, FieldSet } from '@silky/ui';
import type { ShiftAttendanceKind, ShiftResolveSource } from '@silky/contracts';
import type { MessageKey } from '@silky/i18n';
import { useT } from '../i18n/locale-provider';

export const POLICY_LEAVE_TYPES = [LeaveType.ANNUAL, LeaveType.SICK, LeaveType.PERSONAL] as const;

export const EMPLOYEE_STATUSES = Object.values(EmployeeStatus);
export const ATTENDANCE_STATUSES = Object.values(AttendanceStatus);
export const LEAVE_TYPES = Object.values(LeaveType);
export const LEAVE_DAY_SESSIONS = Object.values(LeaveDaySession);

export const LEAVE_DAY_SESSION_KEYS: Record<LeaveDaySession, MessageKey> = {
  [LeaveDaySession.FULL]: 'hr.daySession.FULL',
  [LeaveDaySession.AM]: 'hr.daySession.AM',
  [LeaveDaySession.PM]: 'hr.daySession.PM',
};

export const ATTENDANCE_STATUS_KEYS: Record<AttendanceStatus, MessageKey> = {
  [AttendanceStatus.PRESENT]: 'hr.attendance.PRESENT',
  [AttendanceStatus.ABSENT]: 'hr.attendance.ABSENT',
  [AttendanceStatus.HALF_DAY]: 'hr.attendance.HALF_DAY',
  [AttendanceStatus.REMOTE]: 'hr.attendance.REMOTE',
};

export const LEAVE_TYPE_KEYS: Record<LeaveType, MessageKey> = {
  [LeaveType.ANNUAL]: 'hr.leaveType.ANNUAL',
  [LeaveType.SICK]: 'hr.leaveType.SICK',
  [LeaveType.PERSONAL]: 'hr.leaveType.PERSONAL',
  [LeaveType.UNPAID]: 'hr.leaveType.UNPAID',
};

export const ACCRUAL_MODE_KEYS: Record<LeaveAccrualMode, MessageKey> = {
  [LeaveAccrualMode.FULL]: 'hr.accrualMode.FULL',
  [LeaveAccrualMode.MONTHLY]: 'hr.accrualMode.MONTHLY',
};

export const VENDOR_FORMAT_KEYS: Record<PunchVendorFormat, MessageKey> = {
  [PunchVendorFormat.GENERIC]: 'hr.punch.device.format.GENERIC',
  [PunchVendorFormat.ATTLOG]: 'hr.punch.device.format.ATTLOG',
  [PunchVendorFormat.HIK_JSON]: 'hr.punch.device.format.HIK_JSON',
};

export const VENDOR_FORMATS = Object.values(PunchVendorFormat);

export const EMPLOYEE_STATUS_KEYS: Record<EmployeeStatus, MessageKey> = {
  [EmployeeStatus.ACTIVE]: 'hr.employee.status.ACTIVE',
  [EmployeeStatus.INACTIVE]: 'hr.employee.status.INACTIVE',
};

export const SHIFT_KIND_KEYS: Record<ShiftAttendanceKind, MessageKey> = {
  OFF: 'hr.shift.kind.OFF',
  HOLIDAY: 'hr.shift.kind.HOLIDAY',
  NO_PUNCH: 'hr.shift.kind.NO_PUNCH',
  OK: 'hr.shift.kind.OK',
  LATE: 'hr.shift.kind.LATE',
  EARLY_LEAVE: 'hr.shift.kind.EARLY_LEAVE',
  LATE_AND_EARLY: 'hr.shift.kind.LATE_AND_EARLY',
  MISSING_OUT: 'hr.shift.kind.MISSING_OUT',
  NO_SHIFT: 'hr.shift.kind.NO_SHIFT',
};

export const SHIFT_SOURCE_KEYS: Record<ShiftResolveSource, MessageKey> = {
  ROSTER: 'hr.roster.source.ROSTER',
  DEFAULT: 'hr.roster.source.DEFAULT',
  OFF: 'hr.roster.source.OFF',
  NO_SHIFT: 'hr.roster.source.NO_SHIFT',
  HOLIDAY: 'hr.roster.source.HOLIDAY',
};

export const WEEKDAY_KEYS = [
  'hr.shift.weekday.mon',
  'hr.shift.weekday.tue',
  'hr.shift.weekday.wed',
  'hr.shift.weekday.thu',
  'hr.shift.weekday.fri',
  'hr.shift.weekday.sat',
  'hr.shift.weekday.sun',
] as const satisfies readonly MessageKey[];

export function todayIsoDate(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function currentYearMonth(): { year: number; month: number } {
  const d = new Date();
  return { year: d.getFullYear(), month: d.getMonth() + 1 };
}

export function WorkdayMaskPicker({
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
                  onChange(nextChecked === true ? mask | bit : mask & ~bit);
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
