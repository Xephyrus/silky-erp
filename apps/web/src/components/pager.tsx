'use client';

import { Button } from '@silky/ui';
import { useT } from '../features/i18n/locale-provider';

export function Pager({
  page,
  totalPages,
  total,
  busy,
  onChange,
}: {
  page: number;
  totalPages: number;
  total: number;
  busy?: boolean;
  onChange: (page: number) => void;
}) {
  const t = useT();
  if (totalPages <= 1) return null;
  return (
    <div className="form-actions pager">
      <span className="status-msg m-0">
        {t('common.pageStatus', { page, totalPages, total })}
      </span>
      <Button
        type="button"
        variant="secondary"
        disabled={busy || page <= 1}
        onClick={() => onChange(page - 1)}
      >
        {t('common.prevPage')}
      </Button>
      <Button
        type="button"
        variant="secondary"
        disabled={busy || page >= totalPages}
        onClick={() => onChange(page + 1)}
      >
        {t('common.nextPage')}
      </Button>
    </div>
  );
}
