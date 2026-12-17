import { test, expect, type Page } from '@playwright/test';
import { setup } from './helpers/composition';

function token(page: Page, name: string): Promise<string> {
  return page.evaluate(
    (tokenName) => getComputedStyle(document.documentElement).getPropertyValue(tokenName).trim(),
    name,
  );
}

test('system theme follows the OS colour scheme and applies the N7 dark tokens', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await setup(page, false);
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect.poll(() => token(page, '--card')).toBe('#252525');
  expect(await token(page, '--line')).toBe('#2f2f2f');
  expect(await token(page, '--accent')).toBe('#2383e2');
  expect(await token(page, '--ink')).toBe('#d4d4d4');

  // Flipping the OS scheme flips the shell while the choice stays `system`.
  await page.emulateMedia({ colorScheme: 'light' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
});

test('an explicit stored choice wins over the OS colour scheme', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.addInitScript(() => localStorage.setItem('mindspace-theme', 'light'));
  await setup(page, false);
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  expect(await token(page, '--card')).toBe('#fff');
});
