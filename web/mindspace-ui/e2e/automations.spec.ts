import { expect, test } from '@playwright/test';

const databaseText = JSON.stringify({
  version: 1,
  name: 'Places',
  properties: [
    { id: 'name', name: 'Name', type: 'title' },
    { id: 'cost', name: 'Cost', type: 'number' },
    { id: 'rollup', name: 'Rollup', type: 'rollup' },
  ],
  rows: [
    { id: 'a', values: { name: 'Leh', cost: 10 }, created: '2026-12-01T00:00:00.000Z', updated: '2026-12-01T00:00:00.000Z' },
    { id: 'b', values: { name: 'Srinagar', cost: 20 }, created: '2026-12-01T00:00:00.000Z', updated: '2026-12-01T00:00:00.000Z' },
  ],
  views: [
    {
      id: 'view-1',
      name: 'Table',
      type: 'table',
      sorts: [],
      filters: [],
      filterMode: 'and',
      hiddenProperties: [],
      group: '',
      date: '',
      calendarProperty: '',
      show: '',
      wrap: false,
    },
  ],
  templates: [],
});

for (const mobile of [false, true]) {
  test(`durable automations on ${mobile ? 'mobile' : 'desktop'}`, async ({ page }) => {
    page.setDefaultTimeout(20000);
    await page.setViewportSize(mobile ? { width: 360, height: 800 } : { width: 1440, height: 900 });
    const vault = { id: 'test-vault', name: 'personal-test', displayName: 'Personal', role: 'owner', revision: 1 };
    const files = [
      { path: 'Plan.md', kind: 'file', revision: 1, updatedAt: new Date().toISOString(), size: 20, text: '# Plan\n\nDaily reset notes.' },
      { path: 'Places.database.json', kind: 'file', revision: 1, updatedAt: new Date().toISOString(), size: databaseText.length, text: databaseText },
    ];
    let rules: any[] = [];
    let runs: any[] = [
      {
        id: 'run-1',
        ruleId: 'auto-1',
        vaultId: 'v1',
        subject: 'alice',
        occurrence: '2026-12-18T09:00:00Z',
        status: 'failed',
        attempts: 1,
        nextRetryAt: '2026-12-18T09:01:00Z',
        lastError: 'Synthetic write failure',
        commandKey: 'auto-run-1-a1',
        createdAt: '2026-12-18T09:00:00Z',
        updatedAt: '2026-12-18T09:00:00Z',
      },
    ];
    await page.route('**/api/**', async (route) => {
      const request = route.request(),
        url = new URL(request.url()),
        path = url.pathname;
      if (path === '/api/auth/ready') return route.fulfill({ json: { enabled: true, ready: true } });
      if (path === '/api/auth/login' || path === '/api/auth/refresh')
        return route.fulfill({ json: { tokens: { accessToken: 'test-access', expiresIn: 3600 } } });
      if (path === '/api/session') return route.fulfill({ json: { name: 'Test account', account: true, isAdmin: false } });
      if (path === '/api/vaults') return route.fulfill({ json: [{ ...vault, files: files.length }] });
      if (path === '/api/vault/snapshot') return route.fulfill({ json: { ...vault, files } });
      if (path === '/api/vault/changes') return route.fulfill({ json: { revision: 1, reset: false, files: [] } });
      if (path === '/api/reminders' && request.method() === 'GET') return route.fulfill({ json: [] });
      if (path === '/api/reminders/runs' && request.method() === 'GET') return route.fulfill({ json: [] });
      if (path === '/api/automations' && request.method() === 'GET') return route.fulfill({ json: rules });
      if (path === '/api/automations' && request.method() === 'POST') {
        const body = request.postDataJSON();
        expect(body.input).toMatchObject({
          name: 'Daily reset',
          triggerKind: 'schedule',
          path: 'Plan.md',
          repeat: 'daily',
          missedPolicy: 'latest',
          actionKind: 'set-property',
          actionPath: 'Places.database.json',
          actionRowId: 'a',
          actionPropertyId: 'cost',
          actionValueJson: '99',
        });
        const rule = {
          ...body.input,
          id: body.id || 'auto-1',
          vaultId: 'v1',
          subject: 'alice',
          revision: body.id ? 3 : 1,
          enabled: true,
          lastProcessedThrough: null,
          lastSeenRevision: 0,
          lastAutomationRevision: 0,
          createdAt: '2026-12-18T00:00:00Z',
          updatedAt: '2026-12-18T00:00:00Z',
        };
        rules = [{ rule, nextOccurrences: ['2026-12-19T03:30:00Z'], warning: null }];
        return route.fulfill({ json: rule });
      }
      if (path === '/api/automations/run-due' && request.method() === 'POST') {
        runs = [{ ...runs[0], status: 'succeeded', attempts: 2, nextRetryAt: null, lastError: null }];
        return route.fulfill({ json: runs });
      }
      if (path === '/api/automations/runs' && request.method() === 'GET') return route.fulfill({ json: runs });
      if (path.endsWith('/retry') && request.method() === 'POST') {
        runs = runs.map((r) => ({ ...r, status: 'pending', nextRetryAt: '2026-12-18T10:00:00Z' }));
        return route.fulfill({ json: runs[0] });
      }
      if (path.endsWith('/cancel') && request.method() === 'POST') {
        runs = runs.map((r) => ({ ...r, status: 'cancelled', nextRetryAt: null }));
        return route.fulfill({ json: runs[0] });
      }
      if (path.endsWith('/enabled') && request.method() === 'POST') {
        const body = request.postDataJSON();
        rules = rules.map((item) => ({
          ...item,
          rule: { ...item.rule, enabled: body.enabled, revision: item.rule.revision + 1 },
          nextOccurrences: body.enabled ? item.nextOccurrences : [],
        }));
        return route.fulfill({ json: rules[0]?.rule ?? {} });
      }
      if (path === '/api/automations/auto-1' && request.method() === 'DELETE') {
        rules = [];
        return route.fulfill({ status: 204 });
      }
      return route.fulfill({ json: {} });
    });
    page.on('pageerror', (error) => { throw error; });
    await page.goto('/');
    await page.getByRole('button', { name: 'Sign in with email', exact: true }).click();
    await page.getByLabel('Email or mobile number').fill('test@example.test');
    await page.getByLabel('Password', { exact: true }).fill('example-password');
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(page.getByTestId('vault-switcher')).toContainText('Personal');
    if (mobile) {
      await page.getByTestId('open-drawer').click();
      await page.locator('[data-testid="tree-item"][data-path="Plan.md"]').click();
    } else await page.getByRole('treeitem', { name: 'Note Plan.md', exact: true }).click();

    await page.getByRole('button', { name: 'Automate', exact: true }).first().click();
    const panel = page.getByRole('region', { name: 'Automations' });
    await panel.getByLabel('Name', { exact: true }).fill('Daily reset');
    await expect(panel.getByLabel('Scope page or database', { exact: true })).toHaveValue('Plan.md');
    await panel.locator('input[type="datetime-local"]').fill('2026-12-19T09:00');
    await panel.getByLabel('Time zone').fill('Asia/Kolkata');
    await panel.getByRole('combobox', { name: 'Repeat', exact: true }).selectOption('daily');
    await panel.getByLabel('Target database').fill('Places.database.json');
    await expect(panel.getByRole('combobox', { name: 'Record', exact: true })).toContainText('Leh');
    await panel.getByRole('combobox', { name: 'Record', exact: true }).selectOption({ label: 'Leh' });
    await panel.getByRole('combobox', { name: 'Property', exact: true }).selectOption('cost');
    await panel.getByLabel('Value', { exact: true }).fill('99');
    await panel.getByRole('button', { name: 'Add automation', exact: true }).click();

    await expect(panel.getByText('Daily reset', { exact: true })).toBeVisible();
    await expect(panel.getByText(/Set cost to 99 on Places\.database\.json/)).toBeVisible();
    await expect(panel.getByText(/Next run:/)).toBeVisible();

    await panel.getByRole('button', { name: 'Pause automation', exact: true }).click();
    await expect(panel.getByText('Paused', { exact: true })).toBeVisible();
    await panel.getByRole('button', { name: 'Resume automation', exact: true }).click();
    await expect(panel.getByText('Paused', { exact: true })).toHaveCount(0);

    await panel.getByRole('button', { name: 'Run due now', exact: true }).click();
    await expect(panel.getByText(/1 succeeded, 0 failed/)).toBeVisible();

    await panel.getByTestId('automation-history').locator('summary').click();
    await expect(panel.getByText(/succeeded · 2026-12-18T09:00:00Z/)).toBeVisible();
  });
}
