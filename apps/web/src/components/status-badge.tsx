import { Badge } from '@silky/ui';

const toneByStatus: Record<string, 'default' | 'secondary' | 'outline' | 'destructive'> = {
  DRAFT: 'outline',
  SUBMITTED: 'secondary',
  SENT: 'secondary',
  CONFIRMED: 'secondary',
  COUNTED: 'secondary',
  PARTIAL: 'secondary',
  PARTIALLY_RECEIVED: 'secondary',
  PARTIALLY_SHIPPED: 'secondary',
  PARTIALLY_RETURNED: 'secondary',
  ACCEPTED: 'default',
  ISSUED: 'secondary',
  PARTIALLY_PAID: 'secondary',
  PAID: 'default',
  RECEIVED: 'default',
  SHIPPED: 'default',
  RETURNED: 'default',
  POSTED: 'default',
  REJECTED: 'destructive',
  CANCELLED: 'destructive',
  ACTIVE: 'default',
  INACTIVE: 'outline',
  QUARANTINE: 'secondary',
  EXPIRED: 'destructive',
  CLOSED: 'outline',
  PRESENT: 'default',
  ABSENT: 'destructive',
  HALF_DAY: 'secondary',
  REMOTE: 'secondary',
};

export function StatusBadge({ status }: { status: string }) {
  const variant = toneByStatus[status] ?? 'outline';
  return <Badge variant={variant}>{status}</Badge>;
}
