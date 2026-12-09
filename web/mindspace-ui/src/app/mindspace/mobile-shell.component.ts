import {AppCompositionService} from './app-composition.service';
import { FitnessPalService } from '../fitness/fitness-pal.service';
import {DiaryAppService} from './diary-app.service';
import { ComponentLibraryService } from './component-library.service';
import { ConnectedDocumentComponent } from './connected-document.component';
import { isDocumentPath, newDocument, serializeDocument } from './lib/connected-document';
import { FileModeComponent, type FileMode } from './file-mode.component';
import { normalizeServerUrl } from './lib/server-config';
import { FileViewComponent } from './file-view.component';
import { AccountSignInComponent } from './account-sign-in.component';
import { resolveVaultLink } from './lib/note-navigation';
import { displayPageName } from './lib/presentation';
import { VaultSwitcherComponent } from './vault-switcher.component';
import { DatabaseViewComponent } from './database-view.component';
import { isDatabasePath, newDatabase, serializeDatabase } from './lib/database';
import { ImageViewComponent } from './image-view.component';
import { RemindersComponent } from './reminders.component';
import { Component, HostListener, OnDestroy, OnInit, computed, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import type { PluginListenerHandle } from '@capacitor/core';
import { CanvasViewComponent } from './canvas-view.component';
import { EditorComponent } from './editor.component';
import { GraphViewComponent, type GraphOpenRequest } from './graph-view.component';
import { IconComponent } from './icon.component';
import { MindMapComponent } from './mind-map.component';
import { ProfileMenuComponent } from './profile-menu.component';
import { PropertiesComponent } from './properties.component';
import { PageStyleComponent, StyleEditorComponent } from './style-editor.component';
import { ReadingComponent } from './reading.component';
import { AuthService } from './auth.service';
import { applyFrontmatter, parseFrontmatter } from './lib/frontmatter';
import { isNativeApp } from './lib/platform';
import { basename, dirname, ensureNotePath, extname, isCanvasPath, isImagePath, isMarkdownPath, joinPath, stem } from './lib/paths';
import { extractHeadings } from './lib/markdown';
import { type MindActivation } from './lib/mindmap';
import { searchDocuments } from './lib/search';
import { buildTree, type TreeNode } from './lib/tree';
import { storageKeys } from './lib/storage';
import { DEFAULT_VAULT } from './vault-api';
import { ServerConfigService } from './server-config.service';
import { VaultService } from './vault.service';

type Screen = 'setup' | 'home' | 'search' | 'page' | 'graph' | 'mind' | 'settings';

interface TreeRow {
  node: TreeNode;
  depth: number;
}

@Component({
  selector: 'app-mobile-shell',
  imports: [ConnectedDocumentComponent, FileModeComponent, FileViewComponent, RemindersComponent, AccountSignInComponent, ProfileMenuComponent, VaultSwitcherComponent, DatabaseViewComponent, ImageViewComponent, IconComponent, EditorComponent, ReadingComponent, PropertiesComponent, PageStyleComponent, StyleEditorComponent, CanvasViewComponent, GraphViewComponent, MindMapComponent],
  template: `
    @if (!vault.ready()) {
      <section class="mobile-app setup mindspace-sign-in" data-testid="mobile-setup">
        <app-account-sign-in [serverUrl]="accountDefaultServer()" [connectAccount]="openAccountVault" [connectToken]="connectServerToken">
          <div class="sign-in-local-actions">
            <button type="button" class="sign-in-local-action" data-testid="try-welcome" (click)="tryWelcome()" [disabled]="vault.loading()">Try the Welcome vault</button>
          </div>
          @if (formError()) { <p class="error" role="alert">{{ formError() }}</p> }
        </app-account-sign-in>
      </section>
    } @else {
      <div class="mobile-app" [attr.data-screen]="screen()" data-testid="mobile-app">
        <header class="mobile-top">
          <button type="button" class="icon-hit" data-testid="open-drawer" aria-label="Pages" (click)="drawer.set(true)"><app-icon name="menu" /></button>
          <button type="button" class="vault-chip" data-testid="vault-switcher" (click)="vaultSheet.set(true)">{{ vault.displayName() }}</button>
          @if (screen() === 'page') {
            <button type="button" class="icon-hit" aria-label="Page actions" data-testid="page-actions" (click)="pageMenu.set(true)"><app-icon name="more" /></button>
          }
          @if (vault.kind() === 'server') {
            <app-reminders /><app-profile-menu [mobile]="true" (signedOut)="finishSignOut()" />
          }
        </header>

        <div class="mobile-body" [class.is-pulling]="pull() > 8" (touchstart)="pullStart($event)" (touchmove)="pullMove($event)" (touchend)="pullEnd()">
          @if (pull() > 8) {
            <p class="pull-label">{{ pull() > 64 ? 'Release to refresh' : 'Pull to refresh' }}</p>
          }
          @if (screen() === 'home') {
            <section class="home" data-testid="mobile-home">
              <h1>Home</h1>
              <button type="button" class="search-launch" data-testid="home-search" (click)="go('search')">Search notes</button>
              <h2>Favourites</h2>
              <div data-testid="favourite-list">
                @for (path of bookmarks(); track path) {
                  <button type="button" class="row" (click)="openPath(path)"><span class="row-title">{{ label(path) }}</span><small>{{ path }}</small></button>
                } @empty {
                  <p class="quiet">No favourites yet. Open a page and tap the star.</p>
                }
              </div>
              <h2>{{ recents().length ? 'Recent' : 'Pages' }}</h2>
              <div data-testid="recent-list">
                @for (path of homePages(); track path) {
                  <button type="button" class="row" (click)="openPath(path)"><span class="row-title">{{ label(path) }}</span><small>{{ path }}</small></button>
                } @empty {
                  <p class="quiet">This vault has no notes yet.</p>
                }
              </div>
            </section>
          } @else if (screen() === 'search') {
            <section class="search-screen" data-testid="mobile-search">
              <h1>Search</h1>
              <input data-testid="mobile-search-input" placeholder="Search notes" [value]="query()" (input)="query.set($any($event.target).value)" />
              @for (hit of hits(); track hit.path + hit.line) {
                <button type="button" class="row" (click)="openPath(hit.path)"><span class="row-title">{{ label(hit.path) }}</span><small>{{ hit.snippet || hit.path }}</small></button>
              } @empty {
                <p class="quiet">{{ query() ? 'No matches.' : 'Type to search this vault.' }}</p>
              }
            </section>
          } @else if (screen() === 'settings') {
            <section class="settings" data-testid="mobile-settings">
              <h1>Settings</h1>
              <h2>Appearance</h2>
              <div class="theme-row">
                <button type="button" [class.active]="theme() === 'dark'" (click)="setTheme('dark')">Dark</button>
                <button type="button" [class.active]="theme() === 'light'" (click)="setTheme('light')">Light</button>
              </div>
              <app-style-editor />
              <h2>Server</h2>
              <form (submit)="saveSetup($event)">
                <label for="settings-url">Server URL</label>
                <input id="settings-url" name="url" type="url" [value]="config.url()" />
                <label for="settings-token">Access token</label>
                <input id="settings-token" name="token" type="password" [value]="auth.account() ? '' : auth.token()" />
                <button type="submit" class="primary">Save and reconnect</button>
              </form>
              @if (formError()) { <p class="error" role="alert">{{ formError() }}</p> }
              <button type="button" class="quiet-btn" (click)="tryWelcome()">Open the Welcome vault</button>
              <button type="button" class="danger-btn" data-testid="disconnect" (click)="disconnect()">Forget this server</button>
            </section>
          } @else if (screen() === 'graph') {
            <section class="stage-screen" data-testid="mobile-graph">
              <app-graph-view scope="vault" [focusPath]="path() || null" (openPath)="previewGraphNote($event)" />
            </section>
          } @else if (screen() === 'mind') {
            <section class="stage-screen" data-testid="mobile-mind">
              @if (mindPath(); as note) {
                <app-mind-map [path]="note" [jumpToSource]="true" (activate)="onMind($event)" />
              } @else {
                <p class="quiet">Open a note to see its mind map.</p>
              }
            </section>
          } @else if (path(); as current) {
            <app-reminders [path]="current" />
            <app-file-mode [path]="current" [mode]="editing() ? (sourceMode() ? 'source' : 'live') : 'read'" [writable]="vault.writable()" (change)="setFileMode($event)" (open)="openPath($event)" />
            @if (isDocumentPath(current)) {
              <section class="page connected-mobile-page"><app-connected-document [path]="current" [readonly]="!editing()" (openLink)="followLink($event)" /></section>
            } @else if (isDatabasePath(current)) {
              <section class="page" data-testid="mobile-database"><app-database-view [readonly]="!editing()" [path]="current" (openLink)="followLink($event)" /></section>
            } @else if (isCanvasPath(current)) {
              <section class="stage-screen" data-testid="mobile-canvas">
                <app-canvas-view [readonly]="!editing()" [path]="current" (openLink)="followLink($event)" />
              </section>
            } @else {
              <article class="page" data-testid="mobile-editor">
                @if (isMarkdownPath(current)) {
                  <app-page-style [path]="current"><app-style-editor [path]="current" /></app-page-style>
                }
                @if (meta().cover || meta().icon) {
                  <div class="cover" [style.background]="coverPaint()">
                    @if (coverUrl(); as src) { <img [src]="src" alt="" /> }
                    @if (meta().icon) { <span class="cover-icon">{{ meta().icon }}</span> }
                  </div>
                }
                <div class="title-row">
                  <input class="page-title" data-testid="page-title" aria-label="Title" [readonly]="!editing() || !vault.writable()" [value]="label(current)" (change)="renameTitle($event)" />
                  <button type="button" class="icon-hit" [class.active]="bookmarked()" aria-label="Favourite" (click)="toggleBookmark()"><app-icon name="star" /></button>
                </div>
                <div class="meta-actions">
                  <button type="button" [disabled]="!editing() || !vault.writable()" (click)="iconSheet.set(true)">{{ meta().icon ? 'Icon' : 'Add icon' }}</button>
                  <button type="button" [disabled]="!editing() || !vault.writable()" (click)="coverSheet.set(true)">{{ meta().cover ? 'Cover' : 'Add cover' }}</button>
                  @if (editing()) { <button type="button" data-testid="done-editing" (click)="setFileMode('read')">Done</button> }
                </div>
                @if (isMarkdownPath(current)) {
                  <app-properties [readonly]="!editing()" [path]="current" />
                }
                @if (editing() && isMarkdownPath(current)) {
                  <app-editor [showModeBar]="false" [path]="current" [heading]="focusHeading()" [mode]="sourceMode() ? 'source' : 'live'" (openLink)="followLink($event)" />
                } @else if (isMarkdownPath(current)) {
                  <app-page-style [path]="current">
                    <div class="read-surface" data-testid="note-body">
                      <app-reading [readonly]="true" [path]="current" [heading]="focusHeading()" (openLink)="followLink($event)" />
                    </div>
                  </app-page-style>
                } @else if (isImagePath(current)) {
                  <app-image-view [path]="current" />
                } @else {
                  <app-file-view [readonly]="!editing()" [path]="current" (openLink)="followLink($event)" />
                }
              </article>
            }
          }
        </div>

        <nav class="bottom-nav" data-testid="bottom-nav" aria-label="Primary">
          <button type="button" data-testid="nav-home" [class.active]="screen() === 'home'" (click)="go('home')"><app-icon name="home" /><span>Home</span></button>
          <button type="button" data-testid="nav-search" [class.active]="screen() === 'search'" (click)="go('search')"><app-icon name="search" /><span>Search</span></button>
          <button type="button" data-testid="nav-new" (click)="newSheet.set(true)"><app-icon name="plus" /><span>New</span></button>
          <button type="button" data-testid="nav-settings" [class.active]="screen() === 'settings'" (click)="go('settings')"><app-icon name="settings" /><span>Settings</span></button>
        </nav>
        @if ((screen() !== 'page' || !editing()) && !isCanvasPath(path())) {
          <button type="button" class="fab" data-testid="fab-new" aria-label="New page" (click)="newSheet.set(true)">+</button>
        }

        @if (drawer()) {
          <div class="sheet-backdrop" (click)="drawer.set(false)">
            <aside class="drawer" data-testid="page-drawer" (click)="$event.stopPropagation()">
              <header><strong>Pages</strong><button type="button" class="icon-hit" aria-label="Close pages" (click)="drawer.set(false)"><app-icon name="x" /></button></header>
              @for (row of rows(); track row.node.path) {
                <button
                  type="button"
                  class="tree-item"
                  data-testid="tree-item"
                  [attr.data-path]="row.node.path"
                  [attr.data-kind]="row.node.kind"
                  [style.padding-left.px]="16 + row.depth * 16"
                  (pointerdown)="treeDown(row.node, $event)"
                  (pointermove)="treeMove($event)"
                  (pointerup)="treeUp()"
                  (pointercancel)="treeUp()"
                  (click)="treeClick(row.node)"
                >
                  <span>{{ row.node.kind === 'folder' ? (expanded().has(row.node.path) ? '▾' : '▸') : '' }} {{ row.node.name }}</span>
                </button>
              } @empty {
                <p class="quiet">No pages yet.</p>
              }
            </aside>
          </div>
        }

        @if (newSheet()) {
          <div class="sheet-backdrop" (click)="newSheet.set(false)">
            <form class="sheet" data-testid="new-page-sheet" (click)="$event.stopPropagation()" (submit)="createPage($event)">
              <header><strong>New page</strong></header>
              <input name="name" placeholder="Page name" required data-testid="new-page-name" />
              <button type="submit" class="primary">Create</button>
              <button type="button" (click)="newConnectedDocument()">New connected page</button>
              <button type="button" (click)="newDatabase()">New database</button><button type="button" (click)="newReactComponent()">New React component</button><button type="button" (click)="fitnessPalInstall()">Create Fitness Pal app</button><button type="button" (click)="diaryAppInstall()">Create fitness diary app</button><button type="button" (click)="newGymApp()">Create gym app</button><button type="button" (click)="newExploreApp()">Create Explore World app</button><button type="button" (click)="newComposableApp()">Create composable app</button><button type="button" (click)="newExpenseApp()">Create expense tracker</button>
              <button type="button" (click)="newDrawing()">New drawing</button>
            </form>
          </div>
        }

        @if (nodeMenu(); as node) {
          <div class="sheet-backdrop" (click)="nodeMenu.set(null)">
            <div class="sheet" data-testid="node-sheet" (click)="$event.stopPropagation()">
              <header><strong>{{ node.name }}</strong></header>
              <button type="button" class="sheet-row" (click)="renameTarget.set(node)">Rename</button>
              <button type="button" class="sheet-row" (click)="moveTarget.set(node)">Move</button>
              <button type="button" class="sheet-row" (click)="subpageOf.set(node)">New subpage</button>
              <button type="button" class="sheet-row danger" (click)="deleteTarget.set(node)">Delete</button>
            </div>
          </div>
        }

        @if (mapPreview(); as note) {
          <div class="mind-note-overlay" (click)="mapPreview.set(null)">
            <section class="mind-note-dialog graph-mobile-preview" role="dialog" aria-modal="true" [attr.aria-label]="screen() === 'graph' ? 'Graph note preview' : 'Mind map note preview'"
              (click)="$event.stopPropagation()">
              <header>
                <strong>{{ label(note.path) }}</strong>
                <button type="button" class="view-control" (click)="openPath(note.path, false, note.heading)">Open page</button>
                <button type="button" class="icon-btn" aria-label="Close note preview" (click)="mapPreview.set(null)"><app-icon name="x" /></button>
              </header>
              @if (isMarkdownPath(note.path)) {
                <app-reading [path]="note.path" [heading]="note.heading" (openLink)="followLink($event)" />
              } @else {
                <p class="graph-preview-path">{{ note.path }}</p>
              }
            </section>
          </div>
        }

        @if (renameTarget(); as node) {
          <div class="sheet-backdrop" (click)="renameTarget.set(null)">
            <form class="sheet" (click)="$event.stopPropagation()" (submit)="commitRename(node, $event)">
              <header><strong>Rename</strong></header>
              <input name="name" [value]="node.name" required />
              <button type="submit" class="primary">Save</button>
            </form>
          </div>
        }

        @if (moveTarget(); as node) {
          <div class="sheet-backdrop" (click)="moveTarget.set(null)">
            <div class="sheet" (click)="$event.stopPropagation()">
              <header><strong>Move to</strong></header>
              @for (folder of folders(); track folder) {
                <button type="button" class="sheet-row" (click)="commitMove(node, folder)">{{ folder || 'Vault' }}</button>
              }
            </div>
          </div>
        }

        @if (subpageOf(); as node) {
          <div class="sheet-backdrop" (click)="subpageOf.set(null)">
            <form class="sheet" (click)="$event.stopPropagation()" (submit)="createSubpage(node, $event)">
              <header><strong>New subpage</strong></header>
              <input name="name" placeholder="Page name" required />
              <button type="submit" class="primary">Create</button>
            </form>
          </div>
        }

        @if (deleteTarget(); as node) {
          <div class="sheet-backdrop" (click)="deleteTarget.set(null)">
            <div class="sheet" (click)="$event.stopPropagation()">
              <header><strong>Delete {{ node.name }}?</strong></header>
              <button type="button" class="sheet-row danger" data-testid="confirm-delete" (click)="commitDelete(node)">Delete permanently</button>
              <button type="button" class="sheet-row" (click)="deleteTarget.set(null)">Cancel</button>
            </div>
          </div>
        }

        @if (vaultSheet()) {
          <div class="sheet-backdrop" (click)="vaultSheet.set(false)">
            <div class="sheet" data-testid="vault-sheet" (click)="$event.stopPropagation()">
              <header><strong>Vaults / workspaces</strong></header>
              <app-vault-switcher [managerOnly]="true" (opened)="vaultSheet.set(false); go('home')" />
              @for (item of vault.vaults(); track item.id) {
                <button type="button" class="sheet-row" (click)="switchVault(item.name)">{{ item.displayName || item.name }}</button>
              } @empty {
                <p class="quiet">{{ vault.name() }}</p>
              }
            </div>
          </div>
        }

        @if (pageMenu()) {
          <div class="sheet-backdrop" (click)="pageMenu.set(false)">
            <div class="sheet" (click)="$event.stopPropagation()">
              <button type="button" class="sheet-row" (click)="go('graph'); pageMenu.set(false)">Graph</button>
              @if (isMarkdownPath(path())) {
                <button type="button" class="sheet-row" (click)="go('mind'); pageMenu.set(false)">Mind map</button>
              }
              <button type="button" class="sheet-row" (click)="toggleBookmark(); pageMenu.set(false)">{{ bookmarked() ? 'Remove favourite' : 'Add favourite' }}</button>
            </div>
          </div>
        }

        @if (iconSheet()) {
          <div class="sheet-backdrop" (click)="iconSheet.set(false)">
            <form class="sheet" (click)="$event.stopPropagation()" (submit)="saveIcon($event)">
              <header><strong>Icon</strong></header>
              <div class="emoji-row">
                @for (emoji of emojis; track emoji) {
                  <button type="button" (click)="saveIconValue(emoji)">{{ emoji }}</button>
                }
              </div>
              <input name="icon" placeholder="Emoji or short text" [value]="meta().icon" />
              <button type="submit" class="primary">Save icon</button>
              <button type="button" class="quiet-btn" (click)="saveIconValue('')">Remove icon</button>
            </form>
          </div>
        }

        @if (coverSheet()) {
          <div class="sheet-backdrop" (click)="coverSheet.set(false)">
            <form class="sheet" (click)="$event.stopPropagation()" (submit)="saveCover($event)">
              <header><strong>Cover</strong></header>
              <input name="cover" placeholder="#5b3cc4 or a file path" [value]="meta().cover" />
              <button type="submit" class="primary">Save cover</button>
              <button type="button" class="quiet-btn" (click)="saveCoverValue('')">Remove cover</button>
            </form>
          </div>
        }
      </div>
    }
  `
})
export class MobileShellComponent implements OnInit, OnDestroy {
  private readonly composition=inject(AppCompositionService);
  protected newExpenseApp(){this.newSheet.set(false);void this.composition.install('expenses').catch(e=>this.vault.notice.set(e.message));}
  protected newGymApp(){this.newSheet.set(false);void this.composition.install('gym').catch(e=>this.vault.notice.set(e.message));}
  protected newExploreApp(){this.newSheet.set(false);void this.composition.install('explore').catch(e=>this.vault.notice.set(e.message));}
  protected newComposableApp(){this.newSheet.set(false);void this.composition.install().catch(e=>this.vault.notice.set(e.message));}
  private readonly fitnessPal = inject(FitnessPalService);
  protected fitnessPalInstall(){this.newSheet.set(false);void this.fitnessPal.install().catch(e=>this.vault.notice.set(e.message));}
  private readonly diaryApp=inject(DiaryAppService);
  protected diaryAppInstall(){this.newSheet.set(false);void this.diaryApp.install().catch(e=>this.vault.notice.set(e.message));}
  protected readonly vault = inject(VaultService);
  private readonly componentLibrary=inject(ComponentLibraryService);
  protected readonly auth = inject(AuthService);
  protected readonly config = inject(ServerConfigService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly database = viewChild(DatabaseViewComponent);
  private readonly editor = viewChild(EditorComponent);

  protected readonly screen = signal<Screen>('setup');
  protected readonly path = signal('');
  protected readonly mapPreview = signal<{ path: string; heading?: string } | null>(null);
  protected readonly editing = signal(false);
  protected readonly sourceMode = signal(false);
  protected readonly drawer = signal(false);
  protected readonly expanded = signal<Set<string>>(new Set());
  protected readonly query = signal('');
  protected readonly formError = signal('');
  protected readonly bookmarks = signal<string[]>([]);
  protected readonly recents = signal<string[]>([]);
  protected readonly newSheet = signal(false);
  protected readonly nodeMenu = signal<TreeNode | null>(null);
  protected readonly renameTarget = signal<TreeNode | null>(null);
  protected readonly moveTarget = signal<TreeNode | null>(null);
  protected readonly subpageOf = signal<TreeNode | null>(null);
  protected readonly deleteTarget = signal<TreeNode | null>(null);
  protected readonly vaultSheet = signal(false);
  protected readonly pageMenu = signal(false);
  protected readonly iconSheet = signal(false);
  protected readonly coverSheet = signal(false);
  protected readonly pull = signal(0);
  protected readonly themeTick = signal(0);
  protected readonly emojis = ['📝', '💡', '⭐', '📌', '🌱', '📚'];
  protected readonly focusHeading = signal<string | undefined>(undefined);
  protected readonly isCanvasPath = isCanvasPath;
  protected readonly isDocumentPath = isDocumentPath;
  protected readonly isDatabasePath = isDatabasePath;
  protected readonly isMarkdownPath = isMarkdownPath;
  protected readonly isImagePath = isImagePath;

  private backHandle: PluginListenerHandle | null = null;
  private readonly subscriptions: { unsubscribe(): void }[] = [];
  private pressTimer: ReturnType<typeof setTimeout> | null = null;
  private pressStart = { x: 0, y: 0 };
  private suppressTreeClick = false;
  private edgeOrigin = 0;
  private pullOrigin = 0;
  private pulling = false;

  protected readonly rows = computed<TreeRow[]>(() => {
    const hidden = (path: string) => path.startsWith('.') || path.split('/').some((part) => part.startsWith('.'));
    const tree = buildTree(this.vault.files().filter((file) => !hidden(file.path)));
    const open = this.expanded();
    const rows: TreeRow[] = [];
    const walk = (nodes: TreeNode[], depth: number): void => {
      for (const node of nodes) {
        rows.push({ node, depth });
        if (node.kind === 'folder' && open.has(node.path)) walk(node.children, depth + 1);
      }
    };
    walk(tree, 0);
    return rows;
  });

  protected readonly notePaths = computed(() => this.vault.filePaths().filter((path) => isMarkdownPath(path) && !path.split('/').some((part) => part.startsWith('.'))));
  protected readonly homePages = computed(() => (this.recents().length ? this.recents() : this.notePaths().filter((path) => !path.startsWith('Templates/')).slice(0, 12)));
  protected readonly hits = computed(() => searchDocuments(this.notePaths().concat(this.vault.filePaths().filter((path) => isCanvasPath(path))).map((path) => ({ path, text: this.vault.text(path) })), this.query()));
  protected readonly folders = computed(() => {
    const set = new Set<string>(['']);
    for (const file of this.vault.files()) {
      if (file.kind === 'folder' && !file.path.startsWith('.')) set.add(file.path);
      const dir = dirname(file.path);
      if (dir && !dir.startsWith('.')) set.add(dir);
    }
    return [...set].sort((a, b) => a.localeCompare(b));
  });
  protected readonly meta = computed(() => {
    const path = this.path();
    if (!isMarkdownPath(path)) return { icon: '', cover: '' };
    const data = parseFrontmatter(this.vault.text(path)).data;
    return { icon: textOf(data['icon']), cover: textOf(data['cover']) };
  });
  protected readonly mindPath = computed(() => (isMarkdownPath(this.path()) ? this.path() : this.notePaths()[0] ?? ''));
  protected readonly bookmarked = computed(() => this.bookmarks().includes(this.path()));

  constructor() {
    effect(() => {
      const name = this.vault.name();
      untracked(() => {
        this.bookmarks.set(readList(storageKeys.BOOKMARKS + name));
        this.recents.set(readList(`mindspace-recent:${name}`));
      });
    });
  }

  ngOnInit(): void {
    void this.start();
  }

  ngOnDestroy(): void {
    for (const subscription of this.subscriptions) subscription.unsubscribe();
    void this.backHandle?.remove();
    this.clearPress();
  }

  @HostListener('document:pointerdown', ['$event'])
  protected edgeStart(event: PointerEvent): void {
    this.edgeOrigin = 0;
    if (event.target instanceof Element && event.target.closest('.stage-screen, app-editor, app-database-view, .db-dialog, .editor-dialog, .command-menu')) return;
    if (!this.vault.ready() || this.drawer() || event.clientX > 24) return;
    this.edgeOrigin = event.clientX;
  }

  @HostListener('document:pointermove', ['$event'])
  protected edgeMove(event: PointerEvent): void {
    if (this.edgeOrigin && event.clientX - this.edgeOrigin > 48) {
      this.drawer.set(true);
      this.edgeOrigin = 0;
    }
  }

  @HostListener('document:pointercancel')
  @HostListener('document:pointerup')
  protected edgeEnd(): void {
    this.edgeOrigin = 0;
  }

  @HostListener('document:keydown.escape', ['$event'])
  protected onEscape(event: Event): void {
    if (event.defaultPrevented || document.querySelector('dialog[open]')) return;
    this.closeTransient(false);
  }

  protected theme(): 'light' | 'dark' {
    this.themeTick();
    return document.documentElement.dataset['theme'] === 'light' ? 'light' : 'dark';
  }

  protected setTheme(theme: 'light' | 'dark'): void {
    document.documentElement.dataset['theme'] = theme;
    localStorage.setItem(storageKeys.THEME, theme);
    this.themeTick.update((tick) => tick + 1);
  }

  protected label(path: string): string {
    return displayPageName(path) || path;
  }

  protected coverPaint(): string {
    const cover = this.meta().cover;
    return /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(cover) ? cover : 'var(--accent-soft)';
  }

  protected coverUrl(): string | null {
    const cover = this.meta().cover;
    if (!cover || cover.startsWith('#')) return null;
    return this.vault.urls()[cover] ?? null;
  }


  protected accountDefaultServer(): string {
    return isNativeApp() || this.config.configured() ? this.config.url() : location.origin;
  }

  protected readonly openAccountVault = async (server: string): Promise<void> => {
    await this.config.useAccountServer(server);
    const route = this.route.snapshot.paramMap.get('vault');
    await this.vault.openServer(route || DEFAULT_VAULT);
    if (!this.vault.ready() && route && route !== DEFAULT_VAULT) await this.vault.openServer(DEFAULT_VAULT);
    if (!this.vault.ready()) throw new Error(this.vault.error() || 'Could not open your personal vault.');
    this.formError.set('');
    this.syncRoute();
  };

  protected readonly connectServerToken = async (token: string, server: string): Promise<void> => {
    const problem = await this.config.save(server, token);
    if (problem) throw new Error(problem);
    await this.vault.openServer(localStorage.getItem(storageKeys.LAST_VAULT) || DEFAULT_VAULT);
    if (!this.vault.ready()) throw new Error(this.vault.error() || 'Could not reach that server.');
    this.formError.set('');
    this.syncRoute();
  };

  protected async saveSetup(event: Event): Promise<void> {
    event.preventDefault();
    const form = event.target;
    if (!(form instanceof HTMLFormElement)) return;
    const data = new FormData(form);
    try {
      const token = String(data.get('token') ?? '').trim(),
        server = String(data.get('url') ?? '');
      if (this.auth.account() && !token) {
        const requested = normalizeServerUrl(server),
          current = normalizeServerUrl(this.config.url());
        if (requested !== current)
          throw new Error('Sign in on the new server, or provide its server token.');
        await this.vault.openServer(this.vault.name() || DEFAULT_VAULT);
        if (!this.vault.ready()) throw new Error(this.vault.error() || 'Could not reconnect.');
        this.formError.set('');
        this.syncRoute();
      } else await this.connectServerToken(token, server);
    } catch (error) {
      this.formError.set(error instanceof Error ? error.message : 'Could not reach that server.');
    }
  }

  protected async tryWelcome(): Promise<void> {
    this.formError.set('');
    await this.vault.openDemo();
    if (!this.vault.ready()) {
      this.formError.set(this.vault.error() || 'Could not open the Welcome vault.');
      return;
    }
    await this.router.navigate(['/']);
    this.screen.set('home');
  }

  protected async finishSignOut(): Promise<void> {
    this.vault.close();
    this.formError.set('');
    await this.router.navigate(['/'], { replaceUrl: true });
  }

  protected async disconnect(): Promise<void> {
    if (this.auth.account()) localStorage.removeItem(storageKeys.LAST_VAULT);
    await this.config.clear();
    this.vault.close();
    this.formError.set('');
    await this.router.navigate(['/']);
  }

  protected go(view: 'home' | 'search' | 'settings' | 'graph' | 'mind'): void {
    this.editing.set(false);
    if (view === 'home') {
      const name = this.vault.name();
      void this.router.navigate(name ? ['/v', name] : ['/']);
      return;
    }
    const file = view === 'mind' ? this.mindPath() : this.path();
    const commands = file ? ['/v', this.vault.name(), ...file.split('/')] : this.vault.name() ? ['/v', this.vault.name()] : ['/'];
    void this.router.navigate(commands, { queryParams: { view } });
  }

  protected previewGraphNote(request: GraphOpenRequest): void {
    if (request.newTab) this.openPath(request.path);
    else this.mapPreview.set({ path: request.path });
  }

  protected openPath(path: string, edit = false, heading?: string): void {
    this.mapPreview.set(null);
    this.remember(path);
    this.drawer.set(false);
    this.sourceMode.set(false);
    this.editing.set(edit);
    void this.router.navigate(['/v', this.vault.name(), ...path.split('/')], { queryParams: { ...(edit ? { edit: '1' } : {}), ...(heading ? { heading } : {}) } });
  }

  protected followLink(event: { path?: string; target?: string; heading?: string }): void {
    const resolved = !event.path && event.target ? resolveVaultLink(event.target,{files:this.vault.filePaths(),sourcePath:this.path(),vaultName:this.vault.name(),origin:location.origin}) : null;
    if(resolved?.invalid) {this.vault.error.set('Invalid vault link.');return;}
    const path = event.path || resolved?.path || event.target;
    if(path === '/') {this.drawer.set(true);return;}
    if(path && !this.vault.filePaths().includes(path) && this.vault.filePaths().some(p => p.startsWith(path + '/'))) {this.drawer.set(true);this.expanded.update(current => new Set([...current,path]));return;}
    if (path) this.openPath(path, false, event.heading ?? resolved?.heading);
    else if (event.heading && this.path()) this.openPath(this.path(), false, event.heading);
  }

  protected onMind(event: MindActivation & { path: string }): void {
    const path = event.type === 'note' && event.target
      ? resolveVaultLink(event.target, { files: this.vault.filePaths(), sourcePath: event.path, vaultName: this.vault.name(), origin: location.origin })?.path
      : event.path;
    if (!path) return;
    const heading = event.heading ?? (path === event.path
      ? extractHeadings(this.vault.text(path)).filter((item) => item.line <= event.line).at(-1)?.text
      : undefined);
    if (event.split) this.openPath(path, false, heading);
    else this.mapPreview.set({ path, heading });
  }

  protected async setFileMode(mode: FileMode): Promise<void> {
    if (mode === 'live' && !this.vault.writable()) return;
    const path = this.path();
    try {await this.vault.flushEditors(path);} catch(e) {this.formError.set((e as Error).message);this.vault.error.set(this.formError());return;}
    if (this.vault.dirty(path) || this.vault.conflict()?.path === path) {
      this.formError.set('Save or resolve pending changes before switching modes.');
      this.vault.error.set(this.formError());
      return;
    }
    this.sourceMode.set(mode === 'source');
    this.editing.set(mode !== 'read');
    void this.router.navigate([], {relativeTo:this.route,queryParams:{edit:mode === 'read' ? null : '1'},queryParamsHandling:'merge',replaceUrl:true});
  }

  protected format(kind: 'bold' | 'italic' | 'link' | 'h2' | 'list' | 'task' | 'quote' | 'code'): void {
    this.editor()?.format(kind);
  }

  protected async createPage(event: Event, parent = ''): Promise<void> {
    event.preventDefault();
    const form = event.target;
    if (!(form instanceof HTMLFormElement)) return;
    const name = String(new FormData(form).get('name') ?? '').trim();
    if (!name) return;
    const path = ensureNotePath(joinPath(parent, name));
    await this.vault.createFile(path, `# ${stem(path)}\n\n`);
    this.newSheet.set(false);
    this.subpageOf.set(null);
    this.openPath(path, true);
  }

  protected treeDown(node: TreeNode, event: PointerEvent): void {
    this.clearPress();
    this.pressStart = { x: event.clientX, y: event.clientY };
    this.pressTimer = setTimeout(() => {
      this.pressTimer = null;
      this.suppressTreeClick = true;
      this.nodeMenu.set(node);
    }, 480);
  }

  protected treeMove(event: PointerEvent): void {
    if (!this.pressTimer) return;
    if (Math.hypot(event.clientX - this.pressStart.x, event.clientY - this.pressStart.y) > 12) this.clearPress();
  }

  protected treeUp(): void {
    this.clearPress();
  }

  protected treeClick(node: TreeNode): void {
    if (this.suppressTreeClick) {
      this.suppressTreeClick = false;
      return;
    }
    if (node.kind === 'folder') {
      this.expanded.update((current) => {
        const next = new Set(current);
        if (next.has(node.path)) next.delete(node.path);
        else next.add(node.path);
        return next;
      });
      return;
    }
    this.openPath(node.path);
  }

  protected async commitRename(node: TreeNode, event: Event): Promise<void> {
    event.preventDefault();
    const form = event.target;
    if (!(form instanceof HTMLFormElement)) return;
    const name = String(new FormData(form).get('name') ?? '').trim();
    if (!name || name === node.name) {
      this.renameTarget.set(null);
      return;
    }
    const next = joinPath(dirname(node.path), name);
    await this.vault.move(node.path, next);
    this.renameTarget.set(null);
    this.nodeMenu.set(null);
    if (this.path() === node.path) this.openPath(next);
  }

  protected async commitMove(node: TreeNode, folder: string): Promise<void> {
    const next = joinPath(folder, basename(node.path));
    if (next !== node.path) await this.vault.move(node.path, next);
    this.moveTarget.set(null);
    this.nodeMenu.set(null);
    if (this.path() === node.path) this.openPath(next);
  }

  protected createSubpage(node: TreeNode, event: Event): void {
    const parent = node.kind === 'folder' ? node.path : dirname(node.path);
    void this.createPage(event, parent);
  }

  protected async commitDelete(node: TreeNode): Promise<void> {
    await this.vault.remove(node.path);
    this.deleteTarget.set(null);
    this.nodeMenu.set(null);
    if (this.path() === node.path || this.path().startsWith(`${node.path}/`)) this.go('home');
  }

  protected async newDrawing():Promise<void> {
    const path=`Drawing ${crypto.randomUUID().slice(0,8)}.excalidraw`;
    await this.vault.createFile(path,JSON.stringify({type:'excalidraw',version:2,source:'Mindspace',elements:[],appState:{},files:{}}));
    this.newSheet.set(false);if(this.vault.filePaths().includes(path))this.openPath(path, true);
  }
  protected async newConnectedDocument(): Promise<void> {
    const path=`Page ${crypto.randomUUID().slice(0,8)}.mindpage.json`;
    await this.vault.createFile(path,serializeDocument(newDocument()));
    this.newSheet.set(false);if(this.vault.filePaths().includes(path))this.openPath(path,true);
  }
  protected async newReactComponent():Promise<void> {
    try {const path=await this.componentLibrary.create();this.newSheet.set(false);this.openPath(path,true);}catch(e){this.vault.error.set((e as Error).message);}
  }
  protected async newDatabase(): Promise<void> {
    const path = `Database ${crypto.randomUUID().slice(0, 8)}.database.json`;
    await this.vault.createFile(path, serializeDatabase(newDatabase()));
    this.newSheet.set(false);
    if (this.vault.filePaths().includes(path)) this.openPath(path, true);
  }

  protected async switchVault(name: string): Promise<void> {
    this.vaultSheet.set(false);
    await this.vault.openServer(name);
    if (this.vault.name() === name) this.go('home');
  }

  protected async renameTitle(event: Event): Promise<void> {
    const input = event.target;
    if (!(input instanceof HTMLInputElement)) return;
    const path = this.path();
    const nextName = input.value.trim();
    if (!nextName || nextName === stem(path)) return;
    const extension = extname(path);
    const next = joinPath(dirname(path), extension && !nextName.endsWith(extension) ? `${nextName}${extension}` : ensureNotePath(nextName));
    await this.vault.move(path, next);
    this.openPath(next, this.editing());
  }

  protected toggleBookmark(): void {
    const path = this.path();
    if (!path) return;
    const next = this.bookmarks().includes(path) ? this.bookmarks().filter((item) => item !== path) : [...this.bookmarks(), path];
    this.bookmarks.set(next);
    localStorage.setItem(storageKeys.BOOKMARKS + this.vault.name(), JSON.stringify(next));
  }

  protected saveIcon(event: Event): void {
    event.preventDefault();
    const form = event.target;
    if (!(form instanceof HTMLFormElement)) return;
    this.saveIconValue(String(new FormData(form).get('icon') ?? ''));
  }

  protected saveCover(event: Event): void {
    event.preventDefault();
    const form = event.target;
    if (!(form instanceof HTMLFormElement)) return;
    this.saveCoverValue(String(new FormData(form).get('cover') ?? ''));
  }

  protected saveIconValue(icon: string): void {
    this.writeMeta('icon', icon.trim());
    this.iconSheet.set(false);
  }

  protected saveCoverValue(cover: string): void {
    const value = cover.trim();
    this.writeMeta('cover', value);
    if (value && !value.startsWith('#')) void this.vault.ensureUrl(value);
    this.coverSheet.set(false);
  }

  protected pullStart(event: TouchEvent): void {
    this.pulling = false;
    if (event.target instanceof Element && event.target.closest('.stage-screen, app-editor, app-database-view, .db-dialog, .editor-dialog, .command-menu')) return;
    const scroller = event.currentTarget;
    if (!(scroller instanceof HTMLElement) || scroller.scrollTop > 0) return;
    this.pulling = true;
    this.pullOrigin = event.touches[0]?.clientY ?? 0;
  }

  protected pullMove(event: TouchEvent): void {
    if (!this.pulling) return;
    const dy = (event.touches[0]?.clientY ?? 0) - this.pullOrigin;
    if (dy > 0) this.pull.set(Math.min(96, dy));
  }

  protected pullEnd(): void {
    if (this.pull() > 64) void this.vault.reload();
    this.pull.set(0);
    this.pulling = false;
  }

  private async start(): Promise<void> {
    await this.config.hydrate();
    await this.auth.hydrate();
    this.watchRoute();
    await this.bindBack();
    if (!this.vault.ready() && this.config.configured() && this.auth.token()) {
      await this.vault.openServer(localStorage.getItem(storageKeys.LAST_VAULT) || DEFAULT_VAULT);
    }
    this.syncRoute();
  }

  private watchRoute(): void {
    this.subscriptions.push(this.route.paramMap.subscribe(() => this.syncRoute()));
    this.subscriptions.push(this.route.queryParamMap.subscribe(() => this.syncRoute()));
  }

  private syncRoute(): void {
    if (!this.vault.ready()) {
      this.screen.set('setup');
      return;
    }
    const file = this.route.snapshot.paramMap.get('file') ?? '';
    const view = this.route.snapshot.queryParamMap.get('view');
    if (view !== this.screen()) this.mapPreview.set(null);
    this.focusHeading.set(this.route.snapshot.queryParamMap.get('heading') ?? undefined);
    this.path.set(file);
    if (view === 'search' || view === 'settings' || view === 'graph') this.screen.set(view);
    else if (view === 'mind') this.screen.set('mind');
    else if (file) this.screen.set('page');
    else this.screen.set('home');
    this.editing.set(this.route.snapshot.queryParamMap.get('edit') === '1');
  }

  private remember(path: string): void {
    const next = [path, ...this.recents().filter((item) => item !== path)].slice(0, 12);
    this.recents.set(next);
    localStorage.setItem(`mindspace-recent:${this.vault.name()}`, JSON.stringify(next));
  }

  private writeMeta(key: 'icon' | 'cover', value: string): void {
    const path = this.path();
    if (!isMarkdownPath(path)) return;
    const text = this.vault.text(path);
    const data = parseFrontmatter(text).data;
    if (value) data[key] = value;
    else delete data[key];
    void this.vault.writeText(path, applyFrontmatter(text, data), 'mobile-meta');
  }

  private async bindBack(): Promise<void> {
    if (!isNativeApp()) return;
    const { App } = await import('@capacitor/app');
    this.backHandle = await App.addListener('backButton', ({ canGoBack }) => {
      if (this.closeTransient()) return;
      if (canGoBack) window.history.back();
      else void App.exitApp();
    });
  }

  private closeTransient(exitEditing = true): boolean {
    if (this.mapPreview()) {
      this.mapPreview.set(null);
      return true;
    }
    if (!document.dispatchEvent(new Event('mindspace-close-database', {cancelable: true}))) return true;
    if (this.database()?.closeTransient()) return true;
    if (this.editor()?.closeTransient()) return true;
    if (this.newSheet() || this.nodeMenu() || this.renameTarget() || this.moveTarget() || this.subpageOf() || this.deleteTarget() || this.vaultSheet() || this.pageMenu() || this.iconSheet() || this.coverSheet()) {
        this.newSheet.set(false);
      this.nodeMenu.set(null);
      this.renameTarget.set(null);
      this.moveTarget.set(null);
      this.subpageOf.set(null);
      this.deleteTarget.set(null);
      this.vaultSheet.set(false);
      this.pageMenu.set(false);
      this.iconSheet.set(false);
      this.coverSheet.set(false);
      return true;
    }
    if (this.drawer()) {
      this.drawer.set(false);
      return true;
    }
    if (exitEditing && this.editing()) {
      void this.setFileMode('read');
      return true;
    }
    return false;
  }

  private clearPress(): void {
    if (this.pressTimer) clearTimeout(this.pressTimer);
    this.pressTimer = null;
  }
}

function readList(key: string): string[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(key) ?? '[]') as unknown;
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : [];
  } catch {
    return [];
  }
}

function textOf(value: unknown): string {
  return typeof value === 'string' ? value : '';
}
