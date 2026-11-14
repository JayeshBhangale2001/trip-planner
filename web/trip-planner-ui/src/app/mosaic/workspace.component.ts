import { Component, HostListener, computed, effect, inject, signal, viewChildren } from '@angular/core';
import { RouterLink } from '@angular/router';
import { CanvasViewComponent } from './canvas-view.component';
import { EditorComponent } from './editor.component';
import { ExplorerComponent } from './explorer.component';
import { GraphViewComponent } from './graph-view.component';
import { extractHeadings, extractTags } from './lib/markdown';
import { basename, ensureNotePath, isCanvasPath, isImagePath, isMarkdownPath, stem } from './lib/paths';
import { canvasPlainText, parseCanvas } from './lib/canvas';
import { parseWikiLinks, resolveLinkTarget } from './lib/wikilinks';
import { PaletteComponent, type PaletteCommand } from './palette.component';
import { PropertiesComponent } from './properties.component';
import { ReadingComponent } from './reading.component';
import { VaultService } from './vault.service';

type EditorMode = 'live' | 'read' | 'source';

interface FileTab {
  id: string;
  kind: 'file';
  path: string;
  mode: EditorMode;
  heading?: string;
}

interface GraphTab {
  id: string;
  kind: 'graph';
  scope: 'vault' | 'local';
}

type WorkspaceTab = FileTab | GraphTab;

interface Pane {
  id: string;
  tabs: WorkspaceTab[];
  activeId: string;
}

interface LinkHit {
  path: string;
  line: number;
  snippet: string;
}

@Component({
  selector: 'app-workspace',
  imports: [ExplorerComponent, EditorComponent, ReadingComponent, PropertiesComponent, CanvasViewComponent, GraphViewComponent, PaletteComponent, RouterLink],
  template: `
    @if (!vault.ready()) {
      <section class="welcome">
        <p class="kicker">Local vault</p>
        <h1>Your notes stay on this computer.</h1>
        <p class="lede">Mosaic opens an Obsidian-format folder with the browser’s file access, then reads and writes the files directly. Nothing in the vault is uploaded.</p>
        @if (!vault.supportsDirectoryPicker) {
          <p class="banner">This browser cannot open a folder for writing. Chrome and Edge can. You can still try the demo, open a zip, or upload a folder as a read-only viewer.</p>
        }
        <div class="welcome-actions">
          @if (vault.supportsDirectoryPicker) {
            <button type="button" class="btn primary" (click)="vault.openDirectory()">Open folder</button>
          }
          <button type="button" class="btn" data-testid="open-demo" (click)="vault.openDemo()" [disabled]="vault.loading()">Try the demo vault</button>
          <label class="btn">Open zip<input type="file" accept=".zip,application/zip" hidden (change)="onZip($event)" /></label>
          <label class="btn">Upload folder<input type="file" hidden webkitdirectory multiple (change)="onFolder($event)" /></label>
        </div>
        @if (vault.loading()) { <p class="quiet">Opening vault…</p> }
        @if (vault.recents().length) {
          <section class="recent">
            <h2>Recent folders</h2>
            @for (recent of vault.recents(); track recent.id) {
              <div class="recent-row">
                <button type="button" (click)="vault.reopen(recent)">{{ recent.name }}</button>
                <button type="button" class="quiet" (click)="vault.forget(recent)">Remove</button>
              </div>
            }
          </section>
        }
        <p class="quiet">Trips, the shared plan an assistant can update, live under <a routerLink="/trips">Trips</a>.</p>
      </section>
    } @else {
      <div class="workspace">
        @if (leftOpen()) {
          <aside class="sidebar">
            <header class="side-head">
              <strong>{{ vault.name() }}</strong>
              <span class="quiet">{{ vault.writable() ? (vault.kind() === 'memory' ? 'Browser copy' : 'On this computer') : 'Read-only' }}</span>
              <div class="side-switch">
                <button type="button" [class.active]="leftMode() === 'files'" (click)="leftMode.set('files')">Files</button>
                <button type="button" [class.active]="leftMode() === 'tags'" (click)="leftMode.set('tags')">Tags</button>
              </div>
            </header>
            @if (leftMode() === 'files') {
              <app-explorer [active]="activePath() ?? ''" (opened)="openFile($event)" />
            } @else {
              <div class="tag-pane">
                @for (tag of tags(); track tag.name) {
                  <button type="button" class="tag-row" [class.active]="activeTag() === tag.name" (click)="activeTag.set(activeTag() === tag.name ? '' : tag.name)">
                    <span>#{{ tag.name }}</span><small>{{ tag.paths.length }}</small>
                  </button>
                  @if (activeTag() === tag.name) {
                    @for (path of tag.paths; track path) {
                      <button type="button" class="tag-note" (click)="openFile(path)">{{ stem(path) }}</button>
                    }
                  }
                } @empty {
                  <p class="quiet">No tags yet. Use #tag in a note, or a tags property.</p>
                }
              </div>
            }
          </aside>
        }
        <section class="stage">
          @if (vault.notice()) { <p class="banner slim">{{ vault.notice() }}</p> }
          <div class="panes">
            @for (pane of panes(); track pane.id) {
              <div class="pane" [class.active]="pane.id === activePaneId()" (pointerdown)="activePaneId.set(pane.id)">
                <div class="tabbar" role="tablist">
                  @for (tab of pane.tabs; track tab.id) {
                    <button type="button" class="tab" role="tab" [class.active]="tab.id === pane.activeId" (click)="activateTab(pane.id, tab.id)">
                      <span>{{ tabTitle(tab) }}</span>
                      <span class="tab-x" (click)="closeTab(pane.id, tab.id, $event)" aria-label="Close">×</span>
                    </button>
                  }
                  <span class="tab-spacer"></span>
                  <button type="button" class="quiet" (click)="openGraph('vault')">Graph</button>
                  <button type="button" class="quiet" (click)="split()" [disabled]="panes().length > 1">Split</button>
                </div>
                @if (fileTab(pane); as file) {
                  <div class="pane-tools">
                    @if (isMarkdownPath(file.path)) {
                      <button type="button" [class.active]="file.mode === 'live'" (click)="setMode(pane.id, file.id, 'live')">Live</button>
                      <button type="button" [class.active]="file.mode === 'read'" (click)="setMode(pane.id, file.id, 'read')">Reading</button>
                      <button type="button" [class.active]="file.mode === 'source'" (click)="setMode(pane.id, file.id, 'source')">Source</button>
                    }
                    <span class="quiet path-label">{{ file.path }}</span>
                  </div>
                  @if (isMarkdownPath(file.path)) { <app-properties [path]="file.path" /> }
                  <div class="pane-body">
                    @if (isCanvasPath(file.path)) {
                      <app-canvas-view [path]="file.path" (openLink)="openTarget($event)" />
                    } @else if (file.mode === 'read') {
                      <app-reading [path]="file.path" [heading]="file.heading" (openLink)="openTarget($event)" />
                    } @else {
                      <app-editor [path]="file.path" [mode]="file.mode === 'source' ? 'source' : 'live'" (openLink)="openTarget($event)" />
                    }
                  </div>
                } @else if (graphTab(pane); as graph) {
                  <div class="pane-body">
                    <app-graph-view [scope]="graph.scope" [focusPath]="activePath()" (openPath)="openFile($event)" />
                  </div>
                } @else {
                  <div class="pane-empty">
                    <p>Open a note from the sidebar, or press <kbd>Ctrl</kbd> <kbd>O</kbd>.</p>
                  </div>
                }
              </div>
            }
          </div>
          <footer class="statusbar">
            <span data-testid="save-state">{{ saveLabel() }}</span>
            <span>{{ vault.filePaths().length }} files</span>
            <button type="button" class="quiet" (click)="leftOpen.update(v => !v)">Files</button>
            <button type="button" class="quiet" (click)="rightOpen.update(v => !v)">Backlinks</button>
            <button type="button" class="quiet" (click)="vault.close()">Close vault</button>
          </footer>
        </section>
        @if (rightOpen()) {
          <aside class="meta">
            <section>
              <h2>Outline</h2>
              @for (heading of outline(); track heading.id) {
                <button type="button" class="outline-row" [style.padding-left.px]="8 + (heading.level - 1) * 12" (click)="openFile(activePath() ?? '', heading.text)">{{ heading.text }}</button>
              } @empty {
                <p class="quiet">Open a note to see its headings.</p>
              }
            </section>
            <section>
              <h2>Outgoing</h2>
              @for (link of outgoing(); track link.path + link.line) {
                <button type="button" class="link-row" (click)="openFile(link.path)"><span>{{ stem(link.path) }}</span><small>{{ link.snippet }}</small></button>
              } @empty { <p class="quiet">No outgoing links.</p> }
            </section>
            <section>
              <h2>Backlinks</h2>
              @for (link of backlinks(); track link.path + link.line) {
                <button type="button" class="link-row" (click)="openFile(link.path)"><span>{{ stem(link.path) }}</span><small>{{ link.snippet }}</small></button>
              } @empty { <p class="quiet">No notes link here yet.</p> }
            </section>
          </aside>
        }
      </div>
    }
    @if (palette()) {
      <app-palette [mode]="palette()!" [commands]="commands()" (closed)="palette.set(null)" (openPath)="openFile($event)" />
    }
    @if (vault.error()) {
      <button type="button" class="toast" (click)="vault.error.set('')">{{ vault.error() }}</button>
    }
  `
})
export class WorkspaceComponent {
  protected readonly vault = inject(VaultService);
  private readonly editors = viewChildren(EditorComponent);
  protected readonly panes = signal<Pane[]>([{ id: 'main', tabs: [], activeId: '' }]);
  protected readonly activePaneId = signal('main');
  protected readonly leftOpen = signal(true);
  protected readonly rightOpen = signal(true);
  protected readonly leftMode = signal<'files' | 'tags'>('files');
  protected readonly activeTag = signal('');
  protected readonly palette = signal<'switcher' | 'search' | 'commands' | null>(null);
  protected readonly isMarkdownPath = isMarkdownPath;
  protected readonly isCanvasPath = isCanvasPath;
  protected readonly stem = stem;

  private readonly lastFile = signal<string | null>(null);
  protected readonly activePath = computed(() => this.currentFileTab()?.path ?? this.lastFile());

  protected readonly outline = computed(() => {
    const path = this.activePath();
    if (!path || !isMarkdownPath(path)) return [];
    return extractHeadings(this.vault.text(path));
  });

  protected readonly outgoing = computed(() => this.linksFrom(this.activePath()));
  protected readonly backlinks = computed(() => {
    const path = this.activePath();
    if (!path) return [];
    const files = this.vault.filePaths();
    const hits: LinkHit[] = [];
    for (const [file, text] of this.vault.texts()) {
      if (file === path || (!file.endsWith('.md') && !file.endsWith('.canvas'))) continue;
      const source = file.endsWith('.canvas') ? plainCanvas(text) : text;
      const lines = source.split(/\r?\n/);
      lines.forEach((line, index) => {
        if (!line.includes('[[')) return;
        for (const link of parseWikiLinks(line)) {
          if (!link.target || isImagePath(link.target)) continue;
          if (resolveLinkTarget(link.target, files) === path) {
            hits.push({ path: file, line: index + 1, snippet: line.trim().slice(0, 140) });
          }
        }
      });
    }
    return hits;
  });

  protected readonly tags = computed(() => {
    const map = new Map<string, string[]>();
    for (const [path, text] of this.vault.texts()) {
      if (!path.endsWith('.md')) continue;
      for (const tag of extractTags(text)) {
        const list = map.get(tag) ?? [];
        list.push(path);
        map.set(tag, list);
      }
    }
    return [...map.entries()].map(([name, paths]) => ({ name, paths })).sort((a, b) => a.name.localeCompare(b.name));
  });

  protected readonly commands = computed<PaletteCommand[]>(() => [
    { id: 'switcher', title: 'Quick switcher', shortcut: 'Ctrl O', run: () => this.palette.set('switcher') },
    { id: 'search', title: 'Search vault', shortcut: 'Ctrl Shift F', run: () => this.palette.set('search') },
    { id: 'graph', title: 'Open graph', run: () => this.openGraph('vault') },
    { id: 'local-graph', title: 'Open local graph', run: () => this.openGraph('local') },
    { id: 'split', title: 'Split pane', shortcut: 'Ctrl \\', run: () => this.split() },
    { id: 'close-split', title: 'Close split', run: () => this.closeSplit() },
    { id: 'close-tab', title: 'Close tab', shortcut: 'Ctrl W', run: () => this.closeActiveTab() },
    { id: 'reading', title: 'Reading mode', run: () => this.setActiveMode('read') },
    { id: 'live', title: 'Live preview', run: () => this.setActiveMode('live') },
    { id: 'source', title: 'Source mode', run: () => this.setActiveMode('source') },
    { id: 'files', title: 'Toggle file explorer', run: () => this.leftOpen.update((open) => !open) },
    { id: 'backlinks', title: 'Toggle backlinks', run: () => this.rightOpen.update((open) => !open) },
    { id: 'save', title: 'Save', shortcut: 'Ctrl S', run: () => this.saveAll() },
    { id: 'note', title: 'New note', run: () => void this.newNote() }
  ]);

  constructor() {
    effect(() => {
      if (!this.vault.ready()) return;
      const name = this.vault.name();
      const raw = sessionStorage.getItem(`mosaic-tabs:${name}`);
      if (!raw || this.panes().some((pane) => pane.tabs.length)) return;
      try {
        const stored = JSON.parse(raw) as Array<{ tabs: Array<{ kind: string; path?: string; mode?: EditorMode; scope?: 'vault' | 'local' }> }>;
        const files = new Set(this.vault.filePaths());
        const panes = stored.map((pane, index) => {
          const tabs: WorkspaceTab[] = [];
          for (const tab of pane.tabs) {
            if (tab.kind === 'graph') tabs.push({ id: uid(), kind: 'graph', scope: tab.scope ?? 'vault' });
            else if (tab.path && files.has(tab.path)) tabs.push({ id: uid(), kind: 'file', path: tab.path, mode: tab.mode ?? 'live' });
          }
          return { id: index === 0 ? 'main' : uid(), tabs, activeId: tabs[0]?.id ?? '' };
        }).filter((pane) => pane.tabs.length);
        if (panes.length) this.panes.set(panes);
      } catch {
        sessionStorage.removeItem(`mosaic-tabs:${name}`);
      }
    });
  }

  @HostListener('window:keydown', ['$event'])
  protected onKey(event: KeyboardEvent): void {
    const mod = event.metaKey || event.ctrlKey;
    if (!mod) return;
    const key = event.key.toLowerCase();
    if (key === 'o' && !event.shiftKey) {
      event.preventDefault();
      this.palette.set('switcher');
    } else if (key === 'p' && !event.shiftKey) {
      event.preventDefault();
      this.palette.set('commands');
    } else if (key === 'f' && event.shiftKey) {
      event.preventDefault();
      this.palette.set('search');
    } else if (key === 's') {
      event.preventDefault();
      this.saveAll();
    } else if (key === 'w') {
      event.preventDefault();
      this.closeActiveTab();
    } else if (event.key === '\\') {
      event.preventDefault();
      this.split();
    }
  }

  protected fileTab(pane: Pane): FileTab | null {
    const tab = pane.tabs.find((item) => item.id === pane.activeId);
    return tab?.kind === 'file' ? tab : null;
  }

  protected graphTab(pane: Pane): GraphTab | null {
    const tab = pane.tabs.find((item) => item.id === pane.activeId);
    return tab?.kind === 'graph' ? tab : null;
  }

  protected tabTitle(tab: WorkspaceTab): string {
    return tab.kind === 'graph' ? (tab.scope === 'local' ? 'Local graph' : 'Graph') : basename(tab.path);
  }

  protected saveLabel(): string {
    const state = this.vault.saveState();
    if (state === 'saving') return 'Saving…';
    if (state === 'error') return 'Save failed';
    if (state === 'readonly') return 'Read-only';
    if (state === 'saved') return 'Saved';
    return 'Ready';
  }

  protected async onZip(event: Event): Promise<void> {
    const input = event.target;
    if (!(input instanceof HTMLInputElement) || !input.files?.[0]) return;
    await this.vault.openZip(input.files[0]);
    input.value = '';
  }

  protected async onFolder(event: Event): Promise<void> {
    const input = event.target;
    if (!(input instanceof HTMLInputElement) || !input.files?.length) return;
    await this.vault.openUploadedFolder(input.files);
    input.value = '';
  }

  protected openFile(path: string, heading?: string): void {
    if (!path) return;
    const panes = this.panes();
    const existing = panes.find((pane) => pane.tabs.some((tab) => tab.kind === 'file' && tab.path === path));
    if (existing) {
      const tab = existing.tabs.find((item) => item.kind === 'file' && item.path === path);
      this.lastFile.set(path);
      this.panes.set(panes.map((pane) => pane.id === existing.id ? { ...pane, activeId: tab?.id ?? pane.activeId, tabs: pane.tabs.map((item) => item.kind === 'file' && item.path === path ? { ...item, heading } : item) } : pane));
      this.activePaneId.set(existing.id);
      this.remember();
      return;
    }
    const paneId = this.activePaneId();
    this.lastFile.set(path);
    const tab: FileTab = { id: uid(), kind: 'file', path, mode: isCanvasPath(path) ? 'read' : 'live', heading };
    this.panes.set(panes.map((pane) => pane.id === paneId ? { ...pane, tabs: [...pane.tabs, tab], activeId: tab.id } : pane));
    this.remember();
  }

  protected async openTarget(link: { target: string; path?: string; heading?: string }): Promise<void> {
    if (link.path) {
      this.openFile(link.path, link.heading);
      return;
    }
    if (!link.target || isImagePath(link.target)) return;
    if (!this.vault.writable()) {
      this.vault.error.set(`No note named “${link.target}”. This vault cannot create files.`);
      return;
    }
    const path = ensureNotePath(link.target);
    await this.vault.createFile(path, `# ${stem(path)}\n\n`);
    this.openFile(path, link.heading);
  }

  protected openGraph(scope: 'vault' | 'local'): void {
    const tab: GraphTab = { id: uid(), kind: 'graph', scope };
    const paneId = this.activePaneId();
    this.panes.update((panes) => panes.map((pane) => pane.id === paneId ? { ...pane, tabs: [...pane.tabs, tab], activeId: tab.id } : pane));
    this.palette.set(null);
    this.remember();
  }

  protected activateTab(paneId: string, tabId: string): void {
    this.activePaneId.set(paneId);
    this.panes.update((panes) => panes.map((pane) => pane.id === paneId ? { ...pane, activeId: tabId } : pane));
    this.remember();
  }

  protected closeTab(paneId: string, tabId: string, event?: Event): void {
    event?.stopPropagation();
    this.panes.update((panes) => panes.flatMap((pane) => {
      if (pane.id !== paneId) return [pane];
      const tabs = pane.tabs.filter((tab) => tab.id !== tabId);
      const next = { ...pane, tabs, activeId: pane.activeId === tabId ? tabs.at(-1)?.id ?? '' : pane.activeId };
      return panes.length === 1 || tabs.length ? [next] : [];
    }));
    if (!this.panes().length) this.panes.set([{ id: 'main', tabs: [], activeId: '' }]);
    if (!this.panes().some((pane) => pane.id === this.activePaneId())) this.activePaneId.set(this.panes()[0]?.id ?? 'main');
    this.remember();
  }

  protected closeActiveTab(): void {
    const pane = this.panes().find((item) => item.id === this.activePaneId());
    if (pane?.activeId) this.closeTab(pane.id, pane.activeId);
  }

  protected setMode(paneId: string, tabId: string, mode: EditorMode): void {
    this.panes.update((panes) => panes.map((pane) => pane.id !== paneId ? pane : {
      ...pane,
      tabs: pane.tabs.map((tab) => tab.id === tabId && tab.kind === 'file' ? { ...tab, mode } : tab)
    }));
    this.remember();
  }

  protected setActiveMode(mode: EditorMode): void {
    const pane = this.panes().find((item) => item.id === this.activePaneId());
    const tab = pane ? this.fileTab(pane) : null;
    if (pane && tab) this.setMode(pane.id, tab.id, mode);
    this.palette.set(null);
  }

  protected split(): void {
    if (this.panes().length > 1) return;
    const current = this.panes()[0];
    const active = current ? this.fileTab(current) ?? this.graphTab(current!) : null;
    const copy: WorkspaceTab | null = active?.kind === 'file'
      ? { ...active, id: uid() }
      : active?.kind === 'graph'
        ? { ...active, id: uid() }
        : null;
    this.panes.update((panes) => [...panes, { id: uid(), tabs: copy ? [copy] : [], activeId: copy?.id ?? '' }]);
    this.remember();
  }

  protected closeSplit(): void {
    if (this.panes().length < 2) return;
    this.panes.update((panes) => panes.slice(0, 1));
    this.activePaneId.set(this.panes()[0]?.id ?? 'main');
    this.remember();
  }

  protected saveAll(): void {
    for (const editor of this.editors()) editor.flush();
  }

  private async newNote(): Promise<void> {
    const path = ensureNotePath(`Untitled ${this.vault.filePaths().filter((file) => file.startsWith('Untitled')).length + 1}`);
    await this.vault.createFile(path, `# ${stem(path)}\n\n`);
    this.openFile(path);
  }

  private currentFileTab(): FileTab | null {
    const pane = this.panes().find((item) => item.id === this.activePaneId()) ?? this.panes()[0];
    return pane ? this.fileTab(pane) : null;
  }

  private linksFrom(path: string | null): LinkHit[] {
    if (!path) return [];
    const text = this.vault.text(path);
    const source = path.endsWith('.canvas') ? plainCanvas(text) : text;
    const files = this.vault.filePaths();
    const hits: LinkHit[] = [];
    source.split(/\r?\n/).forEach((line, index) => {
      for (const link of parseWikiLinks(line)) {
        if (!link.target || isImagePath(link.target)) continue;
        const resolved = resolveLinkTarget(link.target, files);
        if (!resolved) continue;
        hits.push({ path: resolved, line: index + 1, snippet: link.display || link.target });
      }
    });
    return hits;
  }

  private remember(): void {
    const name = this.vault.name();
    if (!name) return;
    const payload = this.panes().map((pane) => ({
      tabs: pane.tabs.map((tab) => tab.kind === 'file' ? { kind: 'file', path: tab.path, mode: tab.mode } : { kind: 'graph', scope: tab.scope })
    }));
    sessionStorage.setItem(`mosaic-tabs:${name}`, JSON.stringify(payload));
  }
}

function plainCanvas(raw: string): string {
  try {
    return canvasPlainText(parseCanvas(raw));
  } catch {
    return raw;
  }
}

function uid(): string {
  return crypto.randomUUID();
}
