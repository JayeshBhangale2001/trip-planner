export interface RecentVault {
  id: string;
  name: string;
  openedAt: number;
  handle: FileSystemDirectoryHandle;
}

const DB_NAME = 'mindspace-vaults';
const PREVIOUS_DB = 'mosaic-vaults';
const STORE = 'recent';

export async function migrateVaultDb(): Promise<void> {
  try {
    if (indexedDB.databases) {
      const known = await indexedDB.databases();
      if (!known.some((row) => row.name === PREVIOUS_DB)) return;
    }
    const previous = await readStore(PREVIOUS_DB);
    if (!previous.length) return;
    const current = await listRecentVaults();
    if (!current.length) {
      for (const row of previous) await rememberVault(row.handle);
    }
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.deleteDatabase(PREVIOUS_DB);
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
      request.onblocked = () => resolve();
    });
  } catch {
    /* the previous database is optional */
  }
}

function readStore(name: string): Promise<RecentVault[]> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(name);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) {
        db.close();
        resolve([]);
        return;
      }
      const read = db.transaction(STORE).objectStore(STORE).getAll();
      read.onsuccess = () => {
        db.close();
        resolve((read.result as RecentVault[]) ?? []);
      };
      read.onerror = () => {
        db.close();
        reject(read.error);
      };
    };
  });
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'id' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function listRecentVaults(): Promise<RecentVault[]> {
  try {
    const db = await openDb();
    const rows = await new Promise<RecentVault[]>((resolve, reject) => {
      const request = db.transaction(STORE).objectStore(STORE).getAll();
      request.onsuccess = () => resolve((request.result as RecentVault[]) ?? []);
      request.onerror = () => reject(request.error);
    });
    db.close();
    return rows.sort((a, b) => b.openedAt - a.openedAt);
  } catch {
    return [];
  }
}

export async function rememberVault(handle: FileSystemDirectoryHandle): Promise<void> {
  const db = await openDb();
  let id: string = crypto.randomUUID();
  for (const recent of await listRecentVaults()) {
    try { if (await recent.handle.isSameEntry(handle)) { id = recent.id; break; } } catch { /* revoked folder permissions */ }
  }
  const row: RecentVault = { id, name: handle.name, openedAt: Date.now(), handle };
  await new Promise<void>((resolve, reject) => {
    const request = db.transaction(STORE, 'readwrite').objectStore(STORE).put(row);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
  db.close();
}

export async function forgetVault(id: string): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const request = db.transaction(STORE, 'readwrite').objectStore(STORE).delete(id);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
  db.close();
}
