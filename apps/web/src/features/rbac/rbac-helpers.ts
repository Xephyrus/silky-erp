import type { PermissionDto } from '@silky/contracts';

export const PROTECTED_ROLE_CODES = new Set(['admin', 'viewer']);

export const PERMISSION_ACTION_ORDER: Record<string, number> = {
  create: 0,
  read: 1,
  update: 2,
  delete: 3,
  manage: 4,
};

export const PERMISSION_GROUP_ORDER = [
  'org',
  'inventory',
  'purchase',
  'sales',
  'finance',
  'hr',
  'manufacturing',
  'approval',
  'other',
] as const;

export type PermissionGroupKey = (typeof PERMISSION_GROUP_ORDER)[number];

export const PERMISSION_RESOURCE_GROUP: Record<string, PermissionGroupKey> = {
  organization: 'org',
  user: 'org',
  role: 'org',
  item: 'inventory',
  warehouse: 'inventory',
  stock: 'inventory',
  stocktake: 'inventory',
  stock_transfer: 'inventory',
  vendor: 'purchase',
  purchase_order: 'purchase',
  purchase_rfq: 'purchase',
  purchase_return: 'purchase',
  purchase_invoice: 'purchase',
  purchase_debit_note: 'purchase',
  customer: 'sales',
  sales_order: 'sales',
  sales_quote: 'sales',
  sales_return: 'sales',
  sales_invoice: 'sales',
  sales_credit_note: 'sales',
  gl_account: 'finance',
  gl_journal: 'finance',
  tax_rate: 'finance',
  accounting_period: 'finance',
  bank_account: 'finance',
  bank_statement: 'finance',
  employee: 'hr',
  attendance_record: 'hr',
  leave_request: 'hr',
  leave_policy: 'hr',
  leave_balance: 'hr',
  overtime_request: 'hr',
  payroll_run: 'hr',
  bom: 'manufacturing',
  work_order: 'manufacturing',
  work_center: 'manufacturing',
  routing: 'manufacturing',
  approval_request: 'approval',
};

export const PERMISSION_ACTION_COLUMNS = [
  'create',
  'read',
  'update',
  'delete',
  'manage',
] as const;

export type PermissionResourceEntry = [string, PermissionDto[]];
export type PermissionGroupEntry = readonly [
  PermissionGroupKey,
  PermissionResourceEntry[],
];

export function permissionGroupFor(resource: string): PermissionGroupKey {
  return PERMISSION_RESOURCE_GROUP[resource] ?? 'other';
}

export function toggleId(set: Set<string>, id: string, on: boolean): Set<string> {
  const next = new Set(set);
  if (on) next.add(id);
  else next.delete(id);
  return next;
}

export function setGroupPermissions(
  selected: Set<string>,
  resources: PermissionResourceEntry[],
  enabled: boolean,
): Set<string> {
  const next = new Set(selected);
  for (const [, list] of resources) {
    for (const p of list) {
      if (enabled) next.add(p.id);
      else next.delete(p.id);
    }
  }
  return next;
}

export function groupPermissionsByResource(
  permissions: PermissionDto[],
): PermissionResourceEntry[] {
  const map = new Map<string, PermissionDto[]>();
  for (const p of permissions) {
    const list = map.get(p.resource) ?? [];
    list.push(p);
    map.set(p.resource, list);
  }
  for (const list of map.values()) {
    list.sort(
      (a, b) =>
        (PERMISSION_ACTION_ORDER[a.action] ?? 99) -
        (PERMISSION_ACTION_ORDER[b.action] ?? 99),
    );
  }
  return [...map.entries()].sort(([a], [b]) => a.localeCompare(b));
}

export function buildPermissionGroups(
  permissionsByResource: PermissionResourceEntry[],
): PermissionGroupEntry[] {
  const buckets = new Map<PermissionGroupKey, PermissionResourceEntry[]>();
  for (const entry of permissionsByResource) {
    const group = permissionGroupFor(entry[0]);
    const list = buckets.get(group) ?? [];
    list.push(entry);
    buckets.set(group, list);
  }
  return PERMISSION_GROUP_ORDER.filter((g) => (buckets.get(g)?.length ?? 0) > 0).map(
    (group) => [group, buckets.get(group) ?? []] as const,
  );
}

type Translate = (key: string, params?: Record<string, string | number>) => string;

export function permissionResourceLabel(t: Translate, resource: string): string {
  const key = `rbac.permission.resource.${resource}`;
  const label = t(key);
  if (label === key) {
    return resource.replace(/_/g, ' ');
  }
  return label;
}

export function permissionActionLabel(t: Translate, action: string): string {
  const key = `rbac.permission.action.${action}`;
  const label = t(key);
  if (label === key) return action;
  return label;
}
