import type { ButtonHTMLAttributes, PropsWithChildren } from 'react';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'destructive';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
}

const variantClass: Record<ButtonVariant, string> = {
  primary: 'silky-btn silky-btn-primary',
  secondary: 'silky-btn silky-btn-secondary',
  ghost: 'silky-btn silky-btn-ghost',
  destructive: 'silky-btn silky-btn-destructive',
};

export function Button({
  variant = 'primary',
  className,
  children,
  type = 'button',
  ...rest
}: PropsWithChildren<ButtonProps>) {
  const classes = [variantClass[variant], className].filter(Boolean).join(' ');
  return (
    <button type={type} className={classes} {...rest}>
      {children}
    </button>
  );
}
