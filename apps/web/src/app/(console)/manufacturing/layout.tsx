'use client';

import type { ReactNode } from 'react';
import { PageHeaderHeading } from '../../../components/console-icons';
import { useT } from '../../../features/i18n/locale-provider';

export default function ManufacturingLayout({
  children,
}: {
  children: ReactNode;
}) {
  const t = useT();

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <PageHeaderHeading href="/manufacturing">
            {t('manufacturing.pageTitle')}
          </PageHeaderHeading>
          <p className="lede">{t('manufacturing.pageLede')}</p>
        </div>
      </div>
      {children}
    </div>
  );
}
