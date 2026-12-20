import { displayPageName } from './lib/presentation';
import { Component, effect, ElementRef, HostListener, inject, input, output, signal, untracked, viewChild } from '@angular/core';
import { IconComponent } from './icon.component';
import { buildTree, type TreeNode } from './lib/tree';
import { basename, dirname, ensureNotePath, joinPath, stem } from './lib/paths';
import { collisionCount, destinationPath, prepareUpload, type ConflictMode, type LocalFile } from './lib/upload';
import { VaultService } from './vault.service';
import { newDatabase, serializeDatabase } from './lib/database';

interface Row {
  node: TreeNode;
  depth: number;
}

@Component({
  selector: 'app-explorer',
  imports: [IconComponent],
  template: `
    <div class="explorer-actions">
      <button type="button" class="tree-new" title="More actions" aria-label="Explorer actions" [class.active]="overflow()" (click)="overflow.update((open) => !open); $event.stopPropagation()"><app-icon name="add" /><span>New</span></button>
      @if (overflow()) {
        <div class="menu explorer-menu" (click)="$event.stopPropagation()">
          @if (vault.kind() === 'server') {
            <button type="button" data-testid="upload-files" (click)="pick('file')">Upload files</button>
            <button type="button" data-testid="upload-folder" (click)="pick('folder')">Upload folder</button>
          }
          <button type="button" [disabled]="!vault.writable()" (click)="startCreate('', 'file'); overflow.set(false)">New page</button>
          <button type="button" [disabled]="!vault.writable()" (click)="startCreate('', 'folder'); overflow.set(false)">New folder</button>
          <button type="button" data-testid="new-database" [disabled]="!vault.writable()" (click)="startCreate('', 'database'); overflow.set(false)">New database</button>
          <button type="button" (click)="refresh()">Refresh</button>
          <button type="button" (click)="collapseAll()">Collapse all</button>
          <button type="button" (click)="setSort('name')">Sort by name</button>
          <button type="button" (click)="setSort('name-desc')">Sort by name, descending</button>
          <button type="button" (click)="setSort('type')">Sort by type</button>
        </div>
      }
      @if (vault.kind() === 'server') {
        <input #filePicker type="file" multiple hidden (change)="onPicked($event)" />
        <input #folderPicker type="file" multiple hidden webkitdirectory (change)="onPicked($event)" />
      }
    </div>
    @if (vault.uploadProgress(); as progress) {
      <p class="upload-progress" data-testid="upload-progress">Uploading {{ progress.done }} of {{ progress.total }}<br />{{ progress.label }}</p>
    }
    <div class="tree" role="tree" (dragover)="allowExternal($event)" (drop)="dropOnRoot($event)">
      @for (row of rows(); track row.node.path; let index = $index) {
        @if (row.depth === 0 && row.node.kind === 'file' && (index === 0 || rows()[index - 1].depth !== 0 || rows()[index - 1].node.kind !== 'file')) {
          <div class="tree-section">Pages</div>
        }
        @if (creating() && creating()!.parent === row.node.path && row.node.kind === 'folder') {
          <form class="tree-create" [style.padding-left.px]="(row.depth + 1) * 14 + 8" (submit)="commitCreate($event)">
            <input name="name" [placeholder]="creating()!.kind === 'folder' ? 'Folder name' : creating()!.kind === 'database' ? 'Database name' : 'Note name'" required />
          </form>
        }
        <div
          class="tree-row"
          role="treeitem"
          [class.is-section]="row.depth === 0 && row.node.kind === 'folder'"
          [attr.aria-label]="(row.node.kind === 'folder' ? 'Toggle folder ' : 'Note ') + row.node.name"
          [class.active]="row.node.path === active()"
          [class.drop]="dropTarget() === row.node.path"
          [style.padding-left.px]="(row.depth === 0 && row.node.kind === 'folder' ? 0 : row.depth) * 20 + 8"
          [attr.data-path]="row.node.path"
          draggable="true"
          (dragstart)="dragStart(row.node, $event)"
          (dragover)="dragOver(row.node, $event)"
          (dragleave)="dropTarget.set('')"
          (drop)="drop(row.node, $event)"
          (click)="activate(row.node)"
          (contextmenu)="openMenu(row.node, $event)"
        >
          <button type="button" class="twist" (click)="toggle(row.node, $event)" [attr.aria-label]="row.node.kind === 'folder' ? 'Toggle folder' : 'Note'">
            <app-icon [name]="row.node.kind === 'folder' ? (expanded().has(row.node.path) ? 'chevron-down' : 'chevron-right') : (row.node.name.endsWith('.canvas') ? 'workflow' : 'file')" />
          </button>
          @if (renaming() === row.node.path) {
            <input class="rename" [value]="row.node.name" (click)="$event.stopPropagation()" (blur)="commitRename(row.node, $event)" (keydown.enter)="$any($event.target).blur()" (keydown.escape)="renaming.set('')" />
          } @else {
            <span class="tree-name">{{ row.node.kind === 'file' ? displayPageName(row.node.name) : row.node.name }}</span>
          }
          <span class="tree-hover">
            @if (vault.writable() && row.node.kind === 'folder') {
              <button type="button" class="icon-btn" title="New page" aria-label="New page inside {{ row.node.name }}" (click)="startCreate(row.node.path, 'file', $event)"><app-icon name="add" /></button>
            }
            <button type="button" class="icon-btn" title="Page actions" [attr.aria-label]="'Actions for ' + row.node.name" (click)="openMenu(row.node, $event)"><app-icon name="more" /></button>
          </span>
        </div>
      } @empty {
        <p class="quiet empty-tree">This vault has no notes yet.</p>
      }
      @if (creating()?.parent === '') {
        <form class="tree-create" (submit)="commitCreate($event)">
          <input name="name" [placeholder]="creating()!.kind === 'folder' ? 'Folder name' : creating()!.kind === 'database' ? 'Database name' : 'Note name'" required />
        </form>
      }
    </div>
    @if (menu(); as item) {
      <div class="menu tree-menu" [style.left.px]="item.x" [style.top.px]="item.y" (click)="$event.stopPropagation()">
        @if (item.node.kind === 'file') {
          <button type="button" (click)="opened.emit(item.node.path); menu.set(null)">Open</button>
          <button type="button" (click)="openWhere.emit({ path: item.node.path, where: 'tab' }); menu.set(null)">Open in new tab</button>
          <button type="button" (click)="openWhere.emit({ path: item.node.path, where: 'right' }); menu.set(null)">Open to the right</button>
        }
        <button type="button" (click)="reveal(item.node)">Reveal</button>
        @if (vault.writable()) {
          @if (item.node.kind === 'folder') {
            <button type="button" (click)="startCreate(item.node.path, 'file'); menu.set(null)">New note</button>
            <button type="button" (click)="startCreate(item.node.path, 'folder'); menu.set(null)">New folder</button>
            <button type="button" data-testid="new-database-folder" (click)="startCreate(item.node.path, 'database'); menu.set(null)">New database</button>
          }
          <button type="button" (click)="renaming.set(item.node.path); menu.set(null)">Rename</button>
          <button type="button" (click)="duplicate(item.node)">Duplicate</button>
        }
        <button type="button" (click)="favorite.emit(item.node.path); menu.set(null)">Favorite</button>
        <button type="button" (click)="copyPath(item.node)">Copy path</button>
        @if (vault.writable()) {
          <button type="button" class="danger" (click)="remove(item.node, $event)">Delete</button>
        }
      </div>
    }
    @if (pending(); as draft) {
      <div class="palette-backdrop" (click)="pending.set(null)"></div>
      <div class="palette upload-dialog" role="dialog" aria-label="Upload into this vault" data-testid="upload-dialog">
        <header class="side-head"><strong>Upload into this vault</strong></header>
        <div class="settings-body">
          <p>{{ draft.files.length }} files ready. {{ ignoredCount() }} hidden files left out.</p>
          <label>Destination folder
            <input data-testid="upload-folder-name" [value]="draft.folder" (input)="setFolder($any($event.target).value)" placeholder="Vault root" />
          </label>
          <label class="check"><input type="checkbox" [checked]="draft.includeHidden" (change)="setHidden($any($event.target).checked)" /> Include .obsidian and .trash</label>
          @if (collisions()) {
            <fieldset class="conflict-choice">
              <legend>{{ collisions() === 1 ? '1 file already exists' : collisions() + ' files already exist' }}</legend>
              <label><input type="radio" name="conflict" [checked]="draft.conflict === 'skip'" (change)="setConflict('skip')" /> Skip</label>
              <label><input type="radio" name="conflict" [checked]="draft.conflict === 'overwrite'" (change)="setConflict('overwrite')" /> Overwrite</label>
              <label><input type="radio" name="conflict" [checked]="draft.conflict === 'keep'" (change)="setConflict('keep')" /> Keep both</label>
            </fieldset>
          }
          <button type="button" class="btn primary" data-testid="upload-start" [disabled]="!draft.files.length || vault.uploadProgress()" (click)="startUpload()">Upload</button>
          <button type="button" class="btn" (click)="pending.set(null)">Cancel</button>
        </div>
      </div>
    }
  `
})
export class ExplorerComponent {
  protected readonly displayPageName = displayPageName;
  readonly active = input('');
  readonly revealPath = input('');
  readonly revealTick = input(0);
  readonly opened = output<string>();
  readonly openWhere = output<{ path: string; where: 'tab' | 'right' }>();
  readonly favorite = output<string>();
  protected readonly vault = inject(VaultService);
  protected readonly expanded = signal<Set<string>>(new Set());
  protected readonly renaming = signal('');
  protected readonly confirming = signal('');
  protected readonly overflow = signal(false);
  protected readonly menu = signal<{ x: number; y: number; node: TreeNode } | null>(null);
  protected readonly sortMode = signal<'name' | 'name-desc' | 'type'>((localStorage.getItem('mindspace-explorer-sort') as 'name' | 'name-desc' | 'type') || 'name');
  protected readonly dropTarget = signal('');
  protected readonly creating = signal<{ parent: string; kind: 'file' | 'folder' | 'database' } | null>(null);
  protected readonly pending = signal<{ files: LocalFile[]; folder: string; includeHidden: boolean; conflict: ConflictMode } | null>(null);
  protected readonly ignoredCount = signal(0);
  private readonly filePicker = viewChild<ElementRef<HTMLInputElement>>('filePicker');
  private readonly folderPicker = viewChild<ElementRef<HTMLInputElement>>('folderPicker');
  private rawUpload: LocalFile[] = [];
  private seededFor = '';
  private revealed = '';
  private lastRevealTick = -1;

  protected readonly rows = signal<Row[]>([]);

  constructor() {
    effect(() => {
      const name = this.vault.name();
      const files = this.vault.files();
      const expanded = this.expanded();
      const visible = files.filter((file) => !file.path.split('/').some((part) => part.startsWith('.')));
      const tree = sortTree(buildTree(visible), this.sortMode());
      const focus = this.revealPath();
      const tick = this.revealTick();
      untracked(() => {
        if (this.seededFor !== name) {
          const next = new Set<string>();
          for (const file of files) {
            if (file.kind === 'folder' && !basename(file.path).startsWith('.')) next.add(file.path);
          }
          this.expanded.set(next);
          this.seededFor = name;
          return;
        }
        this.rows.set(flatten(tree, expanded));
        if (focus && (focus !== this.revealed || tick !== this.lastRevealTick)) {
          this.revealed = focus;
          this.lastRevealTick = tick;
          this.revealPathInternal(focus);
        }
      });
    });
  }

  @HostListener('document:click')
  protected closeMenus(): void {
    this.overflow.set(false);
    this.menu.set(null);
  }

  @HostListener('document:keydown.escape')
  protected closeOnEscape(): void {
    this.overflow.set(false);
    this.menu.set(null);
  }

  protected toggle(node: TreeNode, event: Event): void {
    event.stopPropagation();
    if (node.kind !== 'folder') {
      this.opened.emit(node.path);
      return;
    }
    const next = new Set(this.expanded());
    if (next.has(node.path)) next.delete(node.path);
    else next.add(node.path);
    this.expanded.set(next);
  }

  protected activate(node: TreeNode): void {
    this.confirming.set('');
    if (node.kind === 'folder') {
      const next = new Set(this.expanded());
      next.add(node.path);
      this.expanded.set(next);
      return;
    }
    this.opened.emit(node.path);
  }

  protected startCreate(parent: string, kind: 'file' | 'folder' | 'database', event?: Event): void {
    event?.stopPropagation();
    if (parent) {
      const next = new Set(this.expanded());
      next.add(parent);
      this.expanded.set(next);
    }
    this.creating.set({ parent, kind });
  }

  protected async commitCreate(event: Event): Promise<void> {
    event.preventDefault();
    const form = event.target;
    const draft = this.creating();
    if (!(form instanceof HTMLFormElement) || !draft) return;
    const name = String(new FormData(form).get('name') ?? '').trim();
    if (!name) return;
    const path = joinPath(draft.parent, name);
    if (draft.kind === 'folder') await this.vault.mkdir(path);
    else if (draft.kind === 'database') {
      // S-06: human database names only; G-08 keeps the .database.json
      // storage suffix internal and out of the displayed name.
      let base = name.trim();
      for (const suffix of ['.database.json', '.database', '.json']) {
        if (base.toLowerCase().endsWith(suffix)) base = base.slice(0, -suffix.length).trim();
      }
      if (!base) base = 'Untitled database';
      const file = joinPath(draft.parent, `${base}.database.json`);
      await this.vault.createFile(file, serializeDatabase(newDatabase(base)));
      this.opened.emit(file);
    } else {
      const file = ensureNotePath(path);
      await this.vault.createFile(file, `# ${stem(file)}\n\n`);
      this.opened.emit(file);
    }
    this.creating.set(null);
  }

  protected async commitRename(node: TreeNode, event: Event): Promise<void> {
    const target = event.target;
    if (this.renaming() !== node.path) return;
    this.renaming.set('');
    if (!(target instanceof HTMLInputElement)) return;
    const name = target.value.trim();
    if (!name || name === node.name) return;
    const next = name.includes('/') ? name : joinPath(dirname(node.path), name);
    await this.vault.move(node.path, node.kind === 'file' && !name.includes('.') && node.name.includes('.') ? `${next}${node.name.slice(node.name.lastIndexOf('.'))}` : next);
  }

  protected async remove(node: TreeNode, event: Event): Promise<void> {
    event.stopPropagation();
    await this.vault.remove(node.path);
    this.confirming.set('');
    this.menu.set(null);
  }

  protected collapseAll(): void {
    this.expanded.set(new Set());
  }

  protected async refresh(): Promise<void> {
    await this.vault.reload();
  }

  protected pick(which: 'file' | 'folder'): void {
    (which === 'file' ? this.filePicker() : this.folderPicker())?.nativeElement.click();
    this.overflow.set(false);
  }

  protected setSort(mode: 'name' | 'name-desc' | 'type'): void {
    this.sortMode.set(mode);
    localStorage.setItem('mindspace-explorer-sort', mode);
    this.overflow.set(false);
  }

  protected openMenu(node: TreeNode, event: MouseEvent): void {
    event.preventDefault();
    event.stopPropagation();
    this.overflow.set(false);
    this.menu.set({ x: event.clientX, y: event.clientY, node });
  }

  protected reveal(node: TreeNode): void {
    this.revealPathInternal(node.path);
    this.menu.set(null);
  }

  protected async duplicate(node: TreeNode): Promise<void> {
    const created = await this.vault.duplicatePath(node.path);
    this.menu.set(null);
    if (created && node.kind === 'file') this.opened.emit(created);
  }

  protected async copyPath(node: TreeNode): Promise<void> {
    try {
      await navigator.clipboard.writeText(node.path);
    } catch {
      this.vault.error.set('Could not copy that path.');
    }
    this.menu.set(null);
  }

  private revealPathInternal(path: string): void {
    const next = new Set(this.expanded());
    if(this.vault.files().some(f => f.path.startsWith(path + '/'))) next.add(path);
    let parent = dirname(path);
    while (parent) {
      next.add(parent);
      parent = dirname(parent);
    }
    this.expanded.set(next);
    queueMicrotask(() => {
      const row = document.querySelector(`[data-path="${CSS.escape(path)}"]`);
      if (row instanceof HTMLElement) row.scrollIntoView({ block: 'nearest' });
    });
  }

  protected dragStart(node: TreeNode, event: DragEvent): void {
    event.dataTransfer?.setData('application/x-mindspace-path', node.path);
    if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
  }

  protected dragOver(node: TreeNode, event: DragEvent): void {
    if (!this.vault.writable()) return;
    event.preventDefault();
    this.dropTarget.set(node.kind === 'folder' ? node.path : dirname(node.path));
  }

  protected async drop(node: TreeNode, event: DragEvent): Promise<void> {
    event.preventDefault();
    event.stopPropagation();
    const from = event.dataTransfer?.getData('application/x-mindspace-path');
    const folder = node.kind === 'folder' ? node.path : dirname(node.path);
    this.dropTarget.set('');
    if (from) {
      if (from === folder || folder.startsWith(`${from}/`)) return;
      await this.vault.move(from, joinPath(folder, basename(from)));
      return;
    }
    await this.takeExternal(event.dataTransfer, folder);
  }

  protected allowExternal(event: DragEvent): void {
    if (this.vault.kind() !== 'server') return;
    if (![...(event.dataTransfer?.types ?? [])].includes('Files')) return;
    event.preventDefault();
  }

  protected async dropOnRoot(event: DragEvent): Promise<void> {
    if (event.dataTransfer?.getData('application/x-mindspace-path')) return;
    event.preventDefault();
    await this.takeExternal(event.dataTransfer, '');
  }

  protected async onPicked(event: Event): Promise<void> {
    const input = event.target;
    if (!(input instanceof HTMLInputElement) || !input.files?.length) return;
    const picked = [...input.files];
    input.value = '';
    const files: LocalFile[] = [];
    for (const file of picked) {
      const relative = (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
      files.push({ path: relative, bytes: new Uint8Array(await file.arrayBuffer()) });
    }
    this.openUpload(files, '');
  }

  protected setFolder(folder: string): void {
    const pending = this.pending();
    if (pending) this.pending.set({ ...pending, folder });
  }

  protected setHidden(includeHidden: boolean): void {
    const pending = this.pending();
    this.refilter(pending?.folder ?? '', includeHidden, pending?.conflict ?? 'keep');
  }

  protected setConflict(conflict: ConflictMode): void {
    const pending = this.pending();
    if (pending) this.pending.set({ ...pending, conflict });
  }

  protected collisions(): number {
    const pending = this.pending();
    if (!pending) return 0;
    const destinations = pending.files.map((file) => destinationPath(pending.folder, file.path));
    return collisionCount(destinations, new Set(this.vault.filePaths()));
  }

  protected async startUpload(): Promise<void> {
    const pending = this.pending();
    if (!pending?.files.length) return;
    const conflict = this.collisions() ? pending.conflict : 'overwrite';
    this.pending.set(null);
    await this.vault.uploadLocalFiles(pending.files, {
      folder: pending.folder,
      includeHidden: pending.includeHidden,
      conflict
    });
  }

  private async takeExternal(transfer: DataTransfer | null, folder: string): Promise<void> {
    if (this.vault.kind() !== 'server' || !transfer) return;
    const files = await filesFromTransfer(transfer);
    if (files.length) this.openUpload(files, folder);
  }

  private openUpload(files: LocalFile[], folder: string): void {
    this.rawUpload = files;
    this.refilter(folder, false, 'keep');
  }

  private refilter(folder: string, includeHidden: boolean, conflict: ConflictMode): void {
    const prepared = prepareUpload(this.rawUpload, includeHidden);
    this.ignoredCount.set(prepared.ignored);
    this.pending.set({ files: prepared.kept, folder, includeHidden, conflict });
  }
}

async function filesFromTransfer(transfer: DataTransfer): Promise<LocalFile[]> {
  const items = [...transfer.items];
  const entries = items
    .map((item) => (item as DataTransferItem & { webkitGetAsEntry?: () => FileSystemEntry | null }).webkitGetAsEntry?.())
    .filter((entry): entry is FileSystemEntry => Boolean(entry));
  if (entries.length) {
    const found: LocalFile[] = [];
    for (const entry of entries) await walkEntry(entry, entry.name, found);
    if (found.length) return found;
  }
  const files: LocalFile[] = [];
  for (const file of transfer.files) files.push({ path: file.name, bytes: new Uint8Array(await file.arrayBuffer()) });
  return files;
}

async function walkEntry(entry: FileSystemEntry, path: string, into: LocalFile[]): Promise<void> {
  if (entry.isFile) {
    const file = await fileOf(entry as FileSystemFileEntry);
    into.push({ path, bytes: new Uint8Array(await file.arrayBuffer()) });
    return;
  }
  if (!entry.isDirectory) return;
  const reader = (entry as FileSystemDirectoryEntry).createReader();
  const children = await readEntries(reader);
  for (const child of children) await walkEntry(child, `${path}/${child.name}`, into);
}

function fileOf(entry: FileSystemFileEntry): Promise<File> {
  return new Promise((resolve, reject) => entry.file(resolve, () => reject(new Error('Could not read a dropped file.'))));
}

function readEntries(reader: FileSystemDirectoryReader): Promise<FileSystemEntry[]> {
  return new Promise((resolve, reject) => {
    const all: FileSystemEntry[] = [];
    const read = () => reader.readEntries((batch) => {
      if (!batch.length) {
        resolve(all);
        return;
      }
      all.push(...batch);
      read();
    }, () => reject(new Error('Could not read a dropped folder.')));
    read();
  });
}

function sortTree(nodes: TreeNode[], mode: 'name' | 'name-desc' | 'type'): TreeNode[] {
  const next = nodes.map((node) => ({ ...node, children: sortTree(node.children, mode) }));
  next.sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === 'folder' ? -1 : 1;
    if (mode === 'type' && a.kind === 'file') {
      const ext = (name: string) => (name.includes('.') ? name.slice(name.lastIndexOf('.')) : '');
      const byType = ext(a.name).localeCompare(ext(b.name));
      if (byType) return byType;
    }
    const cmp = a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
    return mode === 'name-desc' ? -cmp : cmp;
  });
  return next;
}

function flatten(nodes: TreeNode[], expanded: Set<string>, depth = 0, into: Row[] = []): Row[] {
  for (const node of nodes) {
    into.push({ node, depth });
    if (node.kind === 'folder' && expanded.has(node.path)) flatten(node.children, expanded, depth + 1, into);
  }
  return into;
}
