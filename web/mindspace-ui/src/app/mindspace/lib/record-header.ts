import { parseFrontmatter } from './frontmatter';
import {
  effectivePlacement,
  isDatabasePath,
  type Database,
  type DbProperty,
  type DbRow,
  type PeekPlacement,
} from './database';

/**
 * Live full-page record header (P-03 follow-up).
 *
 * A database record opened as a full page carries a frontmatter binding
 * (`database:` + `record:`) written by `recordPageContent`. The header reads
 * that binding, loads the bound database live from the vault, and renders the
 * record's properties grouped by their effective placement — the same
 * header/sidebar/hidden zones the peek shows, with no view context (a full
 * page has no view, so schema placement and per-record overrides decide).
 * The title property is excluded: the page H1 already carries the title.
 */
export interface RecordBinding {
  database: string;
  record: string;
}

export function parseRecordBinding(text: string): RecordBinding | null {
  const data = parseFrontmatter(text).data;
  const database = data['database'];
  const record = data['record'];
  if (typeof database !== 'string' || typeof record !== 'string') return null;
  if (!database.trim() || !record.trim() || !isDatabasePath(database.trim())) return null;
  return { database: database.trim(), record: record.trim() };
}

export interface RecordPropertyGroups {
  header: DbProperty[];
  sidebar: DbProperty[];
  hidden: DbProperty[];
}

export function groupRecordProperties(db: Database, row: DbRow): RecordPropertyGroups {
  const groups: RecordPropertyGroups = { header: [], sidebar: [], hidden: [] };
  for (const property of db.properties) {
    if (property.type === 'title') continue;
    const placement: PeekPlacement = effectivePlacement(row, undefined, property);
    groups[placement].push(property);
  }
  return groups;
}

export function findRecord(db: Database, recordId: string): DbRow | null {
  return db.rows.find((row) => row.id === recordId) ?? null;
}
