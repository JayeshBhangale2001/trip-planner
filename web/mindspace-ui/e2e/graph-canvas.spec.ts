import { expect, test, type Page } from '@playwright/test';

async function demo(page: Page, mobile: boolean) {
  await page.setViewportSize(mobile ? { width: 360, height: 800 } : { width: 1440, height: 900 });
  await page.goto('/');
  await page.getByTestId(mobile ? 'try-welcome' : 'open-demo').click();
  await expect(page.locator(mobile ? '[data-testid="mobile-home"]' : '[data-testid="workspace-nav"]')).toBeVisible();
}
async function canvas(page: Page, mobile: boolean) {
  if (mobile) {
    await page.getByTestId('open-drawer').click();
    await page.locator('[data-testid="tree-item"][data-path="Maps"]').click();
    await page.locator('[data-testid="tree-item"][data-path="Maps/Welcome.canvas"]').click();

  } else {
    await page.locator('app-explorer [data-path="Maps"]').click();
    await page.locator('app-explorer [data-path="Maps/Welcome.canvas"]').click();
  }
  await expect(page.locator('.canvas-viewport')).toBeVisible();
  await page.getByTestId('file-mode-edit').click();
}
async function graph(page: Page, mobile: boolean) {
  if (mobile) {
    await page.getByTestId('open-drawer').click();
    await page.locator('[data-testid="tree-item"][data-path="Welcome.md"]').click();
    await page.getByTestId('page-actions').click();
    await page.getByRole('button', { name: 'Graph', exact: true }).click();
    await page.getByTestId('graph-settings-open').click();
  } else await page.getByTitle('Graph view (Ctrl+G)').click();
  await expect(page.getByTestId('graph-search')).toBeVisible();
}
async function transform(page: Page) {
  return page.locator('.canvas-world').evaluate(async el => {
    await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    const m = new DOMMatrix(getComputedStyle(el).transform);
    return { x: m.e, y: m.f, zoom: m.a };
  });
}
async function emptyPoint(page: Page) {
  return page.locator('.canvas-viewport').evaluate(el => {
    const r = el.getBoundingClientRect();
    for (const y of [12, r.height - 20]) for (const x of [12, r.width - 20]) {
      const hit = document.elementFromPoint(r.left + x, r.top + y);
      if (hit?.closest('.canvas-viewport') && !hit.closest('[data-node], [data-edge]')) return { x: r.left + x, y: r.top + y };
    }
    throw new Error('No empty canvas background');
  });
}
async function screenshot(page: Page, name: string) {
  const path = test.info().outputPath(`${name}.png`);
  await page.screenshot({ path });
  await test.info().attach(name, { path, contentType: 'image/png' });
}

for (const mobile of [false, true]) {
  test(`graph query, groups, errors and persistence ${mobile ? '360x800' : 'desktop'}`, async ({ page }) => {
    await demo(page, mobile);
    await graph(page, mobile);
    const query = page.getByTestId('graph-search');
    await query.fill('(tag:welcome or tag:missing) content:"Markdown notes" -draft');
    await expect(page.locator('.graph-count')).toContainText('1 matching nodes');
    await page.getByRole('button', { name: 'Search syntax ?' }).click();
    await expect(page.getByRole('note')).toContainText('AND binds before OR');
    await page.getByRole('button', { name: 'New group' }).click();
    await page.getByLabel('Group query', { exact: true }).fill('tag:welcome content:Markdown');
    await page.getByLabel('Group color').fill('#ee6644');
    await page.locator('.graph-panel').evaluate(el => el.scrollTop = 0);
    await screenshot(page, `graph-${mobile ? 'mobile' : 'desktop'}`);
    await query.fill('tag:welcome OR (');
    await expect(query).toHaveAttribute('aria-invalid', 'true');
    await expect(page.locator('.graph-query-error')).toBeVisible();
    await expect(page.locator('.graph-count')).toContainText('0 matching nodes');
    await query.fill('content:"Markdown notes"');
    await expect(page.locator('.graph-count')).toContainText('1 matching nodes');
    await expect.poll(() => page.evaluate(() => Object.entries(localStorage).find(([key]) => key.startsWith('mindspace-graph:'))?.[1])).toContain('content:');
    // Start a new document at /: ng serve does not fall back for dotted note URLs.
    await page.goto('/');
    // The demo vault is session-only; re-open it after a full page reload.
    await page.getByTestId(mobile ? 'try-welcome' : 'open-demo').click();
    await graph(page, mobile);
    await expect(page.getByTestId('graph-search')).toHaveValue('content:"Markdown notes"');
    await expect(page.getByLabel('Group query', { exact: true })).toHaveValue('tag:welcome content:Markdown');
    await expect(page.getByLabel('Group color')).toHaveValue('#ee6644');
  });
}

test('desktop canvas background, Space/middle pan, Shift selection and wheel zoom', async ({ page }) => {
  await demo(page, false); await canvas(page, false);
  const cards = page.locator('.canvas-node');
  await expect(cards).toHaveCount(5);
  const initialCount = await cards.count();
  const viewport = page.locator('.canvas-viewport');
  await viewport.focus();
  await page.keyboard.press('Control+0');
  // Select a card without changing its position.
  await page.locator('[data-node="intro"]').click({ position: { x: 30, y: 18 } });
  await expect(page.locator('.canvas-node.is-selected')).toHaveCount(1);
  const selected = await page.locator('.canvas-node.is-selected').count();
  expect(selected).toBeGreaterThan(0);
  for (const zooms of [0, 5, -12]) {
    for (let i = 0; i < Math.abs(zooms); i++) await page.getByTitle(zooms > 0 ? 'Zoom in' : 'Zoom out', { exact: true }).click();
    const before = await transform(page);
    const p = await emptyPoint(page);
    await page.mouse.move(p.x, p.y); await page.mouse.down();
    await expect(viewport).toHaveCSS('cursor', 'grabbing');
    await page.mouse.move(p.x + 70, p.y + 35, { steps: 6 }); await page.mouse.up();
    const after = await transform(page);
    expect(after.x - before.x).toBeCloseTo(70); expect(after.y - before.y).toBeCloseTo(35);
    expect(after.zoom).toBe(before.zoom);
    await expect(page.locator('.canvas-node.is-selected')).toHaveCount(selected);
    await expect(cards).toHaveCount(initialCount);
  }
  await page.getByTitle('Zoom to fit', { exact: true }).click();
  const card = await page.locator('[data-node="intro"]').boundingBox();
  for (const middle of [false, true]) {
    const before = await transform(page);
    if (!middle) await page.keyboard.down('Space');
    await page.mouse.move(card!.x + 30, card!.y + 18);
    await page.mouse.down({ button: middle ? 'middle' : 'left' });
    await page.mouse.move(card!.x + 60, card!.y + 38, { steps: 4 });
    await page.mouse.up({ button: middle ? 'middle' : 'left' });
    if (!middle) await page.keyboard.up('Space');
    expect((await transform(page)).x - before.x).toBeCloseTo(30);
  }
  const p = await emptyPoint(page);
  const before = await transform(page);
  await page.mouse.move(p.x, p.y); await page.mouse.wheel(25, 40);
  await expect.poll(async () => (await transform(page)).y).toBeCloseTo(before.y - 40);
  await page.keyboard.down('Control'); await page.mouse.wheel(0, -120); await page.keyboard.up('Control');
  await expect.poll(async () => (await transform(page)).zoom).toBeGreaterThan(before.zoom);
  const marqueeStart = await transform(page);
  const start = await emptyPoint(page);
  await page.keyboard.down('Shift'); await page.mouse.move(start.x, start.y); await page.mouse.down();
  await page.mouse.move(start.x + 110, start.y + 100, { steps: 5 });
  await expect(page.locator('.canvas-marquee')).toBeVisible();
  await page.mouse.up(); await page.keyboard.up('Shift');
  expect(await transform(page)).toEqual(marqueeStart);
  await page.getByTitle('Zoom to fit', { exact: true }).click();
  await screenshot(page, 'canvas-desktop');
});

test('touch canvas pans, pinches about viewport centre and moves cards at 360x800', async ({ page }) => {
  await demo(page, true); await canvas(page, true);
  const session = await page.context().newCDPSession(page);
  const touch = (type: string, points: { x: number; y: number; id: number }[]) => session.send('Input.dispatchTouchEvent', { type, touchPoints: points });
  const p = await emptyPoint(page);
  const before = await transform(page);
  await touch('touchStart', [{ ...p, id: 1 }]);
  for (let i = 1; i <= 5; i++) await touch('touchMove', [{ x: p.x + 12 * i, y: p.y + 7 * i, id: 1 }]);
  await touch('touchEnd', []);
  await expect.poll(async () => (await transform(page)).x).toBeCloseTo(before.x + 60);
  expect((await transform(page)).y).toBeCloseTo(before.y + 35);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  await expect(page.getByTestId('page-drawer')).toHaveCount(0);
  await expect(page.locator('.mobile-body')).not.toHaveClass(/is-pulling/);
  await page.getByTestId('canvas-fit').click();
  const r = await page.locator('.canvas-viewport').boundingBox();
  const cx = r!.x + r!.width / 2, cy = r!.y + r!.height / 2;
  const old = await transform(page);
  await touch('touchStart', [{ x: cx - 40, y: cy, id: 1 }, { x: cx + 40, y: cy, id: 2 }]);
  await touch('touchMove', [{ x: cx - 80, y: cy, id: 1 }, { x: cx + 80, y: cy, id: 2 }]);
  const next = await transform(page);
  expect(next.zoom).toBeCloseTo(old.zoom * 2);
  expect((cx - r!.x - next.x) / next.zoom).toBeCloseTo((cx - r!.x - old.x) / old.zoom, 1);
  expect((cy - r!.y - next.y) / next.zoom).toBeCloseTo((cy - r!.y - old.y) / old.zoom, 1);
  await touch('touchEnd', []);
  await expect(page.getByTestId('canvas-card-sheet')).toHaveCount(0);
  await page.getByTestId('canvas-fit').click();
  // Wait for the fit render and touch-release state before starting a new gesture.
  await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  const card = page.locator('[data-node="intro"]');
  const box = await card.boundingBox();
  const pos = { x: box!.x + 20, y: box!.y + 12, id: 1 };
  const style = await card.getAttribute('style');
  await touch('touchStart', [pos]);
  for (let step = 1; step <= 5; step++) {
    await touch('touchMove', [{ ...pos, x: pos.x + 9 * step, y: pos.y + 8 * step }]);
    await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => resolve())));
  }
  await touch('touchEnd', []);
  await expect(card).not.toHaveAttribute('style', style!);
  await expect(page.locator('.canvas-node.is-selected')).toHaveCount(1);
  await expect(page.locator('.canvas-node')).toHaveCount(5);
  await expect(page.getByTestId('canvas-card-sheet')).toHaveCount(0);
  await screenshot(page, 'canvas-mobile');
});

test('local graph uses the same query and group settings', async ({ page }) => {
  await demo(page, false);
  await page.getByTitle('Page details', {exact:true}).click();
  await page.getByTitle('Local graph', { exact: true }).click();
  const local = page.locator('.local-graph');
  await local.getByTestId('graph-settings-open').click();
  await local.getByTestId('graph-search').fill('(tag:welcome OR file:Links) -content:nonexistent');
  await expect(local.locator('.graph-count')).toContainText('2 matching nodes');
  await local.getByTestId('graph-search').fill('path:');
  await expect(local.locator('.graph-query-error')).toContainText('Enter a value');
  await local.getByTestId('graph-search').fill('content:"Markdown notes"');
  await expect(local.locator('.graph-count')).toContainText('1 matching nodes');
});
