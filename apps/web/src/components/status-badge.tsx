import { Badge } from '@silky/ui';

const toneByStatus: Record<string, 'default' | 'secondary' | 'outline' | 'destructive'> = {
  DRAFT: 'outline',
  SUBMITTED: 'secondary',
  CONFIRMED: 'secondary',
  PARTIAL: 'secondary',
  PARTIALLY_RECEIVED: 'secondary',
  PARTIALLY_SHIPPED: 'secondary',
  RECEIVED: 'default',
  SHIPPED: 'default',
  CANCELLED: 'destructive',
  ACTIVE: 'default',
  INACTIVE: 'outline',
};

export function StatusBadge({ status }: { status: string }) {
  const variant = toneByStatus[status] ?? 'outline';
  return <Badge variant={variant}>{status}</Badge>;
}
