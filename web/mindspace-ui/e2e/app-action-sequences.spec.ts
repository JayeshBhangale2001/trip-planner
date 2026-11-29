import { test, expect, type Page } from '@playwright/test';
import { setup } from './helpers/composition';
import type { AppComposition, AppNode } from '../src/app/mindspace/lib/app-composition';
const primary = 'Apps/Expenses/Transactions.database.json',
  target = 'Apps/Expenses/Companions.database.json';
function configure(app: AppComposition, db: any, invalid = false) {
  app.queries.companions = { path: target, limit: 50, sum: 'amount' };
  app.actions.companion = {
    kind: 'save-record',
    query: 'companions',
    fields: [
      { property: 'name' },
      { property: 'amount', min: 0 },
      { property: 'currency' },
      { property: 'parent', query: 'transactions', required: true, maxItems: 1 },
    ],
  };
  const save = app.actions.save;
  if (save.kind !== 'save-record') throw Error('fixture');
  save.steps = [
    {
      id: 'copy',
      action: 'companion',
      values: {
        name: { input: 'name' },
        amount: invalid ? { value: -1 } : { input: 'amount' },
        currency: { state: 'currency' },
        parent: { record: 'relation' },
      },
    },
  ];
  app.state.selected = 'old';
  app.actions.clear = { kind: 'set-state', state: 'selected', value: '' };
  app.actions.home = { kind: 'navigate', screen: 'overview' };
  app.actions.finished = { kind: 'sequence', actions: ['clear', 'home'] };
  save.onSuccess = 'finished';
  app.actions.usd = { kind: 'set-state', state: 'currency', value: 'USD' };
  app.actions.records = { kind: 'navigate', screen: 'records' };
  app.actions.openUsd = { kind: 'sequence', actions: ['usd', 'records'] };
  app.screens[0].root.slots!.content.push(
    {
      id: 'companion-count',
      component: 'ui.metric',
      props: { label: 'Companion records' },
      bindings: { value: { query: 'companions', field: 'count' } },
    },
    {
      id: 'companion-rows',
      component: 'ui.record-table',
      props: { query: 'companions', fields: 'name,amount,currency,parent' },
    },
    {
      id: 'open-usd',
      component: 'ui.button',
      props: { label: 'New USD entry', action: 'openUsd' },
    },
  );
  app.screens[1].root.slots!.content.push({
    id: 'go-home',
    component: 'ui.button',
    props: { label: 'Return to overview', action: 'finished' },
  });
  return [
    {
      path: target,
      text: JSON.stringify({
        ...db,
        name: 'Companions',
        properties: [
          ...db.properties,
          { id: 'parent', name: 'Parent', type: 'relation', database: primary },
        ],
        rows: [],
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
  test(`atomic companion save, edit and undo with post-save UI sequence ${device}`, async ({
    page,
  }) => {
    const s = await setup(page, mobile, false, true, 'expenses', configure);
    await page.getByRole('button', { name: 'Transactions', exact: true }).click();
    await fill(page);
    await expect(page.getByRole('note')).toContainText('1 additional record');
    await page.getByRole('note').scrollIntoViewIfNeeded();
    await page.screenshot({
      path: `../../docs/screenshots/app-action-sequence-form-${device}.png`,
    });
    await page.getByRole('button', { name: 'Save record', exact: true }).click();
    await expect(page).toHaveURL(/screen=overview/);
    expect(JSON.parse(s.files.get(primary)!).rows).toHaveLength(1);
    expect(JSON.parse(s.files.get(target)!).rows).toHaveLength(1);
    await expect(page.locator('[data-app-node="companion-count"] strong')).toHaveText('1');
    await expect(page.locator('[data-app-node="companion-rows"]')).toContainText('Lunch');
    await page.locator('[data-app-node="companion-count"]').scrollIntoViewIfNeeded();
    await page.screenshot({ path: `../../docs/screenshots/app-action-sequence-${device}.png` });
    await page.getByRole('button', { name: 'Transactions', exact: true }).click();
    await page.getByRole('button', { name: /^Edit record / }).click();
    await page.getByLabel('Amount', { exact: true }).fill('40');
    await page.getByRole('button', { name: 'Save record', exact: true }).click();
    await expect(page).toHaveURL(/screen=overview/);
    expect(JSON.parse(s.files.get(target)!).rows).toHaveLength(1);
    expect(JSON.parse(s.files.get(target)!).rows[0].values.amount).toBe(40);
    await page.getByRole('button', { name: 'Undo last change', exact: true }).click();
    await expect.poll(() => JSON.parse(s.files.get(target)!).rows[0].values.amount).toBe(20);
    expect(JSON.parse(s.files.get(primary)!).rows[0].values.amount).toBe(20);
  });
  test(`lost batch response recovers after reload without duplicate records or premature navigation ${device}`, async ({
    page,
  }) => {
    const s = await setup(page, mobile, false, true, 'expenses', configure);
    await page.getByRole('button', { name: 'Transactions', exact: true }).click();
    await fill(page);
    s.lose();
    await page.getByRole('button', { name: 'Save record', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Retry save', exact: true })).toBeVisible();
    await expect(page).toHaveURL(/screen=records/);
    expect(JSON.parse(s.files.get(target)!).rows).toHaveLength(1);
    await page.reload();
    await expect(page.getByRole('button', { name: 'Retry save', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Retry save', exact: true }).click();
    await expect(page).toHaveURL(/screen=overview/);
    expect(JSON.parse(s.files.get(primary)!).rows).toHaveLength(1);
    expect(JSON.parse(s.files.get(target)!).rows).toHaveLength(1);
  });
  test(`later-step validation fails before any write and cancel does not run onSuccess ${device}`, async ({
    page,
  }) => {
    const s = await setup(page, mobile, false, true, 'expenses', (a, d) => configure(a, d, true));
    await page.getByRole('button', { name: 'Transactions', exact: true }).click();
    await fill(page);
    await page.getByRole('button', { name: 'Save record', exact: true }).click();
    await expect(page.getByRole('alert').last()).toContainText('outside the allowed range');
    expect(JSON.parse(s.files.get(primary)!).rows).toHaveLength(0);
    expect(JSON.parse(s.files.get(target)!).rows).toHaveLength(0);
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(page.getByLabel('Description', { exact: true })).toHaveValue('');
    await expect(page).toHaveURL(/screen=records/);
  });
  test(`stale companion blocks the complete batch at commit ${device}`, async ({ page }) => {
    const s = await setup(page, mobile, false, true, 'expenses', configure);
    await page.getByRole('button', { name: 'Transactions', exact: true }).click();
    await fill(page);
    await page.route(
      /\/api\/vault\/commands(?:\?|$)/,
      async (route) => {
        s.save(target, s.files.get(target)!);
        await route.fallback();
      },
      { times: 1 },
    );
    await page.getByRole('button', { name: 'Save record', exact: true }).click();
    await expect(page.getByRole('alert').last()).toContainText('Database changed');
    await expect(page).toHaveURL(/screen=records/);
    expect(JSON.parse(s.files.get(primary)!).rows).toHaveLength(0);
    expect(JSON.parse(s.files.get(target)!).rows).toHaveLength(0);
    await expect(page.getByLabel('Description', { exact: true })).toHaveValue('Lunch');
  });
  test(`readers can run transient UI sequences but cannot submit record batches ${device}`, async ({
    page,
  }) => {
    const s = await setup(page, mobile, true, true, 'expenses', configure);
    await page.getByRole('button', { name: 'New USD entry', exact: true }).click();
    await expect(page).toHaveURL(/screen=records/);
    await expect(page.getByLabel('Currency', { exact: true }).last()).toHaveValue('USD');
    await expect(page.getByRole('button', { name: 'Save record', exact: true })).toBeDisabled();
    expect(s.writes).toEqual([]);
  });
}
