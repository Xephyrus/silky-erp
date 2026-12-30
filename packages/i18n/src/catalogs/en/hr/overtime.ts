/** Keys under `hr.*` → `overtime` — keep zh-CN / en in sync. */
export const hrOvertimeMessages = {
  'hr.overtime.cannotApprove': 'Cannot approve overtime request in status {status}',
  'hr.overtime.cannotCancel': 'Cannot cancel overtime request in status {status}',
  'hr.overtime.cannotRevert': 'Cannot revert overtime request approval in status {status}',
  'hr.overtime.cannotSubmit': 'Cannot move overtime request from {from} to {to}',
  'hr.overtime.hoursPositive': 'hours must be a positive number',
  'hr.overtime.invalidStatus': 'Invalid overtime status: {status}',
  'hr.overtime.noPendingApproval': 'No PENDING approval request for this overtime request',
  'hr.overtime.notFound': 'Overtime request not found',
  'hr.overtime.onlyDraftDelete': 'Only DRAFT overtime requests can be deleted',
  'hr.overtime.onlyDraftUpdate': 'Only DRAFT overtime requests can be updated',
  'hr.overtime.postedMonthLock': 'Cannot change approved overtime in posted payroll month {year}-{month}',
  'hr.overtime.reasonTooLong': 'reason must be at most 500 characters',
} as const;
