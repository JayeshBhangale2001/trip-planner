const TOKEN = 'mindspace-token';
const THEME = 'mindspace-theme';
const LAST_VAULT = 'mindspace-last-vault';
const BOOKMARKS = 'mindspace-bookmarks:';
const TABS = 'mindspace-tabs:';

const PREVIOUS_TOKEN = 'mosaic-token';
const PREVIOUS_THEME = 'mosaic-theme';
const PREVIOUS_BOOKMARKS = 'mosaic-bookmarks:';
const PREVIOUS_TABS = 'mosaic-tabs:';
const PREVIOUS_VAULT = 'Mosaic';
const CURRENT_VAULT = 'Mindspace';

export function migrateBrowserStorage(storage: Storage): void {
  moveKey(storage, PREVIOUS_TOKEN, TOKEN);
  moveKey(storage, PREVIOUS_THEME, THEME);
  const keys: string[] = [];
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (key) keys.push(key);
  }
  for (const key of keys) {
    if (key.startsWith(PREVIOUS_BOOKMARKS)) movePrefixed(storage, key, PREVIOUS_BOOKMARKS, BOOKMARKS);
    if (key.startsWith(PREVIOUS_TABS)) movePrefixed(storage, key, PREVIOUS_TABS, TABS);
  }
}

function moveKey(storage: Storage, from: string, to: string): void {
  if (storage.getItem(to) != null) {
    storage.removeItem(from);
    return;
  }
  const value = storage.getItem(from);
  if (value == null) return;
  storage.setItem(to, value);
  storage.removeItem(from);
}

function movePrefixed(storage: Storage, key: string, fromPrefix: string, toPrefix: string): void {
  const name = key.slice(fromPrefix.length);
  const nextName = name === PREVIOUS_VAULT ? CURRENT_VAULT : name;
  moveKey(storage, key, toPrefix + nextName);
}

export const storageKeys = { TOKEN, THEME, LAST_VAULT, BOOKMARKS, TABS };
