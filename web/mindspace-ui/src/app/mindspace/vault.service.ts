import {exportFile} from './lib/file-export';
import {safeVaultPath} from './lib/database';
import { rewriteConnectedReferences } from './lib/connected-references';
import { Injectable, computed, inject, signal } from '@angular/core';
import { unzipSync, zipSync } from 'fflate';
import { AuthService } from './auth.service';
import { FileSystemDriver, MemoryDriver, commonRoot, type VaultDriver, type VaultFile } from './drivers';
import { ServerDriver } from './server-driver';
import { VaultApi, VaultConflict, VaultRequestError } from './vault-api';
import { parseWikiInner, resolveLinkTarget } from './lib/wikilinks';
import { basename, dirname, encodeVaultPath, extname, isImagePath, isTextPath, mimeType, normalizePath, stem } from './lib/paths';
import { forgetVault, listRecentVaults, migrateVaultDb, rememberVault, type RecentVault } from './vault-db';
import { storageKeys } from './lib/storage';
import { classifyRemoteChange } from './lib/remote-sync';
import {
  classifyDraftRestore, clearDraftsForAccount, draftAccountKey, getDraft, loadDrafts,
  newIdempotencyKey, removeDraft, saveDraft, type DraftStorage
} from './lib/draft-store';
import { batchesOf, filePayload, type ConflictMode, type LocalFile } from './lib/upload';
import { DEFAULT_VAULT, type VaultSummary } from './vault-api';

interface DirectoryPickerWindow {
  showDirectoryPicker?: (options?: { mode?: 'read' | 'readwrite'; id?: string }) => Promise<FileSystemDirectoryHandle>;
}

export interface VaultWrite {
  path: string;
  origin: string;
  text: string;
}

@Injectable({ providedIn: 'root' })
export class VaultService {
  readonly files = signal<VaultFile[]>([]);
  readonly texts = signal<Map<string, string>>(new Map());
  readonly urls = signal<Record<string, string>>({});
  readonly name = signal('');
  readonly writable = signal(false);
  readonly displayName = computed(() => this.vaults().find((item) => item.name === this.name())?.displayName || this.name());
  readonly kind = signal<'filesystem' | 'memory' | 'server' | null>(null);
  readonly conflict = signal<{ path: string; serverText: string; serverRevision: number; localText: string } | null>(null);
  readonly ready = signal(false);
  readonly loading = signal(false);
  readonly error = signal('');
  readonly notice = signal('');
  readonly saveState = signal<'idle' | 'saving' | 'saved' | 'error' | 'readonly'>('idle');
  readonly lastWrite = signal<VaultWrite | null>(null);
  readonly recents = signal<RecentVault[]>([]);
  readonly vaults = signal<VaultSummary[]>([]);
  readonly uploadProgress = signal<{ done: number; total: number; label: string } | null>(null);
  readonly supportsDirectoryPicker = typeof window !== 'undefined' && 'showDirectoryPicker' in window;

  readonly filePaths = computed(() => this.files().filter((file) => file.kind === 'file').map((file) => file.path));

  private readonly contextGeneration=signal(0);
  readonly contextId=this.contextGeneration.asReadonly();
  private driver: VaultDriver | null = null;
  private readonly auth = inject(AuthService);
  private readonly api = new VaultApi(this.auth);
  readonly dirtyTick = signal(0);
  private readonly dirtyGen = new Map<string, number>();
  private readonly attachmentPaths = new Set<string>();
  private readonly pendingText = new Map<string, string>();
  /** Draft isolation bucket for this device; set from the server session on openServer. */
  private draftAccount = 'server-token';
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private polling = false;

  constructor() {
    void this.prepareBrowser();
  }

  private async prepareBrowser(): Promise<void> {
    await migrateVaultDb();
    await this.refreshRecents();
  }

  touchDirty(path: string): void {
    this.dirtyGen.set(path, (this.dirtyGen.get(path) ?? 0) + 1);
    this.dirtyTick.update((tick) => tick + 1);
  }

  dirty(path: string): boolean {
    this.dirtyTick();
    return this.isDirty(path);
  }

  revision(path:string):number { return this.driver instanceof ServerDriver ? this.driver.revision(path) : 0; }
  async refresh():Promise<void> { if(this.kind()==='server') await this.refreshServer(); else await this.refreshList(); }

  text(path: string): string {
    return this.texts().get(path) ?? '';
  }

  async openDirectory(): Promise<void> {
    const picker = (window as unknown as DirectoryPickerWindow).showDirectoryPicker;
    if (!picker) {
      this.error.set('This browser cannot open a local folder. Chrome or Edge can. A zip or folder upload still opens read-only.');
      return;
    }
    try {
      const handle = await picker({ mode: 'readwrite', id: 'mindspace-vault' });
      await this.openHandle(handle);
    } catch (err) {
      if (isAbort(err)) return;
      this.error.set(messageOf(err, 'Could not open that folder.'));
    }
  }

  async openHandle(handle: FileSystemDirectoryHandle): Promise<void> {
    const permission = await requestWrite(handle);
    if (permission !== 'granted') {
      this.error.set(`Mindspace needs permission to read “${handle.name}”.`);
      return;
    }
    await this.use(new FileSystemDriver(handle));
    try {
      await rememberVault(handle);
      await this.refreshRecents();
    } catch {
      this.notice.set('Opened the folder, but this browser did not keep it in the recent list.');
    }
  }

  async reopen(recent: RecentVault): Promise<void> {
    try {
      await this.openHandle(recent.handle);
    } catch (err) {
      this.error.set(messageOf(err, 'That folder is no longer available. Open it again.'));
      await forgetVault(recent.id);
      await this.refreshRecents();
    }
  }

  async forget(recent: RecentVault): Promise<void> {
    await forgetVault(recent.id);
    await this.refreshRecents();
  }

  async openDemo(): Promise<void> {
    this.loading.set(true);
    this.error.set('');
    try {
      const response = await fetch('/welcome-vault-manifest.json');
      if (!response.ok) throw new Error('The welcome vault was not included in this build.');
      const manifest = (await response.json()) as { name?: string; files?: string[] };
      const paths = manifest.files ?? [];
      const map = new Map<string, Uint8Array>();
      await pooled(paths, 8, async (path) => {
        const file = await fetch(`/welcome-vault/${encodeVaultPath(path)}`);
        if (!file.ok) return;
        map.set(path, new Uint8Array(await file.arrayBuffer()));
      });
      if (!map.size) throw new Error('The welcome vault did not contain any files.');
      await this.use(new MemoryDriver(manifest.name || 'Welcome', map, true));
      this.notice.set('Welcome vault, kept in this tab. Edits stay in the browser until you copy them to a server vault.');
    } catch (err) {
      this.error.set(messageOf(err, 'Could not open the welcome vault.'));
    } finally {
      this.loading.set(false);
    }
  }

  async openZip(file: File): Promise<void> {
    this.loading.set(true);
    this.error.set('');
    try {
      const unzipped = unzipSync(new Uint8Array(await file.arrayBuffer()));
      const entries = Object.entries(unzipped).filter(([name]) => name && !name.endsWith('/') && !name.startsWith('__MACOSX/') && !name.split('/').includes('.DS_Store'));
      const prefix = commonRoot(entries.map(([name]) => name));
      const map = new Map<string, Uint8Array>();
      for (const [name, data] of entries) {
        const path = normalizePath(prefix ? name.slice(prefix.length) : name);
        if (path) map.set(path, data);
      }
      await this.use(new MemoryDriver(file.name.replace(/\.zip$/i, ''), map, false));
      this.notice.set('Zip opened read-only. Nothing is written back to the archive.');
    } catch (err) {
      this.error.set(messageOf(err, 'Could not read that zip.'));
    } finally {
      this.loading.set(false);
    }
  }

  async openUploadedFolder(fileList: FileList): Promise<void> {
    this.loading.set(true);
    this.error.set('');
    try {
      const files = [...fileList];
      const relative = files.map((file) => (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name);
      const prefix = commonRoot(relative);
      const map = new Map<string, Uint8Array>();
      await pooled(files, 6, async (file) => {
        const raw = (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
        const path = normalizePath(prefix ? raw.slice(prefix.length) : raw);
        if (!path) return;
        map.set(path, new Uint8Array(await file.arrayBuffer()));
      });
      const folderName = prefix.replace(/\/$/, '') || 'Uploaded folder';
      await this.use(new MemoryDriver(folderName, map, false));
      this.notice.set('Folder upload is read-only. Chrome or Edge can open the same folder with write access.');
    } catch (err) {
      this.error.set(messageOf(err, 'Could not read that folder.'));
    } finally {
      this.loading.set(false);
    }
  }

  close(): void {
    this.stopPoll();
    this.conflict.set(null);
    this.dirtyGen.clear();
    this.revokeUrls();
    this.clearSnippets();
    this.pendingText.clear();
    this.driver = null;
    this.contextGeneration.update(n=>n+1);
    this.files.set([]);
    this.texts.set(new Map());
    this.ready.set(false);
    this.name.set('');
    this.vaults.set([]);
    this.kind.set(null);
    this.writable.set(false);
    this.saveState.set('idle');
    this.notice.set('');
  }

  private readonly editors = new Map<string, { path: () => string; flush: () => Promise<void> }>();
  registerEditor(id: string, path: () => string, flush: () => Promise<void>): () => void {
    this.editors.set(id, { path, flush }); return () => { this.editors.delete(id); };
  }
  async flushEditors(path: string): Promise<void> {
    for (const editor of this.editors.values()) if (editor.path() === path) await editor.flush();
  }

  discardDraft(path: string): void {
    if (this.conflict()?.path === path) this.reloadConflict();
    this.pendingText.delete(path);
    this.removeStoredDraft(path);
    this.dirtyGen.set(path, 0);
    this.dirtyTick.update(n => n + 1);
    this.saveState.set(this.writable() ? 'saved' : 'readonly');
  }

  editingText(path: string): string { return this.pendingText.get(path) ?? this.text(path); }

  async attachFile(file: File): Promise<string> {
    const driver = this.driver;
    if (!driver?.writable) throw new Error('This vault is read-only.');
    if (file.size > 4_000_000) throw new Error('Attachments are limited to 4 MB. Link larger media by URL.');
    const name = file.name.replace(/[\\/<>:"|?*\x00-\x1f]/g, '_') || 'attachment';
    const dot = name.lastIndexOf('.');
    const base = dot > 0 ? name.slice(0, dot) : name;
    const extension = dot > 0 ? name.slice(dot) : '';
    let path = `Attachments/${name}`, count = 1;
    while (this.filePaths().includes(path) || this.attachmentPaths.has(path)) path = `Attachments/${base} (${count++})${extension}`;
    this.attachmentPaths.add(path);
    try {
      await driver.write(path, new Uint8Array(await file.arrayBuffer()));
      if (this.driver !== driver) throw new Error('Vault changed during upload.');
      await this.refreshList();
      await this.ensureUrl(path);
      return path;
    } finally { this.attachmentPaths.delete(path); }
  }

  async ensureText(path: string): Promise<string> {
    const cached = this.texts().get(path);
    if (cached !== undefined) return cached;
    const driver = this.driver;
    if (!driver || !this.filePaths().includes(path)) throw new Error('File is unavailable.');
    const bytes = await driver.read(path);
    if (driver !== this.driver) throw new Error('Vault changed while reading.');
    const text = new TextDecoder().decode(bytes);
    this.texts.update(current => new Map(current).set(path, text));
    return text;
  }

  async ensureUrl(path: string): Promise<string | null> {
    const existing = this.urls()[path];
    const driver = this.driver;
    if (existing || !driver) return existing ?? null;
    if (!this.filePaths().includes(path)) return null;
    try {
      const bytes = await driver.read(path);
      if (this.driver !== driver) return null;
      const url = URL.createObjectURL(new Blob([bytes.slice()], { type: mimeType(path) }));
      this.urls.update((current) => ({ ...current, [path]: url }));
      return url;
    } catch {
      return null;
    }
  }

  private readonly inFlightWrites = new Set<Promise<void>>();
  writeText(path: string, text: string, origin: string): Promise<void> {
    const work = this.performWrite(path, text, origin);
    this.inFlightWrites.add(work);
    return work.finally(() => this.inFlightWrites.delete(work));
  }
  private async performWrite(path: string, text: string, origin: string): Promise<void> {
    const driver = this.driver;
    if (!this.driver) return;
    if (!this.driver.writable) {
      this.saveState.set('readonly');
      return;
    }
    const generation = this.dirtyGen.get(path) ?? 0;
    this.pendingText.set(path, text);
    if (driver instanceof ServerDriver) this.persistDraft(path, text, driver);
    this.saveState.set('saving');
    let succeeded = false;
    try {
      await driver!.write(path, new TextEncoder().encode(text));
      if (this.driver !== driver) return;
      succeeded = true;
      const next = new Map(this.texts());
      next.set(path, text);
      this.texts.set(next);
      this.lastWrite.set({ path, origin, text });
      this.touchFile(path, text.length);
      if ((this.dirtyGen.get(path) ?? 0) === generation) this.dirtyGen.set(path, 0);
      this.dirtyTick.update((tick) => tick + 1);
      this.saveState.set('saved');
      if (path.startsWith('.obsidian/')) this.applySnippets();
    } catch (err) {
      if (err instanceof VaultConflict) {
        this.conflict.set({ path, serverText: err.text, serverRevision: err.revision, localText: text });
        this.saveState.set('error');
        return;
      }
      this.saveState.set('error');
      this.error.set(messageOf(err, 'Could not save.'));
    } finally {
      if (succeeded && this.pendingText.get(path) === text) {
        this.pendingText.delete(path);
        this.removeStoredDraft(path);
      }
    }
  }

  async writeBytes(path: string, data: Uint8Array): Promise<void> {
    if (!this.driver?.writable) {
      this.error.set('This vault is read-only.');
      return;
    }
    if (isTextPath(path)) {
      await this.writeText(path, new TextDecoder().decode(data), 'upload');
      await this.refreshList();
      return;
    }
    await this.driver.write(path, data);
    const existing = this.urls()[path];
    if (existing) URL.revokeObjectURL(existing);
    if (isImagePath(path)) {
      const url = URL.createObjectURL(new Blob([data.slice()], { type: mimeType(path) }));
      this.urls.update((current) => ({ ...current, [path]: url }));
    }
    await this.refreshList();
  }

  async reload(): Promise<void> {
    if (this.driver instanceof ServerDriver) await this.refreshServer();
    else if (this.driver) this.files.set(await this.driver.list());
  }

  async duplicatePath(path: string): Promise<string | null> {
    if (!this.driver?.writable) return null;
    const taken = new Set(this.files().map((file) => file.path));
    const dest = copyName(path, taken);
    const folder = this.files().find((file) => file.path === path && file.kind === 'folder');
    if (folder) {
      await this.mkdir(dest);
      for (const file of this.files()) {
        if (file.kind !== 'file' || !file.path.startsWith(`${path}/`)) continue;
        const bytes = await this.driver.read(file.path);
        await this.writeBytes(dest + file.path.slice(path.length), bytes);
      }
      return dest;
    }
    await this.writeBytes(dest, await this.driver.read(path));
    return dest;
  }

  async prepareNavigation(): Promise<void> {
    await this.saveBeforeLeaving('Save or resolve unsaved changes before opening connected apps.');
  }

  async signOut(): Promise<void> {
    await this.saveBeforeLeaving('Save or resolve unsaved changes before signing out.');
    const storage = this.draftStorage();
    if (storage) clearDraftsForAccount(storage, this.draftAccount);
    localStorage.removeItem(storageKeys.LAST_VAULT);
    await this.auth.signOut();
  }

  private async saveBeforeLeaving(message: string): Promise<void> {
    for (const editor of this.editors.values()) await editor.flush();
    await Promise.all([...this.inFlightWrites]);
    if (this.pendingText.size || this.conflict() || [...this.dirtyGen.values()].some(n => n > 0)) {
      throw new Error(message);
    }
  }

  async openServer(name = DEFAULT_VAULT): Promise<void> {
    this.loading.set(true);
    this.error.set('');
    try {
      await this.saveBeforeLeaving('Save or resolve unsaved changes before switching workspaces.');
      this.draftAccount = draftAccountKey(await this.api.session());
      const snapshot = await this.api.snapshot(name);
      this.stopPoll();
      await this.use(new ServerDriver(this.api, name, snapshot));
      localStorage.setItem(storageKeys.LAST_VAULT, snapshot.name);
      this.startPoll();
      await this.refreshVaults();
    } catch (err) {
      this.error.set(messageOf(err, 'Could not open the server vault.'));
    } finally {
      this.loading.set(false);
    }
  }

  async refreshVaults(): Promise<void> {
    this.vaults.set(await this.api.listVaults());
  }

  async createVault(name: string, template: 'empty' | 'welcome'): Promise<string> {
    const created = await this.api.createVault(name, template);
    await this.refreshVaults();
    return created.name || name;
  }

  async renameVault(from: string, to: string): Promise<void> {
    const { name } = await this.api.renameVault(from, to);
    if (this.driver instanceof ServerDriver && this.driver.vaultName === from) {
      this.driver.vaultName = name || to;
      this.name.set(name || to);
      localStorage.setItem(storageKeys.LAST_VAULT, name || to);
    }
    await this.refreshVaults();
  }

  listShares(name: string) { return this.api.shares(name); }

  inviteToVault(name: string, email: string, role: 'viewer' | 'editor') {
    return this.api.invite(name, email, role);
  }

  async acceptVaultInvite(code: string): Promise<string> {
    const { name } = await this.api.acceptInvite(code);
    await this.refreshVaults();
    return name;
  }

  revokeVaultShare(name: string, kind: 'invites' | 'members', id: string) {
    return this.api.revokeShare(name, kind, id);
  }

  async deleteVault(name: string): Promise<void> {
    await this.api.deleteVault(name);
    await this.refreshVaults();
    if (this.name() === name) this.close();
  }

  async uploadLocalFiles(files: LocalFile[], options: { folder: string; includeHidden: boolean; conflict: ConflictMode }): Promise<void> {
    const target = this.driver instanceof ServerDriver ? this.driver.vaultName : DEFAULT_VAULT;
    const groups = batchesOf(files, 20, 6_000_000);
    let done = 0;
    this.uploadProgress.set({ done: 0, total: files.length, label: 'Starting upload' });
    try {
      for (const group of groups) {
        this.uploadProgress.set({ done, total: files.length, label: group[0]?.path ?? '' });
        await this.api.importFiles(target, {
          folder: options.folder,
          conflict: options.conflict,
          includeHidden: options.includeHidden,
          files: group.map((file) => filePayload(file))
        });
        done += group.length;
        this.uploadProgress.set({ done, total: files.length, label: group.at(-1)?.path ?? '' });
      }
      if (this.driver instanceof ServerDriver && this.driver.vaultName === target) await this.refreshServer();
      else if (!this.ready()) await this.openServer(target);
    } catch (err) {
      this.error.set(messageOf(err, 'Could not upload those files.'));
      throw err;
    } finally {
      this.uploadProgress.set(null);
    }
  }

  reloadConflict(): void {
    const conflict = this.conflict();
    if (!conflict) return;
    this.pendingText.delete(conflict.path);
    this.removeStoredDraft(conflict.path);
    const next = new Map(this.texts());
    next.set(conflict.path, conflict.serverText);
    this.texts.set(next);
    this.lastWrite.set({ path: conflict.path, origin: 'server', text: conflict.serverText });
    if (this.driver instanceof ServerDriver) this.driver.accept(conflict.path, conflict.serverRevision, conflict.serverText);
    this.dirtyGen.set(conflict.path, 0);
    this.conflict.set(null);
    this.saveState.set('saved');
  }

  async overwriteConflict(): Promise<void> {
    const conflict = this.conflict();
    if (!conflict || !(this.driver instanceof ServerDriver)) return;
    this.driver.force = true;
    this.conflict.set(null);
    await this.writeText(conflict.path, conflict.localText, 'overwrite');
  }

  async exportZip(name?: string): Promise<Blob> {
    const vaultName = name ?? (this.driver instanceof ServerDriver ? this.driver.vaultName : DEFAULT_VAULT);
    return this.api.exportZip(vaultName);
  }

  async downloadZip(): Promise<void> {
    if (!(this.driver instanceof ServerDriver)) return;
    try {
      const blob = await this.exportZip(this.driver.vaultName);
      await exportFile(blob, `${this.driver.vaultName}.zip`);
    } catch (error) { this.error.set(messageOf(error, 'Could not export the vault.')); }
  }

  async importZip(bytes: Uint8Array, vaultName?: string): Promise<void> {
    const name = vaultName ?? (this.driver instanceof ServerDriver ? this.driver.vaultName : 'Mindspace');
    await this.api.importZip(name, bytes);
    if (this.ready() && this.driver instanceof ServerDriver) await this.refreshServer();
    else await this.openServer(name);
  }

  async publishToServer(vaultName = 'Mindspace'): Promise<void> {
    if (!this.driver) return;
    const entries: Record<string, Uint8Array> = {};
    for (const file of this.files()) {
      if (file.kind !== 'file') continue;
      entries[file.path] = await this.driver.read(file.path);
    }
    await this.api.importZip(vaultName, zipSync(entries));
    await this.openServer(vaultName);
  }

  acceptCreatedText(path: string, text: string, revision: number, context: number): void {
    if (context !== this.contextId() || !(this.driver instanceof ServerDriver))
      throw Error('Vault changed while checking the created page.');
    if (this.isDirty(path))
      throw Error('This page has an unsaved draft. Recover it before opening another copy.');
    this.driver.accept(path, revision, text);
    this.texts.update(current => new Map(current).set(path, text));
    this.touchFile(path, new TextEncoder().encode(text).byteLength);
  }

  async createOnlyFile(path: string, content: string): Promise<void> {
    if (!safeVaultPath(path) || normalizePath(path) !== path) throw Error('Invalid destination path.');
    const driver = this.driver;
    if (!driver?.writable || !driver.create)
      throw Error('This vault does not support local create-only promotion.');
    await driver.create(path, new TextEncoder().encode(content));
    if (this.driver !== driver) return;
    this.texts.update(current => new Map(current).set(path, content));
    await this.refreshList();
  }

  async createFile(path: string, content: string): Promise<void> {
    await this.writeText(path, content, 'create');
    await this.refreshList();
  }

  async mkdir(path: string): Promise<void> {
    if (!this.driver?.writable) return;
    await this.driver.mkdir(path);
    await this.refreshList();
  }

  async remove(path: string): Promise<void> {
    if (!this.driver?.writable) return;
    await this.driver.remove(path);
    const next = new Map(this.texts());
    for (const key of [...next.keys()]) {
      if (key === path || key.startsWith(`${path}/`)) next.delete(key);
    }
    this.texts.set(next);
    await this.refreshList();
    this.saveState.set('saved');
  }

  async move(from: string, to: string): Promise<void> {
    if (!this.driver?.writable || from === to) return;
    if (this.driver.kind === 'server') {
      await this.driver.move(from, to);
      await this.refreshServer();
      this.saveState.set('saved');
      return;
    }
    const previous = [...this.texts().keys()];
    await this.driver.move(from, to);
    const next = new Map<string, string>();
    for (const [path, text] of this.texts()) {
      if (path === from) next.set(to, text);
      else if (path.startsWith(`${from}/`)) next.set(to + path.slice(from.length), text);
      else next.set(path, text);
    }
    this.texts.set(next);
    await this.refreshList();
    await this.retargetLinks(from, to, previous);
    this.saveState.set('saved');
  }

  private async use(driver: VaultDriver, preserveContext = false): Promise<void> {
    this.ready.set(false);
    this.revokeUrls();
    this.clearSnippets();
    this.pendingText.clear();
    this.dirtyGen.clear();
    this.conflict.set(null);
    this.driver = driver;
    if (!preserveContext) this.contextGeneration.update(n=>n+1);
    this.name.set(driver.name);
    this.writable.set(driver.writable);
    this.kind.set(driver.kind);
    const files = await driver.list();
    if (this.driver !== driver) return;
    this.files.set(files);
    const texts = new Map<string, string>();
    const readable = files.filter((file) => file.kind === 'file' && isTextPath(file.path));
    await pooled(readable, 8, async (file) => {
      try {
        texts.set(file.path, new TextDecoder().decode(await driver.read(file.path)));
      } catch {
        /* skip unreadable files */
      }
    });
    if (this.driver !== driver) return;
    this.texts.set(texts);
    const images = files.filter((file) => file.kind === 'file' && isImagePath(file.path));
    await pooled(images, 6, async (file) => {
      await this.ensureUrl(file.path);
    });
    if (this.driver !== driver) return;
    this.ready.set(true);
    this.saveState.set(driver.writable ? 'saved' : 'readonly');
    this.applySnippets();
    if (driver instanceof ServerDriver && driver.writable) await this.restoreDurableDrafts(driver);
  }

  private draftStorage(): DraftStorage | null {
    try { return localStorage; } catch { return null; }
  }

  private draftVaultKey(driver: VaultDriver): string {
    return driver instanceof ServerDriver ? (driver.vaultId || driver.vaultName) : (this.name() || 'local');
  }

  private removeStoredDraft(path: string): void {
    const driver = this.driver;
    const storage = this.draftStorage();
    if (!(driver instanceof ServerDriver) || !storage) return;
    removeDraft(storage, this.draftAccount, this.draftVaultKey(driver), path);
  }

  /**
   * Keep a durable copy of an intended server write before attempting it,
   * keyed per account/vault on this device with the revision it is based
   * on. The copy is removed only when the server acknowledges the write.
   */
  private persistDraft(path: string, text: string, driver: ServerDriver): void {
    const storage = this.draftStorage();
    if (!storage) return;
    const vaultKey = this.draftVaultKey(driver);
    const baseRevision = driver.revision(path);
    const existing = getDraft(storage, this.draftAccount, vaultKey, path);
    const result = saveDraft(storage, {
      accountKey: this.draftAccount,
      vaultKey,
      path,
      text,
      baseRevision,
      idempotencyKey: existing?.baseRevision === baseRevision ? existing.idempotencyKey : newIdempotencyKey(),
      updatedAt: Date.now()
    });
    if (!result.saved) {
      this.notice.set(`${result.error ?? 'This device could not keep a backup copy of the draft.'} The server save will still be tried.`);
    }
  }

  /**
   * Reconcile durable drafts with the just-loaded server vault: drop ones
   * the server already holds, replay ones based on the still-current
   * revision (the write carries its base revision, never a blind
   * overwrite), and surface the rest through the conflict flow.
   */
  private async restoreDurableDrafts(driver: ServerDriver): Promise<void> {
    const storage = this.draftStorage();
    if (!storage || this.driver !== driver) return;
    const vaultKey = this.draftVaultKey(driver);
    for (const draft of loadDrafts(storage, this.draftAccount, vaultKey)) {
      if (this.driver !== driver) return;
      const serverText = this.texts().get(draft.path);
      if (serverText === undefined) {
        removeDraft(storage, this.draftAccount, vaultKey, draft.path);
        continue;
      }
      const action = classifyDraftRestore(draft, serverText, driver.revision(draft.path));
      if (action === 'already-saved') {
        removeDraft(storage, this.draftAccount, vaultKey, draft.path);
        continue;
      }
      this.pendingText.set(draft.path, draft.text);
      this.dirtyGen.set(draft.path, (this.dirtyGen.get(draft.path) ?? 0) + 1);
      this.dirtyTick.update((tick) => tick + 1);
      if (action === 'conflict') {
        this.conflict.set({ path: draft.path, serverText, serverRevision: driver.revision(draft.path), localText: draft.text });
        this.saveState.set('error');
        continue;
      }
      const next = new Map(this.texts());
      next.set(draft.path, draft.text);
      this.texts.set(next);
      this.notice.set('Recovered an unsaved draft kept on this device and retried saving it.');
      void this.writeText(draft.path, draft.text, 'draft-replay');
    }
  }

  private async refreshList(): Promise<void> {
    const driver = this.driver;
    if (!driver) return;
    const files = await driver.list();
    if (this.driver === driver) this.files.set(files);
  }

  private async refreshServer(): Promise<void> {
    const driver = this.driver;
    if (!(driver instanceof ServerDriver)) return;
    const account = this.auth.contextId();
    const snapshot = await this.api.snapshot(driver.vaultName);
    if (this.driver !== driver || account !== this.auth.contextId()) return;
    // A synchronization reset replaces the driver, not the user's selected vault.
    // Preserve the logical context only for the same authenticated account and vault ID.
    const sameContext = !!driver.vaultId && driver.vaultId === snapshot.id;
    await this.use(new ServerDriver(this.api, driver.vaultName, snapshot), sameContext);
  }

  private startPoll(): void {
    this.stopPoll();
    this.pollTimer = setInterval(() => void this.poll(), 2500);
  }

  private stopPoll(): void {
    if (this.pollTimer) clearInterval(this.pollTimer);
    this.pollTimer = null;
  }

  private async poll(): Promise<void> {
    if (!(this.driver instanceof ServerDriver) || this.polling) return;
    const driver = this.driver;
    const account = this.auth.account();
    const session = this.auth.contextId();
    this.polling = true;
    try {
      const delta = await this.api.changes(driver.vaultRevision, driver.vaultName);
      if (this.driver !== driver || session !== this.auth.contextId()) return;
      if (delta.reset) {
        await this.refreshServer();
        return;
      }
      if (!delta.files.length) {
        driver.vaultRevision = delta.revision;
        return;
      }
      const apply: typeof delta.files = [];
      for (const file of delta.files) {
        const action = classifyRemoteChange({
          deleted: file.deleted,
          revision: file.revision,
          text: file.text ?? undefined,
          ackedRevision: driver.revision(file.path),
          pendingText: this.pendingText.get(file.path),
          dirty: this.isDirty(file.path),
          localText: this.pendingText.get(file.path) ?? this.text(file.path)
        });
        if (action === 'ignore') {
          if (!file.deleted) driver.accept(file.path, file.revision, file.text ?? this.text(file.path));
          continue;
        }
        if (action === 'conflict') {
          this.conflict.set({
            path: file.path,
            serverText: file.text ?? '',
            serverRevision: file.revision,
            localText: this.pendingText.get(file.path) ?? this.text(file.path)
          });
          continue;
        }
        apply.push(file);
      }
      driver.applyDelta(apply, delta.revision);
      if (apply.length) {
        const next = new Map(this.texts());
        for (const file of apply) {
          if (file.deleted) next.delete(file.path);
          else if (file.text != null) {
            next.set(file.path, file.text);
            this.lastWrite.set({ path: file.path, origin: 'server', text: file.text });
          }
        }
        this.texts.set(next);
        this.files.set(driver.listedFiles());
      }
    } catch (error) {
      if (account && (session === this.auth.contextId() || !this.auth.account()) && this.driver === driver && error instanceof VaultRequestError && [401, 403, 404].includes(error.status)) {
        this.close();
        localStorage.removeItem(storageKeys.LAST_VAULT);
        this.error.set(error.status === 401 ? error.message : 'Your account no longer has access to this vault.');
      }
    } finally {
      this.polling = false;
    }
  }

  private isDirty(path: string): boolean {
    return (this.dirtyGen.get(path) ?? 0) > 0;
  }

  private touchFile(path: string, size: number): void {
    const files = this.files();
    if (files.some((file) => file.path === path)) {
      this.files.set(files.map((file) => (file.path === path ? { ...file, size } : file)));
      return;
    }
    const extras: VaultFile[] = [];
    let folder = dirname(path);
    while (folder && !files.some((file) => file.path === folder)) {
      extras.push({ path: folder, kind: 'folder', size: 0 });
      folder = dirname(folder);
    }
    this.files.set([...files, ...extras, { path, kind: 'file', size }]);
  }

  private async retargetLinks(from: string, to: string, previousFiles: string[]): Promise<void> {
    const universe = [...new Set([...previousFiles, from])];
    const nextTexts = new Map(this.texts());
    for (const [path, text] of nextTexts) {
      const connected=rewriteConnectedReferences(path,text,from,to);
      if(connected!==text&&this.driver){await this.driver.write(path,new TextEncoder().encode(connected));nextTexts.set(path,connected);continue;}
      if (!path.endsWith('.md') && !path.endsWith('.canvas')) continue;
      let changed = false;
      const updated = text.replace(/(!?)\[\[([^\[\]\n]+?)\]\]/g, (raw, bang: string, inner: string) => {
        const link = parseWikiInner(inner, Boolean(bang));
        if (!link?.target || resolveLinkTarget(link.target, universe) !== from) return raw;
        changed = true;
        const target = replacementTarget(link.target, to);
        const heading = link.heading ? `#${link.heading}` : link.block ? `#^${link.block}` : '';
        const extra = link.heading && link.block ? `#^${link.block}` : '';
        const alias = link.display ? `|${link.display}` : link.width ? `|${link.width}${link.height ? `x${link.height}` : ''}` : '';
        return `${bang}[[${target}${heading}${extra}${alias}]]`;
      });
      if (!changed || !this.driver) continue;
      await this.driver.write(path, new TextEncoder().encode(updated));
      nextTexts.set(path, updated);
    }
    this.texts.set(nextTexts);
  }

  private applySnippets(): void {
    this.clearSnippets();
    const raw = this.texts().get('.obsidian/appearance.json');
    if (!raw) return;
    let names: string[] = [];
    try {
      const parsed = JSON.parse(raw) as { enabledCssSnippets?: unknown };
      if (Array.isArray(parsed.enabledCssSnippets)) {
        names = parsed.enabledCssSnippets.filter((name): name is string => typeof name === 'string');
      }
    } catch {
      return;
    }
    for (const name of names) {
      const css = this.texts().get(`.obsidian/snippets/${name}.css`);
      if (!css) continue;
      const style = document.createElement('style');
      style.dataset['mindspaceSnippet'] = name;
      style.textContent = css;
      document.head.appendChild(style);
    }
  }

  private clearSnippets(): void {
    document.querySelectorAll('style[data-mindspace-snippet]').forEach((node) => node.remove());
  }

  private revokeUrls(): void {
    for (const url of Object.values(this.urls())) URL.revokeObjectURL(url);
    this.urls.set({});
  }

  private async refreshRecents(): Promise<void> {
    this.recents.set(await listRecentVaults());
  }
}

function replacementTarget(original: string, to: string): string {
  if (original.includes('/')) return extname(original) ? to : to.replace(/\.[^.]+$/, '');
  return extname(original) ? basename(to) : stem(to);
}

async function requestWrite(handle: FileSystemDirectoryHandle): Promise<PermissionState> {
  const withPermission = handle as FileSystemDirectoryHandle & {
    queryPermission?: (descriptor: { mode: 'readwrite' }) => Promise<PermissionState>;
    requestPermission?: (descriptor: { mode: 'readwrite' }) => Promise<PermissionState>;
  };
  const descriptor = { mode: 'readwrite' as const };
  if (withPermission.queryPermission) {
    const current = await withPermission.queryPermission(descriptor);
    if (current === 'granted') return current;
  }
  if (withPermission.requestPermission) return withPermission.requestPermission(descriptor);
  return 'granted';
}

async function pooled<T>(items: readonly T[], size: number, worker: (item: T) => Promise<void>): Promise<void> {
  if (!items.length) return;
  let index = 0;
  const run = async () => {
    while (index < items.length) {
      const current = items[index];
      index += 1;
      if (current !== undefined) await worker(current);
    }
  };
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, () => run()));
}

function isAbort(err: unknown): boolean {
  return err instanceof DOMException && err.name === 'AbortError';
}

function messageOf(err: unknown, fallback: string): string {
  return err instanceof Error && err.message ? err.message : fallback;
}

function copyName(path: string, taken: Set<string>): string {
  const ext = extname(path);
  const stemPart = ext ? path.slice(0, -ext.length) : path;
  let candidate = `${stemPart} copy${ext}`;
  let n = 2;
  while (taken.has(candidate)) {
    candidate = `${stemPart} copy ${n}${ext}`;
    n += 1;
  }
  return candidate;
}
