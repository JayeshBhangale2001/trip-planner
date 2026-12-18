import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  newDatabase,
  newRow,
  parseDatabase,
  serializeDatabase,
} from './database';
import { moveRowSelection } from './row-selection';
import {
  activeCellKey,
  buildRowPrefix,
  capPreviewLabels,
  isActiveCell,
  scrollTopForIndex,
  tableWindow,
} from './table-window';

describe('document-table windowing', () => {
  it('bounds rendered rows at 10k and 100k with matching spacer heights', () => {
    for (const count of [10_000, 100_000]) {
      const rowHeight = 44;
      const prefix = buildRowPrefix(new Array(count).fill(rowHeight));
      const viewport = 640;
      const overscan = 12;
      const maxRendered = Math.ceil(viewport / rowHeight) + 1 + overscan * 2;
      for (const scrollTop of [0, 44 * 100, 44 * 5000, 44 * count - viewport]) {
        const w = tableWindow({ prefix, scrollTop, viewportHeight: viewport, overscan });
        expect(w.end - w.start).toBeLessThanOrEqual(maxRendered);
        expect(w.topSpacer).toBe(prefix[w.start]);
        expect(w.bottomSpacer).toBe(prefix[count]! - prefix[w.end]!);
        expect(w.topSpacer + (prefix[w.end]! - prefix[w.start]!) + w.bottomSpacer).toBe(
          prefix[count],
        );
      }
      const atBottom = tableWindow({
        prefix,
        scrollTop: prefix[count]!,
        viewportHeight: viewport,
        overscan,
      });
      expect(atBottom.end).toBe(count);
      const atTop = tableWindow({ prefix, scrollTop: 0, viewportHeight: viewport, overscan });
      expect(atTop.start).toBe(0);
      expect(atTop.topSpacer).toBe(0);
    }
  });

  it('honours per-row height overrides in spacer math', () => {
    const prefix = buildRowPrefix([44, 1200, 44, 44]);
    expect(prefix).toEqual([0, 44, 1244, 1288, 1332]);
    const w = tableWindow({ prefix, scrollTop: 1200, viewportHeight: 44, overscan: 0 });
    expect(w.start).toBeLessThanOrEqual(1);
    expect(w.end).toBeGreaterThan(1);
    expect(w.topSpacer + w.bottomSpacer).toBeLessThan(1332);
  });

  it('handles empty data and invalid scroll values', () => {
    expect(tableWindow({ prefix: buildRowPrefix([]), scrollTop: 0, viewportHeight: 600 })).toEqual({
      start: 0,
      end: 0,
      topSpacer: 0,
      bottomSpacer: 0,
      totalHeight: 0,
    });
    const prefix = buildRowPrefix([44, 44]);
    expect(tableWindow({ prefix, scrollTop: Number.NaN, viewportHeight: 600 }).start).toBe(0);
    expect(tableWindow({ prefix, scrollTop: -50, viewportHeight: 600 }).start).toBe(0);
  });

  it('scrolls just enough to reveal a keyboard-focused row', () => {
    const prefix = buildRowPrefix(new Array(1000).fill(40));
    expect(scrollTopForIndex(prefix, 0, 400, 0)).toBe(0);
    expect(scrollTopForIndex(prefix, 5, 400, 0)).toBe(0);
    const down = scrollTopForIndex(prefix, 500, 400, 0);
    expect(down).toBe(prefix[501]! - 400);
    expect(scrollTopForIndex(prefix, 2, 400, down)).toBe(prefix[2]);
    expect(scrollTopForIndex(prefix, 999, 400, down)).toBe(prefix[1000]! - 400);
  });

  it('keyboard selection stays in range at 100k rows', () => {
    const ids = Array.from({ length: 100_000 }, (_, i) => 'row-' + i);
    expect(moveRowSelection(ids, [], '', 'ArrowDown', false)).toEqual({
      ids: ['row-0'],
      anchor: 'row-0',
    });
    expect(moveRowSelection(ids, [], '', 'ArrowUp', false)).toEqual({
      ids: ['row-99999'],
      anchor: 'row-99999',
    });
    expect(moveRowSelection(ids, ['row-99999'], 'row-99999', 'ArrowDown', false).ids).toEqual([
      'row-99999',
    ]);
    const step = moveRowSelection(ids, ['row-99997'], 'row-99997', 'ArrowDown', true);
    expect(step).toEqual({ ids: ['row-99997', 'row-99998'], anchor: 'row-99997' });
  });

  it('caps large relation previews and keys the single active editor cell', () => {
    expect(capPreviewLabels([])).toBe('');
    expect(capPreviewLabels(['a', 'b'])).toBe('a, b');
    expect(capPreviewLabels(['a', 'b', 'c', 'd', 'e'])).toBe('a, b, c +2 more');
    expect(capPreviewLabels(['a', 'b'], 1)).toBe('a +1 more');
    expect(isActiveCell(activeCellKey('r1', 'p1'), 'r1', 'p1')).toBe(true);
    expect(isActiveCell(activeCellKey('r1', 'p1'), 'r1', 'p2')).toBe(false);
    expect(isActiveCell(activeCellKey('r1', 'p1'), 'r2', 'p1')).toBe(false);
  });

  it('grid body mounts no cell editors or rich/button components per cell', () => {
    const html = readFileSync(
      new URL('../database-view.component.html', import.meta.url),
      'utf8',
    );
    const tbody = html.slice(html.indexOf('<tbody>'), html.indexOf('</tbody>'));
    expect(tbody).toContain('tableRows()');
    expect(tbody).toContain('isActiveCell(row, p)');
    expect(tbody).not.toContain('[ngTemplateOutlet]="cellEditor"');
    expect(tbody).not.toContain('<app-database-button');
    expect(tbody).not.toContain('<app-rich-cell');
    expect(tbody).not.toContain('<select\n        multiple');
  });
});

describe('scale round-trips retain types, relations and layout through renames', () => {
  it('10k rows survive serialize/parse with ids, types, relations and layout intact', () => {
    const db = newDatabase('Large');
    const titleId = db.properties[0]!.id;
    db.properties.push(
      { id: 'amount', name: 'Amount', type: 'number' },
      { id: 'done', name: 'Done', type: 'checkbox' },
      { id: 'due', name: 'Due', type: 'date' },
      { id: 'link', name: 'Link', type: 'relation', database: 'Large.database.json' },
    );
    const first = newRow(db);
    first.values[titleId] = 'Row 0';
    db.rows.push(first);
    for (let i = 1; i < 10_000; i++) {
      const row = newRow(db);
      row.values[titleId] = 'Row ' + i;
      row.values['amount'] = i;
      row.values['done'] = i % 2 === 0;
      row.values['due'] = '2026-12-18';
      row.values['link'] = [first.id];
      db.rows.push(row);
    }
    db.views[0]!.layout = {
      engine: 'table',
      widths: { amount: 240 },
      rowHeights: { [first.id]: 120 },
      wrap: true,
      density: 'tall',
    };
    const parsed = parseDatabase(serializeDatabase(db));
    expect(parsed.rows).toHaveLength(10_000);
    const row = parsed.rows[9999]!;
    expect(row.values['amount']).toBe(9999);
    expect(typeof row.values['amount']).toBe('number');
    expect(row.values['done']).toBe(false);
    expect(row.values['due']).toBe('2026-12-18');
    expect(row.values['link']).toEqual([first.id]);
    // Renames keep stable ids: layout keyed by property/row id still applies.
    parsed.name = 'Renamed large';
    parsed.properties.find((p) => p.id === 'amount')!.name = 'Price';
    const again = parseDatabase(serializeDatabase(parsed));
    expect(again.views[0]!.layout).toEqual(db.views[0]!.layout);
    expect(again.properties.find((p) => p.id === 'amount')!.name).toBe('Price');
    expect(again.rows[0]!.id).toBe(first.id);
  });
});
