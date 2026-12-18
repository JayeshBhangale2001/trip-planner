import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { moveRowSelection, selectionText, toggleRowSelection } from './row-selection';

describe('row selection', () => {
  const ids = ['a', 'b', 'c'];

  it('moves and extends without leaving the visible rows', () => {
    const first = moveRowSelection(ids, [], '', 'ArrowDown', false);
    expect(first).toEqual({ ids: ['a'], anchor: 'a' });
    const extended = moveRowSelection(ids, first.ids, first.anchor, 'ArrowDown', true);
    expect(extended).toEqual({ ids: ['a', 'b'], anchor: 'a' });
    expect(moveRowSelection(ids, ['c'], 'c', 'ArrowDown', false).ids).toEqual(['c']);
    expect(toggleRowSelection(['a'], 'a')).toEqual([]);
  });

  it('copies tab-separated text and does not keep tabs from a cell', () => {
    expect(selectionText(['Name', 'Cost'], [['Srinagar', '100'], ['Leh\t2', '40']])).toBe(
      'Name\tCost\nSrinagar\t100\nLeh 2\t40',
    );
    expect(selectionText(['N'], [['a\rb'], ['c\nd']])).toBe('N\na b\nc d');
  });
});

describe('community grid licence', () => {
  it('depends on AG Grid Community and not Enterprise', () => {
    const pkg = JSON.parse(readFileSync(new URL('../../../../package.json', import.meta.url), 'utf8')) as {
      dependencies: Record<string, string>;
    };
    expect(pkg.dependencies['ag-grid-community']).toBeTruthy();
    expect(Object.keys(pkg.dependencies).some((name) => name.includes('enterprise'))).toBe(false);
    const source = readFileSync(new URL('../ag-database-grid.component.ts', import.meta.url), 'utf8');
    expect(source).toContain("import('ag-grid-community')");
    expect(source).not.toContain('ag-grid-enterprise');
  });
});
