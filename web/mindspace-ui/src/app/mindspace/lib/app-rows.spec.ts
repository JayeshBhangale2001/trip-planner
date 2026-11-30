import { describe, it, expect } from 'vitest';
import {
  APP_COMPONENTS,
  APP_ROW_LIMITS,
  appQueries,
  createAppResolver,
  compositionStarter,
  validateAppComposition,
  type AppNode,
  type AppComposition,
} from './app-composition';
import { appStructureIndex, editAppStructure } from './app-structure';
import { promoteAppDefinition, prepareAppDefinition } from './app-definition-authoring';
import { expenseStarter } from './app-records';
const value = (id: string, property = 'name'): AppNode => ({
  id,
  component: 'ui.record-value',
  props: { property },
});
function fixture() {
  const s = compositionStarter(),
    files = Object.fromEntries(s.files.map((f) => [f.path, f.text])),
    db = JSON.parse(files[s.files[0].path]);
  db.properties.push(
    { id: 'notes', name: 'Notes', type: 'text', contentFormat: 'markdown' },
    { id: 'total', name: 'Total', type: 'formula', formula: 'prop("Amount")*2' },
    { id: 'files', name: 'Files', type: 'files' },
  );
  db.rows = [
    {
      id: 'one',
      values: { name: 'Book', amount: 12, category: 'Study', notes: '**Read**', files: [] },
      created: '2026-11-30',
      updated: '2026-11-30',
    },
    {
      id: 'two',
      values: { name: 'Ticket', amount: 30, category: 'Travel' },
      created: '2026-11-30',
      updated: '2026-11-30',
    },
  ];
  files[s.files[0].path] = JSON.stringify(db);
  s.app.state.page = 0;
  s.app.queries.filtered.pageState = 'page';
  s.app.queries.filtered.limit = 1;
  const list = find(s.app, 'records-list');
  list.slots = {
    row: [
      {
        id: 'row-card',
        component: 'ui.card',
        slots: {
          content: [
            { id: 'row-title', component: 'ui.heading', bindings: { text: { row: 'name' } } },
            value('row-amount', 'amount'),
            value('row-total', 'total'),
          ],
        },
      },
    ],
  };
  return { app: s.app, files, list, source: () => JSON.stringify(s.app) };
}
function find(app: AppComposition, id: string): AppNode {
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
function resolver(s: ReturnType<typeof fixture>) {
  const q = appQueries(s.app, s.files, s.app.state);
  return { q, resolve: createAppResolver(s.app, s.files, s.app.state, q) };
}
describe('bounded reusable record row trees', () => {
  it('advertises row limits, safe native components and presentation-only binding keys', () => {
    expect(APP_COMPONENTS['ui.records'].slots).toEqual(['row']);
    expect(APP_COMPONENTS['ui.records'].rowTemplate).toEqual(APP_ROW_LIMITS);
    expect(APP_COMPONENTS['ui.metric'].rowBindings).toContain('value');
    expect(APP_COMPONENTS['ui.record-form'].rowSafe).toBeUndefined();
  });
  it('validates templates independently of row count and indexes their inherited query', () => {
    const s = fixture();
    validateAppComposition(s.source(), s.files);
    expect(appStructureIndex(s.app, s.files).find((e) => e.node.id === 'row-title')?.rowQuery).toBe(
      'filtered',
    );
    const db = JSON.parse(s.files['App/Records.database.json']);
    db.rows = [];
    s.files['App/Records.database.json'] = JSON.stringify(db);
    expect(() => validateAppComposition(s.source(), s.files)).not.toThrow();
  });
  it('reads only the current paged and filtered row, with full counts and calculated values', () => {
    const s = fixture();
    let { q, resolve } = resolver(s);
    expect(q.filtered.count).toBe(2);
    expect(q.filtered.rows).toHaveLength(1);
    expect(q.filtered.rows[0].values.total).toBe(24);
    const title = find(s.app, 'row-title');
    expect(
      resolve(title, false, { query: 'filtered', values: q.filtered.rows[0].values }).props.text,
    ).toBe('Book');
    s.app.state.page = 1;
    ({ q, resolve } = resolver(s));
    expect(
      resolve(title, false, { query: 'filtered', values: q.filtered.rows[0].values }).props.text,
    ).toBe('Ticket');
    s.app.state.category = 'Study';
    expect(resolver(s).q.filtered.count).toBe(1);
  });
  it('uses a fresh row context for every rendering and never mutates source/data on evaluation', () => {
    const s = fixture(),
      before = s.source() + JSON.stringify(s.files),
      { resolve } = resolver(s),
      n = find(s.app, 'row-title');
    expect(resolve(n, false, { query: 'filtered', values: { name: 'A' } }).props.text).toBe('A');
    expect(resolve(n, false, { query: 'filtered', values: { name: 'B' } }).props.text).toBe('B');
    expect(s.source() + JSON.stringify(s.files)).toBe(before);
  });
  it('converts scalar row values for text props, preserves primitive metric values, and defaults null/missing cells', () => {
    const s = fixture(),
      { resolve } = resolver(s),
      n: AppNode = {
        id: 'metric',
        component: 'ui.metric',
        bindings: { label: { row: 'amount' }, value: { row: 'amount' } },
      };
    expect(resolve(n, false, { query: 'filtered', values: { amount: 12 } }).props).toMatchObject({
      label: '12',
      value: 12,
    });
    expect(resolve(n, false, { query: 'filtered', values: { amount: null } }).props.value).toBe(0);
    expect(resolve(find(s.app, 'row-title'), false, { query: 'filtered' }).props.text).toBe(
      'Heading',
    );
  });
  it('supports native field components for rich, file and calculated fields without scalar coercion', () => {
    const s = fixture(),
      { resolve } = resolver(s);
    for (const field of ['notes', 'files', 'total'])
      expect(resolve(value('field', field), false, { query: 'filtered' }).props.property).toBe(
        field,
      );
  });
  it.each([
    'ui.record-form',
    'ui.records',
    'ui.record-table',
    'ui.record-detail',
    'ui.input',
    'ui.select',
    'ui.record-picker',
    'ui.pagination',
  ])('rejects nested/stateful row component %s', (component) => {
    const s = fixture();
    s.list.slots!.row = [
      { id: 'bad-row', component, props: component === 'ui.input' ? { state: 'category' } : {} },
    ];
    expect(() => validateAppComposition(s.source(), s.files)).toThrow();
  });
  it('rejects row fields/bindings outside rows, missing fields, mixed binding sources and invalid identity', () => {
    const s = fixture(),
      { resolve } = resolver(s);
    expect(() => resolve(find(s.app, 'row-title'))).toThrow('row slot');
    expect(() => resolve(value('outside', 'name'))).toThrow('row slot');
    find(s.app, 'row-title').bindings = { text: { row: 'absent' } };
    expect(() => validateAppComposition(s.source(), s.files)).toThrow('unavailable');
    for (const bad of [
      { row: 'name', state: 'category' },
      { row: '__proto__' },
      { row: 'name', field: 'count' },
    ]) {
      find(s.app, 'row-title').bindings = { text: bad as any };
      expect(() => validateAppComposition(s.source(), s.files)).toThrow();
    }
  });
  it('refuses row-controlled action targets and non-scalar scalar bindings', () => {
    const s = fixture(),
      { resolve } = resolver(s);
    expect(() =>
      resolve({ id: 'bad', component: 'ui.button', bindings: { action: { row: 'name' } } }, false, {
        query: 'filtered',
      }),
    ).toThrow('presentation');
    expect(() =>
      resolve({ id: 'bad', component: 'ui.text', bindings: { text: { row: 'files' } } }, false, {
        query: 'filtered',
      }),
    ).toThrow('non-scalar');
    expect(() =>
      resolve(find(s.app, 'row-title'), false, {
        query: 'filtered',
        values: { name: { secret: 'x' } },
      }),
    ).toThrow('scalar');
  });
  it('uses existing global UI actions but rejects record write actions in row buttons/JSX', () => {
    const s = fixture();
    s.list.slots!.row = [{ id: 'button', component: 'ui.button', props: { action: 'clear' } }];
    expect(() => validateAppComposition(s.source(), s.files)).not.toThrow();
    const e = expenseStarter();
    const files = Object.fromEntries(e.files.map((f) => [f.path, f.text]));
    const root = e.app.screens[0].root;
    root.slots!.content.push({
      id: 'write-list',
      component: 'ui.records',
      props: { query: 'transactions' },
      slots: { row: [{ id: 'write-button', component: 'ui.button', props: { action: 'save' } }] },
    });
    expect(() => validateAppComposition(JSON.stringify(e.app), files)).toThrow();
  });
  it('keeps row templates exclusive with field layouts or replacing JSX', () => {
    const s = fixture();
    s.list.recordLayout = {
      columns: 1,
      sections: [{ id: 'main', fields: [{ property: 'name' }] }],
    };
    expect(() => validateAppComposition(s.source(), s.files)).toThrow('Choose a row template');
    delete s.list.recordLayout;
    s.list.presentation = '<Card/>';
    expect(() => validateAppComposition(s.source(), s.files)).toThrow('Choose a row template');
  });
  it('enforces template node/page limits even when the query is empty', () => {
    const s = fixture();
    s.list.slots!.row = Array.from({ length: 41 }, (_, i) => value('field-' + i));
    expect(() => validateAppComposition(s.source(), s.files)).toThrow('40');
    s.list.slots!.row = [value('field')];
    s.app.queries.filtered.limit = 51;
    expect(() => validateAppComposition(s.source(), s.files)).toThrow('50');
  });
  it('enforces the app-wide expanded budget in direct rendering as well as publication', () => {
    const s = fixture();
    s.app.queries.filtered.limit = 50;
    s.list.slots!.row = Array.from({ length: 40 }, (_, i) => value('f-' + i));
    const clone = structuredClone(s.list);
    clone.id = 'second-list';
    clone.slots!.row = [value('another')];
    s.app.screens[0].root.slots!.content.push(clone);
    expect(() => validateAppComposition(s.source(), s.files)).toThrow('2000');
    const { resolve } = resolver(s);
    resolve(s.list);
    expect(() => resolve(clone)).toThrow('2000');
  });
  it('keeps row templates explicit when moving: scope escapes and invalid destination fields fail atomically', () => {
    const s = fixture(),
      before = s.source();
    expect(() =>
      editAppStructure(before, s.files, {
        kind: 'move',
        node: 'row-title',
        parent: 'overview-root',
        slot: 'content',
      }),
    ).toThrow('row slot');
    expect(s.source()).toBe(before);
    expect(() =>
      editAppStructure(before, s.files, {
        kind: 'insert',
        parent: 'row-card',
        slot: 'content',
        node: value('missing', 'absent'),
      }),
    ).toThrow('row query');
  });
  it('binds/unbinds presentation fields via the shared structure editor while retaining other bindings/props', () => {
    const s = fixture();
    const next = editAppStructure(s.source(), s.files, {
      kind: 'bind-row',
      node: 'row-amount',
      property: 'label',
      field: 'name',
    });
    expect(find(next, 'row-amount').bindings).toEqual({ label: { row: 'name' } });
    const cleared = editAppStructure(JSON.stringify(next), s.files, {
      kind: 'bind-row',
      node: 'row-amount',
      property: 'label',
    });
    expect(find(cleared, 'row-amount').bindings).toEqual({});
    expect(() =>
      editAppStructure(s.source(), s.files, {
        kind: 'bind-row',
        node: 'count',
        property: 'label',
        field: 'name',
      }),
    ).toThrow('row-scoped');
  });
  it('promotes static row presentation without snapshotting the first row and preserves instance row bindings', () => {
    const s = fixture(),
      p = promoteAppDefinition(
        s.source(),
        s.files,
        1,
        'row-title',
        'Components/Title.app-component.json',
        'row-heading',
        'Row heading',
      );
    const files = { ...s.files, [p.operations[0].path]: p.operations[0].text },
      app = JSON.parse(p.operations[1].text);
    expect(find(app, 'row-title').bindings).toEqual({ text: { row: 'name' } });
    expect(p.definition.definition.props?.text).toBe('Heading');
    expect(() => validateAppComposition(JSON.stringify(app), files)).not.toThrow();
  });
  it('validates reused native field presets against each host query and rejects incompatible publication', () => {
    const s = fixture(),
      p = promoteAppDefinition(
        s.source(),
        s.files,
        1,
        'row-amount',
        'Components/Field.app-component.json',
        'amount-field',
        'Amount',
      );
    const files = { ...s.files, [p.operations[0].path]: p.operations[0].text },
      draft = structuredClone(p.definition);
    draft.definition.props!.property = 'missing';
    expect(() =>
      prepareAppDefinition(
        p.operations[1].text,
        files,
        p.operations[0].path,
        JSON.stringify(draft),
        1,
        2,
      ),
    ).toThrow('row query');
  });
});
