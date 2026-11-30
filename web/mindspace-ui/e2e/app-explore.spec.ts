import { test, expect } from '@playwright/test';
import { setup } from './helpers/composition';
for (const [size, mobile] of [
  ['desktop', false],
  ['mobile', true],
] as const) {
  test(`explore world shows a place without rewriting notes ${size}`, async ({ page }) => {
    const s = await setup(page, mobile, false, true, 'explore');
    await expect(page.getByRole('link', { name: 'Open Leh in Google Maps' })).toBeVisible();
    await expect(page.getByText('Places/Leh.md', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Publication preview', exact: true }).click();
    await expect(page.locator('.composition-app')).toHaveAttribute('data-publication-preview', 'desktop');
    expect(s.writes).toEqual([]);
    expect(s.files.has('Places/Leh.md')).toBe(false);
    if (mobile) {
      await page.getByRole('button', { name: 'Phone frame', exact: true }).click();
      await expect(page.locator('.composition-app')).toHaveAttribute('data-publication-preview', 'phone');
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
    }
    await page.screenshot({ path: `../../docs/screenshots/app-explore-${size}.png` });
  });
}
