import { test, expect } from '@playwright/test';
import { setup } from './helpers/composition';
for (const [size, mobile] of [
  ['desktop', false],
  ['mobile', true],
] as const) {
  test(`a vault can switch apps without copying the original ${size}`, async ({ page }) => {
    const s = await setup(page, mobile);
    const original = s.files.get('Mindspace.app.json');
    await page.getByLabel('New app name', { exact: true }).fill('Trips');
    await page.getByRole('button', { name: 'Add another app', exact: true }).click();
    await expect.poll(() => s.files.has('Apps/trips.app.json')).toBe(true);
    expect(s.files.get('Mindspace.app.json')).toBe(original);
    await page.getByLabel('Switch app', { exact: true }).selectOption('trips');
    await expect.poll(() => JSON.parse(s.files.get('Mindspace.apps.json')!).active).toBe('trips');
    if (mobile) {
      // N6: an app page hosts its own app (not the active one), so after a
      // switch the new app is reached from the Apps list — the drawer on
      // mobile — instead of taking over this page. (The first "Trips" text
      // in the DOM is the hidden <option> of the switcher.)
      await page.getByTestId('open-drawer').click();
      await expect(page.getByTestId('page-drawer').getByText('Trips', { exact: true })).toBeVisible();
      await page.getByRole('button', { name: 'Close pages', exact: true }).click();
    } else {
      await expect(page.getByText('Trips', { exact: true }).first()).toBeVisible();
    }
    expect(s.files.get('Mindspace.app.json')).toBe(original);
    if (mobile)
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
    await page.screenshot({ path: `../../docs/screenshots/app-switch-${size}.png` });
  });
}
