import { expect, test, type Page } from '@playwright/test';

const token = 'profile-test-token';

async function connect(page: Page, mobile: boolean) {
  await page.getByRole('button', { name: 'Use a server token', exact: true }).click();
  if (mobile) {
    await page.getByTestId('server-url').fill(new URL(page.url()).origin);
    await page.getByTestId('access-token').fill(token);
    await page.getByTestId('save-setup').click();
  } else {
    await page.getByPlaceholder('Server token').fill(token);
    await page.getByRole('button', { name: 'Open server vault', exact: true }).click();
  }
  await expect(page.getByRole('button', { name: 'Profile', exact: true })).toBeVisible();
}

for (const mobile of [false, true]) {
  test(`profile signs out of a server-token session on ${mobile ? 'mobile' : 'desktop'}`, async ({ page }) => {
    await page.setViewportSize(mobile ? { width: 360, height: 800 } : { width: 1440, height: 900 });
    await page.route('**/api/**', async (route) => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      if (path === '/api/auth/ready') return route.fulfill({ json: { enabled: true, ready: true } });
      if (request.headers()['authorization'] !== `Bearer ${token}`) return route.fulfill({ status: 401 });
      const vault = { id: 'profile-fixture', name: 'Mindspace', revision: 1 };
      if (path === '/api/session') return route.fulfill({ json: { name: 'Server token', isAdmin: false } });
      if (path === '/api/vaults') return route.fulfill({ json: [{ ...vault, files: 0 }] });
      if (path === '/api/vault/snapshot') return route.fulfill({ json: { ...vault, files: [] } });
      if (path === '/api/vault/changes') return route.fulfill({ json: { revision: 1, reset: false, files: [] } });
      return route.fulfill({ status: 404 });
    });
    await page.goto('/');
    await connect(page, mobile);

    const profile = page.getByRole('button', { name: 'Profile', exact: true });
    const signOut = page.getByRole('button', { name: 'Sign out', exact: true });
    await profile.click();
    await expect(profile).toHaveAttribute('aria-expanded', 'true');
    await expect(signOut).toBeVisible();
    await signOut.focus();
    await page.keyboard.press('Escape');
    await expect(profile).toBeFocused();
    await expect(signOut).toBeHidden();

    await profile.click();
    await signOut.click();
    const tokenField = mobile ? page.getByTestId('access-token') : page.getByPlaceholder('Server token');
    await expect(page.getByRole('button', { name: 'Sign in with email', exact: true })).toBeVisible();
    await expect(tokenField).toBeHidden();
    expect(await page.evaluate(() => localStorage.getItem('mindspace-token'))).toBeNull();

    await page.reload();
    await expect(profile).toBeHidden();
    await page.getByRole('button', { name: 'Use a server token', exact: true }).click();
    await expect(tokenField).toHaveValue('');
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await connect(page, mobile);
  });
}
