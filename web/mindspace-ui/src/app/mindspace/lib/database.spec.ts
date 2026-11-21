import { describe, it, expect } from 'vitest';
import {
  csvExport,
  databaseEvaluator,
  newDatabase,
  newRow,
  newView,
  parseCell,
  parseCsv,
  parseDatabase,
  safeVaultPath,
  serializeDatabase,
  visibleRows,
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
    const { db, row } = setup();
    const title = db.properties[0]!;
    row.values[title.id] = '=HYPERLINK("evil")';
    const cell = databaseEvaluator(() => db);
    expect(csvExport(db, (r, p) => cell('db', db, r, p))).toContain("'=HYPERLINK");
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
 it('preserves width, wrapping, heights, ordering and Community engine through shared validation',()=>{const d=newDatabase();d.views[0]!.layout={engine:'community',widths:{[d.properties[0]!.id]:340},wrap:true,rowHeights:{record:120},density:'tall',order:d.properties.map(p=>p.id),pinned:[d.properties[0]!.id]};expect(parseDatabase(serializeDatabase(d)).views[0]?.layout).toEqual(d.views[0]?.layout);});
 for(const layout of [{widths:{a:99}},{widths:{a:601}},{widths:{a:'120'}},{rowHeights:{r:-1}},{rowHeights:{r:1201}},{wrap:'yes'},{density:'huge'},{engine:'enterprise'},{order:['x','x']},{pinned:[2]}])it('rejects malformed layout '+JSON.stringify(layout),()=>{const d=newDatabase();d.views[0]!.layout=layout as never;expect(()=>parseDatabase(serializeDatabase(d))).toThrow(/layout/);});
});
