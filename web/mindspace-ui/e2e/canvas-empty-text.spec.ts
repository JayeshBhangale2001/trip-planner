import { expect, test } from '@playwright/test';

for (const mobile of [false, true]) {
  test(`blank text cards render with the rest of the board ${mobile ? 'phone' : 'desktop'}`, async ({ page }) => {
    await page.setViewportSize(mobile ? { width: 360, height: 800 } : { width: 1440, height: 900 });
    await page.route('**/welcome-vault/Maps/Welcome.canvas', route => route.fulfill({
      contentType: 'application/json', body: JSON.stringify({ nodes: [
        { id: 'blank', type: 'text', x: 0, y: 0, width: 200, height: 100, text: '' },
        { id: 'spaces', type: 'text', x: 250, y: 0, width: 200, height: 100, text: ' \n\t' },
        { id: 'trip', type: 'text', x: 0, y: 150, width: 300, height: 100, text: 'Trip board is visible' }
      ], edges: [{ id: 'e', fromNode: 'blank', toNode: 'trip' }] })
    }));
    await page.goto('/');
    await page.getByTestId(mobile ? 'try-welcome' : 'open-demo').click();
    if (mobile) await page.getByTestId('open-drawer').click();
    await page.locator(mobile ? '[data-testid="tree-item"][data-path="Maps"]' : 'app-explorer [data-path="Maps"]').click();
    await page.locator(mobile ? '[data-testid="tree-item"][data-path="Maps/Welcome.canvas"]' : 'app-explorer [data-path="Maps/Welcome.canvas"]').click();
    await expect(page.locator('.canvas-viewport')).toBeVisible();
    await expect(page.locator('[data-node]')).toHaveCount(3);
    await expect(page.getByText('Trip board is visible', { exact: true }).first()).toBeVisible();
    await expect(page.locator('.canvas-problem')).toHaveCount(0);
  });
}
