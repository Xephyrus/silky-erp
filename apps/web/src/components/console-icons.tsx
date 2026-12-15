'use client';

import type { ComponentType, ReactNode, SVGProps } from 'react';
import { cn } from '@silky/ui';
import {
  ApprovalsIcon,
  FinanceIcon,
  HrIcon,
  InventoryIcon,
  LockClosedIcon as LockGlyph,
  LogoutIcon as LogoutGlyph,
  ManufacturingIcon,
  OrganizationIcon,
  OverviewIcon,
  PurchaseIcon,
  SalesIcon,
} from './ui-icons';

export type HeroIcon = ComponentType<SVGProps<SVGSVGElement>>;

const ROUTE_ICONS: Record<string, HeroIcon> = {
  '/': OverviewIcon,
  '/organization': OrganizationIcon,
  '/approvals': ApprovalsIcon,
  '/hr': HrIcon,
  '/inventory': InventoryIcon,
  '/manufacturing': ManufacturingIcon,
  '/purchase': PurchaseIcon,
  '/sales': SalesIcon,
  '/finance': FinanceIcon,
};

export function iconForRoute(href: string): HeroIcon {
  if (ROUTE_ICONS[href]) return ROUTE_ICONS[href];
  const match = Object.keys(ROUTE_ICONS)
    .filter((key) => key !== '/' && (href === key || href.startsWith(`${key}/`)))
    .sort((a, b) => b.length - a.length)[0];
  return match ? ROUTE_ICONS[match] : InventoryIcon;
}

export function ConsoleNavIcon({
  href,
  active,
  className,
}: {
  href: string;
  active?: boolean;
  className?: string;
}) {
  const Icon = iconForRoute(href);
  return (
    <Icon
      className={cn(
        'block size-5 shrink-0',
        active ? 'text-sidebar-primary' : 'text-sidebar-foreground/70',
        className,
      )}
    />
  );
}

export function PageTitleIcon({
  href,
  className,
}: {
  href: string;
  className?: string;
}) {
  const Icon = iconForRoute(href);
  return (
    <Icon className={cn('text-primary size-5 shrink-0', className)} />
  );
}

export function LogoutIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <LogoutGlyph
      {...props}
      className={cn('size-4 shrink-0', props.className)}
    />
  );
}

export function LoginLockIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <LockGlyph
      {...props}
      className={cn('text-muted-foreground size-4 shrink-0', props.className)}
    />
  );
}

/** Page header title row with a restrained module icon tile. */
export function PageHeaderHeading({
  href,
  children,
}: {
  href: string;
  children: ReactNode;
}) {
  return (
    <div className="flex items-center gap-3">
      <span className="bg-accent ring-primary/10 flex size-10 shrink-0 items-center justify-center rounded-md ring-1">
        <PageTitleIcon href={href} />
      </span>
      <h1>{children}</h1>
    </div>
  );
}
