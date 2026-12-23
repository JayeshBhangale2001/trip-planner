import { describe, it, expect } from 'vitest';
import {
  cellMatches,
  csvExport,
  databaseEvaluator,
  formatRulesForCell,
  formatRulesForRow,
  formatSummaryValue,
  formatDateValue,
  formatNumberValue,
  groupKeysForValue,
  operatorsForProperty,
  newDatabase,
  newRow,
  newView,
  parseCell,
  parseCsv,
  parseDatabase,
  safeVaultPath,
  resolveFormat,
  serializeDatabase,
  viewSummaries,
  viewGroupSubtotals,
  validateCellValue,
  validateCsvTable,
  validateDatabaseRow,
  visibleRows,
  layoutWriteTarget,
  resolveLayoutScope,
  resolveViewLayout,
  type DbFilterGroup,
  type DbFormatRule,
  type DbProperty,
  type DbSummary,
} from './database';
function setup() {
  const db = newDatabase('Trips');
  db.properties.push(
    { id: 'price', name: 'Price', type: 'number' },
    { id: 'qty', name: 'Qty', type: 'number' },
    { id: 'total', name: 'Total', type: 'formula', formula: 'prop("Price") * prop("Qty")' },
  );
  const row = newRow(db);
  row.values['price'] = 12;
  row.values['qty'] = 3;
  db.rows.push(row);
  const evaluate = databaseEvaluator(() => db);
  return { db, row, cell: (id: string) => evaluate('Trips.database.json', db, row, id) };
}
describe('database data, calculations and views', () => {
  it('roundtrips versioned data, stable IDs and extensions', () => {
    const { db } = setup();
    expect(parseDatabase(serializeDatabase(db))).toEqual(db);
  });
  it.each(['{}', '{', '{"version":2}'])('rejects unsupported data %s', (s) =>
    expect(() => parseDatabase(s)).toThrow(),
  );
  it('rejects duplicate IDs/names and invalid types', () => {
    const { db } = setup();
    db.properties.push(db.properties[0]!);
    expect(() => parseDatabase(serializeDatabase(db))).toThrow();
  });
  it('rejects invalid view filters rather than crashing the view', () => {
    const { db } = setup();
    (db.views[0]!.filters as unknown[]) = [{}];
    expect(() => parseDatabase(serializeDatabase(db))).toThrow();
  });
  it('evaluates formulas and system fields', () => {
    const { db, row, cell } = setup();
    expect(cell('total').value).toBe(36);
    db.properties.push({ id: 'created', name: 'Created', type: 'created' });
    expect(cell('created').value).toBe(row.created);
  });
  it('reports unknown properties and cycles', () => {
    const { db, cell } = setup();
    db.properties.push(
      { id: 'bad', name: 'Bad', type: 'formula', formula: 'prop("Missing")' },
      { id: 'cycle', name: 'Cycle', type: 'formula', formula: 'prop("Cycle")' },
    );
    expect(cell('bad').error).toContain('Unknown');
    expect(cell('cycle').error).toContain('Circular');
  });
  it('rolls up a relation, ignores dangling rows, and detects cross-database cycles', () => {
    const { db, row } = setup(),
      related = newDatabase('Related'),
      r = newRow(related);
    related.rows.push(r);
    related.properties.push({ id: 'amount', name: 'Amount', type: 'number' });
    r.values['amount'] = 50;
    db.properties.push(
      { id: 'rel', name: 'Related', type: 'relation', database: 'Related.database.json' },
      {
        id: 'roll',
        name: 'Sum',
        type: 'rollup',
        relation: 'rel',
        target: 'amount',
        aggregate: 'sum',
      },
    );
    row.values['rel'] = [r.id, 'deleted'];
    const cell = databaseEvaluator((path) => (path === 'Related.database.json' ? related : db));
    expect(cell('Trips.database.json', db, row, 'roll').value).toBe(50);
    related.properties.push({
      id: 'back',
      name: 'Back',
      type: 'relation',
      database: 'Trips.database.json',
    });
    r.values['back'] = [row.id];
    related.properties.find((p) => p.id === 'amount')!.type = 'rollup';
    Object.assign(
      related.properties.find((p) => p.id === 'amount')!,
      { relation: 'back', target: 'roll', aggregate: 'sum' },
    );
    const cyclic = databaseEvaluator((path) => (path === 'Related.database.json' ? related : db));
    expect(cyclic('Trips.database.json', db, row, 'roll').error).toContain('Circular');
  });
  it('relations cannot cross vault paths', () => {
    const { db, row } = setup();
    db.properties.push(
      { id: 'rel', name: 'Rel', type: 'relation', database: '../Other/secret.database.json' },
      { id: 'roll', name: 'Roll', type: 'rollup', relation: 'rel', aggregate: 'count' },
    );
    const cell = databaseEvaluator(() => {
      throw Error('must not look up');
    });
    expect(cell('a', db, row, 'roll').error).toContain('Choose');
  });
  it('filters AND/OR then applies stable numeric sorting', () => {
    const { db, row } = setup();
    const other = newRow(db);
    other.values['price'] = 5;
    other.values['qty'] = 2;
    db.rows.push(other);
    const view = newView();
    const evaluate = databaseEvaluator(() => db),
      cell = (r: typeof row, id: string) => evaluate('db', db, r, id);
    view.filters = [
      { property: 'price', operator: 'gt', value: '10' },
      { property: 'qty', operator: 'equals', value: '2' },
    ];
    expect(visibleRows(db, view, cell)).toHaveLength(0);
    view.filterMode = 'or';
    expect(visibleRows(db, view, cell)).toHaveLength(2);
    view.sorts = [{ property: 'price', direction: 'asc' }];
    expect(visibleRows(db, view, cell)[0]!.id).toBe(other.id);
    view.search = '36';
    expect(visibleRows(db, view, cell)[0]!.id).toBe(row.id);
  });
  it('keeps templates independent of records', () => {
    const { db } = setup();
    const t = { id: 't', name: 'Trip', values: { price: 42 }, body: '# Checklist' };
    db.templates.push(t);
    const row = newRow(db, t);
    row.values['price'] = 99;
    expect(t.values.price).toBe(42);
    expect(row.values['price']).toBe(99);
  });
  it('parses typed input and rejects invalid numbers', () => {
    expect(parseCell({ id: 'n', name: 'N', type: 'number' }, '')).toBeNull();
    expect(() => parseCell({ id: 'n', name: 'N', type: 'number' }, 'no')).toThrow();
    expect(parseCell({ id: 'm', name: 'M', type: 'multi-select' }, 'a, b')).toEqual(['a', 'b']);
  });
  it('handles quoted CSV, newlines and spreadsheet injection', () => {
    expect(parseCsv('\uFEFFName,Notes\r\n"A, B","one\n""two"""\r\n')).toEqual([
      ['Name', 'Notes'],
      ['A, B', 'one\n"two"'],
    ]);
    expect(() => parseCsv('"unclosed')).toThrow();
    expect(() => parseCsv('"a"b')).toThrow('Invalid CSV quoting');
    expect(() => parseCsv('a"b')).toThrow('Invalid CSV quoting');
    expect(parseCsv('"a""b",c')).toEqual([['a"b', 'c']]);
    expect(() => validateCsvTable(['Name', 'Name'], [])).toThrow('Duplicate CSV header: Name');
    expect(() => validateCsvTable(['Name', ''], [])).toThrow('CSV header 2 is empty');
    expect(() => validateCsvTable(['Name'], [['a', 'b']])).toThrow('CSV row 2 has more values');
    expect(() => validateCsvTable(['Name', 'Price'], [['a']])).not.toThrow();
    const { db, row } = setup();
    const title = db.properties[0]!;
    row.values[title.id] = '=HYPERLINK("evil")';
    const cell = databaseEvaluator(() => db);
    expect(csvExport(db, (r, p) => cell('db', db, r, p))).toContain("'=HYPERLINK");
    row.values[title.id] = ' =2+5';
    const freshCell = databaseEvaluator(() => db);
    expect(csvExport(db, (r, p) => freshCell('db', db, r, p))).toContain("' =2+5");
  });
  it.each(['/abs', '../other', 'https://x', 'a/../secret', '\\server', 'a\u0000b'])(
    'rejects unsafe page path %s',
    (path) => expect(safeVaultPath(path)).toBe(false),
  );
});

it('rejects malformed optional view fields before rendering', () => {
  const { db } = setup();
  Object.assign(db.views[0]!, { search: {} });
  expect(() => parseDatabase(serializeDatabase(db))).toThrow('Invalid view configuration');
});

describe('saved table layouts',()=>{
 it('resolves explicit local/shared scope, write target and effective layout',()=>{
   const shared={widths:{a:200}}, personal={widths:{a:320}};
   expect(resolveLayoutScope(undefined,false)).toBe('shared');
   expect(resolveLayoutScope(undefined,true)).toBe('local');
   expect(resolveLayoutScope('shared',true)).toBe('shared');
   expect(resolveLayoutScope('local',false)).toBe('local');
   expect(layoutWriteTarget('shared',true)).toBe('shared');
   expect(layoutWriteTarget('shared',false)).toBe('local');
   expect(layoutWriteTarget('local',true)).toBe('local');
   expect(resolveViewLayout(shared,personal,'shared',true)).toEqual(shared);
   expect(resolveViewLayout(shared,personal,'local',true)).toEqual(personal);
   expect(resolveViewLayout(shared,personal,'shared',false)).toEqual(personal);
   expect(resolveViewLayout(shared,undefined,'local',false)).toEqual(shared);
   expect(resolveViewLayout(undefined,undefined,'shared',true)).toEqual({});
 });
 it('preserves width, wrapping, heights, ordering and Community engine through shared validation',()=>{const d=newDatabase();d.views[0]!.layout={engine:'community',widths:{[d.properties[0]!.id]:340},wrap:true,rowHeights:{record:120},density:'tall',order:d.properties.map(p=>p.id),pinned:[d.properties[0]!.id]};expect(parseDatabase(serializeDatabase(d)).views[0]?.layout).toEqual(d.views[0]?.layout);});
 for(const layout of [{widths:{a:99}},{widths:{a:601}},{widths:{a:'120'}},{rowHeights:{r:-1}},{rowHeights:{r:1201}},{wrap:'yes'},{density:'huge'},{engine:'enterprise'},{order:['x','x']},{pinned:[2]}])it('rejects malformed layout '+JSON.stringify(layout),()=>{const d=newDatabase();d.views[0]!.layout=layout as never;expect(()=>parseDatabase(serializeDatabase(d))).toThrow(/layout/);});
});

describe('conditional formatting rules', () => {
  const fmtRule = (patch: Record<string, unknown> = {}) =>
    ({ id: 'r1', property: 'price', scope: 'cell', operator: 'gt', value: '10', tone: 'red', ...patch }) as DbFormatRule;
  it('roundtrips saved cell and row rules through shared validation', () => {
    const { db } = setup();
    db.views[0]!.formatRules = [
      fmtRule(),
      fmtRule({ id: 'r2', scope: 'row', operator: 'equals', value: '3', tone: 'green', bold: true }),
    ];
    expect(parseDatabase(serializeDatabase(db)).views[0]?.formatRules).toEqual(
      db.views[0]!.formatRules,
    );
  });
  it('matches cell rules with shared operators and resolves last tone plus any bold', () => {
    const { db, cell } = setup();
    const view = db.views[0]!;
    view.formatRules = [
      fmtRule({ id: 'a', operator: 'contains', value: '1', tone: 'blue' }),
      fmtRule({ id: 'b', operator: 'gt', value: '20', tone: 'green', bold: true }),
      fmtRule({ id: 'c', operator: 'lt', value: '20', tone: 'red', bold: true }),
    ];
    const matched = formatRulesForCell(view, 'price', cell('price'));
    expect(matched.map((r) => r.id)).toEqual(['a', 'c']);
    expect(resolveFormat(matched)).toEqual({ tone: 'red', bold: true });
    expect(formatRulesForCell(view, 'qty', cell('qty'))).toEqual([]);
    expect(resolveFormat([])).toBeNull();
  });
  it('matches row rules from any property cell and never matches error cells', () => {
    const { db, cell } = setup();
    db.properties.push({ id: 'bad', name: 'Bad', type: 'formula', formula: 'prop("Missing")' });
    const view = db.views[0]!;
    view.formatRules = [
      fmtRule({ id: 'row1', scope: 'row', property: 'qty', operator: 'equals', value: '3', tone: 'green' }),
      fmtRule({ id: 'row2', scope: 'row', property: 'bad', operator: 'not-empty', value: '', tone: 'red' }),
      fmtRule({ id: 'cellbad', property: 'bad', operator: 'not-empty', value: '', tone: 'red' }),
    ];
    expect(formatRulesForRow(view, cell).map((r) => r.id)).toEqual(['row1']);
    expect(formatRulesForCell(view, 'bad', cell('bad'))).toEqual([]);
    expect(cellMatches(cell('bad'), 'not-empty', '')).toBe(false);
    expect(cellMatches({ value: null }, 'empty', '')).toBe(true);
  });
  it.each([
    ['bad tone', { tone: 'orange' }],
    ['bad scope', { scope: 'column' }],
    ['bad operator', { operator: 'between' }],
    ['empty id', { id: '' }],
    ['empty property', { property: '' }],
    ['non-string value', { value: 3 }],
    ['non-boolean bold', { bold: 'yes' }],
  ])('rejects a conditional formatting rule with %s', (_label, patch) => {
    const { db } = setup();
    db.views[0]!.formatRules = [fmtRule(patch)];
    expect(() => parseDatabase(serializeDatabase(db))).toThrow(/conditional formatting/);
  });
  it('rejects duplicate rule ids and more than 50 rules', () => {
    const { db } = setup();
    db.views[0]!.formatRules = [fmtRule(), fmtRule()];
    expect(() => parseDatabase(serializeDatabase(db))).toThrow(/conditional formatting/);
    db.views[0]!.formatRules = Array.from({ length: 51 }, (_, i) => fmtRule({ id: 'r' + i }));
    expect(() => parseDatabase(serializeDatabase(db))).toThrow(/conditional formatting/);
  });
});

describe('summary aggregate formatting', () => {
  it('rounds floating-point sums instead of showing binary noise', () => {
    expect(formatSummaryValue(110.56479999999999)).toBe('110.5648');
    expect(formatSummaryValue(306.62260000000003)).toBe('306.6226');
  });
  it('keeps integers and null readable', () => {
    expect(formatSummaryValue(4)).toBe('4');
    expect(formatSummaryValue(null)).toBe('—');
  });
  it('groups thousands separators (locale-tolerant)', () => {
    const rendered = formatSummaryValue(1234567.5);
    expect(rendered).toBe(new Intl.NumberFormat(undefined, { maximumFractionDigits: 6 }).format(1234567.5));
    expect(rendered.replace(/[^0-9.]/g, '')).toBe('1234567.5');
    expect(rendered.length).toBeGreaterThan('1234567.5'.length);
  });
});
describe('number, date and grouping display helpers (Slice 4)', () => {
  it('formats percent, currency, rupee and bitcoin numbers without touching the stored value', () => {
    expect(formatNumberValue(0.25, 'percent')).toBe('25%');
    const dollars = formatNumberValue(1234.5, 'dollar');
    expect(dollars).toContain('$');
    expect(dollars.replace(/[^0-9.]/g, '')).toContain('1234.5');
    expect(formatNumberValue(1234.5, 'rupee')).toContain('₹');
    expect(formatNumberValue(164600, 'rupee', 100)).toContain('₹1,646');
    expect(formatNumberValue(164600, undefined, 100)).toBe('1,646');
    expect(formatNumberValue(2, 'bitcoin')).toMatch(/^₿/);
    expect(formatNumberValue(1234.5678)).toBe('1,234.5678');
    expect(formatNumberValue(Number.NaN)).toBe('');
    expect(formatNumberValue(Number.POSITIVE_INFINITY, 'dollar')).toBe('');
  });
  it('formats the six date tokens with time as a separate axis', () => {
    const iso = '2026-01-05T15:04:00.000Z';
    const utc = { timeZone: 'UTC' };
    expect(formatDateValue(iso, { ...utc, dateFormat: 'MM/DD/YYYY' })).toBe('01/05/2026');
    expect(formatDateValue(iso, { ...utc, dateFormat: 'DD/MM/YYYY' })).toBe('05/01/2026');
    expect(formatDateValue(iso, { ...utc, dateFormat: 'YYYY/MM/DD' })).toBe('2026/01/05');
    expect(formatDateValue(iso, { ...utc, dateFormat: 'MMM d' })).toContain('Jan');
    expect(formatDateValue(iso, { ...utc, dateFormat: 'll' })).toContain('2026');
    expect(formatDateValue(iso, { ...utc })).toContain('Jan');
    expect(formatDateValue(iso, { ...utc, includeTime: true, timeFormat: 'H:mm' })).toContain('15:04');
    expect(formatDateValue(iso, { ...utc, includeTime: true, timeFormat: 'h:mm A' })).toContain('3:04');
    expect(formatDateValue(iso, { ...utc, includeTime: true, timeFormat: 'hidden' })).not.toContain('15:04');
    expect(formatDateValue('not-a-date')).toBe('not-a-date');
  });
  it('explodes multi-value grouping keys once per value, keeping a single empty key for no value', () => {
    expect(groupKeysForValue(['A', 'B'])).toEqual(['A', 'B']);
    expect(groupKeysForValue([])).toEqual(['']);
    expect(groupKeysForValue([null])).toEqual(['']);
    expect(groupKeysForValue('Solo')).toEqual(['Solo']);
    expect(groupKeysForValue(12)).toEqual(['12']);
  });
  it('offers per-type filter operators with empty checks everywhere', () => {
    const prop = (type: DbProperty['type']): DbProperty => ({ id: 'x', name: 'X', type });
    expect(operatorsForProperty(prop('number'))).toContain('gt');
    expect(operatorsForProperty(prop('number'))).not.toContain('contains');
    expect(operatorsForProperty(prop('multi-select'))).toContain('contains');
    expect(operatorsForProperty(prop('multi-select'))).not.toContain('gt');
    expect(operatorsForProperty(prop('button'))).toEqual(['empty', 'not-empty']);
    expect(operatorsForProperty(prop('date'))).toContain('lt');
  });
});
describe('configurable view summaries', () => {
  const sumRule = (patch: Record<string, unknown> = {}) =>
    ({ id: 's1', property: 'price', aggregate: 'sum', ...patch }) as DbSummary;
  function twoRows() {
    const s = setup();
    const other = newRow(s.db);
    other.values['price'] = 5;
    other.values['qty'] = 2;
    s.db.rows.push(other);
    const evaluate = databaseEvaluator(() => s.db);
    return { ...s, other, cellFor: (r: typeof s.row, id: string) => evaluate('db', s.db, r, id) };
  }
  it('roundtrips saved summaries through shared validation', () => {
    const { db } = setup();
    db.views[0]!.summaries = [sumRule(), sumRule({ id: 's2', aggregate: 'count' })];
    expect(parseDatabase(serializeDatabase(db)).views[0]?.summaries).toEqual(db.views[0]!.summaries);
  });
  it('computes count/sum/average/min/max over the given (visible) rows', () => {
    const { db, row, other, cellFor } = twoRows();
    const view = db.views[0]!;
    view.summaries = [
      sumRule({ id: 'c', aggregate: 'count' }),
      sumRule({ id: 'sum' }),
      sumRule({ id: 'avg', aggregate: 'average' }),
      sumRule({ id: 'min', aggregate: 'min' }),
      sumRule({ id: 'max', aggregate: 'max' }),
      sumRule({ id: 'tot', property: 'total' }),
    ];
    const out = viewSummaries(view, [row, other], cellFor);
    expect(out.map((r) => [r.id, r.value, r.values])).toEqual([
      ['c', 2, 2], ['sum', 17, 2], ['avg', 8.5, 2], ['min', 5, 2], ['max', 12, 2], ['tot', 46, 2],
    ]);
    // Caller passes the visible set: a filtered subset summaries only that subset.
    expect(viewSummaries(view, [row], cellFor).find((r) => r.id === 'sum')!.value).toBe(12);
  });
  it('computes median, range, count-values, count-unique and percent empty/not-empty (Slice 4)', () => {
    const { db, row, other, cellFor } = twoRows();
    const third = newRow(db);
    third.values['price'] = 5;
    const fourth = newRow(db);
    db.rows.push(third, fourth);
    const view = db.views[0]!;
    view.summaries = [
      sumRule({ id: 'c', aggregate: 'count' }),
      sumRule({ id: 'cv', aggregate: 'count-values' }),
      sumRule({ id: 'cu', aggregate: 'count-unique' }),
      sumRule({ id: 'pe', aggregate: 'percent-empty' }),
      sumRule({ id: 'pne', aggregate: 'percent-not-empty' }),
      sumRule({ id: 'med', aggregate: 'median' }),
      sumRule({ id: 'rng', aggregate: 'range' }),
    ];
    // Prices over the visible rows: 12, 5, 5 and one empty cell.
    expect(viewSummaries(view, [row, other, third, fourth], cellFor).map((r) => [r.id, r.value, r.values])).toEqual([
      ['c', 4, 4], ['cv', 3, 3], ['cu', 2, 2], ['pe', 25, 4], ['pne', 75, 4], ['med', 5, 3], ['rng', 7, 3],
    ]);
    // Even-count median averages the middle two.
    expect(viewSummaries(view, [row, other], cellFor).find((r) => r.id === 'med')!.value).toBe(8.5);
    // The new aggregates round-trip through shared validation (median is legal now).
    expect(parseDatabase(serializeDatabase(db)).views[0]?.summaries).toEqual(view.summaries);
  });
  it('computes earliest/latest dates over a date property (Slice 4)', () => {
    const { db, row, other, cellFor } = twoRows();
    db.properties.push({ id: 'when', name: 'When', type: 'date' });
    row.values['when'] = '2026-01-05';
    other.values['when'] = '2025-12-20';
    const view = db.views[0]!;
    view.summaries = [
      sumRule({ id: 'early', property: 'when', aggregate: 'earliest' }),
      sumRule({ id: 'late', property: 'when', aggregate: 'latest' }),
    ];
    expect(viewSummaries(view, [row, other], cellFor).map((r) => [r.id, r.value])).toEqual([
      ['early', '2025-12-20'], ['late', '2026-01-05'],
    ]);
  });
  it('ignores error, empty and non-numeric cells; empty numeric aggregate is null', () => {
    const { db, row, cellFor } = twoRows();
    db.properties.push({ id: 'bad', name: 'Bad', type: 'formula', formula: 'prop("Missing")' });
    const titleId = db.properties[0]!.id;
    const view = db.views[0]!;
    view.summaries = [
      sumRule({ id: 'bad', property: 'bad' }),
      sumRule({ id: 'title', property: titleId }),
      sumRule({ id: 'none', aggregate: 'average' }),
    ];
    const out = viewSummaries(view, [row], cellFor);
    expect(out.map((r) => [r.id, r.value, r.values])).toEqual([
      ['bad', null, 0], ['title', null, 0], ['none', 12, 1],
    ]);
    expect(viewSummaries(view, [], cellFor).map((r) => r.value)).toEqual([null, null, null]);
  });
  it.each([
    ['bad aggregate', { aggregate: 'bogus' }],
    ['empty id', { id: '' }],
    ['empty property', { property: '' }],
    ['non-string property', { property: 3 }],
  ])('rejects a summary with %s', (_label, patch) => {
    const { db } = setup();
    db.views[0]!.summaries = [sumRule(patch)];
    expect(() => parseDatabase(serializeDatabase(db))).toThrow(/summaries/);
  });
  it('rejects duplicate summary ids and more than 50 summaries', () => {
    const { db } = setup();
    db.views[0]!.summaries = [sumRule(), sumRule()];
    expect(() => parseDatabase(serializeDatabase(db))).toThrow(/summaries/);
    db.views[0]!.summaries = Array.from({ length: 51 }, (_, i) => sumRule({ id: 's' + i }));
    expect(() => parseDatabase(serializeDatabase(db))).toThrow(/summaries/);
  });
});

describe('group subtotals', () => {
  const subRule = (patch: Record<string, unknown> = {}) =>
    ({ id: 'sum', property: 'price', aggregate: 'sum', ...patch }) as DbSummary;
  function threeRows() {
    const s = setup();
    const statusId = s.db.properties.find((p) => p.name === 'Status')!.id;
    const other = newRow(s.db);
    other.values['price'] = 5;
    other.values['qty'] = 2;
    other.values[statusId] = 'Done';
    const third = newRow(s.db);
    third.values['price'] = 8;
    third.values['qty'] = 1;
    s.db.rows.push(other, third);
    const evaluate = databaseEvaluator(() => s.db);
    const cellFor = (r: typeof s.row, id: string) => evaluate('db', s.db, r, id);
    return { ...s, other, third, statusId, cellFor, rows: [s.row, other, third] };
  }
  it('roundtrips saved group subtotals through shared validation', () => {
    const { db } = setup();
    db.views[0]!.groupSubtotals = [subRule(), subRule({ id: 'c', aggregate: 'count' })];
    expect(parseDatabase(serializeDatabase(db)).views[0]?.groupSubtotals).toEqual(
      db.views[0]!.groupSubtotals,
    );
  });
  it('groups visible rows in first-seen order and subtotals each group', () => {
    const { db, rows, statusId, cellFor } = threeRows();
    const view = db.views[0]!;
    view.groupSubtotals = [
      subRule({ id: 'c', aggregate: 'count' }),
      subRule(),
      subRule({ id: 'avg', aggregate: 'average' }),
    ];
    const out = viewGroupSubtotals(view, rows, cellFor, (r) =>
      String(cellFor(r, statusId).value),
    );
    expect(
      out.map((g) => [g.key, g.count, g.summaries.map((x) => [x.id, x.value])]),
    ).toEqual([
      ['Not started', 2, [['c', 2], ['sum', 20], ['avg', 10]]],
      ['Done', 1, [['c', 1], ['sum', 5], ['avg', 5]]],
    ]);
    // Caller passes the visible set: a filtered subset subtotals only that subset.
    expect(
      viewGroupSubtotals(view, [rows[0]!], cellFor, (r) => String(cellFor(r, statusId).value)).map(
        (g) => g.key,
      ),
    ).toEqual(['Not started']);
  });
  it('returns no groups when no subtotals are configured', () => {
    const { db, rows, cellFor } = threeRows();
    expect(viewGroupSubtotals(db.views[0]!, rows, cellFor, () => 'All')).toEqual([]);
    expect(viewGroupSubtotals(db.views[0]!, [], cellFor, () => 'All')).toEqual([]);
  });
  it.each([
    ['bad aggregate', { aggregate: 'bogus' }],
    ['empty id', { id: '' }],
    ['empty property', { property: '' }],
    ['non-string property', { property: 3 }],
  ])('rejects a group subtotal with %s', (_label, patch) => {
    const { db } = setup();
    db.views[0]!.groupSubtotals = [subRule(patch)];
    expect(() => parseDatabase(serializeDatabase(db))).toThrow(/subtotals/);
  });
  it('rejects duplicate subtotal ids and more than 10 subtotals', () => {
    const { db } = setup();
    db.views[0]!.groupSubtotals = [subRule(), subRule()];
    expect(() => parseDatabase(serializeDatabase(db))).toThrow(/subtotals/);
    db.views[0]!.groupSubtotals = Array.from({ length: 11 }, (_, i) => subRule({ id: 's' + i }));
    expect(() => parseDatabase(serializeDatabase(db))).toThrow(/subtotals/);
  });
});

describe('saved compound filter groups', () => {
  const group = (patch: Record<string, unknown> = {}) =>
    ({
      id: 'g1',
      mode: 'and',
      filters: [{ property: 'price', operator: 'gt', value: '10' }],
      ...patch,
    }) as DbFilterGroup;
  function twoRows() {
    const s = setup();
    const other = newRow(s.db);
    other.values['price'] = 5;
    other.values['qty'] = 2;
    s.db.rows.push(other);
    const evaluate = databaseEvaluator(() => s.db);
    return { ...s, other, cellFor: (r: typeof s.row, id: string) => evaluate('db', s.db, r, id) };
  }
  it('roundtrips saved groups through shared validation', () => {
    const { db } = setup();
    db.views[0]!.filterGroups = [group(), group({ id: 'g2', mode: 'or' })];
    expect(parseDatabase(serializeDatabase(db)).views[0]?.filterGroups).toEqual(db.views[0]!.filterGroups);
  });
  it('applies AND inside a group, OR inside a group, and AND across groups', () => {
    const { db, row, other, cellFor } = twoRows();
    const view = db.views[0]!;
    view.filterGroups = [
      group({
        filters: [
          { property: 'price', operator: 'gt', value: '10' },
          { property: 'qty', operator: 'equals', value: '2' },
        ],
      }),
    ];
    // AND group: row1 fails qty, row2 fails price.
    expect(visibleRows(db, view, cellFor).map((r) => r.id)).toEqual([]);
    view.filterGroups[0]!.mode = 'or';
    expect(visibleRows(db, view, cellFor).map((r) => r.id)).toEqual([row.id, other.id]);
    // A second group must also pass: qty > 2 keeps only row1.
    view.filterGroups.push(
      group({ id: 'g2', filters: [{ property: 'qty', operator: 'gt', value: '2' }] }),
    );
    expect(visibleRows(db, view, cellFor).map((r) => r.id)).toEqual([row.id]);
    // Legacy flat filters still combine by AND with the groups.
    view.filters = [{ property: 'price', operator: 'gt', value: '100' }];
    expect(visibleRows(db, view, cellFor)).toEqual([]);
    view.filters = [];
    // An empty group is vacuous, not a rejection.
    view.filterGroups = [group({ filters: [] })];
    expect(visibleRows(db, view, cellFor).map((r) => r.id)).toEqual([row.id, other.id]);
  });
  it.each([
    ['bad mode', { mode: 'xor' }],
    ['empty id', { id: '' }],
    ['non-string mode', { mode: 1 }],
    ['bad operator', { filters: [{ property: 'price', operator: 'like', value: '1' }] }],
    ['empty property', { filters: [{ property: '', operator: 'gt', value: '1' }] }],
    ['non-string value', { filters: [{ property: 'price', operator: 'gt', value: 3 }] }],
    ['filters not an array', { filters: {} }],
  ])('rejects a filter group with %s', (_label, patch) => {
    const { db } = setup();
    db.views[0]!.filterGroups = [group(patch)];
    expect(() => parseDatabase(serializeDatabase(db))).toThrow(/filter groups/);
  });
  it('rejects duplicate group ids, more than 10 groups and more than 20 filters in a group', () => {
    const { db } = setup();
    db.views[0]!.filterGroups = [group(), group()];
    expect(() => parseDatabase(serializeDatabase(db))).toThrow(/filter groups/);
    db.views[0]!.filterGroups = Array.from({ length: 11 }, (_, i) => group({ id: 'g' + i }));
    expect(() => parseDatabase(serializeDatabase(db))).toThrow(/filter groups/);
    db.views[0]!.filterGroups = [
      group({
        filters: Array.from({ length: 21 }, () => ({
          property: 'price',
          operator: 'gt' as const,
          value: '1',
        })),
      }),
    ];
    expect(() => parseDatabase(serializeDatabase(db))).toThrow(/filter groups/);
  });
});

describe('required, max-length and multiline editor rules', () => {
  it('roundtrips required, multiline editor and maxLength through shared validation', () => {
    const { db } = setup();
    db.properties.push({ id: 'notes', name: 'Notes', type: 'text', required: true, editor: 'multiline', maxLength: 280 });
    db.properties.find((x) => x.id === 'price')!.required = true;
    const parsed = parseDatabase(serializeDatabase(db));
    expect(parsed.properties.find((x) => x.id === 'notes')).toMatchObject({ required: true, editor: 'multiline', maxLength: 280 });
    expect(parsed.properties.find((x) => x.id === 'price')?.required).toBe(true);
  });
  it('keeps existing rows loadable when a required property is newly marked', () => {
    const { db, row } = setup();
    db.properties.push({ id: 'notes', name: 'Notes', type: 'text', required: true });
    row.values['notes'] = '';
    expect(() => parseDatabase(serializeDatabase(db))).not.toThrow();
    expect(() => validateDatabaseRow(db, row)).toThrow(/Notes is required/);
  });
  it('enforces required and maxLength in parseCell for typed values', () => {
    const { db } = setup();
    const notes = { id: 'notes', name: 'Notes', type: 'text', required: true, editor: 'multiline', maxLength: 5 } as const;
    db.properties.push({ ...notes });
    expect(parseCell(notes, 'hello')).toBe('hello');
    expect(() => parseCell(notes, '')).toThrow(/Notes is required/);
    expect(() => parseCell(notes, '   ')).toThrow(/Notes is required/);
    expect(() => parseCell(notes, 'hello!')).toThrow(/at most 5 characters/);
    const price = db.properties.find((x) => x.id === 'price')!;
    price.required = true;
    expect(() => parseCell(price, '')).toThrow(/Price is required/);
    expect(parseCell(price, '12')).toBe(12);
  });
  it('enforces required for checkbox, select-like and list values via validateCellValue', () => {
    const flag = { id: 'f', name: 'Flag', type: 'checkbox', required: true } as const;
    expect(() => validateCellValue(flag, false)).toThrow(/Flag is required/);
    expect(() => validateCellValue(flag, true)).not.toThrow();
    const tags = { id: 't', name: 'Tags', type: 'multi-select', required: true } as const;
    expect(() => validateCellValue(tags, [])).toThrow(/Tags is required/);
    expect(() => validateCellValue(tags, ['a'])).not.toThrow();
    const status = { id: 's', name: 'Status', type: 'status', required: true } as const;
    expect(() => validateCellValue(status, '')).toThrow(/Status is required/);
  });
  it('validateDatabaseRow always requires the title and ignores calculated properties', () => {
    const { db, row } = setup();
    row.values[db.properties[0]!.id] = '  ';
    expect(() => validateDatabaseRow(db, row)).toThrow(/is required/);
    row.values[db.properties[0]!.id] = 'Trip';
    expect(() => validateDatabaseRow(db, row)).not.toThrow();
  });
  it.each([
    ['non-boolean required', { required: 'yes' }],
    ['required on a formula', { type: 'formula', required: true }],
    ['multiline editor on a number', { type: 'number', editor: 'multiline' }],
    ['multiline editor on the title', { editor: 'multiline' }],
    ['unknown editor', { editor: 'rich' }],
    ['maxLength on a number', { type: 'number', maxLength: 10 }],
    ['zero maxLength', { maxLength: 0 }],
    ['fractional maxLength', { maxLength: 2.5 }],
    ['oversized maxLength', { maxLength: 10001 }],
    ['string maxLength', { maxLength: '10' }],
  ])('rejects a property rule with %s', (_label, patch) => {
    const { db } = setup();
    const kind = (patch as Record<string, unknown>)['type'];
    const target =
      kind === 'number'
        ? db.properties.find((x) => x.id === 'price')!
        : kind === 'formula'
          ? db.properties.find((x) => x.id === 'total')!
          : db.properties[0]!;
    Object.assign(target, patch);
    expect(() => parseDatabase(serializeDatabase(db))).toThrow(/property validation rules/);
  });
});
