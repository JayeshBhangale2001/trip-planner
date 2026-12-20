import { describe, expect, it } from 'vitest';
import {
  clearPageState,
  loadPageState,
  pageStateKey,
  savePageState,
  type KeyValueStorage,
} from './app-page-state';

function memoryStorage(): KeyValueStorage & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => void map.set(k, v),
    removeItem: (k) => void map.delete(k),
  };
}

describe('app page state', () => {
  it('round-trips database view, selection, scroll and form drafts', () => {
    const storage = memoryStorage();
    const key = pageStateKey('Mindspace', 'Places.database.json');
    expect(key).toContain('Places.database.json');
    expect(
      savePageState(storage, key, {
        scrollTop: 120,
        database: {
          viewId: 'view-2',
          marked: ['row-1', 'row-3'],
          scrollTop: 640,
          formValues: { name: 'Peanut butter', calories: '190' },
          activeCell: { rowId: 'row-1', propertyId: 'cal', text: '18' },
        },
      }),
    ).toBe(true);
    expect(loadPageState(storage, key)).toEqual({
      scrollTop: 120,
      database: {
        viewId: 'view-2',
        marked: ['row-1', 'row-3'],
        scrollTop: 640,
        formValues: { name: 'Peanut butter', calories: '190' },
        activeCell: { rowId: 'row-1', propertyId: 'cal', text: '18' },
      },
    });
  });

  it('keys state per vault and path so tabs for other pages are untouched', () => {
    const storage = memoryStorage();
    savePageState(storage, pageStateKey('Mindspace', 'A.database.json'), { database: { viewId: 'a' } });
    savePageState(storage, pageStateKey('Mindspace', 'B.database.json'), { database: { viewId: 'b' } });
    expect(loadPageState(storage, pageStateKey('Mindspace', 'A.database.json'))?.database?.viewId).toBe('a');
    expect(loadPageState(storage, pageStateKey('Mindspace', 'B.database.json'))?.database?.viewId).toBe('b');
  });

  it('rejects malformed storage instead of restoring garbage', () => {
    const storage = memoryStorage();
    storage.setItem('k', 'not json');
    expect(loadPageState(storage, 'k')).toBeNull();
    storage.setItem('k', JSON.stringify({ database: { marked: 'nope', scrollTop: -5, formValues: { a: 1 } } }));
    expect(loadPageState(storage, 'k')).toBeNull();
    storage.setItem('k', JSON.stringify({ database: { marked: ['ok', 7], scrollTop: 42 } }));
    expect(loadPageState(storage, 'k')).toEqual({ database: { marked: ['ok'], scrollTop: 42 } });
  });

  it('removes the key when the state becomes empty (e.g. after a successful submit)', () => {
    const storage = memoryStorage();
    const key = pageStateKey('Mindspace', 'A.database.json');
    savePageState(storage, key, { database: { formValues: { name: 'x' } } });
    expect(savePageState(storage, key, {})).toBe(true);
    expect(storage.map.has(key)).toBe(false);
    savePageState(storage, key, { database: { formValues: { name: 'x' } } });
    clearPageState(storage, key);
    expect(loadPageState(storage, key)).toBeNull();
  });

  it('never throws when storage is unavailable', () => {
    const broken: KeyValueStorage = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('quota');
      },
      removeItem: () => {
        throw new Error('blocked');
      },
    };
    expect(loadPageState(broken, 'k')).toBeNull();
    expect(savePageState(broken, 'k', { scrollTop: 1 })).toBe(false);
    expect(() => clearPageState(broken, 'k')).not.toThrow();
  });
});
