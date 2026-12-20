import { expect, test, type Page } from '@playwright/test';
import { setup } from './helpers/composition';
import {
  newDatabase,
  serializeDatabase,
} from '../src/app/mindspace/lib/database';

async function setupVault(page: Page, mobile: boolean) {
  const places = serializeDatabase(newDatabase('Places'));
  return setup(page, mobile, false, true, 'hub', () => [
    { path: 'Places.database.json', text: places },
    { path: 'Trip.md', text: '# Trip\n\nPlan the trip.' },
  ]);
}

test('desktop board surfaces keep an open-tabs strip and return to the document', async ({ page }) => {
  await setupVault(page, false);
  await page.goto('/v/Mindspace/Welcome.md');
  await expect(page.getByTestId('workspace-nav')).toBeVisible();

  for (const name of [/Home/, /Inbox/]) {
    await page.getByTestId('workspace-nav').getByRole('button', { name }).first().click();
    const tabbar = page.getByTestId('board-tabbar');
    await expect(tabbar).toBeVisible();
    await expect(tabbar).toContainText('Welcome');
    await tabbar.getByRole('tab', { name: /Welcome/ }).click();
    await expect(page.locator('[data-board]')).toHaveCount(0);
    await expect(page.getByTestId('board-tabbar')).toHaveCount(0);
  }
});

test('desktop Explorer New creates a human-named database', async ({ page }) => {
  await setupVault(page, false);
  await page.goto('/v/Mindspace/Welcome.md');
  await expect(page.getByTestId('workspace-nav')).toBeVisible();

  await page.locator('.explorer-actions .tree-new').click();
  await page.getByTestId('new-database').click();
  await page.getByPlaceholder('Database name').fill('Explorer Probe');
  await page.getByPlaceholder('Database name').press('Enter');

  const row = page.locator('[data-path="Explorer Probe.database.json"]');
  await expect(row).toBeVisible();
  await expect(row).toContainText('Explorer Probe');
  await expect(row).not.toContainText('Explorer Probe.database.json');
});

test('mobile drawer shows human names and marks the current page', async ({ page }) => {
  await setupVault(page, true);
  await page.goto('/v/Mindspace');
  await expect(page.getByTestId('mobile-home')).toBeVisible();

  await page.getByTestId('open-drawer').click();
  await expect(page.getByTestId('page-drawer')).toBeVisible();
  const welcome = page.locator('[data-testid="tree-item"][data-path="Welcome.md"]');
  await expect(welcome).toBeVisible();
  await expect(welcome).toContainText('Welcome');
  await expect(welcome).not.toContainText('Welcome.md');
  const places = page.locator('[data-testid="tree-item"][data-path="Places.database.json"]');
  await expect(places).toContainText('Places');
  await expect(places).not.toContainText('Places.database.json');

  await welcome.click();
  await expect(page.getByTestId('mobile-editor')).toBeVisible();

  await page.getByTestId('open-drawer').click();
  const current = page.locator('[data-testid="tree-item"][data-path="Welcome.md"]');
  await expect(current).toHaveClass(/active/);
  await expect(current).toHaveAttribute('aria-current', 'page');
});
