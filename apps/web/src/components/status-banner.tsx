import { Alert, AlertDescription } from '@silky/ui';

export function StatusBanner({
  error,
  message,
  loading,
}: {
  error?: string | null;
  message?: string | null;
  /** When set, shows a thin indeterminate bar (no height jump from spinners). */
  loading?: boolean | string | null;
}) {
  const busy = Boolean(loading);

  return (
    <>
      <div className="h-0.5 w-full">
        {busy ? (
          <div
            className="bg-muted relative h-full w-full overflow-hidden rounded-full"
            role="status"
            aria-live="polite"
            aria-busy="true"
          >
            <div className="bg-primary absolute inset-y-0 w-1/3 animate-[silky-indeterminate_1.1s_ease-in-out_infinite] rounded-full" />
            <span className="sr-only">
              {typeof loading === 'string' ? loading : '加载中'}
            </span>
          </div>
        ) : null}
      </div>
      {error ? (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}
      {message ? (
        <Alert>
          <AlertDescription>{message}</AlertDescription>
        </Alert>
      ) : null}
    </>
  );
}
