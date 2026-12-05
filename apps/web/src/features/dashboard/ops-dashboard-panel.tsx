'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Button } from '@silky/ui';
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
      className="block rounded-md border px-4 py-3 transition-colors hover:bg-muted/40"
    >
      <div className="mb-2 text-sm font-semibold">{title}</div>
      <dl className="grid gap-1">
        {items.map((item) => (
          <div key={item.label} className="flex items-baseline justify-between gap-3">
            <dt className="text-muted-foreground text-xs">{item.label}</dt>
            <dd className="num text-base font-semibold">{item.value}</dd>
          </div>
        ))}
      </dl>
    </Link>
  );
}

export function OpsDashboardPanel() {
  const { session } = useAuth();
  const [summary, setSummary] = useState<DashboardSummaryDto | null>(null);
  const [loading, setLoading] = useState(true);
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
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return (
    <div className="page">
      <div className="mb-4 flex items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">运营看板</h1>
          <p className="status-msg mt-1">
            你好，{session?.displayName || session?.email}。开放采销、补货建议与 AR/AP
            未结合计（只读）。
          </p>
        </div>
        <Button type="button" variant="secondary" onClick={() => void refresh()}>
          刷新
        </Button>
      </div>

      <StatusBanner error={error} loading={loading ? '加载汇总…' : null} />

      {summary ? (
        <div className="mb-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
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
      ) : null}

      <div className="flex flex-wrap gap-3">
        <Link href="/purchase">
          <Button>采购</Button>
        </Link>
        <Link href="/sales">
          <Button variant="secondary">销售</Button>
        </Link>
        <Link href="/inventory">
          <Button variant="secondary">库存</Button>
        </Link>
        <Link href="/finance">
          <Button variant="secondary">财务</Button>
        </Link>
        <Link href="/organization">
          <Button variant="ghost">组织权限</Button>
        </Link>
      </div>
    </div>
  );
}
