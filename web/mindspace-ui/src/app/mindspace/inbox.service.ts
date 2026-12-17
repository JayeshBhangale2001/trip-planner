import { Injectable, computed, signal } from '@angular/core';
import {
  MAX_INBOX_NOTICES,
  MAX_SEEN_IDS,
  parseInboxNotices,
  parseSeenIds,
  serializeInboxNotices,
  serializeSeenIds,
  unseen,
  type InboxNotice,
} from './lib/inbox';

/**
 * Local inbox state for the current vault: app notices the shell already
 * knows (successful installs, vault notices, failed saves surfaced through
 * vault.error) plus the ids of mentions/notices already shown in the inbox.
 * Persisted per vault in localStorage; nothing is sent to the server and no
 * activity is invented.
 */
@Injectable({ providedIn: 'root' })
export class InboxService {
  readonly notices = signal<InboxNotice[]>([]);
  readonly seenIds = signal<Set<string>>(new Set());
  readonly unseenNotices = computed(() => unseen(this.notices(), this.seenIds()));

  private boundVault = '';
  private sequence = 0;

  bind(vaultName: string): void {
    if (!vaultName || vaultName === this.boundVault) return;
    this.boundVault = vaultName;
    this.notices.set(parseInboxNotices(this.read(this.noticesKey())));
    this.seenIds.set(new Set(parseSeenIds(this.read(this.seenKey()))));
  }

  recordNotice(text: string, kind = 'notice'): void {
    const message = text.trim();
    if (!message) return;
    const now = Date.now();
    const notice: InboxNotice = {
      id: `notice:${now}:${this.sequence++}:${message}`,
      text: message,
      at: new Date(now).toISOString(),
      kind,
    };
    this.notices.update((current) => [notice, ...current].slice(0, MAX_INBOX_NOTICES));
    this.write(this.noticesKey(), serializeInboxNotices(this.notices()));
  }

  markSeen(ids: readonly string[]): void {
    const fresh = ids.filter((id) => id && !this.seenIds().has(id));
    if (!fresh.length) return;
    this.seenIds.update((current) => new Set([...current, ...fresh].slice(-MAX_SEEN_IDS)));
    this.write(this.seenKey(), serializeSeenIds(this.seenIds()));
  }

  private noticesKey(): string {
    return `mindspace-inbox-notices:${this.boundVault}`;
  }

  private seenKey(): string {
    return `mindspace-inbox-seen:${this.boundVault}`;
  }

  private read(key: string): string | null {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  }

  private write(key: string, value: string): void {
    if (!this.boundVault) return;
    try {
      localStorage.setItem(key, value);
    } catch {
      // Local inbox persistence is best-effort; the in-memory state still works.
    }
  }
}
