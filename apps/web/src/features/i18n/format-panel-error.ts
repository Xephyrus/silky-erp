import { ApiError } from '../../lib/api';
import type { MessageKey } from '@silky/i18n';

type Translate = (
  key: MessageKey | string,
  params?: Record<string, string | number>,
) => string;

/** Prefer API message (already localized); map bare 401/403 to shared keys. */
export function formatPanelError(err: unknown, t: Translate): string {
  if (err instanceof ApiError) {
    if (err.status === 401) {
      return err.message || t('errors.sessionExpired');
    }
    if (err.status === 403) {
      return err.message || t('errors.forbidden');
    }
    return err.message;
  }
  if (err instanceof Error && err.message) {
    return err.message;
  }
  return t('common.operationFailed');
}
