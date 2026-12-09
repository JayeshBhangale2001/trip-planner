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

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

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
  const sheetRef = React.useRef<HTMLElement>(null);
  const onCloseRef = React.useRef(onClose);
  onCloseRef.current = onClose;

  React.useEffect(() => {
    if (!open) return;
    const prevFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const el = sheetRef.current;
    if (el) {
      const focusable = Array.from(el.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
      if (focusable.length > 0) focusable[0]!.focus();
      else el.focus();
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (e.key === 'Tab' && sheetRef.current) {
        const nodes = Array.from(
          sheetRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
        ).filter((n) => n.offsetParent !== null || n === document.activeElement);
        if (nodes.length === 0) {
          e.preventDefault();
          sheetRef.current.focus();
          return;
        }
        const first = nodes[0]!;
        const last = nodes[nodes.length - 1]!;
        if (e.shiftKey) {
          if (document.activeElement === first || !sheetRef.current.contains(document.activeElement)) {
            e.preventDefault();
            last.focus();
          }
        } else if (
          document.activeElement === last ||
          !sheetRef.current.contains(document.activeElement)
        ) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('keydown', onKeyDown, true);
      if (prevFocus && prevFocus.isConnected) {
        prevFocus.focus();
      }
    };
  }, [open]);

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
        ref: sheetRef,
        tabIndex: -1,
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
