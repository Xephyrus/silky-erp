import { Spinner, cn } from '@silky/ui';

export function PageLoading({
  className,
  label = '加载中',
}: {
  className?: string;
  /** Visually hidden for screen readers; not shown as plain text. */
  label?: string;
}) {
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
      <span className="sr-only">{label}</span>
    </div>
  );
}

export function InlineLoading({ className }: { className?: string }) {
  return (
    <div
      className={cn('text-muted-foreground flex items-center justify-center gap-2 py-6', className)}
      role="status"
      aria-live="polite"
      aria-busy="true"
    >
      <Spinner className="text-primary size-5" />
      <span className="sr-only">加载中</span>
    </div>
  );
}
