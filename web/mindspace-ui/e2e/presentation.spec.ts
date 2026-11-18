import { expect, test } from '@playwright/test';
import { designFixture, designDatabase } from './support/design-fixture';
for (const mobile of [false, true])
  for (const dark of [false, true]) {
    test(`document and database presentation ${mobile ? 'phone' : 'desktop'} ${dark ? 'dark' : 'light'}`, async ({
      page,
    }) => {
      const f = await designFixture(page, mobile, dark),
        editor = page.getByTestId('visual-editor');
      await expect(editor).toBeVisible();
      const heading = editor.getByRole('heading', { name: 'Product launch', exact: true });
      await expect(heading).toBeVisible();
      expect(await heading.evaluate((el) => getComputedStyle(el).fontFamily)).not.toMatch(
        /Georgia|Fraunces/,
      );
      expect(
        await heading.evaluate((el) => parseFloat(getComputedStyle(el).fontSize)),
      ).toBeGreaterThanOrEqual(mobile ? 30 : 38);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
      if (!mobile) {
        await expect(page.locator('.meta')).toHaveCount(0);
        await expect(
          page.getByRole('button', { name: 'Change page icon', exact: true }),
        ).toBeVisible();
      }
      if (process.env['UPDATE_DESIGN_SCREENSHOTS'])
        await page.screenshot({
          path: `../../docs/screenshots/notion-page-${mobile ? 'mobile' : 'desktop'}-${dark ? 'dark' : 'light'}.png`,
          fullPage: true,
        });
      await page.getByRole('button', { name: 'Insert block', exact: true }).click();
      const menu = page.getByTestId('slash-menu');
      await expect(menu.locator('.command-thumbnail').first()).toBeVisible();
      await expect(menu.getByRole('option').first()).toContainText('Text');
      await page.getByRole('textbox', { name: 'Search commands' }).fill('heading');
      await expect(menu.getByRole('option', { name: /^Heading [1-6]/ })).toHaveCount(6);
      if (process.env['UPDATE_DESIGN_SCREENSHOTS'])
        await page.screenshot({
          path: `../../docs/screenshots/notion-commands-${mobile ? 'mobile' : 'desktop'}-${dark ? 'dark' : 'light'}.png`,
          fullPage: true,
        });
      await page.keyboard.press('Escape');
      await expect(menu).toHaveCount(0);
      expect(f.writes).toHaveLength(0);
      await designDatabase(page, mobile);
      await expect(page.getByLabel('Database name')).toHaveValue('Launch projects');
      await expect(page.locator('tbody tr')).toHaveCount(3);
      await expect(page.locator('tbody output').first()).toHaveText('960');
      if (process.env['UPDATE_DESIGN_SCREENSHOTS'])
        await page.screenshot({
          path: `../../docs/screenshots/notion-table-${mobile ? 'mobile' : 'desktop'}-${dark ? 'dark' : 'light'}.png`,
          fullPage: true,
        });
      await page.getByRole('button', { name: 'Filter', exact: true }).click();
      await expect(page.locator('[data-view-settings]')).toHaveAttribute('open', '');
      await page.keyboard.press('Escape');
      await page.getByRole('button', { name: 'Open record Landing page', exact: true }).click();
      const dialog = page.getByRole('dialog', { name: 'Edit record' });
      await expect(dialog).toBeVisible();
      const rect = await dialog.boundingBox();
      expect(rect!.x + rect!.width).toBeCloseTo((await page.viewportSize())!.width, 0);
      if (process.env['UPDATE_DESIGN_SCREENSHOTS'])
        await page.screenshot({
          path: `../../docs/screenshots/notion-record-${mobile ? 'mobile' : 'desktop'}-${dark ? 'dark' : 'light'}.png`,
          fullPage: true,
        });
      await dialog.getByRole('button', { name: 'Close', exact: true }).click();
      await page.getByLabel('Add view', { exact: true }).selectOption('board');
      await expect(page.locator('.db-column')).toHaveCount(3);
      if (process.env['UPDATE_DESIGN_SCREENSHOTS'])
        await page.screenshot({
          path: `../../docs/screenshots/notion-board-${mobile ? 'mobile' : 'desktop'}-${dark ? 'dark' : 'light'}.png`,
          fullPage: true,
        });
      await page
        .locator('.db-column')
        .filter({ hasText: 'Done' })
        .getByRole('button', { name: 'New page', exact: true })
        .click();
      await expect(
        page.getByRole('dialog', { name: 'Edit record' }).getByLabel('Status', { exact: true }),
      ).toHaveValue('Done');
    });
  }
test('page appearance preserves the current editor body and unrelated metadata', async ({
  page,
}) => {
  const f = await designFixture(page, false);
  await page.getByTestId('visual-editor').focus();
  await page.keyboard.press('Control+End');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Keep this new paragraph.');
  await page.getByRole('button', { name: 'Change page icon', exact: true }).click();
  await page.getByRole('textbox', { name: 'Page icon', exact: true }).fill('🌿');
  await page.getByLabel('Page cover', { exact: true }).fill('#f1e7dc');
  await page.getByRole('button', { name: 'Save appearance', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Change page icon' })).toHaveText('🌿');
  await expect.poll(() => f.files.get('Welcome.md') || '').toContain('Keep this new paragraph.');
  expect(f.files.get('Welcome.md')).toContain('status: "In progress"');
  expect(f.files.get('Welcome.md')).toContain('🌿');
  await expect(page.getByRole('button', { name: 'Change page icon' })).toHaveText('🌿');
});
test('desktop block gutter inserts below the hovered block without rewriting other content', async ({
  page,
}) => {
  await designFixture(page, false);
  const editor = page.getByTestId('visual-editor');
  await editor.getByRole('heading', { name: 'This week', exact: true }).hover();
  await page.getByRole('button', { name: 'Insert block below', exact: true }).click();
  await page.getByRole('textbox', { name: 'Search commands' }).fill('quote');
  await page.getByRole('option', { name: /^Quote/ }).click();
  await page.keyboard.type('A useful thought.');
  await expect(editor.locator('blockquote')).toContainText('A useful thought.');
  await expect(editor.getByRole('heading', { name: 'This week', exact: true })).toBeVisible();
});
