import { expect, it, vi } from 'vitest';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Button } from './ui/primitives';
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
it('renders List and ListItem as a semantic list with declared values', () => {
  const html = renderToStaticMarkup(
    ComponentRenderer({
      source:
        '<List><ListItem>First item</ListItem><ListItem><Value property="Title"/></ListItem></List>',
      resolve: () => 'Trip',
      assets: {},
    }),
  );
  expect(html).toContain('<ul');
  expect(html.match(/<li[ >]/g)).toHaveLength(2);
  expect(html).toContain('First item');
  expect(html).toContain('Trip');
});
it('renders an ordered List as a numbered list', () => {
  const html = renderToStaticMarkup(
    ComponentRenderer({
      source:
        '<List ordered="true"><ListItem>One</ListItem><ListItem>Two</ListItem></List>',
      resolve: () => null,
      assets: {},
    }),
  );
  expect(html).toContain('<ol');
  expect(html).not.toContain('<ul');
  expect(html.match(/<li[ >]/g)).toHaveLength(2);
  expect(html).toContain('One');
  expect(html).toContain('Two');
});
it('renders Table rows and cells as a semantic table with declared values', () => {
  const html = renderToStaticMarkup(
    ComponentRenderer({
      source:
        '<Table><TableRow><TableHeaderCell>Name</TableHeaderCell><TableHeaderCell>Plan</TableHeaderCell></TableRow><TableRow><TableCell><Value property="Title"/></TableCell><TableCell>Ready</TableCell></TableRow></Table>',
      resolve: () => 'Trip',
      assets: {},
    }),
  );
  expect(html).toContain('<table');
  expect(html.match(/<th[ >]/g)).toHaveLength(2);
  expect(html).toContain('scope="col"');
  expect(html.match(/<td[ >]/g)).toHaveLength(2);
  expect(html).toContain('Name');
  expect(html).toContain('Trip');
  expect(html).toContain('Ready');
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
it('renders shared structured card parts and styles actions without changing their disabled state', () => {
  const run = vi.fn();
  for (const type of ['button', Button] as const) {
    const html = renderToStaticMarkup(
      ComponentRenderer({
        source:
          '<Card><CardHeader><CardTitle>Trip</CardTitle><CardDescription>Plan</CardDescription></CardHeader><CardContent><Alert>Check dates</Alert><Button action="save" variant="outline" size="sm">Save</Button></CardContent></Card>',
        resolve: () => null,
        assets: {},
        action: (id, label, key) =>
          React.createElement(type, { key, disabled: true, onClick: () => run(id) }, label),
      }),
    );
    expect(html).toContain('data-slot="card-title"');
    expect(html).toContain('ms-button-outline');
    expect(html).toContain('ms-button-sm');
    expect(html).toContain('disabled');
    expect(html).toContain('role="alert"');
  }
  expect(run).not.toHaveBeenCalled();
});
it('applies accessible sizing and focus presentation to the mount surface', () => {
  const html = renderToStaticMarkup(
    ComponentRenderer({
      source: '<Text>Metric</Text>',
      resolve: () => null,
      assets: {},
      presentation: { sizing: 'wide', minHeight: 120, focusable: true, accessibleLabel: 'Sales metric' },
    }),
  );
  expect(html).toContain('data-component-sizing="wide"');
  expect(html).toContain('data-component-focusable="true"');
  expect(html).toContain('role="region"');
  expect(html).toContain('aria-label="Sales metric"');
  expect(html).toContain('tabindex="0"');
  expect(html).toContain('min-height:120px');
  expect(html).toContain('max-width:72rem');
  const plain = renderToStaticMarkup(
    ComponentRenderer({ source: '<Text>Metric</Text>', resolve: () => null, assets: {} }),
  );
  expect(plain).toContain('data-component-sizing="auto"');
  expect(plain).not.toContain('tabindex=');
});
