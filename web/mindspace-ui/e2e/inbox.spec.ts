import { expect, test } from '@playwright/test';
import { setup } from './helpers/composition';

async function setupInbox(page: import('@playwright/test').Page, mobile: boolean) {
  await page.addInitScript(() => {
    localStorage.setItem(
      'mindspace-inbox-notices:Mindspace',
      JSON.stringify([
        {
          id: 'notice:test-1',
          text: 'Fitness Pal app installed.',
          at: '2026-12-18T00:00:00.000Z',
          kind: 'install',
        },
      ]),
    );
  });
  await setup(page, mobile, false, true, 'hub', () => [
    { path: 'Trip.md', text: '# Trip\n\nPlan the trip. See [[Welcome]].' },
    { path: 'Welcome.md', text: '# Welcome\n\nStart with [[Trip]].' },
  ]);
}

test('desktop inbox badge counts mentions and app notices, then clears on open', async ({ page }) => {
  await setupInbox(page, false);
  const badge = page.getByTestId('workspace-nav').locator('.nav-badge');
  await expect(badge).toHaveText('3');

  await page.getByTestId('workspace-nav').getByRole('button', { name: /Inbox/ }).click();
  await expect(page.getByTestId('inbox-mention')).toHaveCount(2);
  await expect(page.getByTestId('inbox-notice')).toContainText('Fitness Pal app installed.');
  await expect(badge).toHaveCount(0);

  await page.getByTestId('inbox-mention').first().click();
  await expect(page.getByTestId('inbox-mention')).toHaveCount(0);
  await expect(page.getByText('Plan the trip')).toBeVisible();
});

test('mobile inbox badge counts mentions and app notices, then clears on open', async ({ page }) => {
  await setupInbox(page, true);
  // The setup helper lands on the app page, where the bottom bar is hidden.
  await page.goto('/v/Mindspace');
  await expect(page.getByTestId('mobile-home')).toBeVisible();
  const badge = page.getByTestId('nav-inbox').locator('.nav-badge');
  await expect(badge).toHaveText('3');

  await page.getByTestId('nav-inbox').click();
  await expect(page.getByTestId('mobile-inbox')).toBeVisible();
  await expect(page.getByTestId('inbox-mention')).toHaveCount(2);
  await expect(page.getByTestId('inbox-notice')).toContainText('Fitness Pal app installed.');
  await expect(badge).toHaveCount(0);

  await page.getByTestId('inbox-mention').first().click();
  await expect(page.getByTestId('mobile-editor')).toBeVisible();
});
