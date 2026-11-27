import { test, expect, type Page } from '@playwright/test';
import {
  compositionStarter,
  validateAppComposition,
} from '../src/app/mindspace/lib/app-composition';
async function setup(page: Page, mobile: boolean, viewer = false, installed = true) {
  await page.setViewportSize(mobile ? { width: 360, height: 800 } : { width: 1440, height: 1000 });
  const c = compositionStarter();
  const starter = {
    manifest: { entries: c.files[0].path },
    operations: c.files.map((f) => ({ path: f.path, text: f.text })),
  };
  const db = JSON.parse(starter.operations[0].text);
  db.rows = [
    {
      id: 'one',
      created: '2026-11-26',
      updated: '2026-11-26',
      values: { name: 'Book', category: 'Study', amount: 12 },
    },
    {
      id: 'two',
      created: '2026-11-26',
      updated: '2026-11-26',
      values: { name: 'Ticket', category: 'Travel', amount: 30 },
    },
  ];
  starter.operations[0].text = JSON.stringify(db);
  const files = new Map<string, string>([
      ['Welcome.md', '# Welcome'],
      ...(installed ? starter.operations.map((o) => [o.path, o.text] as [string, string]) : []),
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
    if (p === '/api/auth/status') return route.fulfill({ json: { enabled: false } });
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
    if (p === '/api/apps/composition/prepare') {
      const b = req.postDataJSON();
      if (revisions.get('Mindspace.app.json') !== b.expectedRevision)
        return route.fulfill({
          status: 409,
          json: { title: 'App source changed. Reload before publishing.' },
        });
      try {
        const app = validateAppComposition(b.source, Object.fromEntries(files));
        return route.fulfill({
          json: {
            kind: 'update',
            path: 'Mindspace.app.json',
            text: JSON.stringify(app),
            expectedRevision: b.expectedRevision,
          },
        });
      } catch (e) {
        return route.fulfill({ status: 400, json: { title: (e as Error).message } });
      }
    }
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
  if (installed) await page.getByRole('heading', { name: 'Your personal hub' }).waitFor();
  return {
    files,
    writes,
    starter,
    lose: () => {
      lose = true;
    },
    invalid: () => {
      const app = JSON.parse(files.get('Mindspace.app.json')!);
      app.startScreen = 'missing';
      save('Mindspace.app.json', JSON.stringify(app));
    },
    data: () => {
      const path = starter.manifest.entries;
      const db = JSON.parse(files.get(path)!);
      db.rows.push({
        id: 'three',
        created: '2026-11-26',
        updated: '2026-11-26',
        values: { name: 'Pen', category: 'Study', amount: 8 },
      });
      save(path, JSON.stringify(db));
    },
    remote: () => {
      const path = 'Mindspace.app.json';
      const app = JSON.parse(files.get(path)!);
      app.title = 'Remote hub';
      save(path, JSON.stringify(app));
    },
  };
}
for (const mobile of [false, true]) {
  test(`generic app queries state and navigation ${mobile ? 'phone' : 'desktop'}`, async ({
    page,
  }) => {
    const s = await setup(page, mobile);
    await expect(page.locator('[data-app-node="count"]')).toContainText('2');
    await expect(page.locator('[data-app-node="total"]')).toContainText('42');
    await page.getByRole('button', { name: 'Browse records', exact: true }).click();
    await page.getByLabel('Category (exact match)', { exact: true }).fill('Study');
    await expect(page.locator('[data-app-node="filtered-count"]')).toContainText('1');
    await expect(page.locator('[data-app-node="records-list"]')).toContainText('Book');
    await page.goBack();
    await expect(page.getByRole('heading', { name: 'Your personal hub' })).toBeVisible();
    expect(s.writes).toEqual([]);
    s.data();
    await expect(page.locator('[data-app-node="count"]')).toContainText('3');
    await expect(page.locator('[data-app-node="total"]')).toContainText('50');
  });
  test(`instance JSX override publication and inherited reset ${mobile ? 'phone' : 'desktop'}`, async ({
    page,
  }) => {
    const s = await setup(page, mobile);
    await page.getByRole('button', { name: 'App builder', exact: true }).click();
    await page
      .getByRole('combobox', { name: 'Component instance', exact: true })
      .selectOption('count');
    await page.getByLabel('Instance properties (JSON)').fill('{"label":"My count"}');
    await page
      .getByLabel('Local JSX override', { exact: true })
      .fill('<Card><Heading><Value property="label"/></Heading><Value property="value"/></Card>');
    await expect(page.getByRole('button', { name: 'Publish app', exact: true })).toBeDisabled();
    await page.getByRole('button', { name: 'Apply instance overrides', exact: true }).click();
    await expect(page.locator('[data-app-node="count"]')).toContainText('My count');
    await expect(page.locator('[data-app-node="total"]')).toContainText('Total amount');
    expect(s.writes).toHaveLength(0);
    await page.getByRole('button', { name: 'Publish app', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Publish app', exact: true })).toBeDisabled();
    const app = JSON.parse(s.files.get('Mindspace.app.json')!);
    expect(app.variants['summary-card'].props).toEqual({ unit: 'records' });
    await page.getByRole('button', { name: 'Reset properties and JSX', exact: true }).click();
    await expect(page.locator('[data-app-node="count"]')).toContainText('Total');
    await page.getByRole('button', { name: 'Publish app', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Publish app', exact: true })).toBeDisabled();
    await page
      .getByRole('combobox', { name: 'Component instance', exact: true })
      .scrollIntoViewIfNeeded();
    await page.screenshot({
      path: `../../docs/screenshots/app-composition-builder-${mobile ? 'mobile' : 'desktop'}.png`,
    });
    await page.getByRole('button', { name: 'Preview app', exact: true }).click();
    await page.screenshot({
      path: `../../docs/screenshots/app-composition-preview-${mobile ? 'mobile' : 'desktop'}.png`,
    });
    expect(s.writes.every((path) => path === 'Mindspace.app.json')).toBe(true);
  });
  test(`variant source editing validates before publish ${mobile ? 'phone' : 'desktop'}`, async ({
    page,
  }) => {
    const s = await setup(page, mobile);
    await page.getByRole('button', { name: 'App builder', exact: true }).click();
    await page.getByText('App source and variants', { exact: true }).click();
    const source = page.getByRole('textbox', { name: 'App composition JSON', exact: true });
    const app = JSON.parse(await source.inputValue());
    app.variants['summary-card'].props.unit = 'items';
    await source.fill(JSON.stringify(app));
    await page.getByRole('button', { name: 'Validate and preview source', exact: true }).click();
    await expect(page.locator('[data-app-node="count"]')).toContainText('items');
    await page.getByRole('button', { name: 'Publish app', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Publish app', exact: true })).toBeDisabled();
    app.variants.loop = { base: 'loop' };
    await source.fill(JSON.stringify(app));
    await page.getByRole('button', { name: 'Validate and preview source', exact: true }).click();
    await expect(page.getByRole('alert').first()).toContainText('cycle');
    await expect(page.getByRole('button', { name: 'Publish app', exact: true })).toBeDisabled();
    expect(s.writes).toHaveLength(1);
  });
  test(`publication retry and stale source recovery ${mobile ? 'phone' : 'desktop'}`, async ({
    page,
  }) => {
    const s = await setup(page, mobile);
    await page.getByRole('button', { name: 'App builder', exact: true }).click();
    await page
      .getByRole('combobox', { name: 'Component instance', exact: true })
      .selectOption('count');
    await page.getByLabel('Instance properties (JSON)').fill('{"label":"Retained"}');
    await page.getByRole('button', { name: 'Apply instance overrides', exact: true }).click();
    s.lose();
    await page.getByRole('button', { name: 'Publish app', exact: true }).click();
    await page.getByRole('button', { name: 'Retry publication', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Retry publication', exact: true })).toHaveCount(
      0,
    );
    await expect(page.getByRole('button', { name: 'Publish app', exact: true })).toBeDisabled();
    expect(s.writes.filter((p) => p === 'Mindspace.app.json')).toHaveLength(1);
    await page.getByLabel('Instance properties (JSON)').fill('{"label":"Keep my draft"}');
    await page.getByRole('button', { name: 'Apply instance overrides', exact: true }).click();
    s.remote();
    await page.waitForTimeout(5500);
    await expect(page.getByText('App source changed remotely.', { exact: false })).toBeVisible();
    await page.getByRole('button', { name: 'Publish app', exact: true }).click();
    await expect(page.getByRole('alert').first()).toContainText('App source changed');
    await expect(page.getByLabel('Instance properties (JSON)')).toHaveValue(
      '{"label":"Keep my draft"}',
    );
    await page.getByRole('button', { name: 'Discard draft', exact: true }).click();
    await expect(page.getByRole('banner')).toContainText('Remote hub');
  });
  test(`malformed app recovery respects concurrent source ${mobile ? 'phone' : 'desktop'}`, async ({
    page,
  }) => {
    const s = await setup(page, mobile);
    s.invalid();
    const source = page.getByRole('textbox', { name: 'Recover app source', exact: true });
    await expect(source).toBeVisible();
    const app = JSON.parse(s.starter.operations.find((o) => o.path === 'Mindspace.app.json')!.text);
    app.title = 'Recovered hub';
    const repaired = JSON.stringify(app);
    await source.fill(repaired);
    s.remote();
    await expect(page.getByRole('alert')).toContainText('changed remotely');
    await page.getByRole('button', { name: 'Validate and publish recovery', exact: true }).click();
    await expect(source).toHaveValue(repaired);
    expect(JSON.parse(s.files.get('Mindspace.app.json')!).title).toBe('Remote hub');
    await page.getByRole('button', { name: 'Discard recovery draft', exact: true }).click();
    await expect(source).toHaveValue(s.files.get('Mindspace.app.json')!);
    await source.fill(repaired);
    await expect(source).toHaveValue(repaired);
    await page.getByRole('button', { name: 'Validate and publish recovery', exact: true }).click();
    await expect(page.getByRole('banner')).toContainText('Recovered hub');
  });
  test(`generic app viewer can inspect without publishing ${mobile ? 'phone' : 'desktop'}`, async ({
    page,
  }) => {
    const s = await setup(page, mobile, true);
    await page.getByRole('button', { name: 'App builder', exact: true }).click();
    await page
      .getByRole('combobox', { name: 'Component instance', exact: true })
      .selectOption('count');
    await expect(page.getByLabel('Instance properties (JSON)')).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Publish app', exact: true })).toBeDisabled();
    expect(s.writes).toHaveLength(0);
  });
  test(`generic app installs an empty independent composition ${mobile ? 'phone' : 'desktop'}`, async ({
    page,
  }) => {
    const s = await setup(page, mobile, false, false);
    if (mobile) {
      await page.getByTestId('nav-new').click();
    }
    await page.getByRole('button', { name: 'Create composable app', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Your personal hub' })).toBeVisible();
    expect(JSON.parse(s.files.get('Mindspace.app.json')!).version).toBe(2);
    expect(JSON.parse(s.files.get('App/Records.database.json')!).rows).toEqual([]);
  });
}
