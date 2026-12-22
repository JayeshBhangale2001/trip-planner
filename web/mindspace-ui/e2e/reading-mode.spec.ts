import { test, expect, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { newDatabase, serializeDatabase } from '../src/app/mindspace/lib/database';
async function setup(page: Page, mobile: boolean) {
  await page.setViewportSize(mobile ? { width: 360, height: 800 } : { width: 1440, height: 1000 });
  const db = newDatabase('Places');
  const files = new Map([
    [
      'Welcome.md',
      '# Srinagar\n\nA calm place to start.\n\n## Pair it thoughtfully\n| Other atlas stop | Km | Route |\n|---|---:|---|\n| [[Leh.md|Leh]] | 256 | [Directions](https://www.google.com/maps/dir/?api=1) |\n| [[Nubra Valley.md|Nubra Valley]] | 263 | [Directions](https://www.google.com/maps/dir/?api=1) |',
    ],
    ['Leh.md', '# Leh\n\nRest before exploring.'],
    ['Nubra Valley.md', '# Nubra Valley'],
    ['Places.database.json', serializeDatabase(db)],
    [
      'Map.canvas',
      JSON.stringify({
        nodes: [{ id: 'a', type: 'text', x: 0, y: 0, width: 300, height: 160, text: 'Explore' }],
        edges: [],
      }),
    ],
    [
      'Drawing.excalidraw',
      JSON.stringify({ type: 'excalidraw', version: 2, elements: [], appState: {}, files: {} }),
    ],
    [
      'Atlas.html',
      '<h1>Atlas</h1><button id="show" onclick="document.querySelector(\'p\').textContent=\'A place to explore\'">Explore</button><p></p>',
    ],
  ]);
  const writes: { path: string; text: string }[] = [];
  let fail = false;
  await page.route('**/api/**', (r) => {
    const req = r.request(),
      u = new URL(req.url()),
      p = u.pathname;
    const vault = { id: 'test', name: 'Explore', displayName: 'Explore World', revision: 1 };
    if (p === '/api/auth/ready') return r.fulfill({ json: { enabled: false, ready: false } });
    if (p === '/api/session') return r.fulfill({ json: { name: 'Test', isAdmin: true } });
    if (p === '/api/vaults') return r.fulfill({ json: [{ ...vault, files: files.size }] });
    if (p === '/api/vault/snapshot')
      return r.fulfill({
        json: {
          ...vault,
          files: [...files].map(([path, text]) => ({
            path,
            text,
            revision: 1,
            kind: 'file',
            size: text.length,
          })),
        },
      });
    if (p === '/api/vault/changes')
      return r.fulfill({ json: { revision: 1, reset: false, files: [] } });
    if (p === '/api/vault/file' && req.method() === 'PUT') {
      if (fail) return r.fulfill({ status: 503, json: { title: 'Could not save' } });
      const path = u.searchParams.get('path')!,
        text = req.postData()!;
      files.set(path, text);
      writes.push({ path, text });
      return r.fulfill({ json: { path, revision: 2 } });
    }
    return r.fulfill({ json: {} });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Use a server token', exact: true }).click();
  if (mobile) {
    await page.getByTestId('server-url').fill('http://127.0.0.1:4321');
    await page.getByTestId('access-token').fill('test');
    await page.getByTestId('save-setup').click();
  } else {
    await page.getByPlaceholder('Server token').fill('test');
    await page.getByRole('button', { name: 'Open server vault', exact: true }).click();
  }
  const open = async (path: string) => {
    if (mobile) await page.getByTestId('open-drawer').click();
    await page
      .locator(
        `${mobile ? '[data-testid="tree-item"]' : 'app-explorer [data-path]'}[data-path="${path}"]`,
      )
      .click();
  };
  return { open, files, writes, fail: () => (fail = true) };
}
for (const mobile of [false, true]) {
  test(`reading default and three-column links ${mobile ? 'phone' : 'desktop'}`, async ({
    page,
  }) => {
    const a = await setup(page, mobile);
    await a.open('Welcome.md');
    const mode = page.getByRole('group', { name: 'File mode' });
    await expect(mode.getByRole('button', { name: 'Read', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(page.getByTestId('visual-editor')).toHaveCount(0);
    const rows = page.getByTestId('note-view').locator('tbody tr');
    await expect(rows).toHaveCount(2);
    await expect(rows.first().locator('td')).toHaveCount(3);
    await expect(rows.first().locator('td').nth(1)).toHaveText('256');
    await expect(
      rows.first().locator('td').nth(2).getByRole('link', { name: 'Directions' }),
    ).toHaveAttribute('href', /^https:\/\/www.google.com\/maps/);
    await page
      .getByTestId('note-view')
      .getByText('A calm place to start.', { exact: true })
      .click();
    await expect(page.getByTestId('visual-editor')).toHaveCount(0);
    expect(a.writes).toHaveLength(0);
    await rows.first().getByRole('link', { name: 'Leh', exact: true }).click();
    if (!mobile) {
      // G-02: a fresh markdown tab opens in Visual on desktop; switch it to
      // Read to keep asserting the reading view below.
      await expect(page.getByTestId('visual-editor')).toContainText('Rest before exploring.');
      await mode.getByRole('button', { name: 'Read', exact: true }).click();
    }
    await expect(page.getByTestId('note-view')).toContainText('Rest before exploring.');
    await a.open('Welcome.md');
    await mode.getByRole('button', { name: 'Visual', exact: true }).click();
    const vr = page.getByTestId('visual-editor').locator('tr:has(td)');
    await expect(vr.first().locator('td')).toHaveCount(3);
    await vr.first().getByRole('link', { name: 'Leh', exact: true }).click();
    await expect(page.getByTestId('note-view')).toContainText('Rest before exploring.');
    mkdirSync('../../docs/screenshots', { recursive: true });
    await a.open('Welcome.md');
    await page.screenshot({
      path: `../../docs/screenshots/reading-links-${mobile ? 'mobile' : 'desktop'}.png`,
    });
  });
  test(`mode switches flush edits and reject a failed save ${mobile ? 'phone' : 'desktop'}`, async ({
    page,
  }) => {
    const a = await setup(page, mobile);
    await a.open('Welcome.md');
    const mode = page.getByRole('group', { name: 'File mode' });
    await mode.getByRole('button', { name: 'Source', exact: true }).click();
    const editor = page.locator('.cm-content');
    await editor.press('Control+End');
    await editor.press('Enter');
    await page.keyboard.insertText('A saved addition');
    await mode.getByRole('button', { name: 'Read', exact: true }).click();
    await expect(page.getByTestId('note-view')).toContainText('A saved addition');
    expect(a.files.get('Welcome.md')).toContain('A saved addition');
    await mode.getByRole('button', { name: 'Source', exact: true }).click();
    a.fail();
    await editor.press('Control+End');
    await editor.press('Enter');
    await page.keyboard.insertText('Retain this draft');
    await mode.getByRole('button', { name: 'Read', exact: true }).click();
    await expect(mode.getByRole('button', { name: 'Source', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(editor).toContainText('Retain this draft');
  });
  test(`databases canvases drawings and HTML open for viewing ${mobile ? 'phone' : 'desktop'}`, async ({
    page,
  }) => {
    const a = await setup(page, mobile);
    const mode = page.getByRole('group', { name: 'File mode' });
    await a.open('Places.database.json');
    await expect(page.getByTestId('new-record')).toBeDisabled();
    await mode.getByTestId('file-mode-edit').click();
    await expect(page.getByTestId('new-record')).toBeEnabled();
    await page.getByRole('button', { name: 'Filter', exact: true }).click();
    await page.keyboard.press('Escape');
    await expect(mode.getByTestId('file-mode-edit')).toHaveAttribute('aria-pressed', 'true');
    await mode.getByRole('button', { name: 'Read', exact: true }).click();
    await expect(page.getByTestId('new-record')).toBeDisabled();
    await a.open('Map.canvas');
    if (!mobile) await expect(page.getByTitle('Add card', { exact: true })).toBeDisabled();
    else await expect(page.getByTestId('canvas-add')).toHaveCount(0);
    await mode.getByTestId('file-mode-edit').click();
    if (!mobile) await expect(page.getByTitle('Add card', { exact: true })).toBeEnabled();
    else await expect(page.getByTestId('canvas-add')).toBeVisible();
    await a.open('Drawing.excalidraw');
    await expect(page.locator('.excalidraw')).toBeVisible({ timeout: 60000 });
    await expect(page.getByRole('button', { name: 'Import Mermaid', exact: true })).toBeDisabled();
    await mode.getByTestId('file-mode-edit').click();
    await expect(page.getByRole('button', { name: 'Import Mermaid', exact: true })).toBeEnabled();
    await a.open('Atlas.html');
    await expect(mode.getByTestId('file-mode-edit')).toHaveCount(0);
    const f = page.frameLocator('[data-testid="html-preview"]');
    await f.getByRole('button', { name: 'Explore', exact: true }).click();
    await expect(f.locator('p')).toHaveText('A place to explore');
    expect(a.writes).toHaveLength(0);
  });
}
