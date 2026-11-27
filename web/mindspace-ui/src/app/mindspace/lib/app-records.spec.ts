import { describe, it, expect } from 'vitest';
import {
  expenseStarter,
  prepareAppRecord,
  recordValues,
  readRecordDraft,
  type AppRecordChange,
} from './app-records';
import { appQueries, validateAppComposition } from './app-composition';
const now = '2026-11-27T10:00:00Z';
const values = {
  name: 'Train',
  date: '2026-11-27',
  amount: 100,
  fee: 5,
  currency: 'INR',
  category: 'Travel',
  paid: false,
  notes: 'Window seat',
};
const setup = () => {
  const s = expenseStarter();
  return {
    ...s,
    source: JSON.stringify(s.app),
    data: Object.fromEntries(s.files.map((f) => [f.path, f.text])),
    path: s.app.queries.transactions.path,
  };
};
const create = (override: Partial<AppRecordChange> = {}): AppRecordChange => ({
  action: 'save',
  id: 'one',
  mode: 'create',
  values: { ...values },
  state: { currency: 'INR', selected: '' },
  ...override,
});
describe('generic record applications', () => {
  it('expense template is a stored composition of shared components with empty data', () => {
    const s = setup();
    expect(() => validateAppComposition(s.source, s.data)).not.toThrow();
    expect(JSON.parse(s.data[s.path]).rows).toEqual([]);
  });
  it('creates records and computes native formulas without materializing them', () => {
    const s = setup(),
      op = prepareAppRecord(s.source, s.data, 1, create(), now),
      db = JSON.parse(op.text);
    expect(db.rows[0].values).toEqual(values);
    expect(db.rows[0].values.total).toBeUndefined();
    const q = appQueries(s.app, { ...s.data, [s.path]: op.text }, s.app.state).transactions;
    expect(q.sum).toBe(105);
    expect(q.rows[0].values.total).toBe(105);
    expect(op.expectedRevision).toBe(1);
  });
  it('edits preserve identity page links and unrelated native fields', () => {
    const s = setup();
    let op = prepareAppRecord(s.source, s.data, 1, create(), now);
    const db = JSON.parse(op.text);
    db.rows[0].page = 'Notes/Trip.md';
    db.rows[0].templateBody = 'Preserved rich content';
    const next = prepareAppRecord(
      s.source,
      { ...s.data, [s.path]: JSON.stringify(db) },
      2,
      create({ mode: 'update', values: { ...values, amount: 200 } }),
      now,
    );
    const row = JSON.parse(next.text).rows[0];
    expect(row.id).toBe('one');
    expect(row.page).toBe('Notes/Trip.md');
    expect(row.templateBody).toBe('Preserved rich content');
    expect(row.values.amount).toBe(200);
  });
  it('delete removes only selected record and is bound to its declared query', () => {
    const s = setup(),
      one = prepareAppRecord(s.source, s.data, 1, create(), now);
    const two = prepareAppRecord(
      s.source,
      { ...s.data, [s.path]: one.text },
      2,
      create({ id: 'two' }),
      now,
    );
    expect(() =>
      prepareAppRecord(
        s.source,
        { ...s.data, [s.path]: two.text },
        3,
        create({ action: 'remove', mode: 'delete', state: { currency: 'USD' } }),
        now,
      ),
    ).toThrow('outside');
    const removed = prepareAppRecord(
      s.source,
      { ...s.data, [s.path]: two.text },
      3,
      create({ action: 'remove', mode: 'delete', values: {} }),
      now,
    );
    expect(JSON.parse(removed.text).rows.map((r: { id: string }) => r.id)).toEqual(['two']);
  });
  it.each([
    { name: '' },
    { amount: -1 },
    { amount: Infinity },
    { date: '2026-02-30' },
    { currency: 'BAD' },
    { paid: 'yes' },
    { total: 999 },
  ])('validates field metadata and never mutates source %j', (bad) => {
    const s = setup(),
      before = JSON.stringify(s.data);
    expect(() =>
      prepareAppRecord(
        s.source,
        s.data,
        1,
        create({ values: { ...values, ...bad } as AppRecordChange['values'] }),
        now,
      ),
    ).toThrow();
    expect(JSON.stringify(s.data)).toBe(before);
  });
  it('rejects action and mode substitution, stale identities and missing fields', () => {
    const s = setup();
    expect(() => prepareAppRecord(s.source, s.data, 1, create({ action: 'remove' }), now)).toThrow(
      'operation',
    );
    expect(() => prepareAppRecord(s.source, s.data, 1, create({ mode: 'update' }), now)).toThrow(
      'no longer',
    );
    expect(() => prepareAppRecord(s.source, s.data, 0, create(), now)).toThrow('revision');
    expect(() =>
      prepareAppRecord(s.source, s.data, 1, create({ values: { name: 'Only' } }), now),
    ).toThrow('Missing');
  });
  it('mutates a scoped record beyond the display limit', () => {
    const s = setup(),
      db = JSON.parse(s.data[s.path]);
    db.rows = Array.from({ length: 75 }, (_, i) => ({
      id: 'row-' + i,
      created: now,
      updated: now,
      values: { ...values, name: 'Expense ' + i },
    }));
    s.data[s.path] = JSON.stringify(db);
    expect(appQueries(s.app, s.data, s.app.state).transactions.rows).toHaveLength(50);
    const app = {
      ...s.app,
      queries: { ...s.app.queries, secondary: { ...s.app.queries.transactions, limit: 1 } },
    };
    const scoped = appQueries(app, s.data, s.app.state, { query: 'transactions', id: 'row-74' });
    expect(scoped.transactions.rows.map((row) => row.id)).toEqual(['row-74']);
    expect(scoped.secondary.rows).toHaveLength(1);
    const op = prepareAppRecord(
      s.source,
      s.data,
      1,
      create({ id: 'row-74', mode: 'update', values: { ...values, name: 'Last expense' } }),
      now,
    );
    expect(JSON.parse(op.text).rows[74].values.name).toBe('Last expense');
  });
  it('saved records must remain inside the action query scope', () => {
    const s = setup();
    expect(() =>
      prepareAppRecord(
        s.source,
        s.data,
        1,
        create({ values: { ...values, currency: 'USD' } }),
        now,
      ),
    ).toThrow('match');
  });
  it('supports calculated sorting and currency-isolated summaries', () => {
    const s = setup();
    const a = prepareAppRecord(s.source, s.data, 1, create(), now);
    const b = prepareAppRecord(
      s.source,
      { ...s.data, [s.path]: a.text },
      2,
      create({ id: 'two', values: { ...values, amount: 20, date: '2026-11-26' } }),
      now,
    );
    const c = prepareAppRecord(
      s.source,
      { ...s.data, [s.path]: b.text },
      3,
      create({
        id: 'three',
        state: { currency: 'USD' },
        values: { ...values, currency: 'USD', amount: 500 },
      }),
      now,
    );
    const q = appQueries(s.app, { ...s.data, [s.path]: c.text }, s.app.state).transactions;
    expect(q.count).toBe(2);
    expect(q.sum).toBe(130);
    expect(q.rows.map((r) => r.id)).toEqual(['one', 'two']);
  });
  it('validates reusable form wiring and blocks computed field editing', () => {
    const s = setup();
    s.app.actions.save = {
      kind: 'save-record',
      query: 'transactions',
      fields: [{ property: 'name' }, { property: 'total' }],
    };
    expect(() => validateAppComposition(JSON.stringify(s.app), s.data)).toThrow('specialized');
  });
  it('rejects malformed query and field contracts with useful errors', () => {
    const s = setup();
    expect(() =>
      validateAppComposition(JSON.stringify({ ...s.app, queries: { transactions: null } }), s.data),
    ).toThrow('Invalid app query');
    for (const fields of [
      [{ property: 'name' }, { property: 'name' }],
      [{ property: 'amount', min: 5, max: 1 }],
      [{ property: 'amount', min: '0' }],
    ]) {
      expect(() =>
        validateAppComposition(
          JSON.stringify({
            ...s.app,
            actions: { save: { kind: 'save-record', query: 'transactions', fields } },
          }),
          s.data,
        ),
      ).toThrow();
    }
  });
  it('validates durable draft schema and captured revisions', () => {
    const s = setup(),
      action = s.app.actions.save;
    if (action.kind !== 'save-record') throw Error('fixture');
    const d = { id: 'stable-id', values, base: { app: 1, data: 2 }, attempted: true };
    expect(readRecordDraft(JSON.stringify(d), action.fields)?.id).toBe('stable-id');
    expect(() =>
      readRecordDraft(JSON.stringify({ ...d, values: { ...values, injected: 5 } }), action.fields),
    ).toThrow('schema');
    expect(() =>
      readRecordDraft(JSON.stringify({ ...d, base: { app: 0, data: 1 } }), action.fields),
    ).toThrow('schema');
  });
});
