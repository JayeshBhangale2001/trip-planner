import { describe, expect, it } from 'vitest';
import {
  classifyDraftRestore, clearDraftsForAccount, draftAccountKey, draftStoreKey, getDraft,
  loadDrafts, newIdempotencyKey, removeDraft, saveDraft, type DraftStorage, type DurableDraft
} from './draft-store';

class MemoryStorage implements DraftStorage {
  private readonly values = new Map<string, string>();
  failNextWrites = 0;
  alwaysFail = false;
  get length(): number { return this.values.size; }
  key(index: number): string | null { return [...this.values.keys()][index] ?? null; }
  getItem(key: string): string | null { return this.values.get(key) ?? null; }
  setItem(key: string, value: string): void {
    if (this.alwaysFail || this.failNextWrites > 0) {
      if (this.failNextWrites > 0) this.failNextWrites--;
      throw new Error('QuotaExceededError');
    }
    this.values.set(key, value);
  }
  removeItem(key: string): void { this.values.delete(key); }
}

function draft(overrides: Partial<DurableDraft> = {}): DurableDraft {
  return {
    accountKey: 'account:a1',
    vaultKey: 'vault-1',
    path: 'Notes/Day.md',
    text: 'draft text',
    baseRevision: 3,
    idempotencyKey: 'key-1',
    updatedAt: 100,
    ...overrides
  };
}

describe('draftAccountKey', () => {
  it('prefers the stable server accountId and isolates token sessions', () => {
    expect(draftAccountKey({ accountId: 'abc123', account: true })).toBe('account:abc123');
    expect(draftAccountKey({ account: true })).toBe('account:legacy');
    expect(draftAccountKey({ name: 'Test' } as never)).toBe('server-token');
    expect(draftAccountKey(null)).toBe('server-token');
    expect(draftAccountKey(undefined)).toBe('server-token');
  });
});

describe('durable drafts', () => {
  it('saves, loads and removes per account/vault without leaking across accounts', () => {
    const storage = new MemoryStorage();
    expect(saveDraft(storage, draft()).saved).toBe(true);
    expect(saveDraft(storage, draft({ accountKey: 'account:other', path: 'Other.md', text: 'theirs' })).saved).toBe(true);
    expect(getDraft(storage, 'account:a1', 'vault-1', 'Notes/Day.md')?.text).toBe('draft text');
    expect(loadDrafts(storage, 'account:a1', 'vault-1').map((entry) => entry.path)).toEqual(['Notes/Day.md']);
    expect(loadDrafts(storage, 'account:other', 'vault-1').map((entry) => entry.path)).toEqual(['Other.md']);
    expect(removeDraft(storage, 'account:a1', 'vault-1', 'Notes/Day.md')).toBe(true);
    expect(getDraft(storage, 'account:a1', 'vault-1', 'Notes/Day.md')).toBeNull();
    expect(getDraft(storage, 'account:other', 'vault-1', 'Other.md')?.text).toBe('theirs');
  });

  it('keeps drafts of different vaults apart under one account', () => {
    const storage = new MemoryStorage();
    saveDraft(storage, draft());
    saveDraft(storage, draft({ vaultKey: 'vault-2', text: 'second vault' }));
    expect(draftStoreKey('account:a1', 'vault-1')).not.toBe(draftStoreKey('account:a1', 'vault-2'));
    expect(getDraft(storage, 'account:a1', 'vault-2', 'Notes/Day.md')?.text).toBe('second vault');
  });

  it('evicts the oldest other draft once when storage is full, then reports failure honestly', () => {
    const storage = new MemoryStorage();
    saveDraft(storage, draft({ path: 'Old.md', updatedAt: 1 }));
    storage.failNextWrites = 1;
    const recovered = saveDraft(storage, draft({ path: 'New.md', updatedAt: 2 }));
    expect(recovered.saved).toBe(true);
    expect(getDraft(storage, 'account:a1', 'vault-1', 'Old.md')).toBeNull();
    expect(getDraft(storage, 'account:a1', 'vault-1', 'New.md')?.text).toBe('draft text');

    storage.alwaysFail = true;
    const failed = saveDraft(storage, draft({ path: 'Blocked.md', updatedAt: 3 }));
    expect(failed.saved).toBe(false);
    expect(failed.error).toContain('full');
  });

  it('clears only the signed-out account\u2019s drafts', () => {
    const storage = new MemoryStorage();
    saveDraft(storage, draft());
    saveDraft(storage, draft({ vaultKey: 'vault-2' }));
    saveDraft(storage, draft({ accountKey: 'account:other' }));
    expect(clearDraftsForAccount(storage, 'account:a1')).toBe(2);
    expect(loadDrafts(storage, 'account:a1', 'vault-1')).toEqual([]);
    expect(loadDrafts(storage, 'account:other', 'vault-1')).toHaveLength(1);
  });

  it('tolerates corrupt stored JSON', () => {
    const storage = new MemoryStorage();
    storage.setItem(draftStoreKey('account:a1', 'vault-1'), '{not json');
    expect(loadDrafts(storage, 'account:a1', 'vault-1')).toEqual([]);
    expect(saveDraft(storage, draft()).saved).toBe(true);
  });

  it('mints distinct idempotency keys', () => {
    expect(newIdempotencyKey()).not.toBe(newIdempotencyKey());
  });
});

describe('classifyDraftRestore', () => {
  it('drops drafts the server already holds, restores untouched bases and conflicts moved servers', () => {
    const entry = draft();
    expect(classifyDraftRestore(entry, 'draft text', 9)).toBe('already-saved');
    expect(classifyDraftRestore(entry, 'server original', 3)).toBe('restore');
    expect(classifyDraftRestore(entry, 'server moved on', 4)).toBe('conflict');
  });
});
