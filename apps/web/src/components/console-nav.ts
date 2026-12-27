import type { MessageKey } from '@silky/i18n';
import { hasAnyPermission } from '../lib/permissions';

export type ConsoleNavLeaf = {
  kind: 'leaf';
  href: string;
  labelKey: MessageKey;
  /**
   * Any-of read codes that unlock this page. Empty / omitted = any
   * authenticated user (e.g. overview). `resource:manage` covers actions.
   */
  anyOf?: readonly string[];
};

export type ConsoleNavChild = {
  href: string;
  labelKey: MessageKey;
  anyOf?: readonly string[];
};

export type ConsoleNavGroup = {
  kind: 'group';
  /** Prefix used for icon + auto-open (e.g. `/inventory`). */
  href: string;
  labelKey: MessageKey;
  children: ConsoleNavChild[];
};

export type ConsoleNavItem = ConsoleNavLeaf | ConsoleNavGroup;

export const CONSOLE_NAV: ConsoleNavItem[] = [
  { kind: 'leaf', href: '/', labelKey: 'shell.nav.overview' },
  {
    kind: 'leaf',
    href: '/organization',
    labelKey: 'shell.nav.organization',
    anyOf: ['organization:read', 'user:read', 'role:read'],
  },
  {
    kind: 'leaf',
    href: '/approvals',
    labelKey: 'shell.nav.approvals',
    anyOf: ['approval_request:read'],
  },
  {
    kind: 'group',
    href: '/hr',
    labelKey: 'shell.nav.hr',
    children: [
      {
        href: '/hr/employees',
        labelKey: 'hr.tab.employees',
        anyOf: ['employee:read'],
      },
      {
        href: '/hr/attendance',
        labelKey: 'hr.tab.attendance',
        anyOf: ['attendance_record:read'],
      },
      {
        href: '/hr/shifts',
        labelKey: 'hr.tab.shifts',
        anyOf: ['attendance_record:read'],
      },
      {
        href: '/hr/leave',
        labelKey: 'hr.tab.leave',
        anyOf: [
          'leave_request:read',
          'overtime_request:read',
          'leave_policy:read',
          'leave_balance:read',
        ],
      },
      {
        href: '/hr/payroll',
        labelKey: 'hr.tab.payroll',
        anyOf: ['payroll_run:read'],
      },
    ],
  },
  {
    kind: 'group',
    href: '/inventory',
    labelKey: 'shell.nav.inventory',
    children: [
      {
        href: '/inventory/masters',
        labelKey: 'inventory.tab.masters',
        anyOf: ['item:read', 'warehouse:read'],
      },
      {
        href: '/inventory/stock',
        labelKey: 'inventory.tab.stock',
        anyOf: ['stock:read'],
      },
      {
        href: '/inventory/quality',
        labelKey: 'inventory.tab.quality',
        anyOf: ['quality_inspection:read'],
      },
      {
        href: '/inventory/serial',
        labelKey: 'inventory.tab.serial',
        anyOf: ['serial_number:read'],
      },
      {
        href: '/inventory/stocktake',
        labelKey: 'inventory.tab.stocktake',
        anyOf: ['stocktake:read'],
      },
      {
        href: '/inventory/adjust',
        labelKey: 'inventory.tab.adjust',
        anyOf: ['stock:read'],
      },
      {
        href: '/inventory/transfer',
        labelKey: 'inventory.tab.transfer',
        anyOf: ['stock_transfer:read'],
      },
    ],
  },
  {
    kind: 'group',
    href: '/manufacturing',
    labelKey: 'shell.nav.manufacturing',
    children: [
      {
        href: '/manufacturing/bom',
        labelKey: 'manufacturing.tab.bom',
        anyOf: ['bom:read'],
      },
      {
        href: '/manufacturing/resources',
        labelKey: 'manufacturing.tab.resources',
        anyOf: ['work_center:read'],
      },
      {
        href: '/manufacturing/routing',
        labelKey: 'manufacturing.tab.routing',
        anyOf: ['routing:read'],
      },
      {
        href: '/manufacturing/mrp',
        labelKey: 'manufacturing.tab.mrp',
        anyOf: ['bom:read'],
      },
      {
        href: '/manufacturing/work-orders',
        labelKey: 'manufacturing.tab.workOrders',
        anyOf: ['work_order:read'],
      },
      {
        href: '/manufacturing/subcontract',
        labelKey: 'manufacturing.tab.subcontract',
        anyOf: ['subcontract_order:read'],
      },
    ],
  },
  {
    kind: 'group',
    href: '/purchase',
    labelKey: 'shell.nav.purchase',
    children: [
      {
        href: '/purchase/vendors',
        labelKey: 'purchase.tab.vendors',
        anyOf: ['vendor:read'],
      },
      {
        href: '/purchase/rfq',
        labelKey: 'purchase.tab.rfq',
        anyOf: ['purchase_rfq:read'],
      },
      {
        href: '/purchase/orders',
        labelKey: 'purchase.tab.orders',
        anyOf: ['purchase_order:read'],
      },
      {
        href: '/purchase/billing',
        labelKey: 'purchase.tab.billing',
        anyOf: ['purchase_invoice:read', 'purchase_debit_note:read'],
      },
      {
        href: '/purchase/returns',
        labelKey: 'purchase.tab.returns',
        anyOf: ['purchase_return:read'],
      },
    ],
  },
  {
    kind: 'group',
    href: '/sales',
    labelKey: 'shell.nav.sales',
    children: [
      {
        href: '/sales/masters',
        labelKey: 'sales.tab.masters',
        anyOf: ['customer:read'],
      },
      {
        href: '/sales/orders',
        labelKey: 'sales.tab.orders',
        anyOf: ['sales_order:read'],
      },
      {
        href: '/sales/quotes',
        labelKey: 'sales.tab.quotes',
        anyOf: ['sales_quote:read'],
      },
      {
        href: '/sales/billing',
        labelKey: 'sales.tab.billing',
        anyOf: ['sales_invoice:read', 'sales_credit_note:read'],
      },
      {
        href: '/sales/returns',
        labelKey: 'sales.tab.returns',
        anyOf: ['sales_return:read'],
      },
    ],
  },
  {
    kind: 'group',
    href: '/finance',
    labelKey: 'shell.nav.finance',
    children: [
      {
        href: '/finance/aging',
        labelKey: 'finance.tab.aging',
        anyOf: ['sales_invoice:read', 'purchase_invoice:read'],
      },
      {
        href: '/finance/advances',
        labelKey: 'finance.tab.advances',
        anyOf: ['customer_advance:read', 'vendor_advance:read'],
      },
      {
        href: '/finance/masters',
        labelKey: 'finance.tab.masters',
        anyOf: ['tax_rate:read', 'gl_account:read'],
      },
      {
        href: '/finance/periods',
        labelKey: 'finance.tab.periods',
        anyOf: ['accounting_period:read'],
      },
      {
        href: '/finance/cash-flow',
        labelKey: 'finance.tab.cashFlow',
        anyOf: ['gl_journal:read'],
      },
      {
        href: '/finance/bank',
        labelKey: 'finance.tab.bank',
        anyOf: ['bank_account:read', 'bank_statement:read'],
      },
      {
        href: '/finance/gl',
        labelKey: 'finance.tab.gl',
        anyOf: ['gl_journal:read'],
      },
    ],
  },
];

export function isPathUnder(pathname: string, href: string): boolean {
  if (href === '/') return pathname === '/';
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function defaultChildHref(item: ConsoleNavGroup): string {
  return item.children[0]?.href ?? item.href;
}

/** Tab title metadata for a console route (exact child, leaf, or module group). */
export function consoleRouteMeta(
  pathname: string,
  items: readonly ConsoleNavItem[] = CONSOLE_NAV,
): { href: string; labelKey: MessageKey } | null {
  for (const item of items) {
    if (item.kind === 'leaf') {
      if (item.href === pathname) {
        return { href: item.href, labelKey: item.labelKey };
      }
      continue;
    }
    if (item.href === pathname) {
      return { href: item.href, labelKey: item.labelKey };
    }
    const child = item.children.find((row) => row.href === pathname);
    if (child) return { href: child.href, labelKey: child.labelKey };
  }
  return null;
}

function entryAllowed(
  anyOf: readonly string[] | undefined,
  permissions: readonly string[] | null | undefined,
): boolean {
  if (!anyOf || anyOf.length === 0) return true;
  return hasAnyPermission(permissions, anyOf);
}

/** Sidebar nav filtered by the current user's permission codes. */
export function filterConsoleNav(
  permissions: readonly string[] | null | undefined,
  items: readonly ConsoleNavItem[] = CONSOLE_NAV,
): ConsoleNavItem[] {
  const out: ConsoleNavItem[] = [];
  for (const item of items) {
    if (item.kind === 'leaf') {
      if (entryAllowed(item.anyOf, permissions)) out.push(item);
      continue;
    }
    const children = item.children.filter((child) =>
      entryAllowed(child.anyOf, permissions),
    );
    if (children.length > 0) {
      out.push({ ...item, children });
    }
  }
  return out;
}

type NavRequirement = {
  href: string;
  anyOf?: readonly string[];
  groupHref?: string;
};

function collectRequirements(
  items: readonly ConsoleNavItem[] = CONSOLE_NAV,
): NavRequirement[] {
  const rows: NavRequirement[] = [];
  for (const item of items) {
    if (item.kind === 'leaf') {
      rows.push({ href: item.href, anyOf: item.anyOf });
      continue;
    }
    for (const child of item.children) {
      rows.push({
        href: child.href,
        anyOf: child.anyOf,
        groupHref: item.href,
      });
    }
  }
  return rows;
}

const NAV_REQUIREMENTS = collectRequirements();

/** Longest matching console route for `pathname` (exact or under). */
export function matchConsoleRoute(
  pathname: string,
): NavRequirement | null {
  let best: NavRequirement | null = null;
  for (const row of NAV_REQUIREMENTS) {
    if (row.href === '/') {
      if (pathname === '/') best = row;
      continue;
    }
    if (pathname === row.href || pathname.startsWith(`${row.href}/`)) {
      if (!best || row.href.length > best.href.length) best = row;
    }
  }
  return best;
}

export function canAccessPath(
  pathname: string,
  permissions: readonly string[] | null | undefined,
): boolean {
  const match = matchConsoleRoute(pathname);
  if (match) return entryAllowed(match.anyOf, permissions);

  // Module index (`/hr`, `/inventory`, …): allow if any child is allowed.
  const groupChild = firstAllowedChildHref(pathname, permissions);
  if (groupChild) return true;

  const isKnownGroup = CONSOLE_NAV.some(
    (item) => item.kind === 'group' && item.href === pathname,
  );
  if (isKnownGroup) return false;

  // Unknown console path: do not block (API still enforces).
  return true;
}

/** First allowed child under a module group (e.g. `/hr`). */
export function firstAllowedChildHref(
  groupHref: string,
  permissions: readonly string[] | null | undefined,
): string | null {
  const group = CONSOLE_NAV.find(
    (item): item is ConsoleNavGroup =>
      item.kind === 'group' && item.href === groupHref,
  );
  if (!group) return null;
  const child = group.children.find((c) => entryAllowed(c.anyOf, permissions));
  return child?.href ?? null;
}

/** Fallback destination when the current path is forbidden. */
export function fallbackAllowedHref(
  pathname: string,
  permissions: readonly string[] | null | undefined,
): string {
  const match = matchConsoleRoute(pathname);
  if (match?.groupHref) {
    const sibling = firstAllowedChildHref(match.groupHref, permissions);
    if (sibling) return sibling;
  }
  const filtered = filterConsoleNav(permissions);
  for (const item of filtered) {
    if (item.kind === 'leaf') return item.href;
    if (item.children[0]) return item.children[0].href;
  }
  return '/';
}
