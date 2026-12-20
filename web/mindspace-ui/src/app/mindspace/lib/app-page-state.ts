/**
 * Per-tab page state for app pages and database pages.
 *
 * Leaving a full-screen app (Exit/Close, browser Back, route change) or
 * hiding the tab must not lose in-between edits. The shells keep the live
 * components mounted while toggling full-screen, and the components persist
 * their transient state here — selected view/tab, marked rows, table scroll,
 * an unsubmitted database form, an in-progress cell edit — in
 * `sessionStorage`, so returning (same tab) restores it. sessionStorage is
 * per-tab: opening the app in a new browser tab copies it once at open time
 * and never writes back to the original tab, so the original Mindspace tab
 * stays intact.
 *
 * Server-backed vault drafts (`draft-store`) and app-command pending saves
 * remain the durable layer; this is only the ephemeral UI state on top.
 */

export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface CellDraftState {
  rowId: string;
  propertyId: string;
  text: string;
}

export interface DatabasePageState {
  viewId?: string;
  marked?: string[];
  scrollTop?: number;
  formValues?: Record<string, string>;
  activeCell?: CellDraftState;
}

export interface AppPageState {
  database?: DatabasePageState;
  scrollTop?: number;
}

const MAX_MARKED = 500;
const MAX_FORM_ENTRIES = 100;
const MAX_TEXT_CHARS = 8_000;

export function pageStateKey(vault: string, path: string): string {
  return `mindspace-page-state:${vault}:${path}`;
}

function cleanStringList(value: unknown, max: number): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const out = value.filter((v): v is string => typeof v === 'string').slice(0, max);
  return out.length ? out : undefined;
}

function cleanNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined;
}

function cleanFormValues(value: unknown): Record<string, string> | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (typeof v === 'string' && Object.keys(out).length < MAX_FORM_ENTRIES) {
      out[k] = v.slice(0, MAX_TEXT_CHARS);
    }
  }
  return Object.keys(out).length ? out : undefined;
}

function cleanActiveCell(value: unknown): CellDraftState | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const c = value as Record<string, unknown>;
  if (typeof c['rowId'] !== 'string' || typeof c['propertyId'] !== 'string' || typeof c['text'] !== 'string') {
    return undefined;
  }
  return { rowId: c['rowId'], propertyId: c['propertyId'], text: c['text'].slice(0, MAX_TEXT_CHARS) };
}

/** Validate untrusted stored JSON into an {@link AppPageState}; null when unusable. */
export function parseAppPageState(raw: string | null): AppPageState | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    const state: AppPageState = {};
    const scrollTop = cleanNumber(parsed['scrollTop']);
    if (scrollTop !== undefined) state.scrollTop = scrollTop;
    const db = parsed['database'];
    if (db && typeof db === 'object' && !Array.isArray(db)) {
      const source = db as Record<string, unknown>;
      const database: DatabasePageState = {};
      if (typeof source['viewId'] === 'string') database.viewId = source['viewId'];
      const marked = cleanStringList(source['marked'], MAX_MARKED);
      if (marked) database.marked = marked;
      const dbScroll = cleanNumber(source['scrollTop']);
      if (dbScroll !== undefined) database.scrollTop = dbScroll;
      const formValues = cleanFormValues(source['formValues']);
      if (formValues) database.formValues = formValues;
      const activeCell = cleanActiveCell(source['activeCell']);
      if (activeCell) database.activeCell = activeCell;
      if (Object.keys(database).length) state.database = database;
    }
    return Object.keys(state).length ? state : null;
  } catch {
    return null;
  }
}

export function loadPageState(storage: KeyValueStorage, key: string): AppPageState | null {
  try {
    return parseAppPageState(storage.getItem(key));
  } catch {
    return null;
  }
}

/** Persist page state; returns false (never throws) when storage is unavailable/full. */
export function savePageState(storage: KeyValueStorage, key: string, state: AppPageState): boolean {
  try {
    if (!state.database && state.scrollTop === undefined) {
      storage.removeItem(key);
      return true;
    }
    storage.setItem(key, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

export function clearPageState(storage: KeyValueStorage, key: string): void {
  try {
    storage.removeItem(key);
  } catch {
    /* storage unavailable: nothing to clear */
  }
}

/** Generic small JSON snapshot in a KeyValueStorage (used for in-progress form drafts). */
export function saveSessionJson(storage: KeyValueStorage, key: string, value: unknown): boolean {
  try {
    storage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function loadSessionJson<T>(storage: KeyValueStorage, key: string): T | null {
  try {
    const raw = storage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export function clearSessionJson(storage: KeyValueStorage, key: string): void {
  clearPageState(storage, key);
}
