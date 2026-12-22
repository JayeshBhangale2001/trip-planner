import { mkdirSync } from 'node:fs';
import { test, expect, type Page } from '@playwright/test';
import { buildContentMap, mapForSave } from '../src/app/mindspace/lib/content-map';
async function setup(page: Page, mobile: boolean) {
  await page.setViewportSize(mobile ? { width: 360, height: 800 } : { width: 1440, height: 1000 });
  const source = '# Routine\n\n## Workout\n- Row\n';
  const doc = buildContentMap('Routine.md', { 'Routine.md': source }, { 'Routine.md': 1 });
  doc.origin = 'curated';
  doc.root.label = 'Hand organized plan';
  const makeDb = (name: string, properties: any[], rows: any[]) =>
    JSON.stringify({
      version: 1,
      name,
      properties,
      rows: rows.map((r) => ({ ...r, created: '2026-01-01', updated: '2026-01-01' })),
      views: [{ id: 'v', name: 'Table', type: 'table', filters: [], sorts: [], filterMode: 'and' }],
      templates: [],
    });
  const files = new Map([
    ['Routine.md', source],
    ['Maps/My plan.mindmap.json', mapForSave(doc)],
    [
      'Workout.database.json',
      makeDb(
        'Workout',
        [
          { id: 'name', name: 'Name', type: 'title' },
          { id: 'session', name: 'Session', type: 'relation', database: 'Sessions.database.json' },
        ],
        [
          {
            id: 'r',
            values: {
              name: 'A very long workout record title that must wrap on phones',
              session: ['push'],
            },
          },
        ],
      ),
    ],
    [
      'Sessions.database.json',
      makeDb(
        'Sessions',
        [{ id: 'name', name: 'Name', type: 'title' }],
        [
          { id: 'legs', values: { name: 'Legs A' } },
          { id: 'push', values: { name: 'Push A' } },
        ],
      ),
    ],
  ]);
  const writes: { path: string; text: string }[] = [];
  const settingsWrites: any[] = [];
  let fail = false,
    ai = { enabled: true, keyConfigured: true, attempts: 0 };
  const vault = {
    id: 'v',
    name: 'private-internal-workspace-key',
    displayName: 'Personal',
    role: 'owner',
    revision: 1,
  };
  await page.route('**/api/**', (route) => {
    const req = route.request(),
      u = new URL(req.url()),
      path = u.pathname;
    if (path === '/api/auth/ready') return route.fulfill({ json: { enabled: true, ready: true } });
    if (path === '/api/auth/login' || path === '/api/auth/refresh')
      return route.fulfill({ json: { tokens: { accessToken: 'audit-only', expiresIn: 3600 } } });
    if (path === '/api/session')
      return route.fulfill({ json: { name: 'Audit account', account: true, isAdmin: false } });
    if (path === '/api/vaults') return route.fulfill({ json: [{ ...vault, files: files.size }] });
    if (path === '/api/vault/snapshot')
      return route.fulfill({
        json: {
          ...vault,
          files: [...files].map(([path, text]) => ({
            path,
            text,
            kind: 'file',
            size: text.length,
            revision: 1,
          })),
        },
      });
    if (path === '/api/vault/changes')
      return route.fulfill({ json: { revision: 1, reset: false, files: [] } });
    if (path === '/api/vault/file' && req.method() === 'PUT') {
      if (fail) return route.fulfill({ status: 503, json: { title: 'Audit save failure' } });
      const path = u.searchParams.get('path')!,
        text = req.postData()!;
      files.set(path, text);
      writes.push({ path, text });
      return route.fulfill({ json: { path, revision: 2 } });
    }
    if (path === '/api/ai/settings') {
      if (req.method() === 'PUT') {
        const b = req.postDataJSON();
        settingsWrites.push(b);
        ai = {
          ...ai,
          enabled: b.enabled,
          keyConfigured: b.removeKey ? false : !!b.apiKey || ai.keyConfigured,
        };
      }
      return route.fulfill({ json: ai });
    }
    if (path === '/api/reminders') return route.fulfill({ json: [] });
    return route.fulfill({ json: {} });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Sign in with email', exact: true }).click();
  await page.getByLabel('Email or mobile number').fill('audit@example.test');
  await page.getByLabel('Password', { exact: true }).fill('not-a-real-password');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByTestId('vault-switcher')).toContainText('Personal');
  const open = async (path: string) => {
    await page.goto('/');
    await expect(page.getByTestId('vault-switcher')).toContainText('Personal');
    await page.evaluate(url => { history.pushState({}, '', url); window.dispatchEvent(new PopStateEvent('popstate')); }, '/v/' + vault.name + '/' + path.split('/').map(encodeURIComponent).join('/'));
    await page.getByTestId('file-mode-edit').click();
  };
  return { open, files, writes, settingsWrites, fail: () => (fail = true) };
}
for (const mobile of [false, true]) {
  test(`AI modal isolation, checkbox and key removal ${mobile ? 'mobile' : 'desktop'}`, async ({
    page,
  }) => {
    const a = await setup(page, mobile);
    await a.open('Maps/My plan.mindmap.json');
    await page.getByRole('button', { name: 'AI map', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Optional map AI' });
    await expect(dialog).toBeVisible();
    expect(await dialog.evaluate((el) => (el as HTMLDialogElement).matches(':modal'))).toBe(true);
    const box = dialog.getByRole('checkbox');
    const rect = await box.boundingBox();
    expect(rect!.width).toBeLessThanOrEqual(24);
    expect(rect!.height).toBeLessThanOrEqual(24);
    await dialog.getByLabel('OpenAI API key').fill('sk-unsaved-private-draft-long');
    await dialog.getByRole('button', { name: 'Remove key', exact: true }).click();
    await expect.poll(() => a.settingsWrites.at(-1)).toMatchObject({ removeKey: true, apiKey: null });
    await expect(dialog.getByLabel('OpenAI API key')).toHaveValue('');
    await dialog.getByLabel('OpenAI API key').fill('do-not-retain');
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await page.getByRole('button', { name: 'AI map', exact: true }).click();
    await expect(page.getByRole('dialog').getByLabel('OpenAI API key')).toHaveValue('');
    mkdirSync('../../docs/screenshots', {recursive: true});
    await page.screenshot({path: `../../docs/screenshots/audit-ai-${mobile ? 'mobile' : 'desktop'}.png`});
  });
  test(`curated map rebuild preserves hierarchy and path ${mobile ? 'mobile' : 'desktop'}`, async ({
    page,
  }) => {
    const a = await setup(page, mobile);
    const before = a.files.get('Maps/My plan.mindmap.json');
    await a.open('Maps/My plan.mindmap.json');
    await page.getByRole('button', { name: 'Rebuild copy', exact: true }).click();
    await expect.poll(() => a.writes.length).toBe(1);
    expect(a.files.get('Maps/My plan.mindmap.json')).toBe(before);
    expect(a.writes[0]!.path).toMatch(/^Maps\/My plan rebuilt .+\.mindmap\.json$/);
    expect(a.files.has('Routine.mindmap.json')).toBe(false);
  });
  test(`local saved maps rebuild in their current folder ${mobile ? 'mobile' : 'desktop'}`, async ({
    page,
  }) => {
    const a = await setup(page, mobile);
    const d = JSON.parse(a.files.get('Maps/My plan.mindmap.json')!);
    d.origin = 'local';
    a.files.set('Maps/My plan.mindmap.json', JSON.stringify(d));
    await a.open('Maps/My plan.mindmap.json');
    await page.getByRole('button', { name: 'Rebuild map', exact: true }).click();
    await expect.poll(() => a.writes.length).toBe(1);
    expect(a.writes[0]!.path).toBe('Maps/My plan.mindmap.json');
    expect(a.files.has('Routine.mindmap.json')).toBe(false);
  });
  test(`failed map saves never show success ${mobile ? 'mobile' : 'desktop'}`, async ({ page }) => {
    const a = await setup(page, mobile);
    await a.open('Maps/My plan.mindmap.json');
    a.fail();
    await page.getByRole('button', { name: 'Rebuild copy', exact: true }).click();
    await expect(
      page.getByRole('alert').filter({ hasText: 'Map could not be saved' }),
    ).toBeVisible();
    expect(a.writes).toHaveLength(0);
    await expect(page.locator('app-mind-map')).not.toContainText('Saved Maps/');
  });
  test(`database names, relation summary and close controls ${mobile ? 'mobile' : 'desktop'}`, async ({
    page,
  }) => {
    const a = await setup(page, mobile);
    await a.open('Workout.database.json');
    await expect(page.locator('.workspace-label')).toHaveText('Personal / Database');
    if (!mobile)
      await expect(page.getByRole('button', { name: 'Browse workspace Personal' })).toBeVisible();
    await page.getByRole('button', { name: /^Open record/ }).click();
    const dialog = page.getByRole('dialog', { name: 'Edit record' });
    await expect(dialog.getByLabel('Selected Session')).toContainText('Push A');
    const header = dialog.locator(':scope > header'),
      close = header.getByRole('button', { name: 'Close', exact: true });
    await expect(close).toBeVisible();
    const h = await header.boundingBox(),
      c = await close.boundingBox();
    expect(c!.y).toBeLessThan(h!.y + h!.height);
    expect(c!.x + c!.width).toBeLessThanOrEqual(mobile ? 360 : 1440);
    mkdirSync('../../docs/screenshots', {recursive: true});
    await page.screenshot({path: `../../docs/screenshots/audit-record-${mobile ? 'mobile' : 'desktop'}.png`});
  });
}
test('account settings reconnect without an unrelated server token', async ({ page }) => {
  await setup(page, true);
  await page.getByTestId('open-drawer').click();
  await page.getByTestId('drawer-settings').click();
  await expect(page.locator('#settings-token')).toHaveValue('');
  await page.getByRole('button', { name: 'Save and reconnect', exact: true }).click();
  await expect(page.getByTestId('mobile-settings').getByRole('alert')).toHaveCount(0);
  await page.getByRole('button', { name: 'Profile', exact: true }).click();
  await expect(page.locator('.profile-panel')).toContainText('Mindspace account');
});

test('AI modal follows the dark theme', async ({ page }) => {
  const a = await setup(page, true);
  await a.open('Maps/My plan.mindmap.json');
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
  await page.getByRole('button', { name: 'AI map', exact: true }).click();
  const colors = await page.getByRole('dialog').evaluate(el => {
    const style = getComputedStyle(el);
    return {background: style.backgroundColor, foreground: style.color, stage: style.getPropertyValue('--stage').trim()};
  });
  expect(colors.background).not.toBe('rgb(255, 255, 255)');
  expect(colors.foreground).not.toBe('rgb(55, 53, 47)');
});
