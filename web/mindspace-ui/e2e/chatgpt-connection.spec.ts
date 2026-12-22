import { expect, test, type Page } from '@playwright/test';
const callback = 'https://chatgpt.com/connector/oauth/mindspace-test';
const personal = {
  id: '00000000-0000-0000-0000-000000000001',
  name: 'personal-alice',
  displayName: 'Personal',
  role: 'owner',
};
const shared = {
  id: '00000000-0000-0000-0000-000000000002',
  name: 'vault-trip',
  displayName: 'Trip',
  role: 'viewer',
};
const query = new URLSearchParams({
  client_id: 'mindspace-chatgpt',
  redirect_uri: callback,
  response_type: 'code',
  code_challenge: 'a'.repeat(43),
  code_challenge_method: 'S256',
  scope: 'vault:read vault:write',
  state: 'keep-state',
  resource: 'https://mindspace.example/mcp',
});
async function fixture(page: Page) {
  let connected = true;
  let consent: any;
  await page.route('**/oauth/request?*', (r) =>
    r.fulfill({ json: { scope: 'vault:read vault:write', issuer: 'https://mindspace.example' } }),
  );
  await page.route('https://chatgpt.com/connector/oauth/**', (r) =>
    r.fulfill({ contentType: 'text/html', body: '<h1>Returned to ChatGPT</h1>' }),
  );
  await page.route('**/api/**', (r) => {
    const request = r.request(),
      path = new URL(request.url()).pathname;
    if (path === '/api/auth/ready') return r.fulfill({ json: { enabled: true, ready: true } });
    if (['/api/auth/login', '/api/auth/refresh'].includes(path))
      return r.fulfill({ json: { tokens: { accessToken: 'account-fixture', expiresIn: 900 } } });
    if (path === '/api/auth/logout') return r.fulfill({ status: 204 });
    if (request.headers()['authorization'] !== 'Bearer account-fixture')
      return r.fulfill({ status: 401 });
    if (path === '/api/session') return r.fulfill({ json: { name: 'Alice', account: true } });
    if (path === '/api/vaults') return r.fulfill({ json: [personal, shared] });
    if (path === '/api/oauth/authorize') {
      consent = request.postDataJSON();
      return r.fulfill({
        json: {
          redirect:
            callback +
            '?code=authorization-code&state=keep-state&iss=https%3A%2F%2Fmindspace.example',
        },
      });
    }
    if (path === '/api/oauth/connections')
      return r.fulfill({
        json: connected
          ? [
              {
                id: 'grant-one',
                scope: 'vault:read',
                refreshExpiresAt: '2026-12-19',
                vaultIdsJson: JSON.stringify([personal.id]),
              },
            ]
          : [],
      });
    if (path === '/api/oauth/connections/grant-one' && request.method() === 'DELETE') {
      connected = false;
      return r.fulfill({ status: 204 });
    }
    return r.fulfill({ status: 404 });
  });
  return () => consent;
}
async function signIn(page: Page) {
  await page.getByRole('button', { name: 'Sign in with email', exact: true }).click();
  await page.getByLabel('Email or mobile number').fill('alice@example.test');
  await page.getByLabel('Password', { exact: true }).fill('fixture-password');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
}
for (const mobile of [false, true]) {
  test(`consent uses existing sign-in and only selected vaults ${mobile ? 'phone' : 'desktop'}`, async ({
    page,
  }) => {
    await page.setViewportSize(mobile ? { width: 360, height: 800 } : { width: 1440, height: 900 });
    const consent = await fixture(page);
    await page.goto('/connect/chatgpt?' + query);
    await expect(page.getByRole('button', { name: 'Use a server token' })).toHaveCount(0);
    await signIn(page);
    const allow = page.getByRole('button', { name: 'Allow ChatGPT', exact: true });
    await expect(allow).toBeDisabled();
    await page.getByLabel('Personal (owner)').check();
    await expect(page.getByLabel('Trip (viewer)')).not.toBeChecked();
    if (process.env.CAPTURE_SCREENSHOTS)
      await page.screenshot({
        path: `../../docs/screenshots/chatgpt-consent-${mobile ? 'phone' : 'desktop'}.png`,
      });
    await allow.click();
    await expect(page.getByRole('heading', { name: 'Returned to ChatGPT' })).toBeVisible();
    expect(consent().vaultIds).toEqual([personal.id]);
    expect(consent().request.state).toBe('keep-state');
    expect(consent().request.scope).toBe('vault:read');
    expect(page.url()).not.toContain('account-fixture');
  });
  test(`connected apps revokes a connection ${mobile ? 'phone' : 'desktop'}`, async ({ page }) => {
    await page.setViewportSize(mobile ? { width: 360, height: 800 } : { width: 1440, height: 900 });
    await fixture(page);
    await page.goto('/settings/connections');
    await signIn(page);
    await expect(page.getByText('Approved vaults: Personal')).toBeVisible();
    if (process.env.CAPTURE_SCREENSHOTS)
      await page.screenshot({
        path: `../../docs/screenshots/chatgpt-connections-${mobile ? 'phone' : 'desktop'}.png`,
      });
    await page.getByRole('button', { name: 'Disconnect ChatGPT', exact: true }).click();
    await expect(page.getByText('No connected apps.')).toBeVisible();
  });
}
test('invalid authorization request offers no consent or redirect', async ({ page }) => {
  await page.route('**/oauth/request?*', (r) =>
    r.fulfill({ status: 400, json: { error: 'invalid_request' } }),
  );
  await page.goto('/connect/chatgpt?redirect_uri=https://evil.example');
  await expect(page.getByRole('alert')).toContainText('Invalid connection request');
  await expect(page.getByRole('button', { name: 'Allow ChatGPT' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Cancel' })).toHaveCount(0);
});
test('cancelling a validated request returns access_denied and state', async ({ page }) => {
  const consent = await fixture(page);
  await page.goto('/connect/chatgpt?' + query);
  await signIn(page);
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Returned to ChatGPT' })).toBeVisible();
  expect(new URL(page.url()).searchParams.get('error')).toBe('access_denied');
  expect(new URL(page.url()).searchParams.get('state')).toBe('keep-state');
  expect(consent()).toBeUndefined();
});


test('content changes are an explicit opt-in', async ({ page }) => {
  const consent = await fixture(page);
  await page.goto('/connect/chatgpt?' + query);
  await signIn(page);
  await page.getByLabel('Personal (owner)').check();
  const changes = page.getByLabel('Allow changes to vault content');
  await expect(changes).not.toBeChecked();
  await changes.check();
  await page.getByRole('button', { name: 'Allow ChatGPT', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Returned to ChatGPT' })).toBeVisible();
  expect(consent().request.scope).toBe('vault:read vault:write');
});

test('opening connected apps flushes pending note edits first', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await fixture(page);
  let text = '# Welcome\n\nOriginal paragraph.';
  await page.route('**/api/vault/**', async route => {
    const request = route.request(), path = new URL(request.url()).pathname;
    if (path === '/api/vault/snapshot') return route.fulfill({ json: { ...personal, revision: 1, files: [{ path: 'Welcome.md', kind: 'file', text, revision: 1, size: text.length, updatedAt: '2026-11-19' }] } });
    if (path === '/api/vault/changes') return route.fulfill({ json: { revision: 1, reset: false, files: [] } });
    if (path === '/api/vault/file' && request.method() === 'PUT') { text = request.postData()!; return route.fulfill({ json: { path: 'Welcome.md', revision: 2 } }); }
    return route.fulfill({ status: 404 });
  });
  await page.goto('/');
  await signIn(page);
  await page.getByTestId('file-mode-edit').click();
  const editor = page.getByTestId('visual-editor');
  await expect(editor).toBeVisible();
  await editor.focus();
  await page.keyboard.press('Control+End');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Keep my pending change.');
  await page.getByRole('button', { name: 'Profile', exact: true }).click();
  await page.getByRole('button', { name: 'Connected apps', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Connected apps', exact: true })).toBeVisible();
  expect(text).toContain('Keep my pending change.');
});


test('OAuth uses its own host when an older remote server was saved', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('mindspace-server-url', 'https://other.example.test');
    localStorage.setItem('mindspace-server-configured', '1');
  });
  const requests: string[] = [];
  page.on('request', request => { if (request.url().startsWith('https://other.example.test')) requests.push(request.url()); });
  await fixture(page);
  await page.goto('/connect/chatgpt?' + query);
  await signIn(page);
  await expect(page.getByLabel('Personal (owner)')).toBeVisible();
  expect(requests).toEqual([]);
});
