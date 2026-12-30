/** Keys under `hr.*` → `overtime` — keep zh-CN / en in sync. */
export const hrOvertimeMessages = {
  'hr.overtime.cannotApprove': '不能批准状态为 {status} 的加班单',
  'hr.overtime.cannotCancel': '不能取消状态为 {status} 的加班单',
  'hr.overtime.cannotRevert': '不能在状态 {status} 下回退加班审批',
  'hr.overtime.cannotSubmit': '不能将加班单从 {from} 变为 {to}',
  'hr.overtime.hoursPositive': 'hours 必须为正数',
  'hr.overtime.invalidStatus': '无效的加班状态：{status}',
  'hr.overtime.noPendingApproval': '该加班单没有 PENDING 审批单',
  'hr.overtime.notFound': '加班单不存在',
  'hr.overtime.onlyDraftDelete': '仅 DRAFT 加班单可删除',
  'hr.overtime.onlyDraftUpdate': '仅 DRAFT 加班单可更新',
  'hr.overtime.postedMonthLock': '不能变更已过账薪资月 {year}-{month} 内的已批准加班',
  'hr.overtime.reasonTooLong': 'reason 最多 500 个字符',
} as const;
