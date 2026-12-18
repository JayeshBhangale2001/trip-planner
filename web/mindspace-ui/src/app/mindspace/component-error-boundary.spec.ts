// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import * as React from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { ComponentRenderer } from './component-renderer.react';

const h = React.createElement;
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ThrowingChild = (): React.ReactNode => {
  throw Error('render boom');
};

let root: Root | undefined;
let host: HTMLDivElement | undefined;

afterEach(async () => {
  if (root) await React.act(async () => root?.unmount());
  root = undefined;
  host?.remove();
  host = undefined;
  vi.restoreAllMocks();
});

const mount = async (tree: React.ReactNode): Promise<HTMLDivElement> => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  await React.act(async () => root?.render(tree));
  return host;
};

const throwingTree = (fallback?: string) =>
  h(
    'div',
    null,
    h('p', null, 'host sibling'),
    ComponentRenderer({
      source: '<Button action="explode">Explode</Button>',
      resolve: () => null,
      assets: {},
      action: () => h(ThrowingChild),
      fallback,
    }),
  );

it('shows the fallback instead of unmounting the host when a mounted subtree throws', async () => {
  const el = await mount(throwingTree());
  expect(el.textContent).toContain('host sibling');
  expect(el.textContent).toContain('Component unavailable');
  expect(el.querySelector('[role="alert"]')?.textContent).toBe('Component unavailable');
});

it('uses the fallback passed to the renderer when a mounted subtree throws', async () => {
  const el = await mount(throwingTree('Metric unavailable'));
  expect(el.querySelector('[role="alert"]')?.textContent).toBe('Metric unavailable');
});

it('still renders ordinary component content', async () => {
  const el = await mount(
    ComponentRenderer({
      source: '<Text>Recovered content</Text>',
      resolve: () => null,
      assets: {},
    }),
  );
  expect(el.textContent).toContain('Recovered content');
  expect(el.querySelector('[role="alert"]')).toBeNull();
});

it('recovers when the source changes after a render failure', async () => {
  const el = await mount(throwingTree());
  expect(el.textContent).toContain('Component unavailable');
  await React.act(async () =>
    root?.render(
      ComponentRenderer({
        source: '<Text>Recovered content</Text>',
        resolve: () => null,
        assets: {},
      }),
    ),
  );
  expect(el.textContent).toContain('Recovered content');
  expect(el.querySelector('[role="alert"]')).toBeNull();
});
