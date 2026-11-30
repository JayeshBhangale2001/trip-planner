import { test, expect } from '@playwright/test';
import { setup } from './helpers/composition';
for (const [size, mobile] of [
  ['desktop', false],
  ['mobile', true],
] as const) {
  test(`published styles stay readable and recoverable ${size}`, async ({ page }) => {
    await page.addInitScript(() => {
      document.documentElement.dataset.theme = 'light';
    });
    const s = await setup(page, mobile);
    await page.getByRole('button', { name: 'App builder', exact: true }).click();
    const scheme = page.getByLabel('Published color scheme', { exact: true });
    await scheme.scrollIntoViewIfNeeded();
    await scheme.selectOption('dark');
    await expect(page.getByLabel('Published ink', { exact: true })).toHaveValue('#e7f1f2');
    await page.getByRole('button', { name: 'Apply published style', exact: true }).click();
    await page.locator('[data-app-node="welcome"]').click();
    await page.getByLabel('Component text color', { exact: true }).fill('#f4f6f8');
    await page.getByLabel('Component background color', { exact: true }).fill('#152c32');
    await page.getByRole('button', { name: 'Apply component colors', exact: true }).click();
    await page.getByText('Published style JSON', { exact: true }).click();
    await page.getByLabel('Published style JSON', { exact: true }).fill('{"light":{"ink":"#ffffff"}}');
    await page.getByRole('button', { name: 'Apply style JSON', exact: true }).click();
    await expect(page.getByRole('alert').last()).toContainText('4.5:1');
    expect(s.writes).toEqual([]);
    const prepared = page.waitForResponse((response) => response.url().includes('composition/prepare'));
    await page.getByRole('button', { name: 'Publish app', exact: true }).click();
    const response = await prepared;
    if (!response.ok()) throw Error(response.status() + ' ' + (await response.text()));
    await expect.poll(() => JSON.parse(s.files.get('Mindspace.app.json')!).theme.colorScheme).toBe('dark');
    const saved = JSON.parse(s.files.get('Mindspace.app.json')!);
    expect(saved.screens[0].root.slots.content[0].style.background).toBe('#152c32');
    await page.getByRole('button', { name: 'Preview app', exact: true }).click();
    const root = page.locator('.composition-app');
    await expect(root).toHaveAttribute('data-styled', '1');
    await expect(root).toHaveAttribute('data-style-scheme', 'dark');
    await expect(page.locator('[data-app-node="welcome"]')).toHaveAttribute('data-node-style', '1');
    await root.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `../../docs/screenshots/app-styles-published-${size}.png` });
    if (mobile)
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
    await page.getByRole('button', { name: 'App builder', exact: true }).click();
    await page.getByText('Vault styles', { exact: true }).click();
    await page.getByRole('button', { name: 'Load built-in vault styles', exact: true }).click();
    await page.getByRole('button', { name: 'Save vault styles', exact: true }).click();
    await expect.poll(() => s.files.has('Mindspace.styles.json')).toBe(true);
    expect(JSON.parse(s.files.get('Mindspace.styles.json')!).kind).toBe('mindspace-styles');
    await page.getByRole('button', { name: 'Undo last change', exact: true }).click();
    await expect.poll(() => s.files.has('Mindspace.styles.json')).toBe(false);
    await page.getByRole('heading', { name: 'Styles', exact: true }).scrollIntoViewIfNeeded();
    await page.screenshot({ path: `../../docs/screenshots/app-styles-builder-${size}.png` });
  });
  test(`style controls honor read-only access ${size}`, async ({ page }) => {
    await setup(page, mobile, true);
    await page.getByRole('button', { name: 'App builder', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Apply published style', exact: true })).toBeDisabled();
    await page.getByText('Vault styles', { exact: true }).click();
    await expect(page.getByRole('button', { name: 'Save vault styles', exact: true })).toBeDisabled();
  });
}
