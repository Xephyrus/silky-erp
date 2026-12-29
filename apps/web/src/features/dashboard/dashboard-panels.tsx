'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import type {
  DashboardApprovalStatsDto,
  DashboardRecentOrderDto,
  DashboardTodoDto,
  DashboardTrendPointDto,
} from '@silky/contracts';
import type { MessageKey } from '@silky/i18n';
import { cn } from '@silky/ui';
import { ConsoleNavIcon } from '../../components/console-icons';
import { StatusBadge } from '../../components/status-badge';
import { useLocale, useT } from '../i18n/locale-provider';

function PanelHeader({ title }: { title: string }) {
  return (
    <div className="flex items-center gap-2">
      <span aria-hidden className="bg-primary h-4 w-0.5 rounded-sm" />
      <h2>{title}</h2>
    </div>
  );
}

function monthLabel(month: string, locale: string): string {
  const [year, value] = month.split('-').map(Number);
  if (!year || !value) return month;
  return new Intl.DateTimeFormat(locale, { month: 'short' }).format(
    new Date(Date.UTC(year, value - 1, 1)),
  );
}

export function OrderTrendPanel({ items }: { items: DashboardTrendPointDto[] }) {
  const t = useT();
  const { locale } = useLocale();
  const [visible, setVisible] = useState({
    purchase: true,
    sales: true,
  });
  const [hoveredMonth, setHoveredMonth] = useState<string | null>(null);
  const [pinnedMonth, setPinnedMonth] = useState<string | null>(null);
  const activeMonth = hoveredMonth ?? pinnedMonth;
  const activeIndex = items.findIndex((item) => item.month === activeMonth);
  const activeItem = activeIndex >= 0 ? items[activeIndex] : null;
  const rawMax = Math.max(
    1,
    ...items.map((item) =>
      Math.max(visible.purchase ? item.purchaseCount : 0, visible.sales ? item.salesCount : 0),
    ),
  );
  const axisMax = Math.max(3, Math.ceil(rawMax / 3) * 3);
  const barHeight = (value: number) =>
    value > 0 ? `${Math.max(8, (value / axisMax) * 100)}%` : '0%';
  const tooltipLeft =
    activeIndex >= 0 ? Math.min(80, Math.max(20, ((activeIndex + 0.5) / items.length) * 100)) : 50;

  function toggleSeries(series: 'purchase' | 'sales') {
    setVisible((current) => {
      const next = { ...current, [series]: !current[series] };
      return next.purchase || next.sales ? next : current;
    });
  }

  function pinMonth(month: string) {
    setPinnedMonth((current) => (current === month ? null : month));
  }

  return (
    <section className="panel mt-0 min-w-0">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <PanelHeader title={t('dashboard.trend.title')} />
        <div className="text-muted-foreground flex items-center gap-1 text-xs">
          <button
            type="button"
            aria-pressed={visible.purchase}
            className={cn(
              'hover:bg-muted focus-visible:ring-ring/50 inline-flex cursor-pointer items-center gap-1.5 rounded-md px-1.5 py-1 text-xs leading-none transition-colors focus-visible:outline-none focus-visible:ring-2',
              !visible.purchase && 'opacity-45',
            )}
            onClick={() => toggleSeries('purchase')}
          >
            <span
              className={cn(
                'size-2 -translate-y-px rounded-sm',
                visible.purchase ? 'bg-primary' : 'bg-muted-foreground/40',
              )}
            />
            <span className={cn(!visible.purchase && 'line-through')}>
              {t('dashboard.trend.purchase')}
            </span>
          </button>
          <button
            type="button"
            aria-pressed={visible.sales}
            className={cn(
              'hover:bg-muted focus-visible:ring-ring/50 inline-flex cursor-pointer items-center gap-1.5 rounded-md px-1.5 py-1 text-xs leading-none transition-colors focus-visible:outline-none focus-visible:ring-2',
              !visible.sales && 'opacity-45',
            )}
            onClick={() => toggleSeries('sales')}
          >
            <span
              className={cn(
                'size-2 -translate-y-px rounded-sm',
                visible.sales ? 'bg-primary/35' : 'bg-muted-foreground/40',
              )}
            />
            <span className={cn(!visible.sales && 'line-through')}>
              {t('dashboard.trend.sales')}
            </span>
          </button>
        </div>
      </div>
      <div className="mt-2 flex gap-2">
        <div
          aria-hidden
          className="text-muted-foreground flex h-36 w-4 shrink-0 flex-col justify-between text-right text-[10px] leading-none tabular-nums"
        >
          {[axisMax, (axisMax * 2) / 3, axisMax / 3, 0].map((value, index) => (
            <span key={index}>{value}</span>
          ))}
        </div>
        <div className="relative min-w-0 flex-1">
          <div className="relative h-36">
            <div
              aria-hidden
              className="pointer-events-none absolute inset-0 flex flex-col justify-between"
            >
              {[0, 1, 2, 3].map((line) => (
                <span key={line} className="bg-border/70 block h-px w-full" />
              ))}
            </div>
            <div className="relative grid h-full grid-cols-6 gap-2">
              {items.map((item) => {
                const active = activeMonth === item.month;
                const month = monthLabel(item.month, locale);
                const ariaLabel = `${month} · ${t('dashboard.trend.purchase')} ${t('dashboard.trend.orders', { count: item.purchaseCount })} · ${t('dashboard.trend.sales')} ${t('dashboard.trend.orders', { count: item.salesCount })}`;
                return (
                  <div
                    key={item.month}
                    role="group"
                    tabIndex={0}
                    aria-label={ariaLabel}
                    onMouseEnter={() => setHoveredMonth(item.month)}
                    onMouseLeave={() => setHoveredMonth(null)}
                    onFocus={() => setHoveredMonth(item.month)}
                    onBlur={() => setHoveredMonth(null)}
                    onClick={() => pinMonth(item.month)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        pinMonth(item.month);
                      }
                    }}
                    className={cn(
                      'focus-visible:ring-ring/50 flex h-full min-w-0 cursor-pointer items-end justify-center gap-1 rounded-md transition-colors focus-visible:outline-none focus-visible:ring-2',
                      active && 'bg-accent/60',
                    )}
                  >
                    {visible.purchase ? (
                      <span
                        className="bg-primary w-3.5 max-w-full rounded-t-sm transition-[height] duration-300 ease-out"
                        style={{ height: barHeight(item.purchaseCount) }}
                      />
                    ) : null}
                    {visible.sales ? (
                      <span
                        className="bg-primary/35 w-3.5 max-w-full rounded-t-sm transition-[height] duration-300 ease-out"
                        style={{ height: barHeight(item.salesCount) }}
                      />
                    ) : null}
                  </div>
                );
              })}
            </div>
          </div>
          <div className="text-muted-foreground mt-2 grid grid-cols-6 gap-2 text-center text-xs">
            {items.map((item) => (
              <span key={item.month} className="truncate">
                {monthLabel(item.month, locale)}
              </span>
            ))}
          </div>
          {activeItem ? (
            <div
              role="tooltip"
              className="bg-popover text-popover-foreground ring-foreground/10 pointer-events-none absolute top-3 z-20 w-52 -translate-x-1/2 rounded-md p-2.5 text-xs shadow-md ring-1"
              style={{ left: `${tooltipLeft}%` }}
            >
              <p className="text-foreground font-medium">{monthLabel(activeItem.month, locale)}</p>
              <div className="mt-1.5 grid gap-1">
                {visible.purchase ? (
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-muted-foreground inline-flex items-center gap-1.5">
                      <span className="bg-primary size-2 rounded-sm" />
                      {t('dashboard.trend.purchase')}
                    </span>
                    <span className="num text-foreground font-medium">
                      {t('dashboard.trend.orders', {
                        count: activeItem.purchaseCount,
                      })}
                      {' · '}
                      {formatAmount(activeItem.purchaseAmount, locale)}
                    </span>
                  </div>
                ) : null}
                {visible.sales ? (
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-muted-foreground inline-flex items-center gap-1.5">
                      <span className="bg-primary/35 size-2 rounded-sm" />
                      {t('dashboard.trend.sales')}
                    </span>
                    <span className="num text-foreground font-medium">
                      {t('dashboard.trend.orders', {
                        count: activeItem.salesCount,
                      })}
                      {' · '}
                      {formatAmount(activeItem.salesAmount, locale)}
                    </span>
                  </div>
                ) : null}
              </div>
            </div>
          ) : null}
        </div>
      </div>
      <p className="text-muted-foreground mt-1 text-[11px]">{t('dashboard.trend.hint')}</p>
    </section>
  );
}

const APPROVAL_SEGMENTS: Array<{
  key: keyof Pick<DashboardApprovalStatsDto, 'pending' | 'approved' | 'rejected' | 'cancelled'>;
  color: string;
}> = [
  { key: 'pending', color: 'var(--approval-pending)' },
  { key: 'approved', color: 'var(--approval-approved)' },
  { key: 'rejected', color: 'var(--approval-rejected)' },
  { key: 'cancelled', color: 'var(--approval-cancelled)' },
];

const APPROVAL_LABEL_KEYS: Record<(typeof APPROVAL_SEGMENTS)[number]['key'], MessageKey> = {
  pending: 'dashboard.approvals.pending',
  approved: 'dashboard.approvals.approved',
  rejected: 'dashboard.approvals.rejected',
  cancelled: 'dashboard.approvals.cancelled',
};

type ApprovalKey = (typeof APPROVAL_SEGMENTS)[number]['key'];

/** Soften hover flicker when the pointer crosses segment gaps or legend cells. */
function useApprovalHover() {
  const [hoveredKey, setHoveredKey] = useState<ApprovalKey | null>(null);
  const leaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (leaveTimer.current) clearTimeout(leaveTimer.current);
    };
  }, []);

  const enter = (key: ApprovalKey) => {
    if (leaveTimer.current) {
      clearTimeout(leaveTimer.current);
      leaveTimer.current = null;
    }
    setHoveredKey(key);
  };

  const leave = () => {
    if (leaveTimer.current) clearTimeout(leaveTimer.current);
    leaveTimer.current = setTimeout(() => {
      setHoveredKey(null);
      leaveTimer.current = null;
    }, 120);
  };

  return { hoveredKey, enter, leave };
}

export function ApprovalOverviewPanel({ stats }: { stats: DashboardApprovalStatsDto }) {
  const t = useT();
  const { hoveredKey, enter, leave } = useApprovalHover();
  const [pinnedKey, setPinnedKey] = useState<ApprovalKey | null>(null);
  const activeKey = hoveredKey ?? pinnedKey;
  const radius = 52;
  const circumference = 2 * Math.PI * radius;
  let offset = 0;
  const segments = APPROVAL_SEGMENTS.map((segment) => {
    const value = stats[segment.key];
    const length = stats.total > 0 ? (value / stats.total) * circumference : 0;
    const result = { ...segment, value, length, offset };
    offset += length;
    return result;
  });
  const gap = segments.filter((segment) => segment.value > 0).length > 1 ? 3 : 0;
  const activeSegment = activeKey ? segments.find((segment) => segment.key === activeKey) : null;
  const centerKey = activeSegment?.key ?? 'total';
  const centerValue = activeSegment ? activeSegment.value : stats.total;
  const centerLabel = activeSegment
    ? t(APPROVAL_LABEL_KEYS[activeSegment.key])
    : t('dashboard.approvals.total');
  const centerPercent =
    activeSegment && stats.total > 0 ? Math.round((activeSegment.value / stats.total) * 100) : null;

  return (
    <section className="panel mt-0 min-w-0">
      <PanelHeader title={t('dashboard.approvals.title')} />
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-4 py-1">
        {stats.total === 0 ? (
          <p className="status-msg text-center">{t('dashboard.approvals.empty')}</p>
        ) : (
          <div className="relative size-36 shrink-0" onMouseLeave={leave}>
            <svg
              viewBox="0 0 140 140"
              className="block size-full -rotate-90"
              role="img"
              aria-label={`${t('dashboard.approvals.total')}: ${stats.total}`}
            >
              <circle
                cx="70"
                cy="70"
                r={radius}
                fill="none"
                stroke="var(--muted)"
                strokeWidth="12"
              />
              {segments.map((segment) =>
                segment.length > 0 ? (
                  <circle
                    key={segment.key}
                    cx="70"
                    cy="70"
                    r={radius}
                    fill="none"
                    stroke={segment.color}
                    strokeLinecap="butt"
                    strokeDasharray={`${Math.max(1.5, segment.length - gap)} ${circumference - Math.max(1.5, segment.length - gap)}`}
                    strokeDashoffset={-(segment.offset + gap / 2)}
                    className={cn(
                      'cursor-pointer stroke-[12px] transition-[stroke-width,opacity,filter] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none',
                      activeKey === segment.key &&
                        'stroke-[15.5px] drop-shadow-[0_0_0.5px_rgba(0,0,0,0.12)]',
                      activeKey && activeKey !== segment.key ? 'opacity-40' : 'opacity-100',
                    )}
                    onMouseEnter={() => enter(segment.key)}
                    onClick={() =>
                      setPinnedKey((current) => (current === segment.key ? null : segment.key))
                    }
                  >
                    <title>
                      {t(APPROVAL_LABEL_KEYS[segment.key])}: {segment.value}
                    </title>
                  </circle>
                ) : null,
              )}
            </svg>
            <div
              className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center"
              aria-live="polite"
            >
              <div
                key={centerKey}
                className="flex flex-col items-center justify-center motion-safe:animate-in motion-safe:fade-in motion-safe:zoom-in-95 motion-safe:duration-200 motion-reduce:animate-none"
              >
                <span className="num text-2xl leading-none font-semibold">{centerValue}</span>
                <span className="text-muted-foreground mt-1.5 text-[11px]">{centerLabel}</span>
                {centerPercent != null ? (
                  <span
                    className="mt-0.5 text-[10px] font-medium"
                    style={{ color: activeSegment?.color }}
                  >
                    {centerPercent}%
                  </span>
                ) : null}
              </div>
            </div>
          </div>
        )}
        <div className="grid w-full grid-cols-2 gap-x-2 gap-y-1.5" onMouseLeave={leave}>
          {APPROVAL_SEGMENTS.map((segment) => {
            const active = activeKey === segment.key;
            const percent =
              stats.total > 0 ? Math.round((stats[segment.key] / stats.total) * 100) : 0;
            return (
              <button
                key={segment.key}
                type="button"
                aria-pressed={pinnedKey === segment.key}
                className={cn(
                  'focus-visible:ring-ring/50 hover:bg-muted/70 grid min-w-0 grid-cols-[0.5rem_minmax(0,1fr)_auto] cursor-pointer items-center gap-2 rounded-md px-1.5 py-2 text-left text-xs leading-snug transition-[background-color,box-shadow,opacity] duration-200 ease-out focus-visible:outline-none focus-visible:ring-2',
                  active && 'bg-muted/80 ring-1 ring-border/60',
                  activeKey && !active && 'opacity-70',
                )}
                onMouseEnter={() => enter(segment.key)}
                onFocus={() => enter(segment.key)}
                onBlur={leave}
                onClick={() =>
                  setPinnedKey((current) => (current === segment.key ? null : segment.key))
                }
              >
                <span
                  aria-hidden
                  className={cn(
                    'block size-2.5 -translate-y-px self-center rounded-2xs transition-transform duration-200 ease-out',
                    active && 'scale-110',
                  )}
                  style={{ backgroundColor: segment.color }}
                />
                <span className="text-muted-foreground min-w-0 truncate leading-snug">
                  {t(APPROVAL_LABEL_KEYS[segment.key])}
                </span>
                <span className="num leading-snug font-medium">
                  {stats[segment.key]}
                  <span className="text-muted-foreground ml-1 font-normal">· {percent}%</span>
                </span>
              </button>
            );
          })}
        </div>
      </div>
      <p className="text-muted-foreground text-center text-[11px] leading-snug">
        {t('dashboard.approvals.hint')}
      </p>
    </section>
  );
}

function formatAmount(value: number, locale: string): string {
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency: 'CNY',
    maximumFractionDigits: 2,
  }).format(value);
}

function formatDate(value: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, {
    month: 'short',
    day: 'numeric',
  }).format(new Date(value));
}

export function RecentOrdersPanel({ items }: { items: DashboardRecentOrderDto[] }) {
  const t = useT();
  const { locale } = useLocale();

  return (
    <section className="panel mt-0 min-w-0">
      <PanelHeader title={t('dashboard.recent.title')} />
      {items.length === 0 ? (
        <p className="status-msg py-4 text-center">{t('dashboard.recent.empty')}</p>
      ) : (
        <div className="-mx-1 flex min-h-0 flex-1 flex-col">
          {items.map((order) => {
            const purchase = order.type === 'purchase';
            return (
              <Link
                key={`${order.type}-${order.id}`}
                href={order.href}
                className="group hover:bg-muted/70 focus-visible:bg-muted focus-visible:outline-none flex min-w-0 items-center gap-3 rounded-md px-2 py-2.5 transition-colors"
              >
                <span
                  className={cn(
                    'flex size-8 shrink-0 items-center justify-center rounded-md ring-1 transition-colors',
                    purchase ? 'bg-accent ring-primary/10' : 'bg-muted ring-border/70',
                  )}
                >
                  <ConsoleNavIcon
                    href={purchase ? '/purchase' : '/sales'}
                    active={purchase}
                    className="size-4"
                  />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex min-w-0 items-center gap-2">
                    <span className="text-foreground text-xs font-medium">
                      {t(purchase ? 'dashboard.recent.purchase' : 'dashboard.recent.sales')}
                    </span>
                    <span className="text-muted-foreground mono truncate text-[11px]">
                      {order.number}
                    </span>
                  </span>
                  <span className="text-muted-foreground mt-0.5 block truncate text-[11px]">
                    {order.partnerName || '—'} · {formatDate(order.createdAt, locale)}
                  </span>
                </span>
                <span className="flex shrink-0 flex-col items-end gap-1">
                  <StatusBadge status={order.status} />
                  <span className="num text-muted-foreground text-[11px] font-medium">
                    {formatAmount(order.amount, locale)}
                  </span>
                </span>
              </Link>
            );
          })}
        </div>
      )}
    </section>
  );
}

const TODO_LABEL_KEYS: Record<DashboardTodoDto['key'], MessageKey> = {
  pendingApprovals: 'dashboard.todos.pendingApprovals',
  purchaseSubmitted: 'dashboard.todos.purchaseSubmitted',
  salesConfirmed: 'dashboard.todos.salesConfirmed',
  reorderSuggestions: 'dashboard.todos.reorderSuggestions',
};

export function DashboardTodosPanel({ items }: { items: DashboardTodoDto[] }) {
  const t = useT();
  const visible = items.filter((item) => item.count > 0);

  return (
    <section className="panel mt-0 min-w-0">
      <PanelHeader title={t('dashboard.todos.title')} />
      {visible.length === 0 ? (
        <p className="status-msg py-4 text-center">{t('dashboard.todos.empty')}</p>
      ) : (
        <div className="-mx-1 flex min-h-0 flex-1 flex-col">
          {visible.map((item) => (
            <Link
              key={item.key}
              href={item.href}
              className="group hover:bg-muted/70 focus-visible:bg-muted focus-visible:outline-none flex items-center gap-3 rounded-md px-2 py-3 transition-colors"
            >
              <span className="bg-accent text-primary ring-primary/10 flex size-8 shrink-0 items-center justify-center rounded-md ring-1">
                <ConsoleNavIcon href={item.href} active className="size-4" />
              </span>
              <span className="text-foreground min-w-0 flex-1 truncate text-xs font-medium">
                {t(TODO_LABEL_KEYS[item.key])}
              </span>
              <span className="bg-accent text-accent-foreground num inline-flex min-w-7 items-center justify-center rounded-md px-1.5 py-1 text-xs font-semibold">
                {item.count}
              </span>
            </Link>
          ))}
        </div>
      )}
    </section>
  );
}
