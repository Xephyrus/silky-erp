/** Keys under `identity.*` — keep zh-CN / en in sync. */
export const identityMessages = {
  'identity.emailDisplayNameRequired': 'Email and displayName are required',
  'identity.emailExists': 'Email already exists: {email}',
  'identity.userNotFound': 'User not found',
  'identity.displayNameEmpty': 'displayName cannot be empty',
  'identity.passwordTooShort': 'Password must be at least {min} characters',
  'identity.cannotDeactivateLastAdmin': 'Cannot deactivate the last active admin in this tenant',
} as const;
