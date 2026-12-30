/** Keys under `hr.*` → `attendance` — keep zh-CN / en in sync. */
export const hrAttendanceMessages = {
  'hr.attendance.ABSENT': 'Absent',
  'hr.attendance.alreadyExists': 'Attendance already exists for employee on {workDate}',
  'hr.attendance.HALF_DAY': 'Half day',
  'hr.attendance.hoursNonNegative': 'hours must be a non-negative number',
  'hr.attendance.invalidStatus': 'Invalid attendance status: {status}',
  'hr.attendance.notFound': 'Attendance record not found',
  'hr.attendance.payrollMonthLock': 'Cannot change attendance in active payroll month {year}-{month} (delete the DRAFT run or wait until a posted month is unlocked)',
  'hr.attendance.PRESENT': 'Present',
  'hr.attendance.REMOTE': 'Remote',
} as const;
