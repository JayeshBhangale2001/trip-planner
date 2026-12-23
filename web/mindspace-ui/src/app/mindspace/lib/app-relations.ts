import { appFileName } from './app-file-policy';
import {
  appQueries,
  appState,
  validateAppComposition,
  type AppComposition,
  type AppValue,
  type QueryResult,
} from './app-composition';
import { formatDateValue, formatNumberValue, parseDatabase, type DbProperty } from './database';
import type { FormulaValue } from './formula';
export function relationOptions(
  app: AppComposition,
  files: Record<string, string>,
  state: Record<string, AppValue>,
  actionId: string,
  property: string,
  search = '',
  page = 0,
) {
  const action = app.actions[actionId];
  if (!action || action.kind !== 'save-record') throw Error('Choose a save-record action.');
  const field = action.fields.find((f) => f.property === property),
    db = parseDatabase(files[app.queries[action.query].path]),
    p = db.properties.find((p) => p.id === property);
  if (!field?.query || p?.type !== 'relation' || app.queries[field.query]?.path !== p.database)
    throw Error('Choose a configured relation field.');
  const result = appQueries(app, files, appState(app, state), { query: field.query, search, page })[
    field.query
  ];
  return {
    query: field.query,
    path: p.database!,
    property,
    maxItems: field.maxItems ?? 100,
    required: field.required ?? false,
    count: result.count,
    page: result.page,
    pageCount: result.pageCount,
    limit: result.limit,
    offset: result.offset,
    options: result.rows.map((row) => ({
      id: row.id,
      title: relationTitle(row.values[result.titleProperty], row.id),
    })),
  };
}
export function queryRelationOptions(
  source: string,
  files: Record<string, string>,
  state: Record<string, AppValue>,
  action: string,
  property: string,
  search = '',
  page = 0,
) {
  return relationOptions(
    validateAppComposition(source, files),
    files,
    state,
    action,
    property,
    search,
    page,
  );
}
function relationTitle(value: unknown, id: string) {
  return (String(value ?? '').trim() || 'Untitled record (' + id + ')').slice(0, 180);
}
/** Labels only read databases explicitly declared by this app; IDs remain native values. */
export function appRecordFormatter(app: AppComposition, files: Record<string, string>) {
  const allowed = new Set(Object.values(app.queries).map((q) => q.path));
  const cache = new Map<string, { title: string; rows: Map<string, unknown> }>();
  const target = (path: string) => {
    if (!allowed.has(path) || typeof files[path] !== 'string') return null;
    if (!cache.has(path)) {
      if (files[path].length > 2000000) throw Error('Relation source exceeds app bounds.');
      const db = parseDatabase(files[path]);
      if (db.rows.length > 10000) throw Error('Relation source exceeds app bounds.');
      cache.set(path, {
        title: db.properties.find((p) => p.type === 'title')!.id,
        rows: new Map(db.rows.map((row) => [row.id, row.values])),
      });
    }
    return cache.get(path)!;
  };
  const label = (p: DbProperty, id: string) => {
    const db = p.database ? target(p.database) : null,
      row = db?.rows.get(id) as Record<string, FormulaValue> | undefined;
    return row ? relationTitle(row[db!.title], id) : 'Unavailable record (' + id + ')';
  };
  return {
    label,
    value: (q: QueryResult, key: string, v: unknown) => {
      const p = q.properties.find((p) => p.id === key);
      if (p?.type === 'files' && Array.isArray(v))
        return (
          v
            .slice(0, 100)
            .map((path) => appFileName(String(path)))
            .join(', ') + (v.length > 100 ? ` (+${v.length - 100} more)` : '')
        );
      if (p?.type === 'relation' && Array.isArray(v))
        return (
          v
            .slice(0, 100)
            .map((id) => label(p, String(id)))
            .join(', ') + (v.length > 100 ? ` (+${v.length - 100} more)` : '')
        );
      if (p?.type === 'date' && typeof v === 'string' && (p.dateFormat || p.includeTime || p.timeFormat || p.timeZone))
        return formatDateValue(v, p);
      if (p?.type === 'number' && typeof v === 'number' && (p.numberFormat !== undefined || p.numberScale !== undefined))
        return formatNumberValue(v, p.numberFormat, p.numberScale);
      return v === undefined || v === null
        ? ''
        : typeof v === 'object'
          ? JSON.stringify(v)
          : String(v);
    },
  };
}
