import { Alert, AlertDescription } from '@silky/ui';
import { InlineLoading } from './page-loading';

export function StatusBanner({
  error,
  message,
  loading,
}: {
  error?: string | null;
  message?: string | null;
  loading?: boolean | string | null;
}) {
  return (
    <>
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
      {loading ? <InlineLoading /> : null}
    </>
  );
}
