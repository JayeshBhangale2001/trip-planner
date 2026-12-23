import { rewriteConnectedReferences } from './connected-references';
import { describe, it, expect } from 'vitest';
import {
  compositionStarter,
  parseAppComposition,
  validateAppComposition,
  resolveAppNode,
  appQueries,
  updateAppNode,
  type AppComposition,
} from './app-composition';
import { createLibraryComponent } from './component-library';
const setup = () => {
  const s = compositionStarter();
  const db = JSON.parse(s.files[0].text);
  db.rows = [
    {
      id: 'a',
      created: '2026-11-26',
      updated: '2026-11-26',
      values: { name: 'Book', category: 'Study', amount: 12 },
    },
    {
      id: 'b',
      created: '2026-11-26',
      updated: '2026-11-26',
      values: { name: 'Ticket', category: 'Travel', amount: 30 },
    },
  ];
  return { app: s.app, files: { [s.files[0].path]: JSON.stringify(db) } };
};
const parse = (app: AppComposition) => parseAppComposition(JSON.stringify(app));
describe('generic app composition', () => {
  it('validates a domain-independent composition and native query aggregates', () => {
    const { app, files } = setup();
    expect(validateAppComposition(JSON.stringify(app), files).version).toBe(2);
    const q = appQueries(app, files, { category: 'Study' });
    expect(q.all.count).toBe(2);
    expect(q.all.sum).toBe(42);
    expect(q.filtered.rows[0].values['name']).toBe('Book');
    expect(q.filtered.sum).toBe(12);
  });
  it('resolves platform defaults, reusable variants and independent instance properties', () => {
    const { app, files } = setup();
    app.variants['summary-small'] = {
      base: 'summary-card',
      props: { label: 'Shared label', unit: 'items' },
    };
    const n = { id: 'one', component: 'summary-small', props: { label: 'Local label' } };
    const q = appQueries(app, files, app.state);
    expect(resolveAppNode(app, n, files, app.state, q).props).toEqual({
      label: 'Local label',
      tone: '',
      value: 0,
      unit: 'items',
      format: '',
      icon: '',
    });
    expect(
      resolveAppNode(app, { id: 'two', component: 'summary-small' }, files, app.state, q).props[
        'label'
      ],
    ).toBe('Shared label');
    expect(app.variants['summary-small'].props?.['label']).toBe('Shared label');
  });
  it('applies explicit bindings after inherited and instance values', () => {
    const { app, files } = setup(),
      q = appQueries(app, files, app.state);
    const r = resolveAppNode(
      app,
      {
        id: 'm',
        component: 'summary-card',
        props: { value: 100 },
        bindings: { value: { query: 'all', field: 'sum' } },
      },
      files,
      app.state,
      q,
    );
    expect(r.props['value']).toBe(42);
  });
  it('resets local JSX without changing siblings or definitions', () => {
    const { app, files } = setup(),
      q = appQueries(app, files, app.state);
    app.variants['summary-card'].presentation = '<Text>Shared <Value property="value"/></Text>';
    const modified = updateAppNode(app, 'count', (n) => {
      n.presentation = '<Heading>Local <Value property="value"/></Heading>';
      n.props = { label: 'Mine' };
    });
    const node = modified.screens[0].root.slots!.content[2].slots!.content[0];
    expect(resolveAppNode(modified, node, files, app.state, q).source).toContain('Local');
    const reset = updateAppNode(modified, 'count', (n) => {
      delete n.presentation;
      delete n.props;
    });
    const rn = reset.screens[0].root.slots!.content[2].slots!.content[0];
    expect(resolveAppNode(reset, rn, files, app.state, q).source).toContain('Shared');
    expect(JSON.stringify(app)).not.toContain('Local');
  });
  it('uses library identities and pins their source and property schema', () => {
    const { app, files } = setup(),
      d = createLibraryComponent('metric');
    d.version = 2;
    d.previous = [
      {
        runtime: 'declarative-react-1',
        version: 1,
        source: '<Text>Old <Value property="Old"/></Text>',
        properties: [{ name: 'Old', type: 'number', default: 7 }],
      },
    ];
    d.presentation = { sizing: 'compact', minHeight: 80, focusable: true, accessibleLabel: 'Metric card' };
    const sources = { ...files, 'Components/Metric.component.json': JSON.stringify(d) };
    const r = resolveAppNode(
      app,
      { id: 'lib', component: 'library:metric', release: 1 },
      sources,
      app.state,
      appQueries(app, files, app.state),
    );
    expect(r.props).toEqual({ Old: 7 });
    expect(r.source).toContain('Old');
    expect(r.componentPresentation).toEqual({
      sizing: 'compact',
      minHeight: 80,
      focusable: true,
      accessibleLabel: 'Metric card',
    });
    expect(() =>
      resolveAppNode(
        app,
        { id: 'lib', component: 'library:metric', release: 9 },
        sources,
        app.state,
        {},
      ),
    ).toThrow('unavailable');
  });
  it('rejects cycles and overly deep variant chains', () => {
    const { app } = setup();
    app.variants.loop = { base: 'loop' };
    expect(() => parse(app)).toThrow('cycle');
    app.variants = {};
    for (let i = 0; i < 10; i++)
      app.variants['v' + i] = { base: i === 9 ? 'ui.text' : 'v' + (i + 1) };
    expect(() => parse(app)).toThrow('depth');
  });
  it('rejects duplicate nodes and invalid slots', () => {
    const { app, files } = setup();
    app.screens[1].root.id = app.screens[0].root.id;
    expect(() => parse(app)).toThrow('duplicate');
    const b = setup();
    b.app.screens[0].root.slots = { invalid: [] };
    expect(() => validateAppComposition(JSON.stringify(b.app), b.files)).toThrow('slot');
  });
  it('rejects arbitrary JSX events, unknown functions and undeclared properties', () => {
    for (const source of [
      '<Card onClick="steal"/>',
      '<Text>{fetch("url")}</Text>',
      '<Value property="Missing"/>',
    ]) {
      const { app, files } = setup();
      app.screens[0].root.slots!.content[0].presentation = source;
      expect(() => validateAppComposition(JSON.stringify(app), files)).toThrow();
    }
  });
  it('rejects invalid property types and unknown component/action references', () => {
    const { app, files } = setup();
    const node = app.screens[0].root.slots!.content[0];
    node.props = { text: 42 };
    expect(() => validateAppComposition(JSON.stringify(app), files)).toThrow('type');
    node.component = 'unknown';
    expect(() => parse(app)).toThrow('Unknown component');
  });
  it('rejects missing state/query and aggregate bindings', () => {
    const { app } = setup();
    const n = app.screens[0].root;
    n.bindings = { gap: { state: 'missing' } };
    expect(() => parse(app)).toThrow('state');
    n.bindings = { gap: { query: 'missing', field: 'sum' } };
    expect(() => parse(app)).toThrow('aggregate');
  });
  it('bounds sources, query limits and native fields', () => {
    const { app, files } = setup();
    app.queries.all.path = '../Outside.database.json';
    expect(() => parse(app)).toThrow('query');
    app.queries.all.path = Object.keys(files)[0];
    app.queries.all.limit = 101;
    expect(() => parse(app)).toThrow('query');
    app.queries.all.limit = 1;
    app.queries.all.sum = 'category';
    expect(() => appQueries(app, files, app.state)).toThrow('number');
  });
  it('does not mutate app state, source records or execute named actions while validating', () => {
    const { app, files } = setup(),
      before = JSON.stringify({ app, files });
    validateAppComposition(JSON.stringify(app), files);
    expect(JSON.stringify({ app, files })).toBe(before);
  });
  it('reports missing and duplicate library dependencies', () => {
    const { app, files } = setup();
    app.screens[0].root.slots!.content[0] = { id: 'library', component: 'library:missing' };
    expect(() => validateAppComposition(JSON.stringify(app), files)).toThrow('missing');
    const d = createLibraryComponent('missing');
    const f = {
      ...files,
      'One.component.json': JSON.stringify(d),
      'Two.component.json': JSON.stringify(d),
    };
    expect(() => validateAppComposition(JSON.stringify(app), f)).toThrow('duplicate');
  });
  it('rejects prototype-shaped identities and oversized compositions', () => {
    const { app } = setup();
    app.state = JSON.parse('{"__proto__":"unsafe"}');
    expect(() => parse(app)).toThrow('safe');
    expect(() => parseAppComposition(' '.repeat(500001))).toThrow('exceeds');
  });
});

it('moves only typed app query paths, preserving labels and JSX', () => {
  const s = compositionStarter();
  s.app.title = 'App/Records.database.json';
  s.app.screens[0].root.presentation = '<Text>App/Records.database.json</Text>';
  const moved = JSON.parse(
    rewriteConnectedReferences('Mindspace.app.json', JSON.stringify(s.app), 'App', 'Data'),
  );
  expect(moved.queries.all.path).toBe('Data/Records.database.json');
  expect(moved.title).toBe('App/Records.database.json');
  expect(moved.screens[0].root.presentation).toBe(s.app.screens[0].root.presentation);
});

it('allows reusable partial variants while requiring complete instance wiring', () => {
  const { app, files } = setup();
  app.variants['filter-input'] = { base: 'ui.input', props: { label: 'Reusable filter' } };
  app.variants['record-panel'] = { base: 'ui.records', props: { empty: 'Nothing here' } };
  app.screens[0].root.slots!.content.push(
    { id: 'shared-filter', component: 'filter-input', props: { state: 'category' } },
    { id: 'shared-list', component: 'record-panel', props: { query: 'all' } },
  );
  expect(() => validateAppComposition(JSON.stringify(app), files)).not.toThrow();
  delete app.screens[0].root.slots!.content.at(-1)!.props;
  expect(() => validateAppComposition(JSON.stringify(app), files)).toThrow('declared query');
});
