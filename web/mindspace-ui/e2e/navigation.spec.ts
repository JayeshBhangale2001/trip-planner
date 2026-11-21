import { expect, test, type Page } from '@playwright/test';
const start =
  '# Start\n\n[Next page](Target.md#Details)\n\n[Parent page](../Parent.md)\n\n[Space page](../My%20Folder/Plan.md)\n\n[Home](../../Welcome.md)\n\n[App URL](/v/Mindspace/Projects/Week/Target.md)\n\n[Photo](../../Assets/photo.png)\n\n[[Projects/Week/Target|Wiki target]]\n\n[External](https://example.com/guide)\n\n[Invalid](../../../Outside.md)\n';
async function setup(page: Page, mobile = false, initialPath = '/', remembered = true) {
  await page.setViewportSize(mobile ? { width: 360, height: 800 } : { width: 1440, height: 900 });
  let revision = 1,
    snapshots = 0,
    documents = 0;
  const files = new Map([
    ['Welcome.md', '# Home\n\n[Start](Projects/Week/Start.md)\n\n[Photo](Assets/photo.png)'],
    ['Projects/Week/Start.md', start],
    ['Projects/Week/Target.md', '# Target\n\n## Details\n\nThe destination page.'],
    ['Projects/Parent.md', '# Parent page'],
    ['Projects/My Folder/Plan.md', '# Space page'],
    ['Projects/Week/Nested/Child.md', '# Child page'],
  ]);
  const writes: { path: string; text: string }[] = [];
  const index = await page.request.get('/');
  const html = await index.text();
  await page.route('**/v/**', async (route) => {
    if (route.request().isNavigationRequest()) {
      documents++;
      return route.fulfill({ body: html, contentType: 'text/html' });
    }
    return route.continue();
  });
  page.on('request', (request) => {
    if (request.isNavigationRequest() && new URL(request.url()).pathname === '/') documents++;
  });
  await page.route('**/api/**', async (route) => {
    const request = route.request(),
      url = new URL(request.url());
    if (url.pathname === '/api/session')
      return route.fulfill({ json: { name: 'Navigation test', isAdmin: true } });
    if (url.pathname === '/api/vaults')
      return route.fulfill({
        json: [{ id: 'test', name: 'Mindspace', files: files.size + 1, revision }],
      });
    if (url.pathname === '/api/vault/snapshot') {
      snapshots++;
      return route.fulfill({
        json: {
          id: 'test',
          name: 'Mindspace',
          revision,
          files: [...files]
            .map(([path, text]) => ({ path, text, revision, kind: 'file', size: text.length }))
            .concat(
              [
                'Assets',
                'Projects',
                'Projects/Week',
                'Projects/My Folder',
                'Projects/Week/Nested',
              ].map((path) => ({ path, kind: 'folder', revision, size: 0 })) as never[],
            )
            .concat([
              {
                path: 'Assets/photo.png',
                base64:
                  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aZ1sAAAAASUVORK5CYII=',
                revision,
                kind: 'file',
                size: 68,
              },
            ] as never[]),
        },
      });
    }
    if (url.pathname === '/api/vault/changes')
      return route.fulfill({ json: { revision, reset: false, files: [] } });
    if (url.pathname === '/api/vault/file' && request.method() === 'PUT') {
      const path = url.searchParams.get('path')!,
        text = request.postData() || '';
      files.set(path, text);
      writes.push({ path, text });
      revision++;
      return route.fulfill({ json: { path, revision } });
    }
    return route.fulfill({ json: {} });
  });
  await page
    .context()
    .route('https://example.com/**', (route) =>
      route.fulfill({ body: 'External guide', contentType: 'text/plain' }),
    );
  page.on('pageerror', (error) => {
    throw error;
  });
  if (initialPath !== '/' && remembered)
    await page.addInitScript(() => {
      localStorage.setItem('mindspace-token', 'test-token');
      localStorage.setItem('mindspace-last-vault', 'Mindspace');
    });
  await page.goto(initialPath);
  if (initialPath === '/' || !remembered) {
    await page.getByRole('button', { name: 'Use a server token', exact: true }).click();
    if (mobile) {
      await page.getByTestId('server-url').fill('http://127.0.0.1:4321');
      await page.getByTestId('access-token').fill('test-token');
      await page.getByTestId('save-setup').click();
      await page.getByTestId('open-drawer').click();
      await page.locator('[data-testid="tree-item"][data-path="Welcome.md"]').click();
    } else {
      await page.getByPlaceholder('Server token').fill('test-token');
      await page.getByRole('button', { name: 'Open server vault', exact: true }).click();
    }
  }
  await expect(page.getByTestId('note-view')).toBeVisible();
  if (!mobile && initialPath === '/') await expect(page).toHaveURL(/\/v\/Mindspace\/Welcome.md$/);
  await page.evaluate(() => {
    (window as unknown as { navigationMarker: string }).navigationMarker = 'same-document';
  });
  return { files, writes, snapshots: () => snapshots, documents: () => documents };
}
async function tree(page: Page, path: string) {
  await page.locator(`.tree-row[data-path="${path}"]`).click();
}
async function pageLink(page: Page, name: string, reading = false) {
  if (!reading) await page.getByTestId('file-mode-edit').click();
  await page
    .getByTestId(reading ? 'note-view' : 'visual-editor')
    .getByRole('link', { name, exact: true })
    .click();
}
async function title(page: Page, name: string, reading = false) {
  if (!reading) await page.getByTestId('file-mode-edit').click();
  await expect(
    page
      .getByTestId(reading ? 'note-view' : 'visual-editor')
      .getByRole('heading', { name, exact: true }),
  ).toBeVisible();
}

test('desktop Markdown, wiki, encoded and app links stay in the connected workspace', async ({
  page,
}) => {
  const f = await setup(page);
  await pageLink(page, 'Start');
  await title(page, 'Start');
  await expect(page).toHaveURL(/\/Projects\/Week\/Start.md$/);
  await pageLink(page, 'Next page');
  await title(page, 'Target');
  await expect(page).toHaveURL(/Target.md\?heading=Details$/);
  await page.goBack();
  await title(page, 'Start');
  await pageLink(page, 'Space page');
  await title(page, 'Space page');
  await expect(page).toHaveURL(/Projects\/My%20Folder\/Plan.md$/);
  await page.goBack();
  await title(page, 'Start');
  await pageLink(page, 'Parent page');
  await title(page, 'Parent page');
  await page.goBack();
  await title(page, 'Start');
  await pageLink(page, 'App URL');
  await title(page, 'Target');
  await page.goBack();
  await title(page, 'Start');
  await pageLink(page, 'Wiki target');
  await title(page, 'Target');
  expect(f.documents()).toBe(1);
  expect(
    await page.evaluate(() => (window as unknown as { navigationMarker: string }).navigationMarker),
  ).toBe('same-document');
  expect(f.snapshots()).toBe(1);
  expect(f.writes).toHaveLength(0);
  await expect(page.getByRole('button', { name: 'Open server vault', exact: true })).toHaveCount(0);
});
test('reading links, images, tab changes and browser history agree on the current page', async ({
  page,
}) => {
  const f = await setup(page);
  await pageLink(page, 'Start');
  await page.getByTitle('Reading view (Ctrl+E)', { exact: true }).click();
  await title(page, 'Start', true);
  await pageLink(page, 'Photo', true);
  await expect(page.getByTestId('image-preview')).toBeVisible();
  await expect(page).toHaveURL(/Assets\/photo.png$/);
  await tree(page, 'Projects/Week/Start.md');
  await expect(page).toHaveURL(/Projects\/Week\/Start.md$/);
  await title(page, 'Start', true);
  await pageLink(page, 'Next page', true);
  await title(page, 'Target');
  await page.goBack();
  await title(page, 'Start', true);
  await page.goForward();
  await title(page, 'Target');
  await page.getByRole('tab').filter({ hasText: 'photo.png' }).click();
  await expect(page).toHaveURL(/Assets\/photo.png$/);
  await expect(page.getByTestId('image-preview')).toBeVisible();
  await page.getByRole('tab').filter({ hasText: 'Target' }).click();
  await expect(page).toHaveURL(/Target.md/);
  await title(page, 'Target');
  expect(f.documents()).toBe(1);
});
test('saved connection and active note resume from root and a deep-link reload', async ({
  page,
}) => {
  const f = await setup(page);
  await pageLink(page, 'Photo');
  await expect(page.getByTestId('image-preview')).toBeVisible();
  await tree(page, 'Projects/Week/Target.md');
  await title(page, 'Target');
  await page.goto('/');
  await title(page, 'Target');
  await expect(page).toHaveURL(/Projects\/Week\/Target.md$/);
  await expect(page.getByRole('button', { name: 'Open server vault', exact: true })).toHaveCount(0);
  await page.reload();
  await title(page, 'Target');
  await expect(page.getByTestId('image-preview')).toHaveCount(0);
  expect(f.writes).toHaveLength(0);
});
test('breadcrumb folders, root and repeated reveal navigate to actual sibling pages', async ({
  page,
}) => {
  const f = await setup(page);
  await pageLink(page, 'Start');
  const nav = page.getByRole('navigation', { name: 'Path Projects/Week/Start.md', exact: true });
  await nav.getByRole('button', { name: 'Browse folder Projects/Week', exact: true }).click();
  let menu = page.getByRole('menu', { name: 'Browse Projects/Week', exact: true });
  await expect(menu.getByRole('menuitem', { name: 'Target', exact: true })).toBeVisible();
  await menu.getByRole('menuitem', { name: 'Nested', exact: true }).click();
  await page.getByRole('menu').getByRole('menuitem', { name: 'Child', exact: true }).click();
  await title(page, 'Child page');
  await expect(page).toHaveURL(/Nested\/Child.md$/);
  await page.getByRole('button', { name: 'Browse folder Projects/Week', exact: true }).click();
  await page.getByRole('menu').getByRole('menuitem', { name: 'Start', exact: true }).click();
  await title(page, 'Start');
  const folder = page.locator('.tree-row[data-path="Projects/Week"]');
  await folder.getByRole('button', { name: 'Toggle folder', exact: true }).click();
  await expect(page.locator('.tree-row[data-path="Projects/Week/Target.md"]')).toHaveCount(0);
  await page.getByRole('button', { name: 'Browse folder Projects/Week', exact: true }).click();
  await expect(page.locator('.tree-row[data-path="Projects/Week/Target.md"]')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);
  await page.getByRole('button', { name: 'Browse workspace Mindspace', exact: true }).click();
  await expect(page.getByRole('menu').getByRole('menuitem').first()).toBeFocused();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await title(page, 'Home');
  expect(f.documents()).toBe(1);
  expect(f.writes).toHaveLength(0);
});
test('clicking a note link flushes pending text and invalid links do not create files', async ({
  page,
}) => {
  const f = await setup(page);
  await pageLink(page, 'Start');
  await page.getByTestId('file-mode-edit').click();
  await page.getByTestId('visual-editor').focus();
  await page.keyboard.press('Control+End');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Keep my pending paragraph.');
  await pageLink(page, 'Next page');
  await title(page, 'Target');
  await expect
    .poll(() => f.files.get('Projects/Week/Start.md') || '')
    .toContain('Keep my pending paragraph.');
  await page.goBack();
  await title(page, 'Start');
  const count = f.writes.length;
  await pageLink(page, 'Invalid');
  await title(page, 'Start');
  expect(f.writes).toHaveLength(count);
  expect(f.files.has('Outside.md')).toBe(false);
  expect(f.documents()).toBe(1);
});
test('external links open externally while the active note stays connected', async ({ page }) => {
  await setup(page);
  await pageLink(page, 'Start');
  const popup = page.waitForEvent('popup');
  await pageLink(page, 'External');
  const external = await popup;
  await external.waitForLoadState();
  expect(external.url()).toBe('https://example.com/guide');
  await title(page, 'Start');
  await external.close();
});
test('phone reading links use the same relative-path navigation without returning to setup', async ({
  page,
}) => {
  const f = await setup(page, true);
  await pageLink(page, 'Start', true);
  await title(page, 'Start', true);
  await pageLink(page, 'Next page', true);
  await title(page, 'Target', true);
  await page.goBack();
  await title(page, 'Start', true);
  await pageLink(page, 'Photo', true);
  await expect(page.getByTestId('image-preview')).toBeVisible();
  await page.goBack();
  await title(page, 'Start', true);
  await expect(page.getByTestId('mobile-setup')).toHaveCount(0);
  expect(f.documents()).toBe(1);
});
test('opening a deep note URL keeps its heading and does not select an old image tab', async ({
  page,
}) => {
  const f = await setup(page, false, '/v/Mindspace/Projects/Week/Target.md?heading=Details');
  await title(page, 'Target');
  await expect(page).toHaveURL(/Target.md\?heading=Details$/);
  expect(f.snapshots()).toBe(1);
});

test('closing a workspace keeps the connection screen open until the user reconnects', async ({
  page,
}) => {
  const f = await setup(page);
  await page.getByTitle('Settings', { exact: true }).click();
  await page.getByRole('button', { name: 'Close vault', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Use a server token', exact: true })).toBeVisible();
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Use a server token', exact: true })).toBeVisible();
  expect(f.snapshots()).toBe(1);
  await page.getByRole('button', { name: 'Use a server token', exact: true }).click();
  await page.getByRole('button', { name: 'Open server vault', exact: true }).click();
  await title(page, 'Home');
});
test('signing in from a deep link preserves the requested file and heading', async ({ page }) => {
  await setup(page, false, '/v/Mindspace/Projects/Week/Target.md?heading=Details', false);
  await title(page, 'Target');
  await expect(page).toHaveURL(/Target.md\?heading=Details$/);
});
