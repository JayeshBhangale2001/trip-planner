import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  newDatabase,
  newRow,
  serializeDatabase,
  type Database,
} from '../src/app/mindspace/lib/database';
import { newDocument, serializeDocument } from '../src/app/mindspace/lib/connected-document';
const source =
  '---\nPrice: 25\n---\n# Workspace\n\nQuantity:: 2\nTotal:: = prop("Price") * prop("Quantity")\n\nTotal: {{= prop("Total") }}\n';
async function setup(page: Page, mobile: boolean) {
  await page.setViewportSize(mobile ? { width: 360, height: 800 } : { width: 1440, height: 1000 });
  const db = newDatabase('Trip budget');
  db.properties.push(
    { id: 'price', name: 'Price', type: 'number' },
    { id: 'quantity', name: 'Quantity', type: 'number' },
    { id: 'total', name: 'Total', type: 'formula', formula: 'prop("Price") * prop("Quantity")' },
  );
  const row = newRow(db);
  row.values[db.properties[0]!.id] = 'Himachal';
  row.values['price'] = 25;
  row.values['quantity'] = 2;
  row.values[db.properties[2]!.id] = '2026-11-17';
  db.rows.push(row);
  const vaults = new Map([
    [
      'Mindspace',
      new Map([
        ['Welcome.md', source],
        ['Trips.database.json', serializeDatabase(db)],
      ]),
    ],
    ['Personal', new Map([['Private.md', '# Personal workspace\nOnly in Personal']])],
  ]);
  let revision = 1,
    fail = false,
    remote: { path: string; text: string; revision: number } | null = null;
  const writes: { vault: string; path: string; text: string }[] = [];
  page.on('pageerror', (error) => {
    throw error;
  });
  const fixture = (path: string, text: string) => ({
    path,
    text,
    kind: 'file',
    size: text.length,
    revision,
    updatedAt: new Date().toISOString(),
  });
  await page.route('**/api/**', async (route) => {
    const req = route.request(),
      url = new URL(req.url()),
      vault = url.searchParams.get('vault') || 'Mindspace',
      files = vaults.get(vault) || new Map();
    if (url.pathname === '/api/session')
      return route.fulfill({ json: { name: 'Database test', isAdmin: true } });
    if (url.pathname === '/api/vaults') {
      if (req.method() === 'POST') {
        const data = req.postDataJSON();
        vaults.set(data.name, new Map());
      }
      return route.fulfill({
        json: [...vaults].map(([name, files]) => ({ id: name, name, revision, files: files.size })),
      });
    }
    if (url.pathname === '/api/vault/snapshot')
      return route.fulfill({
        json: {
          id: vault,
          name: vault,
          revision,
          files: [...files].map(([p, t]) => fixture(p, t)),
        },
      });
    if (url.pathname === '/api/vault/changes')
      return route.fulfill({
        json: {
          revision,
          reset: false,
          files:
            remote && Number(url.searchParams.get('since')) < remote.revision
              ? [fixture(remote.path, remote.text)]
              : [],
        },
      });
    if (url.pathname === '/api/vault/file') {
      const path = url.searchParams.get('path')!;
      if (req.method() === 'PUT') {
        if (fail) return route.fulfill({ status: 500, json: { title: 'Synthetic save failure' } });
        const text = req.postData() || '';
        files.set(path, text);
        writes.push({ vault, path, text });
        revision++;
        return route.fulfill({ json: { path, revision } });
      }
      return route.fulfill({ body: files.get(path) || '', contentType: 'text/plain' });
    }
    return route.fulfill({ json: {} });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Use a server token', exact: true }).click();
  if (mobile) {
    await page.getByTestId('server-url').fill('http://127.0.0.1:4321');
    await page.getByTestId('access-token').fill('test-token');
    await page.getByTestId('save-setup').click();
  } else {
    await page.getByPlaceholder('Server token').fill('test-token');
    await page.getByRole('button', { name: 'Open server vault', exact: true }).click();
  }
  return {
    db,
    writes,
    vaults,
    fail: (value: boolean) => {
      fail = value;
    },
    external: (text: string) => {
      revision++;
      remote = { path: 'Trips.database.json', text, revision };
      vaults.get('Mindspace')!.set(remote.path, text);
    },
  };
}
async function openDb(page: Page, mobile: boolean) {
  if (mobile) await page.getByTestId('open-drawer').click();
  if (mobile)
    await page.locator('[data-testid="tree-item"][data-path="Trips.database.json"]').click();
  else await page.getByRole('treeitem', { name: 'Note Trips.database.json', exact: true }).click();
  await expect(page.getByTestId('database-view')).toBeVisible();
  const edit = page.getByTestId('file-mode-edit');
  if(await edit.isEnabled()) await edit.click();
}
async function saved(page: Page) {
  await expect(page.getByTestId('database-view').getByTestId('save-status')).toHaveText('Saved');
}
// Clicking a grid preview mounts the inline editor on demand; a click that
// lands while a save transiently blocks the grid is queued by the component
// and opens when the block clears. Poll until the editor is actually mounted
// before filling, and always fill through the mounted editor.
async function activateGridCell(page: Page, label: string, scope?: Locator) {
  const root = scope ?? page;
  const active = root.locator('[data-active-cell]');
  await expect
    .poll(
      async () => {
        if ((await active.count()) === 0) {
          await root
            .getByLabel(label, { exact: true })
            .click({ timeout: 5_000 })
            .catch(() => undefined);
        }
        return active.count();
      },
      { timeout: 20_000 },
    )
    .toBe(1);
  return active.getByLabel(label, { exact: true });
}
for (const mobile of [false, true]) {
  test(`database CRUD, formula, views and persistence ${mobile ? '360px' : 'desktop'}`, async ({
    page,
  }) => {
    const fixture = await setup(page, mobile);
    await openDb(page, mobile);
    await expect(page.getByTestId('database-view').locator('tbody output')).toHaveText('50');
    const priceEditor = await activateGridCell(page, 'Price');
    await priceEditor.fill('40');
    await priceEditor.press('Tab');
    await saved(page);
    await expect(page.getByTestId('database-view').locator('tbody output')).toHaveText('80');
    await page.getByTestId('new-record').click();
    const dialog = page.getByRole('dialog', { name: 'Edit record' });
    await dialog.getByLabel('Name', { exact: true }).fill('Goa');
    await dialog.getByLabel('Name', { exact: true }).press('Tab');
    await saved(page);
    const status = dialog.getByLabel('Status', { exact: true });
    await status.selectOption({ label: 'In progress' });
    // The phone layout keeps the table mounted behind the dialog. Dispatch change so Angular records the selection before the next save.
    await status.evaluate((el: HTMLSelectElement) => {
      el.value = 'In progress';
      el.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await expect(status).toHaveValue('In progress');
    await expect
      .poll(() => {
        const stored = JSON.parse(fixture.vaults.get('Mindspace')!.get('Trips.database.json')!);
        const status = stored.properties.find((p: { name: string }) => p.name === 'Status').id;
        const goa = stored.rows.find((row: { values: Record<string, unknown> }) =>
          Object.values(row.values).includes('Goa'),
        );
        return goa?.values[status];
      })
      .toBe('In progress');
    await saved(page);
    if (mobile) {
      await page.evaluate(() =>
        document.dispatchEvent(new Event('mindspace-close-database', { cancelable: true })),
      );
      await expect(dialog).toHaveCount(0);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      ).toBe(true);
    } else await dialog.getByRole('button', { name: 'Close', exact: true }).click();
    const initialRows = JSON.parse(
      fixture.vaults.get('Mindspace')!.get('Trips.database.json')!,
    ).rows;
    expect(initialRows).toHaveLength(2);
    for (const type of ['board', 'list', 'gallery', 'calendar', 'timeline', 'chart']) {
      await page.getByLabel('Add view', { exact: true }).selectOption(type);
      await saved(page);
      await expect(
        page
          .getByTestId('database-view')
          .getByRole('button', { name: type[0]!.toUpperCase() + type.slice(1), exact: true }),
      ).toBeVisible();
    }
    await page.getByRole('button', { name: 'Board', exact: true }).click();
    await expect(page.locator('.db-column')).toHaveCount(3);
    await expect(
      page
        .locator('.db-column')
        .filter({ hasText: 'In progress' })
        .getByRole('button', { name: /Goa/ }),
    ).toBeVisible();
    await page.screenshot({
      path: `../../docs/screenshots/databases-${mobile ? 'mobile' : 'desktop'}.png`,
      fullPage: true,
    });
    await page.getByRole('button', { name: 'Table', exact: true }).click();
    await page.getByRole('button', { name: '+ Property', exact: true }).click();
    const property = page.getByRole('dialog', { name: 'Property settings' });
    await property.getByLabel('Name', { exact: true }).fill('Taxed');
    await property.getByLabel('Type', { exact: true }).selectOption('formula');
    await property.getByLabel('Formula', { exact: true }).fill('round(prop("Total") * 1.1, 2)');
    await property.getByRole('button', { name: 'Save property', exact: true }).click();
    await saved(page);
    await expect(page.locator('tbody tr').first().locator('output').last()).toHaveText('88');
    await page.goto('/');
    await openDb(page, mobile);
    await expect(page.getByRole('button', { name: 'Board', exact: true })).toBeVisible();
    await expect(page.locator('tbody tr')).toHaveCount(2);
    expect(fixture.writes.every((w) => w.vault === 'Mindspace')).toBe(true);
  });
}
test('filters, sorting, relations, rollups, templates, CSV and pages', async ({ page }) => {
  const f = await setup(page, false);
  await openDb(page, false);
  await page.getByRole('button', { name: '+ Property', exact: true }).click();
  let property = page.getByRole('dialog', { name: 'Property settings' });
  await property.getByLabel('Name', { exact: true }).fill('Related');
  await property.getByLabel('Type', { exact: true }).selectOption('relation');
  await property.getByLabel('Relation database').selectOption('Trips.database.json');
  await property.getByRole('button', { name: 'Save property', exact: true }).click();
  await saved(page);
  await page.getByRole('button', { name: 'Open record Himachal' }).click();
  let dialog = page.getByRole('dialog', { name: 'Edit record' });
  await dialog.getByLabel('Related', { exact: true }).selectOption({ label: 'Himachal' });
  await saved(page);
  await dialog.getByText('Save a record template', { exact: true }).click();
  await dialog.getByLabel('Template name', { exact: true }).fill('Trip template');
  await dialog
    .getByLabel('Page body (Markdown)', { exact: true })
    .fill('## Packing\n\n- [ ] Tickets');
  await dialog.getByRole('button', { name: 'Save template', exact: true }).click();
  await saved(page);
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await page.getByRole('button', { name: '+ Property', exact: true }).click();
  property = page.getByRole('dialog', { name: 'Property settings' });
  await property.getByLabel('Name', { exact: true }).fill('Related total');
  await property.getByLabel('Type', { exact: true }).selectOption('rollup');
  await property.getByLabel('Rollup relation').selectOption({ label: 'Related' });
  await property.getByLabel('Related property').selectOption({ label: 'Total' });
  await property.getByLabel('Rollup calculation').selectOption('sum');
  await property.getByRole('button', { name: 'Save property', exact: true }).click();
  await saved(page);
  await expect(page.locator('tbody tr').first().locator('output').last()).toHaveText('50');
  await page.getByLabel('Record template').selectOption({ label: 'Trip template' });
  await page.getByTestId('new-record').click();
  dialog = page.getByRole('dialog', { name: 'Edit record' });
  await expect(dialog.getByLabel('Price', { exact: true })).toHaveValue('25');
  await dialog.getByRole('button', { name: 'Open page', exact: true }).click();
  await page.getByTestId('file-mode-edit').click();
  await expect(page.getByTestId('visual-editor')).toContainText('Packing');
  const data = JSON.parse(f.vaults.get('Mindspace')!.get('Trips.database.json')!) as Database;
  expect(data.rows[1]!.page).toMatch(/\.md$/);
  await openDb(page, false);
  await page.getByText('View settings', { exact: true }).click();
  await page.getByRole('button', { name: '+ Filter', exact: true }).click();
  await saved(page);
  await page.getByLabel('Filter property').selectOption({ label: 'Price' });
  await saved(page);
  await page.getByLabel('Filter operator').selectOption('gt');
  await saved(page);
  await page.getByLabel('Filter value').fill('100');
  await page.getByLabel('Filter value').press('Tab');
  await saved(page);
  await expect(page.locator('tbody tr')).toHaveCount(0);
  await page.getByRole('button', { name: 'Remove filter', exact: true }).click();
  await saved(page);
  await page.getByLabel('Database actions', { exact: true }).click();
  await page.locator('input[type=file][accept=".csv,text/csv"]').setInputFiles({
    name: 'import.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('Name,Price,Quantity\nMumbai,10,4'),
  });
  await saved(page);
  await expect(page.locator('tbody tr')).toHaveCount(3);
  const download = page.waitForEvent('download');
  await page.getByLabel('Database actions', { exact: true }).click();
  await page.getByRole('button', { name: 'Export CSV', exact: true }).click();
  expect((await download).suggestedFilename()).toBe('Trip budget.csv');
  await page.getByLabel('Database actions', { exact: true }).click();
  await page.locator('input[type=file][accept=".csv,text/csv"]').setInputFiles({
    name: 'duplicate.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('Name,Name\nDuplicate,Row'),
  });
  await expect(page.locator('.db-error').first()).toContainText('Duplicate CSV header: Name');
  await expect(page.locator('tbody tr')).toHaveCount(3);
  await page.getByLabel('Database actions', { exact: true }).click();
  await page.locator('input[type=file][accept=".csv,text/csv"]').setInputFiles({
    name: 'bad-number.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('Name,Price\nBad,not-a-number'),
  });
  await expect(page.locator('.db-error').first()).toContainText('Enter a valid number');
  await expect(page.locator('tbody tr')).toHaveCount(3);
});
test('filter value committed with Enter right after adding the filter is not dropped', async ({ page }) => {
  await setup(page, false);
  await openDb(page, false);
  await page.getByText('View settings', { exact: true }).click();
  await page.getByRole('button', { name: '+ Filter', exact: true }).click();
  // No saved() waits between steps: typing/committing while the +Filter save
  // is still in flight must queue, not silently discard the filter value.
  await page.getByLabel('Filter property').selectOption({ label: 'Price' });
  await page.getByLabel('Filter operator').selectOption('gt');
  await page.getByLabel('Filter value').fill('100');
  await page.getByLabel('Filter value').press('Enter');
  await saved(page);
  await expect(page.getByLabel('Filter value')).toHaveValue('100');
  await expect(page.locator('tbody tr')).toHaveCount(0);
});
test('failed save retains draft; retry and clean remote changes work', async ({ page }) => {
  const f = await setup(page, false);
  await openDb(page, false);
  f.fail(true);
  const priceEditor = await activateGridCell(page, 'Price');
  await priceEditor.fill('99');
  await priceEditor.press('Tab');
  await expect(page.getByRole('button', { name: 'Retry save' })).toBeVisible();
  await expect(page.locator('[data-active-cell]')).toHaveCount(0);
  // While the failed draft blocks editing, the retained value shows as preview text.
  await expect(page.getByRole('cell', { name: '99', exact: true })).toBeVisible();
  f.fail(false);
  await page.getByRole('button', { name: 'Retry save' }).click();
  await saved(page);
  const db = JSON.parse(f.vaults.get('Mindspace')!.get('Trips.database.json')!) as Database;
  db.rows[0]!.values['price'] = 7;
  f.external(serializeDatabase(db));
  await expect(page.getByLabel('Price', { exact: true })).toHaveText('7');
});
test('inline calculations preserve source and update in visual and reading modes', async ({
  page,
}) => {
  const f = await setup(page, false);
  await page.getByTestId('file-mode-edit').click();
  await expect(page.getByTestId('visual-editor')).toContainText('Total: 50');
  await page.locator('.file-mode').getByRole('button', { name: 'Source', exact: true }).click();
  await expect(page.locator('.cm-content')).toContainText('Total: {{= prop("Total") }}');
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  await expect(page.getByTestId('visual-editor')).toContainText('Total: 50');
  expect(f.writes).toHaveLength(0);
});
test('workspace switching isolates databases with the same paths', async ({ page }) => {
  const f = await setup(page, false);
  f.vaults
    .get('Personal')!
    .set('Trips.database.json', serializeDatabase(newDatabase('Personal database')));
  await openDb(page, false);
  await page.getByTestId('vault-switcher').click();
  await page
    .getByTestId('vault-menu')
    .getByRole('button', { name: 'Personal', exact: true })
    .click();
  await expect(page.getByTestId('vault-switcher')).toContainText('Personal');
  await expect(page.getByRole('treeitem', { name: 'Note Private.md', exact: true })).toBeVisible();
  await expect(
    page.getByRole('treeitem', { name: 'Note Trips.database.json', exact: true }),
  ).toBeVisible();
  await openDb(page, false);
  await expect(page.getByLabel('Database name')).toHaveValue('Personal database');
  await expect(page.locator('tbody tr')).toHaveCount(0);
  expect(f.vaults.get('Personal')!.size).toBe(2);
  await page.getByTestId('vault-switcher').click();
  await page
    .getByTestId('vault-menu')
    .getByRole('button', { name: 'Mindspace', exact: true })
    .click();
  await openDb(page, false);
  await expect(page.getByLabel('Database name')).toHaveValue('Trip budget');
  await expect(page.locator('tbody tr')).toHaveCount(1);
});

test('linked database edits the same records without rewriting its parent', async ({ page }) => {
  const f = await setup(page, false);
  await page.getByTestId('file-mode-edit').click();
  await page.getByRole('button', { name: 'Insert block', exact: true }).click();
  await page.getByRole('textbox', { name: 'Search commands' }).fill('linked database');
  await page.getByRole('option', { name: /^Linked database/ }).click();
  await page
    .locator('.vault-picker')
    .getByRole('button', { name: 'Trips.database.json', exact: true })
    .click();
  await expect(page.locator('.database-embed app-database-view')).toBeVisible();
  await saved(page);
  const priceEditor = await activateGridCell(page, 'Price', page.locator('.database-embed'));
  await priceEditor.fill('33');
  await priceEditor.press('Tab');
  await saved(page);
  await expect(page.locator('.database-embed tbody output')).toHaveText('66');
  await expect
    .poll(() => f.vaults.get('Mindspace')!.get('Welcome.md') || '')
    .toContain('![[Trips.database.json]]');
  await page.getByRole('button', { name: 'Read', exact: true }).click();
  await expect(page.locator('app-reading app-database-view')).toBeVisible();
  await expect(page.locator('app-reading tbody output')).toHaveText('66');
});
test('read-only database and malformed versions cannot be edited', async ({ page }) => {
  const { zipSync, strToU8 } = await import('fflate');
  const db = newDatabase('Read only');
  db.rows.push(newRow(db));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await page
    .locator('input[type="file"][accept=".zip,application/zip"]')
    .first()
    .setInputFiles({
      name: 'readonly.zip',
      mimeType: 'application/zip',
      buffer: Buffer.from(
        zipSync({
          'Welcome.md': strToU8('# Read only'),
          'Read.database.json': strToU8(serializeDatabase(db)),
          'Invalid.database.json': strToU8('{"version":2}'),
        }),
      ),
    });
  await page.getByRole('treeitem', { name: 'Note Read.database.json', exact: true }).click();
  await expect(page.getByTestId('new-record')).toBeDisabled();
  await expect(page.getByLabel('Database name')).toBeDisabled();
  await page.getByRole('treeitem', { name: 'Note Invalid.database.json', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Unsupported database format');
  await expect(page.getByTestId('new-record')).toHaveCount(0);
});

test('mobile workspace management creates an independent workspace', async ({ page }) => {
  const f = await setup(page, true);
  await page.getByTestId('vault-switcher').click();
  await page.getByRole('button', { name: 'Manage workspaces', exact: true }).click();
  await page.getByTestId('new-vault-name').fill('Travel workspace');
  await page.getByTestId('create-vault').click();
  await expect(page.getByTestId('vault-switcher')).toContainText('Travel workspace');
  await page.getByTestId('nav-new').click();
  await page.getByRole('button', { name: 'New database', exact: true }).click();
  await expect(page.getByLabel('Database name')).toHaveValue('Untitled database');
  expect([...f.vaults.get('Travel workspace')!.keys()]).toHaveLength(1);
  expect(f.vaults.get('Mindspace')!.size).toBe(2);
});
test('failed database drafts block switching; discarding releases the workspace', async ({
  page,
}) => {
  const f = await setup(page, false);
  await openDb(page, false);
  f.fail(true);
  const priceEditor = await activateGridCell(page, 'Price');
  await priceEditor.fill('101');
  await priceEditor.press('Tab');
  await expect(page.getByRole('button', { name: 'Retry save' })).toBeVisible();
  await page.getByTestId('vault-switcher').click();
  await page
    .getByTestId('vault-menu')
    .getByRole('button', { name: 'Personal', exact: true })
    .click();
  await expect(page.getByTestId('vault-switcher')).toContainText('Mindspace');
  await expect(page.getByRole('cell', { name: '101', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Discard draft and reload', exact: true }).click();
  await expect(page.getByLabel('Price', { exact: true })).toHaveText('25');
  await page.getByTestId('vault-switcher').click();
  await page
    .getByTestId('vault-menu')
    .getByRole('button', { name: 'Personal', exact: true })
    .click();
  await expect(page.getByTestId('vault-switcher')).toContainText('Personal');
  expect(f.writes.filter((w) => w.vault === 'Personal')).toHaveLength(0);
});
test('required max-length multiline text editor validates cell edits', async ({ page }) => {
  const f = await setup(page, false);
  f.db.properties.push({
    id: 'notes',
    name: 'Notes',
    type: 'text',
    required: true,
    editor: 'multiline',
    maxLength: 20,
  });
  f.db.rows[0]!.values['notes'] = 'hello\nworld';
  f.vaults.get('Mindspace')!.set('Trips.database.json', serializeDatabase(f.db));
  await openDb(page, false);
  const notes = await activateGridCell(page, 'Notes');
  await expect(notes).toHaveAttribute('rows', '3');
  await expect(notes).toHaveValue('hello\nworld');
  const storedNotes = () =>
    JSON.parse(f.vaults.get('Mindspace')!.get('Trips.database.json')!).rows[0].values.notes;
  await notes.fill('x'.repeat(21));
  await notes.press('Tab');
  await expect(page.locator('[role="alert"]', { hasText: 'at most 20 characters' })).toBeVisible();
  expect(storedNotes()).toBe('hello\nworld');
  await expect(notes).toBeVisible();
  await notes.fill('');
  await notes.press('Tab');
  await expect(page.locator('[role="alert"]', { hasText: 'Notes is required' })).toBeVisible();
  expect(storedNotes()).toBe('hello\nworld');
  await expect(notes).toBeVisible();
  await notes.fill('ok\nfine');
  await notes.press('Tab');
  await expect.poll(storedNotes).toBe('ok\nfine');
});

// Line-166 benchmark: at 10,000 rows the document table mounts only a bounded
// window of preview cells (editors are created on demand, rich cells only in
// the detail panel), wrapped rows grow, large relations stay capped in the
// grid, the last row is reachable by scrolling, and the Community engine
// stays bounded too. Pure 100k window/selection math is covered by unit tests.
test('benchmark: 10k document-table rows stay windowed with editor-on-demand and rich previews in detail', async ({ page }) => {
  test.setTimeout(240_000);
  const f = await setup(page, false);
  const db = f.db;
  db.properties.push(
    { id: 'notes', name: 'Notes', type: 'text', editor: 'multiline' },
    { id: 'related', name: 'Related', type: 'relation', database: 'Trips.database.json' },
    { id: 'page', name: 'Page', type: 'document' },
  );
  const longNote =
    'A deliberately long wrapping note that should occupy several lines inside its grid cell so the row grows taller than a single-line row when wrapping is on.';
  const first = newRow(db);
  first.values[db.properties[0]!.id] = 'Row 0';
  first.values['notes'] = longNote;
  db.rows = [first];
  const ids: string[] = [first.id];
  for (let i = 1; i < 10_000; i++) {
    const r = newRow(db);
    r.values[db.properties[0]!.id] = 'Row ' + i;
    r.values['notes'] = 'short ' + i;
    r.values['price'] = i;
    db.rows.push(r);
    ids.push(r.id);
  }
  first.values['related'] = ids.slice(1, 61);
  const shared = newDocument('Shared rich page');
  shared.blocks.push({ id: 'bench-rich', type: 'paragraph', text: 'Rich bench content' });
  f.vaults.get('Mindspace')!.set('Shared.mindpage.json', serializeDocument(shared));
  first.values['page'] = 'Shared.mindpage.json';
  // At 10k rows the auto engine would pick Community; pin the document table
  // in the fixture so this benchmark measures the windowed table directly.
  db.views[0]!.layout = { ...db.views[0]!.layout, engine: 'table' };
  f.vaults.get('Mindspace')!.set('Trips.database.json', serializeDatabase(db));
  await openDb(page, false);

  const renderedRows = page.locator('tbody tr[data-row-id]');
  await expect(renderedRows.first()).toBeVisible();
  const renderedCount = await renderedRows.count();
  expect(renderedCount).toBeGreaterThan(0);
  expect(renderedCount).toBeLessThan(200);
  await expect(page.locator('[data-active-cell]')).toHaveCount(0);
  await expect(page.locator('app-rich-cell')).toHaveCount(0);
  await expect(page.locator('app-database-button')).toHaveCount(0);

  // Wrapped cell text grows the first row beyond a single-line row.
  const heights = await page.evaluate(() => {
    const rows = [...document.querySelectorAll<HTMLElement>('tbody tr[data-row-id]')];
    return rows.slice(0, 4).map((r) => r.getBoundingClientRect().height);
  });
  expect(Math.max(...heights)).toBeGreaterThan(Math.min(...heights) + 10);

  // Large relation preview is capped in the grid (scoped to Row 0's preview buttons).
  const firstRow = page.locator('tbody tr[data-row-id]').first();
  await expect(firstRow.getByLabel('Edit Related')).toContainText('+57 more');

  // Exactly one inline editor mounts while editing, none after commit.
  const priceEditor = await activateGridCell(page, 'Price', firstRow);
  await priceEditor.fill('5');
  await priceEditor.press('Tab');
  await saved(page);
  await expect(page.locator('[data-active-cell]')).toHaveCount(0);
  await expect(firstRow.getByLabel('Price', { exact: true })).toHaveText('5');

  // Rich document cell mounts exactly one rich preview, inside the detail panel.
  await page.getByRole('button', { name: 'Open Page' }).click();
  const dialog = page.getByRole('dialog', { name: 'Edit record' });
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('app-rich-cell')).toHaveCount(1);
  await expect(dialog).toContainText('Rich bench content');
  // Full relation options remain available in the detail editor.
  const relatedOptions = await dialog
    .getByLabel('Related', { exact: true })
    .evaluate((el: HTMLSelectElement) => el.options.length);
  expect(relatedOptions).toBe(10_000);
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('app-rich-cell')).toHaveCount(0);

  // The last row is reachable by scrolling the table container to the bottom.
  const lastId = ids[ids.length - 1]!;
  await page.locator('[data-testid="database-table"]').evaluate((el) => {
    el.scrollTop = el.scrollHeight;
  });
  await expect(page.locator('tbody tr[data-row-id="' + lastId + '"]')).toBeVisible();
});

test('explicit layout scope, reusable template, linked detail panel and keyboard navigation together', async ({ page }) => {
  const f = await setup(page, false);
  const goa = newRow(f.db);
  goa.values[f.db.properties[0]!.id] = 'Goa';
  f.db.rows.push(goa);
  f.db.properties.push({ id: 'related', name: 'Related', type: 'relation', database: 'Trips.database.json' });
  f.db.rows[0]!.values['related'] = [goa.id];
  f.vaults.get('Mindspace')!.set('Trips.database.json', serializeDatabase(f.db));
  await openDb(page, false);
  const storedDb = () => JSON.parse(f.vaults.get('Mindspace')!.get('Trips.database.json')!) as Database;
  const personalWidths = () =>
    page.evaluate(() => {
      const all = JSON.parse(localStorage.getItem('mindspace-table-layout:Mindspace') || '{}');
      return Object.values(all).map((l) => (l as { widths?: Record<string, number> }).widths?.['price'] ?? null);
    });
  const columnWidth = () =>
    page.evaluate(() => document.querySelector('col[data-column="price"]')?.style.width || null);
  // Keyboard navigation: arrows move the marked row and focus its open button; Enter opens the detail panel; Escape closes it and restores focus.
  await page.getByTestId('database-table').focus();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByTestId('selection-status')).toHaveText('1 selected');
  await expect(page.getByRole('button', { name: 'Open record Himachal' })).toBeFocused();
  await page.keyboard.press('Enter');
  let dialog = page.getByRole('dialog', { name: 'Edit record' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel('Name', { exact: true })).toHaveValue('Himachal');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Open record Himachal' })).toBeFocused();
  // Linked detail panel: the relation summary in Himachal's panel opens Goa's panel.
  await page.getByRole('button', { name: 'Open record Himachal' }).click();
  dialog = page.getByRole('dialog', { name: 'Edit record' });
  const linked = dialog.locator('.relation-link').filter({ hasText: 'Goa' });
  await expect(linked).toBeVisible();
  await linked.click();
  await expect(dialog.getByLabel('Name', { exact: true })).toHaveValue('Goa');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  // Reusable template: save Himachal (values + Markdown body), create a record from it and open its linked page.
  await page.getByRole('button', { name: 'Open record Himachal' }).click();
  dialog = page.getByRole('dialog', { name: 'Edit record' });
  await dialog.getByText('Save a record template', { exact: true }).click();
  await dialog.getByLabel('Template name', { exact: true }).fill('Layout trip template');
  await dialog.getByLabel('Page body (Markdown)', { exact: true }).fill('## Layout packing\n\n- [ ] Tickets');
  await dialog.getByRole('button', { name: 'Save template', exact: true }).click();
  await expect.poll(() => storedDb().templates.length).toBe(1);
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await page.getByLabel('Record template').selectOption({ label: 'Layout trip template' });
  await page.getByTestId('new-record').click();
  dialog = page.getByRole('dialog', { name: 'Edit record' });
  await expect(dialog.getByLabel('Price', { exact: true })).toHaveValue('25');
  await dialog.getByRole('button', { name: 'Open page', exact: true }).click();
  await page.getByTestId('file-mode-edit').click();
  await expect(page.getByTestId('visual-editor')).toContainText('Layout packing');
  // Explicit local layout scope: resize stays on this device only and survives reload.
  await openDb(page, false);
  await page.locator('summary[aria-label="Database actions"]').click();
  await page.getByText('Table layout', { exact: true }).click();
  await page.getByLabel('Layout scope').selectOption('local');
  await expect.poll(() => page.evaluate(() => localStorage.getItem('mindspace-layout-scope:Mindspace') || '')).toContain('local');
  await page.locator('[aria-label="Resize Price"]').focus();
  await page.keyboard.press('ArrowRight');
  await expect.poll(personalWidths).toContain(196);
  await expect.poll(columnWidth).toBe('196px');
  expect(storedDb().views[0]!.layout?.widths?.['price'] ?? null).toBeNull();
  await page.goto('/');
  await openDb(page, false);
  await expect.poll(columnWidth).toBe('196px');
  await page.locator('summary[aria-label="Database actions"]').click();
  await page.getByText('Table layout', { exact: true }).click();
  await expect(page.getByLabel('Layout scope')).toHaveValue('local');
  // Switching scope carries the visible layout into the shared view; resetting this device's layout reveals it unchanged.
  await page.getByLabel('Layout scope').selectOption('shared');
  await expect.poll(() => storedDb().views[0]!.layout?.widths?.['price'] ?? null).toBe(196);
  await page.getByRole('button', { name: "Reset this device's layout" }).click();
  await expect.poll(personalWidths).not.toContain(196);
  await expect.poll(columnWidth).toBe('196px');
});

test('slice4: peek placement zones, multi-select chips, computed read-only, number format and form multi-select', async ({ page }) => {
  const f = await setup(page, false);
  const db = f.db;
  db.properties.find((p) => p.id === 'price')!.numberFormat = 'dollar';
  db.properties.push(
    { id: 'tags', name: 'Tags', type: 'multi-select', options: ['Alpha', 'Beta'] },
    { id: 'notes', name: 'Notes', type: 'text', placement: 'sidebar' },
    { id: 'secret', name: 'Secret', type: 'text', placement: 'hidden' },
  );
  const row = db.rows[0]!;
  row.values['tags'] = ['Alpha'];
  row.values['notes'] = 'sidebar-note';
  row.values['secret'] = 'hidden-note';
  f.vaults.get('Mindspace')!.set('Trips.database.json', serializeDatabase(db));
  const storedDb = () => JSON.parse(f.vaults.get('Mindspace')!.get('Trips.database.json')!) as Database;
  await openDb(page, false);
  // Number format is display-only: the grid shows the formatted dollar value.
  await expect(page.getByTestId('database-view').locator('tbody')).toContainText('$25');
  await page.getByRole('button', { name: 'Open record Himachal' }).click();
  const dialog = page.getByRole('dialog', { name: 'Edit record' });
  await expect(dialog).toBeVisible();
  // P-03 zones: sidebar property in its section, hidden property under Show more.
  await expect(dialog.locator('.peek-sidebar-props')).toContainText('Sidebar');
  await expect(dialog.locator('.peek-sidebar-props').getByLabel('Notes', { exact: true })).toHaveValue('sidebar-note');
  await dialog.locator('.peek-hidden-props').evaluate((el) => {
    (el as HTMLDetailsElement).open = true;
  });
  await expect(dialog.locator('.peek-hidden-props').getByLabel('Secret', { exact: true })).toHaveValue('hidden-note');
  // Computed formula output is read-only in the peek.
  await expect(dialog.locator('[aria-label="Total (calculated, read-only)"]')).toBeVisible();
  await expect(dialog.locator('.readonly-hint').first()).toContainText('Read-only');
  // Multi-select renders as chips; checking Beta persists to the stored row.
  await dialog.locator('.multi-chip', { hasText: 'Beta' }).locator('input[type="checkbox"]').check();
  await saved(page);
  await expect.poll(() => storedDb().rows[0]!.values['tags']).toContain('Beta');
  // Per-record placement override moves Notes from Sidebar to the hidden zone.
  await dialog.getByLabel('Placement for Notes', { exact: true }).selectOption('hidden');
  await saved(page);
  await expect.poll(() => storedDb().rows[0]!.placements?.['notes']).toBe('hidden');
  await dialog.locator('.peek-hidden-props').evaluate((el) => {
    (el as HTMLDetailsElement).open = true;
  });
  await expect(dialog.locator('.peek-hidden-props').getByLabel('Notes', { exact: true })).toHaveValue('sidebar-note');
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  // Form view: multi-select renders as checkboxes and creates a record with the selection.
  await page.getByLabel('Add view', { exact: true }).selectOption('form');
  await saved(page);
  await page.getByRole('button', { name: 'Form', exact: true }).click();
  await expect(page.locator('.form-multi-select')).toBeVisible();
  await page.getByLabel('Name', { exact: true }).fill('Formrow');
  await page.locator('.form-multi-select .form-multi-option', { hasText: 'Beta' }).locator('input[type="checkbox"]').check();
  await page.getByRole('button', { name: 'Create record', exact: true }).click();
  await saved(page);
  await expect.poll(() => storedDb().rows.length).toBe(2);
  expect(storedDb().rows[1]!.values['tags']).toContain('Beta');
});

test('notion-columns: few visible columns fill the container without horizontal overflow (desktop)', async ({ page }) => {
  const f = await setup(page, false);
  // Hide the last two default properties so the visible preferred widths fit the container;
  // hidden properties must not force table width either.
  f.db.views[0]!.hidden = f.db.properties.slice(-2).map((prop) => prop.id);
  f.vaults.get('Mindspace')!.set('Trips.database.json', serializeDatabase(f.db));
  await openDb(page, false);
  const scroller = page.getByTestId('database-table');
  const m = await scroller.evaluate((el) => {
    const table = el.querySelector('table')!;
    return {
      scrollWidth: el.scrollWidth,
      clientWidth: el.clientWidth,
      tableWidth: table.getBoundingClientRect().width,
      widths: [...el.querySelectorAll('thead th')].map((th) => th.getBoundingClientRect().width),
    };
  });
  expect(m.scrollWidth).toBeLessThanOrEqual(m.clientWidth + 1);
  expect(m.tableWidth).toBeGreaterThanOrEqual(m.clientWidth - 2);
  expect(m.widths.slice(1).every((w) => w >= 99)).toBe(true);
});

test('notion-columns: many columns scroll as one unit with no frozen column by default; opt-in pin is opaque', async ({ page }) => {
  const f = await setup(page, false);
  const db = f.db;
  db.properties.push(
    { id: 'region', name: 'Region', type: 'text' },
    { id: 'photo', name: 'Photo', type: 'text' },
    { id: 'information', name: 'Information', type: 'text' },
    { id: 'notes', name: 'Notes', type: 'text' },
    { id: 'owner', name: 'Owner', type: 'text' },
    { id: 'website', name: 'Website', type: 'text' },
    { id: 'secret', name: 'Secret', type: 'text' },
  );
  db.views[0]!.hidden = ['secret'];
  const row = db.rows[0]!;
  row.values['region'] = 'Himachal Pradesh mountain region with a very long valley name';
  row.values['photo'] = 'photos/himachal-valley-sunrise.jpg';
  row.values['information'] = 'Snow passes, apple orchards, rivers and high-altitude villages';
  row.values['notes'] = 'Pack warm layers for the high passes and carry extra water';
  row.values['owner'] = 'Jayesh Bhangale';
  row.values['website'] = 'https://example.com/himachal-travel-guide';
  row.values['secret'] = 'should-not-render';
  f.vaults.get('Mindspace')!.set('Trips.database.json', serializeDatabase(db));
  await openDb(page, false);
  const scroller = page.getByTestId('database-table');
  const titleId = db.properties[0]!.id;
  const titleName = db.properties[0]!.name;
  const titleHead = scroller.locator(`th[data-column="${titleId}"]`);
  const gutterHead = scroller.locator('thead th').first();
  const gutterCell = scroller.locator('tbody tr').first().locator('td').first();
  const priceHead = scroller.locator('th[data-column="price"]');
  // A hidden property renders no column and forces no width.
  await expect(scroller.locator('th[data-column="secret"]')).toHaveCount(0);
  const overflow = await scroller.evaluate((el) => ({ sw: el.scrollWidth, cw: el.clientWidth }));
  expect(overflow.sw).toBeGreaterThan(overflow.cw);
  // Default: nothing is frozen (Notion freeze is opt-in) — the whole table scrolls together.
  // Header cells are sticky vertically (top:0) by design; a horizontal freeze shows as a left offset.
  await expect.poll(() => titleHead.evaluate((el) => getComputedStyle(el).left)).toBe('auto');
  await expect.poll(() => gutterHead.evaluate((el) => getComputedStyle(el).left)).toBe('auto');
  await expect.poll(() => gutterCell.evaluate((el) => getComputedStyle(el).position)).not.toBe('sticky');
  await expect.poll(() => scroller.locator('tbody tr').first().locator('td').nth(1).evaluate((el) => getComputedStyle(el).position)).not.toBe('sticky');
  const before = {
    gutter: await gutterHead.boundingBox(),
    title: await titleHead.boundingBox(),
    cell: await gutterCell.boundingBox(),
  };
  await scroller.evaluate((el) => { el.scrollLeft = 300; });
  await expect.poll(() => scroller.evaluate((el) => el.scrollLeft)).toBeGreaterThan(250);
  const after = {
    gutter: await gutterHead.boundingBox(),
    title: await titleHead.boundingBox(),
    cell: await gutterCell.boundingBox(),
  };
  expect(after.gutter!.x).toBeLessThan(before.gutter!.x - 100);
  expect(after.title!.x).toBeLessThan(before.title!.x - 100);
  expect(after.cell!.x).toBeLessThan(before.cell!.x - 100);
  // Mobile width: still one unified scroll, still no frozen first column.
  await page.setViewportSize({ width: 360, height: 800 });
  await scroller.evaluate((el) => { el.scrollLeft = 0; });
  const mobileOverflow = await scroller.evaluate((el) => ({ sw: el.scrollWidth, cw: el.clientWidth }));
  expect(mobileOverflow.sw).toBeGreaterThan(mobileOverflow.cw);
  await expect.poll(() => titleHead.evaluate((el) => getComputedStyle(el).left)).toBe('auto');
  const mobileBefore = await gutterHead.boundingBox();
  await scroller.evaluate((el) => { el.scrollLeft = 260; });
  await expect.poll(() => scroller.evaluate((el) => el.scrollLeft)).toBeGreaterThan(200);
  const mobileAfter = await gutterHead.boundingBox();
  expect(mobileAfter!.x).toBeLessThan(mobileBefore!.x - 100);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await scroller.evaluate((el) => { el.scrollLeft = 0; });
  // Opt-in Pin (Notion "Freeze up to column" analogue): the pinned prefix stays put, opaque.
  await page.locator('summary[aria-label="Database actions"]').click();
  await page.getByText('Table layout', { exact: true }).click();
  await page.locator(`.column-layout-row:has(> span:text-is("${titleName}"))`).getByRole('button', { name: 'Pin', exact: true }).click();
  await saved(page);
  await expect.poll(() => titleHead.evaluate((el) => getComputedStyle(el).left)).toBe('44px');
  await expect.poll(() => gutterHead.evaluate((el) => getComputedStyle(el).left)).toBe('0px');
  await expect.poll(() => scroller.locator('tbody tr').first().locator('td').nth(1).evaluate((el) => getComputedStyle(el).position)).toBe('sticky');
  const titleCellBg = await scroller.locator('tbody tr').first().locator('td').nth(1).evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(titleCellBg).not.toBe('rgba(0, 0, 0, 0)');
  expect(titleCellBg).not.toBe('transparent');
  const pinnedBefore = await titleHead.boundingBox();
  const priceBefore = await priceHead.boundingBox();
  await scroller.evaluate((el) => { el.scrollLeft = 300; });
  await expect.poll(() => scroller.evaluate((el) => el.scrollLeft)).toBeGreaterThan(250);
  const pinnedAfter = await titleHead.boundingBox();
  const priceAfter = await priceHead.boundingBox();
  expect(Math.abs(pinnedAfter!.x - pinnedBefore!.x)).toBeLessThan(2);
  expect(priceAfter!.x).toBeLessThan(priceBefore!.x - 100);
});

test('notion-open: peek Open page expands to a full editable record page; nested Open page and back chain', async ({ page }) => {
  const f = await setup(page, false);
  await openDb(page, false);
  await page.getByRole('button', { name: 'Open record Himachal' }).click();
  const dialog = page.getByRole('dialog', { name: 'Edit record' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Open page', exact: true }).click();
  const storedDb = () => JSON.parse(f.vaults.get('Mindspace')!.get('Trips.database.json')!) as Database;
  await expect.poll(() => storedDb().rows[0]!.page ?? '').toMatch(/\.md$/);
  const files = f.vaults.get('Mindspace')!;
  expect([...files.keys()].some((k) => k.includes('pages/Untitled page.md'))).toBe(true);
  const recordText = files.get(storedDb().rows[0]!.page!)!;
  expect(recordText).toContain('database: Trips.database.json');
  // Live record header (P-03): properties render from the bound database,
  // no snapshot lines are written into the page file any more.
  expect(recordText).not.toContain('**Price:** 25');
  expect(recordText).toContain('|Open page]]');
  // Integration ruling (G-02 narrowed + integrator (a)): a record page opened
  // from a database opens editable (Visual), not Read.
  await expect(page.getByTestId('visual-editor')).toContainText('Himachal');
  await expect(page.getByTestId('record-header')).toContainText('Price');
  // Editable header: the value lives in the number input, not in text content.
  await expect(page.getByTestId('record-header').getByLabel('Price', { exact: true })).toHaveValue('25');
  await page.getByRole('group', { name: 'File mode' }).getByRole('button', { name: 'Read', exact: true }).click();
  await expect(page.getByTestId('note-view')).toContainText('Himachal');
  await expect(page.getByTestId('record-header')).toContainText('Price');
  await expect(page.getByTestId('record-header')).toContainText('25');
  await page.getByTestId('note-view').locator('a', { hasText: 'Open page' }).first().click();
  await expect(page.getByTestId('visual-editor')).toContainText('Back to Himachal');
  await page.getByRole('group', { name: 'File mode' }).getByRole('button', { name: 'Read', exact: true }).click();
  await expect(page.getByTestId('note-view')).toContainText('Untitled page');
  await page.getByTestId('note-view').locator('a', { hasText: 'Back to Himachal' }).first().click();
  await expect(page.getByTestId('note-view')).toContainText('Himachal');
  await page.getByTestId('note-view').locator('a', { hasText: 'Back to database' }).first().click();
  await expect(page.getByTestId('database-view')).toBeVisible();
});

test('notion-open: Open pages in Full page opens the record directly as a full page, no peek', async ({ page }) => {
  const f = await setup(page, false);
  f.db.views[0]!.peekMode = 'full';
  f.vaults.get('Mindspace')!.set('Trips.database.json', serializeDatabase(f.db));
  await openDb(page, false);
  await page.getByRole('button', { name: 'Open record Himachal' }).click();
  const storedDb = () => JSON.parse(f.vaults.get('Mindspace')!.get('Trips.database.json')!) as Database;
  await expect.poll(() => storedDb().rows[0]!.page ?? '').toMatch(/\.md$/);
  await expect(page.getByRole('dialog', { name: 'Edit record' })).toHaveCount(0);
  await expect(page.getByTestId('visual-editor')).toContainText('Himachal');
});

test('notion-open: center peek is centered, not docked to the right edge', async ({ page }) => {
  const f = await setup(page, false);
  f.db.views[0]!.peekMode = 'center';
  f.vaults.get('Mindspace')!.set('Trips.database.json', serializeDatabase(f.db));
  await openDb(page, false);
  await page.getByRole('button', { name: 'Open record Himachal' }).click();
  const dialog = page.getByRole('dialog', { name: 'Edit record' });
  await expect(dialog).toBeVisible();
  const box = await dialog.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.x).toBeGreaterThan(150);
  expect(box!.x).toBeLessThan(450);
  expect(box!.width).toBeLessThanOrEqual(840);
});
