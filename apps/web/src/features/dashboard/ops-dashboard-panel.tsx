'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  buttonVariants,
  cn,
} from '@silky/ui';
import {
  ConsoleNavIcon,
  PageHeaderHeading,
  PageTitleIcon,
} from '../../components/console-icons';
import { CardsSkeleton } from '../../components/page-loading';
import { StatusBanner } from '../../components/status-banner';
import type { DashboardSummaryDto } from '@silky/contracts';
import { dashboardApi } from '../../lib/api';
import { useAuth } from '../auth/auth-provider';
import { formatPanelError } from '../i18n/format-panel-error';
import { useT } from '../i18n/locale-provider';

function StatCard({
  href,
  title,
  items,
}: {
  href: string;
  title: string;
  items: Array<{ label: string; value: string | number }>;
}) {
  return (
    <Link
      href={href}
      className="group block focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      <Card className="relative h-full transition-colors group-hover:bg-accent/40 group-hover:ring-primary/30">
        <PageTitleIcon
          href={href}
          className="text-muted-foreground absolute top-4 right-4 size-5 opacity-70 transition-colors group-hover:text-primary"
        />
        <CardHeader>
          <CardTitle className="pr-8 font-medium tracking-tight">{title}</CardTitle>
        </CardHeader>
        <CardContent>
          <dl className="grid gap-1">
            {items.map((item) => (
              <div key={item.label} className="flex items-baseline justify-between gap-3">
                <dt className="text-muted-foreground text-xs">{item.label}</dt>
                <dd className="num text-base font-medium">{item.value}</dd>
              </div>
            ))}
          </dl>
        </CardContent>
      </Card>
    </Link>
  );
}

export function OpsDashboardPanel() {
  const t = useT();
  const { session } = useAuth();
  const [summary, setSummary] = useState<DashboardSummaryDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setSummary(await dashboardApi.summary());
    } catch (err) {
      setError(formatPanelError(err, t));
      setSummary(null);
    } finally {
      setLoading(false);
      setHasLoaded(true);
    }
  }, [t]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const displayName = session?.displayName || session?.email || '';

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <PageHeaderHeading href="/">
            {t('dashboard.pageTitle')}
          </PageHeaderHeading>
          <p className="lede">{t('dashboard.pageLede', { name: displayName })}</p>
        </div>
        <Button type="button" variant="secondary" onClick={() => void refresh()}>
          {t('common.refresh')}
        </Button>
      </div>

      <StatusBanner error={error} loading={loading ? t('dashboard.loading') : null} />

      {!hasLoaded && loading && !summary ? (
        <CardsSkeleton />
      ) : summary ? (
        <div
          className={cn(
            'grid gap-3 sm:grid-cols-2 xl:grid-cols-4',
            loading && 'table-busy',
          )}
        >
          <StatCard
            href="/purchase"
            title={t('dashboard.purchaseOpen')}
            items={[
              {
                label: t('dashboard.metric.submitted'),
                value: summary.purchase.submitted,
              },
              {
                label: t('dashboard.metric.partiallyReceived'),
                value: summary.purchase.partiallyReceived,
              },
            ]}
          />
          <StatCard
            href="/sales"
            title={t('dashboard.salesOpen')}
            items={[
              {
                label: t('dashboard.metric.confirmed'),
                value: summary.sales.confirmed,
              },
              {
                label: t('dashboard.metric.partiallyShipped'),
                value: summary.sales.partiallyShipped,
              },
            ]}
          />
          <StatCard
            href="/inventory"
            title={t('dashboard.inventory')}
            items={[
              {
                label: t('dashboard.metric.reorderSuggestions'),
                value: summary.inventory.reorderSuggestionCount,
              },
            ]}
          />
          <StatCard
            href="/finance"
            title={t('dashboard.financeOpen')}
            items={[
              {
                label: t('dashboard.metric.arOpen', {
                  count: summary.finance.arOpenCount,
                }),
                value: summary.finance.arOpenAmount,
              },
              {
                label: t('dashboard.metric.apOpen', {
                  count: summary.finance.apOpenCount,
                }),
                value: summary.finance.apOpenAmount,
              },
            ]}
          />
        </div>
      ) : (
        <div className="min-h-36" />
      )}

      <nav
        className="bg-muted flex flex-wrap gap-2 rounded-md border p-2"
        aria-label={t('dashboard.pageTitle')}
      >
        {(
          [
            { href: '/purchase', labelKey: 'shell.nav.purchase' as const },
            { href: '/sales', labelKey: 'shell.nav.sales' as const },
            { href: '/inventory', labelKey: 'shell.nav.inventory' as const },
            { href: '/finance', labelKey: 'shell.nav.finance' as const },
            {
              href: '/organization',
              labelKey: 'shell.nav.organization' as const,
            },
          ]
        ).map((item) => (
          <Link
            key={item.href}
            href={item.href}
            className={cn(
              buttonVariants({ variant: 'outline', size: 'sm' }),
              'bg-background hover:bg-accent hover:text-accent-foreground inline-flex items-center gap-2',
            )}
          >
            <ConsoleNavIcon href={item.href} className="text-primary" />
            {t(item.labelKey)}
          </Link>
        ))}
      </nav>
    </div>
  );
}
