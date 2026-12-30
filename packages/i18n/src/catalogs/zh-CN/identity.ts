/** Keys under `identity.*` — keep zh-CN / en in sync. */
export const identityMessages = {
  'identity.emailDisplayNameRequired': '邮箱与显示名为必填',
  'identity.emailExists': '邮箱已存在：{email}',
  'identity.userNotFound': '用户不存在',
  'identity.displayNameEmpty': '显示名不能为空',
  'identity.passwordTooShort': '密码至少需要 {min} 个字符',
  'identity.cannotDeactivateLastAdmin': '不能停用本租户最后一个活跃 admin',
} as const;
