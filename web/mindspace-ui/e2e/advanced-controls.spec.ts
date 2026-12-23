import { test, expect, type Locator, type Page } from '@playwright/test';
import { newDocument, serializeDocument } from '../src/app/mindspace/lib/connected-document';
import { newDatabase, newRow, serializeDatabase } from '../src/app/mindspace/lib/database';
import { mkdirSync } from 'node:fs';
async function activateGridCell(root: Locator, label: string, rowId?: string) {
  // Scope every retry to the intended row: once a preview mounts its editor
  // it leaves the DOM, so an unscoped ".first()" preview locator would
  // re-resolve to the next row's preview and silently edit that row instead.
  const row = rowId ? root.locator(`tbody tr[data-row-id="${rowId}"]`) : root;
  const preview = row.locator(`.cell-preview[aria-label="${label}"]`).first();
  const active = row.locator('[data-active-cell]');
  await expect
    .poll(
      async () => {
        if ((await active.count()) === 0)
          await preview.click({ timeout: 5000 }).catch(() => undefined);
        return active.count();
      },
      { timeout: 20000 },
    )
    .toBe(1);
  return active.first();
}
async function setup(page: Page, mobile: boolean) {
  await page.setViewportSize(mobile ? { width: 360, height: 800 } : { width: 1440, height: 1000 });
  const db = newDatabase('Places');
  db.properties.push(
    { id: 'region', name: 'Region', type: 'text' },
    { id: 'cost', name: 'Cost', type: 'number' },
    { id: 'reference', name: 'Reference', type: 'text' },
    { id: 'note', name: 'Note', type: 'text' },
  );
  const title = db.properties[0]!.id;
  for (const region of ['North', 'South']) {
    const row = newRow(db);
    row.values = { [title]: region + ' place', region, cost: 100 };
    db.rows.push(row);
  }
  const north = db.rows[0]!.id,
    d = newDocument('Advanced trip');
  d.properties = { Regions: [], Place: '' };
  const filter = 'empty(prop("Regions")) or contains(prop("Regions"), prop("Row.region"))';
  d.bindings = { places: 'Places.database.json' };
  d.blocks = [
    {
      id: 'regions',
      type: 'control',
      property: 'Regions',
      control: 'multi-select',
      options: ['North', 'South'],
      text: 'Regions',
    },
    {
      id: 'place',
      type: 'control',
      property: 'Place',
      control: 'record',
      binding: 'places',
      text: 'Place',
    },
    { id: 'table', type: 'database', binding: 'places', filter },
    {
      id: 'chart',
      type: 'chart',
      binding: 'places',
      property: 'cost',
      filter,
      text: 'Filtered budget',
    },
    {
      id: 'booking',
      type: 'form',
      text: 'Book a stop',
      action: 'submit',
      children: [
        {
          id: 'amount',
          type: 'control',
          control: 'number',
          property: 'Amount',
          text: 'Days',
          min: 1,
          max: 5,
        },
        {
          id: 'person',
          type: 'control',
          control: 'record',
          property: 'Person',
          text: 'Destination',
          binding: 'places',
        },
        {
          id: 'include',
          type: 'control',
          control: 'checkbox',
          property: 'Include',
          text: 'Include a note',
          required: false,
        },
        {
          id: 'note',
          type: 'control',
          control: 'text',
          property: 'Note',
          text: 'Trip note',
          visibleWhen: 'prop("Input.Include")',
        },
      ],
    },
  ];
  d.actions = [
    {
      id: 'submit',
      label: 'Book',
      form: 'booking',
      target: 'Places.database.json',
      operations: [
        {
          kind: 'create-row',
          values: { [title]: 'Booking', region: 'North' },
          expressions: {
            cost: 'prop("Input.Amount")',
            reference: 'prop("Input.Person")',
            note: 'if(prop("Input.Include"),prop("Input.Note"),"Hidden")',
          },
        },
      ],
    },
  ];
  const files = new Map([
      ['Welcome.md', '# Welcome'],
      ['Advanced.mindpage.json', serializeDocument(d)],
      ['Places.database.json', serializeDatabase(db)],
    ]),
    writes: { path: string; text: string }[] = [];
  let failDatabase = false;
  let revision = 1,
    pending: unknown[] = [];
  await page.route('**/api/**', (route) => {
    const req = route.request(),
      u = new URL(req.url()),
      p = u.pathname,
      v = { id: 'test', name: 'Mindspace', displayName: 'Mindspace', revision };
    if (p === '/api/auth/ready') return route.fulfill({ json: { enabled: false, ready: false } });
    if (p === '/api/session') return route.fulfill({ json: { name: 'Test', isAdmin: true } });
    if (p === '/api/vaults') return route.fulfill({ json: [{ ...v, files: files.size }] });
    if (p === '/api/vault/snapshot')
      return route.fulfill({
        json: {
          ...v,
          files: [...files].map(([path, text]) => ({
            path,
            text,
            kind: 'file',
            revision,
            size: text.length,
          })),
        },
      });
    if (p === '/api/vault/changes') {
      const changes = pending;
      pending = [];
      return route.fulfill({ json: { revision, reset: false, files: changes } });
    }
    if (p === '/api/vault/file' && req.method() === 'PUT') {
      if (failDatabase && u.searchParams.get('path') === 'Places.database.json')
        return route.fulfill({ status: 503, json: { title: 'Unavailable' } });
      const path = u.searchParams.get('path')!,
        text = req.postData()!;
      files.set(path, text);
      writes.push({ path, text });
      revision++;
      return route.fulfill({ json: { path, revision } });
    }
    return route.fulfill({ json: {} });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Use a server token', exact: true }).click();
  if (mobile) {
    await page.getByTestId('server-url').fill('http://127.0.0.1:4321');
    await page.getByTestId('access-token').fill('test');
    await page.getByTestId('save-setup').click();
    await page.getByTestId('open-drawer').click();
  } else {
    await page.getByPlaceholder('Server token').fill('test');
    await page.getByRole('button', { name: 'Open server vault', exact: true }).click();
  }
  await page
    .locator(
      `${mobile ? '[data-testid="tree-item"]' : 'app-explorer [data-path]'}[data-path="Advanced.mindpage.json"]`,
    )
    .click();
  await expect(page.getByTestId('connected-document')).toContainText('Advanced trip');
  return {
    failDatabase: (value: boolean) => (failDatabase = value),
    files,
    writes,
    north,
    removeNorth: () => {
      const current = JSON.parse(files.get('Places.database.json')!);
      current.rows = current.rows.filter((r: { id: string }) => r.id !== north);
      const text = JSON.stringify(current);
      files.set('Places.database.json', text);
      revision++;
      pending = [{ path: 'Places.database.json', text, kind: 'file', revision, size: text.length }];
    },
  };
}
for (const mobile of [false, true]) {
  test(`typed controls drive connected views ${mobile ? 'phone' : 'desktop'}`, async ({ page }) => {
    const f = await setup(page, mobile),
      view = page.getByTestId('database-view');
    await expect(view.locator('tbody tr')).toHaveCount(2);
    await page.getByRole('listbox', { name: 'Regions', exact: true }).selectOption(['North']);
    await expect(view.locator('tbody tr')).toHaveCount(1);
    await expect(view.locator('tbody')).toContainText('North place');
    await expect(page.locator('.document-chart > div')).toHaveCount(1);
    await page.getByRole('combobox', { name: 'Place', exact: true }).selectOption(f.north);
    await expect
      .poll(() => JSON.parse(f.files.get('Advanced.mindpage.json')!).properties.Place)
      .toBe(f.north);
    const before = f.writes.length;
    f.removeNorth();
    await expect(
      page.getByText('A selected record/option is missing.', { exact: false }),
    ).toBeVisible();
    expect(JSON.parse(f.files.get('Advanced.mindpage.json')!).properties.Place).toBe(f.north);
    expect(f.writes.length).toBe(before);
  });
  test(`conditional forms retain drafts and validate before submission ${mobile ? 'phone' : 'desktop'}`, async ({
    page,
  }) => {
    const f = await setup(page, mobile),
      form = page.locator('.document-form');
    await form.getByRole('button', { name: 'Submit', exact: true }).click();
    await expect(form.getByRole('alert').first()).toContainText('required');
    expect(f.writes).toHaveLength(0);
    await form.getByRole('spinbutton', { name: 'Days', exact: true }).fill('9');
    await form.getByRole('combobox', { name: 'Destination', exact: true }).selectOption(f.north);
    await form.getByRole('button', { name: 'Submit', exact: true }).click();
    await expect(form.getByText(/outside the allowed range/)).toBeVisible();
    expect(f.writes).toHaveLength(0);
    await form.getByRole('spinbutton', { name: 'Days', exact: true }).fill('3');
    await form.getByRole('checkbox', { name: 'Include a note', exact: true }).check();
    await form.getByRole('textbox', { name: 'Trip note', exact: true }).fill('Keep my draft');
    await form.getByRole('checkbox', { name: 'Include a note', exact: true }).uncheck();
    await expect(form.getByRole('textbox', { name: 'Trip note', exact: true })).toHaveCount(0);
    await form.getByRole('checkbox', { name: 'Include a note', exact: true }).check();
    await expect(form.getByRole('textbox', { name: 'Trip note', exact: true })).toHaveValue(
      'Keep my draft',
    );
    await form.getByRole('checkbox', { name: 'Include a note', exact: true }).uncheck();
    await form.getByRole('button', { name: 'Submit', exact: true }).click();
    await expect(form.getByRole('status')).toHaveText('Submitted');
    const row = JSON.parse(f.files.get('Places.database.json')!).rows.at(-1);
    expect(row.values).toMatchObject({ cost: 3, reference: f.north, note: 'Hidden' });
    mkdirSync('../../docs/screenshots', { recursive: true });
    await page.screenshot({
      path: `../../docs/screenshots/advanced-forms-${mobile ? 'mobile' : 'desktop'}.png`,
    });
  });
  test(`filter changes retain failed database drafts ${mobile ? 'phone' : 'desktop'}`, async ({
    page,
  }) => {
    const f = await setup(page, mobile);
    await page.getByTestId('file-mode-edit').click();
    const view = page.getByTestId('database-view');
    f.failDatabase(true);
    const editor = await activateGridCell(view, 'Cost', f.north);
    const cost = editor.getByRole('spinbutton', { name: 'Cost', exact: true });
    await cost.fill('333');
    await cost.press('Tab');
    await expect(view.getByRole('alert')).toContainText('draft');
    await page.getByRole('listbox', { name: 'Regions', exact: true }).selectOption(['South']);
    await expect(view.locator('tbody tr')).toHaveCount(1);
    await expect(view.getByRole('alert')).toContainText('draft');
    await page.getByRole('listbox', { name: 'Regions', exact: true }).selectOption([]);
    await expect(view.locator('.cell-text', { hasText: '333' }).first()).toBeVisible();
    f.failDatabase(false);
    await view.getByRole('button', { name: 'Retry save', exact: true }).click();
    await expect
      .poll(() => JSON.parse(f.files.get('Places.database.json')!).rows[0].values.cost)
      .toBe(333);
    const retained = await activateGridCell(view, 'Cost', f.north);
    await expect(retained.getByRole('spinbutton', { name: 'Cost', exact: true })).toHaveValue('333');
  });
  test(`conditional authoring and invalid filters are recoverable ${mobile ? 'phone' : 'desktop'}`, async ({
    page,
  }) => {
    await setup(page, mobile);
    await page.getByTestId('file-mode-edit').click();
    const block = page.locator('[data-block-id="table"]');
    await block.locator('.block-handle summary').click();
    await block
      .locator('.block-handle')
      .getByRole('button', { name: 'Settings', exact: true })
      .click();
    await block
      .getByRole('textbox', { name: 'View filter formula', exact: true })
      .fill('prop("Gone")');
    await block.getByRole('button', { name: 'Save block', exact: true }).click();
    await expect(page.getByTestId('database-view').getByRole('alert')).toContainText(
      'Missing page/control property',
    );
    await expect(page.getByTestId('database-view').locator('tbody tr')).toHaveCount(0);
  });
}
