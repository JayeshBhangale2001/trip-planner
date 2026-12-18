import { expect, test, type Locator, type Page } from '@playwright/test';

const notes: Record<string, string> = {
  'Welcome.md': '# Welcome\n\n[[Alpha]] [[Beta]]\n\n## Stops\n\n- Check in\n\n## Plan\n\n' + 'A day in the mountains.\n\n'.repeat(52),
  'Alpha.md': '# Alpha\n\n[[Beta]] [[Camp]]',
  'Beta.md': '# Beta\n\n[[Camp]]',
  'Camp.md': '# Camp\n\n[[Alpha]]',
  'Island.md': '# Island',
  'Board.canvas': JSON.stringify({
    nodes: [
      { id: 'start', type: 'text', x: 100, y: 200, width: 150, height: 90, text: 'Start' },
      { id: 'end', type: 'text', x: 590, y: 200, width: 150, height: 90, text: 'End' },
      { id: 'top', type: 'text', x: 345, y: 20, width: 150, height: 65, text: 'Top' },
      { id: 'bottom', type: 'text', x: 345, y: 350, width: 150, height: 65, text: 'Bottom' }
    ],
    edges: [
      { id: 'route', fromNode: 'start', fromSide: 'right', toNode: 'end', toSide: 'left', style: 'straight' },
      { id: 'crossing', fromNode: 'top', fromSide: 'bottom', toNode: 'bottom', toSide: 'top', style: 'straight' }
    ]
  })
};

async function openFixture(page: Page, mobile = false): Promise<void> {
  await page.setViewportSize(mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 });
  await page.route('**/welcome-vault-manifest.json', (route) => route.fulfill({ json: { name: 'Visualization test', files: Object.keys(notes) } }));
  await page.route('**/welcome-vault/**', (route) => {
    const path = decodeURIComponent(new URL(route.request().url()).pathname.split('/welcome-vault/')[1] ?? '');
    return route.fulfill({ contentType: 'text/plain', body: notes[path] ?? '', status: path in notes ? 200 : 404 });
  });
  await page.goto('/');
  await page.getByTestId(mobile ? 'try-welcome' : 'open-demo').click();
}

async function openServerFixture(page: Page): Promise<Map<string, string>> {
  await page.setViewportSize({ width: 1440, height: 900 });
  const files = new Map(Object.entries(notes));
  let revision = 1;
  await page.route('**/api/**', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const vault = { id: 'test', name: 'Mindspace', revision };
    if (url.pathname === '/api/session') return route.fulfill({ json: { name: 'Test', isAdmin: true } });
    if (url.pathname === '/api/vaults') return route.fulfill({ json: [{ ...vault, files: files.size }] });
    if (url.pathname === '/api/vault/snapshot') {
      return route.fulfill({ json: { ...vault, files: [...files].map(([path, text]) => ({
        path, text, revision, kind: 'file', size: text.length, updatedAt: '2026-01-01T00:00:00Z'
      })) } });
    }
    if (url.pathname === '/api/vault/file' && request.method() === 'PUT') {
      const path = url.searchParams.get('path')!;
      files.set(path, request.postData() ?? '');
      return route.fulfill({ json: { path, revision: ++revision } });
    }
    if (url.pathname === '/api/vault/changes') return route.fulfill({ json: { revision, reset: false, files: [] } });
    return route.fulfill({ json: {} });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Use a server token', exact: true }).click();
  await page.getByPlaceholder('Server token').fill('test-token');
  await page.getByRole('button', { name: 'Open server vault', exact: true }).click();
  return files;
}

async function pickNote(graph: Locator, name: string): Promise<void> {
  await graph.getByRole('button', { name: 'Find note' }).click();
  const search = graph.getByRole('searchbox', { name: 'Find a graph note' });
  await search.fill(name);
  await search.press('Enter');
}

async function edgePoint(path: Locator, fraction: number, offset = 0): Promise<{ x: number; y: number }> {
  return path.evaluate(async (element, { fraction, offset }) => {
    await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    const edge = element as unknown as SVGPathElement;
    const position = edge.getPointAtLength(edge.getTotalLength() * fraction).matrixTransform(edge.getScreenCTM()!);
    return { x: position.x, y: position.y + offset };
  }, { fraction, offset });
}

test('graph preserves the root and reuses the adjacent pane', async ({ page }) => {
  await openFixture(page);
  await page.getByTitle('Graph view (Ctrl+G)', { exact: true }).click();
  const graph = page.getByTestId('graph-view');
  await expect(graph.getByLabel('Link distance from focus')).toContainText('0 · Focus');
  await expect(graph.getByLabel('Link distance from focus')).toContainText('Unconnected');
  await pickNote(graph, 'Alpha.md');
  await expect(graph.getByTestId('graph-selection')).toContainText('Level 1');
  await expect(page.locator('.pane')).toHaveCount(2);
  await expect(page.getByRole('tab').filter({ hasText: /^Alpha/ })).toBeVisible();
  await pickNote(graph, 'Camp.md');
  const selection = graph.getByTestId('graph-selection');
  await expect(selection).toContainText('Level 2');
  await expect(selection.getByLabel('Same level')).toBeChecked();
  await expect(selection.getByLabel('Next level')).toBeChecked();
  await expect(selection.getByLabel('Trace to focus')).not.toBeChecked();
  await selection.getByLabel('Trace to focus').check();
  await expect(page.locator('.pane')).toHaveCount(2);
  await expect(page.getByRole('tab').filter({ hasText: /^Alpha/ })).toBeVisible();
  await selection.getByRole('button', { name: 'Focus here' }).click();
  await expect(selection).toContainText('Level 0');
  await selection.getByRole('button', { name: 'Center', exact: true }).click();
  const surface = graph.getByTestId('graph-canvas');
  await surface.press('Escape');
  await expect(selection).toHaveCount(0);
  const bounds = (await surface.boundingBox())!;
  await page.mouse.click(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
  await expect(selection).toContainText('Camp');
  await graph.getByLabel('Graph color mode').selectOption('groups');
  await expect(graph.getByLabel('Link distance from focus')).toHaveCount(0);
  await graph.getByTestId('graph-canvas').press('Escape');
  await expect(selection).toHaveCount(0);
});

test('phone graph offers a scrollable note preview before opening the page', async ({ page }) => {
  await openFixture(page, true);
  await page.getByTestId('open-drawer').click();
  await page.locator('[data-testid="tree-item"][data-path="Welcome.md"]').click();
  await page.getByTestId('page-actions').click();
  await page.getByRole('button', { name: 'Graph', exact: true }).click();
  const graph = page.getByTestId('graph-view');
  await pickNote(graph, 'Welcome.md');
  const dialog = page.getByRole('dialog', { name: 'Graph note preview' });
  await expect(dialog.getByTestId('note-view')).toBeVisible();
  const scroll = dialog.locator('app-reading');
  await scroll.evaluate((element) => { element.scrollTop = 200; });
  await expect.poll(() => scroll.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
  await dialog.getByRole('button', { name: 'Open page' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByTestId('mobile-editor')).toBeVisible();
});

test('canvas connectors offer a forgiving target and editable labels at either zoom', async ({ page }) => {
  const files = await openServerFixture(page);
  await page.locator('app-explorer').getByText('Board', { exact: true }).click();
  await page.getByTestId('file-mode-edit').click();
  const canvas = page.getByTestId('canvas-view');
  const path = canvas.locator('path[data-edge="route"]');
  const toolbar = canvas.getByTestId('canvas-connector-tools');
  await expect(path).toHaveAttribute('d', /.+/);

  for (const zoom of [100, 50]) {
    if (zoom === 50) {
      for (let i = 0; i < 5; i++) await canvas.getByTitle('Zoom out', { exact: true }).click();
    }
    const point = await edgePoint(path, 0.24, 7);
    await page.mouse.click(point.x, point.y);
    await expect(path).toHaveClass(/is-selected/);
    await expect(toolbar).toBeVisible();
    const bounds = (await toolbar.boundingBox())!;
    const view = (await canvas.boundingBox())!;
    expect(bounds.x).toBeGreaterThanOrEqual(view.x);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(view.x + view.width);
    expect(bounds.y).toBeGreaterThanOrEqual(view.y);
    expect(bounds.y + bounds.height).toBeLessThanOrEqual(view.y + view.height);
  }

  // Dismiss the previous connector's floating controls before targeting the edge beneath them.
  await canvas.locator('.canvas-viewport').press('Escape');
  const crossing = canvas.locator('path[data-edge="crossing"]');
  const other = await edgePoint(crossing, 0.82);
  await page.mouse.click(other.x + 7, other.y);
  await expect(crossing).toHaveClass(/is-selected/);
  await canvas.locator('.canvas-viewport').press('Escape');
  await expect(toolbar).toHaveCount(0);
  const route = await edgePoint(path, 0.24);
  await page.mouse.click(route.x, route.y);
  await expect(path).toHaveClass(/is-selected/);

  for (const mode of ['none', 'start', 'end', 'both']) {
    await toolbar.getByLabel('Connector arrows').selectOption(mode);
    await expect.poll(() => path.getAttribute('marker-start')).toEqual(mode === 'start' || mode === 'both' ? 'url(#arrow-from-route)' : null);
    await expect.poll(() => path.getAttribute('marker-end')).toEqual(mode === 'end' || mode === 'both' ? 'url(#arrow-route)' : null);
  }
  for (const style of ['curve', 'step', 'avoid', 'straight']) {
    await toolbar.getByLabel('Connector path').selectOption(style);
    await expect(toolbar.getByLabel('Connector path')).toHaveValue(style);
  }

  const point = await edgePoint(path, 0.24);
  await page.mouse.dblclick(point.x, point.y);
  const label = canvas.getByRole('textbox', { name: 'Connector label' });
  await expect(label).toBeFocused();
  await expect(toolbar).toHaveCount(0);
  await label.fill('🚗 Mountain road');
  await label.press('Enter');
  await expect(canvas.locator('.canvas-path-label')).toContainText('🚗 Mountain road');
  await toolbar.getByRole('button', { name: 'Edit label' }).click();
  await label.fill('Discarded');
  await label.press('Escape');
  await expect(canvas.locator('.canvas-path-label')).toContainText('🚗 Mountain road');
  await toolbar.getByRole('button', { name: 'Edit label' }).click();
  await label.fill('');
  await label.press('Enter');
  await expect(canvas.locator('.canvas-path-label')).toHaveCount(0);
  await canvas.getByTitle('Undo (Ctrl+Z)', { exact: true }).click();
  await expect(canvas.locator('.canvas-path-label')).toContainText('🚗 Mountain road');
  await expect.poll(() => files.get('Board.canvas')).toContain('🚗 Mountain road');

  const viewport = (await canvas.locator('.canvas-viewport').boundingBox())!;
  const from = await edgePoint(path, 0.24);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down({ button: 'middle' });
  await page.mouse.move(viewport.x + 10, viewport.y + 16, { steps: 6 });
  await page.mouse.up({ button: 'middle' });
  const tools = (await toolbar.boundingBox())!;
  expect(tools.x).toBeGreaterThanOrEqual(viewport.x);
  expect(tools.y).toBeGreaterThanOrEqual(viewport.y);
  expect(tools.x + tools.width).toBeLessThanOrEqual(viewport.x + viewport.width);
  expect(tools.y + tools.height).toBeLessThanOrEqual(viewport.y + viewport.height);

  await page.goto('/');
  await expect(canvas.locator('.canvas-path-label')).toContainText('🚗 Mountain road');
});

test('mind map branch focus restores folds and standalone nodes open a dismissible preview', async ({ page }) => {
  await openFixture(page);
  await page.getByTestId('mind-map-toggle').click();
  const beside = page.getByTestId('mind-map');
  const stops = beside.locator('[data-text="Stops"]');
  await stops.locator('.mind-fold').click();
  await expect(beside.locator('[data-text="Check in"]')).toHaveCount(0);
  await stops.locator('.mind-node-card').click();
  await expect(stops).toHaveClass(/is-selected/);
  const sourceCard=page.getByRole('dialog',{name:'Node content'});
  await expect(sourceCard).toContainText('Check in');
  await sourceCard.getByRole('button',{name:'Close',exact:true}).click();
  await beside.getByRole('button', { name: 'Focus branch' }).click();
  await expect(beside.locator('[data-text="Check in"]')).toBeVisible();
  await expect(beside.locator('[data-text="Plan"]')).toHaveClass(/is-muted/);
  await beside.getByRole('button', { name: 'Show all' }).click();
  await expect(beside.locator('[data-text="Check in"]')).toHaveCount(0);
  await expect(beside.locator('[data-text="Plan"]')).not.toHaveClass(/is-muted/);
  await expect(page.getByTestId('note-view')).toBeVisible();

  await page.getByRole('button', { name: 'Page actions', exact: true }).click();
  await page.getByTestId('ribbon-mind-map').click();
  await page.getByTestId('mind-map').locator('[data-text="Plan"] .mind-node-card').click();
  const dialog = page.getByRole('dialog', { name: 'Node content' });
  await expect(dialog).toContainText('A day in the mountains.');
  const preview = dialog.locator('app-reading');
  await expect(preview).toBeVisible();
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByTestId('mind-map')).toBeVisible();
});
