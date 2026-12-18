import { parseCell, parseDatabase, serializeDatabase, type DbProperty } from './database';
import type { FormulaValue } from './formula';

const writableTypes = new Set(['title', 'text', 'number', 'select', 'multi-select', 'status', 'date', 'checkbox', 'url', 'email', 'phone']);
export const bulkEditable = (property: DbProperty): boolean => writableTypes.has(property.type);
export interface BulkEditPreview {
  selected: number;
  changed: number;
  property: string;
  value: FormulaValue;
  samples: { id: string; label: string; before: FormulaValue; after: FormulaValue }[];
  source: string;
}
/** Pure, bounded preparation; the caller owns revision-checked persistence. */
export function previewDatabaseBulkEdit(source: string, ids: string[], propertyId: string, text: string, now: string): BulkEditPreview {
  if (source.length > 2_000_000) throw Error('Bulk edit supports databases up to 2 MB.');
  if (!Array.isArray(ids) || ids.length < 1 || ids.length > 500 || ids.some(id => typeof id !== 'string' || !id) || new Set(ids).size !== ids.length)
    throw Error('Select 1–500 distinct record IDs.');
  if (typeof text !== 'string' || text.length > 10_000) throw Error('The new value exceeds 10,000 characters.');
  if (typeof now !== 'string' || !Number.isFinite(Date.parse(now))) throw Error('A valid preview timestamp is required.');
  const db = parseDatabase(source);
  const property = db.properties.find(p => p.id === propertyId);
  if (!property || !bulkEditable(property)) throw Error('Choose a writable scalar or select property. Relations, files, rich content and calculated properties are not bulk editable.');
  const selected = new Set(ids);
  const rows = db.rows.filter(row => selected.has(row.id));
  if (rows.length !== ids.length) throw Error('A selected record no longer exists. Select the records again.');
  if (property.type === 'title' && !text.trim()) throw Error('A record name is required.');
  if (property.type === 'checkbox' && !/^(true|false|yes|no|1|0)$/i.test(text.trim())) throw Error('Use true or false for a checkbox.');
  const value = parseCell(property, property.type === 'checkbox' ? text.trim() : text);
  if (['select', 'status', 'multi-select'].includes(property.type)) {
    const values = Array.isArray(value) ? value : value === '' ? [] : [value];
    if (values.some(v => typeof v !== 'string' || !property.options?.includes(v))) throw Error('Choose existing property options.');
  }
  if (property.type === 'date' && text && /^\d{4}-\d{2}-\d{2}$/.test(text) && new Date(text).toISOString().slice(0, 10) !== text)
    throw Error('Use a real calendar date.');
  const title = db.properties.find(p => p.type === 'title')!;
  const samples: BulkEditPreview['samples'] = [];
  let changed = 0;
  for (const row of rows) {
    const before = row.values[property.id] ?? null;
    if (JSON.stringify(before) === JSON.stringify(value)) continue;
    if (samples.length < 20) samples.push({ id: row.id, label: String(row.values[title.id] ?? row.id), before, after: value });
    row.values = { ...row.values, [property.id]: Array.isArray(value) ? [...value] : value };
    row.updated = now;
    changed++;
  }
  const next = changed ? serializeDatabase(db) : source;
  if (next.length > 2_000_000) throw Error('The updated database exceeds 2 MB.');
  parseDatabase(next);
  return { selected: ids.length, changed, property: property.name, value, samples, source: next };
}

export interface BulkEditChange {
  propertyId: string;
  property: string;
  before: FormulaValue;
  after: FormulaValue;
}
export interface BulkEditsPreview {
  selected: number;
  changed: number;
  edits: { propertyId: string; property: string; value: FormulaValue }[];
  samples: { id: string; label: string; changes: BulkEditChange[] }[];
  source: string;
}
export interface BulkEditInput {
  propertyId: string;
  text: string;
}
function parseBulkValue(property: DbProperty, text: string): FormulaValue {
  if (typeof text !== 'string' || text.length > 10_000) throw Error('The new value exceeds 10,000 characters.');
  if (property.type === 'title' && !text.trim()) throw Error('A record name is required.');
  if (property.type === 'checkbox' && !/^(true|false|yes|no|1|0)$/i.test(text.trim())) throw Error('Use true or false for a checkbox.');
  const value = parseCell(property, property.type === 'checkbox' ? text.trim() : text);
  if (['select', 'status', 'multi-select'].includes(property.type)) {
    const values = Array.isArray(value) ? value : value === '' ? [] : [value];
    if (values.some(v => typeof v !== 'string' || !property.options?.includes(v))) throw Error('Choose existing property options.');
  }
  if (property.type === 'date' && text && /^\d{4}-\d{2}-\d{2}$/.test(text) && new Date(text).toISOString().slice(0, 10) !== text)
    throw Error('Use a real calendar date.');
  return value;
}
/** Atomic multi-property preparation: every edit is validated before any row changes. Pure; caller owns revision-checked persistence. */
export function previewDatabaseBulkEdits(source: string, ids: string[], edits: BulkEditInput[], now: string): BulkEditsPreview {
  if (source.length > 2_000_000) throw Error('Bulk edit supports databases up to 2 MB.');
  if (!Array.isArray(ids) || ids.length < 1 || ids.length > 500 || ids.some(id => typeof id !== 'string' || !id) || new Set(ids).size !== ids.length)
    throw Error('Select 1–500 distinct record IDs.');
  if (!Array.isArray(edits) || edits.length < 1 || edits.length > 10)
    throw Error('Choose 1–10 properties to edit.');
  if (typeof now !== 'string' || !Number.isFinite(Date.parse(now))) throw Error('A valid preview timestamp is required.');
  const db = parseDatabase(source);
  const seen = new Set<string>();
  const prepared = edits.map(edit => {
    if (!edit || typeof edit.propertyId !== 'string' || !edit.propertyId) throw Error('Choose a writable scalar or select property. Relations, files, rich content and calculated properties are not bulk editable.');
    if (seen.has(edit.propertyId)) throw Error('Each property can be edited once in a bulk edit.');
    seen.add(edit.propertyId);
    const property = db.properties.find(p => p.id === edit.propertyId);
    if (!property || !bulkEditable(property)) throw Error('Choose a writable scalar or select property. Relations, files, rich content and calculated properties are not bulk editable.');
    return { property, value: parseBulkValue(property, edit.text) };
  });
  const selected = new Set(ids);
  const rows = db.rows.filter(row => selected.has(row.id));
  if (rows.length !== ids.length) throw Error('A selected record no longer exists. Select the records again.');
  const title = db.properties.find(p => p.type === 'title')!;
  const samples: BulkEditsPreview['samples'] = [];
  let changed = 0;
  for (const row of rows) {
    const changes: BulkEditChange[] = [];
    for (const { property, value } of prepared) {
      const before = row.values[property.id] ?? null;
      if (JSON.stringify(before) !== JSON.stringify(value))
        changes.push({ propertyId: property.id, property: property.name, before, after: Array.isArray(value) ? [...value] : value });
    }
    if (!changes.length) continue;
    if (samples.length < 20) samples.push({ id: row.id, label: String(row.values[title.id] ?? row.id), changes });
    for (const change of changes) row.values = { ...row.values, [change.propertyId]: Array.isArray(change.after) ? [...change.after] : change.after };
    row.updated = now;
    changed++;
  }
  const next = changed ? serializeDatabase(db) : source;
  if (next.length > 2_000_000) throw Error('The updated database exceeds 2 MB.');
  parseDatabase(next);
  return { selected: ids.length, changed, edits: prepared.map(({ property, value }) => ({ propertyId: property.id, property: property.name, value })), samples, source: next };
}
