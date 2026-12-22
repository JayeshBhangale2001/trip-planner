import { expect, test, type Page } from '@playwright/test';

async function openPreview(page: Page, mobile: boolean) {
  await page.setViewportSize(mobile ? { width: 360, height: 800 } : { width: 1440, height: 1000 });
  await page.route('**/api/**', (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/api/auth/ready') return route.fulfill({ json: { enabled: false, ready: false } });
    if (url.pathname === '/api/session') return route.fulfill({ json: { name: 'Test', isAdmin: true } });
    if (url.pathname === '/api/vaults')
      return route.fulfill({ json: [{ id: 'test', name: 'Mindspace', displayName: 'Mindspace', revision: 1, files: 1 }] });
    if (url.pathname === '/api/vault/snapshot')
      return route.fulfill({
        json: { id: 'test', name: 'Mindspace', revision: 1, files: [{ path: 'Welcome.md', text: '# Welcome', kind: 'file', revision: 1, size: 9 }] },
      });
    if (url.pathname === '/api/vault/changes') return route.fulfill({ json: { revision: 1, reset: false, files: [] } });
    if (url.pathname === '/api/vault/calculations/preview')
      return route.fulfill({ json: { ok: true, kind: 'ok', value: '4', fingerprint: 'abc', runtime: 'mindspace-js-1' } });
    return route.fulfill({ json: {} });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Use a server token', exact: true }).click();
  if (mobile) {
    await page.getByTestId('server-url').fill('http://127.0.0.1:4321');
    await page.getByTestId('access-token').fill('test');
    await page.getByTestId('save-setup').click();
  } else {
    await page.getByPlaceholder('Server token').fill('test');
    await page.getByRole('button', { name: 'Open server vault', exact: true }).click();
  }
  await page.getByTestId('vault-switcher').click();
  if (mobile) await page.getByRole('button', { name: 'Manage workspaces', exact: true }).click();
  else await page.getByTestId('manage-vaults').click();
  await page.getByTestId('calculation-preview').locator('summary').click();
}

for (const mobile of [false, true]) {
  test(`calculation preview shows the isolated result ${mobile ? 'phone' : 'desktop'}`, async ({ page }) => {
    await openPreview(page, mobile);
    const panel = page.getByTestId('calculation-preview');
    await panel.getByRole('button', { name: 'Preview calculation', exact: true }).click();
    await expect(panel).toContainText('4 · mindspace-js-1');
    await expect(panel.getByRole('button', { name: 'Cancel preview', exact: true })).toBeVisible();
    await page.screenshot({ path: `../../docs/screenshots/calculation-preview-${mobile ? 'mobile' : 'desktop'}.png`, fullPage: true });
  });
}
