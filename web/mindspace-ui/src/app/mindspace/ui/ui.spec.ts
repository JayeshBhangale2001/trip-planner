import { describe, expect, it, vi } from 'vitest';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Button, Card, Badge } from './primitives';
import { Surface } from './surface';
import { ComponentRenderer } from '../component-renderer.react';
const h = React.createElement;

describe('shared UI compatibility', () => {
  it('never submits a surrounding form unless explicitly requested', () => {
    expect(renderToStaticMarkup(h(Button, null, 'Add'))).toContain('type="button"');
    expect(renderToStaticMarkup(h(Button, { type: 'submit' }, 'Save'))).toContain('type="submit"');
    const link = renderToStaticMarkup(
      h(Button, { asChild: true }, h('a', { href: '/notes' }, 'Notes')),
    );
    expect(link).toContain('href="/notes"');
    expect(link).not.toContain('type="button"');
  });
  it('inherits theme and density across embedded surfaces without losing host attributes', () => {
    const html = renderToStaticMarkup(
      h(
        Surface,
        { scheme: 'dark', density: 'compact', 'data-accent': 'purple' },
        h(Surface, null, h(Card, null, 'Nested')),
      ),
    );
    expect(html.match(/data-ui-scheme="dark"/g)).toHaveLength(2);
    expect(html.match(/data-density="compact"/g)).toHaveLength(2);
    expect(html).toContain('data-accent="purple"');
  });
  it('keeps existing JSX/action contracts and escapes formula output', () => {
    const run = vi.fn();
    const html = renderToStaticMarkup(
      ComponentRenderer({
        source:
          '<Card><Badge tone="good">Ready</Badge><Text>{prop("Title")}</Text><Button action="save">Save</Button></Card>',
        resolve: () => '<script>bad()</script>',
        assets: {},
        action: (id, label, key) => h(Button, { key, onClick: () => run(id) }, label),
      }),
    );
    expect(html).toContain('data-slot="card"');
    expect(html).toContain('data-tone="good"');
    expect(html).toContain('&lt;script&gt;');
    expect(html).not.toContain('<script>');
    expect(run).not.toHaveBeenCalled();
  });
  it('retains semantic accessible props and disabled state', () => {
    const html = renderToStaticMarkup(
      h(Button, { disabled: true, 'aria-label': 'Save record', variant: 'destructive' }, 'Save'),
    );
    expect(html).toContain('disabled');
    expect(html).toContain('aria-label="Save record"');
    expect(html).toContain('ms-button-destructive');
    expect(renderToStaticMarkup(h(Badge, { tone: 'warn' }, 'Needs review'))).toContain(
      'data-tone="warn"',
    );
  });
});
