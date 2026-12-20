import { formula, formulaClockNow, formatFormula, type FormulaValue } from './formula';
export type PropertyType =
  | 'document'
  | 'button'
  | 'title'
  | 'text'
  | 'number'
  | 'select'
  | 'multi-select'
  | 'status'
  | 'date'
  | 'checkbox'
  | 'url'
  | 'email'
  | 'phone'
  | 'files'
  | 'relation'
  | 'rollup'
  | 'formula'
  | 'created'
  | 'updated'
  | 'id';
export type ViewType = 'table' | 'board' | 'list' | 'gallery' | 'calendar' | 'timeline' | 'chart' | 'form';
export interface DbProperty {
  action?: {page:string;id:string;label?:string};
  id: string;
  name: string;
  type: PropertyType;
  contentFormat?: 'markdown';
  required?: boolean;
  editor?: 'singleline' | 'multiline';
  maxLength?: number;
  options?: string[];
  formula?: string;
  database?: string;
  relation?: string;
  target?: string;
  aggregate?: 'count' | 'sum' | 'average' | 'min' | 'max' | 'show';
}
export interface DbRow {
  id: string;
  values: Record<string, FormulaValue>;
  page?: string;
  templateBody?: string;
  created: string;
  updated: string;
}
export interface DbFilter {
  property: string;
  operator: 'contains' | 'equals' | 'not-equals' | 'gt' | 'lt' | 'empty' | 'not-empty';
  value: string;
}
export interface DbFilterGroup {
  id: string;
  mode: 'and' | 'or';
  filters: DbFilter[];
}
export type DbFormatTone = 'gray' | 'blue' | 'green' | 'red';
export interface DbFormatRule {
  id: string;
  property: string;
  scope: 'cell' | 'row';
  operator: DbFilter['operator'];
  value: string;
  tone: DbFormatTone;
  bold?: boolean;
}
export interface DbResolvedFormat {
  tone: DbFormatTone;
  bold: boolean;
}
export type DbSummaryAggregate = 'count' | 'sum' | 'average' | 'min' | 'max';
export interface DbSummary {
  id: string;
  property: string;
  aggregate: DbSummaryAggregate;
}
export interface DbSummaryResult {
  id: string;
  property: string;
  aggregate: DbSummaryAggregate;
  value: number | null;
  values: number;
}
export interface DbGroupSubtotals {
  key: string;
  count: number;
  summaries: DbSummaryResult[];
}
export interface DbTableLayout {
  engine?: 'table' | 'community';
  widths?: Record<string, number>;
  rowHeights?: Record<string, number>;
  wrap?: boolean;
  density?: 'compact' | 'comfortable' | 'tall';
  pinned?: string[];
  order?: string[];
}
export interface DbView {
  layout?: DbTableLayout;
  id: string;
  name: string;
  type: ViewType;
  filters: DbFilter[];
  filterMode: 'and' | 'or';
  sorts: { property: string; direction: 'asc' | 'desc' }[];
  group?: string;
  date?: string;
  endDate?: string;
  chartValue?: string;
  hidden?: string[];
  search?: string;
  formatRules?: DbFormatRule[];
  summaries?: DbSummary[];
  groupSubtotals?: DbSummary[];
  filterGroups?: DbFilterGroup[];
}
export type DbLayoutScope = 'local' | 'shared';
/** Explicit layout scope: a stored device choice wins; an existing personal override implies local, otherwise shared. */
export function resolveLayoutScope(stored: DbLayoutScope | undefined, hasPersonal: boolean): DbLayoutScope {
  return stored ?? (hasPersonal ? 'local' : 'shared');
}
/** Shared writes need an explicit shared scope and a writable vault; every other case stays on this device. */
export function layoutWriteTarget(scope: DbLayoutScope, canShare: boolean): 'local' | 'shared' {
  return canShare && scope === 'shared' ? 'shared' : 'local';
}
export function resolveViewLayout(shared: DbTableLayout | undefined, personal: DbTableLayout | undefined, scope: DbLayoutScope, canShare: boolean): DbTableLayout {
  return layoutWriteTarget(scope, canShare) === 'shared' ? (shared ?? {}) : (personal ?? shared ?? {});
}
export interface DbTemplate {
  id: string;
  name: string;
  values: Record<string, FormulaValue>;
  body: string;
}
export interface Database {
  version: 1;
  name: string;
  properties: DbProperty[];
  rows: DbRow[];
  views: DbView[];
  trashedRows?: DbRow[];
  actionReceipts?: string[];
  templates: DbTemplate[];
}
export const PROPERTY_TYPES: PropertyType[] = [
  'document','button',
  'title',
  'text',
  'number',
  'select',
  'multi-select',
  'status',
  'date',
  'checkbox',
  'url',
  'email',
  'phone',
  'files',
  'relation',
  'rollup',
  'formula',
  'created',
  'updated',
  'id',
];
export const VIEW_TYPES: ViewType[] = [
  'table',
  'board',
  'list',
  'gallery',
  'calendar',
  'timeline',
  'chart',
  'form',
];
export const FORMAT_TONES: DbFormatTone[] = ['gray', 'blue', 'green', 'red'];
export const SUMMARY_AGGREGATES: DbSummaryAggregate[] = ['count', 'sum', 'average', 'min', 'max'];
export const uid = () => crypto.randomUUID();
export const isDatabasePath = (path: string) => path.toLowerCase().endsWith('.database.json');
export function newView(type: ViewType = 'table'): DbView {
  return {
    id: uid(),
    name: type[0]!.toUpperCase() + type.slice(1),
    type,
    filters: [],
    sorts: [],
    filterMode: 'and',
  };
}
export function newDatabase(name = 'Untitled database'): Database {
  const title = { id: uid(), name: 'Name', type: 'title' as const },
    status = {
      id: uid(),
      name: 'Status',
      type: 'status' as const,
      options: ['Not started', 'In progress', 'Done'],
    },
    due = { id: uid(), name: 'Date', type: 'date' as const };
  const view = newView();
  view.group = status.id;
  view.date = due.id;
  return {
    version: 1,
    name,
    properties: [title, status, due],
    rows: [],
    views: [view],
    templates: [],
  };
}
export function parseDatabase(source: string): Database {
  let db: Database;
  try {
    db = JSON.parse(source);
  } catch {
    throw Error(
      'This database contains invalid JSON. Restore or edit its source file; it has not been overwritten.',
    );
  }
  if (
    !db ||
    db.version !== 1 ||
    typeof db.name !== 'string' ||
    !Array.isArray(db.properties) ||
    !Array.isArray(db.rows) ||
    !Array.isArray(db.views) ||
    !Array.isArray(db.templates)
  )
    throw Error('Unsupported database format (expected version 1).');
  const unique = (items: { id: string }[]) =>
    items.every(
      (p, i) => typeof p?.id === 'string' && !!p.id && items.findIndex((t) => t.id === p.id) === i,
    );
  if (
    !unique(db.properties) ||
    !unique(db.rows) ||
    !unique(db.views) ||
    !unique(db.templates) ||
    !db.views.length ||
    db.properties.filter((p) => p.type === 'title').length !== 1
  )
    throw Error('Database requires unique IDs, one title property and at least one view.');
  if (
    db.properties.some(
      (p) =>
        typeof p.name !== 'string' ||
        !PROPERTY_TYPES.includes(p.type) ||
        (p.contentFormat !== undefined && (p.type !== 'text' || p.contentFormat !== 'markdown')) ||
        (p.options !== undefined &&
          (!Array.isArray(p.options) || p.options.some((o) => typeof o !== 'string'))),
    )
  )
    throw Error('Invalid property definition.');
  if (
    db.properties.some(
      (p) =>
        (p.required !== undefined &&
          (typeof p.required !== 'boolean' ||
            ['formula', 'rollup', 'created', 'updated', 'id', 'document', 'button'].includes(p.type))) ||
        (p.editor !== undefined &&
          (p.type !== 'text' || !['singleline', 'multiline'].includes(p.editor))) ||
        (p.maxLength !== undefined &&
          (!['text', 'title'].includes(p.type) ||
            typeof p.maxLength !== 'number' ||
            !Number.isInteger(p.maxLength) ||
            p.maxLength < 1 ||
            p.maxLength > 10000)),
    )
  )
    throw Error('Invalid property validation rules.');
  if(db.properties.some(p=>p.action!==undefined&&(!p.action||typeof p.action.page!=='string'||!p.action.page.endsWith('.mindpage.json')||!safeVaultPath(p.action.page)||typeof p.action.id!=='string'||!p.action.id||p.action.label!==undefined&&typeof p.action.label!=='string')))throw Error('Invalid button configuration.');
  if (db.properties.some((p, i) => db.properties.findIndex((t) => t.name === p.name) !== i))
    throw Error('Property names must be unique.');
  const value = (v: unknown, depth = 0): boolean =>
    depth <= 10 &&
    (v === null ||
      typeof v === 'string' ||
      typeof v === 'boolean' ||
      (typeof v === 'number' && Number.isFinite(v)) ||
      (Array.isArray(v) && v.every((x) => value(x, depth + 1))));
  if (
    db.rows.some(
      (r) =>
        !r.values ||
        typeof r.values !== 'object' ||
        Array.isArray(r.values) ||
        !Object.values(r.values).every((v) => value(v)) ||
        typeof r.created !== 'string' ||
        typeof r.updated !== 'string' ||
        (r.page !== undefined && !safeVaultPath(r.page)),
    )
  )
    throw Error('Invalid row data.');
  if(db.trashedRows!==undefined&&(!Array.isArray(db.trashedRows)||!unique(db.trashedRows)||db.trashedRows.some(r=>!r.values||!Object.values(r.values).every(v=>value(v))||typeof r.created!=='string'||typeof r.updated!=='string'||r.page!==undefined&&!safeVaultPath(r.page))))throw Error('Invalid recoverable database rows.');
  if(db.actionReceipts!==undefined&&(!Array.isArray(db.actionReceipts)||db.actionReceipts.length>100||db.actionReceipts.some(x=>typeof x!=='string')))throw Error('Invalid action receipts.');
  if (
    db.properties.some((p) =>
      ['formula', 'database', 'relation', 'target'].some(
        (key) =>
          (p as unknown as Record<string, unknown>)[key] !== undefined &&
          typeof (p as unknown as Record<string, unknown>)[key] !== 'string',
      ),
    )
  )
    throw Error('Invalid property configuration.');
  if (
    db.views.some((v) =>
      ['group', 'date', 'endDate', 'chartValue', 'search'].some(
        (key) =>
          (v as unknown as Record<string, unknown>)[key] !== undefined &&
          typeof (v as unknown as Record<string, unknown>)[key] !== 'string',
      ),
    )
  )
    throw Error('Invalid view configuration.');
  for (const v of db.views) {
    const l = v.layout;
    if (l === undefined) continue;
    if (!l || typeof l !== 'object' || Array.isArray(l) ||
      (l.engine !== undefined && !['table','community'].includes(l.engine)) ||
      (l.wrap !== undefined && typeof l.wrap !== 'boolean') ||
      (l.density !== undefined && !['compact', 'comfortable', 'tall'].includes(l.density)) ||
      ['widths', 'rowHeights'].some(key => {
        const values = l[key as 'widths'];
        return values !== undefined && (!values || typeof values !== 'object' || Array.isArray(values) || Object.entries(values).some(([id, n]) => !id || typeof n !== 'number' || !Number.isFinite(n) || n < (key === 'widths' ? 100 : 32) || n > (key === 'widths' ? 600 : 1200)));
      }) || ['order', 'pinned'].some(key => {
        const ids = l[key as 'order'];
        return ids !== undefined && (!Array.isArray(ids) || ids.some(id => typeof id !== 'string') || new Set(ids).size !== ids.length);
      })) throw Error('Invalid table layout. Widths must be 100–600 px and row heights 32–1200 px.');
  }
  const operators = ['contains', 'equals', 'not-equals', 'gt', 'lt', 'empty', 'not-empty'];
  if (
    db.views.some(
      (v) =>
        typeof v.name !== 'string' ||
        !VIEW_TYPES.includes(v.type) ||
        !['and', 'or'].includes(v.filterMode) ||
        !Array.isArray(v.filters) ||
        !Array.isArray(v.sorts) ||
        v.filters.some(
          (f) =>
            typeof f.property !== 'string' ||
            typeof f.value !== 'string' ||
            !operators.includes(f.operator),
        ) ||
        v.sorts.some(
          (s) => typeof s.property !== 'string' || !['asc', 'desc'].includes(s.direction),
        ) ||
        (v.hidden !== undefined &&
          (!Array.isArray(v.hidden) || v.hidden.some((x) => typeof x !== 'string'))),
    )
  )
    throw Error('Invalid saved view.');
  if (
    db.views.some(
      (v) =>
        v.formatRules !== undefined &&
        (!Array.isArray(v.formatRules) ||
          v.formatRules.length > 50 ||
          v.formatRules.some(
            (r) =>
              !r ||
              typeof r !== 'object' ||
              typeof r.id !== 'string' ||
              !r.id ||
              typeof r.property !== 'string' ||
              !r.property ||
              !['cell', 'row'].includes(r.scope) ||
              !operators.includes(r.operator) ||
              typeof r.value !== 'string' ||
              !FORMAT_TONES.includes(r.tone) ||
              (r.bold !== undefined && typeof r.bold !== 'boolean'),
          ) ||
          new Set(v.formatRules.map((r) => r?.id)).size !== v.formatRules.length),
    )
  )
    throw Error('Invalid conditional formatting rules.');
  if (
    db.views.some(
      (v) =>
        v.summaries !== undefined &&
        (!Array.isArray(v.summaries) ||
          v.summaries.length > 50 ||
          v.summaries.some(
            (s) =>
              !s ||
              typeof s.id !== 'string' ||
              !s.id ||
              typeof s.property !== 'string' ||
              !s.property ||
              !SUMMARY_AGGREGATES.includes(s.aggregate),
          ) ||
          new Set(v.summaries.map((s) => s?.id)).size !== v.summaries.length),
    )
  )
    throw Error('Invalid view summaries.');
  if (
    db.views.some(
      (v) =>
        v.groupSubtotals !== undefined &&
        (!Array.isArray(v.groupSubtotals) ||
          v.groupSubtotals.length > 10 ||
          v.groupSubtotals.some(
            (s) =>
              !s ||
              typeof s.id !== 'string' ||
              !s.id ||
              typeof s.property !== 'string' ||
              !s.property ||
              !SUMMARY_AGGREGATES.includes(s.aggregate),
          ) ||
          new Set(v.groupSubtotals.map((s) => s?.id)).size !== v.groupSubtotals.length),
    )
  )
    throw Error('Invalid group subtotals.');
  if (
    db.views.some(
      (v) =>
        v.filterGroups !== undefined &&
        (!Array.isArray(v.filterGroups) ||
          v.filterGroups.length > 10 ||
          v.filterGroups.some(
            (g) =>
              !g ||
              typeof g.id !== 'string' ||
              !g.id ||
              !['and', 'or'].includes(g.mode) ||
              !Array.isArray(g.filters) ||
              g.filters.length > 20 ||
              g.filters.some(
                (f) =>
                  !f ||
                  typeof f.property !== 'string' ||
                  !f.property ||
                  typeof f.value !== 'string' ||
                  !operators.includes(f.operator),
              ),
          ) ||
          new Set(v.filterGroups.map((g) => g?.id)).size !== v.filterGroups.length),
    )
  )
    throw Error('Invalid saved filter groups.');
  if (
    db.templates.some(
      (t) =>
        typeof t.name !== 'string' ||
        typeof t.body !== 'string' ||
        !t.values ||
        !Object.values(t.values).every((v) => value(v)),
    )
  )
    throw Error('Invalid row template.');
  return db;
}
export function safeVaultPath(path: string): boolean {
  return (
    !!path &&
    !/^(?:[a-z]+:|\/|\\)/i.test(path) &&
    !path.split(/[\\/]/).some((p) => p === '..') &&
    !/[\x00-\x1f]/.test(path)
  );
}
export function serializeDatabase(db: Database): string {
  return JSON.stringify(db, null, 2) + '\n';
}
export const calculated = (p: DbProperty) =>
  ['formula', 'rollup', 'created', 'updated', 'id'].includes(p.type);
export function newRow(db: Database, template?: DbTemplate): DbRow {
  const now = new Date().toISOString();
  const values: Record<string, FormulaValue> = Object.create(null);
  for (const p of db.properties)
    values[p.id] =
      structuredClone(template?.values[p.id] ?? null) ??
      (p.type === 'checkbox'
        ? false
        : p.type === 'number'
          ? null
          : ['multi-select', 'relation', 'files'].includes(p.type)
            ? []
            : p.type === 'status'
              ? (p.options?.[0] ?? '')
              : p.type === 'title'
                ? 'Untitled'
                : '');
  return { id: uid(), values, created: now, updated: now };
}
export interface Cell {
  value: FormulaValue;
  error?: string;
}
export function databaseEvaluator(lookup: (path: string) => Database | null, now:Date=formulaClockNow()) {
  const cache = new Map<string, Cell>(),
    visiting = new Set<string>();
  const cell = (path: string, db: Database, row: DbRow, propertyId: string, depth = 0): Cell => {
    const key = JSON.stringify([path, row.id, propertyId]);
    if (cache.has(key)) return cache.get(key)!;
    if (depth > 40 || visiting.has(key))
      return { value: null, error: 'Circular or excessively nested calculation' };
    visiting.add(key);
    let result: Cell;
    try {
      const p = db.properties.find((p) => p.id === propertyId);
      if (!p) throw Error('Property no longer exists');
      let value: FormulaValue;
      if (p.type === 'created' || p.type === 'updated' || p.type === 'id') value = row[p.type];
      else if (p.type === 'formula')
        value = formula(p.formula ?? '', {now,
          property: (name) => {
            const target = db.properties.find((t) => t.name === name);
            if (!target) throw Error(`Unknown property: ${name}`);
            const res = cell(path, db, row, target.id, depth + 1);
            if (res.error) throw Error(res.error);
            return res.value;
          },
        });
      else if (p.type === 'rollup') {
        const relation = db.properties.find((t) => t.id === p.relation && t.type === 'relation');
        if (!relation?.database || !safeVaultPath(relation.database))
          throw Error('Choose a relation property');
        const target = relation.database === path ? db : lookup(relation.database);
        if (!target) throw Error('Related database is unavailable in this vault');
        const ids = row.values[relation.id];
        const related = target.rows.filter((r) => Array.isArray(ids) && ids.includes(r.id));
        if (p.aggregate === 'count') value = related.length;
        else {
          if (!p.target) throw Error('Choose a related property');
          const values = related.map((r) => {
            const c = cell(relation.database!, target, r, p.target!, depth + 1);
            if (c.error) throw Error(c.error);
            return c.value;
          });
          if (p.aggregate === 'show') value = values;
          else {
            const numbers = values.filter((v) => typeof v === 'number') as number[];
            value =
              p.aggregate === 'min'
                ? numbers.length
                  ? Math.min(...numbers)
                  : null
                : p.aggregate === 'max'
                  ? numbers.length
                    ? Math.max(...numbers)
                    : null
                  : p.aggregate === 'average'
                    ? numbers.length
                      ? numbers.reduce((a, b) => a + b, 0) / numbers.length
                      : null
                    : numbers.reduce((a, b) => a + b, 0);
          }
        }
      } else value = row.values[p.id] ?? null;
      result = { value };
    } catch (e) {
      result = { value: null, error: e instanceof Error ? e.message : 'Calculation failed' };
    }
    visiting.delete(key);
    cache.set(key, result);
    return result;
  };
  return cell;
}
export function cellMatches(cell: Cell, operator: DbFilter['operator'], value: string): boolean {
  if (cell.error) return false;
  const s = formatFormula(cell.value),
    v = value;
  switch (operator) {
    case 'contains':
      return s.toLowerCase().includes(v.toLowerCase());
    case 'equals':
      return s === v;
    case 'not-equals':
      return s !== v;
    case 'empty':
      return cell.value === null || s === '';
    case 'not-empty':
      return cell.value !== null && s !== '';
    case 'gt':
      return typeof cell.value === 'number' ? cell.value > Number(v) : s > v;
    case 'lt':
      return typeof cell.value === 'number' ? cell.value < Number(v) : s < v;
  }
  return false;
}
export function formatRulesForCell(view: DbView, propertyId: string, cell: Cell): DbFormatRule[] {
  return (view.formatRules ?? []).filter(
    (r) => r.scope === 'cell' && r.property === propertyId && cellMatches(cell, r.operator, r.value),
  );
}
export function formatRulesForRow(
  view: DbView,
  cell: (propertyId: string) => Cell,
): DbFormatRule[] {
  return (view.formatRules ?? []).filter(
    (r) => r.scope === 'row' && cellMatches(cell(r.property), r.operator, r.value),
  );
}
/** The last matching rule decides the tone; bold survives when any matching rule asks for it. */
export function resolveFormat(rules: DbFormatRule[]): DbResolvedFormat | null {
  const last = rules[rules.length - 1];
  return last ? { tone: last.tone, bold: rules.some((r) => r.bold) } : null;
}
/** Summaries run over the rows the caller already selected (the visible rows). Count is that row-set size; numeric aggregates ignore error, empty and non-numeric cells, and are null when no numeric values remain. */
export function viewSummaries(
  view: DbView,
  rows: DbRow[],
  cell: (row: DbRow, id: string) => Cell,
): DbSummaryResult[] {
  return (view.summaries ?? []).map((s) => {
    if (s.aggregate === 'count')
      return { id: s.id, property: s.property, aggregate: s.aggregate, value: rows.length, values: rows.length };
    const nums: number[] = [];
    for (const row of rows) {
      const c = cell(row, s.property);
      if (!c.error && typeof c.value === 'number' && Number.isFinite(c.value)) nums.push(c.value);
    }
    const value = !nums.length
      ? null
      : s.aggregate === 'sum'
        ? nums.reduce((a, b) => a + b, 0)
        : s.aggregate === 'average'
          ? nums.reduce((a, b) => a + b, 0) / nums.length
          : s.aggregate === 'min'
            ? Math.min(...nums)
            : Math.max(...nums);
    return { id: s.id, property: s.property, aggregate: s.aggregate, value, values: nums.length };
  });
}
/** Display label for a summary aggregate: rounded to at most 6 fractional digits so sums like 110.56479999999999 read as 110.5648; null (no numeric values) is an em dash. */
export function formatSummaryValue(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return '—';
  return new Intl.NumberFormat(undefined, { maximumFractionDigits: 6 }).format(value);
}
/** Group subtotals run the shared summary engine over each caller-defined group of the visible rows, preserving first-seen key order. Count is the group's row count; numeric aggregates follow viewSummaries semantics (null when no numeric values remain in that group). */
export function viewGroupSubtotals(
  view: DbView,
  rows: DbRow[],
  cell: (row: DbRow, id: string) => Cell,
  keyOf: (row: DbRow) => string,
): DbGroupSubtotals[] {
  const subtotals = view.groupSubtotals ?? [];
  if (!subtotals.length) return [];
  const groups = new Map<string, DbRow[]>();
  for (const row of rows) {
    const key = keyOf(row);
    const group = groups.get(key) ?? [];
    group.push(row);
    groups.set(key, group);
  }
  const subView: DbView = { ...view, summaries: subtotals };
  return [...groups].map(([key, groupRows]) => ({
    key,
    count: groupRows.length,
    summaries: viewSummaries(subView, groupRows, cell),
  }));
}
export function visibleRows(
  db: Database,
  view: DbView,
  cell: (row: DbRow, id: string) => Cell,
): DbRow[] {
  const rows = db.rows.filter((row) => {
    if (
      view.search &&
      !db.properties.some((p) =>
        formatFormula(cell(row, p.id).value).toLowerCase().includes(view.search!.toLowerCase()),
      )
    )
      return false;
    const test = (f: DbFilter) => cellMatches(cell(row, f.property), f.operator, f.value);
    const legacy =
      !view.filters.length ||
      (view.filterMode === 'or' ? view.filters.some(test) : view.filters.every(test));
    if (!legacy) return false;
    // Saved compound groups are one level deep: every group must pass, and
    // inside a group its own AND/OR mode applies. Groups combine with the
    // legacy flat filters above by AND, so old views are unchanged.
    return (view.filterGroups ?? []).every(
      (g) =>
        !g.filters.length ||
        (g.mode === 'or' ? g.filters.some(test) : g.filters.every(test)),
    );
  });
  return rows.sort((a, b) => {
    for (const s of view.sorts) {
      const x = cell(a, s.property).value,
        y = cell(b, s.property).value;
      const cmp =
        typeof x === 'number' && typeof y === 'number'
          ? x - y
          : formatFormula(x).localeCompare(formatFormula(y), undefined, { numeric: true });
      if (cmp) return s.direction === 'desc' ? -cmp : cmp;
    }
    return 0;
  });
}
export function validateCellValue(p: DbProperty, value: FormulaValue): void {
  if (['formula', 'rollup', 'created', 'updated', 'id'].includes(p.type)) return;
  if (p.type === 'checkbox') {
    if (p.required && value !== true) throw Error(p.name + ' is required');
    return;
  }
  const empty =
    value === null ||
    value === undefined ||
    (typeof value === 'string' && !value.trim()) ||
    (Array.isArray(value) && !value.length);
  if (p.required && empty) throw Error(p.name + ' is required');
  if (p.maxLength !== undefined && typeof value === 'string' && value.length > p.maxLength)
    throw Error(p.name + ' must be at most ' + p.maxLength + ' characters');
}
export function validateDatabaseRow(db: Database, row: DbRow): void {
  for (const p of db.properties) {
    if (calculated(p)) continue;
    validateCellValue(p.type === 'title' ? { ...p, required: true } : p, row.values[p.id] ?? null);
  }
}
export function parseCell(p: DbProperty, text: string): FormulaValue {
  let value: FormulaValue;
  if (p.type === 'number') {
    if (!text.trim()) value = null;
    else {
      const n = Number(text);
      if (!Number.isFinite(n)) throw Error('Enter a valid number');
      value = n;
    }
  } else if (p.type === 'checkbox') value = /^(true|yes|1)$/i.test(text);
  else if (
    p.type === 'date' &&
    text &&
    (!/^\d{4}-\d{2}-\d{2}(?:T.*)?$/.test(text) || !Number.isFinite(Date.parse(text)))
  )
    throw Error('Use an ISO date (YYYY-MM-DD)');
  else if (['multi-select', 'files', 'relation'].includes(p.type))
    value = text
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
  else value = text;
  validateCellValue(p, value);
  return value;
}
export function csvExport(
  db: Database,
  cell: (row: DbRow, id: string) => Cell,
  rows = db.rows,
): string {
  const quote = (v: string, protect = true) =>
    '"' + (protect && /^(\s*[-=+@]|[\t\r])/.test(v) ? "'" + v : v).replaceAll('"', '""') + '"';
  return [
    db.properties.map((p) => quote(p.name)).join(','),
    ...rows.map((r) =>
      db.properties
        .map((p) => {
          const c = cell(r, p.id);
          return quote(
            c.error ? `#ERROR: ${c.error}` : formatFormula(c.value),
            typeof c.value !== 'number',
          );
        })
        .join(','),
    ),
  ].join('\r\n');
}
export function parseCsv(source: string): string[][] {
  if (source.length > 4_000_000) throw Error('CSV exceeds 4 MB');
  const rows: string[][] = [];
  let row: string[] = [],
    value = '',
    quoted = false,
    closed = false;
  const input = source.replace(/^\uFEFF/, '');
  for (let i = 0; i < input.length; i++) {
    const c = input[i]!;
    if (c === '"') {
      if (quoted && input[i + 1] === '"') {
        value += '"';
        i++;
      } else if (quoted) {
        quoted = false;
        closed = true;
      } else if (!value && !closed) quoted = true;
      else throw Error('Invalid CSV quoting');
    } else if (!quoted && (c === ',' || c === '\n' || c === '\r')) {
      row.push(value);
      value = '';
      closed = false;
      if (c !== ',') {
        if (c === '\r' && input[i + 1] === '\n') i++;
        rows.push(row);
        row = [];
      }
    } else {
      if (closed) throw Error('Invalid CSV quoting');
      value += c;
    }
  }
  if (quoted) throw Error('Unclosed CSV quote');
  if (value || row.length) {
    row.push(value);
    rows.push(row);
  }
  return rows.filter((r) => r.some((v) => v !== ''));
}
/** Shape checks shared by every CSV import: named, unique headers and no row wider than them. Shorter rows are padded with empty trailing values by the importer. */
export function validateCsvTable(
  headers: readonly string[],
  rows: readonly (readonly string[])[],
): void {
  if (!headers.length) throw Error('CSV is empty');
  const seen = new Set<string>();
  headers.forEach((name, i) => {
    if (!name.trim()) throw Error(`CSV header ${i + 1} is empty`);
    if (seen.has(name)) throw Error(`Duplicate CSV header: ${name}`);
    seen.add(name);
  });
  rows.forEach((values, i) => {
    if (values.length > headers.length)
      throw Error(`CSV row ${i + 2} has more values than the ${headers.length} headers`);
  });
}
