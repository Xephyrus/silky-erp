'use client';

import type { ComponentProps } from 'react';
import { Button as ShadcnButton } from './components/button';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'destructive';

const variantMap = {
  primary: 'default',
  secondary: 'outline',
  ghost: 'ghost',
  destructive: 'destructive',
} as const;

export interface ButtonProps extends Omit<ComponentProps<typeof ShadcnButton>, 'variant'> {
  variant?: ButtonVariant;
}

/** Compatibility Button: maps Silky variants onto shadcn Button. */
export function Button({ variant = 'primary', ...rest }: ButtonProps) {
  return <ShadcnButton variant={variantMap[variant]} {...rest} />;
}
