import { readFileSync } from 'node:fs';
import { unzipSync, strFromU8 } from 'fflate';
import { test, expect, type Page } from '@playwright/test';
import { promoteMarkdown } from '../src/app/mindspace/lib/markdown-promotion';
const source =
  '---\nBudget: 300\n---\n# भारत travel\n\n**Stay curious** and [nearby](Nearby.md).\n\n| Place | Notes |\n| --- | --- |\n| [[Nearby\\|Nearby place]] | Good base |\n\n- [x] Booked\n- [ ] Pack\n\n> [!NOTE]- Local tips\n> Take your time.\n\n```mermaid\ngraph LR\n  A --> B\n```\n\n<script>window.promotedUnsafe=true</script>';
async function setup(page: Page, mobile: boolean) {
  await page.setViewportSize(mobile ? { width: 360, height: 800 } : { width: 1440, height: 1000 });
  const files = new Map([
    ['Original.md', source],
    ['Nearby.md', '# Nearby'],
  ]);
  let revision = 1,
    sourceRevision = 1,
    pending: unknown[] = [];
  const writes: string[] = [];
  let loseResponse = false;
  let reset = false,
    snapshots = 0,
    identity = 'test',
    role = 'owner';
  await page.route('**/api/**', (route) => {
    const req = route.request(),
      u = new URL(req.url()),
      p = u.pathname,
      v = { id: identity, name: 'Mindspace', displayName: 'Mindspace', revision, role };
    if (p === '/api/auth/status') return route.fulfill({ json: { enabled: false } });
    if (p === '/api/session') return route.fulfill({ json: { name: 'Test', isAdmin: true } });
    if (p === '/api/vaults') return route.fulfill({ json: [{ ...v, files: files.size }] });
    if (p === '/api/vault/snapshot') {
      snapshots++;
      return route.fulfill({
        json: {
          ...v,
          files: [...files].map(([path, text]) => ({
            path,
            text,
            kind: 'file',
            revision,
            size: text.length,
          })),
        },
      });
    }
    if (p === '/api/vault/changes') {
      if (reset) {
        reset = false;
        return route.fulfill({ json: { revision, reset: true, files: [] } });
      }
      const delta = pending;
      pending = [];
      return route.fulfill({ json: { revision, reset: false, files: delta } });
    }
    if (p === '/api/documents/promotion/preview') {
      const result = promoteMarkdown(
        files.get('Original.md')!,
        'Original.md',
        'preview',
        Array.from(files.keys()),
        sourceRevision,
      );
      return route.fulfill({
        json: {
          ...result,
          sourcePath: 'Original.md',
          sourceRevision,
          destination: 'Original.mindpage.json',
        },
      });
    }
    if (p === '/api/documents/promote') {
      const input = req.postDataJSON();
      if (input.expectedSourceRevision !== sourceRevision)
        return route.fulfill({ status: 409, json: { title: 'Source changed; refresh preview.' } });
      if (files.has(input.destination))
        return route.fulfill({
          status: 400,
          json: { title: 'Destination already exists. Choose a new path.' },
        });
      const result = promoteMarkdown(
          files.get('Original.md')!,
          'Original.md',
          input.identity,
          Array.from(files.keys()),
          sourceRevision,
        ),
        text = JSON.stringify(result.document);
      files.set(input.destination, text);
      writes.push(input.destination);
      revision++;
      pending = [{ path: input.destination, text, kind: 'file', revision, size: text.length }];
      if (loseResponse) {
        loseResponse = false;
        return route.fulfill({
          status: 503,
          json: { title: 'Response interrupted. Check destination before retrying.' },
        });
      }
      return route.fulfill({ json: { path: input.destination, revision } });
    }
    if (p === '/api/vault/file' && req.method() === 'GET') {
      const path = u.searchParams.get('path')!;
      return route.fulfill({
        body: files.get(path) ?? '',
        headers: { 'X-Revision': String(revision), 'Content-Type': 'application/json' },
      });
    }
    if (p === '/api/vault/file' && req.method() === 'PUT') {
      const path = u.searchParams.get('path')!,
        text = req.postData()!;
      files.set(path, text);
      writes.push(path);
      revision++;
      return route.fulfill({ json: { path, revision } });
    }
    return route.fulfill({ json: {} });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Use a server token', exact: true }).click();
  if (mobile) {
    await page.getByTestId('server-url').fill('http://127.0.0.1:4321');
    await page.getByTestId('access-token').fill('test');
    await page.getByTestId('save-setup').click();
    await page.getByTestId('open-drawer').click();
  } else {
    await page.getByPlaceholder('Server token').fill('test');
    await page.getByRole('button', { name: 'Open server vault', exact: true }).click();
  }
  await page
    .locator(
      `${mobile ? '[data-testid="tree-item"]' : 'app-explorer [data-path]'}[data-path="Original.md"]`,
    )
    .click();
  return {
    files,
    writes,
    snapshots: () => snapshots,
    resetSnapshot: (nextId = 'test', nextRole = 'owner') => {
      identity = nextId;
      role = nextRole;
      reset = true;
    },
    loseNextResponse: () => {
      loseResponse = true;
    },
    changeSource: () => {
      sourceRevision++;
      files.set('Original.md', source + '\nNew source content');
    },
  };
}
for (const mobile of [false, true]) {
  test(`explicit promotion preserves source and renders native tables ${mobile ? 'phone' : 'desktop'}`, async ({
    page,
  }) => {
    const f = await setup(page, mobile);
    await page.getByRole('button', { name: 'Create interactive copy', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Create an interactive copy' });
    await expect(dialog).toContainText('Mermaid diagram promoted');
    await expect(dialog.getByRole('region', { name: 'Source and result' })).toContainText(
      'diagram',
    );
    expect(f.writes).toEqual([]);
    await page.screenshot({
      path: `../../docs/screenshots/markdown-promotion-preview-${mobile ? 'mobile' : 'desktop'}.png`,
    });
    await dialog.getByRole('button', { name: 'Create copy', exact: true }).click();
    await expect(page.getByTestId('connected-document')).toBeVisible();
    await expect(page.locator('[data-diagram="mermaid"] svg')).toBeVisible();
    await expect(page.locator('.block-rich-text table')).toContainText('Nearby place');
    await expect(page.locator('.block-task .block-rich-text')).toHaveText(['Booked', 'Pack']);
    const toggle = page.locator('details.block-toggle');
    await expect(toggle).not.toHaveAttribute('open');
    await toggle.locator('summary').click();
    await expect(toggle).toContainText('Take your time.');
    await expect(toggle.getByText('Take your time.', { exact: true })).toBeVisible();
    expect(f.files.get('Original.md')).toBe(source);
    expect(f.writes).toEqual(['Original.mindpage.json']);
    expect(
      await page.evaluate(() => (window as unknown as { promotedUnsafe?: boolean }).promotedUnsafe),
    ).toBeUndefined();
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download original Markdown', exact: true }).click();
    const original = await download;
    expect(original.suggestedFilename()).toBe('Original.md');
    expect(readFileSync((await original.path())!, 'utf8')).toBe(source);
    const portableDownload = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Export portable bundle', exact: true }).click();
    const portable = await portableDownload,
      zip = unzipSync(readFileSync((await portable.path())!));
    expect(strFromU8(zip['page.md']!)).toContain('**Stay curious**');
    expect(strFromU8(zip['page.html']!)).toContain('<table>');
    expect(strFromU8(zip['page.html']!)).not.toContain('<script>');
    expect(JSON.parse(strFromU8(zip['page.mindpage.json']!)).provenance.source).toBe(source);
    expect(JSON.parse(strFromU8(zip['manifest.json']!)).nativeFile).toBe('page.mindpage.json');
    await page.screenshot({
      path: `../../docs/screenshots/markdown-promotion-${mobile ? 'mobile' : 'desktop'}.png`,
    });
  });
  test(`stale sources and collisions keep a reviewable preview ${mobile ? 'phone' : 'desktop'}`, async ({
    page,
  }) => {
    const f = await setup(page, mobile);
    await page.getByRole('button', { name: 'Create interactive copy', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Create an interactive copy' });
    await expect(
      dialog.getByRole('button', { name: 'Create copy', exact: true }),
    ).toBeEnabled();
    f.changeSource();
    await dialog.getByRole('button', { name: 'Create copy', exact: true }).click();
    await expect(dialog.getByRole('alert')).toContainText('Source changed');
    expect(f.writes).toEqual([]);
    await dialog.getByRole('button', { name: 'Refresh preview', exact: true }).click();
    f.files.set('Original.mindpage.json', 'Existing data');
    await dialog.getByRole('button', { name: 'Create copy', exact: true }).click();
    await expect(dialog.getByRole('alert')).toContainText('already exists');
    expect(f.files.get('Original.mindpage.json')).toBe('Existing data');
    await dialog.getByRole('textbox', { name: 'New page file' }).fill('Copy.mindpage.json');
    await dialog.getByRole('button', { name: 'Create copy', exact: true }).click();
    await expect(page.getByTestId('connected-document')).toContainText('New source content');
    expect(f.files.get('Original.mindpage.json')).toBe('Existing data');
  });
  test(`interrupted responses recover the created copy without rewriting ${mobile ? 'phone' : 'desktop'}`, async ({
    page,
  }) => {
    const f = await setup(page, mobile);
    await page.getByRole('button', { name: 'Create interactive copy', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Create an interactive copy' });
    await expect(
      dialog.getByRole('button', { name: 'Create copy', exact: true }),
    ).toBeEnabled();
    f.loseNextResponse();
    await dialog.getByRole('button', { name: 'Create copy', exact: true }).click();
    await expect(dialog.getByRole('alert')).toContainText('Response interrupted');
    expect(f.writes).toEqual(['Original.mindpage.json']);
    const created = f.files.get('Original.mindpage.json');
    await dialog.getByRole('button', { name: 'Check destination', exact: true }).click();
    await dialog.getByRole('button', { name: 'Open recovered page', exact: true }).click();
    await expect(page.getByTestId('connected-document')).toBeVisible();
    expect(f.writes).toEqual(['Original.mindpage.json']);
    expect(f.files.get('Original.mindpage.json')).toBe(created);
    expect(f.files.get('Original.md')).toBe(source);
  });
  test(`native export bridge receives ZIP/recovery bytes and reports failures ${mobile ? 'phone' : 'desktop'}`, async ({
    page,
  }) => {
    await page.addInitScript(() => {
      const w = window as unknown as {
        Capacitor: unknown;
        nativeExports: unknown[];
        nativeExportFail?: boolean;
      };
      w.nativeExports = [];
      w.Capacitor = {
        PluginHeaders: [{ name: 'PageTools', methods: [{ name: 'exportFile', rtype: 'promise' }] }],
        nativePromise: async (plugin: string, method: string, options: unknown) => {
          if (w.nativeExportFail) throw Error('Native export unavailable');
          w.nativeExports.push({ plugin, method, options });
          return {};
        },
      };
    });
    const f = await setup(page, mobile);
    await page.getByRole('button', { name: 'Create interactive copy', exact: true }).click();
    await page
      .getByRole('dialog', { name: 'Create an interactive copy' })
      .getByRole('button', { name: 'Create copy', exact: true })
      .click();
    await expect(page.getByTestId('connected-document')).toBeVisible();
    await page.evaluate(() => {
      (
        window as unknown as { Capacitor: { isNativePlatform: () => boolean } }
      ).Capacitor.isNativePlatform = () => true;
    });
    await page.getByRole('button', { name: 'Export portable bundle', exact: true }).click();
    await expect
      .poll(() =>
        page.evaluate(
          () => (window as unknown as { nativeExports: unknown[] }).nativeExports.length,
        ),
      )
      .toBe(1);
    const exports = await page.evaluate(
      () =>
        (
          window as unknown as {
            nativeExports: {
              plugin: string;
              method: string;
              options: { base64: string; mimeType: string; name: string };
            }[];
          }
        ).nativeExports,
    );
    expect(exports[0]).toMatchObject({
      plugin: 'PageTools',
      method: 'exportFile',
      options: { mimeType: 'application/zip' },
    });
    const zip = unzipSync(Buffer.from(exports[0]!.options.base64, 'base64'));
    expect(JSON.parse(strFromU8(zip['page.mindpage.json']!)).provenance.source).toBe(source);
    await page.getByRole('button', { name: 'Download original Markdown', exact: true }).click();
    await expect
      .poll(() =>
        page.evaluate(
          () => (window as unknown as { nativeExports: unknown[] }).nativeExports.length,
        ),
      )
      .toBe(2);
    const recovery = await page.evaluate(
      () =>
        (
          window as unknown as {
            nativeExports: { options: { base64: string; mimeType: string } }[];
          }
        ).nativeExports[1]!.options,
    );
    expect(recovery.mimeType).toBe('text/markdown');
    expect(Buffer.from(recovery.base64, 'base64').toString('utf8')).toBe(source);
    await page.evaluate(() => {
      (window as unknown as { nativeExportFail: boolean }).nativeExportFail = true;
    });
    await page.getByRole('button', { name: 'Export Markdown', exact: true }).click();
    await expect(page.getByTestId('connected-document').getByRole('alert')).toContainText(
      'Native export unavailable',
    );
    expect(f.writes).toEqual(['Original.mindpage.json']);
  });
  test(`background refresh keeps an open copy preview usable ${mobile ? 'phone' : 'desktop'}`, async ({
    page,
  }) => {
    const f = await setup(page, mobile);
    await page.getByRole('button', { name: 'Create interactive copy', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Create an interactive copy' });
    await expect(dialog.getByRole('button', { name: 'Create copy', exact: true })).toBeEnabled();
    f.resetSnapshot();
    await expect.poll(() => f.snapshots()).toBe(2);
    await dialog.getByRole('button', { name: 'Create copy', exact: true }).click();
    await expect(page.getByTestId('connected-document')).toBeVisible({ timeout: 5000 });
    expect(f.writes).toEqual(['Original.mindpage.json']);
    expect(f.files.get('Original.md')).toBe(source);
  });

  test(`a different vault identity still blocks an old preview ${mobile ? 'phone' : 'desktop'}`, async ({
    page,
  }) => {
    const f = await setup(page, mobile);
    await page.getByRole('button', { name: 'Create interactive copy', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Create an interactive copy' });
    await expect(dialog.getByRole('button', { name: 'Create copy', exact: true })).toBeEnabled();
    f.resetSnapshot('other-vault');
    await expect.poll(() => f.snapshots()).toBe(2);
    await dialog.getByRole('button', { name: 'Create copy', exact: true }).click();
    await expect(dialog.getByRole('alert')).toContainText('open vault changed');
    expect(f.writes).toEqual([]);
  });
  test(`read-only permission changes cannot create a copy ${mobile ? 'phone' : 'desktop'}`, async ({
    page,
  }) => {
    const f = await setup(page, mobile);
    await page.getByRole('button', { name: 'Create interactive copy', exact: true }).click();
    await expect(page.getByRole('dialog', { name: 'Create an interactive copy' })).toBeVisible();
    f.resetSnapshot('test', 'viewer');
    await expect.poll(() => f.snapshots()).toBe(2);
    await expect(
      page.getByRole('button', { name: 'Create interactive copy', exact: true }),
    ).toHaveCount(0);
    expect(f.writes).toEqual([]);
  });
}
