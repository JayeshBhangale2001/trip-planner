import { test, expect, type Page } from '@playwright/test';
import { setup } from './helpers/composition';
import type { AppComposition } from '../src/app/mindspace/lib/app-composition';
const target = 'App/People.database.json',
  source = 'Apps/Expenses/Transactions.database.json';
function configure(app: AppComposition, db: any, max = 2) {
  db.properties.push({ id: 'people', name: 'People', type: 'relation', database: target });
  app.state.availability = 'Active';
  app.queries.people = {
    path: target,
    filters: [{ property: 'status', state: 'availability' }],
    sorts: [{ property: 'name', direction: 'asc' }],
    limit: 2,
  };
  if (app.actions.save.kind !== 'save-record') throw Error('fixture');
  app.actions.save.fields.push({
    property: 'people',
    query: 'people',
    maxItems: max,
    required: true,
  });
  const walk = (n: any) => {
    if (n.id === 'entries') n.props.fields += ',people';
    Object.values(n.slots ?? {})
      .flat()
      .forEach(walk);
  };
  app.screens.forEach((s) => walk(s.root));
  return [
    {
      path: target,
      text: JSON.stringify({
        version: 1,
        name: 'People',
        properties: [
          { id: 'name', name: 'Name', type: 'title' },
          { id: 'status', name: 'Status', type: 'select', options: ['Active', 'Archived'] },
        ],
        rows: ['Ada', 'Bruno', 'Chloe', 'Dee', 'Excluded'].map((name, i) => ({
          id: 'person-' + i,
          values: { name, status: i === 4 ? 'Archived' : 'Active' },
          created: '2026-11-28',
          updated: '2026-11-28',
        })),
        views: [
          { id: 'all', name: 'All', type: 'table', filters: [], filterMode: 'and', sorts: [] },
        ],
        templates: [],
      }),
    },
  ];
}
async function fill(page: Page) {
  await page.getByLabel('Description', { exact: true }).fill('Lunch');
  await page.getByLabel('Amount', { exact: true }).fill('20');
  await page.getByLabel('Category', { exact: true }).selectOption('Food');
}
for (const mobile of [false, true]) {
  const device = mobile ? 'mobile' : 'desktop';
  test(`relation field search paging native IDs labels and undo ${device}`, async ({ page }) => {
    const s = await setup(page, mobile, false, true, 'expenses', configure);
    await page.getByRole('button', { name: 'Transactions', exact: true }).click();
    await fill(page);
    await page.getByRole('button', { name: 'Next People options', exact: true }).click();
    await page.getByRole('checkbox', { name: 'Select Chloe', exact: true }).check();
    await page.getByRole('button', { name: 'Previous People options', exact: true }).click();
    await page.getByRole('checkbox', { name: 'Select Ada', exact: true }).check();
    await expect(page.getByRole('checkbox', { name: 'Select Bruno', exact: true })).toBeDisabled();
    await page.getByLabel('Search People', { exact: true }).fill('EXCLUDED');
    await expect(page.getByText('No matching records.', { exact: true })).toBeVisible();
    await page.getByLabel('Search People', { exact: true }).fill('chl');
    await expect(page.getByRole('checkbox', { name: 'Select Chloe', exact: true })).toBeChecked();
    await page.getByRole('group', { name: 'People *', exact: true }).scrollIntoViewIfNeeded();
    await page.screenshot({ path: `../../docs/screenshots/app-relations-picker-${device}.png` });
    await page.getByRole('button', { name: 'Save record', exact: true }).click();
    await expect(page.getByLabel('Description', { exact: true })).toHaveValue('');
    const db = JSON.parse(s.files.get(source)!),
      id = db.rows[0].id;
    expect(db.rows[0].values.people).toEqual(['person-2', 'person-0']);
    await expect(page.locator('[data-app-node="entries"]')).toContainText('Chloe, Ada');
    await page.getByRole('button', { name: 'Details', exact: true }).click();
    await page.getByLabel('Transaction', { exact: true }).selectOption(id);
    await expect(page.locator('[data-app-node="detail"]')).toContainText('Chloe, Ada');
    await page.locator('app-composition header').scrollIntoViewIfNeeded();
    await page.screenshot({ path: `../../docs/screenshots/app-relations-detail-${device}.png` });
    await page.getByRole('button', { name: 'Undo last change', exact: true }).click();
    await expect(page.locator('[data-app-node="detail"]')).toContainText(
      'Choose an available record.',
    );
    expect(JSON.parse(s.files.get(source)!).rows).toEqual([]);
    expect(s.writes.every((p) => p === source)).toBe(true);
  });
  test(`relation drafts survive reload and invalid targets retain inputs ${device}`, async ({
    page,
  }) => {
    const s = await setup(page, mobile, false, true, 'expenses', configure);
    await page.getByRole('button', { name: 'Transactions', exact: true }).click();
    await fill(page);
    await page.getByRole('checkbox', { name: 'Select Ada', exact: true }).check();
    await expect
      .poll(() =>
        page.evaluate(() => Object.keys(localStorage).filter((k) => k.includes('-form-')).length),
      )
      .toBe(1);
    await page.reload();
    await expect(page.getByRole('checkbox', { name: 'Select Ada', exact: true })).toBeChecked();
    await expect(page.getByLabel('Description', { exact: true })).toHaveValue('Lunch');
    const db = JSON.parse(s.files.get(target)!);
    db.rows.shift();
    s.save(target, JSON.stringify(db));
    await expect(
      page.getByRole('button', { name: 'Remove Unavailable record (person-0)', exact: true }),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Save record', exact: true }).click();
    await expect(page.getByRole('alert').last()).toContainText('unavailable');
    await expect(page.getByLabel('Description', { exact: true })).toHaveValue('Lunch');
    expect(JSON.parse(s.files.get(source)!).rows).toEqual([]);
    await page.getByRole('button', { name: 'Clear People', exact: true }).click();
    await page.getByRole('button', { name: 'Save record', exact: true }).click();
    await expect(page.getByRole('alert').last()).toContainText('People is required');
    await page.getByRole('checkbox', { name: 'Select Bruno', exact: true }).check();
    await page.getByRole('button', { name: 'Save record', exact: true }).click();
    await expect(page.getByLabel('Description', { exact: true })).toHaveValue('');
    expect(JSON.parse(s.files.get(source)!).rows[0].values.people).toEqual(['person-1']);
  });
  test(`single relations replace the selection ${device}`, async ({ page }) => {
    const s = await setup(page, mobile, false, true, 'expenses', (a, d) => configure(a, d, 1));
    await page.getByRole('button', { name: 'Transactions', exact: true }).click();
    await fill(page);
    await page.getByRole('checkbox', { name: 'Select Ada', exact: true }).check();
    await page.getByRole('checkbox', { name: 'Select Bruno', exact: true }).check();
    await expect(page.getByRole('checkbox', { name: 'Select Ada', exact: true })).not.toBeChecked();
    await page.getByRole('button', { name: 'Save record', exact: true }).click();
    await expect(page.getByLabel('Description', { exact: true })).toHaveValue('');
    expect(JSON.parse(s.files.get(source)!).rows[0].values.people).toEqual(['person-1']);
  });
  test(`viewer relation controls are disabled ${device}`, async ({ page }) => {
    const s = await setup(page, mobile, true, true, 'expenses', configure);
    await page.getByRole('button', { name: 'Transactions', exact: true }).click();
    await expect(page.getByLabel('Search People', { exact: true })).toBeDisabled();
    await expect(page.getByRole('checkbox', { name: 'Select Ada', exact: true })).toBeDisabled();
    expect(s.writes).toEqual([]);
  });
}
