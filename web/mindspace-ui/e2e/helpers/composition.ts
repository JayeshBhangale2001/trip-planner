import {
  prepareAppDefinition,
  promoteAppDefinition,
} from '../../src/app/mindspace/lib/app-definition-authoring';
import { prepareAppRecordSequence } from '../../src/app/mindspace/lib/app-action-sequence';
import { createHash } from 'node:crypto';
import { expenseStarter, prepareAppRecord } from '../../src/app/mindspace/lib/app-records';
import { planExploreInstall, planGymInstall } from '../../src/app/mindspace/lib/app-templates';
import { type Page } from '@playwright/test';
import {
  compositionStarter,
  type AppComposition,
  validateAppComposition,
} from '../../src/app/mindspace/lib/app-composition';
import {
  DEFAULT_APP_PAGE_PATH,
  EXPENSES_PAGE_PATH,
  EXPLORE_WORLD_APP_ID,
  EXPLORE_WORLD_PAGE_PATH,
  GYM_PAGE_PATH,
  appPageSource,
} from '../../src/app/mindspace/lib/app-pages';
export async function setup(
  page: Page,
  mobile: boolean,
  viewer = false,
  installed = true,
  template = 'hub',
  configure?: (app: AppComposition, database: any) => void | { path: string; text: string }[],
) {
  await page.setViewportSize(mobile ? { width: 360, height: 800 } : { width: 1440, height: 1000 });
  const expense = template === 'expenses' ? expenseStarter() : null;
  const c = expense ?? (template === 'gym' || template === 'explore' ? null : compositionStarter());
  const starter = {
    manifest: { entries: c?.files[0].path ?? 'Fitness/Food diary.database.json' },
    operations:
      template === 'gym'
        ? planGymInstall([]).map((op) => ({ path: op.path, text: op.text }))
        : template === 'explore'
          ? planExploreInstall([]).map((op) => ({ path: op.path, text: op.text }))
          : c!.files.map((f) => ({ path: f.path, text: f.text })),
  };
  if (template === 'gym') {
    const food = starter.operations.find((op) => op.path.endsWith('Food diary.database.json'))!;
    const goals = starter.operations.find((op) => op.path.endsWith('Nutrition goals.database.json'))!;
    const foodDb = JSON.parse(food.text);
    const goalDb = JSON.parse(goals.text);
    foodDb.rows = [
      {
        id: 'oats',
        created: '2026-11-30',
        updated: '2026-11-30',
        values: {
          food: 'Oats',
          date: '2026-11-30',
          meal: 'Breakfast',
          serving: 'bowl',
          quantity: 2,
          calories: 100,
          protein: 10,
          carbs: 20,
          fat: 5,
        },
      },
    ];
    goalDb.rows = [
      {
        id: 'november',
        created: '2026-11-01',
        updated: '2026-11-01',
        values: { name: 'November', date: '2026-11-01', calories: 2000, protein: 150, carbs: 200, fat: 60 },
      },
    ];
    food.text = JSON.stringify(foodDb);
    goals.text = JSON.stringify(goalDb);
  } else if (template === 'explore') {
    const places = starter.operations.find((op) => op.path.endsWith('Places.database.json'))!;
    const db = JSON.parse(places.text);
    db.rows = [
      {
        id: 'leh',
        created: '2026-11-30',
        updated: '2026-11-30',
        values: {
          name: 'Leh',
          country: 'India',
          region: 'Ladakh',
          lat: 34.1526,
          lon: 77.5771,
          maps: 'https://www.google.com/maps/search/?api=1&query=34.1526,77.5771',
          note: 'Places/Leh.md',
          wishlist: true,
        },
      },
    ];
    places.text = JSON.stringify(db);
    const appFile = starter.operations.find((op) => op.path.endsWith('Explore.app.json'))!;
    const app = JSON.parse(appFile.text);
    app.state.place = 'leh';
    appFile.text = JSON.stringify(app);
  } else {
    const db = JSON.parse(starter.operations[0].text);
    if (template === 'hub')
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
    const extra = configure?.(c!.app, db);
    if (extra) starter.operations.push(...extra);
    starter.operations[1].text = JSON.stringify(c!.app);
    starter.operations[0].text = JSON.stringify(db);
  }
  const appPagePath =
    template === 'expenses'
      ? EXPENSES_PAGE_PATH
      : template === 'gym'
        ? GYM_PAGE_PATH
        : template === 'explore'
          ? EXPLORE_WORLD_PAGE_PATH
          : DEFAULT_APP_PAGE_PATH;
  const appPageId =
    template === 'gym' ? 'gym' : template === 'explore' ? EXPLORE_WORLD_APP_ID : 'default';
  const files = new Map<string, string>([
      ['Welcome.md', '# Welcome'],
      ...(installed ? starter.operations.map((o) => [o.path, o.text] as [string, string]) : []),
      ...(installed ? ([[appPagePath, appPageSource(appPageId)]] as [string, string][]) : []),
    ]),
    revisions = new Map([...files.keys()].map((p) => [p, 1]));
  let uploadGate: Promise<void> | null = null,
    loseUpload = false,
    uploads = 0;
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
    if (p === '/api/apps/files/upload') {
      uploads++;
      if (uploadGate) await uploadGate;
      const b = req.postDataJSON();
      if (viewer) return route.fulfill({ status: 403, json: { title: 'Read-only' } });
      if (b.appRevision !== revisions.get('Mindspace.app.json'))
        return route.fulfill({ status: 409, json: { title: 'App changed' } });
      const app = JSON.parse(files.get('Mindspace.app.json')!),
        field = app.actions[b.action]?.fields.find((f: any) => f.property === b.property);
      const bytes = Buffer.from(b.base64, 'base64'),
        path = field.folder + '/' + createHash('sha256').update(bytes).digest('hex') + '-' + b.name;
      if (
        bytes.length > (field.maxBytes ?? 4000000) ||
        (field.extensions && !field.extensions.some((e: string) => path.toLowerCase().endsWith(e)))
      )
        return route.fulfill({ status: 400, json: { title: 'File exceeds field limits' } });
      const replayed = files.has(path);
      if (replayed && files.get(path) !== bytes.toString('utf8'))
        return route.fulfill({ status: 409, json: { title: 'File changed' } });
      if (!replayed) save(path, bytes.toString('utf8'));
      if (loseUpload) {
        loseUpload = false;
        return route.fulfill({ status: 503, json: { title: 'Upload response interrupted' } });
      }
      return route.fulfill({
        json: {
          path,
          size: bytes.length,
          revision: revisions.get(path),
          contentType: 'application/octet-stream',
          replayed,
        },
      });
    }
    if (p === '/api/apps/actions/prepare') {
      const b = req.postDataJSON();
      try {
        if (revisions.get('Mindspace.app.json') !== b.appRevision)
          throw Error('App source changed. Reload before saving.');
        const app = JSON.parse(files.get('Mindspace.app.json')!),
          path = app.queries[app.actions[b.change.action].query].path;
        if (revisions.get(path) !== b.dataRevision)
          throw Error('Database changed. Refresh before saving.');
        const plan = prepareAppRecordSequence(
          files.get('Mindspace.app.json')!,
          Object.fromEntries(files),
          Object.fromEntries(revisions),
          b.change,
          '2026-11-29T08:00:00Z',
          [...files].map(([path, text]) => ({ path, size: Buffer.byteLength(text) })),
        );
        return route.fulfill({ json: plan });
      } catch (e) {
        return route.fulfill({ status: 409, json: { title: (e as Error).message } });
      }
    }
    if (p === '/api/apps/records/prepare') {
      const b = req.postDataJSON(),
        app = files.get('Mindspace.app.json')!;
      try {
        if (revisions.get('Mindspace.app.json') !== b.appRevision)
          throw Error('App source changed. Reload before saving.');
        const change = prepareAppRecord(
          app,
          Object.fromEntries(files),
          b.dataRevision,
          b.change,
          '2026-11-27T08:00:00Z',
          [...files].map(([path, text]) => ({ path, size: text.length })),
        );
        if (revisions.get(change.path) !== b.dataRevision)
          throw Error('Database changed. Refresh before saving.');
        return route.fulfill({ json: change });
      } catch (e) {
        return route.fulfill({ status: 409, json: { title: (e as Error).message } });
      }
    }
    if (p === '/api/apps/components/prepare' || p === '/api/apps/components/promote') {
      const b = req.postDataJSON();
      try {
        if (viewer) throw Error('Read-only');
        if (b.appRevision !== revisions.get('Mindspace.app.json'))
          throw Error('App changed. Reload before publishing.');
        const current = files.get('Mindspace.app.json')!;
        const sources = Object.fromEntries(files);
        if (p.endsWith('/promote'))
          return route.fulfill({
            json: promoteAppDefinition(
              current,
              sources,
              b.appRevision,
              b.node,
              b.path,
              b.id,
              b.name,
            ),
          });
        if (files.has(b.path) && revisions.get(b.path) !== b.expectedRevision)
          throw Error('Definition changed. Reload before publishing.');
        return route.fulfill({
          json: prepareAppDefinition(
            current,
            sources,
            b.path,
            b.source,
            b.expectedRevision,
            b.appRevision,
          ),
        });
      } catch (e) {
        return route.fulfill({ status: 409, json: { title: (e as Error).message } });
      }
    }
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
      for (const [path, text] of r.before) {
        if (text !== undefined) save(path, text);
        else {
          files.delete(path);
          revisions.delete(path);
          cursor++;
          pending.push({ path, deleted: true, revision: cursor });
          writes.push(path);
        }
      }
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
    const headingName =
      template === 'expenses'
        ? 'Your money, clearly.'
        : template === 'gym'
          ? 'Today'
          : template === 'explore'
            ? 'Places to explore'
            : 'Your personal hub';
    // N6: open the app through its app page inside the workspace/mobile shell.
    await page.goto(`/v/Mindspace/${encodeURI(appPagePath)}`);
    await page.getByRole('heading', { name: headingName }).waitFor();
  } else if (!mobile) {
    await page.waitForURL(/\/v\//);
    await page.getByTestId('workspace-nav').waitFor();
  }
  return {
    files,
    loseUpload: () => {
      loseUpload = true;
    },
    uploads: () => uploads,
    holdUpload: () => {
      let release!: () => void;
      uploadGate = new Promise<void>((resolve) => {
        release = resolve;
      });
      return () => {
        release();
        uploadGate = null;
      };
    },
    save,
    revisions,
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
