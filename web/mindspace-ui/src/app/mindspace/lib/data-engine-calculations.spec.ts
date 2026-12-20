import { describe, expect, it } from 'vitest';
import {
  csvExport,
  databaseEvaluator,
  formatSummaryValue,
  newDatabase,
  newRow,
  newView,
  viewGroupSubtotals,
  viewSummaries,
  visibleRows,
  type Cell,
  type DbRow,
} from './database';
import { formatFormula } from './formula';

// Pins the Slice 1 split (spec A1912812 §3 calculations): summary *display*
// rounds through formatSummaryValue, while the stored/computed value behind
// it — and every full-precision path (formula cells, sort, CSV export) —
// keeps full precision through formatFormula / raw numbers.
describe('summary display rounding vs full-precision values', () => {
  it('formatSummaryValue rounds binary float noise; formatFormula does not', () => {
    expect(formatSummaryValue(110.56479999999999)).toBe('110.5648');
    expect(formatFormula(110.56479999999999)).toBe('110.56479999999999');
    expect(formatSummaryValue(306.62260000000003)).toBe('306.6226');
    expect(formatFormula(306.62260000000003)).toBe('306.62260000000003');
    expect(formatSummaryValue(1 / 3)).toBe('0.333333');
    expect(formatFormula(1 / 3)).toBe('0.3333333333333333');
    expect(formatSummaryValue(null)).toBe('—');
    expect(formatFormula(null)).toBe('');
    expect(formatSummaryValue(4)).toBe('4');
  });

  const row = (id: string, values: DbRow['values']): DbRow => ({
    id,
    values,
    created: '2026-01-01T00:00:00.000Z',
    updated: '2026-01-01T00:00:00.000Z',
  });
  const byValue = (r: DbRow, id: string): Cell => ({ value: r.values[id] ?? null });

  it('viewSummaries keeps the raw sum; only the display label is rounded', () => {
    const view = newView();
    view.summaries = [{ id: 's', property: 'price', aggregate: 'sum' }];
    const rows = [row('r1', { price: 0.1 }), row('r2', { price: 0.2 })];
    const [sum] = viewSummaries(view, rows, byValue);
    expect(sum!.value).toBe(0.30000000000000004);
    expect(sum!.values).toBe(2);
    expect(formatSummaryValue(sum!.value)).toBe('0.3');
    expect(formatFormula(sum!.value)).toBe('0.30000000000000004');
  });

  it('viewSummaries ignores error cells even when they carry a number', () => {
    const view = newView();
    view.summaries = [{ id: 's', property: 'price', aggregate: 'sum' }];
    const rows = [row('ok', { price: 10 }), row('bad', { price: 999 })];
    const cell = (r: DbRow, id: string): Cell =>
      r.id === 'bad' ? { value: 999, error: 'boom' } : byValue(r, id);
    const [sum] = viewSummaries(view, rows, cell);
    expect(sum!.value).toBe(10);
    expect(sum!.values).toBe(1);
  });

  it('group subtotals keep full precision per group', () => {
    const view = newView();
    view.groupSubtotals = [{ id: 's', property: 'price', aggregate: 'sum' }];
    const rows = [
      row('r1', { price: 0.1, grp: 'A' }),
      row('r2', { price: 0.2, grp: 'A' }),
      row('r3', { price: 110.56479999999999, grp: 'B' }),
    ];
    const out = viewGroupSubtotals(view, rows, byValue, (r) => String(r.values['grp']));
    expect(out.map((g) => [g.key, g.summaries[0]!.value])).toEqual([
      ['A', 0.30000000000000004],
      ['B', 110.56479999999999],
    ]);
    expect(formatSummaryValue(out[1]!.summaries[0]!.value)).toBe('110.5648');
  });

  it('numeric sort orders by the raw value, not the rounded display text', () => {
    const db = newDatabase('Calc');
    db.properties.push({ id: 'price', name: 'Price', type: 'number' });
    const hi = newRow(db);
    hi.values['price'] = 1.0000004;
    const lo = newRow(db);
    lo.values['price'] = 1.0000001;
    db.rows.push(hi, lo);
    const evaluate = databaseEvaluator(() => db);
    const cellFor = (r: DbRow, id: string) => evaluate('Calc.database.json', db, r, id);
    // Both display as "1" at summary precision, yet raw order must hold.
    expect(formatSummaryValue(hi.values['price'] as number)).toBe(
      formatSummaryValue(lo.values['price'] as number),
    );
    const view = newView();
    view.sorts = [{ property: 'price', direction: 'asc' }];
    expect(visibleRows(db, view, cellFor).map((r) => r.id)).toEqual([lo.id, hi.id]);
  });

  it('CSV export writes the full-precision cell value, not the rounded summary label', () => {
    const db = newDatabase('Calc');
    db.properties.push({ id: 'price', name: 'Price', type: 'number' });
    const r = newRow(db);
    r.values['price'] = 110.56479999999999;
    db.rows.push(r);
    const evaluate = databaseEvaluator(() => db);
    const csv = csvExport(db, (rowArg, id) => evaluate('Calc.database.json', db, rowArg, id), [r]);
    expect(csv).toContain('110.56479999999999');
  });
});
