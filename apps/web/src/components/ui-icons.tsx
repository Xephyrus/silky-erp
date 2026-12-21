import type { ReactNode, SVGProps } from 'react';

type IconProps = SVGProps<SVGSVGElement>;

function IconBase({
  children,
  ...props
}: IconProps & { children: ReactNode }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...props}
    >
      {children}
    </svg>
  );
}

export function OverviewIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <rect
        x="3.5"
        y="3.5"
        width="7"
        height="7"
        rx="1.5"
        fill="currentColor"
        fillOpacity={0.1}
      />
      <rect x="13.5" y="3.5" width="7" height="7" rx="1.5" />
      <rect x="3.5" y="13.5" width="7" height="7" rx="1.5" />
      <path d="M17 13.5v7M13.5 17h7" />
    </IconBase>
  );
}

export function OrganizationIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <rect
        x="9"
        y="3.5"
        width="6"
        height="5"
        rx="1.5"
        fill="currentColor"
        fillOpacity={0.1}
      />
      <rect x="3.5" y="15.5" width="6" height="5" rx="1.5" />
      <rect x="14.5" y="15.5" width="6" height="5" rx="1.5" />
      <path d="M12 8.5V12M6.5 15.5V12h11v3.5" />
    </IconBase>
  );
}

export function ApprovalsIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M7 3.5h7l4 4v11.5H7A1.5 1.5 0 0 1 5.5 17.5V5A1.5 1.5 0 0 1 7 3.5Z" />
      <path d="M14 3.5V8h4" />
      <path d="m8.5 14.3 2.3 2.3 4.7-5" />
    </IconBase>
  );
}

export function HrIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <circle cx="9" cy="8" r="3" fill="currentColor" fillOpacity={0.1} />
      <path d="M3.5 19.5v-1.2a4.8 4.8 0 0 1 4.8-4.8h1.4a4.8 4.8 0 0 1 4.8 4.8v1.2" />
      <circle cx="16.5" cy="9" r="2.3" />
      <path d="M15.5 13.7h.8a4.2 4.2 0 0 1 4.2 4.2v1.6" />
    </IconBase>
  );
}

export function InventoryIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <rect
        x="4"
        y="4.5"
        width="16"
        height="4.5"
        rx="1.2"
        fill="currentColor"
        fillOpacity={0.1}
      />
      <rect x="4" y="11" width="16" height="4.5" rx="1.2" />
      <path d="M4 17.5h16M7 6.75h2M7 13.25h2" />
    </IconBase>
  );
}

export function ManufacturingIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M4 20V9.5l4.5 2.8V9.5l4.5 2.8V9.5l4.5 2.8V6.5h2.5V20" />
      <path d="M4 20h17M8 20v-3.5h3V20" />
    </IconBase>
  );
}

export function PurchaseIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <path
        d="M3.5 6.5h10v10h-10z"
        fill="currentColor"
        fillOpacity={0.1}
      />
      <path d="M13.5 10h3.2l2.8 3v3.5h-6z" />
      <circle cx="7.5" cy="18" r="1.6" />
      <circle cx="17" cy="18" r="1.6" />
      <path d="M3.5 16.5h2.4M15.4 16.5h.1M18.6 16.5h1.4" />
    </IconBase>
  );
}

export function SalesIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M4 5h2.2l2 9.2a1.5 1.5 0 0 0 1.45 1.15h7.8a1.5 1.5 0 0 0 1.45-1.1L20.5 8H6.5" />
      <circle cx="9.5" cy="18.5" r="1.3" />
      <circle cx="16.5" cy="18.5" r="1.3" />
      <path d="M10 11h7" />
    </IconBase>
  );
}

export function FinanceIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M5.5 4.5h10.8A2.2 2.2 0 0 1 18.5 6.7v12.8H7.2a1.7 1.7 0 0 1-1.7-1.7V4.5Z" />
      <path d="M5.5 17.8a1.7 1.7 0 0 1 1.7-1.7h11.3" />
      <path d="M9 9v3.2M12 8v5.2M15 9.5v3" />
    </IconBase>
  );
}

export function ChevronDownIcon(props: IconProps) {
  return (
    <IconBase strokeWidth={1.8} {...props}>
      <path d="m6.5 9.5 5.5 5.5 5.5-5.5" />
    </IconBase>
  );
}

export function SunIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <circle cx="12" cy="12" r="3.6" />
      <path d="M12 3.5v2M12 18.5v2M3.5 12h2M18.5 12h2M6 6l1.4 1.4M16.6 16.6 18 18M18 6l-1.4 1.4M7.4 16.6 6 18" />
    </IconBase>
  );
}

export function MoonIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M20 15.2A8.2 8.2 0 0 1 8.8 4a8.2 8.2 0 1 0 11.2 11.2Z" />
    </IconBase>
  );
}

export function LanguageIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <circle cx="7.3" cy="3.7" r="0.7" fill="currentColor" stroke="none" />
      <path d="M3.5 6.4h7.6M5.2 9.2c1.1 1.7 2.4 3.1 4.4 4.6M9.8 9.2C8.5 11 7.2 12.5 5.2 13.8" />
      <path d="m14 20 3.3-8.5 3.2 8.5M15.2 17.2h4.2" />
    </IconBase>
  );
}

export function LogoutIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M10 4.5H6.5A1.5 1.5 0 0 0 5 6v12a1.5 1.5 0 0 0 1.5 1.5H10" />
      <path d="m14 8 4 4-4 4M18 12H9" />
    </IconBase>
  );
}

export function LockClosedIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <rect x="5" y="10.5" width="14" height="10" rx="2" />
      <path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5M12 14.5v2.2" />
    </IconBase>
  );
}

export function RefreshIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M20 11a8 8 0 1 0-2.4 6.2" />
      <path d="M20 4v7h-7" />
    </IconBase>
  );
}

export function CloseIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="m7 7 10 10M17 7 7 17" />
    </IconBase>
  );
}

export function MenuIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M4.5 7h15M4.5 12h15M4.5 17h15" />
    </IconBase>
  );
}

export function PinIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="m8 4 8 8-1.8 1.8-2.2-.4-2.8 2.8.4 2.2L8 20l-4-4 1.6-1.6 2.2.4L10.6 12 8 9.8 8 4Z" />
      <path d="m5.5 18.5-2 2" />
    </IconBase>
  );
}

export function MoreHorizontalIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <circle cx="5.5" cy="12" r="0.8" fill="currentColor" stroke="none" />
      <circle cx="12" cy="12" r="0.8" fill="currentColor" stroke="none" />
      <circle cx="18.5" cy="12" r="0.8" fill="currentColor" stroke="none" />
    </IconBase>
  );
}
