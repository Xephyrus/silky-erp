'use client';

import Link from 'next/link';
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  cn,
} from '@silky/ui';
import { useT } from '../features/i18n/locale-provider';
import { BrandMark } from './brand-mark';
import { ConsoleNavIcon } from './console-icons';
import { isPathUnder, type ConsoleNavItem } from './console-nav';
import { ChevronDownIcon } from './ui-icons';

const focusRing =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring focus-visible:ring-offset-2 focus-visible:ring-offset-sidebar';

const leafLinkClass = (active: boolean) =>
  cn(
    'group relative flex cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-2.5 text-[15px] leading-none transition-[background-color,color] duration-200 ease-out motion-reduce:transition-none',
    focusRing,
    'before:absolute before:inset-y-2 before:left-0 before:w-0.5 before:origin-center before:scale-y-0 before:rounded-sm before:bg-primary before:transition-transform before:duration-200 before:ease-out motion-reduce:before:transition-none',
    active
      ? 'bg-sidebar-accent text-sidebar-accent-foreground font-medium before:scale-y-100'
      : 'text-sidebar-foreground hover:bg-sidebar-accent/60',
  );

const groupTriggerClass = (active: boolean) =>
  cn(
    'group flex w-full cursor-pointer items-center justify-between rounded-md px-2.5 py-2.5 text-[15px] leading-none transition-[background-color,color] duration-200 ease-out motion-reduce:transition-none',
    focusRing,
    active
      ? 'bg-sidebar-accent/65 text-sidebar-accent-foreground font-medium'
      : 'text-sidebar-foreground hover:bg-sidebar-accent/60',
  );

const childLinkClass = (active: boolean) =>
  cn(
    'flex cursor-pointer items-center rounded-md px-3 py-2 text-[14px] leading-none transition-[background-color,color] duration-200 ease-out motion-reduce:transition-none',
    focusRing,
    active
      ? 'bg-sidebar-accent text-sidebar-accent-foreground font-medium'
      : 'text-sidebar-foreground hover:bg-sidebar-accent/60',
  );

export type ConsoleNavPanelProps = {
  pathname: string;
  navItems: ConsoleNavItem[];
  openGroupHref: string | null;
  onOpenGroupChange: (href: string | null) => void;
  /** Extra classes on the outer column (aside / sheet body). */
  className?: string;
  /** Hide brand block when the sheet header already shows it. */
  showBrand?: boolean;
};

/**
 * Shared console navigation (permission-filtered items + accordion groups).
 * Used by desktop `aside` and mobile Sheet.
 */
export function ConsoleNavPanel({
  pathname,
  navItems,
  openGroupHref,
  onOpenGroupChange,
  className,
  showBrand = true,
}: ConsoleNavPanelProps) {
  const t = useT();

  return (
    <div className={cn('flex min-h-0 flex-1 flex-col gap-4', className)}>
      {showBrand ? (
        <div className="border-sidebar-border/70 flex flex-col gap-1.5 border-b px-1.5 pb-4">
          <BrandMark size={36} wordmark="short" />
          <div className="text-muted-foreground pl-0.5 text-xs">
            {t('shell.opsConsole')}
          </div>
        </div>
      ) : null}
      <nav
        className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto overscroll-contain"
        aria-label={t('shell.opsConsole')}
      >
        {navItems.map((item) => {
          if (item.kind === 'leaf') {
            const active = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={leafLinkClass(active)}
                aria-current={active ? 'page' : undefined}
              >
                <span className="inline-flex size-5 shrink-0 items-center justify-center">
                  <ConsoleNavIcon
                    href={item.href}
                    active={active}
                    className="transition-colors duration-200 ease-out motion-reduce:transition-none"
                  />
                </span>
                <span className="pt-px">{t(item.labelKey)}</span>
              </Link>
            );
          }

          const groupActive = isPathUnder(pathname, item.href);
          const open = openGroupHref === item.href;

          return (
            <Collapsible
              key={item.href}
              open={open}
              onOpenChange={(nextOpen) =>
                onOpenGroupChange(nextOpen ? item.href : null)
              }
            >
              <CollapsibleTrigger className={groupTriggerClass(groupActive)}>
                <span className="flex items-center gap-2.5">
                  <span className="inline-flex size-5 shrink-0 items-center justify-center">
                    <ConsoleNavIcon
                      href={item.href}
                      active={groupActive}
                      className="transition-colors duration-200 ease-out motion-reduce:transition-none"
                    />
                  </span>
                  <span className="pt-px">{t(item.labelKey)}</span>
                </span>
                <ChevronDownIcon
                  className={cn(
                    'size-4 shrink-0 transition-[transform,color] duration-300 ease-out motion-reduce:transition-none',
                    groupActive ? 'text-primary' : 'text-muted-foreground',
                    open && 'rotate-180',
                  )}
                />
              </CollapsibleTrigger>
              <CollapsibleContent className="sidebar-group-panel duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none">
                <div className="border-sidebar-border/80 relative ml-4 flex flex-col gap-0.5 border-l py-1 pl-3">
                  {item.children.map((child) => {
                    const childActive = pathname === child.href;
                    return (
                      <Link
                        key={child.href}
                        href={child.href}
                        className={childLinkClass(childActive)}
                        aria-current={childActive ? 'page' : undefined}
                      >
                        {t(child.labelKey)}
                      </Link>
                    );
                  })}
                </div>
              </CollapsibleContent>
            </Collapsible>
          );
        })}
      </nav>
      <div className="text-muted-foreground border-sidebar-border/60 mt-auto border-t px-1.5 pt-3 text-[11px] leading-snug">
        Silky ERP
      </div>
    </div>
  );
}
