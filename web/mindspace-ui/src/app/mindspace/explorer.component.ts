import { Component, effect, inject, input, output, signal, untracked } from '@angular/core';
import { buildTree, type TreeNode } from './lib/tree';
import { basename, dirname, ensureNotePath, joinPath, stem } from './lib/paths';
import { collisionCount, destinationPath, prepareUpload, type ConflictMode, type LocalFile } from './lib/upload';
import { VaultService } from './vault.service';

interface Row {
  node: TreeNode;
  depth: number;
}

@Component({
  selector: 'app-explorer',
  template: `
    <div class="explorer-actions">
      <button type="button" (click)="startCreate('', 'file')" [disabled]="!vault.writable()">New note</button>
      <button type="button" (click)="startCreate('', 'folder')" [disabled]="!vault.writable()">New folder</button>
      @if (vault.kind() === 'server') {
        <button type="button" data-testid="upload-files" (click)="filePicker.click()">Upload files</button>
        <button type="button" data-testid="upload-folder" (click)="folderPicker.click()">Upload folder</button>
        <input #filePicker type="file" multiple hidden (change)="onPicked($event)" />
        <input #folderPicker type="file" multiple hidden webkitdirectory (change)="onPicked($event)" />
      }
    </div>
    @if (vault.uploadProgress(); as progress) {
      <p class="upload-progress" data-testid="upload-progress">Uploading {{ progress.done }} of {{ progress.total }}<br />{{ progress.label }}</p>
    }
    <div class="tree" role="tree" (dragover)="allowExternal($event)" (drop)="dropOnRoot($event)">
      @for (row of rows(); track row.node.path) {
        @if (creating() && creating()!.parent === row.node.path && row.node.kind === 'folder') {
          <form class="tree-create" [style.padding-left.px]="(row.depth + 1) * 14 + 8" (submit)="commitCreate($event)">
            <input name="name" [placeholder]="creating()!.kind === 'folder' ? 'Folder name' : 'Note name'" required />
          </form>
        }
        <div
          class="tree-row"
          role="treeitem"
          [class.active]="row.node.path === active()"
          [class.drop]="dropTarget() === row.node.path"
          [style.padding-left.px]="row.depth * 14 + 8"
          draggable="true"
          (dragstart)="dragStart(row.node, $event)"
          (dragover)="dragOver(row.node, $event)"
          (dragleave)="dropTarget.set('')"
          (drop)="drop(row.node, $event)"
          (click)="activate(row.node)"
        >
          <button type="button" class="twist" (click)="toggle(row.node, $event)" [attr.aria-label]="row.node.kind === 'folder' ? 'Toggle folder' : 'Note'">
            {{ row.node.kind === 'folder' ? (expanded().has(row.node.path) ? '▾' : '▸') : '·' }}
          </button>
          @if (renaming() === row.node.path) {
            <input class="rename" [value]="row.node.name" (click)="$event.stopPropagation()" (blur)="commitRename(row.node, $event)" (keydown.enter)="$any($event.target).blur()" (keydown.escape)="renaming.set('')" />
          } @else {
            <span class="tree-name">{{ row.node.name }}</span>
          }
          @if (vault.writable()) {
            <span class="tree-ops">
              @if (row.node.kind === 'folder') {
                <button type="button" (click)="startCreate(row.node.path, 'file', $event)" aria-label="New note">+</button>
              }
              <button type="button" (click)="renaming.set(row.node.path); $event.stopPropagation()" aria-label="Rename">Rename</button>
              @if (confirming() === row.node.path) {
                <button type="button" (click)="remove(row.node, $event)">Confirm</button>
              } @else {
                <button type="button" (click)="confirming.set(row.node.path); $event.stopPropagation()" aria-label="Delete">Delete</button>
              }
            </span>
          }
        </div>
      } @empty {
        <p class="quiet empty-tree">This vault has no notes yet.</p>
      }
      @if (creating()?.parent === '') {
        <form class="tree-create" (submit)="commitCreate($event)">
          <input name="name" [placeholder]="creating()!.kind === 'folder' ? 'Folder name' : 'Note name'" required />
        </form>
      }
    </div>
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
  readonly active = input('');
  readonly opened = output<string>();
  protected readonly vault = inject(VaultService);
  protected readonly expanded = signal<Set<string>>(new Set());
  protected readonly renaming = signal('');
  protected readonly confirming = signal('');
  protected readonly dropTarget = signal('');
  protected readonly creating = signal<{ parent: string; kind: 'file' | 'folder' } | null>(null);
  protected readonly pending = signal<{ files: LocalFile[]; folder: string; includeHidden: boolean; conflict: ConflictMode } | null>(null);
  protected readonly ignoredCount = signal(0);
  private rawUpload: LocalFile[] = [];
  private seededFor = '';

  protected readonly rows = signal<Row[]>([]);

  constructor() {
    effect(() => {
      const name = this.vault.name();
      const files = this.vault.files();
      const expanded = this.expanded();
      const visible = files.filter((file) => !file.path.split('/').some((part) => part.startsWith('.')));
      const tree = buildTree(visible);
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
      });
    });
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

  protected startCreate(parent: string, kind: 'file' | 'folder', event?: Event): void {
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
    else {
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

function flatten(nodes: TreeNode[], expanded: Set<string>, depth = 0, into: Row[] = []): Row[] {
  for (const node of nodes) {
    into.push({ node, depth });
    if (node.kind === 'folder' && expanded.has(node.path)) flatten(node.children, expanded, depth + 1, into);
  }
  return into;
}
