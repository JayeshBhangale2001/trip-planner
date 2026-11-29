import { describe, it, expect } from 'vitest';
import {
  appDefinitionRegistry,
  parseAppDefinition,
  publishAppDefinition,
  appDefinitionDependencies,
  type AppDefinition,
} from './app-definition';
import { prepareAppDefinition, promoteAppDefinition } from './app-definition-authoring';
import {
  appQueries,
  compositionStarter,
  createAppResolver,
  updateAppNode,
  validateAppComposition,
  type AppNode,
} from './app-composition';
import { expenseStarter } from './app-records';
import { componentRegistry } from './component-library';
const path = 'Components/Count.app-component.json';
function fixture(expense = false) {
  const s = expense ? expenseStarter() : compositionStarter(),
    files = Object.fromEntries(s.files.map((f) => [f.path, f.text]));
  if (!expense) {
    const db = JSON.parse(files[s.files[0].path]);
    db.rows = [
      {
        id: 'one',
        values: { name: 'Book', amount: 12 },
        created: '2026-11-29',
        updated: '2026-11-29',
      },
      {
        id: 'two',
        values: { name: 'Ticket', amount: 30 },
        created: '2026-11-29',
        updated: '2026-11-29',
      },
    ];
    files[s.files[0].path] = JSON.stringify(db);
  }
  return { app: s.app, files, source: JSON.stringify(s.app) };
}
function find(app: ReturnType<typeof fixture>['app'], id: string): AppNode {
  let result!: AppNode;
  const walk = (n: AppNode) => {
    if (n.id === id) result = n;
    Object.values(n.slots ?? {})
      .flat()
      .forEach(walk);
  };
  app.screens.forEach((s) => walk(s.root));
  return result;
}
function promote(s = fixture(), node = 'count') {
  const p = promoteAppDefinition(s.source, s.files, 1, node, path, 'count-card', 'Count card');
  const files = { ...s.files, [path]: p.operations[0].text },
    app = JSON.parse(p.operations[1].text);
  return { ...s, ...p, files, app, source: p.operations[1].text };
}
const resolve = (
  app: ReturnType<typeof fixture>['app'],
  files: Record<string, string>,
  node: AppNode,
) => createAppResolver(app, files, app.state, appQueries(app, files, app.state))(node);
describe('native app component definitions', () => {
  it('guards publication of a used preset with the exact app revision without changing root content', () => {
    const p = promote();
    const result = prepareAppDefinition(p.source, p.files, path, p.files[path], 7, 42);
    expect(result.operations).toHaveLength(2);
    expect(result.operations[1]).toEqual({
      kind: 'update',
      path: 'Mindspace.app.json',
      text: p.source,
      expectedRevision: 42,
    });
    const unused = fixture();
    expect(
      prepareAppDefinition(unused.source, unused.files, path, JSON.stringify(p.definition))
        .operations,
    ).toHaveLength(1);
  });

  it('promotes static defaults without capturing a live aggregate or modifying siblings/variants/data', () => {
    const s = fixture(),
      p = promote(s);
    expect(p.operations.map((o) => o.kind)).toEqual(['create', 'update']);
    expect(p.operations[1]).toMatchObject({ path: 'Mindspace.app.json', expectedRevision: 1 });
    expect(p.definition.definition.props?.['value']).toBe(0);
    expect(find(p.app, 'count').bindings).toEqual(find(s.app, 'count').bindings);
    expect(find(p.app, 'count').props).toBeUndefined();
    expect(resolve(p.app, p.files, find(p.app, 'count')).props['value']).toBe(2);
    expect(find(p.app, 'total')).toEqual(find(s.app, 'total'));
    expect(p.app.variants).toEqual(s.app.variants);
    expect(s.files[path]).toBeUndefined();
  });
  it('retains container children and slot identities on the instance', () => {
    const s = fixture();
    const n = find(s.app, 'overview-root');
    s.source = JSON.stringify(s.app);
    const p = promote(s, n.id);
    expect(find(p.app, n.id).slots).toEqual(n.slots);
    expect(JSON.stringify(p.definition)).not.toContain('bindings');
    expect(JSON.stringify(p.definition)).not.toContain('slots');
    expect(p.retained.slots).toContain('content');
  });
  it('keeps native forms/actions and record layouts instead of converting controls to JSX', () => {
    const s = fixture(true),
      form = find(s.app, 'entry-form');
    if (s.app.actions.save.kind !== 'save-record') throw Error('fixture');
    form.recordLayout = {
      columns: 2,
      sections: [
        { id: 'all', fields: s.app.actions.save.fields.map((f) => ({ property: f.property })) },
      ],
    };
    s.source = JSON.stringify(s.app);
    const p = promote(s, 'entry-form'),
      r = resolve(p.app, p.files, find(p.app, 'entry-form'));
    expect(r.type).toBe('ui.record-form');
    expect(r.props['action']).toBe('save');
    expect(r.recordLayout).toEqual(form.recordLayout);
    expect(p.app.actions).toEqual(s.app.actions);
    expect(p.dependencies.actions).toEqual(['save']);
  });
  it('preserves explicit JSX overrides and checks their app action dependencies', () => {
    const s = fixture();
    find(s.app, 'count').presentation =
      '<Card><Value property="value"/><Button action="home">Home</Button></Card>';
    s.app.actions.home = { kind: 'navigate', screen: 'overview' };
    s.source = JSON.stringify(s.app);
    const p = promote(s);
    expect(p.definition.definition.presentation).toContain('Value');
    expect(p.dependencies.actions).toEqual(['home']);
    delete p.app.actions.home;
    expect(() => validateAppComposition(JSON.stringify(p.app), p.files)).toThrow('action');
  });
  it('reuses defaults with independent local properties and reset', () => {
    const p = promote();
    find(p.app, 'total').component = 'preset:count-card';
    find(p.app, 'count').props = { label: 'Personal' };
    expect(resolve(p.app, p.files, find(p.app, 'total')).props['label']).not.toBe('Personal');
    expect(resolve(p.app, p.files, find(p.app, 'count')).props['label']).toBe('Personal');
    delete find(p.app, 'count').props;
    expect(resolve(p.app, p.files, find(p.app, 'count')).props['label']).toBe(
      p.definition.definition.props?.['label'],
    );
  });
  it('references definitions by identity after moves and never chooses duplicate IDs', () => {
    const p = promote();
    p.files['Components/Moved.app-component.json'] = p.files[path];
    delete p.files[path];
    expect(resolve(p.app, p.files, find(p.app, 'count')).props['value']).toBe(2);
    p.files[path] = p.files['Components/Moved.app-component.json'];
    expect(() => resolve(p.app, p.files, find(p.app, 'count'))).toThrow('duplicate');
    expect(Object.keys(appDefinitionRegistry(p.files).errors)).toHaveLength(2);
  });
  it('keeps malformed definitions unavailable and isolates the existing JSX library', () => {
    const p = promote();
    expect(componentRegistry(p.files).definitions).toEqual({});
    p.files[path] = '{ broken';
    expect(appDefinitionRegistry(p.files).errors[path]).toBeTruthy();
    expect(() => resolve(p.app, p.files, find(p.app, 'count'))).toThrow('invalid');
  });
  it('publishes versions and retains pinned behavior while latest instances evolve', () => {
    const p = promote();
    find(p.app, 'count').release = 1;
    const d = structuredClone(p.definition);
    d.definition = { base: 'ui.text', props: { text: 'A new schema' } };
    const result = prepareAppDefinition(JSON.stringify(p.app), p.files, path, JSON.stringify(d), 1);
    expect(result.definition.version).toBe(2);
    p.files[path] = result.operations[0].text;
    expect(resolve(p.app, p.files, find(p.app, 'count')).type).toBe('ui.metric');
    expect(resolve(p.app, p.files, { id: 'new', component: 'preset:count-card' }).type).toBe(
      'ui.text',
    );
  });
  it('blocks incompatible latest updates and pruning a release used by the current app', () => {
    const p = promote(),
      d = structuredClone(p.definition);
    d.definition = { base: 'ui.text', props: { text: 'Changed' } };
    expect(() => prepareAppDefinition(p.source, p.files, path, JSON.stringify(d), 1)).toThrow();
    find(p.app, 'count').release = 1;
    let current = p.definition;
    for (let i = 0; i < 5; i++) {
      const draft = structuredClone(current);
      draft.name = 'Version ' + i;
      const result = prepareAppDefinition(
        JSON.stringify(p.app),
        p.files,
        path,
        JSON.stringify(draft),
        i + 1,
      );
      current = result.definition;
      p.files[path] = result.operations[0].text;
    }
    const draft = structuredClone(current);
    draft.name = 'Would evict';
    expect(() =>
      prepareAppDefinition(JSON.stringify(p.app), p.files, path, JSON.stringify(draft), 6),
    ).toThrow('Pinned');
  });
  it('requires stable identity/current version and authoritative version history', () => {
    const p = promote(),
      draft = structuredClone(p.definition);
    draft.id = 'other';
    expect(() => publishAppDefinition(p.definition, draft)).toThrow('identity');
    draft.id = p.definition.id;
    draft.version = 2;
    expect(() => publishAppDefinition(p.definition, draft)).toThrow('version');
    draft.version = 1;
    expect(publishAppDefinition(p.definition, draft).previous[0].definition).toEqual(
      p.definition.definition,
    );
  });
  it.each([
    '/Outside.app-component.json',
    '../Outside.app-component.json',
    'Components/./Card.app-component.json',
    'Components\\Card.app-component.json',
    '.trash/Card.app-component.json',
    'Card.component.json',
  ])('rejects noncanonical or wrong definition paths: %s', (bad) => {
    const s = fixture();
    expect(() => promoteAppDefinition(s.source, s.files, 1, 'count', bad, 'new', 'New')).toThrow();
  });
  it('rejects occupied paths/IDs and preserves sources on failed publication', () => {
    const p = promote();
    expect(() =>
      promoteAppDefinition(p.source, p.files, 2, 'total', path, 'second', 'Second'),
    ).toThrow('exists');
    expect(() =>
      promoteAppDefinition(
        p.source,
        p.files,
        2,
        'total',
        'Components/Other.app-component.json',
        'count-card',
        'Second',
      ),
    ).toThrow('identity');
    expect(() =>
      prepareAppDefinition(p.source, p.files, path, JSON.stringify(p.definition)),
    ).toThrow('revision');
  });
  it('cannot silently pin missing releases, disable current uses or switch to unknown native bases', () => {
    const p = promote();
    find(p.app, 'count').release = 99;
    expect(() => validateAppComposition(JSON.stringify(p.app), p.files)).toThrow('Pinned');
    delete find(p.app, 'count').release;
    const d = structuredClone(p.definition);
    d.disabled = true;
    expect(() =>
      prepareAppDefinition(JSON.stringify(p.app), p.files, path, JSON.stringify(d), 1),
    ).toThrow('disabled');
    d.disabled = false;
    d.definition.base = 'ui.missing';
    expect(() =>
      prepareAppDefinition(JSON.stringify(p.app), p.files, path, JSON.stringify(d), 1),
    ).toThrow('unavailable');
  });
  it('can repair valid definition metadata that made current uses incompatible', () => {
    const p = promote(),
      broken = structuredClone(p.definition);
    broken.definition = { base: 'ui.text', props: { text: 'Broken for old bindings' } };
    p.files[path] = JSON.stringify(broken);
    const fixed = prepareAppDefinition(p.source, p.files, path, JSON.stringify(p.definition), 1);
    expect(fixed.definition.version).toBe(2);
  });
  it('bounds registries and version history and avoids inherited prototype lookups', () => {
    const p = promote();
    expect(() => resolve(p.app, p.files, { id: 'unknown', component: 'preset:toString' })).toThrow(
      'missing',
    );
    const files = Object.fromEntries(
      Array.from({ length: 101 }, (_, i) => [
        'Components/' + i + '.app-component.json',
        JSON.stringify({ ...p.definition, id: 'd' + i }),
      ]),
    );
    expect(() => appDefinitionRegistry(files)).toThrow('100');
    let d = p.definition;
    for (let i = 0; i < 7; i++) d = publishAppDefinition(d, d);
    expect(d.previous).toHaveLength(5);
    expect(d.previous.map((v) => v.version)).toEqual([7, 6, 5, 4, 3]);
  });
  it('validates definition structure without executing arbitrary code or accepting non-native bases', () => {
    const p = promote();
    for (const patch of [
      { schemaVersion: 2 },
      { disabled: 'false' },
      { version: 0 },
      { id: '__proto__' },
      { definition: { base: 'library:old' } },
      { definition: { base: 'ui.metric', props: { value: { script: 'alert(1)' } } } },
    ])
      expect(() => parseAppDefinition(JSON.stringify({ ...p.definition, ...patch }))).toThrow();
    expect(
      appDefinitionDependencies({
        base: 'ui.record-table',
        props: { query: 'rows', deleteAction: 'remove', editForm: 'editor' },
      }),
    ).toEqual({ queries: ['rows'], actions: ['remove'], states: [], nodes: ['editor'] });
  });
});
