import { test, expect } from '@playwright/test';
import { setup } from './helpers/composition';
for (const [size, mobile] of [
  ['desktop', false],
  ['mobile', true],
] as const) {
  test(`gym screens use shared components and existing logs ${size}`, async ({ page }) => {
    const s = await setup(page, mobile, false, true, 'gym');
    const originalFood = s.files.get('Fitness/Food diary.database.json');
    await page.getByLabel('Diary date', { exact: true }).fill('2026-11-30');
    await expect(page.getByText('Oats', { exact: true }).first()).toBeVisible();
    await expect(page.getByText('200', { exact: true }).first()).toBeVisible();
    await expect(page.getByText('2000', { exact: true }).first()).toBeVisible();
    expect(s.files.get('Mindspace.app.json')).toBeUndefined();
    expect(s.files.get('Fitness/Food diary.database.json')).toBe(originalFood);
    expect(s.writes).toEqual([]);
    if (mobile)
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
    await page.screenshot({ path: `../../docs/screenshots/app-gym-${size}.png` });
  });
}
