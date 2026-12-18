import { test, expect, type Page } from '@playwright/test';
import { setup } from './helpers/composition';
import { promoteAppDefinition } from '../src/app/mindspace/lib/app-definition-authoring';
const path = 'Components/count-shared.app-component.json';
async function builder(page: Page, node = 'count') {
  await page.getByRole('button', { name: 'App builder', exact: true }).click();
  await page.getByRole('combobox', { name: 'Component instance', exact: true }).selectOption(node);
}
async function promote(page: Page) {
  await page.getByText('Promote published instance', { exact: true }).click();
  await page.getByRole('button', { name: 'Promote instance', exact: true }).click();
  await expect(page.getByLabel('Definition JSON', { exact: true })).toBeVisible();
}
for (const mobile of [false, true]) {
  const size = mobile ? 'mobile' : 'desktop';
  test(`native definition promotion reuse releases and receipt recovery ${size}`, async ({
    page,
  }) => {
    const s = await setup(page, mobile);
    await builder(page);
    s.lose();
    await page.getByText('Promote published instance', { exact: true }).click();
    await page.getByRole('button', { name: 'Promote instance', exact: true }).click();
    await expect(
      page.getByRole('button', { name: 'Retry publication', exact: true }),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Retry publication', exact: true }).click();
    await expect(page.getByLabel('Definition JSON', { exact: true })).toBeVisible();
    expect(s.writes.filter((p) => p === path)).toHaveLength(1);
    const original = JSON.parse(s.files.get(path)!);
    expect(original.definition.props.value).toBe(0);
    await expect(page.locator('[data-app-node="count"]')).toContainText('2');
    await page.getByLabel('Definition JSON', { exact: true }).scrollIntoViewIfNeeded();
    await page.screenshot({ path: `../../docs/screenshots/app-definition-authoring-${size}.png` });
    await page
      .getByRole('combobox', { name: 'Component instance', exact: true })
      .selectOption('total');
    await page
      .getByLabel('Reusable definition', { exact: true })
      .selectOption('preset:count-shared');
    await page.getByRole('button', { name: 'Apply instance overrides', exact: true }).click();
    await page.getByRole('button', { name: 'Publish app', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Publish app', exact: true })).toBeDisabled();
    const def = JSON.parse(s.files.get(path)!);
    def.definition.props.unit = 'shared';
    await page.getByLabel('Definition JSON', { exact: true }).fill(JSON.stringify(def));
    s.lose();
    await page.getByRole('button', { name: 'Publish definition', exact: true }).click();
    await expect(
      page.getByRole('button', { name: 'Retry publication', exact: true }),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Retry publication', exact: true }).click();
    await expect(
      page.getByRole('button', { name: 'Publish definition', exact: true }),
    ).toBeDisabled();
    await expect(page.locator('[data-app-node="count"]')).toContainText('shared');
    expect(JSON.parse(s.files.get(path)!).version).toBe(2);
    await page
      .getByRole('combobox', { name: 'Component instance', exact: true })
      .selectOption('count');
    await page.getByLabel('Release pin', { exact: true }).fill('1');
    await page.getByRole('button', { name: 'Apply instance overrides', exact: true }).click();
    await page.getByRole('button', { name: 'Publish app', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Publish app', exact: true })).toBeDisabled();
    await expect(page.locator('[data-app-node="count"]')).not.toContainText('shared');
    await page.getByRole('button', { name: 'Preview app', exact: true }).click();
    await page.screenshot({ path: `../../docs/screenshots/app-definition-runtime-${size}.png` });
    if (mobile)
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        360,
      );
  });
  test(`promotion undo restores original app ${size}`, async ({ page }) => {
    const s = await setup(page, mobile);
    const original = s.files.get('Mindspace.app.json');
    await builder(page);
    await promote(page);
    await page.getByRole('button', { name: 'Undo last change', exact: true }).click();
    await expect.poll(() => s.files.has(path)).toBe(false);
    expect(s.files.get('Mindspace.app.json')).toBe(original);
    await expect(page.locator('[data-app-node="count"]')).toContainText('2');
  });
  test(`reader can inspect builder but cannot promote ${size}`, async ({ page }) => {
    const s = await setup(page, mobile, true);
    await builder(page);
    await page.getByText('Promote published instance', { exact: true }).click();
    await expect(
      page.getByRole('button', { name: 'Promote instance', exact: true }),
    ).toBeDisabled();
    await expect(
      page.getByRole('button', { name: 'Apply instance overrides', exact: true }),
    ).toBeDisabled();
    expect(s.writes).toEqual([]);
  });
  test(`definition collision and stale authoring retain source ${size}`, async ({ page }) => {
    const s = await setup(page, mobile);
    await builder(page);
    await promote(page);
    const draft = page.getByLabel('Definition JSON', { exact: true });
    await expect
      .poll(async () => {
        try {
          return typeof JSON.parse(await draft.inputValue())?.definition === 'object';
        } catch {
          return false;
        }
      })
      .toBe(true);
    const def = JSON.parse(await draft.inputValue());
    def.definition.props.label = 'Retained draft';
    await draft.fill(JSON.stringify(def));
    s.save(path, s.files.get(path)!);
    await page.getByRole('button', { name: 'Publish definition', exact: true }).click();
    await expect(page.getByRole('alert').last()).toContainText('Definition changed');
    expect(await draft.inputValue()).toContain('Retained draft');
    expect(JSON.parse(s.files.get(path)!).version).toBe(1);
    await page.getByRole('button', { name: 'Discard definition draft', exact: true }).click();
    await page.getByRole('button', { name: 'Promote instance', exact: true }).click();
    await expect(page.getByRole('alert').last()).toContainText('already exists');
  });
  test(`native preset form preserves dirty inputs when definition action changes ${size}`, async ({
    page,
  }) => {
    const presetPath = 'Components/form.app-component.json';
    const s = await setup(page, mobile, false, true, 'expenses', (app, db) => {
      app.actions.other = structuredClone(app.actions.save);
      const p = promoteAppDefinition(
        JSON.stringify(app),
        { 'Apps/Expenses/Transactions.database.json': JSON.stringify(db) },
        1,
        'entry-form',
        presetPath,
        'form',
        'Native entry',
      );
      Object.assign(app, JSON.parse(p.operations[1].text));
      return [{ path: presetPath, text: p.operations[0].text }];
    });
    await page.getByRole('button', { name: 'Transactions', exact: true }).click();
    await page.getByLabel('Description', { exact: true }).fill('Keep my lunch');
    const d = JSON.parse(s.files.get(presetPath)!);
    d.definition.props.action = 'other';
    d.version = 2;
    s.save(presetPath, JSON.stringify(d));
    s.save('Mindspace.app.json', s.files.get('Mindspace.app.json')!);
    await expect(
      page.getByRole('alert').filter({ hasText: 'Reusable components changed' }),
    ).toBeVisible();
    await expect(page.getByLabel('Description', { exact: true })).toHaveValue('Keep my lunch');
    await expect(page.getByRole('button', { name: 'Save record', exact: true })).toBeDisabled();
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(
      page.getByRole('alert').filter({ hasText: 'Reusable components changed' }),
    ).toHaveCount(0);
    await page.getByLabel('Description', { exact: true }).fill('New lunch');
    await page.getByLabel('Amount', { exact: true }).fill('100');
    await page.getByLabel('Category', { exact: true }).selectOption('Food');
    await page.getByRole('button', { name: 'Save record', exact: true }).click();
    await expect(page.getByLabel('Description', { exact: true })).toHaveValue('');
    expect(
      JSON.parse(s.files.get('Apps/Expenses/Transactions.database.json')!).rows[0].values.name,
    ).toBe('New lunch');
  });
}
