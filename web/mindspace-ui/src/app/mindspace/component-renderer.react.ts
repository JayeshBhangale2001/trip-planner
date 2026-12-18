import { Surface } from './ui/surface';
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  Alert,
  Skeleton,
  Badge,
  Button,
  Separator,
} from './ui/primitives';
import * as React from 'react';
import {
  parseComponentTemplate,
  templateValue,
  componentUrl,
  type TemplateNode,
} from './lib/component-template';
import type { FormulaValue } from './lib/formula';
import { formatFormula } from './lib/formula';
import {
  normalizeComponentPresentation,
  type ComponentPresentation,
} from './lib/component-library';
const h = React.createElement;
/**
 * Error boundary for mounted component subtrees: a render-phase throw inside one
 * mounted component replaces that subtree with its fallback instead of unmounting
 * the host document. Construction-time errors (template/formula evaluation while
 * `ComponentRenderer` builds its element tree) are unchanged — hosts still catch
 * those and show the definition fallback with the message.
 */
export class ComponentErrorBoundary extends React.Component<
  { fallback?: string; children?: React.ReactNode },
  { error: boolean }
> {
  override state = { error: false };
  static getDerivedStateFromError() {
    return { error: true };
  }
  override render() {
    return this.state.error
      ? h('aside', { role: 'alert' }, this.props.fallback ?? 'Component unavailable')
      : this.props.children;
  }
}
/** The same trusted React built-ins render local native templates and library instances. */
export function ComponentRenderer(p: {
  source: string;
  resolve: (name: string) => FormulaValue;
  assets: Record<string, string>;
  open?: (path: string) => void;
  action?: (id: string, label: string, key: number) => React.ReactNode;
  fallback?: string;
  /** Accessible sizing/focus applied to the mount surface; hosts pass the resolved presentation. */
  presentation?: ComponentPresentation;
}) {
  const presentation = normalizeComponentPresentation(p.presentation);
  const label = (nodes: TemplateNode[]): string =>
    nodes
      .map(
        (n) =>
          n.text ??
          (n.expression !== undefined
            ? templateValue(n.expression, p.resolve)
            : n.tag === 'Value'
              ? formatFormula(p.resolve(n.attrs?.['property'] ?? ''))
              : label(n.children ?? [])),
      )
      .join('');
  const render = (node: TemplateNode, index: number): React.ReactNode => {
    if (node.text !== undefined) return node.text;
    if (node.expression !== undefined) return templateValue(node.expression, p.resolve);
    const a = node.attrs ?? {},
      children = (node.children ?? []).map(render);
    const text = node.tag === 'Button' ? label(node.children ?? []) : '';
    switch (node.tag) {
      case 'Button': {
        const appearance = {
          variant: a['variant'] as React.ComponentProps<typeof Button>['variant'],
          size: a['size'] as React.ComponentProps<typeof Button>['size'],
        };
        const action = p.action?.(a['action'] ?? '', a['label'] || text, index);
        if (React.isValidElement(action) && action.type === 'button')
          return h(Button, { key: index, asChild: true, ...appearance }, action);
        if (React.isValidElement(action) && action.type === Button)
          return React.cloneElement(
            action as React.ReactElement<React.ComponentProps<typeof Button>>,
            Object.fromEntries(
              Object.entries(appearance).filter(([, value]) => value !== undefined),
            ),
          );
        return (
          action ??
          h(
            Button,
            { key: index, disabled: true, ...appearance },
            a['label'] || text || 'Action unavailable',
          )
        );
      }
      case 'Value':
        return h(
          'output',
          { key: index, style: { fontSize: '1.5em', fontWeight: 600 } },
          formatFormula(p.resolve(a['property'] ?? '')),
        );
      case 'Image':
        return h('img', {
          key: index,
          src: (p.assets[a['src'] ?? ''] ?? componentUrl(a['src'] ?? '', true)) || undefined,
          alt: a['alt'] ?? '',
          style: { maxWidth: '100%', height: 'auto' },
        });
      case 'Divider':
        return h(Separator, { key: index });
      case 'Link': {
        const url = componentUrl(a['href'] ?? '');
        return h(
          'a',
          {
            key: index,
            href: url || '#',
            target: url ? '_blank' : undefined,
            rel: url ? 'noopener noreferrer' : undefined,
            onClick: !url
              ? (e: React.MouseEvent) => {
                  e.preventDefault();
                  p.open?.(a['href'] ?? '');
                }
              : undefined,
          },
          children.length ? children : a['label'] || 'Open',
        );
      }
      case 'Heading':
        return h(
          ({ 1: 'h1', 2: 'h2', 3: 'h3' } as const)[Number(a['level'] ?? 3) as 1 | 2 | 3] ?? 'h3',
          { key: index, style: { margin: 0, overflowWrap: 'anywhere' } },
          children,
        );
      case 'Text':
        return h('p', { key: index, style: { margin: 0, overflowWrap: 'anywhere' } }, children);
      case 'Badge':
        return h(
          Badge,
          {
            key: index,
            role: 'status',
            tone: ['good', 'warn', 'bad'].includes(a['tone'])
              ? (a['tone'] as 'good' | 'warn' | 'bad')
              : 'neutral',
          },
          children,
        );
      case 'CardHeader':
        return h(CardHeader, { key: index }, children);
      case 'CardTitle':
        return h(CardTitle, { key: index }, children);
      case 'CardDescription':
        return h(CardDescription, { key: index }, children);
      case 'CardContent':
        return h(CardContent, { key: index }, children);
      case 'Alert':
        return h(Alert, { key: index }, children);
      case 'Skeleton':
        return h(Skeleton, { key: index });
      case 'List':
        return h(
          a['ordered'] === 'true' ? 'ol' : 'ul',
          {
            key: index,
            style: {
              margin: 0,
              paddingLeft: '1.25rem',
              display: 'flex',
              flexDirection: 'column',
              gap: 4,
            },
          },
          children,
        );
      case 'ListItem':
        return h('li', { key: index, style: { overflowWrap: 'anywhere' } }, children);
      case 'Table':
        return h(
          'table',
          {
            key: index,
            style: {
              width: '100%',
              borderCollapse: 'collapse',
              overflowWrap: 'anywhere',
            },
          },
          children,
        );
      case 'TableRow':
        return h('tr', { key: index }, children);
      case 'TableCell':
        return h(
          'td',
          {
            key: index,
            style: {
              padding: '6px 8px',
              borderBottom: '1px solid rgba(128, 128, 128, 0.35)',
              overflowWrap: 'anywhere',
            },
          },
          children,
        );
      case 'TableHeaderCell':
        return h(
          'th',
          {
            key: index,
            scope: 'col',
            style: {
              padding: '6px 8px',
              borderBottom: '1px solid rgba(128, 128, 128, 0.35)',
              fontWeight: 600,
              textAlign: 'left',
              overflowWrap: 'anywhere',
            },
          },
          children,
        );
      case 'Card': {
        const structured = node.children?.some(
          (child) => child.tag === 'CardHeader' || child.tag === 'CardContent',
        );
        return h(
          Card,
          {
            key: index,
            className: 'component-card' + (structured ? '' : ' ms-stack'),
            style: structured ? undefined : { padding: 'var(--ms-space)' },
          },
          children,
        );
      }
      default:
        return h(
          'div',
          {
            key: index,
            className: 'component-' + node.tag?.toLowerCase(),
            style: {
              display: 'flex',
              flexDirection: node.tag === 'Columns' ? 'row' : 'column',
              flexWrap: node.tag === 'Columns' ? 'wrap' : undefined,
              gap: 12,
              minWidth: 0,
            },
          },
          children,
        );
    }
  };
  return h(
    ComponentErrorBoundary,
    // A new source remounts the boundary, so fixing the source recovers the mount.
    { key: p.source, fallback: p.fallback },
    h(
      Surface,
      {
        'data-testid': 'component-renderer',
        'data-component-sizing': presentation.sizing,
        'data-component-focusable': String(presentation.focusable),
        role: presentation.accessibleLabel ? 'region' : undefined,
        'aria-label': presentation.accessibleLabel || undefined,
        tabIndex: presentation.focusable ? 0 : undefined,
        style: {
          minWidth: 0,
          minHeight: presentation.minHeight || undefined,
          width: presentation.sizing === 'full' ? '100%' : undefined,
          maxWidth:
            presentation.sizing === 'compact'
              ? '24rem'
              : presentation.sizing === 'standard'
                ? '42rem'
                : presentation.sizing === 'wide'
                  ? '72rem'
                  : undefined,
        },
      },
      parseComponentTemplate(p.source).map(render),
    ),
  );
}
