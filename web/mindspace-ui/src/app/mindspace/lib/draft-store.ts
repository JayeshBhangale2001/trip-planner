/**
 * Durable unsaved drafts (M11).
 *
 * A server-vault write that cannot reach the server (network interruption,
 * process/tab restart) must not lose the text. Before every server write
 * the vault service records the intended text here, keyed per
 * account/vault on this device (browser storage is the device boundary);
 * the entry is removed only when the server acknowledges the write.
 *
 * On reopening the vault, `classifyDraftRestore` decides the draft's
 * fate against the server's current text/revision:
 * - `already-saved`: the server already holds this exact text; drop it.
 * - `restore`: nobody else changed the file since the draft was based
 *   (`baseRevision` still current); replay the draft as a write carrying
 *   that base revision, so the server's If-Match check — not a blind
 *   overwrite — accepts it. The draft keeps one stable idempotency key
 *   across edits/replays until it is saved or discarded.
 * - `conflict`: the server moved on; surface the existing conflict flow
 *   instead of overwriting. The draft stays stored until the user
 *   reloads (discard) or overwrites deliberately.
 *
 * Storage failure handling is explicit: if the device store refuses the
 * draft (quota exhaustion), `saveDraft` evicts the oldest other draft
 * and retries once, then reports failure so the caller can warn the
 * user instead of silently losing the backup copy. Drafts of one
 * account are never visible to another account key, and sign-out clears
 * the signed-out account's entries deliberately.
 */
export interface DurableDraft {
  accountKey: string;
  vaultKey: string;
  path: string;
  text: string;
  /** Server revision the draft text was based on (0 = file did not exist). */
  baseRevision: number;
  /** Stable across edits of the same draft until saved/discarded. */
  idempotencyKey: string;
  updatedAt: number;
}

export interface DraftStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  readonly length?: number;
  key?(index: number): string | null;
}

export const DRAFT_PREFIX = 'mindspace-drafts:v1:';

/**
 * Stable per-account key for draft isolation, from the session payload.
 * `accountId` is the server's opaque, email-free account identifier;
 * legacy servers without it fall back to a single account bucket, and
 * server-token sessions (no account) use their own bucket.
 */
export function draftAccountKey(session: { accountId?: string | null; account?: boolean } | null | undefined): string {
  if (session?.accountId) return `account:${session.accountId}`;
  if (session?.account) return 'account:legacy';
  return 'server-token';
}

export function draftStoreKey(accountKey: string, vaultKey: string): string {
  return `${DRAFT_PREFIX}${encodeURIComponent(accountKey)}:${encodeURIComponent(vaultKey)}`;
}

export function newIdempotencyKey(): string {
  const cryptoObject = (globalThis as { crypto?: Crypto }).crypto;
  if (cryptoObject?.randomUUID) return cryptoObject.randomUUID();
  return `draft-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

interface DraftFile {
  version: 1;
  drafts: Record<string, DurableDraft>;
}

function isDraft(value: unknown): value is DurableDraft {
  if (!value || typeof value !== 'object') return false;
  const draft = value as Record<string, unknown>;
  return typeof draft['path'] === 'string' && typeof draft['text'] === 'string'
    && typeof draft['baseRevision'] === 'number'
    && typeof draft['idempotencyKey'] === 'string' && draft['idempotencyKey'].length > 0
    && typeof draft['updatedAt'] === 'number';
}

function readFile(storage: DraftStorage, accountKey: string, vaultKey: string): DraftFile {
  try {
    const raw = storage.getItem(draftStoreKey(accountKey, vaultKey));
    if (!raw) return { version: 1, drafts: {} };
    const parsed = JSON.parse(raw) as DraftFile;
    if (!parsed || typeof parsed !== 'object' || typeof parsed.drafts !== 'object' || parsed.drafts === null) {
      return { version: 1, drafts: {} };
    }
    const drafts: Record<string, DurableDraft> = {};
    for (const [path, draft] of Object.entries(parsed.drafts)) {
      if (isDraft(draft)) drafts[path] = { ...draft, path };
    }
    return { version: 1, drafts };
  } catch {
    return { version: 1, drafts: {} };
  }
}

function writeFile(storage: DraftStorage, accountKey: string, vaultKey: string, file: DraftFile): void {
  storage.setItem(draftStoreKey(accountKey, vaultKey), JSON.stringify(file));
}

export function loadDrafts(storage: DraftStorage, accountKey: string, vaultKey: string): DurableDraft[] {
  return Object.values(readFile(storage, accountKey, vaultKey).drafts)
    .sort((a, b) => a.updatedAt - b.updatedAt);
}

export function getDraft(
  storage: DraftStorage, accountKey: string, vaultKey: string, path: string
): DurableDraft | null {
  return readFile(storage, accountKey, vaultKey).drafts[path] ?? null;
}

export interface SaveDraftResult {
  saved: boolean;
  error?: string;
}

/**
 * Persist a draft. On a storage failure (quota exhaustion), evict the
 * oldest other draft in this account/vault and retry once; if the store
 * still refuses, report the failure instead of throwing or dropping it
 * silently.
 */
export function saveDraft(storage: DraftStorage, draft: DurableDraft): SaveDraftResult {
  const file = readFile(storage, draft.accountKey, draft.vaultKey);
  file.drafts[draft.path] = draft;
  try {
    writeFile(storage, draft.accountKey, draft.vaultKey, file);
    return { saved: true };
  } catch {
    const oldest = Object.values(file.drafts)
      .filter((entry) => entry.path !== draft.path)
      .sort((a, b) => a.updatedAt - b.updatedAt)[0];
    if (!oldest) return { saved: false, error: 'This device could not store a backup copy of the draft.' };
    delete file.drafts[oldest.path];
    try {
      writeFile(storage, draft.accountKey, draft.vaultKey, file);
      return { saved: true };
    } catch {
      return { saved: false, error: 'This device storage is full, so a backup copy of the draft could not be kept.' };
    }
  }
}

export function removeDraft(
  storage: DraftStorage, accountKey: string, vaultKey: string, path: string
): boolean {
  const file = readFile(storage, accountKey, vaultKey);
  if (!(path in file.drafts)) return false;
  delete file.drafts[path];
  try {
    writeFile(storage, accountKey, vaultKey, file);
    return true;
  } catch {
    return false;
  }
}

/** Remove every stored draft of one account (all its vaults) on this device. */
export function clearDraftsForAccount(storage: DraftStorage, accountKey: string): number {
  const prefix = `${DRAFT_PREFIX}${encodeURIComponent(accountKey)}:`;
  let removed = 0;
  const keys: string[] = [];
  if (typeof storage.key === 'function' && typeof storage.length === 'number') {
    for (let index = 0; index < storage.length; index++) {
      const key = storage.key(index);
      if (key) keys.push(key);
    }
  }
  for (const key of keys) {
    if (!key.startsWith(prefix)) continue;
    try {
      const raw = storage.getItem(key);
      const count = raw ? Object.keys((JSON.parse(raw) as DraftFile).drafts ?? {}).length : 0;
      storage.removeItem(key);
      removed += count;
    } catch { /* keep clearing the remaining keys */ }
  }
  return removed;
}

export type DraftRestoreAction = 'already-saved' | 'restore' | 'conflict';

/** Decide a stored draft's fate against the server's current text/revision. */
export function classifyDraftRestore(
  draft: Pick<DurableDraft, 'text' | 'baseRevision'>,
  serverText: string,
  serverRevision: number
): DraftRestoreAction {
  if (draft.text === serverText) return 'already-saved';
  if (serverRevision === draft.baseRevision) return 'restore';
  return 'conflict';
}
