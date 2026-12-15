'use client';

import type { ReactNode } from 'react';
import { PageHeaderHeading } from '../../../components/console-icons';
import { useT } from '../../../features/i18n/locale-provider';

export default function FinanceLayout({
  children,
}: {
  children: ReactNode;
}) {
  const t = useT();

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <PageHeaderHeading href="/finance">
            {t('finance.pageTitle')}
          </PageHeaderHeading>
          <p className="lede">{t('finance.pageLede')}</p>
        </div>
      </div>
      {children}
    </div>
  );
}
