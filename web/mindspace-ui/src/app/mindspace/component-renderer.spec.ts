import { expect, it, vi } from 'vitest';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ComponentRenderer } from './component-renderer.react';
it('renders declared values in button labels without invoking the action or navigation', () => {
  const run = vi.fn(),
    open = vi.fn();
  const node = ComponentRenderer({
    source:
      '<Card><Button action="save">Save {prop("Title")}</Button><Link href="Page.md">Open</Link></Card>',
    resolve: () => 'Trip',
    assets: {},
    open,
    action: (id, label, key) =>
      React.createElement('button', { key, onClick: () => run(id) }, label),
  });
  const html = renderToStaticMarkup(node);
  expect(html).toContain('Save Trip');
  expect(html).toContain('data-slot="button"');
  expect(run).not.toHaveBeenCalled();
  expect(open).not.toHaveBeenCalled();
});
it('drops executable image URLs while keeping an accessible fallback', () => {
  const html = renderToStaticMarkup(
    ComponentRenderer({
      source: '<Image src="javascript:alert(1)" alt="Photo unavailable"/>',
      resolve: () => null,
      assets: {},
    }),
  );
  expect(html).not.toContain('javascript:');
  expect(html).toContain('Photo unavailable');
  expect(html).not.toContain('src=""');
});
