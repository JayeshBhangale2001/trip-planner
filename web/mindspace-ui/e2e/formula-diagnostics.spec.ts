import { test, expect, type Page } from '@playwright/test';
import { newDocument, serializeDocument } from '../src/app/mindspace/lib/connected-document';
import { newDatabase, newRow, serializeDatabase } from '../src/app/mindspace/lib/database';
import { mkdirSync } from 'node:fs';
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
  d.properties = { Price: 5 };
  d.blocks = [
    { id: 'result', type: 'formula', property: 'Total', expression: 'prop("Price") * 2' },
    {
      id: 'text',
      type: 'paragraph',
      rich: {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [
              { type: 'text', text: 'Total: ' },
              { type: 'inlineFormula', attrs: { id: 'inline-total', expression: 'prop("Total")' } },
              { type: 'text', text: ' ' },
              {
                type: 'inlineButton',
                attrs: { id: 'inline-add', action: 'add', label: 'Add one' },
              },
            ],
          },
        ],
      },
    },
    { id: 'clock', type: 'formula', property: 'Clock', expression: 'formatDate(now(),"HH:mm")' },
    { id: 'invalid', type: 'formula', property: 'Invalid', expression: 'if(true,1,prop("Gone"))' },
    { id: 'costs', type: 'formula', property: 'Costs', expression: 'sum(prop("places.cost"))' },
    { id: 'places', type: 'database', binding: 'places' },
    { id: 'badge', type: 'component', component: 'badge' },
  ];
  d.components = [
    {
      id: 'badge',
      version: 2,
      name: 'Badge',
      source: '<Card><Text>{prop("Price")}</Text></Card>',
      fallback: 'Badge unavailable',
      previous: [{ version: 1, source: '<Card><Text>{prop("Retired")}</Text></Card>' }],
    },
  ];
  d.actions = [
    {
      id: 'add',
      label: 'Add one',
      operations: [{ kind: 'set-property', property: 'Price', expression: 'prop("Price")+1' }],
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
  test(`inline values, actions and inspection ${mobile ? 'phone' : 'desktop'}`, async ({
    page,
  }) => {
    const f = await setup(page, mobile);
    await expect(page.locator('[data-atom-id="inline-total"]')).toHaveText('10');
    await page.getByRole('button', { name: 'Add one', exact: true }).click();
    await expect(page.locator('[data-atom-id="inline-total"]')).toHaveText('12');
    await expect(page.locator('[data-block-id="result"] output')).toHaveText('12');
    await expect
      .poll(() => JSON.parse(f.files.get('Advanced.mindpage.json')!).properties.Price)
      .toBe(6);
    await page.getByRole('button', { name: 'Formula dependencies', exact: true }).click();
    const inspector = page.getByRole('region', { name: 'Formula dependency inspector' });
    await inspector.getByRole('button', { name: 'Invalid', exact: false }).first().click();
    await expect(inspector).toContainText('Missing reference: Gone');
    await inspector.getByRole('button', { name: 'Total', exact: true }).click();
    await expect(inspector).toContainText('number: 12');
    await inspector.getByRole('button', { name: 'Inspect Price', exact: true }).click();
    await expect(inspector).toContainText('number: 6');
    await page.screenshot({
      path: `../../docs/screenshots/formula-inspector-${mobile ? 'mobile' : 'desktop'}.png`,
    });
    await inspector.getByRole('button', { name: /Badge v1/ }).click();
    await expect(inspector).toContainText('Inactive component version');
    await expect(inspector).not.toContainText('Retired');
    await inspector.getByRole('button', { name: 'Costs', exact: true }).click();
    await inspector.getByRole('button', { name: 'Inspect Places / Cost', exact: true }).click();
    await inspector.getByRole('button', { name: 'Open source', exact: true }).focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('th[data-column="cost"]')).toBeFocused();
    await inspector.getByRole('button', { name: 'Close formula inspector' }).click();
    const before = f.writes.length;
    await page.goto('/');
    if (mobile) await page.getByTestId('open-drawer').click();
    await page
      .locator(
        `${mobile ? '[data-testid="tree-item"]' : 'app-explorer [data-path]'}[data-path="Advanced.mindpage.json"]`,
      )
      .click();
    await expect(page.locator('[data-atom-id="inline-total"]')).toHaveText('12');
    expect(f.writes.length).toBe(before);
  });
  test(`clock refresh never saves content ${mobile ? 'phone' : 'desktop'}`, async ({ page }) => {
    await page.clock.install({ time: new Date('2026-01-01T23:59:40Z') });
    const f = await setup(page, mobile);
    await expect(page.locator('[data-block-id="clock"]')).toContainText('23:59');
    const before = f.writes.length;
    await page.clock.fastForward(30000);
    await expect(page.locator('[data-block-id="clock"]')).toContainText('00:00');
    expect(f.writes.length).toBe(before);
  });
  test(`formula authoring previews and inserts completions ${mobile ? 'phone' : 'desktop'}`, async ({
    page,
  }) => {
    await setup(page, mobile);
    await page.getByTestId('file-mode-edit').click();
    const block = page.locator('[data-block-id="result"]');
    await block.locator('.block-handle summary').click();
    await block
      .locator('.block-handle')
      .getByRole('button', { name: 'Settings', exact: true })
      .click();
    const source = block.getByRole('textbox', { name: 'Formula expression', exact: true });
    await source.fill('prop("Pri');
    await block.getByRole('option', { name: 'Price', exact: true }).click();
    await expect(source).toHaveValue('prop("Price")');
    await expect(block.locator('.formula-preview').first()).toContainText('number: 5');
    await source.fill('prop("Price") + )');
    await expect(block.locator('.formula-preview').first()).toContainText('character');
  });
  test(`inline atom authoring preserves undo and redo ${mobile ? 'phone' : 'desktop'}`, async ({
    page,
  }) => {
    const f = await setup(page, mobile);
    await page.getByTestId('file-mode-edit').click();
    const block = page.locator('[data-block-id="text"]');
    await block.getByText('Inline formula / button', { exact: true }).click();
    await block
      .getByRole('textbox', { name: 'Inline formula expression', exact: true })
      .fill('prop("Price")+100');
    await block.getByRole('button', { name: 'Insert inline formula', exact: true }).click();
    await expect(block.locator('.inlineFormula')).toHaveCount(2);
    await expect
      .poll(
        () =>
          JSON.parse(f.files.get('Advanced.mindpage.json')!)
            .blocks.find((b: { id: string }) => b.id === 'text')
            .rich.content[0].content.filter((n: { type: string }) => n.type === 'inlineFormula')
            .length,
      )
      .toBe(2);
    await page
      .getByTestId('connected-document')
      .getByRole('button', { name: 'Undo', exact: true })
      .click();
    await expect(block.locator('.inlineFormula')).toHaveCount(1);
    await page
      .getByTestId('connected-document')
      .getByRole('button', { name: 'Redo', exact: true })
      .click();
    await expect(block.locator('.inlineFormula')).toHaveCount(2);
  });
}
