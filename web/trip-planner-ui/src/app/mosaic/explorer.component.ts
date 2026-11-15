import { Component, effect, inject, input, output, signal, untracked } from '@angular/core';
import { buildTree, type TreeNode } from './lib/tree';
import { basename, dirname, ensureNotePath, joinPath, stem } from './lib/paths';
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
    </div>
    <div class="tree" role="tree">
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
    event.dataTransfer?.setData('application/x-mosaic-path', node.path);
    if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
  }

  protected dragOver(node: TreeNode, event: DragEvent): void {
    if (!this.vault.writable()) return;
    event.preventDefault();
    this.dropTarget.set(node.kind === 'folder' ? node.path : dirname(node.path));
  }

  protected async drop(node: TreeNode, event: DragEvent): Promise<void> {
    event.preventDefault();
    const from = event.dataTransfer?.getData('application/x-mosaic-path');
    this.dropTarget.set('');
    if (!from) return;
    const folder = node.kind === 'folder' ? node.path : dirname(node.path);
    if (from === folder || folder.startsWith(`${from}/`)) return;
    await this.vault.move(from, joinPath(folder, basename(from)));
  }
}

function flatten(nodes: TreeNode[], expanded: Set<string>, depth = 0, into: Row[] = []): Row[] {
  for (const node of nodes) {
    into.push({ node, depth });
    if (node.kind === 'folder' && expanded.has(node.path)) flatten(node.children, expanded, depth + 1, into);
  }
  return into;
}
