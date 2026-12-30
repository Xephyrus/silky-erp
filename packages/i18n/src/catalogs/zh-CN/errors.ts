/** Keys under `errors.*` — keep zh-CN / en in sync. */
export const errorsMessages = {
  'errors.unauthorized': '未授权，请先登录',
  'errors.forbidden': '权限不足',
  'errors.notFound': '资源不存在',
  'errors.validationFailed': '请求参数校验失败',
  'errors.tenantMismatch': '租户不匹配',
  'errors.conflict': '资源冲突',
  'errors.insufficientStock': '库存不足',
  'errors.internal': '服务器内部错误',
  'errors.authContextMissing': '缺少认证上下文',
  'errors.invalidCredentials': '邮箱或密码错误',
  'errors.invalidRefreshToken': '刷新令牌无效',
  'errors.refreshTokenReuse': '刷新令牌已被使用',
  'errors.refreshTokenExpired': '刷新令牌已过期',
  'errors.notLoggedIn': '未登录，请先登录',
  'errors.sessionExpired': '未登录或会话已失效，请重新登录',
  'errors.apiNotReady': '后台服务尚未就绪，请稍后重试',
} as const;
