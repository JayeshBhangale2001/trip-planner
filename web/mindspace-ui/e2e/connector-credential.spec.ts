import { expect, test, type Page } from '@playwright/test';

async function openConnectors(page: Page, mobile: boolean) {
  await page.setViewportSize(mobile ? { width: 360, height: 800 } : { width: 1440, height: 1000 });
  const secret = 'synthetic-token';
  let stored = '';
  await page.route('**/api/**', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    if (path === '/api/auth/status') return route.fulfill({ json: { enabled: true } });
    if (path === '/api/auth/login' || path === '/api/auth/refresh')
      return route.fulfill({ json: { tokens: { accessToken: 'test-access', expiresIn: 3600 } } });
    if (path === '/api/session') return route.fulfill({ json: { name: 'Test account', account: true, isAdmin: false } });
    if (path === '/api/vaults')
      return route.fulfill({ json: [{ id: 'test', name: 'personal-test', displayName: 'Personal', role: 'owner', revision: 1, files: 1 }] });
    if (path === '/api/vault/snapshot')
      return route.fulfill({
        json: {
          id: 'test', name: 'personal-test', displayName: 'Personal', revision: 1,
          files: [{ path: 'Welcome.md', text: '# Welcome', kind: 'file', revision: 1, size: 9 }],
        },
      });
    if (path === '/api/vault/changes') return route.fulfill({ json: { revision: 1, reset: false, files: [] } });
    if (path === '/api/connectors' && request.method() === 'GET')
      return route.fulfill({ json: [{ connector: 'mock', label: 'Mock connector', configured: stored.length > 0, delivery: 'local' }] });
    if (path === '/api/connectors/mock' && request.method() === 'POST') {
      stored = request.postDataJSON().secret;
      expect(stored).toBe(secret);
      return route.fulfill({ json: { connector: 'mock', configured: true } });
    }
    if (path === '/api/connectors/mock/invoke')
      return route.fulfill({ json: { ok: true, connector: 'mock', secretLength: stored.length, detail: 'The mock connector counted the secret and did not send it.' } });
    if (path === '/api/connectors/mock' && request.method() === 'DELETE') {
      stored = '';
      return route.fulfill({ status: 204 });
    }
    return route.fulfill({ json: {} });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Sign in with email', exact: true }).click();
  await page.getByLabel('Email or mobile number').fill('test@example.test');
  await page.getByLabel('Password', { exact: true }).fill('example-password');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.getByTestId('vault-switcher').click();
  if (mobile) await page.getByRole('button', { name: 'Manage workspaces', exact: true }).click();
  else await page.getByTestId('manage-vaults').click();
  await page.getByTestId('connector-credential').locator('summary').click();
  return secret;
}

for (const mobile of [false, true]) {
  test(`mock connector stores a secret without showing it ${mobile ? 'phone' : 'desktop'}`, async ({ page }) => {
    const secret = await openConnectors(page, mobile);
    const panel = page.getByTestId('connector-credential');
    await panel.getByTestId('connector-secret').fill(secret);
    await panel.getByRole('button', { name: 'Save mock credential', exact: true }).click();
    await expect(panel.getByTestId('connector-status')).toHaveText('Mock connector saved');
    await expect(panel.getByTestId('connector-secret')).toHaveValue('');
    await expect(panel).not.toContainText(secret);
    await panel.getByRole('button', { name: 'Try mock connector', exact: true }).click();
    await expect(panel.getByTestId('connector-status')).toContainText('Length 15.');
    await expect(panel).not.toContainText(secret);
    await panel.getByRole('button', { name: 'Disconnect mock connector', exact: true }).click();
    await expect(panel.getByTestId('connector-status')).toHaveText('Mock connector disconnected');
    await page.screenshot({ path: `../../docs/screenshots/connector-credential-${mobile ? 'mobile' : 'desktop'}.png`, fullPage: true });
  });
}
