'use client';

import type { ReactNode } from 'react';
import { PageHeaderHeading } from '../../../components/console-icons';
import { useT } from '../../../features/i18n/locale-provider';

export default function PurchaseLayout({
  children,
}: {
  children: ReactNode;
}) {
  const t = useT();

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <PageHeaderHeading href="/purchase">
            {t('purchase.pageTitle')}
          </PageHeaderHeading>
          <p className="lede">{t('purchase.pageLede')}</p>
        </div>
      </div>
      {children}
    </div>
  );
}
