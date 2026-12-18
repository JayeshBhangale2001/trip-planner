import { Surface } from './ui/surface';
import { Card, Badge, Button, Separator } from './ui/primitives';
import * as React from 'react';
import {
  parseComponentTemplate,
  templateValue,
  componentUrl,
  type TemplateNode,
} from './lib/component-template';
import type { FormulaValue } from './lib/formula';
import { formatFormula } from './lib/formula';
const h = React.createElement;
/** The same trusted React built-ins render local native templates and library instances. */
export function ComponentRenderer(p: {
  source: string;
  resolve: (name: string) => FormulaValue;
  assets: Record<string, string>;
  open?: (path: string) => void;
  action?: (id: string, label: string, key: number) => React.ReactNode;
}) {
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
        const action = p.action?.(a['action'] ?? '', a['label'] || text, index);
        if (React.isValidElement(action) && action.type === 'button')
          return h(Button, { key: index, asChild: true }, action);
        return (
          action ??
          h(Button, { key: index, disabled: true }, a['label'] || text || 'Action unavailable')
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
      case 'Card':
        return h(
          Card,
          {
            key: index,
            className: 'component-card ms-stack',
            style: { padding: 'var(--ms-space)' },
          },
          children,
        );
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
    Surface,
    { 'data-testid': 'component-renderer', style: { minWidth: 0 } },
    parseComponentTemplate(p.source).map(render),
  );
}
