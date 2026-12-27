import { Badge } from '@silky/ui';

const toneByStatus: Record<string, 'default' | 'secondary' | 'outline' | 'destructive'> = {
  DRAFT: 'outline',
  PENDING_APPROVAL: 'secondary',
  PENDING: 'secondary',
  SUBMITTED: 'secondary',
  SENT: 'secondary',
  CONFIRMED: 'secondary',
  COUNTED: 'secondary',
  PARTIAL: 'secondary',
  PARTIALLY_RECEIVED: 'secondary',
  PARTIALLY_SHIPPED: 'secondary',
  PARTIALLY_RETURNED: 'secondary',
  RELEASED: 'secondary',
  IN_PROGRESS: 'secondary',
  ACCEPTED: 'default',
  APPROVED: 'default',
  ISSUED: 'secondary',
  PARTIALLY_PAID: 'secondary',
  PARTIALLY_APPLIED: 'secondary',
  APPLIED: 'default',
  PAID: 'default',
  RECEIVED: 'default',
  SHIPPED: 'default',
  RETURNED: 'default',
  POSTED: 'default',
  COMPLETED: 'default',
  DONE: 'default',
  PASSED: 'default',
  FAILED: 'destructive',
  REJECTED: 'destructive',
  CANCELLED: 'destructive',
  AVAILABLE: 'default',
  CONSUMED: 'outline',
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

export function StatusBadge({
  status,
  label,
}: {
  status: string;
  label?: string;
}) {
  const variant = toneByStatus[status] ?? 'outline';
  return <Badge variant={variant}>{label ?? status}</Badge>;
}
