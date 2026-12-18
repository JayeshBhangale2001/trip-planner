import { test, expect, type Page } from '@playwright/test';
import { setup } from './helpers/composition';
async function fill(page: Page, name = 'Lunch') {
  await page.getByLabel('Description', { exact: true }).fill(name);
  await page.getByLabel('Amount', { exact: true }).fill('100');
  await page.getByLabel('Fee', { exact: true }).fill('5');
  await page.getByLabel('Category', { exact: true }).selectOption('Food');
  await page.getByLabel('Paid', { exact: true }).check();
}
const database = 'Apps/Expenses/Transactions.database.json';
for (const mobile of [false, true]) {
  const size = mobile ? 'mobile' : 'desktop';
  test(`record forms create edit delete undo and native calculations ${size}`, async ({ page }) => {
    const s = await setup(page, mobile, false, true, 'expenses');
    await page.getByRole('button', { name: 'Transactions', exact: true }).click();
    await fill(page);
    await page.getByRole('button', { name: 'Overview', exact: true }).click();
    await expect(page.getByRole('alert').first()).toContainText('Save or cancel');
    await page.getByRole('button', { name: 'Save record', exact: true }).click();
    await expect(page.getByLabel('Description', { exact: true })).toHaveValue('');
    const db = JSON.parse(s.files.get(database)!);
    expect(db.rows).toHaveLength(1);
    expect(db.rows[0].values.total).toBeUndefined();
    const id = db.rows[0].id;
    await expect(page.locator('[data-app-node="entries"]')).toContainText('105');
    await page.locator('.record-table').evaluate((el) => (el.scrollLeft = 0));
    if (mobile)
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        360,
      );
    await page
      .locator('[data-app-node="entries"]')
      .screenshot({ path: `../../docs/screenshots/app-records-table-${size}.png` });
    await page.getByRole('button', { name: 'Overview', exact: true }).click();
    await expect(page.locator('[data-app-node="total"]')).toContainText('105');
    await page.locator('app-composition header').scrollIntoViewIfNeeded();
    await page.screenshot({ path: `../../docs/screenshots/app-records-overview-${size}.png` });
    await page.getByLabel('Currency', { exact: true }).selectOption('USD');
    await expect(page.locator('[data-app-node="total"]')).toContainText('0');
    await page.getByLabel('Currency', { exact: true }).selectOption('INR');
    await page.getByRole('button', { name: 'Details', exact: true }).click();
    await page.getByLabel('Transaction', { exact: true }).selectOption(id);
    await expect(page.locator('[data-app-node="detail"]')).toContainText('Lunch');
    await expect(page.locator('[data-app-node="detail"]')).toContainText('105');
    await page.getByRole('button', { name: 'Transactions', exact: true }).click();
    await page.getByRole('button', { name: 'Edit record ' + id, exact: true }).click();
    await page.getByLabel('Amount', { exact: true }).fill('120');
    if (mobile) {
      await page
        .getByRole('heading', { name: 'Edit Record', exact: true })
        .scrollIntoViewIfNeeded();
      await page.screenshot({ path: `../../docs/screenshots/app-records-form-${size}.png` });
    } else
      await page
        .getByRole('region', { name: 'Edit record', exact: true })
        .screenshot({ path: `../../docs/screenshots/app-records-form-${size}.png` });
    await page.getByRole('button', { name: 'Save record', exact: true }).click();
    await expect(page.getByLabel('Description', { exact: true })).toHaveValue('');
    await expect(page.locator('[data-app-node="entries"]')).toContainText('125');
    await page.getByRole('button', { name: 'Delete record ' + id, exact: true }).click();
    expect(JSON.parse(s.files.get(database)!).rows).toHaveLength(1);
    await page.getByRole('button', { name: 'Confirm delete', exact: true }).click();
    await expect(page.getByRole('dialog', { name: 'Confirm record deletion' })).toHaveCount(0);
    expect(JSON.parse(s.files.get(database)!).rows).toEqual([]);
    await page.getByRole('button', { name: 'Undo last change', exact: true }).click();
    await expect(page.locator('[data-app-node="entries"]')).toContainText('Lunch');
    expect(s.writes.every((p) => p === database)).toBe(true);
  });
  test(`record drafts survive reload and reject stale database ${size}`, async ({ page }) => {
    const s = await setup(page, mobile, false, true, 'expenses');
    await page.getByRole('button', { name: 'Transactions', exact: true }).click();
    await fill(page, 'Keep my inputs');
    await expect
      .poll(() =>
        page.evaluate(() => Object.keys(localStorage).filter((k) => k.includes('-form-')).length),
      )
      .toBe(1);
    await page.reload();
    await expect(page.getByLabel('Description', { exact: true })).toHaveValue('Keep my inputs');
    await expect(page.getByText('Recovered an unsaved form draft.', { exact: true })).toBeVisible();
    s.save(database, s.files.get(database)!);
    await expect(
      page.getByText('Source changed. Your inputs are retained.', { exact: false }),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Save record', exact: true }).click();
    await expect(page.getByRole('alert').last()).toContainText('Database changed');
    await expect(page.getByLabel('Description', { exact: true })).toHaveValue('Keep my inputs');
    expect(JSON.parse(s.files.get(database)!).rows).toEqual([]);
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(page.getByLabel('Description', { exact: true })).toHaveValue('');
  });
  test(`interrupted record command retries without duplication ${size}`, async ({ page }) => {
    const s = await setup(page, mobile, false, true, 'expenses');
    await page.getByRole('button', { name: 'Transactions', exact: true }).click();
    await fill(page);
    s.lose();
    await page.getByRole('button', { name: 'Save record', exact: true }).click();
    await page.getByRole('button', { name: 'Retry save', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Retry save', exact: true })).toHaveCount(0);
    await expect(page.getByLabel('Description', { exact: true })).toHaveValue('');
    expect(JSON.parse(s.files.get(database)!).rows).toHaveLength(1);
    expect(s.writes).toHaveLength(1);
  });
  test(`editing drafts and schema recovery retain user inputs ${size}`, async ({ page }) => {
    const s = await setup(page, mobile, false, true, 'expenses');
    await page.getByRole('button', { name: 'Transactions', exact: true }).click();
    await fill(page);
    await page.getByRole('button', { name: 'Save record', exact: true }).click();
    await expect(page.getByLabel('Description', { exact: true })).toHaveValue('');
    const id = JSON.parse(s.files.get(database)!).rows[0].id;
    await page.getByRole('button', { name: 'Edit record ' + id, exact: true }).click();
    await page.getByLabel('Notes', { exact: true }).fill('Recovered edit');
    await page.reload();
    await page.getByRole('button', { name: 'Edit record ' + id, exact: true }).click();
    await expect(page.getByLabel('Notes', { exact: true })).toHaveValue('Recovered edit');
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    await page.getByLabel('Description', { exact: true }).fill('Export me');
    await expect
      .poll(() =>
        page.evaluate(() => Object.keys(localStorage).filter((k) => k.includes('-form-')).length),
      )
      .toBe(1);
    await page.evaluate(() => {
      const key = Object.keys(localStorage).find((k) => k.includes('-form-'))!;
      const draft = JSON.parse(localStorage.getItem(key)!);
      draft.values.unknown = 'Keep this';
      localStorage.setItem(key, JSON.stringify(draft));
    });
    await page.reload();
    await expect(
      page.getByRole('button', { name: 'Download saved draft', exact: true }),
    ).toBeVisible();
    await expect(page.getByLabel('Description', { exact: true })).toBeDisabled();
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(page.getByLabel('Description', { exact: true })).toBeEnabled();
    expect(JSON.parse(s.files.get(database)!).rows).toHaveLength(1);
  });
  test(`lost process receipt cannot create a duplicate record ${size}`, async ({ page }) => {
    const s = await setup(page, mobile, false, true, 'expenses');
    await page.getByRole('button', { name: 'Transactions', exact: true }).click();
    await fill(page);
    s.lose();
    await page.getByRole('button', { name: 'Save record', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Retry save', exact: true })).toBeVisible();
    await page.evaluate(() => sessionStorage.clear());
    await page.reload();
    await expect(
      page.getByText('This draft identity already exists.', { exact: false }),
    ).toBeVisible();
    await expect(page.getByRole('button', { name: 'Save record', exact: true })).toBeDisabled();
    expect(JSON.parse(s.files.get(database)!).rows).toHaveLength(1);
    expect(s.writes).toHaveLength(1);
  });
  test(`record viewer cannot mutate ${size}`, async ({ page }) => {
    const s = await setup(page, mobile, true, true, 'expenses');
    await page.getByRole('button', { name: 'Transactions', exact: true }).click();
    await expect(page.getByLabel('Description', { exact: true })).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Save record', exact: true })).toBeDisabled();
    expect(s.writes).toEqual([]);
  });
  test(`expense template installs empty native data ${size}`, async ({ page }) => {
    const s = await setup(page, mobile, false, false, 'expenses');
    if (mobile) {
      await page.getByTestId('nav-new').click();
      await page.getByRole('button', { name: 'Create expense tracker', exact: true }).click();
    } else {
      await page.keyboard.press('Control+p');
      await page.getByRole('button', { name: 'App: Create an expense tracker', exact: true }).click();
    }
    await expect(page.getByRole('heading', { name: 'Your money, clearly.' })).toBeVisible();
    expect(JSON.parse(s.files.get(database)!).rows).toEqual([]);
    expect(JSON.parse(s.files.get('Mindspace.app.json')!).version).toBe(2);
  });
}
