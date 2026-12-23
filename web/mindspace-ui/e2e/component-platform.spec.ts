import { test, expect, type Page } from '@playwright/test';
import {
  componentRegistry,
  createLibraryComponent,
  newComponentInstance,
  parseComponentFile,
  publishLibraryComponent,
  resolveComponentInstance,
} from '../src/app/mindspace/lib/component-library';
import {
  newDocument,
  parseDocument,
  runDocumentAction,
  serializeDocument,
} from '../src/app/mindspace/lib/connected-document';
import {
  newDatabase,
  newRow,
  serializeDatabase,
} from '../src/app/mindspace/lib/database';

async function setup(page: Page, mobile: boolean, viewer = false, richCell = false) {
  await page.setViewportSize(mobile ? { width: 360, height: 800 } : { width: 1440, height: 1000 });
  const definition = createLibraryComponent('counter', 'Counter card', 'action');
  const counter = newDocument('Counter');
  counter.id = 'counter-page';
  counter.properties = { Count: 2 };
  counter.actions = [
    {
      id: 'increment',
      label: 'Add one',
      operations: [{ kind: 'set-property', property: 'Count', expression: 'prop("Count") + 1' }],
    },
  ];
  const instance = newComponentInstance('instance', 'counter');
  instance.context = 'Counter.mindpage.json';
  instance.bindings = { Value: 'Count' };
  const host = newDocument('Native host');
  host.blocks = [
    { id: 'widget', type: 'component', instancePath: 'Counter.component-instance.json' },
  ];
  const board = JSON.stringify({
    nodes: [
      {
        id: 'widget',
        type: 'file',
        file: 'Counter.component-instance.json',
        x: 0,
        y: 0,
        width: 300,
        height: 320,
      },
    ],
    edges: [],
  });
  const files = new Map([
    ['Welcome.md', '# Welcome'],
    ['Card.component.json', JSON.stringify(definition)],
    ['Counter.mindpage.json', serializeDocument(counter)],
    ['Counter.component-instance.json', JSON.stringify(instance)],
    ['Host.mindpage.json', serializeDocument(host)],
    ['Overview.md', '# Progress\n\n![[Counter.component-instance.json]]'],
    ['Board.canvas', board],
  ]);
  if (richCell) {
    definition.presentation = {
      sizing: 'compact',
      minHeight: 96,
      focusable: true,
      accessibleLabel: 'Rich cell counter',
    };
    files.set('Card.component.json', JSON.stringify(definition));
    instance.context = 'Record pages/row-one-notes.mindpage.json';
    files.set('Counter.component-instance.json', JSON.stringify(instance));
    const recordPage = newDocument('Alpha notes');
    recordPage.properties = { Count: 5 };
    recordPage.blocks = [
      { id: 'widget', type: 'component', instancePath: 'Counter.component-instance.json' },
    ];
    const richDatabase = newDatabase('Rich cells');
    richDatabase.properties.push({ id: 'notes', name: 'Notes', type: 'document' });
    const richRow = newRow(richDatabase);
    richRow.values[richDatabase.properties[0]!.id] = 'Alpha';
    richRow.values['notes'] = 'Record pages/row-one-notes.mindpage.json';
    richDatabase.rows.push(richRow);
    files.set(
      'Record pages/row-one-notes.mindpage.json',
      serializeDocument(recordPage),
    );
    files.set('Rich.database.json', serializeDatabase(richDatabase));
  }
  const revisions = new Map([...files.keys()].map((p) => [p, 1]));
  let cursor = 1,
    pending: object[] = [],
    failPublish = false,
    loseAction = false;
  const writes: string[] = [];
  const info = (path: string) => ({
    path,
    text: files.get(path),
    revision: revisions.get(path) ?? 1,
    kind: 'file',
    size: files.get(path)?.length ?? 0,
  });
  function save(path: string, text: string) {
    files.set(path, text);
    revisions.set(path, (revisions.get(path) ?? 0) + 1);
    cursor++;
    pending.push(info(path));
    writes.push(path);
    return { path, source: text, revision: revisions.get(path) };
  }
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
    if (p === '/api/components/write') {
      if (viewer) return route.fulfill({ status: 403, json: { title: 'Read-only vault' } });
      const b = req.postDataJSON();
      if (failPublish) {
        failPublish = false;
        return route.fulfill({
          status: 503,
          json: { title: 'Publish unavailable. Your draft is retained.' },
        });
      }
      if (
        files.has(b.path) &&
        (b.expectedRevision === undefined || b.expectedRevision !== revisions.get(b.path))
      )
        return route.fulfill({
          status: 409,
          json: { title: 'Component changed. Reload before publishing.' },
        });
      try {
        let file = parseComponentFile(b.source);
        if (files.has(b.path) && file.kind === 'mindspace-component')
          file = publishLibraryComponent(
            parseComponentFile(files.get(b.path)!) as typeof file,
            file,
          );
        if (file.kind === 'mindspace-component-instance' && !file.disabled) {
          const d = componentRegistry(Object.fromEntries(files)).definitions[file.definition]!
            .definition;
          const context = file.context ? parseDocument(files.get(file.context)!).properties : {};
          resolveComponentInstance(d, file, context);
        }
        return route.fulfill({ json: save(b.path, JSON.stringify(file)) });
      } catch (e) {
        return route.fulfill({ status: 400, json: { title: (e as Error).message } });
      }
    }
    if (p === '/api/components/action') {
      const b = req.postDataJSON(),
        source = files.get(b.path)!,
        d = parseDocument(source);
      if (d.receipts?.includes(b.idempotencyKey))
        return route.fulfill({
          json: { path: b.path, revision: revisions.get(b.path), replayed: true },
        });
      if (viewer || b.expectedRevision !== revisions.get(b.path))
        return route.fulfill({ status: 409, json: { title: 'Context page changed' } });
      const next = runDocumentAction(
        d,
        b.actionId,
        source,
        JSON.parse(b.inputsJson),
        b.idempotencyKey,
        '2026-11-26T10:00:00Z',
      );
      const result = save(b.path, next);
      if (loseAction) {
        loseAction = false;
        return route.fulfill({
          status: 503,
          json: { title: 'Action response interrupted. Click again to recover.' },
        });
      }
      return route.fulfill({ json: { ...result, replayed: false } });
    }
    if (p === '/api/vault/file' && req.method() === 'GET')
      return route.fulfill({
        body: files.get(u.searchParams.get('path')!) ?? '',
        headers: {
          'Content-Type': 'application/json',
          'X-Revision': String(revisions.get(u.searchParams.get('path')!) ?? 0),
        },
      });
    if (p === '/api/vault/file' && req.method() === 'PUT') {
      const path = u.searchParams.get('path')!;
      return route.fulfill({ json: save(path, req.postData()!) });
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
    await page.waitForURL(/\/v\//);
    await page.getByTestId('workspace-nav').waitFor();
  }
  const open = async (path: string) => {
    if (mobile) await page.getByTestId('open-drawer').click();
    await page
      .locator(
        `${mobile ? '[data-testid="tree-item"]' : 'app-explorer [data-path]'}[data-path="${path}"]`,
      )
      .click();
  };
  return {
    open,
    files,
    writes,
    board,
    remote: (path: string, text: string) => {
      files.set(path, text);
      revisions.set(path, (revisions.get(path) ?? 0) + 1);
      cursor++;
      pending.push(info(path));
    },
    failPublish: () => {
      failPublish = true;
    },
    loseAction: () => {
      loseAction = true;
    },
  };
}
for (const mobile of [false, true]) {
  for (const [name, path] of [
    ['native', 'Host.mindpage.json'],
    ['markdown', 'Overview.md'],
    ['canvas', 'Board.canvas'],
  ] as const) {
    test(`native library component action in ${name} ${mobile ? 'phone' : 'desktop'}`, async ({
      page,
    }) => {
      const f = await setup(page, mobile);
      await f.open(path);
      const component = page.locator('app-component-file').last();
      await expect(component.getByTestId('component-renderer')).toBeVisible();
      await expect(component.locator('output')).toHaveText('2');
      expect(f.writes).toEqual([]);
      if (name === 'markdown') f.loseAction();
      await component.getByRole('button', { name: 'Add one', exact: true }).click();
      if (name === 'markdown') {
        await expect(component.getByRole('alert')).toContainText('interrupted');
        await component.getByRole('button', { name: 'Add one', exact: true }).click();
        await expect(component.locator('p[role="status"]')).toContainText('recovered');
      }
      await expect(component.locator('output')).toHaveText('3');
      expect(f.writes).toEqual(['Counter.mindpage.json']);
      expect(f.files.get('Board.canvas')).toBe(f.board);
      await page.screenshot({
        path: `../../docs/screenshots/component-platform-${name}-${mobile ? 'mobile' : 'desktop'}.png`,
      });
    });
  }
  test(`create a reusable React component from the workspace ${mobile ? 'phone' : 'desktop'}`, async ({
    page,
  }) => {
    const f = await setup(page, mobile);
    if (mobile) {
      await page.getByTestId('nav-new').click();
      await page.getByRole('button', { name: 'New React component', exact: true }).click();
    } else {
      await page.keyboard.press('Control+p');
      await page.getByRole('button', { name: 'React: Create a reusable component', exact: true }).click();
    }
    const studio = page.locator('app-component-file');
    await expect(studio.getByLabel('JSX source', { exact: true })).toBeVisible();
    const path = [...f.files.keys()].find((p) => p.startsWith('Components/Component'))!;
    expect(JSON.parse(f.files.get(path)!).runtime).toBe('declarative-react-1');
    expect(f.writes).toEqual([path]);
    await studio.getByLabel('Starter template', { exact: true }).selectOption('notice');
    await expect(studio.getByLabel('JSX source', { exact: true })).toHaveValue(/<Text>/);
    expect(f.writes).toEqual([path]);
  });
  test(`Markdown live editor preserves the instance embed while its action runs ${mobile ? 'phone' : 'desktop'}`, async ({
    page,
  }) => {
    const f = await setup(page, mobile);
    await f.open('Overview.md');
    await page.getByTestId('file-mode-edit').click();
    const component = page.locator('.ProseMirror app-component-file');
    await expect(component.locator('output')).toHaveText('2');
    await component.getByRole('button', { name: 'Add one', exact: true }).click();
    await expect(component.locator('output')).toHaveText('3');
    expect(f.files.get('Overview.md')).toBe('# Progress\n\n![[Counter.component-instance.json]]');
    expect(f.writes).toEqual(['Counter.mindpage.json']);
  });
  test(`library component presentation in a rich cell ${mobile ? 'phone' : 'desktop'}`, async ({
    page,
  }) => {
    const f = await setup(page, mobile, false, true);
    await f.open('Rich.database.json');
    await page.getByRole('button', { name: 'Open Notes', exact: true }).click();
    const component = page
      .getByRole('dialog', { name: 'Edit record' })
      .locator('app-component-file');
    await expect(component.getByTestId('component-renderer')).toBeVisible({ timeout: 15000 });
    await expect(component.locator('output')).toHaveText('5');
    const surface = component.locator('[data-component-sizing="compact"]');
    await expect(surface).toBeVisible();
    await expect(surface).toHaveAttribute('role', 'region');
    await expect(surface).toHaveAttribute('aria-label', 'Rich cell counter');
    await expect(surface).toHaveAttribute('tabindex', '0');
    expect(f.writes).toEqual([]);
  });
  test(`disabled or broken definitions recover without rewriting hosts ${mobile ? 'phone' : 'desktop'}`, async ({
    page,
  }) => {
    const f = await setup(page, mobile);
    await f.open('Host.mindpage.json');
    const component = page.locator('app-component-file');
    await expect(component.locator('output')).toHaveText('2');
    const source = f.files.get('Card.component.json')!,
      definition = JSON.parse(source);
    f.remote('Card.component.json', JSON.stringify({ ...definition, disabled: true }));
    await expect(component.getByRole('alert').last()).toContainText('disabled');
    await expect(component.getByRole('button', { name: 'Add one', exact: true })).toHaveCount(0);
    f.remote(
      'Card.component.json',
      JSON.stringify({ ...definition, source: '<script>bad</script>' }),
    );
    await expect(component.getByRole('alert').last()).toContainText('missing or has a duplicate');
    f.remote('Card.component.json', source);
    await expect(component.locator('output')).toHaveText('2');
    expect(f.writes).toEqual([]);
  });
  test(`component studio publication instance settings and version pin ${mobile ? 'phone' : 'desktop'}`, async ({
    page,
  }) => {
    const f = await setup(page, mobile);
    await f.open('Card.component.json');
    await page.getByTestId('file-mode-edit').click();
    const studio = page.locator('app-component-file');
    await studio.getByLabel('JSX source', { exact: true }).fill('<script>bad</script>');
    await studio.getByRole('button', { name: 'Publish new version', exact: true }).click();
    expect(f.writes).toEqual([]);
    await expect(studio.getByRole('alert').first()).toBeVisible();
    await studio
      .getByLabel('JSX source', { exact: true })
      .fill('<Card><Heading>Published card</Heading><Value property="Value"/></Card>');
    await studio.getByRole('button', { name: 'Publish new version', exact: true }).click();
    await expect(studio.locator('p[role="status"]')).toContainText('Published');
    expect(JSON.parse(f.files.get('Card.component.json')!).version).toBe(2);
    await studio.getByLabel('JSX source', { exact: true }).scrollIntoViewIfNeeded();
    await page.screenshot({
      path: `../../docs/screenshots/component-platform-studio-${mobile ? 'mobile' : 'desktop'}.png`,
    });
    await studio.getByRole('button', { name: 'Create instance', exact: true }).click();
    await expect(
      studio.getByRole('heading', { name: 'Component instance', exact: true }),
    ).toBeVisible();
    const instancePath = [...f.files.keys()].find((p) => p.startsWith('Components/Instance'))!;
    await page.getByTestId('file-mode-edit').click();
    await studio
      .getByLabel('Component context page', { exact: true })
      .selectOption('Counter.mindpage.json');
    await studio.getByLabel('Bind Value', { exact: true }).selectOption('Count');
    await studio.getByLabel('Component instance version', { exact: true }).selectOption('1');
    await studio.getByLabel('Value Title', { exact: true }).fill('My custom card');
    await studio.getByRole('button', { name: 'Save instance', exact: true }).click();
    await expect(studio.locator('p[role="status"]')).toContainText('Instance saved');
    const saved = JSON.parse(f.files.get(instancePath)!);
    expect(saved.componentVersion).toBe(1);
    expect(saved.bindings.Value).toBe('Count');
    await expect(studio.locator('.component-preview')).toContainText('My custom card');
    await expect(studio.locator('output')).toHaveText('2');
  });
  test(`failed component publication retains and restores the JSX draft ${mobile ? 'phone' : 'desktop'}`, async ({
    page,
  }) => {
    const f = await setup(page, mobile);
    await f.open('Card.component.json');
    await page.getByTestId('file-mode-edit').click();
    const studio = page.locator('app-component-file');
    await studio
      .getByLabel('JSX source', { exact: true })
      .fill('<Card><Text>Keep this draft</Text></Card>');
    f.failPublish();
    await studio.getByRole('button', { name: 'Publish new version', exact: true }).click();
    await expect(studio.getByRole('alert').first()).toContainText('draft');
    expect(f.writes).toEqual([]);
    await f.open('Welcome.md');
    await f.open('Card.component.json');
    await expect(studio.getByLabel('JSX source', { exact: true })).toHaveValue(
      '<Card><Text>Keep this draft</Text></Card>',
    );
    await studio.getByRole('button', { name: 'Publish new version', exact: true }).click();
    await expect(studio.locator('p[role="status"]')).toContainText('Published');
    expect(f.writes).toEqual(['Card.component.json']);
  });
  test(`catalogue palette edits typed JSX properties without executing actions ${mobile ? 'phone' : 'desktop'}`, async ({
    page,
  }) => {
    const f = await setup(page, mobile);
    await f.open('Card.component.json');
    await page.getByTestId('file-mode-edit').click();
    const studio = page.locator('app-component-file');
    const source = studio.getByLabel('JSX source', { exact: true });
    await source.fill('<Card><Button action="increment">Add one</Button></Card>');
    await studio.getByText('Component palette and visual properties', { exact: true }).click();
    await studio.getByLabel('JSX element', { exact: true }).selectOption('1');
    await studio.getByLabel('JSX variant', { exact: true }).selectOption('outline');
    await studio.getByLabel('JSX size', { exact: true }).selectOption('sm');
    await expect(source).toHaveValue(
      '<Card><Button action="increment" variant="outline" size="sm">Add one</Button></Card>',
    );
    await studio.getByLabel('Insert component type', { exact: true }).selectOption('CardHeader');
    await studio.getByRole('button', { name: 'Insert JSX component', exact: true }).click();
    await expect(source).toHaveValue(/<CardHeader><CardTitle>Card title/);
    expect(f.writes).toEqual([]);
    await studio.getByRole('button', { name: 'Publish new version', exact: true }).click();
    await expect(studio.locator('p[role="status"]')).toContainText('Published');
    expect(f.writes).toEqual(['Card.component.json']);
    expect(JSON.parse(f.files.get('Counter.mindpage.json')!).properties.Count).toBe(2);
    await studio.getByLabel('JSX element', { exact: true }).selectOption('1');
    await studio.getByText('Component palette and visual properties', { exact: true }).scrollIntoViewIfNeeded();
    await page.screenshot({
      path: `../../docs/screenshots/shadcn/jsx-authoring-${mobile ? 'mobile' : 'desktop'}.png`,
    });
    await source.fill('<Card>');
    await expect(
      studio.getByRole('button', { name: 'Insert JSX component', exact: true }),
    ).toBeDisabled();
    await expect(source).toHaveValue('<Card>');
  });
  test(`viewer can read components but cannot publish or run writes ${mobile ? 'phone' : 'desktop'}`, async ({
    page,
  }) => {
    const f = await setup(page, mobile, true);
    await f.open('Counter.component-instance.json');
    const studio = page.locator('app-component-file');
    await expect(studio.locator('output')).toHaveText('2');
    await expect(studio.getByRole('button', { name: 'Add one', exact: true })).toBeDisabled();
    await expect(page.getByTestId('file-mode-edit')).toBeDisabled();
    expect(f.writes).toEqual([]);
  });
}
