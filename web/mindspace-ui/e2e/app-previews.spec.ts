import { test, expect } from '@playwright/test';
import { setup } from './helpers/composition';
for (const [size, mobile] of [
  ['desktop', false],
  ['mobile', true],
] as const) {
  test(`publication preview stays local until it is shared ${size}`, async ({ page }) => {
    const s = await setup(page, mobile);
    await page.getByRole('button', { name: 'Publication preview', exact: true }).click();
    const app = page.locator('.composition-app');
    await expect(app).toHaveAttribute('data-publication-preview', 'desktop');
    await expect(page.getByLabel('Publication preview')).toContainText('not shared');
    expect(s.writes).toEqual([]);
    if (mobile) {
      await page.getByRole('button', { name: 'Phone frame', exact: true }).click();
      await expect(app).toHaveAttribute('data-publication-preview', 'phone');
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
    }
    await page.screenshot({ path: `../../docs/screenshots/app-preview-${size}.png` });
    await page.getByRole('button', { name: 'Create share snapshot', exact: true }).click();
    await expect.poll(() => [...s.files.keys()].some((path) => path.endsWith('.preview.json'))).toBe(true);
    const path = [...s.files.keys()].find((item) => item.endsWith('.preview.json'))!;
    expect(JSON.parse(s.files.get(path)!).kind).toBe('mindspace-preview');
    await page.getByRole('button', { name: 'Undo last change', exact: true }).click();
    await expect.poll(() => s.files.has(path)).toBe(false);
  });
}
