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
    if (p === '/api/auth/ready') return route.fulfill({ json: { enabled: false, ready: false } });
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
  test(`markdown page is itself interactive with no copy or styles panel ${mobile ? 'phone' : 'desktop'}`, async ({
    page,
  }) => {
    const f = await setup(page, mobile);
    await expect(
      page.getByRole('button', { name: 'Create interactive copy', exact: true }),
    ).toHaveCount(0);
    await expect(page.getByText('Page styles', { exact: true })).toHaveCount(0);
    await expect(page.getByText('Desktop frame', { exact: true })).toHaveCount(0);
    await expect(page.getByText('Phone frame', { exact: true })).toHaveCount(0);
    await expect(
      page.getByRole('button', { name: 'Create page share snapshot', exact: true }),
    ).toHaveCount(0);
    await page.getByTestId('file-mode-edit').click();
    await expect(page.getByTestId('visual-editor')).toBeVisible();
    await page.getByTestId('visual-editor').focus();
    await page.keyboard.press('Control+End');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Direct edit works');
    await expect
      .poll(() => f.files.get('Original.md') ?? '', { timeout: 15000 })
      .toContain('Direct edit works');
    expect(f.files.get('Original.mindpage.json')).toBeUndefined();
  });
}
