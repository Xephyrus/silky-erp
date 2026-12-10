'use client';

import { Skeleton, Spinner, cn } from '@silky/ui';
import { useT } from '../features/i18n/locale-provider';

export function PageLoading({
  className,
  label,
}: {
  className?: string;
  /** Visually hidden for screen readers; not shown as plain text. */
  label?: string;
}) {
  const t = useT();
  const resolved = label ?? t('common.loading');
  return (
    <div
      className={cn(
        'text-muted-foreground flex min-h-[40vh] flex-col items-center justify-center gap-3 p-8',
        className,
      )}
      role="status"
      aria-live="polite"
      aria-busy="true"
    >
      <Spinner className="text-primary size-8" />
      <span className="sr-only">{resolved}</span>
    </div>
  );
}

export function InlineLoading({ className }: { className?: string }) {
  const t = useT();
  return (
    <div
      className={cn(
        'text-muted-foreground flex min-h-48 items-center justify-center gap-2 py-8',
        className,
      )}
      role="status"
      aria-live="polite"
      aria-busy="true"
    >
      <Spinner className="text-primary size-5" />
      <span className="sr-only">{t('common.loading')}</span>
    </div>
  );
}

/** Table-shaped pulse block — keeps list panels from collapsing while fetching. */
export function TableSkeleton({
  rows = 6,
  className,
}: {
  rows?: number;
  className?: string;
}) {
  const t = useT();
  return (
    <div
      className={cn('flex min-h-48 flex-col gap-2 py-1', className)}
      role="status"
      aria-live="polite"
      aria-busy="true"
    >
      <Skeleton className="h-9 w-full" />
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton
          key={i}
          className="h-10 w-full"
          style={{ opacity: 1 - i * 0.08 }}
        />
      ))}
      <span className="sr-only">{t('common.loading')}</span>
    </div>
  );
}

/** Card grid pulse — dashboard / aging summary buckets. */
export function CardsSkeleton({
  count = 4,
  className,
}: {
  count?: number;
  className?: string;
}) {
  const t = useT();
  return (
    <div
      className={cn(
        'grid min-h-36 gap-3 sm:grid-cols-2 xl:grid-cols-4',
        className,
      )}
      role="status"
      aria-live="polite"
      aria-busy="true"
    >
      {Array.from({ length: count }, (_, i) => (
        <div
          key={i}
          className="bg-card ring-foreground/8 flex flex-col gap-2.5 rounded-xl px-4 py-3 ring-1"
        >
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-3 w-full" />
          <Skeleton className="h-3 w-3/4" />
        </div>
      ))}
      <span className="sr-only">{t('common.loading')}</span>
    </div>
  );
}

/** Two panel skeletons — first paint for heavy console pages. */
export function PageContentLoading({ className }: { className?: string }) {
  return (
    <div
      className={cn('grid min-h-[55vh] gap-4', className)}
      role="status"
      aria-live="polite"
      aria-busy="true"
    >
      <div className="panel">
        <Skeleton className="h-5 w-28" />
        <TableSkeleton rows={5} />
      </div>
      <div className="panel">
        <Skeleton className="h-5 w-36" />
        <TableSkeleton rows={4} />
      </div>
    </div>
  );
}
