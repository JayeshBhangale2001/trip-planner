import { describe, it, expect } from 'vitest';
import {
  expenseStarter,
  prepareAppRecord,
  readRecordDraft,
  type AppRecordChange,
} from './app-records';
import { queryRelationOptions, appRecordFormatter } from './app-relations';
import { validateAppComposition, appQueries } from './app-composition';
const now = '2026-11-28T10:00:00Z';
function fixture() {
  const s = expenseStarter(),
    path = s.app.queries.transactions.path,
    target = 'App/People.database.json';
  const files = Object.fromEntries(s.files.map((f) => [f.path, f.text])),
    db = JSON.parse(files[path]);
  db.properties.push({ id: 'people', name: 'People', type: 'relation', database: target });
  s.app.state.availability = 'Active';
  s.app.queries.people = {
    path: target,
    filters: [{ property: 'status', state: 'availability' }],
    sorts: [{ property: 'name', direction: 'asc' }],
    limit: 2,
  };
  if (s.app.actions.save.kind !== 'save-record') throw Error('fixture');
  s.app.actions.save.fields.push({
    property: 'people',
    query: 'people',
    maxItems: 2,
    required: true,
  });
  const people = {
    version: 1,
    name: 'People',
    properties: [
      { id: 'name', name: 'Name', type: 'title' },
      { id: 'status', name: 'Status', type: 'select', options: ['Active', 'Archived'] },
    ],
    rows: ['Ada', 'Bruno', 'Chloe', 'Dee', 'Excluded'].map((name, i) => ({
      id: 'person-' + i,
      values: { name, status: i === 4 ? 'Archived' : 'Active' },
      created: now,
      updated: now,
    })),
    views: [{ id: 'all', name: 'All', type: 'table', filters: [], filterMode: 'and', sorts: [] }],
    templates: [],
  };
  files[path] = JSON.stringify(db);
  files[target] = JSON.stringify(people);
  return { s, app: s.app, path, target, files, db, people, source: () => JSON.stringify(s.app) };
}
function change(ids: unknown): AppRecordChange {
  return {
    action: 'save',
    mode: 'create',
    id: 'expense-one',
    state: { currency: 'INR' },
    values: {
      name: 'Lunch',
      date: '2026-11-28',
      amount: 20,
      fee: 0,
      currency: 'INR',
      category: 'Food',
      paid: false,
      notes: '',
      people: ids as any,
    },
  };
}
describe('relation-aware application records', () => {
  it('searches the scoped target by title and pages independently of app state', () => {
    const s = fixture();
    expect(() => validateAppComposition(s.source(), s.files)).not.toThrow();
    const first = queryRelationOptions(s.source(), s.files, {}, 'save', 'people');
    expect(first).toMatchObject({ count: 4, page: 0, pageCount: 2, maxItems: 2, required: true });
    expect(first.options.map((o) => o.title)).toEqual(['Ada', 'Bruno']);
    expect(
      queryRelationOptions(s.source(), s.files, {}, 'save', 'people', '', 1).options.map(
        (o) => o.title,
      ),
    ).toEqual(['Chloe', 'Dee']);
    expect(
      queryRelationOptions(s.source(), s.files, {}, 'save', 'people', 'CHL').options.map(
        (o) => o.id,
      ),
    ).toEqual(['person-2']);
    expect(
      queryRelationOptions(s.source(), s.files, {}, 'save', 'people', 'zz', 9999),
    ).toMatchObject({ count: 0, page: 0, options: [] });
    expect(s.app.state.availability).toBe('Active');
  });
  it('saves ID arrays selected beyond the target display limit and preserves target data', () => {
    const s = fixture(),
      before = s.files[s.target],
      op = prepareAppRecord(s.source(), s.files, 1, change(['person-3', 'person-0']), now);
    expect(JSON.parse(op.text).rows[0].values.people).toEqual(['person-3', 'person-0']);
    expect(s.files[s.target]).toBe(before);
  });
  it.each(
    [
      [],
      ['missing'],
      ['person-4'],
      ['person-0', 'person-0'],
      ['person-0', 'person-1', 'person-2'],
      [['person-0']],
      null,
      'person-0',
      [1],
    ].map((ids) => ({ ids })),
  )('rejects invalid selection $ids', ({ ids }) => {
    const s = fixture();
    expect(() => prepareAppRecord(s.source(), s.files, 1, change(ids), now)).toThrow();
    expect(JSON.parse(s.files[s.path]).rows).toEqual([]);
  });
  it('allows optional clearing and enforces the single-record limit', () => {
    const s = fixture();
    if (s.app.actions.save.kind !== 'save-record') throw Error('fixture');
    const f = s.app.actions.save.fields.at(-1)!;
    f.required = false;
    f.maxItems = 1;
    expect(
      JSON.parse(prepareAppRecord(s.source(), s.files, 1, change([]), now).text).rows[0].values
        .people,
    ).toEqual([]);
    expect(() =>
      prepareAppRecord(s.source(), s.files, 1, change(['person-0', 'person-1']), now),
    ).toThrow('distinct');
  });
  it('rechecks deletion and changed query scope before preparation', () => {
    const s = fixture();
    s.people.rows = s.people.rows.filter((p) => p.id !== 'person-0');
    s.files[s.target] = JSON.stringify(s.people);
    expect(() => prepareAppRecord(s.source(), s.files, 1, change(['person-0']), now)).toThrow(
      'unavailable',
    );
    expect(() =>
      prepareAppRecord(
        s.source(),
        s.files,
        1,
        { ...change(['person-1']), state: { availability: 'Archived' } },
        now,
      ),
    ).toThrow('outside');
  });
  it('requires explicit target queries, matching database paths and relation-only metadata', () => {
    const s = fixture();
    if (s.app.actions.save.kind !== 'save-record') throw Error('fixture');
    const f = s.app.actions.save.fields.at(-1)!;
    f.query = 'transactions';
    expect(() => validateAppComposition(s.source(), s.files)).toThrow('target');
    delete f.query;
    expect(() => validateAppComposition(s.source(), s.files)).toThrow('target');
    f.query = 'people';
    s.app.actions.save.fields[0].maxItems = 2;
    expect(() => validateAppComposition(s.source(), s.files)).toThrow('Relation options');
  });
  it('enforces option request bounds and field identity', () => {
    const s = fixture();
    for (const [action, property, search, page] of [
      ['remove', 'people', '', 0],
      ['save', 'amount', '', 0],
      ['save', 'people', 'x'.repeat(201), 0],
      ['save', 'people', '', -1],
      ['save', 'people', '', 0.5],
    ] as const)
      expect(() =>
        queryRelationOptions(s.source(), s.files, {}, action, property, search, page),
      ).toThrow();
  });
  it('keeps relation ID drafts scoped to relation fields and rejects malformed drafts', () => {
    const s = fixture();
    if (s.app.actions.save.kind !== 'save-record') throw Error('fixture');
    const fields = s.app.actions.save.fields,
      d = {
        id: 'expense',
        values: change(['person-2']).values,
        base: { app: 1, data: 1 },
        attempted: false,
      };
    expect(readRecordDraft(JSON.stringify(d), fields)?.values.people).toEqual(['person-2']);
    for (const bad of [
      { ...d.values, people: 'person-0' },
      { ...d.values, people: ['p', 'p'] },
      { ...d.values, name: ['p'] },
    ])
      expect(() => readRecordDraft(JSON.stringify({ ...d, values: bad }), fields)).toThrow(
        'schema',
      );
  });
  it('displays native titles, renamed values and missing targets without altering stored IDs', () => {
    const s = fixture(),
      op = prepareAppRecord(s.source(), s.files, 1, change(['person-0']), now);
    s.files[s.path] = op.text;
    const q = appQueries(s.app, s.files, s.app.state).transactions;
    expect(appRecordFormatter(s.app, s.files).value(q, 'people', ['person-0'])).toBe('Ada');
    s.people.rows[0].values.name = 'Ada renamed';
    s.files[s.target] = JSON.stringify(s.people);
    expect(appRecordFormatter(s.app, s.files).value(q, 'people', ['person-0'])).toBe('Ada renamed');
    s.people.rows.shift();
    s.files[s.target] = JSON.stringify(s.people);
    expect(appRecordFormatter(s.app, s.files).value(q, 'people', ['person-0'])).toContain(
      'Unavailable',
    );
    expect(JSON.parse(s.files[s.path]).rows[0].values.people).toEqual(['person-0']);
  });
  it('bounds oversized label sources before attempting to parse them', () => {
    const s = fixture(),
      q = appQueries(s.app, s.files, s.app.state).transactions;
    expect(() =>
      queryRelationOptions(s.source(), s.files, null as any, 'save', 'people'),
    ).toThrow();
    s.files[s.target] = 'x'.repeat(2000001);
    expect(() => appRecordFormatter(s.app, s.files).value(q, 'people', ['person-0'])).toThrow(
      'bounds',
    );
  });
  it('does not read labels from undeclared database paths', () => {
    const s = fixture();
    delete s.app.queries.people;
    const q = appQueries(s.app, s.files, s.app.state).transactions;
    expect(appRecordFormatter(s.app, s.files).value(q, 'people', ['person-0'])).toContain(
      'Unavailable',
    );
  });
});
