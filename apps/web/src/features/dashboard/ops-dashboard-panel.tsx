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
import { RefreshIcon } from '../../components/ui-icons';
import {
  canAccessPath,
  firstAllowedChildHref,
} from '../../components/console-nav';
import { CardsSkeleton } from '../../components/page-loading';
import { StatusBanner } from '../../components/status-banner';
import type { DashboardSummaryDto } from '@silky/contracts';
import { dashboardApi } from '../../lib/api';
import { useAuth } from '../auth/auth-provider';
import { formatPanelError } from '../i18n/format-panel-error';
import { useT } from '../i18n/locale-provider';
import type { MessageKey } from '@silky/i18n';
import {
  ApprovalOverviewPanel,
  DashboardTodosPanel,
  OrderTrendPanel,
  RecentOrdersPanel,
} from './dashboard-panels';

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
      className="group block min-w-0 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      <Card className="relative h-full min-w-0 transition-[background-color,ring-color] duration-200 group-hover:bg-accent/20 group-hover:ring-primary/30">
        <span
          aria-hidden
          className="bg-primary absolute inset-x-0 top-0 h-0.5 origin-left scale-x-0 transition-transform duration-200 group-hover:scale-x-100"
        />
        <CardHeader className="flex flex-row items-center gap-3">
          <span className="bg-accent ring-primary/10 flex size-9 shrink-0 items-center justify-center rounded-md ring-1">
            <PageTitleIcon href={href} />
          </span>
          <CardTitle className="text-sm font-medium">{title}</CardTitle>
        </CardHeader>
        <CardContent>
          <dl className="grid gap-2.5">
            {items.map((item, index) => (
              <div
                key={item.label}
                className={cn(
                  'flex items-end justify-between gap-3',
                  index > 0 && 'border-border/70 border-t pt-2.5',
                )}
              >
                <dt className="text-muted-foreground text-xs leading-none">
                  {item.label}
                </dt>
                <dd className="num text-lg leading-none font-semibold">
                  {item.value}
                </dd>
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
  const permissions = session?.permissions;

  const moduleHref = (groupHref: string) =>
    firstAllowedChildHref(groupHref, permissions) ?? groupHref;

  const statCards = summary
    ? (
        [
          {
            groupHref: '/purchase',
            title: t('dashboard.purchaseOpen'),
            items: [
              {
                label: t('dashboard.metric.submitted'),
                value: summary.purchase.submitted,
              },
              {
                label: t('dashboard.metric.partiallyReceived'),
                value: summary.purchase.partiallyReceived,
              },
            ],
          },
          {
            groupHref: '/sales',
            title: t('dashboard.salesOpen'),
            items: [
              {
                label: t('dashboard.metric.confirmed'),
                value: summary.sales.confirmed,
              },
              {
                label: t('dashboard.metric.partiallyShipped'),
                value: summary.sales.partiallyShipped,
              },
            ],
          },
          {
            groupHref: '/inventory',
            title: t('dashboard.inventory'),
            items: [
              {
                label: t('dashboard.metric.reorderSuggestions'),
                value: summary.inventory.reorderSuggestionCount,
              },
            ],
          },
          {
            groupHref: '/finance',
            title: t('dashboard.financeOpen'),
            items: [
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
            ],
          },
        ] as const
      ).filter((card) => canAccessPath(card.groupHref, permissions))
    : [];

  const quickLinkDefs: Array<
    | { href: string; labelKey: MessageKey }
    | { groupHref: string; labelKey: MessageKey }
  > = [
    { groupHref: '/purchase', labelKey: 'shell.nav.purchase' },
    { groupHref: '/sales', labelKey: 'shell.nav.sales' },
    { groupHref: '/inventory', labelKey: 'shell.nav.inventory' },
    { groupHref: '/finance', labelKey: 'shell.nav.finance' },
    { href: '/organization', labelKey: 'shell.nav.organization' },
  ];

  const quickLinks = quickLinkDefs.flatMap((item) => {
    if ('href' in item) {
      return canAccessPath(item.href, permissions) ? [item] : [];
    }
    const href = firstAllowedChildHref(item.groupHref, permissions);
    return href ? [{ href, labelKey: item.labelKey }] : [];
  });

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <PageHeaderHeading href="/">
            {t('dashboard.pageTitle')}
          </PageHeaderHeading>
          <p className="lede">{t('dashboard.pageLede', { name: displayName })}</p>
        </div>
        <Button
          type="button"
          variant="secondary"
          onClick={() => void refresh()}
        >
          <RefreshIcon className="size-4" />
          {t('common.refresh')}
        </Button>
      </div>

      <StatusBanner error={error} loading={loading ? t('dashboard.loading') : null} />

      {!hasLoaded && loading && !summary ? (
        <CardsSkeleton />
      ) : summary && statCards.length > 0 ? (
        <div
          className={cn(
            'grid gap-3 sm:grid-cols-2 xl:grid-cols-4',
            loading && 'table-busy',
          )}
        >
          {statCards.map((card) => (
            <StatCard
              key={card.groupHref}
              href={moduleHref(card.groupHref)}
              title={card.title}
              items={[...card.items]}
            />
          ))}
        </div>
      ) : (
        <div className="min-h-36" />
      )}

      {quickLinks.length > 0 ? (
        <nav
          className="bg-muted/70 flex flex-wrap items-center gap-1.5 rounded-md border p-1.5"
          aria-label={t('dashboard.pageTitle')}
        >
          {quickLinks.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className={cn(
                buttonVariants({ variant: 'outline', size: 'sm' }),
                'bg-background/85 hover:bg-background hover:text-accent-foreground inline-flex items-center gap-2 shadow-none',
              )}
            >
              <ConsoleNavIcon href={item.href} className="text-primary" />
              {t(item.labelKey)}
            </Link>
          ))}
        </nav>
      ) : null}

      {summary ? (
        <>
          <div
            className={cn(
              'grid gap-4 xl:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)]',
              loading && 'table-busy',
            )}
          >
            <OrderTrendPanel items={summary.trend} />
            <ApprovalOverviewPanel stats={summary.approvalStats} />
          </div>
          <div
            className={cn(
              'grid gap-4 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]',
              loading && 'table-busy',
            )}
          >
            <RecentOrdersPanel items={summary.recentOrders} />
            <DashboardTodosPanel
              items={summary.todos.filter((todo) =>
                canAccessPath(todo.href, permissions),
              )}
            />
          </div>
        </>
      ) : null}

    </div>
  );
}
