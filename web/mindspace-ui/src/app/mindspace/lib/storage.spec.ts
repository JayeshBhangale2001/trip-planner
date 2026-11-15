import { describe, expect, it } from 'vitest';
import { migrateBrowserStorage } from './storage';

function memory(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (key) => data.get(key) ?? null,
    key: (index) => [...data.keys()][index] ?? null,
    removeItem: (key) => data.delete(key),
    setItem: (key, value) => data.set(key, value)
  };
}

describe('migrateBrowserStorage', () => {
  it('copies the previous token, theme, bookmarks, and tabs', () => {
    const storage = memory();
    storage.setItem('mosaic-token', 'secret');
    storage.setItem('mosaic-theme', 'light');
    storage.setItem('mosaic-bookmarks:Mosaic', '["Welcome.md"]');
    storage.setItem('mosaic-tabs:Notes', '[]');
    migrateBrowserStorage(storage);
    expect(storage.getItem('mindspace-token')).toBe('secret');
    expect(storage.getItem('mindspace-theme')).toBe('light');
    expect(storage.getItem('mindspace-bookmarks:Mindspace')).toBe('["Welcome.md"]');
    expect(storage.getItem('mindspace-tabs:Notes')).toBe('[]');
    expect(storage.getItem('mosaic-token')).toBeNull();
    expect(storage.getItem('mosaic-bookmarks:Mosaic')).toBeNull();
  });

  it('does not overwrite a key that is already set', () => {
    const storage = memory();
    storage.setItem('mosaic-token', 'old');
    storage.setItem('mindspace-token', 'new');
    migrateBrowserStorage(storage);
    expect(storage.getItem('mindspace-token')).toBe('new');
    expect(storage.getItem('mosaic-token')).toBeNull();
  });
});
