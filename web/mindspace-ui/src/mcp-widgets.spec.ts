/** @vitest-environment jsdom */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { JSDOM } from 'jsdom';
import { describe, expect, it } from 'vitest';

const root = path.resolve(process.cwd(), '../../tools/mcp-widgets/html');
const widgetScript = readFileSync(
  path.resolve(process.cwd(), '../../src/Mindspace.Api/Mcp/Widgets/widget.js'),
  'utf8',
);

function render(file: string, sample = '1') {
  const html = readFileSync(path.join(root, file), 'utf8');
  const dom = new JSDOM(html, {
    url: `http://widgets.test/${file}?sample=${sample}`,
    runScripts: 'dangerously',
    pretendToBeVisual: true,
  });
  return dom.window.document;
}

function mountLiveCard(
  kind: string,
  options: {
    beforeRun?: (win: JSDOM['window'], sent: Array<{ method?: string; id?: number; params?: unknown }>) => void;
    width?: number;
    height?: number;
  } = {},
) {
  const sent: Array<{ method?: string; id?: number; params?: unknown }> = [];
  const script = widgetScript
    .replaceAll('__KIND__', kind)
    .replaceAll('__ORIGIN__', 'https://mindspace-vault.onrender.com');
  const dom = new JSDOM('<!doctype html><html><body><main id="card" class="card"></main></body></html>', {
    url: `http://widgets.test/${kind}.html`,
    runScripts: 'dangerously',
    pretendToBeVisual: true,
    beforeParse(window) {
      let resizeCb: (() => void) | null = null;
      (window as unknown as Record<string, unknown>)['__triggerResize'] = () => resizeCb?.();
      (window as unknown as Record<string, unknown>)['ResizeObserver'] = class {
        constructor(cb: () => void) {
          resizeCb = cb;
        }
        observe() {}
        disconnect() {}
      };
      Object.defineProperty(window, 'parent', {
        value: {
          postMessage(msg: { method?: string; id?: number; params?: unknown }) {
            sent.push(msg);
          },
        },
        configurable: true,
      });
      options.beforeRun?.(window, sent);
    },
  });
  const card = dom.window.document.getElementById('card')!;
  card.getBoundingClientRect = () =>
    ({
      width: options.width ?? 360,
      height: options.height ?? 240,
      top: 0,
      left: 0,
      right: options.width ?? 360,
      bottom: options.height ?? 240,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    }) as DOMRect;
  dom.window.eval(script);
  return { dom, window: dom.window, document: dom.window.document, sent };
}

describe('MCP widget cards', () => {
  it('renders the logged food card with an undo action', () => {
    const document = render('log-food.html');
    const text = document.body.textContent ?? '';
    expect(text).toContain('Paneer');
    expect(text).toContain('318');
    expect(text).toContain('Undo');
    expect(document.querySelector('button.ghost')?.textContent).toBe('Undo');
  });

  it('renders choice buttons instead of guessing', () => {
    const document = render('log-food.html', 'choose');
    const text = document.body.textContent ?? '';
    expect(text).toContain('Nothing logged yet');
    expect(text).toContain('Paneer, raw');
    expect(text).toContain('Paneer bhurji');
    expect(document.querySelectorAll('button.choice').length).toBe(2);
  });

  it('renders the day ring, meals, and exercise', () => {
    const document = render('day.html');
    const text = document.body.textContent ?? '';
    expect(text).toContain('1,240');
    expect(text).toContain('Breakfast');
    expect(text).toContain('Walk');
  });

  it('renders a weight sparkline and a generic result', () => {
    expect(render('weight.html').querySelector('svg.spark')).toBeTruthy();
    const generic = render('generic.html');
    expect(generic.body.textContent).toContain('Open in Mindspace');
    expect(generic.body.textContent).toContain('Welcome.md');
  });

  it('completes the MCP Apps initialize, initialized, and size-changed handshake and unwraps wrapped tool results', async () => {
    const { window, document, sent } = mountLiveCard('log-food');
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      method: 'ui/initialize',
      params: { protocolVersion: '2026-01-26' },
    });

    // Host replies to ui/initialize
    window.dispatchEvent(
      new window.MessageEvent('message', {
        data: {
          jsonrpc: '2.0',
          id: sent[0].id,
          result: { hostContext: { theme: 'dark' } },
        },
      }),
    );
    await Promise.resolve();
    await Promise.resolve();

    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    expect(sent.map((m) => m.method)).toEqual([
      'ui/initialize',
      'ui/notifications/initialized',
      'ui/notifications/size-changed',
    ]);
    expect(sent[2].params).toEqual({ width: 360, height: 240 });

    // Host sends ObjectResultTool-wrapped result via ui/notifications/tool-result
    window.dispatchEvent(
      new window.MessageEvent('message', {
        data: {
          jsonrpc: '2.0',
          method: 'ui/notifications/tool-result',
          params: {
            structuredContent: {
              result: {
                status: 'logged',
                idempotency_key: 'k-wrap',
                entries: [{ label: 'Idli', quantity: 2, unit: 'piece', calories: 140 }],
                today: { totals: { calories: 140, protein: 4, carbs: 28, fat: 1 }, goal: { calories: 2000, protein: 120, carbs: 250, fat: 60 }, remaining: 1860 },
              },
            },
          },
        },
      }),
    );

    expect(document.body.textContent).toContain('Idli');
    expect(document.body.textContent).toContain('1,860');

    // ResizeObserver triggers an updated ui/notifications/size-changed notification
    document.getElementById('card')!.getBoundingClientRect = () =>
      ({ width: 360, height: 410, top: 0, left: 0, right: 360, bottom: 410, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
    (window as unknown as { __triggerResize: () => void }).__triggerResize();
    expect(sent.at(-1)).toMatchObject({
      method: 'ui/notifications/size-changed',
      params: { width: 360, height: 410 },
    });
  });

  it('supports window.openai.toolOutput, openai:set_globals fallback, and generic scalar/array unwrapping', () => {
    const { window, document } = mountLiveCard('generic', {
      beforeRun(win) {
        (win as unknown as Record<string, unknown>)['openai'] = {
          toolOutput: { result: ['Welcome.md', 'Notes.md'] },
        };
      },
    });
    expect(document.body.textContent).toContain('2 items');

    window.dispatchEvent(
      new window.CustomEvent('openai:set_globals', {
        detail: {
          globals: {
            theme: 'dark',
            toolOutput: { result: 'Saved vault entry' },
          },
        },
      }),
    );
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    expect(document.body.textContent).toContain('Saved vault entry');
  });
});
