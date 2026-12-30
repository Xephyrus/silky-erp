import { hrAttendanceMessages } from './attendance.js';
import { hrEmployeeMessages } from './employee.js';
import { hrHolidayMessages } from './holiday.js';
import { hrLeaveMessages } from './leave.js';
import { hrOvertimeMessages } from './overtime.js';
import { hrPayrollMessages } from './payroll.js';
import { hrPunchMessages } from './punch.js';
import { hrRosterMessages } from './roster.js';
import { hrShellMessages } from './shell.js';
import { hrShiftMessages } from './shift.js';

export const hrMessages = {
  ...hrAttendanceMessages,
  ...hrEmployeeMessages,
  ...hrHolidayMessages,
  ...hrLeaveMessages,
  ...hrOvertimeMessages,
  ...hrPayrollMessages,
  ...hrPunchMessages,
  ...hrRosterMessages,
  ...hrShellMessages,
  ...hrShiftMessages,
} as const;
