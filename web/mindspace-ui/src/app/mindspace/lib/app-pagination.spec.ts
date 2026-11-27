import { describe, it, expect } from 'vitest';
import {
  appQueries,
  appState,
  updateAppState,
  queryAppRecords,
  validateAppComposition,
  parseAppComposition,
  type AppComposition,
} from './app-composition';
import { expenseStarter, prepareAppRecord } from './app-records';
function fixture(count = 5) {
  const s = expenseStarter(),
    path = s.app.queries.transactions.path,
    files = Object.fromEntries(s.files.map((f) => [f.path, f.text]));
  const db = JSON.parse(files[path]);
  db.rows = Array.from({ length: count }, (_, i) => ({
    id: 'item-' + String(i + 1).padStart(2, '0'),
    created: '2026-11-27',
    updated: '2026-11-27',
    values: {
      name: 'Item ' + (i + 1),
      date: '2026-11-27',
      amount: i + 1,
      fee: 0,
      currency: i === 4 ? 'USD' : 'INR',
      category: 'Food',
      paid: false,
      notes: '',
    },
  }));
  s.app.queries.transactions.limit = 2;
  files[path] = JSON.stringify(db);
  return { app: s.app, files, path, db, source: () => JSON.stringify(s.app) };
}
describe('composable query pagination', () => {
  it('slices sorted rows while count and calculated sum include all matches', () => {
    const s = fixture(),
      a = appQueries(s.app, s.files, s.app.state).transactions,
      b = appQueries(s.app, s.files, { ...s.app.state, page: 1 }).transactions;
    expect(a.rows.map((r) => r.id)).toEqual(['item-01', 'item-02']);
    expect(b.rows.map((r) => r.id)).toEqual(['item-03', 'item-04']);
    expect(a.count).toBe(4);
    expect(a.sum).toBe(10);
    expect(b.sum).toBe(10);
    expect(b).toMatchObject({ page: 1, pageCount: 2, offset: 2, limit: 2 });
  });
  it('clamps large pages and defines one empty page without losing totals', () => {
    const s = fixture(),
      last = appQueries(s.app, s.files, { ...s.app.state, page: 9999 }).transactions;
    expect(last.page).toBe(1);
    expect(last.rows).toHaveLength(2);
    const empty = appQueries(s.app, s.files, {
      ...s.app.state,
      currency: 'EUR',
      page: 8,
    }).transactions;
    expect(empty).toMatchObject({ count: 0, sum: 0, page: 0, pageCount: 1, offset: 0, rows: [] });
  });
  it('clamps after the last page shrinks', () => {
    const s = fixture(4);
    s.db.rows.pop();
    s.db.rows.pop();
    s.files[s.path] = JSON.stringify(s.db);
    expect(appQueries(s.app, s.files, { ...s.app.state, page: 1 }).transactions).toMatchObject({
      page: 0,
      count: 2,
      sum: 3,
      offset: 0,
    });
  });
  it.each([-1, 0.5, 10000, Infinity, '1', null])('rejects invalid page state %s', (page) => {
    const s = fixture();
    expect(() => appState(s.app, { page } as any)).toThrow();
    s.app.state.page = page as any;
    expect(() => parseAppComposition(s.source())).toThrow();
  });
  it('requires declared numeric pagination state and validates paging actions', () => {
    const s = fixture();
    s.app.queries.transactions.pageState = 'missing';
    expect(() => parseAppComposition(s.source())).toThrow('Pagination');
    s.app.queries.transactions.pageState = 'page';
    s.app.actions.bad = { kind: 'set-state', state: 'page', value: -1 };
    expect(() => parseAppComposition(s.source())).toThrow('Pagination');
  });
  it('resets affected query pages when a filter changes and preserves unrelated pages', () => {
    const s = fixture();
    s.app.state.otherPage = 2;
    s.app.queries.other = { path: s.path, pageState: 'otherPage', limit: 1 };
    const current = { ...s.app.state, page: 1 };
    expect(updateAppState(s.app, current, 'currency', 'USD')).toMatchObject({
      page: 0,
      otherPage: 2,
      currency: 'USD',
    });
    expect(updateAppState(s.app, current, 'selected', 'item-01').page).toBe(1);
    expect(updateAppState(s.app, current, 'currency', 'INR').page).toBe(1);
    expect(current).toMatchObject({ page: 1, currency: 'INR' });
  });
  it('shares one page state across multiple collections and resolves sort ties deterministically', () => {
    const s = fixture();
    s.app.queries.second = { ...s.app.queries.transactions };
    s.db.rows.reverse();
    s.files[s.path] = JSON.stringify(s.db);
    const q = appQueries(s.app, s.files, { ...s.app.state, page: 1 });
    expect(q.transactions.rows.map((r) => r.id)).toEqual(['item-03', 'item-04']);
    expect(q.second.rows).toEqual(q.transactions.rows);
  });
  it('uses runtime-independent text ordering and record-identity ties', () => {
    const s = fixture(4);
    s.app.queries.transactions.sorts = [{ property: 'name', direction: 'asc' }];
    s.db.rows.forEach((row: any, i: number) => {
      row.id = ['b', 'B', 'b-', 'Z'][i];
      row.values.name = ['a', 'A', 'a-', 'Z'][i];
    });
    s.files[s.path] = JSON.stringify(s.db);
    expect(
      appQueries(s.app, s.files, s.app.state).transactions.rows.map((r) => r.values['name']),
    ).toEqual(['A', 'Z']);
    s.app.queries.transactions.sorts = [{ property: 'date', direction: 'asc' }];
    expect(appQueries(s.app, s.files, s.app.state).transactions.rows.map((r) => r.id)).toEqual([
      'B',
      'Z',
    ]);
  });
  it('projects a selected record outside the page without leaking rows outside filters', () => {
    const s = fixture();
    const r = queryAppRecords(s.source(), s.files, 'transactions', { page: 1 }, 'item-01');
    expect(r.recordId).toBe('item-01');
    expect(r.rows.map((r) => r.id)).toEqual(['item-01']);
    expect(r.count).toBe(4);
    expect(queryAppRecords(s.source(), s.files, 'transactions', {}, 'item-05').rows).toEqual([]);
  });
  it('keeps mutations in query scope independently of the visible page', () => {
    const s = fixture(),
      op = prepareAppRecord(
        s.source(),
        s.files,
        1,
        {
          action: 'remove',
          id: 'item-01',
          mode: 'delete',
          values: {},
          state: { ...s.app.state, page: 1 },
        },
        '2026-11-27T12:00:00Z',
      );
    const q = queryAppRecords(s.source(), { ...s.files, [s.path]: op.text }, 'transactions', {
      page: 1,
    });
    expect(q).toMatchObject({ count: 3, sum: 9, page: 1 });
    expect(() =>
      prepareAppRecord(
        s.source(),
        s.files,
        1,
        {
          action: 'remove',
          id: 'item-05',
          mode: 'delete',
          values: {},
          state: { page: 1, currency: 'INR' },
        },
        '2026-11-27T12:00:00Z',
      ),
    ).toThrow('outside');
  });
  it('rejects unknown queries, malformed state and invalid identities', () => {
    const s = fixture();
    expect(() => queryAppRecords(s.source(), s.files, 'missing')).toThrow('Unknown');
    for (const state of [{ unknown: 1 }, [], null, { currency: 2 }, { page: -1 }])
      expect(() => queryAppRecords(s.source(), s.files, 'transactions', state as any)).toThrow();
    expect(() => queryAppRecords(s.source(), s.files, 'transactions', {}, '../bad')).toThrow(
      'identity',
    );
  });
  it('keeps existing unpaged app queries on the first bounded slice', () => {
    const s = fixture();
    delete s.app.queries.transactions.pageState;
    // Remove pager instances, leaving the existing list/table contracts unchanged.
    const walk = (n: any) => {
      for (const key of Object.keys(n.slots ?? {})) {
        n.slots[key] = n.slots[key].filter((c: any) => c.component !== 'ui.pagination');
        n.slots[key].forEach(walk);
      }
    };
    s.app.screens.forEach((screen) => walk(screen.root));
    expect(validateAppComposition(s.source(), s.files)).toBeTruthy();
    expect(appQueries(s.app, s.files, { ...s.app.state, page: 2 }).transactions.page).toBe(0);
  });
  it('rejects a pager bound to an unpaged query', () => {
    const s = fixture();
    delete s.app.queries.transactions.pageState;
    expect(() => validateAppComposition(s.source(), s.files)).toThrow('pageState');
  });
});
