import { expect, test } from '@playwright/test';

test('an account can verify its email, share a vault and open an invitation', async ({ page, browser }) => {
  const code = 'test-invite-code';
  const owner = { id: 'owner-private', name: 'personal-owner', displayName: 'Personal', role: 'owner', revision: 0, files: 0 };
  const guest = { ...owner, id: 'guest-private', name: 'personal-guest' };
  const shared = { ...owner, displayName: 'Trip planning', role: 'viewer' };
  let invitation = false;
  let revoked = false;

  const fixture = async (client: typeof page, isOwner: boolean) => {
    const personal = isOwner ? owner : guest;
    const accessToken = 'browser-test-access';
    let joined = false;
    await client.route('**/api/**', async route => {
      const request = route.request();
      const url = new URL(request.url());
      const path = url.pathname;
      if (path === '/api/auth/status') return route.fulfill({ json: { enabled: true } });
      if (path === '/api/auth/register') {
        expect(request.postDataJSON()).toMatchObject({ email: 'owner@example.test' });
        return route.fulfill({ json: { verification: {
          challengeId: 'test-challenge', message: 'Check your email', resendCooldownSeconds: 30
        } } });
      }
      if (path === '/api/auth/verify') {
        expect(request.postDataJSON()).toEqual({ challengeId: 'test-challenge', code: '123456' });
      }
      if (['/api/auth/verify', '/api/auth/login', '/api/auth/refresh'].includes(path)) {
        return route.fulfill({ json: { tokens: { accessToken, expiresIn: 600 } } });
      }
      if (path === '/api/auth/logout') return route.fulfill({ status: 204 });
      if (request.headers()['authorization'] !== `Bearer ${accessToken}`) return route.fulfill({ status: 401 });
      if (path === '/api/session') return route.fulfill({ json: { name: 'Browser test', isAdmin: false, account: true } });
      if (path === '/api/vaults') return route.fulfill({ json: joined && !revoked ? [personal, shared] : [personal] });
      if (path === '/api/vault/snapshot') {
        const vault = url.searchParams.get('vault') === shared.name && joined ? shared : personal;
        return route.fulfill({ json: { ...vault, files: [] } });
      }
      if (path === '/api/vault/changes') {
        if (revoked && url.searchParams.get('vault') === shared.name && !isOwner) return route.fulfill({ status: 404 });
        return route.fulfill({ json: { revision: 0, reset: false, files: [] } });
      }
      if (path === '/api/vault/sharing') return route.fulfill({ json: { members: [], invitations: [] } });
      if (path === '/api/vault/sharing/invites' && isOwner) {
        expect(request.postDataJSON()).toEqual({ vault: owner.name, email: 'guest@example.test', role: 'viewer' });
        invitation = true;
        return route.fulfill({ json: { code } });
      }
      if (path === '/api/vault/sharing/accept' && !isOwner) {
        expect(request.postDataJSON()).toEqual({ code });
        expect(invitation).toBe(true);
        joined = true;
        return route.fulfill({ json: { name: shared.name, displayName: shared.displayName } });
      }
      return route.fulfill({ status: 404 });
    });
  };
  const manageVaults = async (client: typeof page) => {
    await client.getByTestId('vault-switcher').click();
    await client.getByTestId('manage-vaults').click();
    return client.getByTestId('manage-vaults-dialog');
  };

  await fixture(page, true);
  await page.goto('/');
  await page.getByRole('button', { name: 'Continue with Tandem account' }).click();
  await page.getByRole('button', { name: 'Create a Tandem account' }).click();
  await page.getByLabel('Email', { exact: true }).fill('owner@example.test');
  await page.getByLabel('Password', { exact: true }).fill('example-password');
  await page.getByLabel('Confirm password').fill('example-password');
  await page.getByRole('button', { name: 'Create account', exact: true }).click();
  await page.getByLabel('Verification code').fill('123456');
  await page.getByRole('button', { name: 'Verify email' }).click();
  await expect(page.getByTestId('vault-switcher')).toContainText('Personal');
  await page.reload();
  await expect(page.getByTestId('vault-switcher')).toContainText('Personal');

  const ownerManager = await manageVaults(page);
  await ownerManager.getByRole('button', { name: 'Share', exact: true }).click();
  await ownerManager.getByLabel('Recipient email').fill('guest@example.test');
  await ownerManager.getByRole('button', { name: 'Create invitation' }).click();
  await expect(ownerManager.locator('input[readonly]')).toHaveValue(code);

  const guestContext = await browser.newContext();
  try {
    const guestPage = await guestContext.newPage();
    await fixture(guestPage, false);
    await guestPage.goto(new URL('/', page.url()).href);
    await guestPage.getByRole('button', { name: 'Continue with Tandem account' }).click();
    await guestPage.getByLabel('Email or mobile number').fill('guest@example.test');
    await guestPage.getByLabel('Password', { exact: true }).fill('example-password');
    await guestPage.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(guestPage.getByTestId('vault-switcher')).toContainText('Personal');
    const guestManager = await manageVaults(guestPage);
    await guestManager.getByLabel('Invitation code').fill(code);
    await guestManager.getByRole('button', { name: 'Join shared vault' }).click();
    await expect(guestPage.getByTestId('vault-switcher')).toContainText('Trip planning');
    await expect(guestPage.getByText('Read-only', { exact: true }).first()).toBeVisible();
    revoked = true;
    await expect(guestPage.getByText('Your account no longer has access to this vault.')).toBeVisible();
  } finally {
    await guestContext.close();
  }
});
