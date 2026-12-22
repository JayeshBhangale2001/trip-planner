import { expect, test } from '@playwright/test';

test('the phone sign-in screen keeps its forms on-screen and shows progress', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 440 });
  let finishLogin!: () => void;
  let finishSignup!: () => void;
  const login = new Promise<void>(resolve => { finishLogin = resolve; });
  const signup = new Promise<void>(resolve => { finishSignup = resolve; });
  await page.route('**/api/auth/**', async route => {
    switch (new URL(route.request().url()).pathname) {
      case '/api/auth/ready':
        return route.fulfill({ json: { enabled: true, ready: true } });
      case '/api/auth/login':
        await login;
        return route.fulfill({ status: 401, json: { title: 'Check your email and password.' } });
      case '/api/auth/register':
        await signup;
        return route.fulfill({ json: { verification: { challengeId: 'test-otp', message: 'We sent a code to your email.' } } });
      default:
        return route.fulfill({ status: 404 });
    }
  });

  await page.goto('/');
  const setup = page.getByTestId('mobile-setup');
  await expect(setup).toBeVisible();
  await expect(setup.getByRole('button', { name: 'Use a server token', exact: true })).toBeVisible();
  await expect(setup.locator('input')).toHaveCount(0);
  await expect(setup).not.toContainText('Tandem');

  await setup.getByRole('button', { name: 'Sign in with email', exact: true }).click();
  await setup.getByLabel('Email or mobile number').fill('person@example.test');
  await setup.getByLabel('Password', { exact: true }).fill('fixture-password');
  await setup.getByRole('button', { name: 'Sign in', exact: true }).click();
  const signingIn = setup.getByRole('button', { name: 'Signing in…' });
  await expect(signingIn).toBeDisabled();
  await expect(signingIn.locator('.sign-in-spinner')).toBeVisible();
  finishLogin();
  await expect(setup.getByRole('alert')).toHaveText('Check your email and password.');

  await setup.getByRole('button', { name: 'Create a Mindspace account' }).click();
  await page.evaluate(() => { document.documentElement.style.fontSize = '22px'; });
  await expect(setup.getByRole('heading')).toHaveText('Create a Mindspace account');
  await setup.getByLabel('Email', { exact: true }).fill('person@example.test');
  await setup.getByLabel('Password', { exact: true }).fill('fixture-password');
  await setup.getByLabel('Confirm password').fill('fixture-password');
  const submit = setup.getByRole('button', { name: 'Create account', exact: true });
  await submit.scrollIntoViewIfNeeded();
  await expect(submit).toBeInViewport({ ratio: 1 });
  expect(await setup.evaluate(element => element.scrollWidth)).toBeLessThanOrEqual(320);
  await submit.click();
  const creating = setup.getByRole('button', { name: 'Creating account…' });
  await expect(creating).toBeDisabled();
  await expect(creating.locator('.sign-in-spinner')).toBeVisible();
  finishSignup();
  await expect(setup.getByLabel('Verification code')).toBeVisible();
  await expect(setup).not.toContainText('Tandem');
});


test('shows a loader instead of account sign-in while the service is waking', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 440 });
  let finishReadiness!: () => void;
  const readiness = new Promise<void>(resolve => { finishReadiness = resolve; });
  await page.route('**/api/auth/**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/auth/ready') {
      await readiness;
      return route.fulfill({ json: { enabled: true, ready: false } });
    }
    return route.fulfill({ status: 404 });
  });

  await page.goto('/');
  const setup = page.getByTestId('mobile-setup');
  await expect(setup).toBeVisible();
  const checking = setup.getByText('Checking the sign-in service…', { exact: true });
  await expect(checking).toBeVisible();
  await expect(setup.locator('input')).toHaveCount(0);
  finishReadiness();
  await expect(setup.getByText('Waking the sign-in service…', { exact: true })).toBeVisible();
  await expect(setup.getByRole('button', { name: 'Sign in with email', exact: true })).toHaveCount(0);
  await expect(setup.locator('input')).toHaveCount(0);
});
