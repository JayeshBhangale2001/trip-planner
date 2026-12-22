import { test, expect, type Page } from '@playwright/test';
import { appStarter, APP_PATH } from '../src/app/mindspace/lib/diary-app';
import { DIARY_PAGE_PATH, appPageSource } from '../src/app/mindspace/lib/app-pages';
async function setup(page: Page, mobile: boolean, viewer = false, installed = true) {
  await page.setViewportSize(mobile ? { width: 360, height: 800 } : { width: 1440, height: 1000 });
  const starter = appStarter(),
    files = new Map<string, string>([
      ['Welcome.md', '# Welcome'],
      ...(installed ? starter.operations.map((o) => [o.path, o.text] as [string, string]) : []),
      ...(installed ? ([[DIARY_PAGE_PATH, appPageSource('diary')]] as [string, string][]) : []),
    ]),
    revisions = new Map([...files.keys()].map((p) => [p, 1]));
  let cursor = 1,
    pending: object[] = [],
    lose = false;
  const receipts = new Map<
      string,
      { input: string; before: Map<string, string | undefined>; after: Map<string, number> }
    >(),
    writes: string[] = [];
  const info = (path: string) => ({
    path,
    text: files.get(path),
    revision: revisions.get(path) ?? 1,
    kind: 'file',
    size: files.get(path)?.length ?? 0,
  });
  const save = (path: string, text: string) => {
    files.set(path, text);
    revisions.set(path, (revisions.get(path) ?? 0) + 1);
    cursor++;
    pending.push(info(path));
    writes.push(path);
  };
  await page.route('**/api/**', async (route) => {
    const req = route.request(),
      u = new URL(req.url()),
      p = u.pathname,
      v = { id: 'test', name: 'Mindspace', revision: cursor, role: viewer ? 'viewer' : 'owner' };
    if (p === '/api/auth/ready') return route.fulfill({ json: { enabled: false, ready: false } });
    if (p === '/api/session') return route.fulfill({ json: { name: 'Test', isAdmin: true } });
    if (p === '/api/vaults') return route.fulfill({ json: [{ ...v, files: files.size }] });
    if (p === '/api/vault/snapshot')
      return route.fulfill({ json: { ...v, files: [...files.keys()].map(info) } });
    if (p === '/api/vault/changes') {
      const delta = pending;
      pending = [];
      return route.fulfill({ json: { revision: cursor, reset: false, files: delta } });
    }
    if (p === '/api/vault/file' && req.method() === 'GET')
      return route.fulfill({
        body: files.get(u.searchParams.get('path')!) ?? '',
        headers: {
          'Content-Type': 'application/json',
          'X-Revision': String(revisions.get(u.searchParams.get('path')!) ?? 1),
        },
      });
    if (p === '/api/vault/commands/undo') {
      const key = u.searchParams.get('key')!,
        r = receipts.get(key)!;
      if ([...r.after].some(([path, rev]) => revisions.get(path) !== rev))
        return route.fulfill({ status: 409, json: { title: 'A newer edit prevents undo.' } });
      for (const [path, text] of r.before) if (text !== undefined) save(path, text);
      return route.fulfill({ json: { key: 'undo-' + key } });
    }
    if (p === '/api/vault/commands' && req.method() === 'POST') {
      const b = req.postDataJSON();
      if (viewer) return route.fulfill({ status: 403, json: { title: 'Read-only' } });
      const old = receipts.get(b.key);
      if (old) {
        if (old.input !== JSON.stringify(b.operations))
          return route.fulfill({ status: 400, json: { title: 'Different request' } });
        return route.fulfill({ json: { key: b.key, replayed: true } });
      }
      for (const op of b.operations) {
        if (
          op.kind === 'create' ? files.has(op.path) : revisions.get(op.path) !== op.expectedRevision
        )
          return route.fulfill({
            status: 409,
            json: { title: 'Database changed. Refresh before saving.' },
          });
      }
      const before = new Map<string, string | undefined>();
      for (const op of b.operations) {
        before.set(op.path, files.get(op.path));
        save(op.path, op.text);
      }
      receipts.set(b.key, {
        input: JSON.stringify(b.operations),
        before,
        after: new Map(b.operations.map((o: { path: string }) => [o.path, revisions.get(o.path)!])),
      });
      if (lose) {
        lose = false;
        return route.fulfill({ status: 503, json: { title: 'Response interrupted' } });
      }
      return route.fulfill({ json: { key: b.key, replayed: false } });
    }
    return route.fulfill({ json: {} });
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
  if (installed) {
    // N6: reach the diary through its app page (sidebar / Home Apps entry).
    await page.getByRole('button', { name: 'My fitness' }).first().click();
    await page.getByRole('heading', { name: 'A little progress, every day.' }).waitFor();
  }
  else if (!mobile) {
    await page.waitForURL(/\/v\//);
    await page.getByTestId('workspace-nav').waitFor();
  }
  if (installed)
    await page
      .locator('input[type=date]')
      .first()
      .fill('2026-11-26')
      .catch(() => {});
  return {
    files,
    writes,
    starter,
    lose: () => {
      lose = true;
    },
    remote: () => {
      const path = starter.manifest.entries;
      save(path, files.get(path)!);
    },
  };
}
async function fillFood(page: Page, quantity = '1.5') {
  await page.getByLabel('Food name', { exact: true }).fill('Oats');
  await page.getByLabel('Serving description').fill('40 g');
  await page.getByLabel('Number of servings').fill(quantity);
  await page.getByLabel('Calories per serving (kcal)', { exact: true }).fill('150');
  await page.getByLabel('Protein (g)', { exact: true }).fill('5');
  await page.getByLabel('Carbohydrates (g)', { exact: true }).fill('27');
  await page.getByLabel('Fat (g)', { exact: true }).fill('3');
}
for (const mobile of [false, true]) {
  test(`diary logs edits removes and undoes ${mobile ? 'phone' : 'desktop'}`, async ({ page }) => {
    const s = await setup(page, mobile);
    await page.getByRole('button', { name: '+ Log food', exact: true }).click();
    await fillFood(page);
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Edit Oats', exact: true })).toContainText('225');
    expect(JSON.parse(s.files.get(s.starter.manifest.entries)!).rows).toHaveLength(1);
    await page.getByRole('button', { name: 'Edit Oats', exact: true }).click();
    await page.getByLabel('Number of servings').fill('2');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Edit Oats', exact: true })).toContainText('300');
    await page
      .getByRole('heading', { name: 'A little progress, every day.' })
      .scrollIntoViewIfNeeded();
    await page.screenshot({
      path: `../../docs/screenshots/fitness-today-${mobile ? 'mobile' : 'desktop'}.png`,
    });
    await page
      .getByRole('navigation', { name: 'Fitness navigation' })
      .getByRole('button', { name: 'Diary', exact: true })
      .click();
    await expect(page.getByRole('heading', { name: 'Your food diary' })).toBeVisible();
    await page.screenshot({
      path: `../../docs/screenshots/fitness-diary-${mobile ? 'mobile' : 'desktop'}.png`,
    });
    await page.getByRole('button', { name: 'Delete Oats', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Edit Oats', exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: 'Undo last change' }).click();
    await expect(page.getByRole('button', { name: 'Edit Oats', exact: true })).toBeVisible();
  });
  test(`diary recovers lost responses after reload without duplicate ${mobile ? 'phone' : 'desktop'}`, async ({
    page,
  }) => {
    const s = await setup(page, mobile);
    s.lose();
    await page.getByRole('button', { name: '+ Log food', exact: true }).click();
    await fillFood(page);
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Retry pending save' })).toBeVisible();
    await page.reload();
    await page.getByRole('button', { name: 'Retry pending save' }).click();
    await expect(page.getByRole('button', { name: 'Retry pending save' })).toHaveCount(0);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(JSON.parse(s.files.get(s.starter.manifest.entries)!).rows).toHaveLength(1);
    expect(s.writes.filter((p) => p === s.starter.manifest.entries)).toHaveLength(1);
  });
  test(`diary dated targets navigation builder and permissions ${mobile ? 'phone' : 'desktop'}`, async ({
    page,
  }) => {
    const s = await setup(page, mobile);
    await page.getByRole('button', { name: 'Set targets', exact: true }).click();
    await page.getByLabel('Calories target (kcal)').fill('2100');
    await page.getByLabel('Protein (g)', { exact: true }).fill('120');
    await page.getByLabel('Carbohydrates (g)', { exact: true }).fill('250');
    await page.getByLabel('Fat (g)', { exact: true }).fill('65');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Edit targets' })).toBeVisible();
    await page.getByRole('button', { name: 'Previous day', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Set targets' })).toBeVisible();
    await page.goBack();
    await expect(page.getByRole('button', { name: 'Edit targets' })).toBeVisible();
    await page.getByRole('button', { name: 'Open builder', exact: true }).click();
    await expect(page).toHaveURL(/builder=1/);
    await expect(
      page.getByRole('heading', { name: 'A little progress, every day.' }),
    ).toBeVisible();
    expect(JSON.parse(s.files.get(s.starter.manifest.goals)!).rows).toHaveLength(1);
  });
  test(`diary stale form retains inputs ${mobile ? 'phone' : 'desktop'}`, async ({ page }) => {
    const s = await setup(page, mobile);
    await page.getByRole('button', { name: '+ Log food', exact: true }).click();
    await fillFood(page);
    s.remote();
    await page.waitForTimeout(5500);
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByRole('alert')).toContainText('changed while the form was open');
    await expect(page.getByLabel('Food name', { exact: true })).toHaveValue('Oats');
    expect(JSON.parse(s.files.get(s.starter.manifest.entries)!).rows).toHaveLength(0);
  });
  test(`diary viewer cannot write ${mobile ? 'phone' : 'desktop'}`, async ({ page }) => {
    const s = await setup(page, mobile, true);
    await expect(page.getByRole('button', { name: '+ Log food', exact: true })).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Set targets' })).toBeDisabled();
    expect(s.writes).toHaveLength(0);
  });
  test(`diary installs empty app atomically ${mobile ? 'phone' : 'desktop'}`, async ({ page }) => {
    const s = await setup(page, mobile, false, false);
    if (mobile) {
      await page.getByTestId('nav-new').click();
      await page.getByRole('button', { name: 'Create fitness diary app', exact: true }).click();
    } else {
      await page.keyboard.press('Control+p');
      await page.getByRole('button', { name: 'App: Create a fitness diary (Today and Diary)', exact: true }).click();
    }
    await expect(
      page.getByRole('heading', { name: 'A little progress, every day.' }),
    ).toBeVisible();
    expect(s.files.has(APP_PATH)).toBe(true);
    expect(s.files.has(DIARY_PAGE_PATH)).toBe(true);
    expect(JSON.parse(s.files.get(s.starter.manifest.entries)!).rows).toEqual([]);
  });
}
