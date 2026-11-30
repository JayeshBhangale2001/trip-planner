import { test, expect, type Page } from '@playwright/test';
import { setup } from './helpers/composition';
import type { AppComposition, AppNode } from '../src/app/mindspace/lib/app-composition';
const database = 'Apps/Expenses/Transactions.database.json';
function find(app: AppComposition, id: string): AppNode {
  let result!: AppNode;
  const walk = (n: AppNode) => {
    if (n.id === id) result = n;
    Object.values(n.slots ?? {})
      .flat()
      .forEach(walk);
  };
  app.screens.forEach((s) => walk(s.root));
  return result;
}
function configure(app: AppComposition, db: any) {
  const list = find(app, 'entries');
  list.component = 'ui.records';
  delete list.props!.fields;
  app.queries.transactions.limit = 1;
  db.properties.find((p: any) => p.id === 'notes').contentFormat = 'markdown';
  const people = 'App/People.database.json';
  db.properties.push(
    { id: 'people', name: 'People', type: 'relation', database: people },
    { id: 'receipts', name: 'Receipts', type: 'files' },
  );
  app.queries.people = { path: people, limit: 25 };
  db.rows = ['Lunch', 'Tea'].map((name, i) => ({
    id: i ? 'two' : 'one',
    created: '2026-11-30',
    updated: '2026-11-30',
    values: {
      name,
      date: '2026-11-30',
      amount: i ? 20 : 100,
      fee: i ? 2 : 5,
      currency: 'INR',
      category: 'Food',
      paid: !i,
      notes: '**Protein** [unsafe](javascript:alert(1))',
      people: ['ada'],
      receipts: ['Receipts/Receipt.txt'],
    },
  }));
  list.slots = {
    row: [
      {
        id: 'row-card',
        component: 'ui.card',
        slots: {
          content: [
            { id: 'row-heading', component: 'ui.heading', bindings: { text: { row: 'name' } } },
            {
              id: 'row-total',
              component: 'ui.metric',
              props: { label: 'Total' },
              bindings: { value: { row: 'total' } },
            },
            ...['notes', 'people', 'receipts', 'paid'].map((property) => ({
              id: 'row-' + property,
              component: 'ui.record-value',
              props: { property },
            })),
          ],
        },
      },
    ],
  };
  return [
    {
      path: people,
      text: JSON.stringify({
        version: 1,
        name: 'People',
        properties: [{ id: 'name', name: 'Name', type: 'title' }],
        rows: [
          { id: 'ada', values: { name: 'Ada' }, created: '2026-11-30', updated: '2026-11-30' },
        ],
        views: [
          { id: 'all', name: 'All', type: 'table', filters: [], filterMode: 'and', sorts: [] },
        ],
        templates: [],
      }),
    },
    { path: 'Receipts/Receipt.txt', text: 'Receipt' },
  ];
}
async function designer(page: Page, node: string) {
  await page.getByRole('button', { name: 'App builder', exact: true }).click();
  await page.getByRole('combobox', { name: 'Component instance', exact: true }).selectOption(node);
}
async function publish(page: Page) {
  await page.getByRole('button', { name: 'Publish app', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Publish app', exact: true })).toBeDisabled();
}
for (const mobile of [false, true]) {
  const size = mobile ? 'mobile' : 'desktop';
  test(`row trees render native values and current page with full totals ${size}`, async ({
    page,
  }) => {
    const s = await setup(page, mobile, false, true, 'expenses', configure);
    await page.getByRole('button', { name: 'Transactions', exact: true }).click();
    const list = page.locator('[data-app-node="entries"]');
    await expect(list.getByRole('heading', { name: 'Lunch', exact: true })).toBeVisible();
    await expect(list.locator('[data-app-node="row-total"]')).toContainText('105');
    await expect(list.locator('[data-app-node="row-notes"] strong')).toHaveText('Protein');
    await expect(list.locator('[data-app-node="row-people"]')).toContainText('Ada');
    await expect(list.locator('[data-app-node="row-receipts"]')).toContainText('Receipt.txt');
    expect(await list.locator('a[href^="javascript:"]').count()).toBe(0);
    await expect(list.locator('[data-app-row="one"]')).toHaveCount(1);
    await page.getByRole('button', { name: 'Next page', exact: true }).click();
    await expect(list.getByRole('heading', { name: 'Tea', exact: true })).toBeVisible();
    await expect(list.locator('[data-app-row="one"]')).toHaveCount(0);
    await expect(list.locator('[data-app-row="two"] [data-app-node="row-total"]')).toContainText(
      '22',
    );
    await list.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `../../docs/screenshots/app-rows-runtime-${size}.png` });
    if (mobile)
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        360,
      );
    await page.getByRole('button', { name: 'Overview', exact: true }).click();
    await expect(page.locator('[data-app-node="total"]')).toContainText('127');
    expect(s.writes).toEqual([]);
  });
  test(`empty row designer binds publishes recovers and undoes ${size}`, async ({ page }) => {
    const s = await setup(page, mobile, false, true, 'hub', (_app, db) => {
      db.rows = [];
    });
    const original = s.files.get('Mindspace.app.json');
    await page.getByRole('button', { name: 'Records', exact: true }).click();
    await designer(page, 'records-list');
    await page.getByRole('button', { name: 'Create row template', exact: true }).click();
    await expect(page.locator('[data-row-template-preview="records-list"]')).toContainText(
      '[Name]',
    );
    await page.getByText('Insert a component', { exact: true }).click();
    await page.getByLabel('New component type', { exact: true }).selectOption('ui.heading');
    await page.getByLabel('New component ID', { exact: true }).fill('row-title');
    await page.getByRole('button', { name: 'Insert component', exact: true }).click();
    await page.getByLabel('Row binding field', { exact: true }).selectOption('name');
    await page.getByRole('button', { name: 'Apply row binding', exact: true }).click();
    expect(s.writes).toEqual([]);
    await page.getByLabel('Row binding field', { exact: true }).scrollIntoViewIfNeeded();
    await page.screenshot({ path: `../../docs/screenshots/app-rows-designer-${size}.png` });
    s.lose();
    await page.getByRole('button', { name: 'Publish app', exact: true }).click();
    await page.getByRole('button', { name: 'Retry publication', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Publish app', exact: true })).toBeDisabled();
    const app = JSON.parse(s.files.get('Mindspace.app.json')!);
    expect(find(app, 'row-title').bindings).toEqual({ text: { row: 'name' } });
    expect(s.writes).toEqual(['Mindspace.app.json']);
    await page.getByRole('button', { name: 'Preview app', exact: true }).click();
    await expect(page.getByRole('button', { name: 'App builder', exact: true })).toBeVisible();
    await expect(page.locator('[data-app-node="records-list"]')).toContainText(
      'No records yet.',
    );
    await expect(page.locator('[data-row-template-preview]')).toHaveCount(0);
    await page.getByRole('button', { name: 'Undo last change', exact: true }).click();
    await expect.poll(() => s.files.get('Mindspace.app.json')).toBe(original);
  });
  test(`row edit delete undo retain native form and page guards ${size}`, async ({ page }) => {
    const s = await setup(page, mobile, false, true, 'expenses', configure);
    await page.getByRole('button', { name: 'Transactions', exact: true }).click();
    await page.getByRole('button', { name: 'Edit record one', exact: true }).click();
    await page.getByLabel('Description', { exact: true }).fill('Protein lunch');
    await page.getByLabel('Amount', { exact: true }).fill('120');
    await expect(
      page.getByRole('button', { name: 'Next page', exact: true }),
    ).toBeDisabled();
    await page.getByRole('button', { name: 'Save record', exact: true }).click();
    await expect(page.getByLabel('Description', { exact: true })).toHaveValue('');
    await expect(page.locator('[data-app-row="one"] [data-app-node="row-heading"]')).toContainText(
      'Protein lunch',
    );
    await expect(page.locator('[data-app-row="one"] [data-app-node="row-total"]')).toContainText(
      '125',
    );
    expect(JSON.parse(s.files.get(database)!).rows[0].values.people).toEqual(['ada']);
    await page.getByRole('button', { name: 'Delete record one', exact: true }).click();
    expect(JSON.parse(s.files.get(database)!).rows).toHaveLength(2);
    await page.getByRole('button', { name: 'Confirm delete', exact: true }).click();
    await expect(page.locator('[data-app-row="one"]')).toHaveCount(0);
    await page.getByRole('button', { name: 'Undo last change', exact: true }).click();
    await expect(page.locator('[data-app-row="one"]')).toBeVisible();
    expect(s.writes.every((p) => p === database)).toBe(true);
  });
  test(`promoted row presentation retains live bindings and independent overrides ${size}`, async ({
    page,
  }) => {
    const s = await setup(page, mobile, false, true, 'expenses', configure);
    await page.getByRole('button', { name: 'Transactions', exact: true }).click();
    await designer(page, 'row-heading');
    await page.getByText('Promote published instance', { exact: true }).click();
    await page.getByRole('button', { name: 'Promote instance', exact: true }).click();
    await expect(page.getByLabel('Definition JSON', { exact: true })).toBeVisible();
    const path = 'Components/row-heading-shared.app-component.json',
      definition = JSON.parse(s.files.get(path)!);
    expect(definition.definition.props.text).toBe('Heading');
    await expect(page.locator('[data-app-row="one"] [data-app-node="row-heading"]')).toContainText(
      'Lunch',
    );
    await page.getByLabel('Row binding field', { exact: true }).selectOption('category');
    await page.getByRole('button', { name: 'Apply row binding', exact: true }).click();
    await publish(page);
    await expect(page.locator('[data-app-row="one"] [data-app-node="row-heading"]')).toContainText(
      'Food',
    );
    expect(JSON.parse(s.files.get(path)!)).toEqual(definition);
  });
  test(`row scope escapes and invalid field bindings retain source ${size}`, async ({ page }) => {
    const s = await setup(page, mobile, false, true, 'expenses', configure),
      original = s.files.get('Mindspace.app.json');
    await page.getByRole('button', { name: 'Transactions', exact: true }).click();
    await designer(page, 'row-heading');
    await page
      .getByLabel('Destination slot', { exact: true })
      .selectOption('overview-root/content');
    await page.getByRole('button', { name: 'Move to destination', exact: true }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'row slot' })).toBeVisible();
    await page.getByLabel('Instance bindings (JSON)').fill('{"text":{"row":"absent"}}');
    await page.getByRole('button', { name: 'Apply instance overrides', exact: true }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'unavailable' })).toBeVisible();
    expect(s.files.get('Mindspace.app.json')).toBe(original);
    expect(s.writes).toEqual([]);
  });
  test(`reader sees row values but cannot bind edit or delete ${size}`, async ({ page }) => {
    const s = await setup(page, mobile, true, true, 'expenses', configure);
    await page.getByRole('button', { name: 'Transactions', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Lunch', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Edit record one', exact: true })).toBeDisabled();
    await expect(
      page.getByRole('button', { name: 'Delete record one', exact: true }),
    ).toBeDisabled();
    await designer(page, 'row-heading');
    await expect(
      page.getByRole('button', { name: 'Apply row binding', exact: true }),
    ).toBeDisabled();
    expect(s.writes).toEqual([]);
  });
}
