import { test, expect } from '@playwright/test';
import { mkdirSync } from 'node:fs';
for (const mobile of [false, true])
  test(`interactive HTML, content cards and native drawing ${mobile ? '360x800' : 'desktop'}`, async ({
    page,
  }) => {
    await page.setViewportSize(mobile ? { width: 360, height: 800 } : { width: 1440, height: 900 });
    const files: Record<string, string> = {
      'Welcome.md':
        '# Pull B\nRow first\n\n| Exercise | Sets | Rest |\n|---|---:|---:|\n| [[Row]] | 3 | 120 sec |',
      'Row.md': '# Row\n\n## Instructions\nPull towards your torso with control.',
      'Gym Canvas.html':
        '<h1>Interactive gym</h1><button id="run">Show session</button><p id="result"></p><script>document.querySelector("#run").onclick=()=>document.querySelector("#result").textContent="Pull B: 3 sets";window.parent.document.body.dataset.escaped="yes";</script>',
      'Architecture.excalidraw': JSON.stringify({
        type: 'excalidraw',
        version: 2,
        source: 'Mindspace',
        elements: [],
        appState: {},
        files: {},
      }),
    };
    const errors: string[] = [];
    const drawingWrites: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.route('**/api/**', (route) => {
      const u = new URL(route.request().url()),
        p = u.pathname;
      const vault = { id: 'test', name: 'Mindspace', revision: 1 };
      if (p === '/api/vault/file' && route.request().method() === 'PUT') {
        drawingWrites.push(route.request().postData() ?? '');
        return route.fulfill({ json: { path: u.searchParams.get('path'), revision: 2 } });
      }
      if (p === '/api/auth/ready') return route.fulfill({ json: { enabled: false, ready: false } });
      if (p === '/api/session') return route.fulfill({ json: { name: 'Test', isAdmin: true } });
      if (p === '/api/vaults') return route.fulfill({ json: [{ ...vault, files: 4 }] });
      if (p === '/api/vault/snapshot')
        return route.fulfill({
          json: {
            ...vault,
            files: Object.entries(files).map(([path, text]) => ({
              path,
              text,
              revision: 1,
              kind: 'file',
              size: text.length,
            })),
          },
        });
      if (p === '/api/vault/changes')
        return route.fulfill({ json: { revision: 1, reset: false, files: [] } });
      return route.fulfill({ json: {} });
    });
    await page.goto('/');
    await page.getByRole('button', { name: 'Use a server token', exact: true }).click();
    if (mobile) {
      await page.getByTestId('server-url').fill('http://127.0.0.1:4321');
      await page.getByTestId('access-token').fill('test-token');
      await page.getByTestId('save-setup').click();
      await expect(page.getByTestId('mobile-home')).toBeVisible();
    } else {
      await page.getByPlaceholder('Server token').fill('test-token');
      await page.getByRole('button', { name: 'Open server vault', exact: true }).click();
    }
    const open = async (path: string) => {
      if (mobile) await page.getByTestId('open-drawer').click();
      await page
        .locator(
          `${mobile ? '[data-testid="tree-item"]' : 'app-explorer [data-path]'}[data-path="${path}"]`,
        )
        .click();
    };
    await open('Gym Canvas.html');
    const frame = page.frameLocator('[data-testid="html-preview"]');
    await frame.getByRole('button', { name: 'Show session' }).click();
    await expect(frame.locator('#result')).toHaveText('Pull B: 3 sets');
    expect(await page.locator('body').getAttribute('data-escaped')).toBeNull();
    await expect(page.getByTestId('html-preview')).toHaveAttribute('sandbox', 'allow-scripts');
    mkdirSync('../../docs/screenshots', { recursive: true });
    await page.screenshot({
      path: `../../docs/screenshots/html-${mobile ? 'mobile' : 'desktop'}.png`,
    });
    await open('Welcome.md');
    if (mobile) {
      await page.getByRole('button', { name: 'Page actions', exact: true }).click();
      await page.getByRole('button', { name: 'Mind map', exact: true }).click();
    } else {
      await page.getByRole('button', { name: 'Page actions', exact: true }).click();
      await page.getByTestId('ribbon-mind-map').click();
    }
    const node = page.getByTestId('mind-map').locator('[data-text*="Sets: 3"] .mind-node-card');
    await expect(node).toBeVisible();
    await node.click();
    const card = page.getByRole('dialog', { name: 'Node content' });
    await expect(card).toContainText('120 sec');
    await expect(card).toContainText('Pull towards your torso');
    await page.screenshot({
      path: `../../docs/screenshots/content-map-${mobile ? 'mobile' : 'desktop'}.png`,
    });
    await card.getByRole('button', { name: 'Close', exact: true }).click();
    await open('Architecture.excalidraw');
    await page.getByTestId('file-mode-edit').click();
    await expect(page.locator('.excalidraw')).toBeVisible({ timeout: 60000 });
    await expect(page.getByRole('button', { name: 'Import Mermaid' })).toBeVisible();
    await page.getByTitle('Rectangle — R or 2', { exact: true }).click();
    const surface = page.locator('.excalidraw canvas').last();
    const rect = await surface.boundingBox();
    expect(rect).not.toBeNull();
    await page.mouse.move(rect!.x + rect!.width * 0.55, rect!.y + 180);
    await page.mouse.down();
    await page.mouse.move(
      rect!.x + Math.min(rect!.width - 20, rect!.width * 0.55 + 80),
      rect!.y + 260,
      { steps: 8 },
    );
    await page.mouse.up();
    await expect.poll(() => drawingWrites.length).toBeGreaterThan(0);
    expect(
      JSON.parse(drawingWrites.at(-1)!).elements.some((e: any) => e.type === 'rectangle'),
    ).toBe(true);
    await expect(page.getByRole('button', { name: 'Fit drawing', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Fit drawing', exact: true }).click();
    await page.screenshot({
      path: `../../docs/screenshots/drawing-${mobile ? 'mobile' : 'desktop'}.png`,
    });
    expect(
      errors.filter((e) => !e.includes('Blocked a frame') && !e.includes('cross-origin')),
    ).toEqual([]);
  });
