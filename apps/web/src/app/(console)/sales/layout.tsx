'use client';

import type { ReactNode } from 'react';
import { PageHeaderHeading } from '../../../components/console-icons';
import { useT } from '../../../features/i18n/locale-provider';

export default function SalesLayout({
  children,
}: {
  children: ReactNode;
}) {
  const t = useT();

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <PageHeaderHeading href="/sales">
            {t('sales.pageTitle')}
          </PageHeaderHeading>
          <p className="lede">{t('sales.pageLede')}</p>
        </div>
      </div>
      {children}
    </div>
  );
}
