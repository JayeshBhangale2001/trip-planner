import { expect, test } from '@playwright/test';
import { mkdirSync } from 'node:fs';
for (const mobile of [false, true]) {
  test(`personal date reminders and inbox on ${mobile ? 'mobile' : 'desktop'}`, async ({
    page,
  }) => {
    page.setDefaultTimeout(20000);
    await page.setViewportSize(mobile ? { width: 360, height: 800 } : { width: 1440, height: 900 });
    const vault = {
      id: 'test-vault',
      name: 'personal-test',
      displayName: 'Personal',
      role: 'owner',
      revision: 1,
    };
    const files = [
      {
        path: 'Trip.md',
        kind: 'file',
        revision: 1,
        updatedAt: new Date().toISOString(),
        size: 50,
        text: '---\ndue: 2027-01-02\n---\n# Trip\n\nRemember to book.',
      },
    ];
    let reminders: any[] = [];
    let runs: { occurrence: string; outcome: string; createdAt: string }[] = [];
    await page.route('**/api/**', async (route) => {
      const request = route.request(),
        url = new URL(request.url()),
        path = url.pathname;
      if (path === '/api/auth/ready') return route.fulfill({ json: { enabled: true, ready: true } });
      if (path === '/api/auth/login' || path === '/api/auth/refresh')
        return route.fulfill({ json: { tokens: { accessToken: 'test-access', expiresIn: 3600 } } });
      if (path === '/api/session')
        return route.fulfill({ json: { name: 'Test account', account: true, isAdmin: false } });
      if (path === '/api/vaults') return route.fulfill({ json: [{ ...vault, files: 1 }] });
      if (path === '/api/vault/snapshot') return route.fulfill({ json: { ...vault, files } });
      if (path === '/api/vault/changes')
        return route.fulfill({ json: { revision: 1, reset: false, files: [] } });
      if (path === '/api/reminders' && request.method() === 'GET')
        return route.fulfill({ json: reminders });
      if (path === '/api/reminders' && request.method() === 'POST') {
        const body = request.postDataJSON();
        expect(body.input).toMatchObject({
          path: 'Trip.md',
          property: 'due',
          repeat: 'weekly',
          offsetMinutes: 60,
        });
        const reminder = {
          ...body.input,
          id: body.id || 'r-1',
          revision: 2,
          dismissedThrough: null,
        };
        reminders = [
          { reminder, occurrences: ['2026-01-01T09:00Z', '2027-01-02T09:00Z'], warning: null },
        ];
        return route.fulfill({ json: reminder });
      }
      if (path === '/api/reminders/runs' && request.method() === 'GET') return route.fulfill({ json: runs });
      if (path.endsWith('/enabled') && request.method() === 'POST') {
        const body = request.postDataJSON();
        reminders = reminders.map((item) => ({
          ...item,
          reminder: { ...item.reminder, enabled: body.enabled, revision: item.reminder.revision + 1 },
          occurrences: body.enabled ? ['2026-01-01T09:00Z', '2027-01-02T09:00Z'] : [],
        }));
        return route.fulfill({ json: reminders[0]?.reminder ?? {} });
      }
      if (path.endsWith('/dismiss')) {
        runs = [{ occurrence: '2026-01-01T09:00:00Z', outcome: 'dismissed', createdAt: '2026-01-01T09:00:00Z' }];
        reminders = reminders.map((i) => ({ ...i, occurrences: ['2027-01-02T09:00Z'] }));
        return route.fulfill({ status: 204 });
      }
      if (path === '/api/reminders/r-1' && request.method() === 'DELETE') {
        reminders = [];
        return route.fulfill({ status: 204 });
      }
      return route.fulfill({ json: {} });
    });
    page.on('pageerror', (error) => {
      throw error;
    });
    await page.goto('/');
    await page.getByRole('button', { name: 'Sign in with email', exact: true }).click();
    await page.getByLabel('Email or mobile number').fill('test@example.test');
    await page.getByLabel('Password', { exact: true }).fill('example-password');
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(page.getByTestId('vault-switcher')).toContainText('Personal');
    if (mobile) {
      await page.getByTestId('open-drawer').click();
      await page.locator('[data-testid="tree-item"][data-path="Trip.md"]').click();
    } else await page.getByRole('treeitem', { name: 'Note Trip.md', exact: true }).click();
    await page.getByRole('button', { name: 'Remind me', exact: true }).first().click();
    const panel = page.getByRole('region', { name: 'Reminders' });
    await panel.getByLabel('Reminder', { exact: true }).fill('Book the hotel');
    await panel.getByRole('combobox', { name: 'Date source', exact: true }).selectOption('due');
    await panel.locator('input[type="datetime-local"]').fill('2027-01-02T10:00');
    await panel.getByLabel('Time zone').fill('Asia/Kolkata');
    await panel
      .getByRole('combobox', { name: 'Notify', exact: true })
      .selectOption({ label: '1 hour before' });
    await panel.getByRole('combobox', { name: 'Repeat', exact: true }).selectOption('weekly');
    await panel.getByRole('button', { name: 'Add reminder', exact: true }).click();
    await expect(panel.getByRole('button', { name: 'Book the hotel', exact: true })).toBeVisible();
    await panel.getByRole('button', { name: 'Pause reminder', exact: true }).click();
    await expect(panel.getByText('Paused', { exact: true })).toBeVisible();
    await panel.getByRole('button', { name: 'Resume reminder', exact: true }).click();
    await expect(panel.getByText('Paused', { exact: true })).toHaveCount(0);
    await panel.getByRole('button', { name: 'Edit', exact: true }).click();
    await expect(panel.getByRole('combobox', { name: 'Repeat', exact: true })).toHaveValue(
      'weekly',
    );
    await expect(panel.getByRole('combobox', { name: 'Date source', exact: true })).toHaveValue(
      'due',
    );
    mkdirSync('../../docs/screenshots', { recursive: true });
    await page.screenshot({
      path: `../../docs/screenshots/reminders-${mobile ? 'mobile' : 'desktop'}.png`,
    });
    expect(await panel.evaluate((el) => el.getBoundingClientRect().right)).toBeLessThanOrEqual(
      mobile ? 360 : 1440,
    );
    await panel.getByRole('button', { name: 'Mark read', exact: true }).click();
    await expect(panel.getByRole('button', { name: 'Mark read', exact: true })).toHaveCount(0);
    await panel.getByTestId('reminder-history').locator('summary').click();
    await expect(panel.getByText('dismissed 2026-01-01T09:00:00Z', { exact: true })).toBeVisible();
    await panel.getByRole('button', { name: 'Delete', exact: true }).click();
    await expect(panel.getByText('No reminders yet.')).toBeVisible();
  });
}
