import { expect, test, type Page } from '@playwright/test';

// Slice 3 shell chrome (canonical spec A1912812 section 5 + P-06).
// This spec covers the Slice 3-owned regions only:
// S-01 Settings Close/Escape/backdrop + focus return,
// S-02 toasts never cover sidebar Settings/Apps.
// P-06 right-panel close/gating and S-03 board-header tab-bar regions are
// supplied by PR #118 (parallel_workspace_regions, integrator-owned) and
// are not duplicated here; the target-scoped panel Escape below is the
// Slice 3 remainder from A1913911 and replaces PR #118's untargeted Escape
// hunk at integration (keep exactly one).
// S-08 dark mode and G-07 page-state restore are guarded by
// e2e/theme.spec.ts and e2e/navigation.spec.ts.

async function demo(page: Page) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await page.getByTestId('open-demo').click();
  await expect(page.getByTestId('workspace-nav')).toBeVisible();
}

test('S-01 Settings closes via Close button, Escape and backdrop, returning focus to the opener', async ({ page }) => {
  await demo(page);
  const opener = page.getByTestId('open-settings');
  const dialog = page.getByRole('dialog', { name: 'Settings', exact: true });

  await opener.click();
  await expect(dialog).toBeVisible();
  await page.getByTestId('settings-close').click();
  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused();

  await opener.click();
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused();

  await opener.click();
  await expect(dialog).toBeVisible();
  await page.locator('.palette-backdrop').click({ position: { x: 12, y: 300 } });
  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused();
});

test('S-02 the Welcome toast never covers sidebar Settings and Settings stays clickable', async ({ page }) => {
  await demo(page);
  const toast = page.getByTestId('app-toast');
  await expect(toast).toBeVisible();
  await expect(toast).toContainText('Welcome vault');

  const toastBox = (await toast.boundingBox())!;
  const settingsBox = (await page.getByTestId('open-settings').boundingBox())!;
  const overlaps =
    toastBox.x < settingsBox.x + settingsBox.width &&
    toastBox.x + toastBox.width > settingsBox.x &&
    toastBox.y < settingsBox.y + settingsBox.height &&
    toastBox.y + toastBox.height > settingsBox.y;
  expect(overlaps).toBe(false);

  await page.getByTestId('open-settings').click();
  await expect(page.getByRole('dialog', { name: 'Settings', exact: true })).toBeVisible();
});

test('page tab bar stays visible on a page (S-03 page-side guard)', async ({ page }) => {
  await demo(page);
  await page.locator('app-explorer [data-path="Welcome.md"]').click();
  await expect(page.locator('.pane')).toBeVisible();
  await expect(page.locator('.pane-toolbar .tabbar')).toBeVisible();
  await expect(page.locator('.pane-toolbar .tabbar .tab')).toContainText('Welcome');
});

test('P-06 remainder: Escape closes the right panel when focus is not in the editor', async ({ page }) => {
  await demo(page);
  await page.locator('app-explorer [data-path="Welcome.md"]').click();
  await expect(page.locator('.pane')).toBeVisible();
  await page.getByRole('button', { name: 'Page actions', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Page details', exact: true }).click();
  await expect(page.locator('aside.meta')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('aside.meta')).toHaveCount(0);
});

test('S-02 mobile: the Welcome toast sits above the bottom nav and never covers it', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('/');
  await page.getByTestId('try-welcome').click();
  await expect(page.getByTestId('mobile-home').or(page.locator('.mobile-app')).first()).toBeVisible();
  const toast = page.getByTestId('app-toast');
  await expect(toast).toBeVisible();
  const nav = page.getByTestId('bottom-nav');
  if (await nav.count()) {
    const toastBox = (await toast.boundingBox())!;
    const navBox = (await nav.boundingBox())!;
    expect(toastBox.y + toastBox.height).toBeLessThanOrEqual(navBox.y + 1);
  }
});
