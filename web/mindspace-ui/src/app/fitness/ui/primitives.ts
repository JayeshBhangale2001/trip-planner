import * as React from 'react';

const h = React.createElement;

export function Card({
  className = '',
  children,
  ...rest
}: React.HTMLAttributes<HTMLElement> & {
  children?: React.ReactNode;
  'data-testid'?: string;
}) {
  return h('section', { ...rest, className: `fp-card ${className}`.trim() }, children);
}

export function Button({
  variant = 'outline',
  size = 'md',
  className = '',
  children,
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'outline' | 'ghost' | 'icon';
  size?: 'md' | 'sm';
  children?: React.ReactNode;
}) {
  const cls = [
    'fp-btn',
    variant === 'primary'
      ? 'fp-btn-primary'
      : variant === 'ghost'
        ? 'fp-btn-ghost'
        : variant === 'icon'
          ? 'fp-btn-icon'
          : 'fp-btn-outline',
    size === 'sm' ? 'fp-btn-sm' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');
  return h('button', { type: 'button', ...rest, className: cls }, children);
}

export function Badge({
  tone = 'neutral',
  className = '',
  children,
}: {
  tone?: 'neutral' | 'warn' | 'info';
  className?: string;
  children?: React.ReactNode;
}) {
  const cls = [
    'fp-badge',
    tone === 'warn' ? 'fp-badge-warn' : tone === 'info' ? 'fp-badge-info' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');
  return h('span', { className: cls }, children);
}

export function Progress({
  value,
  max,
  color = 'var(--fp-primary)',
  label,
}: {
  value: number;
  max: number;
  color?: string;
  label: string;
}) {
  const pct = max > 0 ? Math.min(100, Math.max(0, (value / max) * 100)) : 0;
  return h(
    'div',
    {
      className: 'fp-progress-track',
      role: 'progressbar',
      'aria-label': label,
      'aria-valuemin': 0,
      'aria-valuemax': max || 100,
      'aria-valuenow': Math.round(value),
    },
    h('div', {
      className: 'fp-progress-fill',
      style: { width: `${pct}%`, background: color },
    }),
  );
}

export function Input({
  className = '',
  ...rest
}: React.InputHTMLAttributes<HTMLInputElement>) {
  return h('input', { ...rest, className: `fp-input ${className}`.trim() });
}

export function Select({
  className = '',
  children,
  ...rest
}: React.SelectHTMLAttributes<HTMLSelectElement> & { children?: React.ReactNode }) {
  return h('select', { ...rest, className: `fp-select ${className}`.trim() }, children);
}

export function Label({
  children,
  ...rest
}: React.LabelHTMLAttributes<HTMLLabelElement> & { children?: React.ReactNode }) {
  return h('label', { ...rest, className: `fp-label ${rest.className ?? ''}`.trim() }, children);
}

export function Separator() {
  return h('div', { className: 'fp-separator', role: 'separator' });
}

export function Switch({
  checked,
  onCheckedChange,
  label,
}: {
  checked: boolean;
  onCheckedChange: (next: boolean) => void;
  label: string;
}) {
  return h(
    'button',
    {
      type: 'button',
      role: 'switch',
      'aria-checked': checked,
      'aria-label': label,
      className: 'fp-switch',
      onClick: () => onCheckedChange(!checked),
    },
    h('span', { className: 'fp-switch-thumb' }),
  );
}

export function Sheet({
  open,
  onClose,
  title,
  children,
  testId,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children?: React.ReactNode;
  testId?: string;
}) {
  if (!open) return null;
  return h(
    'div',
    {
      className: 'fp-backdrop',
      onClick: onClose,
    },
    h(
      'section',
      {
        className: 'fp-sheet',
        role: 'dialog',
        'aria-modal': true,
        'aria-label': title,
        'data-testid': testId,
        onClick: (e: React.MouseEvent) => e.stopPropagation(),
      },
      h('div', { className: 'fp-sheet-handle' }),
      h(
        'div',
        { className: 'fp-sheet-head' },
        h('h2', null, title),
        h(Button, { variant: 'ghost', size: 'sm', onClick: onClose, 'aria-label': 'Close' }, 'Done'),
      ),
      children,
    ),
  );
}

export function Tabs<T extends string>({
  value,
  onChange,
  options,
}: {
  value: T;
  onChange: (value: T) => void;
  options: { value: T; label: string }[];
}) {
  return h(
    'div',
    { className: 'fp-seg-tabs', role: 'tablist' },
    ...options.map((opt) =>
      h(
        'button',
        {
          key: opt.value,
          type: 'button',
          role: 'tab',
          'aria-selected': value === opt.value,
          className: 'fp-seg-tab',
          onClick: () => onChange(opt.value),
        },
        opt.label,
      ),
    ),
  );
}
