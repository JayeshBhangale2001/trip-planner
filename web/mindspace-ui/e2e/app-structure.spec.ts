import { test, expect, type Page } from '@playwright/test';
import { setup } from './helpers/composition';
async function builder(page: Page) {
  await page.getByRole('button', { name: 'App builder', exact: true }).click();
}
async function choose(page: Page, id: string) {
  await page.getByRole('combobox', { name: 'Component instance', exact: true }).selectOption(id);
}
async function insertText(page: Page, id = 'daily-note', text = 'Daily focus') {
  await page.getByText('Insert a component', { exact: true }).click();
  await page.getByLabel('New component ID', { exact: true }).fill(id);
  await page.getByLabel('New component text', { exact: true }).fill(text);
  await page.getByRole('button', { name: 'Insert component', exact: true }).click();
}
async function publish(page: Page) {
  await page.getByRole('button', { name: 'Publish app', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Publish app', exact: true })).toBeDisabled();
}
for (const mobile of [false, true]) {
  const size = mobile ? 'mobile' : 'desktop';
  test(`visual insertion reorder cross-screen move receipt retry and undo ${size}`, async ({
    page,
  }) => {
    const s = await setup(page, mobile),
      original = s.files.get('Mindspace.app.json');
    await builder(page);
    await page.getByRole('button', { name: 'Select component overview-root', exact: true }).click();
    await insertText(page, 'text-1');
    await expect(page.getByLabel('New component ID', { exact: true })).toHaveValue('text-2');
    await expect(page.locator('[data-app-node="text-1"]')).toContainText('Daily focus');
    expect(s.writes).toEqual([]);
    await page.getByRole('button', { name: 'Move earlier', exact: true }).click();
    let ids = await page
      .locator('[data-app-node="overview-root"] > .node-stack > [data-app-node]')
      .evaluateAll((es) => es.map((e) => e.getAttribute('data-app-node')));
    expect(ids.slice(-2)).toEqual(['text-1', 'open-records']);
    await page.getByRole('button', { name: 'Move later', exact: true }).click();
    await page.getByLabel('New component ID', { exact: true }).scrollIntoViewIfNeeded();
    await page.screenshot({ path: `../../docs/screenshots/app-structure-builder-${size}.png` });
    await page.getByLabel('Destination slot', { exact: true }).selectOption('records-root/content');
    await page.getByLabel('Position (zero-based)', { exact: true }).fill('0');
    await page.getByRole('button', { name: 'Move to destination', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Your records', exact: true })).toBeVisible();
    await expect(page.locator('[data-app-node="text-1"]')).toBeVisible();
    s.lose();
    await page.getByRole('button', { name: 'Publish app', exact: true }).click();
    await expect(
      page.getByRole('button', { name: 'Retry publication', exact: true }),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Retry publication', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Publish app', exact: true })).toBeDisabled();
    expect(s.writes).toEqual(['Mindspace.app.json']);
    const app = JSON.parse(s.files.get('Mindspace.app.json')!);
    expect(app.screens[1].root.slots.content[0].id).toBe('text-1');
    await page.getByRole('button', { name: 'Undo last change', exact: true }).click();
    await expect.poll(() => s.files.get('Mindspace.app.json')).toBe(original);
    await expect(page.locator('[data-app-node="text-1"]')).toHaveCount(0);
  });
  test(`responsive grid and stack controls retain source defaults and native runtime ${size}`, async ({
    page,
  }) => {
    const s = await setup(page, mobile);
    await builder(page);
    await choose(page, 'metrics');
    const columns = () =>
      page
        .locator('[data-app-node="metrics"] > .node-grid')
        .evaluate((e) => getComputedStyle(e).gridTemplateColumns.split(' ').length);
    expect(await columns()).toBe(mobile ? 1 : 2);
    await page.getByLabel('Desktop columns', { exact: true }).fill('3');
    await page.getByLabel('Phone columns', { exact: true }).fill('2');
    await page.getByRole('button', { name: 'Apply layout settings', exact: true }).click();
    expect(await columns()).toBe(mobile ? 2 : 3);
    expect(s.writes).toEqual([]);
    await choose(page, 'overview-root');
    await page.getByLabel('Stack spacing', { exact: true }).fill('28');
    await page.getByRole('button', { name: 'Apply layout settings', exact: true }).click();
    await publish(page);
    const app = JSON.parse(s.files.get('Mindspace.app.json')!);
    expect(app.screens[0].root.props.gap).toBe(28);
    expect(app.screens[0].root.slots.content[2].props).toEqual({ columns: 3, mobileColumns: 2 });
    await page.getByRole('button', { name: 'Preview app', exact: true }).click();
    await expect(page.getByRole('button', { name: 'App builder', exact: true })).toBeVisible();
    expect(await columns()).toBe(mobile ? 2 : 3);
    await expect(page.locator('[data-app-node="count"]')).toContainText('2');
    await page.screenshot({ path: `../../docs/screenshots/app-structure-layout-${size}.png` });
    if (mobile)
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        360,
      );
  });
  test(`structure rejects cycles duplicate IDs and invalid layout then confirms subtree removal ${size}`, async ({
    page,
  }) => {
    const s = await setup(page, mobile);
    await builder(page);
    await choose(page, 'overview-root');
    await expect(page.getByRole('button', { name: 'Remove component', exact: true })).toHaveCount(
      0,
    );
    await choose(page, 'metrics');
    await page.getByRole('button', { name: 'Move to destination', exact: true }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'own subtree' })).toBeVisible();
    await page.getByLabel('Phone columns', { exact: true }).fill('3');
    await page.getByRole('button', { name: 'Apply layout settings', exact: true }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'Mobile grid' })).toBeVisible();
    await page.getByText('Insert a component', { exact: true }).click();
    await page.getByLabel('New component ID', { exact: true }).fill('count');
    await page.getByRole('button', { name: 'Insert component', exact: true }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'duplicate' })).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Remove component', exact: true }),
    ).toBeDisabled();
    await page.getByLabel('Confirm subtree removal', { exact: true }).check();
    await page.getByRole('button', { name: 'Remove component', exact: true }).click();
    await expect(page.locator('[data-app-node="count"]')).toHaveCount(0);
    expect(s.writes).toEqual([]);
    await publish(page);
    expect(s.writes).toEqual(['Mindspace.app.json']);
  });
  test(`typed native form insertion keeps save actions and referenced forms cannot be removed ${size}`, async ({
    page,
  }) => {
    const s = await setup(page, mobile, false, true, 'expenses');
    await builder(page);
    await choose(page, 'entry-form');
    await page.getByLabel('Confirm subtree removal', { exact: true }).check();
    await page.getByRole('button', { name: 'Remove component', exact: true }).click();
    await expect(page.getByRole('alert').filter({ hasText: /form/i })).toBeVisible();
    await choose(page, 'overview-root');
    await page.getByText('Insert a component', { exact: true }).click();
    await page.getByLabel('New component type', { exact: true }).selectOption('ui.record-form');
    await page.getByLabel('New component ID', { exact: true }).fill('quick-entry');
    await page.getByLabel('New component action', { exact: true }).selectOption('save');
    await page.getByRole('button', { name: 'Insert component', exact: true }).click();
    await publish(page);
    await page.getByRole('button', { name: 'Preview app', exact: true }).click();
    await expect(page.getByRole('button', { name: 'App builder', exact: true })).toBeVisible();
    await page.getByLabel('Description', { exact: true }).fill('Stationery');
    await page.getByLabel('Amount', { exact: true }).fill('12');
    await page.getByLabel('Category', { exact: true }).selectOption('Food');
    await page.getByRole('button', { name: 'Save record', exact: true }).click();
    await expect(page.getByLabel('Description', { exact: true })).toHaveValue('');
    expect(
      JSON.parse(s.files.get('Apps/Expenses/Transactions.database.json')!).rows[0].values.name,
    ).toBe('Stationery');
    expect(s.writes).toEqual(['Mindspace.app.json', 'Apps/Expenses/Transactions.database.json']);
  });
  test(`reader structure controls are locked ${size}`, async ({ page }) => {
    const s = await setup(page, mobile, true);
    await builder(page);
    await choose(page, 'metrics');
    await expect(
      page.getByRole('button', { name: 'Select component metrics', exact: true }),
    ).toBeDisabled();
    await page.getByText('Insert a component', { exact: true }).click();
    await expect(
      page.getByRole('button', { name: 'Insert component', exact: true }),
    ).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Move earlier', exact: true })).toBeDisabled();
    await expect(
      page.getByRole('button', { name: 'Apply layout settings', exact: true }),
    ).toBeDisabled();
    expect(s.writes).toEqual([]);
  });
  test(`unapplied inspector edits lock structure and remote publications retain local tree ${size}`, async ({
    page,
  }) => {
    const s = await setup(page, mobile);
    await builder(page);
    await choose(page, 'count');
    await page.getByLabel('Instance properties (JSON)').fill('{"label":"Unapplied"}');
    await expect(page.getByRole('button', { name: 'Move earlier', exact: true })).toBeDisabled();
    await page.getByRole('button', { name: 'Discard draft', exact: true }).click();
    await choose(page, 'overview-root');
    await insertText(page, 'retained-note', 'Retained focus');
    s.remote();
    await page.getByRole('button', { name: 'Publish app', exact: true }).click();
    await expect(page.getByRole('alert').first()).toContainText('App source changed');
    await expect(page.locator('[data-app-node="retained-note"]')).toContainText('Retained focus');
    expect(s.files.get('Mindspace.app.json')).not.toContain('retained-note');
    await page.getByRole('button', { name: 'Discard draft', exact: true }).click();
    await expect(page.locator('app-composition').getByText('Remote hub', { exact: true })).toBeVisible();
    await expect(page.locator('[data-app-node="retained-note"]')).toHaveCount(0);
  });
}
