import { test, expect } from '@playwright/test';
import { setup } from './helpers/composition';
for (const mobile of [false, true]) {
  test(`generic app queries state and navigation ${mobile ? 'phone' : 'desktop'}`, async ({
    page,
  }) => {
    const s = await setup(page, mobile);
    await expect(page.locator('[data-app-node="count"]')).toContainText('2');
    await expect(page.locator('[data-app-node="total"]')).toContainText('42');
    await page.getByRole('button', { name: 'Browse records', exact: true }).click();
    await page.getByLabel('Category (exact match)', { exact: true }).fill('Study');
    await expect(page.locator('[data-app-node="filtered-count"]')).toContainText('1');
    await expect(page.locator('[data-app-node="records-list"]')).toContainText('Book');
    await page.goBack();
    await expect(page.getByRole('heading', { name: 'Your personal hub' })).toBeVisible();
    expect(s.writes).toEqual([]);
    s.data();
    await expect(page.locator('[data-app-node="count"]')).toContainText('3');
    await expect(page.locator('[data-app-node="total"]')).toContainText('50');
  });
  test(`instance JSX override publication and inherited reset ${mobile ? 'phone' : 'desktop'}`, async ({
    page,
  }) => {
    const s = await setup(page, mobile);
    await page.getByRole('button', { name: 'App builder', exact: true }).click();
    await page
      .getByRole('combobox', { name: 'Component instance', exact: true })
      .selectOption('count');
    await page.getByLabel('Instance properties (JSON)').fill('{"label":"My count"}');
    await page
      .getByLabel('Local JSX override', { exact: true })
      .fill('<Card><Heading><Value property="label"/></Heading><Value property="value"/></Card>');
    await expect(page.getByRole('button', { name: 'Publish app', exact: true })).toBeDisabled();
    await page.getByRole('button', { name: 'Apply instance overrides', exact: true }).click();
    await expect(page.locator('[data-app-node="count"]')).toContainText('My count');
    await expect(page.locator('[data-app-node="total"]')).toContainText('Total amount');
    expect(s.writes).toHaveLength(0);
    await page.getByRole('button', { name: 'Publish app', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Publish app', exact: true })).toBeDisabled();
    const app = JSON.parse(s.files.get('Mindspace.app.json')!);
    expect(app.variants['summary-card'].props).toEqual({ unit: 'records' });
    await page.getByRole('button', { name: 'Reset properties and JSX', exact: true }).click();
    await expect(page.locator('[data-app-node="count"]')).toContainText('Total');
    await page.getByRole('button', { name: 'Publish app', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Publish app', exact: true })).toBeDisabled();
    await page
      .getByRole('combobox', { name: 'Component instance', exact: true })
      .scrollIntoViewIfNeeded();
    await page.screenshot({
      path: `../../docs/screenshots/app-composition-builder-${mobile ? 'mobile' : 'desktop'}.png`,
    });
    await page.getByRole('button', { name: 'Preview app', exact: true }).click();
    await page.screenshot({
      path: `../../docs/screenshots/app-composition-preview-${mobile ? 'mobile' : 'desktop'}.png`,
    });
    expect(s.writes.every((path) => path === 'Mindspace.app.json')).toBe(true);
  });
  test(`variant source editing validates before publish ${mobile ? 'phone' : 'desktop'}`, async ({
    page,
  }) => {
    const s = await setup(page, mobile);
    await page.getByRole('button', { name: 'App builder', exact: true }).click();
    await page.getByText('App source and variants', { exact: true }).click();
    const source = page.getByRole('textbox', { name: 'App composition JSON', exact: true });
    const app = JSON.parse(await source.inputValue());
    app.variants['summary-card'].props.unit = 'items';
    await source.fill(JSON.stringify(app));
    await page.getByRole('button', { name: 'Validate and preview source', exact: true }).click();
    await expect(page.locator('[data-app-node="count"]')).toContainText('items');
    await page.getByRole('button', { name: 'Publish app', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Publish app', exact: true })).toBeDisabled();
    app.variants.loop = { base: 'loop' };
    await source.fill(JSON.stringify(app));
    await page.getByRole('button', { name: 'Validate and preview source', exact: true }).click();
    await expect(page.getByRole('alert').first()).toContainText('cycle');
    await expect(page.getByRole('button', { name: 'Publish app', exact: true })).toBeDisabled();
    expect(s.writes).toHaveLength(1);
  });
  test(`publication retry and stale source recovery ${mobile ? 'phone' : 'desktop'}`, async ({
    page,
  }) => {
    const s = await setup(page, mobile);
    await page.getByRole('button', { name: 'App builder', exact: true }).click();
    await page
      .getByRole('combobox', { name: 'Component instance', exact: true })
      .selectOption('count');
    await page.getByLabel('Instance properties (JSON)').fill('{"label":"Retained"}');
    await page.getByRole('button', { name: 'Apply instance overrides', exact: true }).click();
    s.lose();
    await page.getByRole('button', { name: 'Publish app', exact: true }).click();
    await page.getByRole('button', { name: 'Retry publication', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Retry publication', exact: true })).toHaveCount(
      0,
    );
    await expect(page.getByRole('button', { name: 'Publish app', exact: true })).toBeDisabled();
    expect(s.writes.filter((p) => p === 'Mindspace.app.json')).toHaveLength(1);
    await page.getByLabel('Instance properties (JSON)').fill('{"label":"Keep my draft"}');
    await page.getByRole('button', { name: 'Apply instance overrides', exact: true }).click();
    s.remote();
    await page.waitForTimeout(5500);
    await expect(page.getByText('App source changed remotely.', { exact: false })).toBeVisible();
    await page.getByRole('button', { name: 'Publish app', exact: true }).click();
    await expect(page.getByRole('alert').first()).toContainText('App source changed');
    await expect(page.getByLabel('Instance properties (JSON)')).toHaveValue(
      '{"label":"Keep my draft"}',
    );
    await page.getByRole('button', { name: 'Discard draft', exact: true }).click();
    await expect(page.locator('app-composition').getByText('Remote hub', { exact: true })).toBeVisible();
  });
  test(`malformed app recovery respects concurrent source ${mobile ? 'phone' : 'desktop'}`, async ({
    page,
  }) => {
    const s = await setup(page, mobile);
    s.invalid();
    const source = page.getByRole('textbox', { name: 'Recover app source', exact: true });
    await expect(source).toBeVisible();
    const app = JSON.parse(s.starter.operations.find((o) => o.path === 'Mindspace.app.json')!.text);
    app.title = 'Recovered hub';
    const repaired = JSON.stringify(app);
    await source.fill(repaired);
    s.remote();
    await expect(page.getByRole('alert')).toContainText('changed remotely');
    await page.getByRole('button', { name: 'Validate and publish recovery', exact: true }).click();
    await expect(source).toHaveValue(repaired);
    expect(JSON.parse(s.files.get('Mindspace.app.json')!).title).toBe('Remote hub');
    await page.getByRole('button', { name: 'Discard recovery draft', exact: true }).click();
    await expect(source).toHaveValue(s.files.get('Mindspace.app.json')!);
    await source.fill(repaired);
    await expect(source).toHaveValue(repaired);
    await page.getByRole('button', { name: 'Validate and publish recovery', exact: true }).click();
    await expect(page.locator('app-composition').getByText('Recovered hub', { exact: true })).toBeVisible();
  });
  test(`generic app viewer can inspect without publishing ${mobile ? 'phone' : 'desktop'}`, async ({
    page,
  }) => {
    const s = await setup(page, mobile, true);
    await page.getByRole('button', { name: 'App builder', exact: true }).click();
    await page
      .getByRole('combobox', { name: 'Component instance', exact: true })
      .selectOption('count');
    await expect(page.getByLabel('Instance properties (JSON)')).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Publish app', exact: true })).toBeDisabled();
    expect(s.writes).toHaveLength(0);
  });
  test(`generic app installs an empty independent composition ${mobile ? 'phone' : 'desktop'}`, async ({
    page,
  }) => {
    const s = await setup(page, mobile, false, false);
    if (mobile) {
      await page.getByTestId('nav-new').click();
      await page.getByRole('button', { name: 'Create composable app', exact: true }).click();
    } else {
      await page.keyboard.press('Control+p');
      await page.getByRole('button', { name: 'App: Create a composable personal hub', exact: true }).click();
    }
    await expect(page.getByRole('heading', { name: 'Your personal hub' })).toBeVisible();
    expect(JSON.parse(s.files.get('Mindspace.app.json')!).version).toBe(2);
    expect(JSON.parse(s.files.get('App/Records.database.json')!).rows).toEqual([]);
  });
}
