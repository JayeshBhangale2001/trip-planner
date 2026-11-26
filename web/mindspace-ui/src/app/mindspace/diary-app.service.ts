import { Router } from '@angular/router';
import { Injectable, inject, signal } from '@angular/core';
import { VaultService } from './vault.service';
import { AuthService } from './auth.service';
import { VaultApi } from './vault-api';
import {
  APP_PATH,
  appStarter,
  prepareDiaryChange,
  parseAppManifest,
  type AppOperation,
  type DiaryChange,
} from './lib/diary-app';
@Injectable({ providedIn: 'root' })
export class DiaryAppService {
  private readonly router = inject(Router);
  readonly vault = inject(VaultService);
  private readonly auth = inject(AuthService);
  private readonly api = new VaultApi(this.auth);
  readonly completion = signal(0);
  readonly ready = signal(false);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly status = signal('');
  readonly pending = signal<{ key: string; operations: AppOperation[] } | null>(null);
  readonly undoKey = signal('');
  private scope = '';
  private generation = 0;
  async activate(): Promise<void> {
    const gen = ++this.generation;
    this.ready.set(false);
    let actor = this.auth.token();
    try {
      const part = actor.split('.')[1];
      if (part) {
        const payload = JSON.parse(atob(part.replace(/-/g, '+').replace(/_/g, '/')));
        if (typeof payload.sub === 'string') actor = payload.sub;
      }
    } catch {
      /* Legacy token uses a digest, never stored credentials. */
    }
    const { currentApiBase } = await import('./lib/server-config');
    const digest = await crypto.subtle.digest(
      'SHA-256',
      new TextEncoder().encode(JSON.stringify([currentApiBase(), this.vault.name(), actor])),
    );
    if (gen !== this.generation) return;
    const previousScope = this.scope;
    this.scope =
      'mindspace-app-' +
      Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
    this.error.set('');
    this.status.set('');
    if (previousScope !== this.scope) this.undoKey.set('');
    try {
      const raw = sessionStorage.getItem(this.scope);
      const p = raw ? JSON.parse(raw) : null;
      if (p && typeof p.key === 'string' && Array.isArray(p.operations)) this.pending.set(p);
      else this.pending.set(null);
    } catch {
      this.pending.set(null);
    }
    this.ready.set(true);
  }
  private writable() {
    if (!this.vault.writable() || this.vault.kind() !== 'server')
      throw Error('Saving app records requires an editable server vault.');
  }
  async install() {
    if (this.busy()) return;
    this.error.set('');
    try {
      this.writable();
      await this.activate();
      if (this.pending()) throw Error('Resolve the pending app request before installing.');
      const starter = appStarter();
      await this.send({ key: 'app-' + crypto.randomUUID(), operations: starter.operations });
      await this.router.navigate(['/v', this.vault.name()], { queryParams: { app: 'today' } });
    } catch (e) {
      this.error.set((e as Error).message);
      throw e;
    }
  }
  async save(change: DiaryChange, revision: number) {
    this.writable();
    if (this.busy()) throw Error('A save is already running.');
    if (this.pending()) throw Error('Resolve the pending save before making another change.');
    const m = parseAppManifest(this.vault.text(APP_PATH)),
      path = change.kind === 'goal' ? m.goals : m.entries;
    if (this.vault.dirty(path) || this.vault.revision(path) !== revision)
      throw Error(
        'This database changed while the form was open. Cancel and reopen to use its latest version. Your inputs are still here.',
      );
    const op = prepareDiaryChange(
      this.vault.text(APP_PATH),
      this.vault.text(path),
      revision,
      change,
      new Date().toISOString(),
    );
    await this.send({ key: 'diary-' + crypto.randomUUID(), operations: [op] });
  }
  async retry() {
    const p = this.pending();
    if (p) await this.send(p);
  }
  async forget() {
    if (this.busy()) return;
    this.pending.set(null);
    if (this.scope) sessionStorage.removeItem(this.scope);
    await this.vault.refresh();
    this.completion.update((n) => n + 1);
    this.status.set(
      'Pending request cleared. Review the diary before adding it again; a lost response may already have saved it.',
    );
  }
  private async send(p: { key: string; operations: AppOperation[] }) {
    this.writable();
    const context = this.vault.contextId(),
      account = this.auth.contextId();
    this.busy.set(true);
    this.error.set('');
    this.pending.set(p);
    try {
      try {
        if (this.scope) sessionStorage.setItem(this.scope, JSON.stringify(p));
      } catch {
        this.status.set(
          'Recovery storage unavailable. Keep this tab open until the save finishes.',
        );
      }
      const result = (await this.api.submitCommand(this.vault.name(), p.key, p.operations)) as {
        replayed?: boolean;
      };
      if (context !== this.vault.contextId() || account !== this.auth.contextId())
        throw Error('The active account or vault changed.');
      this.pending.set(null);
      if (this.scope) sessionStorage.removeItem(this.scope);
      this.undoKey.set(p.key);
      this.completion.update((n) => n + 1);
      this.status.set(
        result.replayed ? 'Save recovered without duplicate entries.' : 'Saved to your vault.',
      );
      await this.vault.refresh();
    } catch (e) {
      if (context === this.vault.contextId() && account === this.auth.contextId())
        this.error.set((e as Error).message);
      throw e;
    } finally {
      this.busy.set(false);
    }
  }
  async undo() {
    this.writable();
    const key = this.undoKey();
    if (!key || this.busy() || this.pending()) return;
    const context = this.vault.contextId(),
      account = this.auth.contextId();
    this.busy.set(true);
    try {
      await this.api.content(
        `vault/commands/undo?vault=${encodeURIComponent(this.vault.name())}&key=${encodeURIComponent(key)}`,
        {},
      );
      if (context !== this.vault.contextId() || account !== this.auth.contextId()) return;
      await this.vault.refresh();
      this.undoKey.set('');
      this.status.set('Last change undone.');
    } catch (e) {
      this.error.set((e as Error).message);
    } finally {
      this.busy.set(false);
    }
  }
}
