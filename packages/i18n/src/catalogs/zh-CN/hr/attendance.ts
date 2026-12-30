/** Keys under `hr.*` → `attendance` — keep zh-CN / en in sync. */
export const hrAttendanceMessages = {
  'hr.attendance.ABSENT': '缺勤',
  'hr.attendance.alreadyExists': '该员工在 {workDate} 已有考勤记录',
  'hr.attendance.HALF_DAY': '半天',
  'hr.attendance.hoursNonNegative': 'hours 必须为非负数',
  'hr.attendance.invalidStatus': '无效的考勤状态：{status}',
  'hr.attendance.notFound': '考勤记录不存在',
  'hr.attendance.payrollMonthLock': '不能变更有效薪资月 {year}-{month} 内的考勤（请先删除该月 DRAFT 或等待过账月解锁）',
  'hr.attendance.PRESENT': '出勤',
  'hr.attendance.REMOTE': '远程',
} as const;
