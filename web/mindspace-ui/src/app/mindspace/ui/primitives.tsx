/* Source-owned components adapted from shadcn/ui (MIT). See docs/third-party/SHADCN.md. */
import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from './utils';

export const buttonVariants = cva('ms-button', {
  variants: {
    variant: {
      default: 'ms-button-default',
      secondary: 'ms-button-secondary',
      outline: 'ms-button-outline',
      ghost: 'ms-button-ghost',
      destructive: 'ms-button-destructive',
      link: 'ms-button-link',
    },
    size: { default: '', sm: 'ms-button-sm', lg: 'ms-button-lg', icon: 'ms-button-icon' },
  },
  defaultVariants: { variant: 'default', size: 'default' },
});
export function Button({
  className,
  variant,
  size,
  asChild = false,
  type,
  ...props
}: React.ComponentProps<'button'> & VariantProps<typeof buttonVariants> & { asChild?: boolean }) {
  const Comp = asChild ? Slot : 'button';
  return (
    <Comp
      data-slot="button"
      type={asChild ? type : (type ?? 'button')}
      className={cn(buttonVariants({ variant, size }), className)}
      {...props}
    />
  );
}
export function Card({ className, ...props }: React.ComponentProps<'div'>) {
  return <div data-slot="card" className={cn('ms-card', className)} {...props} />;
}
export function CardHeader({ className, ...props }: React.ComponentProps<'div'>) {
  return <div data-slot="card-header" className={cn('ms-card-header', className)} {...props} />;
}
export function CardTitle({ className, ...props }: React.ComponentProps<'h3'>) {
  return <h3 data-slot="card-title" className={cn('ms-card-title', className)} {...props} />;
}
export function CardDescription({ className, ...props }: React.ComponentProps<'p'>) {
  return <p data-slot="card-description" className={cn('ms-muted', className)} {...props} />;
}
export function CardContent({ className, ...props }: React.ComponentProps<'div'>) {
  return <div data-slot="card-content" className={cn('ms-card-content', className)} {...props} />;
}
export function Input({ className, type = 'text', ...props }: React.ComponentProps<'input'>) {
  return <input data-slot="input" type={type} className={cn('ms-input', className)} {...props} />;
}
export function Textarea({ className, ...props }: React.ComponentProps<'textarea'>) {
  return (
    <textarea data-slot="textarea" className={cn('ms-input ms-textarea', className)} {...props} />
  );
}
export function Label({ className, ...props }: React.ComponentProps<'label'>) {
  return <label data-slot="label" className={cn('ms-label', className)} {...props} />;
}
export function Badge({
  className,
  tone = 'neutral',
  ...props
}: React.ComponentProps<'span'> & { tone?: 'neutral' | 'good' | 'warn' | 'bad' }) {
  return (
    <span data-slot="badge" data-tone={tone} className={cn('ms-badge', className)} {...props} />
  );
}
export function Skeleton({ className, ...props }: React.ComponentProps<'div'>) {
  return <div aria-hidden="true" className={cn('ms-skeleton', className)} {...props} />;
}
export function Alert({ className, ...props }: React.ComponentProps<'div'>) {
  return <div role="alert" className={cn('ms-alert', className)} {...props} />;
}
export function Separator({ className, ...props }: React.ComponentProps<'hr'>) {
  return <hr className={cn('ms-separator', className)} {...props} />;
}
