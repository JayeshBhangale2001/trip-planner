import { test, expect, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import {
  newDocument,
  serializeDocument,
  type ConnectedDocument,
} from '../src/app/mindspace/lib/connected-document';
import { newDatabase, newRow, serializeDatabase } from '../src/app/mindspace/lib/database';
async function setup(page: Page, mobile: boolean, count = 2) {
  await page.route('https://tile.openstreetmap.org/**', (r) => r.abort());
  await page.setViewportSize(mobile ? { width: 360, height: 800 } : { width: 1440, height: 1000 });
  const db = newDatabase('Places'),
    name = db.properties[0]!.id;
  db.properties.push(
    { id: 'cost', name: 'Cost', type: 'number' },
    { id: 'lat', name: 'Latitude', type: 'number' },
    { id: 'lon', name: 'Longitude', type: 'number' },
    { id: 'notes', name: 'Session notes', type: 'document' },
    {
      id: 'apply',
      name: 'Apply cost',
      type: 'button',
      action: { page: 'Trip.mindpage.json', id: 'apply-cost', label: 'Apply cost' },
    },
  );
  for (let i = 0; i < count; i++) {
    const row = newRow(db);
    row.values = {
      [name]: i === 0 ? 'Srinagar' : 'Leh ' + i,
      cost: 100,
      lat: 34 + (i % 5),
      lon: 75 + (i % 7),
    };
    db.rows.push(row);
  }
  const d = newDocument('Connected trip');
  d.properties = { Quantity: 2, Price: 25 };
  d.bindings = { places: 'Places.database.json' };
  d.blocks = [
    { id: 'intro', type: 'paragraph', text: 'Plan a thoughtful trip.' },
    { id: 'quantity', type: 'control', property: 'Quantity', control: 'number', text: 'Days' },
    {
      id: 'total',
      type: 'formula',
      property: 'Total',
      expression: 'prop("Price") * prop("Quantity")',
    },
    { id: 'count', type: 'formula', property: 'Place count', expression: 'prop("places.Count")' },
    { id: 'add', type: 'button', action: 'add-day', text: 'Add a day' },
    { id: 'log', type: 'button', action: 'log-place', text: 'Shortlist place' },
    {
      id: 'html',
      type: 'html',
      text: 'Trip card',
      source:
        '<h3>Trip summary</h3><p data-ms-property="Total"></p><button data-ms-action="add-day">Add day from HTML</button><script>parent.location="https://evil.invalid"</script>',
    },
    { id: 'component', type: 'component', component: 'card' },
    { id: 'map', type: 'map', binding: 'places', text: 'India places' },
    { id: 'chart', type: 'chart', binding: 'places', property: 'cost' },
  ];
  d.actions = [
    {
      id: 'add-day',
      label: 'Add day',
      operations: [
        { kind: 'set-property', property: 'Quantity', expression: 'prop("Quantity") + 1' },
      ],
    },
    {
      id: 'log-place',
      label: 'Shortlist place',
      target: 'Places.database.json',
      operations: [{ kind: 'create-row', values: { [name]: 'My new place', cost: 20 } }],
    },
  ];
  d.components = [
    {
      id: 'card',
      name: 'Trip card',
      version: 1,
      source:
        '<Card><Heading>Travel budget</Heading><Value property="Total" /><Button action="add-day">Add day from React</Button></Card>',
      fallback: 'Unavailable',
    },
  ];
  d.actions.push({
    id: 'apply-cost',
    label: 'Apply cost',
    target: 'Places.database.json',
    operations: [{ kind: 'update-row', values: { cost: 222 } }],
  });
  const files = new Map([
      ['Welcome.md', '# Welcome'],
      ['Trip.mindpage.json', serializeDocument(d)],
      ['Places.database.json', serializeDatabase(db)],
    ]),
    writes: { path: string; text: string }[] = [];
  let fail = false;
  await page.route('**/api/**', (r) => {
    const req = r.request(),
      u = new URL(req.url()),
      p = u.pathname,
      vault = { id: 'test', name: 'Explore', displayName: 'Explore', revision: 1 };
    if (p === '/api/auth/ready') return r.fulfill({ json: { enabled: false, ready: false } });
    if (p === '/api/session') return r.fulfill({ json: { name: 'Test', isAdmin: true } });
    if (p === '/api/vaults') return r.fulfill({ json: [{ ...vault, files: files.size }] });
    if (p === '/api/vault/snapshot')
      return r.fulfill({
        json: {
          ...vault,
          files: [...files].map(([path, text]) => ({
            path,
            text,
            revision: 1,
            kind: 'file',
            size: text.length,
          })),
        },
      });
    if (p === '/api/vault/changes')
      return r.fulfill({ json: { revision: 1, reset: false, files: [] } });
    if (p === '/api/vault/file' && req.method() === 'PUT') {
      if (fail) return r.fulfill({ status: 503, json: { title: 'Save unavailable' } });
      const path = u.searchParams.get('path')!,
        text = req.postData()!;
      files.set(path, text);
      writes.push({ path, text });
      return r.fulfill({ json: { path, revision: writes.length + 1 } });
    }
    return r.fulfill({ json: {} });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Use a server token', exact: true }).click();
  if (mobile) {
    await page.getByTestId('server-url').fill('http://127.0.0.1:4321');
    await page.getByTestId('access-token').fill('test');
    await page.getByTestId('save-setup').click();
  } else {
    await page.getByPlaceholder('Server token').fill('test');
    await page.getByRole('button', { name: 'Open server vault', exact: true }).click();
  }
  const open = async (path: string) => {
    if (mobile) await page.getByTestId('open-drawer').click();
    else if (await page.locator('.sidebar-rail').count())
      await page.getByRole('button', { name: 'Show pages sidebar' }).click();
    await page
      .locator(
        `${mobile ? '[data-testid="tree-item"]' : 'app-explorer [data-path]'}[data-path="${path}"]`,
      )
      .click();
  };
  return { open, files, writes, fail: () => (fail = true), recover: () => (fail = false) };
}
for (const mobile of [false, true]) {
  test(`connected read controls, actions, HTML and React ${mobile ? 'phone' : 'desktop'}`, async ({
    page,
  }) => {
    const a = await setup(page, mobile);
    await a.open('Trip.mindpage.json');
    const surface = page.getByTestId('connected-document');
    await expect(
      surface.getByRole('heading', { name: 'Connected trip', exact: true }),
    ).toBeVisible();
    await expect(surface.getByLabel('Total', { exact: true })).toHaveText('50');
    await expect(surface.getByLabel('Place count', { exact: true })).toHaveText('2');
    expect(a.writes).toHaveLength(0);
    await surface.getByRole('spinbutton', { name: 'Days' }).fill('3');
    await expect(surface.getByLabel('Total', { exact: true })).toHaveText('75');
    await surface.getByRole('button', { name: 'Add a day', exact: true }).click();
    await expect(surface.getByLabel('Total', { exact: true })).toHaveText('100');
    await surface.getByRole('button', { name: 'Shortlist place', exact: true }).click();
    await expect(surface.getByLabel('Place count', { exact: true })).toHaveText('3');
    expect(JSON.parse(a.files.get('Places.database.json')!).rows).toHaveLength(3);
    const frame = page.frameLocator('iframe[title="Trip card"]');
    await expect(frame.locator('[data-ms-property]')).toHaveText('100');
    await frame.getByRole('button', { name: 'Add day from HTML' }).click();
    await expect(surface.getByLabel('Total', { exact: true })).toHaveText('125');
    await surface.getByRole('button', { name: 'Add day from React' }).click();
    await expect(surface.getByLabel('Total', { exact: true })).toHaveText('150');
    await expect(surface.getByText('Travel budget', { exact: true })).toBeVisible();
    await surface.getByLabel('Selected place', { exact: true }).selectOption({ label: 'Srinagar' });
    await expect(surface.locator('.map-place-card')).toContainText('Srinagar');
    mkdirSync('../../docs/screenshots', { recursive: true });
    await page.screenshot({
      path: `../../docs/screenshots/connected-documents-${mobile ? 'mobile' : 'desktop'}.png`,
      fullPage: false,
    });
    await page.goto('/');
    await a.open('Trip.mindpage.json');
    await expect(
      page.getByTestId('connected-document').getByLabel('Total', { exact: true }),
    ).toHaveText('150');
  });
  test(`connected editing and failed saves retain content ${mobile ? 'phone' : 'desktop'}`, async ({
    page,
  }) => {
    const a = await setup(page, mobile);
    await a.open('Trip.mindpage.json');
    await page.getByTestId('file-mode-edit').click();
    const surface = page.getByTestId('connected-document');
    await surface.getByRole('textbox', { name: 'Page title', exact: true }).fill('Trip revised');
    await expect
      .poll(() => JSON.parse(a.files.get('Trip.mindpage.json')!).title)
      .toBe('Trip revised');
    await surface.getByRole('button', { name: '+ Insert block' }).click();
    await surface.getByRole('menuitem', { name: 'Text', exact: true }).click();
    const editor = surface.locator('.ProseMirror[contenteditable=true]').last();
    await editor.fill('A new paragraph');
    await expect.poll(() => a.files.get('Trip.mindpage.json')!).toContain('A new paragraph');
    a.fail();
    await editor.fill('Keep this failed draft');
    await expect(page.getByRole('alert')).toContainText('draft');
    await page
      .getByRole('group', { name: 'File mode' })
      .getByRole('button', { name: 'Read', exact: true })
      .click();
    await expect(editor).toHaveAttribute('contenteditable', 'true');
    await expect(editor).toContainText('Keep this failed draft');
    await a.open('Welcome.md');
    await a.open('Trip.mindpage.json');
    await expect(page.getByTestId('connected-document')).toContainText('Keep this failed draft');
    a.recover();
    await page.getByRole('button', { name: 'Retry save', exact: true }).click();
    await expect.poll(() => a.files.get('Trip.mindpage.json')!).toContain('Keep this failed draft');
  });
  test(`saved table layout and working links ${mobile ? 'phone' : 'desktop'}`, async ({ page }) => {
    const a = await setup(page, mobile);
    await a.open('Places.database.json');
    await page.getByTestId('file-mode-edit').click();
    await page.locator('summary[aria-label="Database actions"]').click();
    await page.getByText('Table layout', { exact: true }).click();
    await page.getByLabel('Row density', { exact: true }).selectOption('tall');
    await expect
      .poll(() => JSON.parse(a.files.get('Places.database.json')!).views[0].layout?.density)
      .toBe('tall');
    const handle = page.getByRole('separator', { name: 'Resize Name', exact: true });
    await handle.focus();
    await handle.press('ArrowRight');
    await expect(handle).toHaveAttribute('aria-valuenow', '276');
    await expect
      .poll(() => JSON.parse(a.files.get('Places.database.json')!).views[0].layout?.widths)
      .toMatchObject({ [JSON.parse(a.files.get('Places.database.json')!).properties[0].id]: 276 });
    await page.goto('/');
    await a.open('Places.database.json');
    await expect(page.locator('.layout-table')).toHaveAttribute('data-density', 'tall');
    await expect(page.getByRole('separator', { name: 'Resize Name', exact: true })).toHaveAttribute(
      'aria-valuenow',
      '276',
    );
  });
}
for (const mobile of [false, true]) {
  test(`rich record page and database button ${mobile ? 'phone' : 'desktop'}`, async ({ page }) => {
    const a = await setup(page, mobile);
    await a.open('Places.database.json');
    await page.locator('tbody .cell-preview', { hasText: 'Apply cost' }).first().click();
    await page
      .locator('app-database-button')
      .getByRole('button', { name: 'Apply cost', exact: true })
      .first()
      .click();
    await expect
      .poll(() => JSON.parse(a.files.get('Places.database.json')!).rows[0].values.cost)
      .toBe(222);
    await page
      .getByRole('dialog', { name: 'Edit record' })
      .getByRole('button', { name: 'Close', exact: true })
      .click();
    await expect(page.getByRole('dialog', { name: 'Edit record' })).toBeHidden();
    await page.getByTestId('file-mode-edit').click();
    await page.getByRole('button', { name: '+ Add page content', exact: true }).first().click();
    await expect
      .poll(() => JSON.parse(a.files.get('Places.database.json')!).rows[0].values.notes)
      .toMatch(/\.mindpage\.json$/);
    await page.getByRole('button', { name: 'Open Session notes', exact: true }).first().click();
    const rich = page.getByTestId('connected-document');
    await expect(rich.getByRole('textbox', { name: 'Page title', exact: true })).toHaveValue(
      'Srinagar — Session notes',
    );
    const content = rich.locator('.ProseMirror[contenteditable=true]').first();
    await content.fill('A rich row document');
    await expect.poll(() => [...a.files.values()].join('\n')).toContain('A rich row document');
  });
  test(`database form preserves explicit submissions ${mobile ? 'phone' : 'desktop'}`, async ({
    page,
  }) => {
    const a = await setup(page, mobile);
    await a.open('Places.database.json');
    await page.getByTestId('file-mode-edit').click();
    await page.getByRole('combobox', { name: 'Add view', exact: true }).selectOption('form');
    const form = page.locator('.database-form');
    await form.getByLabel('Name', { exact: true }).fill('Jaipur');
    await form.getByLabel('Cost', { exact: true }).fill('120');
    await form.getByRole('button', { name: 'Create record', exact: true }).click();
    await expect(form.getByRole('status')).toHaveText('Record created');
    expect(JSON.parse(a.files.get('Places.database.json')!).rows).toHaveLength(3);
  });
}
test('sidebar stays collapsed and resizes with keyboard', async ({ page }) => {
  await setup(page, false);
  const toggle = page.getByRole('button', { name: 'Toggle pages sidebar', exact: true });
  await toggle.click();
  await expect(page.locator('.sidebar-rail')).toBeVisible();
  await page.goto('/');
  await expect(page.locator('.sidebar-rail')).toBeVisible();
  await page.getByRole('button', { name: 'Show pages sidebar' }).click();
  const splitter = page.getByRole('separator', { name: 'Sidebar width', exact: true });
  await splitter.focus();
  await splitter.press('End');
  await expect(splitter).toHaveAttribute('aria-valuenow', '400');
  await page.goto('/');
  await expect(page.locator('.sidebar')).toHaveCSS('width', '400px');
});
test('Community grid virtualizes ten thousand records', async ({ page }) => {
  const a = await setup(page, false, 10000);
  const start = Date.now();
  await a.open('Places.database.json');
  await page.locator('summary[aria-label="Database actions"]').click();
  await page.getByText('Table layout', { exact: true }).click();
  await page.getByLabel('Grid engine').selectOption('community');
  const grid = page.getByTestId('community-grid');
  await expect(grid.locator('.ag-row').first()).toBeVisible();
  expect(await grid.locator('.ag-row').count()).toBeLessThan(200);
  await expect(grid.getByText('Srinagar', { exact: true })).toBeVisible();
  await grid.locator('.ag-body-viewport').evaluate((el) => (el.scrollTop = el.scrollHeight));
  await expect(grid.getByText('Leh 9999', { exact: true })).toBeVisible();
  console.log('10k Community grid first render ms:', Date.now() - start);
  expect(a.writes).toHaveLength(0);
});
