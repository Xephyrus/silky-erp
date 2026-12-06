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
import { CardsSkeleton } from '../../components/page-loading';
import { StatusBanner } from '../../components/status-banner';
import type { DashboardSummaryDto } from '@silky/contracts';
import { ApiError, dashboardApi } from '../../lib/api';
import { useAuth } from '../auth/auth-provider';

function errMessage(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.status === 401) return '未登录或会话已失效，请重新登录';
    if (err.status === 403) return '权限不足（需要采购/销售/库存/应收读权限）';
    return err.message;
  }
  return err instanceof Error ? err.message : '操作失败';
}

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
      className="group block rounded-xl focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      <Card className="h-full transition-colors group-hover:bg-muted/30 group-hover:ring-primary/25">
        <CardHeader>
          <CardTitle>{title}</CardTitle>
        </CardHeader>
        <CardContent>
          <dl className="grid gap-1">
            {items.map((item) => (
              <div key={item.label} className="flex items-baseline justify-between gap-3">
                <dt className="text-muted-foreground text-xs">{item.label}</dt>
                <dd className="num text-base font-semibold">{item.value}</dd>
              </div>
            ))}
          </dl>
        </CardContent>
      </Card>
    </Link>
  );
}

export function OpsDashboardPanel() {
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
      setError(errMessage(err));
      setSummary(null);
    } finally {
      setLoading(false);
      setHasLoaded(true);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1>运营看板</h1>
          <p className="lede">
            你好，{session?.displayName || session?.email}。开放采销、补货建议与 AR/AP
            未结合计（只读）。
          </p>
        </div>
        <Button type="button" variant="secondary" onClick={() => void refresh()}>
          刷新
        </Button>
      </div>

      <StatusBanner error={error} loading={loading ? '加载汇总…' : null} />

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
            title="采购开放"
            items={[
              { label: '已提交', value: summary.purchase.submitted },
              { label: '部分收货', value: summary.purchase.partiallyReceived },
            ]}
          />
          <StatCard
            href="/sales"
            title="销售开放"
            items={[
              { label: '已确认', value: summary.sales.confirmed },
              { label: '部分出货', value: summary.sales.partiallyShipped },
            ]}
          />
          <StatCard
            href="/inventory"
            title="库存"
            items={[
              {
                label: '补货建议',
                value: summary.inventory.reorderSuggestionCount,
              },
            ]}
          />
          <StatCard
            href="/finance"
            title="财务未结"
            items={[
              {
                label: `应收 ${summary.finance.arOpenCount} 笔`,
                value: summary.finance.arOpenAmount,
              },
              {
                label: `应付 ${summary.finance.apOpenCount} 笔`,
                value: summary.finance.apOpenAmount,
              },
            ]}
          />
        </div>
      ) : (
        <div className="min-h-36" />
      )}

      <div className="flex flex-wrap gap-3">
        <Link href="/purchase" className={buttonVariants()}>
          采购
        </Link>
        <Link href="/sales" className={buttonVariants({ variant: 'secondary' })}>
          销售
        </Link>
        <Link href="/inventory" className={buttonVariants({ variant: 'secondary' })}>
          库存
        </Link>
        <Link href="/finance" className={buttonVariants({ variant: 'secondary' })}>
          财务
        </Link>
        <Link href="/organization" className={buttonVariants({ variant: 'ghost' })}>
          组织权限
        </Link>
      </div>
    </div>
  );
}
