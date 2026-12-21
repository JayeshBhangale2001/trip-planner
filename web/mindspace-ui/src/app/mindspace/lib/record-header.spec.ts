import { describe, expect, it } from 'vitest';
import { parseRecordBinding, groupRecordProperties, findRecord } from './record-header';
import { newDatabase, newRow, serializeDatabase, parseDatabase } from './database';

describe('parseRecordBinding', () => {
  it('reads the database/record frontmatter binding written for record pages', () => {
    const text = '---\ndatabase: Trips.database.json\nrecord: row-1\n---\n# Himachal\n';
    expect(parseRecordBinding(text)).toEqual({ database: 'Trips.database.json', record: 'row-1' });
  });

  it('returns null for ordinary pages and non-database bindings', () => {
    expect(parseRecordBinding('# Hello\n\nbody')).toBeNull();
    expect(parseRecordBinding('---\ndatabase: notes.md\nrecord: row-1\n---\n# X')).toBeNull();
    expect(parseRecordBinding('---\ndatabase: Trips.database.json\n---\n# X')).toBeNull();
    expect(parseRecordBinding('---\nrecord: row-1\n---\n# X')).toBeNull();
  });
});

describe('groupRecordProperties', () => {
  it('groups by schema placement, excludes title, and honours per-record overrides', () => {
    const db = newDatabase('Trips');
    const price = { id: 'price', name: 'Price', type: 'number' as const };
    db.properties.push(price);
    const notes = { id: 'notes', name: 'Notes', type: 'text' as const, placement: 'sidebar' as const };
    const secret = { ...notes, id: 'secret', name: 'Secret', placement: 'hidden' as const };
    db.properties.push(notes, secret);
    const row = newRow(db);
    row.placements = { [notes.id]: 'hidden' };
    const groups = groupRecordProperties(db, row);
    expect(groups.header.map((p) => p.id)).toContain(price.id);
    expect(groups.header.some((p) => p.type === 'title')).toBe(false);
    expect(groups.hidden.map((p) => p.id)).toEqual(expect.arrayContaining([notes.id, secret.id]));
    expect(groups.sidebar).toHaveLength(0);
  });

  it('round-trips through parseDatabase for a bound row lookup', () => {
    const db = newDatabase('Trips');
    const row = newRow(db);
    row.values[db.properties[0]!.id] = 'Himachal';
    db.rows.push(row);
    const parsed = parseDatabase(serializeDatabase(db));
    expect(findRecord(parsed, row.id)?.id).toBe(row.id);
    expect(findRecord(parsed, 'missing')).toBeNull();
  });
});
