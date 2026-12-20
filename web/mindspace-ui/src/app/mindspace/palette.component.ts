import { Component, ElementRef, computed, effect, inject, input, output, signal, untracked, viewChild } from '@angular/core';
import { canvasPlainText, parseCanvas } from './lib/canvas';
import { previewText } from './lib/palette-preview';
import { basename, dirname } from './lib/paths';
import { displayPageName } from './lib/presentation';
import { fuzzyMatch, searchDocuments } from './lib/search';
import { VaultService } from './vault.service';

export interface PaletteCommand {
  id: string;
  title: string;
  shortcut?: string;
  run: () => void;
}

@Component({
  selector: 'app-palette',
  template: `
    <div class="palette-backdrop" (click)="closed.emit()"></div>
    <div class="palette" [class.with-preview]="mode() === 'search'" role="dialog" aria-label="{{ title() }}">
      <input #query data-testid="search-input" [placeholder]="title()" [value]="text()" (input)="text.set($any($event.target).value); cursor.set(0)" (keydown)="onKey($event)" />
      <div class="palette-body">
        <ul>
          @for (row of rows(); track row.id; let index = $index) {
            @if (row.group && (index === 0 || rows()[index - 1].group !== row.group)) {
              <li class="palette-group"><h3>{{ row.group }}</h3></li>
            }
            <li [class.active]="index === cursor()">
              <button type="button" (click)="choose(index)" (mousemove)="cursor.set(index)">
                <span>{{ row.title }}</span>
                @if (row.detail) { <small>{{ row.detail }}</small> }
                @if (row.shortcut) { <kbd>{{ row.shortcut }}</kbd> }
              </button>
            </li>
          } @empty {
            <li class="quiet">Nothing matches.</li>
          }
        </ul>
        @if (mode() === 'search') {
          <aside class="palette-preview" data-testid="palette-preview">
            @if (preview(); as page) {
              <strong>{{ page.title }}</strong>
              <small>{{ page.path }}</small>
              <pre>{{ page.body || 'This page has no text yet.' }}</pre>
            } @else {
              <p class="quiet">Select a page to preview it.</p>
            }
          </aside>
        }
      </div>
      @if (mode() === 'search') {
        <footer class="palette-foot"><kbd>Ctrl</kbd> <kbd>↵</kbd></footer>
      }
    </div>
  `
})
export class PaletteComponent {
  readonly mode = input.required<'switcher' | 'search' | 'commands'>();
  readonly commands = input<PaletteCommand[]>([]);
  readonly actions = input<PaletteCommand[]>([]);
  readonly recent = input<string[]>([]);
  readonly closed = output<void>();
  readonly openPath = output<string>();

  private readonly vault = inject(VaultService);
  private readonly query = viewChild<ElementRef<HTMLInputElement>>('query');
  protected readonly text = signal('');
  protected readonly cursor = signal(0);
  protected readonly title = computed(() => {
    if (this.mode() === 'search') return 'Search the vault';
    if (this.mode() === 'commands') return 'Commands';
    return 'Open note';
  });

  protected readonly rows = computed(() => {
    const query = this.text();
    if (this.mode() === 'commands') {
      const items = this.commands().map((command) => ({
        id: command.id,
        title: command.title,
        detail: '',
        shortcut: command.shortcut,
        score: fuzzyScoreSafe(query, command.title),
        group: '',
        kind: 'command' as const,
        path: ''
      }));
      return items.filter((item) => !query.trim() || item.score > 0).sort((a, b) => b.score - a.score);
    }
    if (this.mode() === 'switcher') {
      return fuzzyMatch(query, this.vault.filePaths().filter((path) => path.endsWith('.md') || path.endsWith('.canvas'))).map((hit) => ({
        id: hit.path,
        title: hit.label,
        detail: dirname(hit.path),
        shortcut: '',
        score: hit.score,
        group: '',
        kind: 'match' as const,
        path: hit.path
      }));
    }
    const needle = query.trim().toLowerCase();
    const matches = needle
      ? searchDocuments(docsOf(this.vault), query).slice(0, 8).map((hit) => ({
          id: `${hit.path}:${hit.line}`,
          title: displayPageName(hit.path),
          detail: hit.snippet,
          shortcut: '',
          score: hit.score,
          group: 'Best matches',
          kind: 'match' as const,
          path: hit.path
        }))
      : this.recent()
          .filter((path) => this.vault.filePaths().includes(path))
          .slice(0, 8)
          .map((path) => ({
            id: path,
            title: displayPageName(path),
            detail: dirname(path),
            shortcut: '',
            score: 1,
            group: 'Best matches',
            kind: 'match' as const,
            path
          }));
    const actions = this.actions()
      .filter((action) => !needle || action.title.toLowerCase().includes(needle))
      .map((action) => ({
        id: action.id,
        title: action.title,
        detail: '',
        shortcut: action.shortcut ?? '',
        score: 1,
        group: 'Actions',
        kind: 'action' as const,
        path: ''
      }));
    return [...matches, ...actions];
  });

  protected readonly preview = computed(() => {
    const row = this.rows()[this.cursor()];
    if (!row || row.kind !== 'match' || !row.path) return null;
    const raw = this.vault.text(row.path) ?? '';
    const plain = row.path.endsWith('.canvas') ? safeCanvasText(raw) : raw;
    return { title: displayPageName(row.path) || basename(row.path), path: dirname(row.path), body: previewText(plain) };
  });

  constructor() {
    effect(() => {
      this.mode();
      untracked(() => {
        this.text.set('');
        this.cursor.set(0);
      });
      queueMicrotask(() => this.query()?.nativeElement.focus());
    });
  }

  protected onKey(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      event.preventDefault();
      this.closed.emit();
      return;
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const count = this.rows().length;
      if (!count) return;
      const delta = event.key === 'ArrowDown' ? 1 : -1;
      this.cursor.set((this.cursor() + delta + count) % count);
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      this.choose(this.cursor());
    }
  }

  protected choose(index: number): void {
    const row = this.rows()[index];
    if (!row) return;
    if (this.mode() === 'commands' || row.kind === 'action') {
      const source = row.kind === 'action' ? this.actions() : this.commands();
      source.find((command) => command.id === row.id)?.run();
      this.closed.emit();
      return;
    }
    const path = 'path' in row && typeof row.path === 'string' ? row.path : row.id;
    this.openPath.emit(path);
    this.closed.emit();
  }
}

function docsOf(vault: VaultService) {
  return [...vault.texts().entries()]
    .filter(([path]) => path.endsWith('.md') || path.endsWith('.canvas'))
    .map(([path, text]) => ({ path, text: path.endsWith('.canvas') ? safeCanvasText(text) : text }));
}

function fuzzyScoreSafe(query: string, text: string): number {
  if (!query.trim()) return 1;
  return fuzzyMatch(query, [text])[0]?.score ?? 0;
}

function safeCanvasText(raw: string): string {
  try {
    return canvasPlainText(parseCanvas(raw));
  } catch {
    return raw;
  }
}
