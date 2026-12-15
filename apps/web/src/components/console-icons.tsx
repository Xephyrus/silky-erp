'use client';

import type { ComponentType, ReactNode, SVGProps } from 'react';
import {
  ArrowRightOnRectangleIcon,
  BanknotesIcon,
  BuildingOffice2Icon,
  ClipboardDocumentCheckIcon,
  CubeIcon,
  HomeIcon,
  LockClosedIcon,
  ShoppingCartIcon,
  TruckIcon,
  UsersIcon,
  WrenchScrewdriverIcon,
} from '@heroicons/react/24/outline';
import { cn } from '@silky/ui';

export type HeroIcon = ComponentType<SVGProps<SVGSVGElement>>;

const ROUTE_ICONS: Record<string, HeroIcon> = {
  '/': HomeIcon,
  '/organization': BuildingOffice2Icon,
  '/approvals': ClipboardDocumentCheckIcon,
  '/hr': UsersIcon,
  '/inventory': CubeIcon,
  '/manufacturing': WrenchScrewdriverIcon,
  '/purchase': TruckIcon,
  '/sales': ShoppingCartIcon,
  '/finance': BanknotesIcon,
};

export function iconForRoute(href: string): HeroIcon {
  return ROUTE_ICONS[href] ?? CubeIcon;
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
      aria-hidden
      className={cn(
        'block size-5 shrink-0 stroke-[1.5]',
        active ? 'text-primary' : 'text-muted-foreground',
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
    <Icon
      aria-hidden
      className={cn('text-primary size-5 shrink-0', className)}
    />
  );
}

export function LogoutIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <ArrowRightOnRectangleIcon
      aria-hidden
      {...props}
      className={cn('size-4 shrink-0', props.className)}
    />
  );
}

export function LoginLockIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <LockClosedIcon
      aria-hidden
      {...props}
      className={cn('text-muted-foreground size-4 shrink-0', props.className)}
    />
  );
}

/** Page header title row with module icon. */
export function PageHeaderHeading({
  href,
  children,
}: {
  href: string;
  children: ReactNode;
}) {
  return (
    <div className="flex items-center gap-2">
      <PageTitleIcon href={href} />
      <h1>{children}</h1>
    </div>
  );
}

export {
  BanknotesIcon,
  BuildingOffice2Icon,
  ClipboardDocumentCheckIcon,
  CubeIcon,
  HomeIcon,
  ShoppingCartIcon,
  TruckIcon,
  UsersIcon,
  WrenchScrewdriverIcon,
};
