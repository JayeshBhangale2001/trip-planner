import { test, expect, type Page } from '@playwright/test';

/**
 * M11 durable drafts against a mock server (direct-pages mock pattern):
 * a write interrupted by the network leaves a draft in this device's
 * store, a page reload (process restart) restores and replays it when
 * the server base revision is still current, and a server-side move in
 * the meantime surfaces the conflict flow instead of overwriting.
 */
async function setup(page: Page, mobile: boolean) {
  await page.setViewportSize(mobile ? { width: 360, height: 800 } : { width: 1440, height: 1000 });
  const files = new Map<string, string>([
    ['Original.md', '# Original\n\nServer body'],
    ['Nearby.md', '# Nearby'],
  ]);
  const fileRevision = new Map<string, number>([['Original.md', 1], ['Nearby.md', 1]]);
  let vaultRevision = 1;
  let failPuts = false;
  await page.route('**/api/**', (route) => {
    const req = route.request();
    const u = new URL(req.url());
    const p = u.pathname;
    const v = { id: 'test-vault', name: 'Mindspace', displayName: 'Mindspace', revision: vaultRevision, role: 'owner' };
    if (p === '/api/auth/ready') return route.fulfill({ json: { enabled: false, ready: false } });
    if (p === '/api/session') return route.fulfill({ json: { name: 'Test', isAdmin: true } });
    if (p === '/api/vaults') return route.fulfill({ json: [{ ...v, files: files.size }] });
    if (p === '/api/vault/snapshot') {
      return route.fulfill({
        json: {
          ...v,
          files: [...files].map(([path, text]) => ({
            path, text, kind: 'file', revision: fileRevision.get(path) ?? 1, size: text.length,
          })),
        },
      });
    }
    if (p === '/api/vault/changes') return route.fulfill({ json: { revision: vaultRevision, reset: false, files: [] } });
    if (p === '/api/vault/file' && req.method() === 'GET') {
      const path = u.searchParams.get('path')!;
      return route.fulfill({
        body: files.get(path) ?? '',
        headers: { 'X-Revision': String(fileRevision.get(path) ?? 1), 'Content-Type': 'text/markdown' },
      });
    }
    if (p === '/api/vault/file' && req.method() === 'PUT') {
      const path = u.searchParams.get('path')!;
      if (failPuts) return route.fulfill({ status: 503, json: { title: 'Network interrupted.' } });
      const expectedHeader = req.headers()['if-match']?.replaceAll('"', '');
      const expected = expectedHeader ? Number(expectedHeader) : undefined;
      const current = fileRevision.get(path) ?? 0;
      if (expected !== undefined && expected !== current) {
        return route.fulfill({ status: 409, json: { revision: current, text: files.get(path) ?? '' } });
      }
      files.set(path, req.postData()!);
      const revision = current + 1;
      fileRevision.set(path, revision);
      vaultRevision++;
      return route.fulfill({ json: { path, revision } });
    }
    return route.fulfill({ json: {} });
  });
  await openVault(page, mobile);
  await page
    .locator(`${mobile ? '[data-testid="tree-item"]' : 'app-explorer [data-path]'}[data-path="Original.md"]`)
    .click();
  return { files, fileRevision, setFailPuts: (value: boolean) => { failPuts = value; } };
}

async function openVault(page: Page, mobile: boolean) {
  await page.goto('/');
  if (mobile) {
    await page.getByRole('button', { name: 'Use a server token', exact: true }).click();
    await page.getByTestId('server-url').fill('http://127.0.0.1:4321');
    await page.getByTestId('access-token').fill('test');
    await page.getByTestId('save-setup').click();
    await page.getByTestId('open-drawer').click();
  } else {
    await page.getByRole('button', { name: 'Use a server token', exact: true }).click();
    await page.getByPlaceholder('Server token').fill('test');
    await page.getByRole('button', { name: 'Open server vault', exact: true }).click();
  }
}

/** Reopen after a reload: the shell may auto-open the last vault, otherwise use the token form again. */
async function reopenVault(page: Page, mobile: boolean) {
  // A reload at the published deep link is not served by the dev server,
  // so reload and then navigate to the root; stored drafts persist either way.
  await page.reload().catch(() => undefined);
  await page.goto('/');
  const tree = page.locator(mobile ? '[data-testid="tree-item"]' : 'app-explorer [data-path]');
  await page.waitForTimeout(3000);
  if (await tree.first().isVisible().catch(() => false)) return;
  if (mobile) {
    const tokenButton = page.getByRole('button', { name: 'Use a server token', exact: true });
    if (await tokenButton.isVisible().catch(() => false)) {
      await tokenButton.click();
      await page.getByTestId('server-url').fill('http://127.0.0.1:4321');
      await page.getByTestId('access-token').fill('test');
      await page.getByTestId('save-setup').click();
      await page.getByTestId('open-drawer').click();
    }
  } else {
    const tokenField = page.getByPlaceholder('Server token');
    const tokenButton = page.getByRole('button', { name: 'Use a server token', exact: true });
    if (await tokenButton.isVisible().catch(() => false)) await tokenButton.click();
    if (await tokenField.isVisible().catch(() => false)) {
      await tokenField.fill('test');
      await page.getByRole('button', { name: 'Open server vault', exact: true }).click();
    }
  }
}

function storedDrafts(page: Page): Promise<string> {
  return page.evaluate(() =>
    Object.entries(localStorage)
      .filter(([key]) => key.startsWith('mindspace-drafts:'))
      .map(([, value]) => value)
      .join('\n'));
}

async function typeDraftText(page: Page, text: string) {
  await page.getByTestId('file-mode-edit').click();
  await expect(page.getByTestId('visual-editor')).toBeVisible();
  await page.getByTestId('visual-editor').focus();
  await page.keyboard.press('Control+End');
  await page.keyboard.press('Enter');
  await page.keyboard.type(text);
}

for (const mobile of [false, true]) {
  test(`interrupted write survives a restart as a durable draft and replays ${mobile ? 'phone' : 'desktop'}`, async ({ page }) => {
    const f = await setup(page, mobile);
    f.setFailPuts(true);
    await typeDraftText(page, 'Offline draft text');
    await expect.poll(() => storedDrafts(page), { timeout: 15000 }).toContain('Offline draft text');
    expect(f.files.get('Original.md')).not.toContain('Offline draft text');

    f.setFailPuts(false);
    await reopenVault(page, mobile);
    await expect
      .poll(() => f.files.get('Original.md') ?? '', { timeout: 20000 })
      .toContain('Offline draft text');
    await expect.poll(() => storedDrafts(page), { timeout: 15000 }).not.toContain('Offline draft text');
  });
}

test('a server-side move after an interrupted write surfaces a conflict instead of overwriting', async ({ page }) => {
  const f = await setup(page, false);
  f.setFailPuts(true);
  await typeDraftText(page, 'My interrupted edit');
  await expect.poll(() => storedDrafts(page), { timeout: 15000 }).toContain('My interrupted edit');

  f.files.set('Original.md', '# Original\n\nServer moved on');
  f.fileRevision.set('Original.md', 2);
  f.setFailPuts(false);
  await reopenVault(page, false);

  await expect(page.getByText('This file changed on the server.', { exact: true })).toBeVisible({ timeout: 20000 });
  expect(f.files.get('Original.md')).toContain('Server moved on');
  expect(f.files.get('Original.md')).not.toContain('My interrupted edit');
  await expect.poll(() => storedDrafts(page), { timeout: 15000 }).toContain('My interrupted edit');

  await page.getByRole('button', { name: 'Keep mine', exact: true }).click();
  await expect
    .poll(() => f.files.get('Original.md') ?? '', { timeout: 20000 })
    .toContain('My interrupted edit');
  await expect.poll(() => storedDrafts(page), { timeout: 15000 }).not.toContain('My interrupted edit');
});
