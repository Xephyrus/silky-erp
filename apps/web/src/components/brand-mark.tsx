import Image from 'next/image';
import { cn } from '@silky/ui';

type BrandMarkProps = {
  className?: string;
  /** Show “Silky” / “Silky ERP” wordmark next to the mark. */
  wordmark?: 'short' | 'full' | false;
  /** Display width in CSS pixels (height follows intrinsic aspect). */
  size?: number;
  priority?: boolean;
};

/** Intrinsic logo aspect from apps/web/public/silky-logo.png */
const LOGO_W = 1912;
const LOGO_H = 1568;

export function BrandMark({
  className,
  wordmark = 'short',
  size = 32,
  priority = false,
}: BrandMarkProps) {
  return (
    <div className={cn('flex items-center gap-2.5', className)}>
      <Image
        src="/silky-logo.png"
        alt="Silky"
        width={LOGO_W}
        height={LOGO_H}
        priority={priority}
        className="shrink-0 object-contain"
        style={{ width: size, height: 'auto' }}
        sizes={`${size}px`}
      />
      {wordmark ? (
        <div className="min-w-0 leading-tight">
          <div
            className="text-foreground truncate font-semibold tracking-tight"
            style={{ fontSize: size >= 40 ? '1.375rem' : '1.05rem' }}
          >
            {wordmark === 'full' ? 'Silky ERP' : 'Silky'}
          </div>
        </div>
      ) : null}
    </div>
  );
}
