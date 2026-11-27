import { test, expect } from '@playwright/test';
import { setup } from './helpers/composition';
import type { AppComposition } from '../src/app/mindspace/lib/app-composition';
const configure = (app: AppComposition, db: any) => {
  app.queries.transactions.limit = 2;
  db.rows = Array.from({ length: 5 }, (_, i) => ({
    id: 'row-' + (i + 1),
    created: '2026-11-27',
    updated: '2026-11-27',
    values: {
      name: 'Expense ' + (i + 1),
      date: '2026-11-27',
      amount: i + 1,
      fee: 0,
      currency: i === 4 ? 'USD' : 'INR',
      category: 'Food',
      paid: false,
      notes: 'Fixture',
    },
  }));
};
for (const mobile of [false, true]) {
  const device = mobile ? 'mobile' : 'desktop';
  test(`paged app lists and tables share state and complete totals ${device}`, async ({ page }) => {
    const s = await setup(page, mobile, false, true, 'expenses', configure);
    const pager = page.getByRole('region', { name: 'Transactions pagination', exact: true });
    await expect(pager).toContainText('Transactions 1–2 of 4');
    await expect(page.locator('[data-app-node="total"]')).toContainText('10');
    await expect(page.locator('[data-app-node="recent"]')).toContainText('Expense 1');
    await expect(page.locator('[data-app-node="recent"]')).not.toContainText('Expense 3');
    await page.getByRole('button', { name: 'Next page', exact: true }).click();
    await expect(pager).toContainText('Page 2 of 2');
    await expect(page.locator('[data-app-node="recent"]')).toContainText('Expense 3');
    await expect(page.locator('[data-app-node="total"]')).toContainText('10');
    await page
      .getByRole('region', { name: 'Transactions pagination', exact: true })
      .scrollIntoViewIfNeeded();
    await page.screenshot({ path: `../../docs/screenshots/app-pagination-overview-${device}.png` });
    await page.getByRole('button', { name: 'Transactions', exact: true }).click();
    await expect(pager).toContainText('Transactions 3–4 of 4');
    await expect(page.locator('[data-app-node="entries"]')).toContainText('Expense 3');
    await page.getByLabel('Description', { exact: true }).fill('Keep my form');
    await expect(page.getByRole('button', { name: 'Previous page', exact: true })).toBeDisabled();
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    await page.getByRole('button', { name: 'First page', exact: true }).click();
    await expect(page.locator('[data-app-node="entries"]')).toContainText('Expense 1');
    expect(s.writes).toEqual([]);
  });
  test(`selection remains visible across pages and filters reset pagination ${device}`, async ({
    page,
  }) => {
    const s = await setup(page, mobile, false, true, 'expenses', configure);
    await page.getByRole('button', { name: 'Details', exact: true }).click();
    await page.getByLabel('Transaction', { exact: true }).selectOption('row-1');
    await page.getByRole('button', { name: 'Next page', exact: true }).click();
    await expect(page.getByLabel('Transaction', { exact: true })).toHaveValue('row-1');
    await expect(page.locator('[data-app-node="detail"]')).toContainText('Expense 1');
    await page.getByLabel('Transaction', { exact: true }).selectOption('row-4');
    await expect(page.locator('[data-app-node="detail"]')).toContainText('Expense 4');
    await page.getByRole('button', { name: 'Overview', exact: true }).click();
    await page.getByLabel('Currency', { exact: true }).selectOption('USD');
    await expect(page.getByRole('region', { name: 'Transactions pagination' })).toContainText(
      'Page 1 of 1',
    );
    await expect(page.locator('[data-app-node="total"]')).toContainText('5');
    await page.getByRole('button', { name: 'Details', exact: true }).click();
    await expect(page.locator('[data-app-node="detail"]')).toContainText(
      'Choose an available record.',
    );
    await expect(page.getByLabel('Transaction', { exact: true })).toHaveValue('');
    expect(s.writes).toEqual([]);
  });
  test(`last-page deletion clamps and undo preserves full totals ${device}`, async ({ page }) => {
    const s = await setup(page, mobile, false, true, 'expenses', (app, db) => {
      configure(app, db);
      db.rows = db.rows.filter((r: any) => r.id !== 'row-4');
    });
    await page.getByRole('button', { name: 'Transactions', exact: true }).click();
    await page.getByRole('button', { name: 'Last page', exact: true }).click();
    await expect(page.getByRole('region', { name: 'Transactions pagination' })).toContainText(
      'Transactions 3–3 of 3',
    );
    await page.getByRole('button', { name: 'Edit record row-3', exact: true }).click();
    await page.getByLabel('Amount', { exact: true }).fill('30');
    await page.getByRole('button', { name: 'Save record', exact: true }).click();
    await expect(page.getByLabel('Description', { exact: true })).toHaveValue('');
    await page.getByRole('button', { name: 'Delete record row-3', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Previous page', exact: true })).toBeDisabled();
    await page.getByRole('button', { name: 'Confirm delete', exact: true }).click();
    await expect(page.getByRole('region', { name: 'Transactions pagination' })).toContainText(
      'Transactions 1–2 of 2',
    );
    await page.getByRole('button', { name: 'Undo last change', exact: true }).click();
    await expect(page.getByRole('region', { name: 'Transactions pagination' })).toContainText(
      'Transactions 3–3 of 3',
    );
    await page.getByRole('button', { name: 'Overview', exact: true }).click();
    await expect(page.locator('[data-app-node="total"]')).toContainText('33');
    expect(s.writes).toHaveLength(3);
  });
  test(`viewers paginate and empty queries disable paging ${device}`, async ({ page }) => {
    const s = await setup(page, mobile, true, true, 'expenses', configure);
    await page.getByRole('button', { name: 'Next page', exact: true }).click();
    await expect(page.getByRole('region', { name: 'Transactions pagination' })).toContainText(
      'Page 2 of 2',
    );
    await page.getByLabel('Currency', { exact: true }).selectOption('EUR');
    await expect(page.getByRole('region', { name: 'Transactions pagination' })).toContainText(
      'Transactions 0–0 of 0',
    );
    for (const name of ['First page', 'Previous page', 'Next page', 'Last page'])
      await expect(page.getByRole('button', { name, exact: true })).toBeDisabled();
    await page
      .getByRole('region', { name: 'Transactions pagination', exact: true })
      .scrollIntoViewIfNeeded();
    await page.screenshot({ path: `../../docs/screenshots/app-pagination-empty-${device}.png` });
    expect(s.writes).toEqual([]);
  });
}
