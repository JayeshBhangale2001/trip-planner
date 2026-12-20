import { expect, test, type Page } from '@playwright/test';

const initial =
  '---\ntitle: "Keep metadata"\ntags: [work]\n---\n# My page\n\nA paragraph with **bold**, [[Other|a note]] and $x^2$.\n\n> [!tip] Useful\n> Existing callout\n\n```dataview\nTABLE file.name\n```\n\n%% private comment %%\n\n[^source]: Original source\n';
async function setup(page: Page, mobile: boolean) {
  await page.setViewportSize(mobile ? { width: 360, height: 800 } : { width: 1440, height: 900 });
  let revision = 1;
  let note = initial;
  const writes: string[] = [];
  let remote: { path: string; text: string; revision: number } | null = null;
  const fixture = (path: string, text: string) => ({
    path,
    text,
    revision,
    kind: 'file',
    size: text.length,
    updatedAt: new Date().toISOString(),
  });
  await page.route('**/api/**', async (route) => {
    const request = route.request(),
      url = new URL(request.url());
    if (url.pathname === '/api/session')
      return route.fulfill({ json: { name: 'Editor test', isAdmin: true } });
    if (url.pathname === '/api/vaults')
      return route.fulfill({ json: [{ id: 'test', name: 'Mindspace', revision, files: 5 }] });
    if (url.pathname === '/api/vault/snapshot')
      return route.fulfill({
        json: {
          id: 'test',
          name: 'Mindspace',
          revision,
          files: [
            fixture('Welcome.md', note),
            fixture('Other.md', '# Other\nReference paragraph ^example'),
            { path: 'Templates', kind: 'folder', revision },
            fixture('Templates/Meeting.md', '# Meeting {{date}}\n\nAttendees\n\n- [ ] Follow up'),
          ],
        },
      });
    if (url.pathname === '/api/vault/changes')
      return route.fulfill({
        json: {
          revision,
          reset: false,
          files:
            remote && Number(url.searchParams.get('since')) < remote.revision
              ? [fixture(remote.path, remote.text)]
              : [],
        },
      });
    if (url.pathname === '/api/vault/file' && request.method() === 'PUT') {
      const path = url.searchParams.get('path')!;
      const text = request.postData() ?? '';
      revision++;
      if (path === 'Welcome.md') {
        note = text;
        writes.push(text);
      }
      return route.fulfill({ json: { path, revision } });
    }
    if (url.pathname === '/api/vault/file')
      return route.fulfill({
        contentType: 'image/png',
        body: Buffer.from(
          'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aZ1sAAAAASUVORK5CYII=',
          'base64',
        ),
      });
    if (url.pathname === '/api/vault/files') return route.fulfill({ json: [] });
    return route.fulfill({ json: {} });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Use a server token', exact: true }).click();
  if (mobile) {
    await page.getByTestId('server-url').fill('http://127.0.0.1:4321');
    await page.getByTestId('access-token').fill('test-token');
    await page.getByTestId('save-setup').click();
    await page.getByTestId('open-drawer').click();
    await page.locator('[data-testid="tree-item"][data-path="Welcome.md"]').click();
    await page.getByTestId('file-mode-edit').click();
  } else {
    await page.getByPlaceholder('Server token').fill('test-token');
    await page.getByRole('button', { name: 'Open server vault', exact: true }).click();
    await page.getByTestId('file-mode-edit').click();
  }
  await expect(page.getByTestId('visual-editor')).toBeVisible();
  return {
    writes,
    current: () => note,
    external: (text: string) => {
      revision++;
      note = text;
      remote = { path: 'Welcome.md', text, revision };
    },
  };
}
async function command(page: Page, query: string, label: string) {
  await page.getByRole('button', { name: 'Insert block', exact: true }).click();
  await page.getByRole('textbox', { name: 'Search commands' }).fill(query);
  await page
    .getByRole('option', { name: new RegExp(`^${label}`) })
    .first()
    .click();
}
async function end(page: Page) {
  await page.getByTestId('visual-editor').focus();
  await page.keyboard.press('Control+End');
  await page.keyboard.press('Enter');
}
for (const mobile of [false, true]) {
  test(`visual formatting, slash, source and preservation ${mobile ? 'phone' : 'desktop'}`, async ({
    page,
  }) => {
    const fixture = await setup(page, mobile);
    const editor = page.getByTestId('visual-editor');
    await expect(editor.getByRole('heading', { name: 'My page' })).toBeVisible();
    await expect(editor.locator('a.internal-link')).toContainText('a note');
    // Opening and focusing an existing note must not normalize or save it.
    await page.waitForTimeout(700);
    expect(fixture.writes).toHaveLength(0);
    await end(page);
    await page.keyboard.type('/heading 2');
    await expect(page.getByTestId('slash-menu')).toBeVisible();
    await page.keyboard.press('Enter');
    await page.keyboard.type('New section');
    await expect(editor.locator('h2')).toContainText('New section');
    await page.keyboard.press('Enter');
    await page.keyboard.type('A new paragraph');
    await page.keyboard.press('Home');
    await page.keyboard.down('Shift');
    await page.keyboard.press('End');
    await page.keyboard.up('Shift');
    await page
      .getByRole('toolbar', { name: 'Selected text formatting', exact: true })
      .getByRole('button', { name: 'Bold', exact: true })
      .click();
    await expect(editor.locator('strong').filter({ hasText: 'A new paragraph' })).toBeVisible();
    await command(page, 'colors', 'Colors and typography');
    await page.getByRole('button', { name: 'Text color #dc2626', exact: true }).click();
    await page.getByRole('button', { name: 'center', exact: true }).click();
    await page.getByRole('button', { name: 'Done', exact: true }).last().click();
    await expect.poll(() => fixture.current()).toContain('text-align: center');
    await page.getByRole('button', { name: 'Source', exact: true }).last().click();
    await expect(page.locator('.cm-content')).toBeVisible();
    await expect(page.locator('.cm-content')).toContainText('%% private comment %%');
    await expect(page.locator('.cm-content')).toContainText('```dataview');
    await expect(page.locator('.cm-content')).toContainText('[^source]: Original source');
    expect(fixture.current()).toContain('title: "Keep metadata"');
    await page.getByRole('button', { name: 'Visual', exact: true }).click();
    await expect(editor).toBeVisible();
    await expect(editor.locator('h2')).toContainText('New section');
    const screenshot = test.info().outputPath(`visual-${mobile ? 'mobile' : 'desktop'}.png`);
    await page.screenshot({ path: screenshot });
    await test.info().attach('Visual editor', { path: screenshot, contentType: 'image/png' });
  });
  test(`tables, templates, block actions and media ${mobile ? 'phone' : 'desktop'}`, async ({
    page,
  }) => {
    const fixture = await setup(page, mobile);
    const editor = page.getByTestId('visual-editor');
    await end(page);
    await command(page, 'table', 'Table');
    await page.getByRole('spinbutton', { name: 'Table rows' }).fill('2');
    await page.getByRole('spinbutton', { name: 'Table columns' }).fill('2');
    await expect(page.getByRole('spinbutton', { name: 'Table rows' })).toHaveValue('2');
    await expect(page.getByRole('spinbutton', { name: 'Table columns' })).toHaveValue('2');
    await page.getByRole('button', { name: 'Insert', exact: true }).click();
    await expect(editor.locator('table tr')).toHaveCount(2);
    await editor.locator('table th').first().click();
    await page.keyboard.type('Column A');
    await page.keyboard.press('Tab');
    await page.keyboard.type('Column B');
    await command(page, 'row below', 'Add row below');
    await expect(editor.locator('table tr')).toHaveCount(3);
    await end(page);
    await command(page, 'template', 'Template');
    await page.getByRole('button', { name: 'Templates/Meeting.md', exact: true }).click();
    await expect(editor).toContainText('Attendees');
    await end(page);
    await command(page, 'toggle', 'Toggle');
    await page.getByRole('textbox', { name: 'Block title' }).fill('More information');
    await page.getByRole('button', { name: 'Insert', exact: true }).click();
    await expect(editor.locator('summary')).toHaveText('More information');
    await end(page);
    await command(page, 'two columns', 'Two columns');
    await expect(editor.locator('[data-mindspace-column]')).toHaveCount(2);
    if (mobile)
      expect(
        await editor
          .locator('[data-mindspace-columns]')
          .evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').length),
      ).toBe(1);
    await end(page);
    await command(page, 'image', 'Image');
    await page.getByRole('textbox', { name: 'Media URL' }).fill('https://example.com/photo.png');
    await page.getByRole('textbox', { name: 'Image caption' }).fill('A caption');
    await page.getByRole('button', { name: 'Insert', exact: true }).click();
    await expect(editor.locator('figcaption')).toContainText('A caption');
    await expect.poll(() => fixture.current()).toContain('data-mindspace-columns');
    await command(page, 'find', 'Find and replace');
    await page.getByRole('textbox', { name: 'Find text' }).fill('Attendees');
    await page.getByRole('button', { name: 'Find next', exact: true }).click();
    await expect(page.getByRole('status')).toContainText('matches');
    await page.getByRole('button', { name: 'Close editor dialog' }).click();
  });
}
test('slice2: undo never empties the loaded page (G-06)', async ({ page }) => {
  await setup(page, false);
  const editor = page.getByTestId('visual-editor');
  await end(page);
  await page.keyboard.type('AUDITTEST');
  await expect(editor).toContainText('AUDITTEST');
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  // The load itself is not an undoable edit: original content survives.
  await expect(editor).toContainText('My page');
  await expect(editor).toContainText('A paragraph with');
  await expect(editor.locator('p').first()).not.toBeEmpty();
});

test('slice2: Enter splits paragraphs by context and empty bullets exit (B-01)', async ({ page }) => {
  await setup(page, false);
  const editor = page.getByTestId('visual-editor');
  await end(page);
  await page.keyboard.type('ParaEndTest');
  await page.keyboard.press('Enter');
  await page.keyboard.type('SecondPara');
  await expect(editor.locator('p').filter({ hasText: 'ParaEndTest' })).toBeVisible();
  await expect(editor.locator('p').filter({ hasText: 'SecondPara' })).toBeVisible();
  await page.keyboard.press('Enter');
  await page.keyboard.type('- item one');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await page.keyboard.type('AfterList');
  await expect(editor.locator('p').filter({ hasText: 'AfterList' })).toBeVisible();
});

test('slice2: Enter inside a code block inserts a newline (B-01 revised)', async ({ page }) => {
  await setup(page, false);
  const editor = page.getByTestId('visual-editor');
  await end(page);
  await command(page, 'code block', 'Code block');
  await page.getByRole('textbox', { name: 'Code content' }).fill('line1');
  await page.getByRole('button', { name: 'Insert', exact: true }).click();
  await expect(editor.locator('pre').filter({ hasText: 'line1' })).toContainText('line1');
  await editor.locator('pre').filter({ hasText: 'line1' }).click();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.keyboard.type('line2');
  await page.keyboard.press('Enter');
  await page.keyboard.type('line3');
  await expect.poll(async () => (await editor.locator('pre').filter({ hasText: 'line1' }).textContent()) ?? '').toContain('line3');
  const code = (await editor.locator('pre').filter({ hasText: 'line1' }).textContent()) ?? '';
  expect(code).toContain('line2');
  expect(code.split('\n').length).toBeGreaterThanOrEqual(3);
});

test('slice2: slash menu anchors at the caret and hides table commands outside tables (B-05)', async ({ page }) => {
  await setup(page, false);
  const editor = page.getByTestId('visual-editor');
  await end(page);
  await page.keyboard.type('/');
  const menu = page.getByTestId('slash-menu');
  await expect(menu).toBeVisible();
  const slashBox = (await editor.locator('p').last().boundingBox())!;
  const menuBox = (await menu.boundingBox())!;
  // Anchored at the caret line, not at the page top over the breadcrumb/title.
  expect(Math.abs(menuBox.y - slashBox.y)).toBeLessThan(600);
  expect(Math.abs(menuBox.x - slashBox.x)).toBeLessThan(120);
  await page.keyboard.type('row');
  await expect(page.getByRole('option', { name: /Add row below/ })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
});

test('slice2: gutter inserts above and below by hover half, then opens slash (B-08)', async ({ page }) => {
  await setup(page, false);
  const editor = page.getByTestId('visual-editor');
  const target = editor.locator('p').filter({ hasText: 'A paragraph' }).first();
  await target.hover({ position: { x: 5, y: 5 } });
  const above = page.getByRole('button', { name: 'Insert block above', exact: true });
  await expect(above).toBeVisible();
  await above.click();
  await expect(page.getByTestId('slash-menu')).toBeVisible();
  await page.keyboard.press('Escape');
  const box = (await target.boundingBox())!;
  await target.hover({ position: { x: 5, y: Math.max(1, Math.floor(box.height * 0.75)) } });
  const below = page.getByRole('button', { name: 'Insert block below', exact: true });
  await expect(below).toBeVisible();
  await below.click();
  await expect(page.getByTestId('slash-menu')).toBeVisible();
  await page.keyboard.press('Escape');
});

test('slice2: Turn Into converts the caret block in place (B-07)', async ({ page }) => {
  await setup(page, false);
  const editor = page.getByTestId('visual-editor');
  await end(page);
  await page.keyboard.type('TurnMeText');
  await page.keyboard.press('Home');
  await page.keyboard.down('Shift');
  await page.keyboard.press('End');
  await page.keyboard.up('Shift');
  await page.getByRole('button', { name: 'Turn into', exact: true }).click();
  await expect(page.getByTestId('slash-menu')).toBeVisible();
  await expect(page.getByRole('option', { name: /^Heading 2/ })).toBeVisible();
  await expect(page.getByRole('option', { name: /^Image/ })).toHaveCount(0);
  await page.getByRole('option', { name: /^Heading 2/ }).click();
  await expect(editor.locator('h2')).toContainText('TurnMeText');
});

test('slice2: pages open editable and titles are not duplicated (G-01/G-02)', async ({ page }) => {
  await setup(page, false);
  // Other.md has "# Other" as its body H1: opening it (a fresh tab) must
  // land in Visual mode with no second filename title above the H1.
  await page.getByRole('treeitem', { name: 'Note Other.md', exact: true }).click();
  await expect(page.getByTestId('visual-editor')).toContainText('Reference paragraph');
  await expect(page.locator('app-page-appearance .page-title')).toHaveCount(0);
});

test('slice2: no whole-editor outline on focus (P-01)', async ({ page }) => {
  await setup(page, false);
  const editor = page.getByTestId('visual-editor');
  await editor.focus();
  await expect.poll(() => editor.evaluate((el) => getComputedStyle(el).outlineStyle)).toBe('none');
});
test('remote updates apply without an autosave echo', async ({ page }) => {
  const fixture = await setup(page, false);
  fixture.external('---\ntitle: External\n---\n# Remote update\n\nNew content from an assistant.');
  await expect(page.getByTestId('visual-editor')).toContainText('New content from an assistant.', {
    timeout: 12000,
  });
  expect(fixture.writes).toHaveLength(0);
});

test('block actions, undo, real upload, size errors and dialog keyboard access', async ({
  page,
}) => {
  const fixture = await setup(page, false);
  const editor = page.getByTestId('visual-editor');
  await end(page);
  await page.keyboard.type('Disposable block');
  await page.getByRole('button', { name: 'Block actions', exact: true }).click();
  await page.getByRole('button', { name: 'duplicate', exact: true }).click();
  await expect(editor.locator('p').filter({ hasText: 'Disposable block' })).toHaveCount(2);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(editor.locator('p').filter({ hasText: 'Disposable block' })).toHaveCount(1);
  await end(page);
  await command(page, 'image', 'Image');
  await page
    .locator('[role="dialog"] input[type="file"]')
    .setInputFiles({ name: 'too-big.png', mimeType: 'image/png', buffer: Buffer.alloc(4_000_001) });
  await expect(page.getByRole('status')).toContainText('limited to 4 MB');
  await page.locator('[role="dialog"] input[type="file"]').setInputFiles({
    name: 'upload.png',
    mimeType: 'image/png',
    buffer: Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aZ1sAAAAASUVORK5CYII=',
      'base64',
    ),
  });
  await expect(editor.locator('img')).toBeVisible();
  await expect.poll(() => fixture.current()).toContain('Attachments/upload.png');
  expect(fixture.current()).not.toContain('blob:');
  await command(page, 'find', 'Find and replace');
  await expect(page.getByRole('textbox', { name: 'Find text' })).toBeFocused();
  await page.getByRole('textbox', { name: 'Find text' }).fill('Disposable block');
  await page.getByRole('textbox', { name: 'Replacement text' }).fill('Replaced text');
  await page.getByRole('button', { name: 'Replace all', exact: true }).click();
  await page.keyboard.press('Escape');
  await expect(editor).toContainText('Replaced text');
});
test('a zip vault stays read-only in both visual and source modes', async ({ page }) => {
  const { zipSync, strToU8 } = await import('fflate');
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await page
    .locator('input[type="file"][accept=".zip,application/zip"]')
    .first()
    .setInputFiles({
      name: 'readonly.zip',
      mimeType: 'application/zip',
      buffer: Buffer.from(zipSync({ 'Welcome.md': strToU8('# Read only\n\nDo not modify.') })),
    });
  await expect(page.getByTestId('note-view')).toContainText('Do not modify.');
  await expect(page.getByTestId('file-mode-edit')).toBeDisabled();
  await page.getByRole('button', { name: 'Source', exact: true }).last().click();
  await expect(page.locator('.cm-content')).toHaveAttribute('contenteditable', 'false');
});
test('save failures retain edits for retry and successful saves do not echo forever', async ({
  page,
}) => {
  const fixture = await setup(page, false);
  let fail = true;
  await page.route('**/api/vault/file?**', async (route) => {
    if (route.request().method() === 'PUT' && fail)
      return route.fulfill({ status: 503, json: { title: 'Temporary save failure' } });
    return route.fallback();
  });
  await end(page);
  await page.keyboard.type('Keep this failed draft');
  await expect(page.getByTestId('save-state')).toContainText('Save failed');
  await page.getByRole('button', { name: 'Source', exact: true }).last().click();
  await expect(page.getByTestId('visual-editor')).toContainText('Keep this failed draft');
  await expect(page.locator('.cm-content')).toHaveCount(0);
  fail = false;
  await page.getByRole('button', { name: 'Source', exact: true }).last().click();
  await expect(page.locator('.cm-content')).toContainText('Keep this failed draft');
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  await expect.poll(() => fixture.current()).toContain('Keep this failed draft');
  const count = fixture.writes.length;
  // Longer than the 500 ms save debounce: a server acknowledgement must not trigger another PUT.
  await page.waitForTimeout(800);
  expect(fixture.writes).toHaveLength(count);
});
test('property edits flush the active body before writing metadata', async ({ page }) => {
  const fixture = await setup(page, false);
  await end(page);
  await page.keyboard.type('Body saved before metadata');
  const properties = page.getByRole('region', { name: 'Properties', exact: true }).first();
  await properties.getByRole('button', { name: /Properties/ }).click();
  const title = properties
    .locator('label.property')
    .filter({ hasText: 'title' })
    .getByRole('textbox');
  await title.fill('Updated metadata');
  await title.press('Tab');
  await expect.poll(() => fixture.current()).toContain('title: Updated metadata');
  expect(fixture.current()).toContain('Body saved before metadata');
});

test('Capacitor layout keeps touch commands and stacked columns at a wide viewport', async ({
  page,
}) => {
  await page.setViewportSize({ width: 900, height: 1000 });
  await page.goto('/');
  // Exercise the same layout signal as a Capacitor WebView, without claiming a native device test.
  await page.evaluate(() => {
    const bridge = (window as Window & { Capacitor: { isNativePlatform: () => boolean } })
      .Capacitor;
    bridge.isNativePlatform = () => true;
    window.dispatchEvent(new Event('resize'));
  });
  await page.getByTestId('try-welcome').click();
  await page.getByTestId('open-drawer').click();
  await page.locator('[data-testid="tree-item"][data-path="Welcome.md"]').click();
  await page.getByTestId('file-mode-edit').click();
  await expect(page.getByTestId('visual-editor')).toBeVisible();
  await page.getByRole('button', { name: 'Insert block', exact: true }).click();
  const menu = page.getByTestId('slash-menu');
  await expect(menu).toBeVisible();
  await expect(menu).toHaveCSS('bottom', '8px');
  expect((await menu.getByRole('option').first().boundingBox())!.height).toBeGreaterThanOrEqual(48);
  await page.getByRole('textbox', { name: 'Search commands' }).fill('two columns');
  await page.getByRole('option', { name: /^Two columns/ }).click();
  await expect(page.getByTestId('visual-editor').locator('[data-mindspace-column]')).toHaveCount(2);
  expect(
    await page
      .locator('[data-mindspace-columns]')
      .evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').length),
  ).toBe(1);
});
