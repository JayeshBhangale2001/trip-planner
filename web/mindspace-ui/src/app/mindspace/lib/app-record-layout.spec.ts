import { describe, it, expect } from 'vitest';
import {
  parseRecordLayout,
  recordSlots,
  validateRecordLayout,
  type RecordLayout,
} from './app-record-layout';
import { expenseStarter, prepareAppRecord } from './app-records';
import {
  APP_COMPONENTS,
  appQueries,
  createAppResolver,
  parseAppComposition,
  updateAppNode,
  validateAppComposition,
  type AppNode,
} from './app-composition';
const basic = (): RecordLayout => ({
  columns: 2,
  sections: [
    {
      id: 'main',
      title: 'Essentials',
      fields: [
        { property: 'name', label: 'What happened?', help: 'A clear description.', span: 2 },
        { property: 'amount' },
      ],
    },
  ],
});
function fixture() {
  const starter = expenseStarter(),
    files = Object.fromEntries(starter.files.map((f) => [f.path, f.text]));
  const app = starter.app;
  const resolve = () => createAppResolver(app, files, app.state, appQueries(app, files, app.state));
  return {
    app,
    files,
    resolve,
    validate: () => validateAppComposition(JSON.stringify(app), files),
  };
}
function node(app: ReturnType<typeof fixture>['app'], id: string): AppNode {
  let found!: AppNode;
  const visit = (n: AppNode) => {
    if (n.id === id) found = n;
    Object.values(n.slots ?? {})
      .flat()
      .forEach(visit);
  };
  app.screens.forEach((s) => visit(s.root));
  return found;
}
describe('native record field slots', () => {
  it('preserves declarative sections/order/labels/help without mutating native schema', () => {
    const l = basic();
    expect(parseRecordLayout(l)).toEqual(l);
    expect(recordSlots(l).map((f) => f.property)).toEqual(['name', 'amount']);
    validateRecordLayout(l, ['name', 'amount']);
  });
  it('accepts per-slot date display overrides without changing stored properties', () => {
    const layout: RecordLayout = {
      columns: 1,
      sections: [
        {
          id: 'main',
          fields: [
            {
              property: 'when',
              dateFormat: 'relative',
              includeTime: true,
              timeFormat: 'h:mm A',
              timeZone: 'Asia/Kolkata',
            },
          ],
        },
      ],
    };
    expect(parseRecordLayout(layout)).toEqual(layout);
  });
  it.each([
    null,
    {},
    { ...basic(), columns: '2' },
    { ...basic(), columns: 0 },
    { ...basic(), columns: 4 },
    { ...basic(), columns: 1.5 },
    { ...basic(), sections: [] },
    { ...basic(), unexpected: true },
    { ...basic(), sections: [basic().sections[0], basic().sections[0]] },
    { ...basic(), sections: [{ id: '__proto__', fields: [{ property: 'name' }] }] },
    { ...basic(), sections: [{ id: 'x', fields: [] }] },
    { ...basic(), sections: [{ id: 'x', fields: [{ property: 'name' }, { property: 'name' }] }] },
    { ...basic(), sections: [{ id: 'x', fields: [{ property: 'name', label: ' ' }] }] },
    { ...basic(), sections: [{ id: 'x', fields: [{ property: 'name', label: 'x'.repeat(101) }] }] },
    { ...basic(), sections: [{ id: 'x', fields: [{ property: 'name', help: 'x'.repeat(501) }] }] },
    { ...basic(), sections: [{ id: 'x', fields: [{ property: 'name', span: 3 }] }] },
    { ...basic(), sections: [{ id: 'x', fields: [{ property: 'name', span: 0 }] }] },
    { ...basic(), sections: [{ id: 'x', fields: [{ property: 'name', hidden: true }] }] },
    { ...basic(), sections: [{ id: 'x', fields: [{ property: 'name', dateFormat: 'bogus' }] }] },
    { ...basic(), sections: [{ id: 'x', fields: [{ property: 'name', includeTime: 'yes' }] }] },
    { ...basic(), sections: [{ id: 'x', fields: [{ property: 'name', timeFormat: 'bogus' }] }] },
    { ...basic(), sections: [{ id: 'x', fields: [{ property: 'name', timeZone: 'Not/AZone' }] }] },
  ])('rejects invalid layout metadata: %j', (value) =>
    expect(() => parseRecordLayout(value)).toThrow(),
  );
  it('bounds sections and total slots, with duplicate detection across sections', () => {
    expect(() =>
      parseRecordLayout({
        columns: 1,
        sections: Array.from({ length: 11 }, (_, i) => ({
          id: 's' + i,
          fields: [{ property: 'p' + i }],
        })),
      }),
    ).toThrow();
    expect(() =>
      parseRecordLayout({
        columns: 1,
        sections: [
          { id: 'a', fields: Array.from({ length: 30 }, (_, i) => ({ property: 'p' + i })) },
          { id: 'b', fields: [{ property: 'more' }] },
        ],
      }),
    ).toThrow('30');
    expect(() =>
      parseRecordLayout({
        columns: 1,
        sections: [
          { id: 'a', fields: [{ property: 'name' }] },
          { id: 'b', fields: [{ property: 'name' }] },
        ],
      }),
    ).toThrow('duplicate');
  });
  it('rejects unknown native properties and omitted/extra form action fields', () => {
    expect(() => validateRecordLayout(basic(), ['name'])).toThrow('unavailable');
    expect(() =>
      validateRecordLayout(basic(), ['name', 'amount'], ['name', 'amount', 'notes']),
    ).toThrow('every declared');
    expect(() => validateRecordLayout(basic(), ['name', 'amount'], ['name'])).toThrow(
      'every declared',
    );
  });
  it('supports form layouts only when every action field is mounted, including optional fields', () => {
    const s = fixture(),
      form = node(s.app, 'entry-form');
    const fields = s.app.actions.save.kind === 'save-record' ? s.app.actions.save.fields : [];
    form.recordLayout = {
      columns: 3,
      sections: [{ id: 'all', fields: fields.map((f) => ({ property: f.property })) }],
    };
    expect(s.validate()).toBeTruthy();
    form.recordLayout.sections[0].fields.pop();
    expect(s.validate).toThrow('every declared');
  });
  it('supports independent inherited layouts and reset without changing siblings or definitions', () => {
    const s = fixture();
    s.app.variants['transaction-card'] = {
      base: 'ui.records',
      props: { query: 'transactions' },
      recordLayout: basic(),
    };
    const a: AppNode = { id: 'a', component: 'transaction-card' },
      b: AppNode = {
        id: 'b',
        component: 'transaction-card',
        recordLayout: { columns: 1, sections: [{ id: 'notes', fields: [{ property: 'notes' }] }] },
      };
    expect(s.resolve()(a).recordLayout).toEqual(basic());
    expect(s.resolve()(b).recordLayout?.columns).toBe(1);
    delete b.recordLayout;
    expect(s.resolve()(b).recordLayout).toEqual(basic());
    expect(s.app.variants['transaction-card'].recordLayout).toEqual(basic());
  });
  it('validates layout capability, native references, table ambiguity and JSX replacement', () => {
    const s = fixture(),
      recent = node(s.app, 'recent'),
      table = node(s.app, 'entries');
    recent.recordLayout = basic();
    expect(s.validate()).toBeTruthy();
    recent.recordLayout.sections[0].fields.push({ property: 'missing' });
    expect(s.validate).toThrow('unavailable');
    delete recent.recordLayout;
    node(s.app, 'title').recordLayout = basic();
    expect(s.validate).toThrow('only to native');
    delete node(s.app, 'title').recordLayout;
    table.recordLayout = basic();
    expect(s.validate).toThrow('not both');
    table.props!.fields = '';
    expect(s.validate()).toBeTruthy();
    table.presentation = '<Text>Custom</Text>';
    expect(s.validate).toThrow('layout or a JSX');
  });
  it('strictly parses metadata in nodes and unused variants', () => {
    const s = fixture();
    s.app.variants.bad = { base: 'ui.records', recordLayout: { ...basic(), columns: 99 } };
    expect(() => parseAppComposition(JSON.stringify(s.app))).toThrow('columns');
  });
  it('legacy collections retain their default rendering contract and catalog exposes layout limits', () => {
    const s = fixture();
    expect(s.resolve()(node(s.app, 'recent')).recordLayout).toBeUndefined();
    expect(APP_COMPONENTS['ui.record-form'].recordLayout?.maxFields).toBe(30);
    expect(APP_COMPONENTS['ui.heading'].recordLayout).toBeUndefined();
  });
  it('changes layout locally without altering action fields, record inputs or native validation', () => {
    const s = fixture(),
      action = s.app.actions.save;
    if (action.kind !== 'save-record') throw Error('fixture');
    const layout = {
      columns: 2,
      sections: [
        {
          id: 'all',
          fields: [...action.fields]
            .reverse()
            .map((f) => ({ property: f.property, label: 'Display ' + f.property })),
        },
      ],
    };
    const changed = updateAppNode(s.app, 'entry-form', (n) => {
      n.recordLayout = layout;
    });
    const values = {
      name: 'Training',
      date: '2026-11-29',
      amount: 12,
      fee: 0,
      currency: 'INR',
      category: 'Health',
      paid: false,
      notes: 'Exact text',
    };
    const op = prepareAppRecord(
      JSON.stringify(changed),
      s.files,
      2,
      { action: 'save', id: 'one', mode: 'create', values, state: {} },
      '2026-11-29T12:00:00Z',
    );
    expect(JSON.parse(op.text).rows[0].values).toEqual(values);
    expect(changed.actions).toEqual(s.app.actions);
    expect(node(s.app, 'entry-form').recordLayout).toBeUndefined();
    expect(() =>
      prepareAppRecord(
        JSON.stringify(changed),
        s.files,
        2,
        { action: 'save', id: 'two', mode: 'create', values: { ...values, amount: -1 }, state: {} },
        '2026-11-29T12:00:00Z',
      ),
    ).toThrow('range');
  });
});
