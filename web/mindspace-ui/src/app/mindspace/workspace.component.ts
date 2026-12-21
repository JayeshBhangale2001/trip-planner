import {AppCompositionService} from './app-composition.service';
import { FitnessPalService } from '../fitness/fitness-pal.service';
import {DiaryAppService} from './diary-app.service';
import { ComponentLibraryService } from './component-library.service';
import { ConnectedDocumentComponent } from './connected-document.component';
import { isDocumentPath, newDocument, serializeDocument } from './lib/connected-document';
import { FileModeComponent, editableFile, type FileMode } from './file-mode.component';
import { FileViewComponent } from './file-view.component';
import { RemindersComponent } from './reminders.component';
import { AutomationsComponent } from './automations.component';
import { currentApiBase } from './lib/server-config';
import { AccountSignInComponent } from './account-sign-in.component';
import { combineLatest } from 'rxjs';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { folderEntries, resolveVaultLink, type FolderEntry } from './lib/note-navigation';
import { displayPageName } from './lib/presentation';
import { PageAppearanceComponent } from './page-appearance.component';
import { PageStyleComponent, StyleEditorComponent } from './style-editor.component';
import { DatabaseViewComponent } from './database-view.component';
import { isDatabasePath, newDatabase, serializeDatabase } from './lib/database';
import { ImageViewComponent } from './image-view.component';
import { Component, HostListener, computed, effect, inject, signal, untracked, viewChildren } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { DomSanitizer, type SafeHtml } from '@angular/platform-browser';
import { CanvasViewComponent } from './canvas-view.component';
import { EditorComponent } from './editor.component';
import { ExplorerComponent } from './explorer.component';
import { GraphViewComponent, type GraphOpenRequest } from './graph-view.component';
import { IconComponent } from './icon.component';
import { MindMapBridge } from './mind-map.bridge';
import { MindMapComponent } from './mind-map.component';
import { canvasPlainText, parseCanvas } from './lib/canvas';
import { lineOfHeading, type MindActivation } from './lib/mindmap';
import { countNote, extractHeadings, extractTags, renderMarkdown } from './lib/markdown';
import { basename, ensureNotePath, isCanvasPath, isImagePath, isMarkdownPath, stem } from './lib/paths';
import { searchDocuments } from './lib/search';
import { parseWikiLinks, resolveLinkTarget } from './lib/wikilinks';
import { PaletteComponent, type PaletteCommand } from './palette.component';
import { ProfileMenuComponent } from './profile-menu.component';
import { PropertiesComponent } from './properties.component';
import { RecordHeaderComponent } from './record-header.component';
import { ReadingComponent } from './reading.component';
import { AuthService } from './auth.service';
import { migrateBrowserStorage, storageKeys } from './lib/storage';
import { APP_VIEW_FULL, APP_VIEW_QUERY, buildVaultRoute, isFullscreenAppQuery, normalizeOpenRequest } from './lib/shell-contracts';
import {
  createToastQueue, dismissVisibleToast, enqueueToast, pauseToastTimer, resumeToastTimer,
  startToastTimer, toastBudgetMs, toastTimerRemaining, type ToastQueueState, type ToastTimer,
} from './lib/toast-queue';
import { VaultService } from './vault.service';
import { VaultSwitcherComponent } from './vault-switcher.component';
import { listShellApps, type ShellApp } from './lib/shell-apps';
import { FitnessPalComponent } from '../fitness/fitness-pal.component';
import { DiaryAppComponent } from './diary-app.component';
import { AppCompositionComponent } from './app-composition.component';
import { appPageSource, resolveAppPageForPath } from './lib/app-pages';
import { VaultApi } from './vault-api';
import { RemindersService } from './reminders.service';
import { InboxService } from './inbox.service';
import { findMentions, unseen, type InboxMention, type InboxNotice } from './lib/inbox';
import { PlatformService } from './platform.service';
import { readThemeChoice, resolveTheme, storeThemeChoice, type ThemeChoice } from './lib/theme';

type EditorMode = 'live' | 'read' | 'source';

interface FileTab {
  id: string;
  kind: 'file';
  path: string;
  mode: EditorMode;
  heading?: string;
  /** Editor and mind map side by side. */
  mind?: boolean;
}

interface GraphTab {
  id: string;
  kind: 'graph';
  scope: 'vault' | 'local';
  focusPath?: string | null;
}

interface MindTab {
  id: string;
  kind: 'mind';
  path: string;
}

type WorkspaceTab = FileTab | GraphTab | MindTab;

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

interface ToastNote {
  id: number;
  text: string;
  hint: boolean;
  key?: string;
  persistent?: boolean;
}

@Component({
  selector: 'app-workspace',
  imports: [FitnessPalComponent, DiaryAppComponent, AppCompositionComponent, ConnectedDocumentComponent, FileModeComponent, FileViewComponent, RemindersComponent, AutomationsComponent, AccountSignInComponent, ProfileMenuComponent, PageAppearanceComponent, PageStyleComponent, StyleEditorComponent, DatabaseViewComponent, ImageViewComponent, ExplorerComponent, EditorComponent, ReadingComponent, PropertiesComponent, RecordHeaderComponent, CanvasViewComponent, GraphViewComponent, PaletteComponent, IconComponent, MindMapComponent, VaultSwitcherComponent],
  // Slice 3 shell-chrome rules only (global SCSS is integrator-owned).
  // Toasts anchor bottom-right so they never cover the sidebar foot (S-02);
  // the global .toast-stack anchors at left:64px over the sidebar.
  styles: [`
    .toast-stack { right: 16px; left: auto; justify-items: end; }
    .settings-panel .side-head { display: flex; align-items: center; justify-content: space-between; }
    .settings-close { width: 36px; height: 36px; flex: none; }
  `],
  template: `
    @if (!vault.ready()) {
      <section class="welcome mindspace-sign-in">
        <app-account-sign-in [endpoint]="accountEndpoint" [connectAccount]="openAccountVault" [connectToken]="connectServer">
          <div class="sign-in-local-actions">
            <button type="button" class="sign-in-local-action" data-testid="open-demo" (click)="vault.openDemo()" [disabled]="vault.loading()">Try the Welcome vault</button>
            @if (vault.supportsDirectoryPicker) {
              <button type="button" class="sign-in-local-action" (click)="vault.openDirectory()">Open folder</button>
            }
            <label class="sign-in-local-action">Open zip<input type="file" accept=".zip,application/zip" hidden (change)="onZip($event)" /></label>
          </div>
          @if (vault.loading()) { <p class="quiet" role="status">Opening vault…</p> }
          @if (vault.recents().length) {
            <section class="sign-in-recent">
              <h2>Recent folders</h2>
              @for (recent of vault.recents(); track recent.id) {
                <div class="recent-row">
                  <button type="button" (click)="vault.reopen(recent)">{{ recent.name }}</button>
                  <button type="button" class="quiet" (click)="vault.forget(recent)">Remove</button>
                </div>
              }
            </section>
          }
        </app-account-sign-in>
      </section>
    } @else {
      <div class="workspace" [class.is-zen]="zen()">
        @if (leftOpen() && !zen()) {
          <aside id="workspace-sidebar" class="sidebar notion-sidebar" [style.width.px]="leftWidth()" aria-label="Pages sidebar">
            <header class="side-head">
              @if (vault.kind() === 'server') {
                <app-vault-switcher [manageTick]="shareTick()" [menuTick]="vaultMenuTick()" />
              } @else {
                <div class="vault-current local-vault">
                  <span class="vault-mark" aria-hidden="true">M</span>
                  <span class="vault-label"><strong>Mindspace</strong><small>{{ vault.name() }}</small></span>
                </div>
              }
            </header>
            <nav class="notion-nav" data-testid="workspace-nav" aria-label="Workspace">
              <button type="button" (click)="palette.set('search')"><app-icon name="search" /><span>Search</span></button>
              <button type="button" [class.active]="board() === 'home'" (click)="showBoard('home')"><app-icon name="home" /><span>Home</span></button>
              <button type="button" [class.active]="board() === 'inbox'" (click)="showBoard('inbox')"><app-icon name="mail" /><span>Inbox</span>@if (inboxCount()) { <span class="nav-badge">{{ inboxCount() }}</span> }</button>
            </nav>
            <div class="sidebar-scroll">
              <section class="nav-section" aria-label="Favorites">
                <h2>Favorites</h2>
                @for (path of bookmarks(); track path) {
                  <button type="button" class="nav-row" [class.active]="path === activePath()" (click)="openFile(path)"><app-icon name="file-text" /><span>{{ stem(path) }}</span></button>
                } @empty {
                  <p class="quiet">No favorites yet. Star a page to pin it.</p>
                }
              </section>
              <app-explorer [active]="activePath() ?? ''" [revealPath]="revealPath()" [revealTick]="revealTick()" (opened)="openFile($event)" (openWhere)="openWhere($event)" (favorite)="toggleBookmarkPath($event)" />
              <section class="nav-section" aria-label="Apps">
                <h2>Apps</h2>
                @for (app of installedApps(); track app.id) {
                  <button type="button" class="nav-row" (click)="openInstalled(app)"><span class="app-emoji" aria-hidden="true">{{ app.emoji }}</span><span>{{ app.title }}</span></button>
                } @empty {
                  <p class="quiet">No apps installed. Create one from the command palette.</p>
                }
              </section>
            </div>
            <div class="sidebar-foot">
              <button type="button" data-testid="open-settings" (click)="openSettings($event)"><app-icon name="settings" /><span>Settings</span></button>
              <button type="button" [class.active]="board() === 'trash'" (click)="showBoard('trash')"><app-icon name="trash" /><span>Trash</span></button>
            </div>
          </aside>
          <div class="splitter" title="Resize sidebar" role="separator" tabindex="0" aria-orientation="vertical" aria-label="Sidebar width" aria-valuemin="220" aria-valuemax="400" [attr.aria-valuenow]="leftWidth()" (keydown)="resizeSidebarKey($event)" (pointerdown)="startResize('left', $event)"></div>
        }
        <section class="stage">
          @if (!leftOpen() && !zen()) { <nav class="sidebar-rail" aria-label="Collapsed workspace navigation"><button type="button" aria-label="Show pages sidebar" (click)="toggleSidebar()"><app-icon name="menu" /></button><button type="button" aria-label="Search vault" (click)="palette.set('search')"><app-icon name="search" /></button><button type="button" aria-label="Favorites" (click)="showBoard('home')"><app-icon name="star" /></button></nav> }
          @if (board(); as currentBoard) {
            <header class="notion-top">
              <button type="button" class="sidebar-toggle" aria-label="Toggle pages sidebar" aria-controls="workspace-sidebar" [attr.aria-expanded]="leftOpen()" title="Toggle sidebar (Ctrl+Shift+B)" (click)="toggleSidebar()"><app-icon name="menu" /></button>
              <strong class="board-title">{{ currentBoard === 'home' ? 'Home' : currentBoard === 'inbox' ? 'Inbox' : 'Trash' }}</strong>
              <nav class="tabbar board-tabbar" role="tablist" aria-label="Open pages" data-testid="board-tabbar" style="flex:1;min-width:0">
                @for (pane of panes(); track pane.id) {
                  @for (tab of pane.tabs; track tab.id) {
                    <button type="button" class="tab" role="tab" [class.active]="tab.id === pane.activeId" [class.dirty]="tab.kind === 'file' && vault.dirty(tab.path)" (click)="activateTab(pane.id, tab.id)" [title]="tab.kind === 'file' ? tab.path : tabTitle(tab)">
                      <span>{{ tabTitle(tab) }}</span>
                      <span class="tab-close"><span class="dirty-dot"></span><span class="tab-x" (click)="closeTab(pane.id, tab.id, $event)" aria-label="Close">×</span></span>
                    </button>
                  }
                }
                <span class="tab-spacer"></span>
              </nav>
            </header>
            <div class="notion-board" [attr.data-board]="currentBoard">
              @if (currentBoard === 'home') {
                <section aria-label="Recent">
                  <h2>Recent</h2>
                  @for (path of recentFiles(); track path) {
                    <button type="button" class="link-row" (click)="openFile(path)"><span>{{ pageDisplayName(path) }}</span><small>{{ path }}</small></button>
                  } @empty { <p class="quiet">Pages you open will show up here.</p> }
                </section>
                <section aria-label="Favorite pages">
                  <h2>Favorites</h2>
                  @for (path of bookmarks(); track path) {
                    <button type="button" class="link-row" (click)="openFile(path)"><span>{{ pageDisplayName(path) }}</span></button>
                  } @empty { <p class="quiet">Star a page to keep it here.</p> }
                </section>
              } @else if (currentBoard === 'inbox') {
                <section aria-label="Inbox">
                  <p class="quiet">Reminders, mentions, and app notices.</p>
                  @for (item of reminders.due(); track item.reminder.id) {
                    <button type="button" class="link-row" (click)="reminders.open(item)"><span>{{ item.reminder.title }}</span><small>Due</small></button>
                  }
                  @for (mention of inboxSnapshot()?.mentions ?? unseenMentions(); track mention.id) {
                    <button type="button" class="link-row" data-testid="inbox-mention" (click)="openFile(mention.sourcePath, mention.heading)"><span>{{ stem(mention.targetPath) }} mentioned</span><small>{{ mention.sourcePath }} → {{ mention.targetPath }}</small></button>
                  }
                  @for (notice of inboxSnapshot()?.notices ?? inbox.unseenNotices(); track notice.id) {
                    <div class="link-row" data-testid="inbox-notice"><span>{{ notice.text }}</span><small>App notice</small></div>
                  }
                  @if (!reminders.due().length && !(inboxSnapshot()?.mentions ?? unseenMentions()).length && !(inboxSnapshot()?.notices ?? inbox.unseenNotices()).length) { <p>Inbox is clear.</p> }
                </section>
              } @else {
                <section aria-label="Trash">
                  @if (vault.kind() !== 'server') {
                    <p class="quiet">Trash is kept for server vaults. This vault stays in the browser.</p>
                  } @else if (trashError()) {
                    <p role="alert">{{ trashError() }}</p>
                  } @else {
                    @for (item of trashed(); track item.path) {
                      <div class="link-row"><span>{{ item.originalPath }}</span><button type="button" (click)="restoreTrashed(item)">Restore</button></div>
                    } @empty { <p class="quiet">Trash is empty.</p> }
                  }
                </section>
              }
            </div>
          }
          <div class="panes" [class.is-hidden]="!!board()">
            @for (pane of panes(); track pane.id; let last = $last) {
              <div class="pane" [class.active]="pane.id === activePaneId()" (pointerdown)="activePaneId.set(pane.id)">
                <div class="pane-toolbar">
                  <button type="button" class="sidebar-toggle" aria-label="Toggle pages sidebar" aria-controls="workspace-sidebar" [attr.aria-expanded]="leftOpen()" title="Toggle sidebar (Ctrl+Shift+B)" (click)="toggleSidebar()"><app-icon name="menu" /></button>
                  <div class="tabbar" role="tablist" [class.single-tab]="pane.tabs.length < 2">
                    @for (tab of pane.tabs; track tab.id) {
                      <button type="button" class="tab" role="tab" [class.active]="tab.id === pane.activeId" [class.dirty]="tab.kind === 'file' && vault.dirty(tab.path)" (click)="activateTab(pane.id, tab.id)" [title]="tab.kind === 'file' ? tab.path : tabTitle(tab)">
                        <span>{{ tabTitle(tab) }}</span>
                        <span class="tab-close">
                          <span class="dirty-dot"></span>
                          <span class="tab-x" (click)="closeTab(pane.id, tab.id, $event)" aria-label="Close">×</span>
                        </span>
                      </button>
                    }
                    <span class="tab-spacer"></span>
                    @if (zen()) {
                      <button type="button" class="icon-btn" title="Leave focus mode" (click)="zen.set(false)"><app-icon name="minimize" /></button>
                    }
                    <button type="button" class="icon-btn" title="Split right (Ctrl+\\)" (click)="split()" [disabled]="panes().length > 1"><app-icon name="split" /></button>
                  </div>
                  @if (last && vault.kind() === 'server') {
                    <app-reminders /><app-automations /><app-profile-menu (beforeNavigation)="saveAll()" (signedOut)="closeVault()" />
                  }
                </div>
                @if (fileTab(pane); as file) {
                      <header class="note-head">
                        <nav class="crumbs" data-breadcrumb-nav [attr.aria-label]="'Path ' + file.path">
                          <button type="button" [attr.aria-label]="'Browse workspace ' + vault.displayName()" [attr.aria-expanded]="breadcrumb()?.pane === pane.id && breadcrumb()?.folder === ''" (click)="openBreadcrumb(pane.id,'',$event)">{{ vault.displayName() }}</button><span aria-hidden="true">/</span>
                          @for (crumb of crumbs(file.path); track crumb.path; let last = $last) {
                            @if (!last) { <button type="button" [attr.aria-label]="'Browse folder ' + crumb.path" [attr.aria-expanded]="breadcrumb()?.pane === pane.id && breadcrumb()?.folder === crumb.path" (click)="openBreadcrumb(pane.id,crumb.path,$event)">{{ crumb.name }}</button><span aria-hidden="true">/</span> }
                            @else { <strong aria-current="page" [title]="file.path">{{ pageDisplayName(file.path) }}</strong> }
                          }
                          @if (breadcrumb()?.pane === pane.id) {
                            <div class="breadcrumb-menu" role="menu" [attr.aria-label]="'Browse ' + (breadcrumb()?.folder || vault.displayName())" (keydown)="breadcrumbKeys($event)">
                              <header>@if(breadcrumb()?.folder) { <button type="button" aria-label="Parent folder" (click)="breadcrumbParent()"><app-icon name="chevron-right" /></button> }<span>{{ breadcrumb()?.folder || vault.displayName() }}</span><button type="button" aria-label="Close folder browser" (click)="closeBreadcrumb(true)"><app-icon name="x" /></button></header>
                              @for (entry of breadcrumbEntries();track entry.path) {
                                <button type="button" role="menuitem" data-folder-entry [title]="entry.path" (click)="chooseBreadcrumb(entry)"><app-icon [name]="entry.kind === 'folder' ? 'folder' : isDatabasePath(entry.path) ? 'database' : isImagePath(entry.path) ? 'image' : 'file-text'" /><span>{{ entry.kind === 'folder' ? entry.name : displayPageName(entry.name) }}</span>@if(entry.kind === 'folder') {<app-icon name="chevron-right" />}</button>
                              } @empty { <p>This folder is empty.</p> }
                            </div>
                          }
                        </nav>
                        <app-reminders [path]="file.path" /><app-automations [path]="file.path" />
                        @if (appPageFor(file.path)) { <span class="app-pill">App</span>
                          @if (!appFullscreen()) {
                            <button type="button" class="icon-btn" data-testid="app-expand" title="Open app full screen" aria-label="Open app full screen" (click)="enterAppFullscreen()"><app-icon name="maximize" /></button>
                          }
                        }
                        @if (!appPageFor(file.path)) { <app-file-mode [path]="file.path" [mode]="file.mode" [writable]="vault.writable()" (change)="setMode(pane.id, file.id, $event)" /> }
                        <button type="button" class="icon-btn" title="Favorite" [class.active]="bookmarks().includes(file.path)" [attr.aria-pressed]="bookmarks().includes(file.path)" (click)="toggleBookmarkPath(file.path)"><app-icon name="star" /></button>
                        @if (vault.kind() === 'server') {
                          <button type="button" class="icon-btn" title="Share" (click)="shareTick.update((n) => n + 1)"><app-icon name="arrow-up-right" /></button>
                        }
                        <div class="note-actions">
                          <button type="button" class="icon-btn" data-testid="mind-map-toggle" title="Mind map beside the note" [class.active]="file.mind" (click)="toggleMind(pane.id, file.id)"><app-icon name="waypoints" /></button>
                          <button type="button" class="icon-btn" aria-label="Page actions" title="Page actions" [attr.aria-expanded]="pageMenu() === pane.id" (click)="pageMenu.set(pageMenu() === pane.id ? '' : pane.id)"><app-icon name="more" /></button>
                          @if (pageMenu() === pane.id) {
                            <div class="page-menu" role="menu">
                              <button type="button" role="menuitem" (click)="rightOpen.set(true); pageMenu.set('')">Page details</button>
                              @if (pane.id === activePaneId()) {
                                <button type="button" role="menuitem" (click)="rightOpen.set(true); rightTab.set('backlinks'); pageMenu.set('')">Backlinks</button>
                                <button type="button" role="menuitem" (click)="rightOpen.set(true); rightTab.set('outgoing'); pageMenu.set('')">Outgoing links</button>
                                <button type="button" role="menuitem" (click)="rightOpen.set(true); rightTab.set('outline'); pageMenu.set('')">Outline</button>
                                <button type="button" role="menuitem" (click)="rightOpen.set(true); rightTab.set('tags'); pageMenu.set('')">Tags</button>
                                <button type="button" role="menuitem" (click)="openLocalGraph(); pageMenu.set('')">Local graph</button>
                                <button type="button" role="menuitem" (click)="setProperties('sidebar'); pageMenu.set('')">Properties</button>
                              }
                              <button type="button" role="menuitem" (click)="duplicatePage(file.path)">Duplicate page</button>
                              <button type="button" role="menuitem" (click)="copyPageLink(file.path)">Copy link</button>
                              <button type="button" role="menuitem" data-testid="ribbon-mind-map" (click)="openMind(file.path); pageMenu.set('')">Mind map</button>
                              <button type="button" role="menuitem" (click)="zen.set(true); pageMenu.set('')">Focus mode</button>
                              <button type="button" role="menuitem" (click)="toggleToolbar(); pageMenu.set('')">Formatting toolbar</button>
                              @if (appPageFor(file.path)) {
                                <a role="menuitem" data-testid="app-open-new-tab" [href]="appTabUrl()" target="_blank" rel="noopener noreferrer">Open app in new tab</a>
                                @if (!appFullscreen()) {
                                  <button type="button" role="menuitem" (click)="enterAppFullscreen(); pageMenu.set('')">Open app full screen</button>
                                }
                              }
                            </div>
                          }
                        </div>
                      </header>
                  @if (isDocumentPath(file.path)) {
                    <div class="pane-body" style="overflow:auto"><app-connected-document [path]="file.path" [readonly]="file.mode === 'read'" (openLink)="openFile($event.target)" /></div>
                  } @else if (isDatabasePath(file.path)) {
                    <div class="pane-body" style="overflow:auto"><app-database-view [path]="file.path" [readonly]="file.mode === 'read'" (openLink)="openDatabaseLink($event)" /></div>
                  } @else if (isCanvasPath(file.path)) {
                    <div class="pane-body">
                      <app-canvas-view [path]="file.path" [readonly]="file.mode === 'read'" (openLink)="openTarget($event)" />
                    </div>
                  } @else if (appPageFor(file.path) && showAppHost(file)) {
                    <div class="pane-body app-page-host" [class.app-fullscreen]="appFullscreen()" data-testid="app-page-host">
                      @if (appFullscreen()) {
                        <header class="app-fullscreen-bar" data-testid="app-fullscreen-bar">
                          <span class="app-fullscreen-title">{{ appPageFor(file.path)?.title ?? displayPageName(stem(file.path)) }}</span>
                          <span class="app-fullscreen-spacer"></span>
                          <details class="app-actions-menu">
                            <summary aria-label="App actions" title="App actions"><app-icon name="more" /></summary>
                            <div class="app-actions-pop" role="menu">
                              <a data-testid="app-open-new-tab" [href]="appTabUrl()" target="_blank" rel="noopener noreferrer">Open in new tab</a>
                              <button type="button" (click)="exitAppFullscreen()">Exit full screen</button>
                            </div>
                          </details>
                          <button type="button" class="icon-btn" data-testid="app-exit" aria-label="Exit app" title="Exit app" (click)="exitAppFullscreen()"><app-icon name="x" /></button>
                        </header>
                      }
                      @switch (appPageFor(file.path)?.kind) {
                        @case ('fitness-pal') { <app-fitness-pal /> }
                        @case ('diary') { <app-diary-app /> }
                        @default { <app-composition [appPath]="appPageFor(file.path)?.compositionPath ?? ''" /> }
                      }
                    </div>
                  } @else {
                    <div class="note-scroll" [class.with-mind]="!!file.mind && isMarkdownPath(file.path)">

                      @if (isMarkdownPath(file.path)) {
                        <app-page-style [path]="file.path">
                          <app-page-appearance [readonly]="file.mode === 'read'" [path]="file.path" />
                        </app-page-style>
                      }
                      @if (editorToolbar() && isMarkdownPath(file.path) && file.mode !== 'read') {
                        <div class="editor-toolbar">
                          <button type="button" class="icon-btn" title="Bold (Ctrl+B)" (click)="format('bold')"><app-icon name="bold" /></button>
                          <button type="button" class="icon-btn" title="Italic (Ctrl+I)" (click)="format('italic')"><app-icon name="italic" /></button>
                          <button type="button" class="icon-btn" title="Wikilink (Ctrl+K)" (click)="format('link')"><app-icon name="link" /></button>
                          <button type="button" class="icon-btn" title="Heading" (click)="format('h2')"><app-icon name="heading" /></button>
                          <button type="button" class="icon-btn" title="Bullet list" (click)="format('list')"><app-icon name="list" /></button>
                          <button type="button" class="icon-btn" title="Task" (click)="format('task')"><app-icon name="task" /></button>
                          <button type="button" class="icon-btn" title="Quote" (click)="format('quote')"><app-icon name="quote" /></button>
                          <button type="button" class="icon-btn" title="Code" (click)="format('code')"><app-icon name="code" /></button>
                        </div>
                      }
                      @if (propertiesMode() === 'inline' && isMarkdownPath(file.path)) {
                        <app-properties [readonly]="file.mode === 'read'" [path]="file.path" />
                      }
                      @if (isMarkdownPath(file.path)) {
                        <app-record-header [readonly]="file.mode === 'read'" [path]="file.path" />
                      }
                      <div class="note-split">
                        <div class="note-editor">
                          @if (isImagePath(file.path)) {
                            <app-image-view [path]="file.path" />
                          } @else if (!isMarkdownPath(file.path)) {
                            <app-file-view [path]="file.path" [readonly]="file.mode === 'read'" (openLink)="openTarget($event)" />
                          } @else if (file.mode === 'read') {
                            <app-page-style [path]="file.path">
                              <app-reading [readonly]="true" [path]="file.path" [heading]="file.heading" (openLink)="openTarget($event)" />
                            </app-page-style>
                          } @else {
                            <app-editor [showModeBar]="false" [path]="file.path" [heading]="file.heading" [mode]="file.mode === 'source' ? 'source' : 'live'" (openLink)="openTarget($event)" />
                          }
                        </div>
                        @if (file.mind && isMarkdownPath(file.path)) {
                          <app-mind-map [path]="file.path" [jumpToSource]="true" (activate)="onMindActivate($event)" />
                        }
                      </div>
                    </div>
                  }
                } @else if (graphTab(pane); as graph) {
                  <div class="pane-body">
                    <app-graph-view [scope]="graph.scope" [focusPath]="graph.focusPath ?? null" (openPath)="openGraphNote(pane.id, $event)" />
                  </div>
                } @else if (mindTab(pane); as mind) {
                  <div class="pane-body">
                    <app-mind-map [path]="mind.path" [jumpToSource]="true" (activate)="onMindActivate($event, true)" />
                  </div>
                } @else {
                  <div class="pane-empty home-empty">
                    <p class="kicker">Mindspace</p>
                    <h2>No note open</h2>
                    <p>Open a file from the explorer, or press <kbd>Ctrl</kbd> <kbd>O</kbd>.</p>
                    @if (recentFiles().length) {
                      <h3>Recent</h3>
                      @for (path of recentFiles(); track path) {
                        <button type="button" class="link-row" (click)="openFile(path)"><span>{{ path }}</span></button>
                      }
                    }
                  </div>
                }
              </div>
            }
          </div>
          <footer class="statusbar">
            <span data-testid="save-state">{{ saveLabel() }}</span>
            <span>{{ vault.filePaths().length }} files</span>
            <span class="status-spacer"></span>
            @if (stats(); as note) {
              <span>{{ note.words }} words</span>
            }
            <button type="button" class="quiet" (click)="toggleReading()">{{ modeLabel() }}</button>
          </footer>
        </section>
        @if (rightOpen() && !zen() && !board()) {
          <div class="splitter right-panel-divider" title="Resize panel" role="separator" tabindex="0" aria-orientation="vertical" aria-label="Panel width" aria-valuemin="180" aria-valuemax="560" [attr.aria-valuenow]="rightWidth()" (keydown)="resizeRightKey($event)" (pointerdown)="startResize('right', $event)"></div>
          <aside class="meta" [class.meta-graph]="rightTab() === 'graph'" [style.width.px]="rightWidth()">
            <div class="side-tabs">
              <button type="button" title="Backlinks" [class.active]="rightTab() === 'backlinks'" (click)="rightTab.set('backlinks')"><app-icon name="link" /></button>
              <button type="button" title="Outgoing links" [class.active]="rightTab() === 'outgoing'" (click)="rightTab.set('outgoing')"><app-icon name="list" /></button>
              <button type="button" title="Outline" [class.active]="rightTab() === 'outline'" (click)="rightTab.set('outline')"><app-icon name="list-tree" /></button>
              <button type="button" title="Tags" [class.active]="rightTab() === 'tags'" (click)="rightTab.set('tags')"><app-icon name="hash" /></button>
              <button type="button" title="Local graph" [class.active]="rightTab() === 'graph'" (click)="openLocalGraph()"><app-icon name="network" /></button>
              <button type="button" title="Properties" [class.active]="propertiesMode() === 'sidebar' && rightTab() === 'properties'" (click)="setProperties('sidebar')"><app-icon name="info" /></button>
              <span class="tab-spacer"></span>
              <button type="button" class="panel-close-btn" aria-label="Close right panel" title="Close right panel (Esc)" (click)="rightOpen.set(false)"><app-icon name="chevron-right" /></button>
            </div>
            @if (propertiesMode() === 'sidebar' && rightTab() === 'properties') {
              <section class="side-properties">
                @if (activePath() && isMarkdownPath(activePath()!)) {
                  <app-properties [readonly]="activeFileMode() === 'read'" [path]="activePath()!" />
                } @else {
                  <p class="quiet">Open a note to edit its properties.</p>
                }
              </section>
            }
            @if (rightTab() === 'outline') {
            <section>
              <h2>Outline</h2>
              @for (heading of outline(); track heading.id) {
                <button type="button" class="outline-row" [style.padding-left.px]="8 + (heading.level - 1) * 12" (click)="openFile(activePath() ?? '', heading.text)">{{ heading.text }}</button>
              } @empty {
                <p class="quiet">Open a note to see its headings.</p>
              }
            </section>
            }
            @if (rightTab() === 'outgoing') {
            <section>
              <h2>Outgoing links</h2>
              @for (link of outgoing(); track link.path + link.line) {
                <button type="button" class="link-row" (click)="openFile(link.path)"><span>{{ stem(link.path) }}</span><small>{{ link.snippet }}</small></button>
              } @empty { <p class="quiet">No outgoing links.</p> }
            </section>
            }
            @if (rightTab() === 'backlinks') {
            <section>
              <h2>Backlinks</h2>
              @for (link of backlinks(); track link.path + link.line) {
                <button type="button" class="link-row" (click)="openFile(link.path)"><span>{{ stem(link.path) }}</span><small>{{ link.snippet }}</small></button>
              } @empty { <p class="quiet">No notes link here yet.</p> }
            </section>
            }
            @if (rightTab() === 'tags') {
              <section>
                <h2>Tags</h2>
                @for (tag of tags(); track tag.name) {
                  <button type="button" class="tag-row" (click)="openFile(tag.paths[0] ?? '')"><span>#{{ tag.name }}</span><small>{{ tag.paths.length }}</small></button>
                } @empty { <p class="quiet">No tags yet.</p> }
              </section>
            }
            @if (rightTab() === 'graph') {
              <div class="local-graph">
                <app-graph-view scope="local" [focusPath]="localGraphFocus()" (openPath)="openFile($event.path, undefined, $event.newTab)" />
              </div>
            }
          </aside>
        }
      </div>
    }
    @if (palette()) {
      <app-palette [mode]="palette()!" [commands]="commands()" [actions]="quickActions()" [recent]="recentFiles()" (closed)="palette.set(null)" (openPath)="openFile($event)" />
    }
    @if (settingsOpen()) {
      <div class="palette-backdrop" (click)="closeSettings()"></div>
      <div class="palette settings-panel" role="dialog" aria-label="Settings">
        <header class="side-head"><strong>Settings</strong><button type="button" class="icon-btn settings-close" data-testid="settings-close" aria-label="Close settings" title="Close settings (Esc)" (click)="closeSettings()"><app-icon name="x" /></button></header>
        <div class="settings-body">
          <p class="quiet">A server vault stores files for this app. An assistant on /mcp can edit the same vault.</p>
          <label>Theme
            <select [value]="theme()" (change)="theme.set($any($event.target).value)">
              <option value="system">System</option>
              <option value="light">Light</option>
              <option value="dark">Dark</option>
            </select>
          </label>
          <app-style-editor />
          <div class="accent-row">
            @for (color of accents; track color) {
              <button type="button" class="swatch" [style.background]="color" [class.active]="accent() === color" (click)="setAccent(color)" [attr.aria-label]="color"></button>
            }
            <input type="color" aria-label="Custom accent" [value]="accent()" (input)="setAccent($any($event.target).value)" />
          </div>
          <label>Properties
            <select [value]="propertiesMode()" (change)="setProperties($any($event.target).value)">
              <option value="inline">Show inline</option>
              <option value="hidden">Hidden</option>
              <option value="sidebar">In sidebar</option>
            </select>
          </label>
          <label class="check"><input type="checkbox" [checked]="editorToolbar()" (change)="toggleToolbar()" /> Show editor toolbar</label>
          @if (auth.account()) {
            <button type="button" class="btn" (click)="signOutAccount()">Sign out of Mindspace</button>
          } @else {
            <label>Server token<input type="password" [value]="auth.token()" (change)="auth.set($any($event.target).value)" /></label>
          }
          <label>Vault name<input [value]="serverVaultName()" (input)="serverVaultName.set($any($event.target).value)" /></label>
          <button type="button" class="btn" (click)="connectNamed()">Open that server vault</button>
          @if (vault.kind() === 'server') {
            <button type="button" class="btn" (click)="vault.downloadZip()">Export zip</button>
            <label class="btn">Import zip<input type="file" accept=".zip" hidden (change)="importZip($event)" /></label>
          } @else if (vault.ready()) {
            <p class="quiet">This vault stays in the browser until you copy it to a server vault.</p>
            <button type="button" class="btn" (click)="vault.publishToServer(serverVaultName())">Copy this vault to the server</button>
          }
          <button type="button" class="btn" (click)="closeVault()">Close vault</button>
        </div>
      </div>
    }
    @if (mindNotePreview(); as note) {
      <div class="mind-note-overlay" (click)="closeMindNote()">
        <section class="mind-note-dialog" role="dialog" aria-modal="true" aria-label="Note preview" (click)="$event.stopPropagation()">
          <header>
            <strong>{{ stem(note.path) }}</strong>
            <button type="button" class="icon-btn" aria-label="Close note preview" (click)="closeMindNote()"><app-icon name="x" /></button>
          </header>
          <app-reading [path]="note.path" [heading]="note.heading" (openLink)="openTarget($event)" />
        </section>
      </div>
    }
    @if (preview(); as tip) {
      <div class="hover-preview" tabindex="0" aria-label="Link preview" (mouseenter)="cancelPreviewDismissal()" (mouseleave)="schedulePreviewDismissal()"
        (focusin)="cancelPreviewDismissal()" (focusout)="onPreviewFocusOut($event)" [style.left.px]="tip.x" [style.top.px]="tip.y">
        <strong>{{ tip.title }}</strong>
        <div class="markdown-rendered" [innerHTML]="tip.html"></div>
      </div>
    }
    <div class="toast-stack">
      @if (vault.conflict(); as conflict) {
        <div class="toast toast-card">
          <span>This file changed on the server.</span>
          <button type="button" (click)="vault.reloadConflict()">Reload</button>
          <button type="button" (click)="vault.overwriteConflict()">Keep mine</button>
        </div>
      }
      @if (visibleToast(); as toast) {
        <div
          class="toast toast-card app-toast"
          role="status"
          data-testid="app-toast"
          (click)="dismissToast(toast)"
          (mouseenter)="pauseToast()"
          (mouseleave)="resumeToast()"
          (focusin)="pauseToast()"
          (focusout)="resumeToast()"
          (touchstart)="pauseToast()"
          (touchend)="resumeToast()"
        >
          <span class="app-toast-text">{{ toast.text }}</span>
          @if (queuedToastCount()) { <small>{{ queuedToastCount() }} more</small> }
          <button type="button" class="icon-btn app-toast-close" aria-label="Dismiss notification" (click)="dismissToast(toast)"><app-icon name="x" /></button>
        </div>
      }
    </div>
  `
})
export class WorkspaceComponent {
  private readonly composition=inject(AppCompositionService);
  private installNotice(run: Promise<unknown>, label: string): void {
    void run.then(() => this.inbox.recordNotice(`${label} installed.`, 'install')).catch(e=>this.vault.notice.set(e.message));
  }
  protected newExpenseApp(){this.installNotice(this.composition.install('expenses'), 'Expense tracker app');}
  protected newGymApp(){this.installNotice(this.composition.install('gym'), 'Gym app');}
  protected newExploreApp(){this.installNotice(this.composition.install('explore'), 'Explore World app');}
  protected newComposableApp(){this.installNotice(this.composition.install(), 'Personal Hub app');}
  private readonly fitnessPal = inject(FitnessPalService);
  protected fitnessPalInstall(){this.installNotice(this.fitnessPal.install(), 'Fitness Pal app');}
  private readonly diaryApp=inject(DiaryAppService);
  protected diaryAppInstall(){this.installNotice(this.diaryApp.install(), 'Fitness Diary app');}
  protected readonly displayPageName = displayPageName;
  protected readonly vault = inject(VaultService);
  private readonly componentLibrary=inject(ComponentLibraryService);
  protected readonly auth = inject(AuthService);
  private readonly mindBridge = inject(MindMapBridge);
  private readonly sanitizer = inject(DomSanitizer);
  private hoverTimer: ReturnType<typeof setTimeout> | null = null;
  private hoverDismissTimer: ReturnType<typeof setTimeout> | null = null;
  protected readonly mindNotePreview = signal<{ path: string; heading?: string } | null>(null);
  protected readonly preview = signal<{ title: string; html: SafeHtml; x: number; y: number } | null>(null);
  private readonly editors = viewChildren(EditorComponent);
  private readonly canvases = viewChildren(CanvasViewComponent);
  protected readonly panes = signal<Pane[]>([{ id: 'main', tabs: [], activeId: '' }]);
  protected readonly activePaneId = signal('main');
  protected readonly leftOpen = signal(localStorage.getItem('mindspace-sidebar-open') !== '0');
  protected readonly rightOpen = signal(false);
  protected readonly localGraphFocus = signal<string | null>(null);
  protected readonly leftTab = signal<'files' | 'search' | 'bookmarks'>('files');
  protected readonly rightTab = signal<'backlinks' | 'outgoing' | 'outline' | 'tags' | 'graph' | 'properties'>('backlinks');
  protected readonly propertiesMode = signal<'inline' | 'hidden' | 'sidebar'>((localStorage.getItem('mindspace-properties-mode') as 'inline' | 'hidden' | 'sidebar') || 'inline');
  protected readonly editorToolbar = signal(localStorage.getItem('mindspace-editor-toolbar') === '1');
  protected readonly zen = signal(false);
  protected readonly leftWidth = signal(Math.min(400, Math.max(220, readWidth('mindspace-left-width', 240))));
  protected readonly rightWidth = signal(readWidth('mindspace-right-width', 280));
  protected readonly accent = signal(!localStorage.getItem('mindspace-accent') || localStorage.getItem('mindspace-accent') === '#7c6aef' ? '#2383e2' : localStorage.getItem('mindspace-accent')!);
  protected readonly accents = ['#2383e2', '#7c6aef', '#3b82f6', '#0f766e', '#d97706', '#e11d48'];
  protected readonly revealPath = signal('');
  protected readonly revealTick = signal(0);
  protected readonly recentFiles = signal<string[]>([]);
  protected readonly toastQueue = signal<ToastQueueState<ToastNote>>(createToastQueue<ToastNote>());
  protected readonly visibleToast = computed(() => this.toastQueue().visible);
  protected readonly queuedToastCount = computed(() => this.toastQueue().waiting.length);
  /** Full-screen app view (`?appview=full`): the app host fills the window. */
  protected readonly appFullscreen = signal(false);
  /** Current route URL for "Open in new tab" (a method: router.url is not a signal). */
  protected appTabUrl(): string { return this.router.url; }
  private toastSeq = 0;
  private toastTimer: ToastTimer | null = null;
  private toastTimeout: ReturnType<typeof setTimeout> | null = null;
  protected readonly searchQuery = signal('');
  protected readonly settingsOpen = signal(false);
  private settingsTrigger: HTMLElement | null = null;
  protected readonly serverVaultName = signal(localStorage.getItem(storageKeys.LAST_VAULT) || 'Mindspace');
  protected readonly theme = signal<ThemeChoice>(readThemeChoice());
  protected readonly resolvedTheme = computed(() => resolveTheme(this.theme(), this.platform.systemDark()));
  protected readonly bookmarks = signal<string[]>([]);
  protected readonly palette = signal<'switcher' | 'search' | 'commands' | null>(null);
  protected readonly board = signal<'home' | 'inbox' | 'trash' | null>(null);
  protected readonly pageMenu = signal('');
  protected readonly shareTick = signal(0);
  protected readonly vaultMenuTick = signal(0);
  protected readonly trashed = signal<{ path: string; originalPath: string; revision: number; publicId?: string }[]>([]);
  protected readonly trashError = signal('');
  protected readonly reminders = inject(RemindersService);
  protected readonly inbox = inject(InboxService);
  protected readonly platform = inject(PlatformService);
  private readonly trashApi = new VaultApi(this.auth);
  protected readonly isImagePath = isImagePath;
  protected readonly isDocumentPath = isDocumentPath;
  protected readonly isDatabasePath = isDatabasePath;
  protected readonly isMarkdownPath = isMarkdownPath;
  protected readonly isCanvasPath = isCanvasPath;
  protected readonly stem = stem;
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private tabsVault = '';
  private routeRequest = 0;
  private routeOpening: {name:string; task:Promise<void>} | null = null;
  protected readonly breadcrumb = signal<{pane:string;folder:string}|null>(null);
  protected readonly breadcrumbEntries = computed(() => folderEntries(this.vault.filePaths(), this.breadcrumb()?.folder ?? ''));
  private crumbTrigger: HTMLElement | null = null;

  private readonly lastFile = signal<string | null>(null);
  protected readonly activeFileMode = computed(() => this.currentFileTab()?.mode ?? 'read');
  protected readonly activePath = computed(() => this.currentFileTab()?.path ?? this.lastFile());

  protected readonly stats = computed(() => {
    const path = this.activePath();
    if (!path || !isMarkdownPath(path)) return null;
    return countNote(this.vault.text(path));
  });

  protected readonly inboxSnapshot = signal<{ mentions: InboxMention[]; notices: InboxNotice[] } | null>(null);
  protected readonly allMentions = computed(() => findMentions(this.vault.texts(), this.vault.filePaths()));
  protected readonly unseenMentions = computed(() => unseen(this.allMentions(), this.inbox.seenIds()));
  protected readonly inboxCount = computed(() => this.reminders.due().length + this.unseenMentions().length + this.inbox.unseenNotices().length);
  protected readonly installedApps = computed(() => {
    this.vault.texts();
    return listShellApps(this.vault.texts());
  });
  protected readonly quickActions = computed<PaletteCommand[]>(() => [
    { id: 'new-page', title: 'New page', run: () => void this.newNote() },
    ...this.installedApps().map((app) => ({
      id: `open-${app.id}`,
      title: `Open ${app.title}`,
      run: () => this.openInstalled(app)
    })),
    { id: 'switch-vault', title: 'Switch vault', run: () => this.vaultMenuTick.update((n) => n + 1) },
    { id: 'toggle-dark', title: 'Toggle dark mode', run: () => this.theme.set(this.resolvedTheme() === 'dark' ? 'light' : 'dark') }
  ]);

  protected readonly searchHits = computed(() => {
    const docs = [...this.vault.texts().entries()]
      .filter(([path]) => path.endsWith('.md') || path.endsWith('.canvas'))
      .map(([path, text]) => ({ path, text: path.endsWith('.canvas') ? plainCanvas(text) : text }));
    return searchDocuments(docs, this.searchQuery());
  });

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
    { id: 'switcher', title: 'Quick switcher: Open quick switcher', shortcut: 'Ctrl O', run: () => this.palette.set('switcher') },
    { id: 'palette', title: 'Command palette: Open command palette', shortcut: 'Ctrl P', run: () => this.palette.set('commands') },
    { id: 'search', title: 'Search: Search in all files', shortcut: 'Ctrl Shift F', run: () => this.ribbon('search') },
    { id: 'graph', title: 'Graph view: Open graph view', shortcut: 'Ctrl G', run: () => this.openGraph('vault') },
    { id: 'local-graph', title: 'Graph view: Open local graph', run: () => this.openLocalGraph() },
    { id: 'mind', title: 'Mind map: Open mind map of current note', run: () => this.openMind(this.activePath()) },
    { id: 'mind-beside', title: 'Mind map: Show mind map beside the note', run: () => this.toggleActiveMind() },
    { id: 'split', title: 'Split right', shortcut: 'Ctrl \\', run: () => this.split() },
    { id: 'close-split', title: 'Close split', run: () => this.closeSplit() },
    { id: 'close-tab', title: 'Close current tab', shortcut: 'Ctrl W', run: () => this.closeActiveTab() },
    { id: 'reading', title: 'Toggle reading view', shortcut: 'Ctrl E', run: () => this.toggleReading() },
    { id: 'live', title: 'Toggle live preview', run: () => this.setActiveMode('live') },
    { id: 'source', title: 'Toggle source mode', run: () => this.setActiveMode('source') },
    { id: 'files', title: 'File explorer: Show file explorer', run: () => this.ribbon('files') },
    { id: 'backlinks', title: 'Backlinks: Show backlinks', run: () => { this.rightOpen.set(true); this.rightTab.set('backlinks'); } },
    { id: 'outline', title: 'Outline: Show outline', run: () => { this.rightOpen.set(true); this.rightTab.set('outline'); } },
    { id: 'tags', title: 'Tags: Show tags', run: () => { this.rightOpen.set(true); this.rightTab.set('tags'); } },
    { id: 'bookmarks', title: 'Bookmarks: Show bookmarks', run: () => this.ribbon('bookmarks') },
    { id: 'bookmark', title: 'Bookmark: Bookmark current file', run: () => this.toggleBookmark() },
    { id: 'daily', title: "Daily notes: Open today's daily note", run: () => void this.dailyNote() },
    { id: 'template', title: 'Templates: Insert template', run: () => this.insertTemplate() },
    {id:'expense-app',title:'App: Create an expense tracker',run:()=>this.installNotice(this.composition.install('expenses'), 'Expense tracker app')},
    {id:'gym-app',title:'App: Create a gym app from shared components',run:()=>this.installNotice(this.composition.install('gym'), 'Gym app')},
    {id:'explore-app',title:'App: Create an Explore World app',run:()=>this.installNotice(this.composition.install('explore'), 'Explore World app')},
    {id:'composable-app',title:'App: Create a composable personal hub',run:()=>this.installNotice(this.composition.install(), 'Personal Hub app')},
    { id: 'fitness-pal-app', title: 'App: Create Fitness Pal app', run: () => this.installNotice(this.fitnessPal.install(), 'Fitness Pal app') },
    { id: 'fitness-app', title: 'App: Create a fitness diary (Today and Diary)', run: () => this.installNotice(this.diaryApp.install(), 'Fitness Diary app') },
    { id: 'connected-document', title: 'Page: Create a connected React document', run: () => void this.newConnectedDocument() },
    {id:'react-component',title:'React: Create a reusable component',run:()=>void this.newReactComponent()},
    { id: 'database', title: 'Database: Create a database', run: () => void this.newDatabase() },
    { id: 'drawing', title: 'Drawing: Create Excalidraw drawing', run: () => void this.newDrawing() },
    { id: 'canvas', title: 'Canvas: Create new canvas', run: () => void this.newCanvas() },
    { id: 'save', title: 'Save current file', shortcut: 'Ctrl S', run: () => this.saveAll() },
    { id: 'note', title: 'Create new note', shortcut: 'Ctrl N', run: () => void this.newNote() },
    { id: 'settings', title: 'Settings: Open settings', run: () => this.openSettings() },
    { id: 'focus', title: 'Focus mode: Toggle focus mode', run: () => this.zen.update((on) => !on) },
    { id: 'toolbar', title: 'Editor: Toggle formatting toolbar', run: () => this.toggleToolbar() },
    { id: 'properties', title: 'Properties: Show properties in the sidebar', run: () => this.setProperties('sidebar') },
    { id: 'reveal', title: 'File explorer: Reveal current file', run: () => this.reveal(this.activePath() ?? '') }
  ]);

  protected readonly accountEndpoint = currentApiBase();

  constructor() {
    migrateBrowserStorage(sessionStorage);
    void this.auth.hydrate().then(() => {
      if (!this.auth.account() || !this.auth.token()) return;
      const params = this.route.snapshot.paramMap;
      void this.followRoute(params.get('vault'), params.get('file') ?? '', this.route.snapshot.queryParamMap.get('heading') ?? undefined);
    });
    combineLatest([this.route.paramMap, this.route.queryParamMap]).pipe(takeUntilDestroyed()).subscribe(([params,query]) => {
      this.appFullscreen.set(isFullscreenAppQuery((n) => query.get(n)));
      void this.followRoute(params.get('vault'), params.get('file') ?? '', query.get('heading') ?? undefined);
    });
    effect(() => {
      const choice = this.theme();
      const resolved = resolveTheme(choice, this.platform.systemDark());
      document.documentElement.dataset['theme'] = resolved;
      document.documentElement.style.colorScheme = resolved;
      storeThemeChoice(choice);
      void this.platform.setStatusBarTheme(resolved);
    });
    effect(() => {
      const accent = this.accent();
      document.documentElement.style.setProperty('--accent', accent);
      localStorage.setItem('mindspace-accent', accent);
    });
    effect(() => {
      const message = this.vault.notice();
      if (!message) return;
      untracked(() => {
        this.vault.notice.set('');
        const key = rememberedNotice(message);
        if (key && localStorage.getItem(key) === 'off') return;
        this.inbox.recordNotice(message, 'notice');
        this.pushToast(message, Boolean(key), key ?? undefined);
      });
    });
    effect(() => {
      const message = this.vault.error();
      if (!message) return;
      untracked(() => {
        this.vault.error.set('');
        this.inbox.recordNotice(message, 'error');
        this.pushToast(message, false, undefined, true);
      });
    });
    effect(() => {
      const name = this.vault.name();
      if (!name) return;
      this.inbox.bind(name);
      this.inboxSnapshot.set(null);
      try {
        this.bookmarks.set(JSON.parse(localStorage.getItem(`mindspace-bookmarks:${name}`) ?? '[]') as string[]);
      } catch {
        this.bookmarks.set([]);
      }
      try {
        this.recentFiles.set(JSON.parse(localStorage.getItem(`mindspace-recent:${name}`) ?? '[]') as string[]);
      } catch {
        this.recentFiles.set([]);
      }
    });
    effect(() => { this.vault.ready(); this.vault.name(); untracked(() => this.initializeWorkspace()); });
  }

  private initializeWorkspace(): void {
    if (!this.vault.ready()) return;
    const name = this.vault.name();
    if (!name || this.tabsVault === name) return;
    this.tabsVault = name;
    this.panes.set([{ id: 'main', tabs: [], activeId: '' }]);
    this.activePaneId.set('main');
    const routeFile = this.route.snapshot.paramMap.get('vault') === name ? this.route.snapshot.paramMap.get('file') ?? '' : '';
    const raw = sessionStorage.getItem(`mindspace-tabs:${name}`);
    if (!raw) {
      const files = this.vault.filePaths();
      const start = routeFile && files.includes(routeFile) ? routeFile : files.includes('Welcome.md') ? 'Welcome.md' : files.find((file) => file.endsWith('.md')) ?? files[0];
      if (start) this.openFile(start, undefined, false, false, 'read'); // startup landing defaults to reading mode; user-opened fresh tabs still default to Visual (G-02)
      return;
    }
    try {
      const stored = JSON.parse(raw) as Array<{activeIndex?:number;activePath?:string;focused?:boolean; tabs: Array<{ kind: string; path?: string; mode?: EditorMode; scope?: 'vault' | 'local'; mind?: boolean; focusPath?: string | null }> }>;
      const files = new Set(this.vault.filePaths());
      const panes = stored.map((pane, index) => {
        const tabs: WorkspaceTab[] = [];
        for (const tab of pane.tabs) {
          if (tab.kind === 'graph') tabs.push({ id: uid(), kind: 'graph', scope: tab.scope ?? 'vault', focusPath: tab.focusPath ?? null });
          else if (tab.kind === 'mind' && tab.path && files.has(tab.path)) tabs.push({ id: uid(), kind: 'mind', path: tab.path });
          else if (tab.path && files.has(tab.path)) tabs.push({ id: uid(), kind: 'file', path: tab.path, mode: tab.mode === 'live' || tab.mode === 'source' || tab.mode === 'read' ? tab.mode : 'read', mind: Boolean(tab.mind) });
        }
        return { id: index === 0 ? 'main' : uid(), tabs, activeId: (tabs.find(t => t.kind === 'file' && t.path === pane.activePath) ?? tabs[pane.activeIndex ?? 0] ?? tabs[0])?.id ?? '', focused:pane.focused };
      }).filter((pane) => pane.tabs.length);
      if (panes.length) {
        this.panes.set(panes);
        const focused = panes.find(p => p.focused) ?? panes[0]!;
        this.activePaneId.set(focused.id);
        const active = focused.tabs.find((tab) => tab.id === focused.activeId);
        const file = active?.kind === 'file' ? active : panes.flatMap((pane) => pane.tabs).find((tab) => tab.kind === 'file');
        if (file?.kind === 'file') this.lastFile.set(file.path);
      }
    } catch {
      sessionStorage.removeItem(`mindspace-tabs:${name}`);
    }
    if (!this.panes().some((pane) => pane.tabs.length)) {
      const files = this.vault.filePaths();
      const start = routeFile && files.includes(routeFile) ? routeFile : files.includes('Welcome.md') ? 'Welcome.md' : files.find((file) => file.endsWith('.md')) ?? files[0];
      if (start) this.openFile(start, undefined, false, false, 'read'); // startup landing defaults to reading mode; user-opened fresh tabs still default to Visual (G-02)
    }
  }

  @HostListener('mouseover', ['$event'])
  protected onHover(event: MouseEvent): void {
    const link = event.target instanceof Element ? event.target.closest('a.internal-link') : null;
    if (!(link instanceof HTMLElement) || link.closest('.hover-preview')) return;
    if (event.relatedTarget instanceof Node && link.contains(event.relatedTarget)) return;
    const path = link.dataset['path'];
    if (!path) return;
    this.closeHoverPreview();
    this.hoverTimer = setTimeout(() => {
      this.hoverTimer = null;
      if (!link.isConnected) return;
      const rect = link.getBoundingClientRect();
      const html = renderMarkdown(this.vault.text(path), {
        files: this.vault.filePaths(),
        lookup: (item) => ({ url: this.vault.urls()[item], text: this.vault.texts().get(item) })
      });
      this.preview.set({
        title: stem(path),
        html: this.sanitizer.bypassSecurityTrustHtml(html),
        x: Math.max(8, Math.min(rect.left, window.innerWidth - 400)),
        y: Math.max(8, Math.min(rect.bottom + 6, window.innerHeight - 248))
      });
    }, 280);
  }

  @HostListener('mouseout', ['$event'])
  protected onHoverOut(event: MouseEvent): void {
    const link = event.target instanceof Element ? event.target.closest('a.internal-link') : null;
    if (!link || (event.relatedTarget instanceof Node && link.contains(event.relatedTarget))) return;
    if (event.relatedTarget instanceof Element && event.relatedTarget.closest('.hover-preview')) return;
    if (this.preview()) this.schedulePreviewDismissal();
    else this.closeHoverPreview();
  }

  protected onPreviewFocusOut(event: FocusEvent): void {
    if (event.relatedTarget instanceof Node && (event.currentTarget as HTMLElement).contains(event.relatedTarget)) return;
    this.schedulePreviewDismissal();
  }

  protected schedulePreviewDismissal(): void {
    this.cancelPreviewDismissal();
    this.hoverDismissTimer = setTimeout(() => this.closeHoverPreview(), 300);
  }

  protected cancelPreviewDismissal(): void {
    if (this.hoverDismissTimer === null) return;
    clearTimeout(this.hoverDismissTimer);
    this.hoverDismissTimer = null;
  }

  @HostListener('document:pointerdown', ['$event'])
  protected dismissPreviewOutside(event: PointerEvent): void {
    if (event.target instanceof Element && event.target.closest('.hover-preview')) return;
    this.closeHoverPreview();
  }

  @HostListener('window:blur')
  protected closeHoverPreview(): void {
    this.cancelPreviewDismissal();
    if (this.hoverTimer !== null) {
      clearTimeout(this.hoverTimer);
      this.hoverTimer = null;
    }
    this.preview.set(null);
  }

  @HostListener('window:keydown', ['$event'])
  protected onKey(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      this.closeHoverPreview();
      if (this.mindNotePreview()) {
        this.closeMindNote();
        return;
      }
      if (this.settingsOpen()) {
        event.preventDefault();
        this.closeSettings();
        return;
      }
      if (this.rightOpen() && !this.board()) {
        const active = document.activeElement;
        const inEditor = active instanceof HTMLElement && !!active.closest('.ProseMirror, [contenteditable="true"], app-editor');
        if (!inEditor) {
          event.preventDefault();
          this.rightOpen.set(false);
          return;
        }
      }
    }
    if(event.key === 'Escape' && this.breadcrumb()) {event.preventDefault();this.closeBreadcrumb(true);return;}
    if (event.key === 'Escape' && this.rightOpen()) { this.rightOpen.set(false); return; }
    const mod = event.metaKey || event.ctrlKey;
    if (!mod) return;
    const key = event.key.toLowerCase();
    if (key === 'b' && event.shiftKey) { event.preventDefault(); this.toggleSidebar();
    } else if (key === 'o' && !event.shiftKey) {
      event.preventDefault();
      this.palette.set('switcher');
    } else if (key === 'k' && !event.shiftKey) {
      const target = event.target;
      if (target instanceof HTMLElement && target.closest('input, textarea, [contenteditable="true"], .ProseMirror')) return;
      event.preventDefault();
      this.palette.set('search');
    } else if (key === 'p' && !event.shiftKey) {
      event.preventDefault();
      this.palette.set('commands');
    } else if (key === 'f' && event.shiftKey) {
      event.preventDefault();
      this.ribbon('search');
    } else if (key === 'e' && !event.shiftKey) {
      event.preventDefault();
      this.toggleReading();
    } else if (key === 'n' && !event.shiftKey) {
      event.preventDefault();
      void this.newNote();
    } else if (key === 'g' && !event.shiftKey) {
      event.preventDefault();
      this.openGraph('vault');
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

  protected mindTab(pane: Pane): MindTab | null {
    const tab = pane.tabs.find((item) => item.id === pane.activeId);
    return tab?.kind === 'mind' ? tab : null;
  }

  // INTEGRATOR-OWNED region patch (conflict map): G-08 workspace display binding.
  // Database record pages are stored as <rowId>.md (e.g. r1.md) with the record
  // Name as the first heading, so tabs/breadcrumbs would show the row id. The
  // peek header itself lives in database-view (Slice 4) and already titles from
  // the row; this fixes workspace-side naming only, after Slice 4 lands.
  protected pageDisplayName(path: string): string {
    const name = displayPageName(path);
    if (/^r\d+$/i.test(name) && isMarkdownPath(path)) {
      const heading = this.vault.text(path).split('\n').find((line) => line.startsWith('# '))?.slice(2).trim();
      if (heading) return heading;
    }
    return name;
  }
  protected tabTitle(tab: WorkspaceTab): string {
    if (tab.kind === 'graph') return tab.scope === 'local' ? 'Local graph' : 'Graph';
    if (tab.kind === 'mind') return `Mind · ${displayPageName(tab.path)}`;
    return this.pageDisplayName(tab.path);
  }

  protected modeLabel(): string {
    const pane = this.panes().find((item) => item.id === this.activePaneId());
    const tab = pane ? this.fileTab(pane) : null;
    if (!tab) return 'Reading';
    if (isCanvasPath(tab.path)) return 'Canvas';
    if (!isMarkdownPath(tab.path)) return 'Reading';
    if (tab.mode === 'read') return 'Reading';
    if (tab.mode === 'source') return 'Source';
    return 'Editing';
  }

  protected toggleSidebar(): void {
    this.leftOpen.update(open => !open);
    localStorage.setItem('mindspace-sidebar-open', this.leftOpen() ? '1' : '0');
    requestAnimationFrame(() => document.querySelector<HTMLButtonElement>('.pane.active .sidebar-toggle')?.focus());
  }
  protected resizeSidebarKey(event: KeyboardEvent): void {
    if (!['ArrowLeft','ArrowRight','Home','End'].includes(event.key)) return;
    event.preventDefault();
    this.leftWidth.set(event.key==='Home'?220:event.key==='End'?400:Math.min(400,Math.max(220,this.leftWidth()+(event.key==='ArrowRight'?16:-16))));
    localStorage.setItem('mindspace-left-width',String(this.leftWidth()));
  }
  protected resizeRightKey(event: KeyboardEvent): void {
    if (!['ArrowLeft','ArrowRight','Home','End'].includes(event.key)) return;
    event.preventDefault();
    this.rightWidth.set(event.key==='Home'?180:event.key==='End'?560:Math.min(560,Math.max(180,this.rightWidth()+(event.key==='ArrowLeft'?16:-16))));
    localStorage.setItem('mindspace-right-width',String(this.rightWidth()));
  }
  protected showBoard(board: 'home' | 'inbox' | 'trash'): void {
    if (board === 'inbox' && !(this.board() === 'inbox' && this.inboxSnapshot())) {
      const mentions = this.unseenMentions();
      const notices = this.inbox.unseenNotices();
      this.inboxSnapshot.set({ mentions, notices });
      this.inbox.markSeen([...mentions.map((m) => m.id), ...notices.map((n) => n.id)]);
    } else if (board !== 'inbox') {
      this.inboxSnapshot.set(null);
    }
    this.board.set(board);
    this.rightOpen.set(false);
    this.pageMenu.set('');
    if (board === 'trash') void this.loadTrash();
  }

  protected openSettings(event?: Event): void {
    const target = event?.currentTarget;
    this.settingsTrigger = target instanceof HTMLElement ? target
      : document.activeElement instanceof HTMLElement ? document.activeElement : null;
    this.settingsOpen.set(true);
    requestAnimationFrame(() => document.querySelector<HTMLElement>('[data-testid="settings-close"]')?.focus());
  }

  protected closeSettings(): void {
    if (!this.settingsOpen()) return;
    this.settingsOpen.set(false);
    const trigger = this.settingsTrigger;
    this.settingsTrigger = null;
    if (trigger?.isConnected) trigger.focus();
    else document.querySelector<HTMLElement>('[data-testid="open-settings"]')?.focus();
  }

  protected openInstalled(app: ShellApp): void {
    if (!app.path) return;
    // Apps installed before app pages (N6) get their page created on first
    // open, so a sidebar entry always lands on a real page.
    if (
      !this.vault.filePaths().includes(app.path) &&
      this.vault.writable() &&
      this.vault.kind() === 'server'
    ) {
      void this.composition.commands
        .activate()
        .then(() =>
          this.composition.commands.run([
            { kind: 'create', path: app.path, text: appPageSource(app.id) },
          ]),
        )
        .then(() => { this.openFile(app.path, undefined, false, false); this.openAppInFullscreen(app.path); })
        .catch((e) => this.vault.error.set((e as Error).message));
      return;
    }
    this.openFile(app.path, undefined, false, false);
    this.openAppInFullscreen(app.path);
  }

  /** Publish the app page URL and the full-screen flag in one navigation. */
  private openAppInFullscreen(path: string): void {
    const route = buildVaultRoute(this.vault.name(), path, { appView: APP_VIEW_FULL });
    this.appFullscreen.set(true);
    void this.router.navigate(route.commands, { queryParams: route.queryParams });
  }

  /** Open the current app page full-screen (pushes history, so browser Back exits). */
  protected enterAppFullscreen(): void {
    this.appFullscreen.set(true);
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { [APP_VIEW_QUERY]: APP_VIEW_FULL },
      queryParamsHandling: 'merge',
    });
  }

  /**
   * Leave full-screen back to the Mindspace page. Only the query flag changes:
   * the route and mounted components stay put, so app activity and page state
   * (edits, drafts, scroll, selection) are preserved exactly as left.
   */
  protected exitAppFullscreen(): void {
    this.appFullscreen.set(false);
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { [APP_VIEW_QUERY]: null },
      queryParamsHandling: 'merge',
    });
  }

  protected appPageFor(path: string) {
    this.vault.texts();
    try {
      return resolveAppPageForPath(path, {
        get: (p) => this.vault.text(p),
        writable: this.vault.writable(),
      });
    } catch {
      return null;
    }
  }

  protected showAppHost(tab: FileTab): boolean {
    return tab.mode === 'read' || this.route.snapshot.queryParamMap.get('builder') === '1';
  }

  private async loadTrash(): Promise<void> {
    if (this.vault.kind() !== 'server' || !this.vault.name()) {
      this.trashed.set([]);
      return;
    }
    this.trashError.set('');
    try {
      this.trashed.set(await this.trashApi.trash(this.vault.name()));
    } catch (error) {
      this.trashError.set((error as Error).message);
    }
  }

  protected async restoreTrashed(item: { originalPath: string; revision: number; publicId?: string }): Promise<void> {
    const suffix = (item.publicId ?? `file${item.revision}`).replace(/[^A-Za-z0-9]/g, '').slice(0, 40);
    try {
      await this.trashApi.submitCommand(this.vault.name(), `restore-${suffix}-${Date.now()}`, [
        { kind: 'restore', path: item.originalPath, expectedRevision: item.revision },
      ]);
      await this.loadTrash();
    } catch (error) {
      this.trashError.set((error as Error).message);
    }
  }

  // INTEGRATOR-OWNED region patch (conflict map): Page-actions backing helpers.
  protected async duplicatePage(path: string): Promise<void> {
    this.pageMenu.set('');
    const created = await this.vault.duplicatePath(path);
    if (created) this.openFile(created);
    else this.vault.error.set('Could not duplicate that page.');
  }

  protected async copyPageLink(path: string): Promise<void> {
    this.pageMenu.set('');
    try {
      const route = buildVaultRoute(this.vault.name(), path);
      const url = this.router.serializeUrl(this.router.createUrlTree(route.commands, { queryParams: route.queryParams }));
      await navigator.clipboard.writeText(location.origin + url);
    } catch {
      this.vault.error.set('Could not copy that link.');
    }
  }

  protected ribbon(tab: 'files' | 'search' | 'bookmarks'): void {
    this.leftOpen.set(true);
    this.leftTab.set(tab);
    if (tab === 'search') this.palette.set('search');
    else if (tab === 'bookmarks') this.showBoard('home');
    else {
      this.board.set(null);
      this.palette.set(null);
    }
  }

  protected readonly openAccountVault = async (): Promise<void> => {
    const route = this.route.snapshot.paramMap.get('vault');
    await this.openNamedVault(route || 'Mindspace');
    if (!this.vault.ready() && route && route !== 'Mindspace') await this.openNamedVault('Mindspace');
    if (!this.vault.ready()) throw new Error(this.vault.error() || 'Could not open your personal vault.');
  };

  protected async signOutAccount(): Promise<void> {
    try {
      await this.vault.signOut();
      await this.closeVault();
    } catch (error) {
      this.vault.error.set(error instanceof Error ? error.message : 'Could not sign out.');
    }
  }

  protected readonly connectServer = async (token: string): Promise<void> => {
    if (!token) throw new Error('Enter the server token.');
    await this.auth.set(token);
    await this.openNamedVault(this.serverVaultName() || 'Mindspace');
    if (!this.vault.ready()) throw new Error(this.vault.error() || 'Could not open the server vault.');
  };

  protected async connectNamed(): Promise<void> {
    this.settingsOpen.set(false);
    await this.openNamedVault(this.serverVaultName() || 'Mindspace');
  }

  protected async closeVault(): Promise<void> {
    sessionStorage.setItem('mindspace-disconnected', '1');
    ++this.routeRequest;
    this.vault.close();
    this.settingsOpen.set(false);
    this.tabsVault = '';
    this.panes.set([{ id: 'main', tabs: [], activeId: '' }]);
    await this.router.navigateByUrl('/');
  }

  private async openNamedVault(name: string): Promise<void> {
    sessionStorage.removeItem('mindspace-disconnected');
    const requested = this.route.snapshot.paramMap.get('vault') === name;
    await this.followRoute(name, requested ? this.route.snapshot.paramMap.get('file') ?? '' : '', requested ? this.route.snapshot.queryParamMap.get('heading') ?? undefined : undefined);
  }

  private async followRoute(vaultName: string | null, file: string, heading?: string): Promise<void> {
    const request = ++this.routeRequest;
    if (this.vault.ready() && this.vault.kind() !== 'server') {
      if (file && this.vault.filePaths().includes(file)) this.openFile(file, heading, false, false);
      return;
    }
    const name = vaultName || (this.auth.token() && sessionStorage.getItem('mindspace-disconnected') !== '1' ? localStorage.getItem(storageKeys.LAST_VAULT) || 'Mindspace' : '');
    if (!name || !this.auth.token()) return;
    this.serverVaultName.set(name);
    if (this.vault.kind() !== 'server' || this.vault.name() !== name || !this.vault.ready()) {
      if (!this.routeOpening || this.routeOpening.name !== name) this.routeOpening = {name, task:this.vault.openServer(name)};
      const opening = this.routeOpening;
      await opening.task;
      if (this.routeOpening === opening) this.routeOpening = null;
    }
    if (request !== this.routeRequest || !this.vault.ready()) return;
    if (this.vault.name() !== name && !(this.auth.account() && name === 'Mindspace' && this.vault.name().startsWith('personal-'))) return;
    this.initializeWorkspace();
    if (file) {
      if (this.vault.filePaths().includes(file)) {
        const current=this.currentFileTab();
        if(current?.path !== file || current.heading !== heading) this.openFile(file, heading, false, false);
      }
      else this.vault.error.set(`No file named “${file}” in this workspace.`);
    } else {
      const active = this.currentFileTab();
      if (active) this.publishUrl(active.path, active.heading, true);
    }
  }

  protected async importZip(event: Event): Promise<void> {
    const input = event.target;
    if (!(input instanceof HTMLInputElement) || !input.files?.[0]) return;
    await this.vault.importZip(new Uint8Array(await input.files[0].arrayBuffer()), this.serverVaultName());
    input.value = '';
  }

  protected toggleReading(): void {
    const pane = this.panes().find((item) => item.id === this.activePaneId());
    const tab = pane ? this.fileTab(pane) : null;
    if (!pane || !tab || !editableFile(tab.path)) return;
    this.setMode(pane.id, tab.id, tab.mode === 'read' ? 'live' : 'read');
    this.palette.set(null);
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

  protected openFile(path: string, heading?: string, newTab = false, publish = true, mode?: FileMode): void {
    if (!path) return;
    this.board.set(null);
    this.pageMenu.set('');
    this.closeMindNote();
    this.closeHoverPreview();
    this.closeBreadcrumb();
    this.rememberRecent(path);
    const panes = this.panes();
    const existing = newTab ? undefined : panes.find((pane) => pane.tabs.some((tab) => tab.kind === 'file' && tab.path === path));
    if (existing) {
      const tab = existing.tabs.find((item) => item.kind === 'file' && item.path === path);
      this.lastFile.set(path);
      this.panes.set(panes.map((pane) => pane.id === existing.id ? { ...pane, activeId: tab?.id ?? pane.activeId, tabs: pane.tabs.map((item) => item.kind === 'file' && item.path === path ? { ...item, heading } : item) } : pane));
      this.activePaneId.set(existing.id);
      this.remember();
      if (publish) this.publishUrl(path, heading);
      return;
    }
    const paneId = this.activePaneId();
    this.lastFile.set(path);
    // G-02 (narrowed at integration): fresh markdown tabs open editable (Visual); structured pages open in Read below.
    const tab: FileTab = { id: uid(), kind: 'file', path, mode: mode ?? this.defaultFileMode(path), heading };
    this.panes.set(panes.map((pane) => pane.id === paneId ? { ...pane, tabs: [...pane.tabs, tab], activeId: tab.id } : pane));
    this.remember();
    if (publish) this.publishUrl(path, heading);
  }

  private publishUrl(path: string, heading?: string, replaceUrl = false): void {
    if (this.vault.kind() !== 'server' || !this.vault.name()) return;
    const currentVault = this.route.snapshot.paramMap.get('vault');
    const currentFile = this.route.snapshot.paramMap.get('file') ?? '';
    if (currentVault === this.vault.name() && currentFile === path && (this.route.snapshot.queryParamMap.get('heading') ?? undefined) === heading) return;
    const route = buildVaultRoute(this.vault.name(), path, {
      heading,
      appView: isFullscreenAppQuery((n) => this.route.snapshot.queryParamMap.get(n)) ? APP_VIEW_FULL : undefined,
    });
    void this.router.navigate(route.commands, {queryParams:route.queryParams, replaceUrl});
  }

  // INTEGRATOR-OWNED region patch (conflict map), Slice 4 step: a record page
  // opened from a database link must open editable (live), even if its tab
  // already exists in Read. Fresh markdown tabs already default to live
  // (G-02 narrowed at integration); this covers the existing-tab case.
  // Live P-03 header for full record pages is implemented by
  // app-record-header (bound via frontmatter, edits commit to the database);
  // recordPageContent no longer writes interim snapshot lines.
  protected openDatabaseLink(link: { target: string; path?: string }): Promise<void> {
    return this.openTarget(link).then(() => {
      if (link.path) this.ensureLive(link.path);
    });
  }

  protected async openTarget(link: { target: string; path?: string; heading?: string; newTab?: boolean }): Promise<void> {
    this.closeHoverPreview();
    if (!link.path && link.target) {
      const resolved = resolveVaultLink(link.target, {files:this.vault.filePaths(),sourcePath:this.activePath() ?? '',vaultName:this.vault.name(),origin:location.origin});
      if(resolved?.invalid) {this.vault.error.set('Invalid vault link.');return;}
      if(resolved) link = {...link,...resolved,heading:link.heading ?? resolved.heading};
    }
    if(link.path === '/') {this.openBreadcrumb(this.activePaneId(),'');return;}
    if (link.path && !this.vault.filePaths().includes(link.path) && this.vault.filePaths().some(p => p.startsWith(link.path!.replace(/\/$/,'') + '/'))) {
      this.openBreadcrumb(this.activePaneId(),link.path);
      return;
    }
    if (link.path) {
      this.openFile(link.path, link.heading, Boolean(link.newTab));
      return;
    }
    if (!link.target && link.heading && this.activePath()) { this.openFile(this.activePath()!, link.heading); return; }
    if (!link.target || isImagePath(link.target)) return;
    if (!this.vault.writable()) {
      this.vault.error.set(`No note named “${link.target}”. This vault cannot create files.`);
      return;
    }
    const path = ensureNotePath(link.target);
    await this.vault.createFile(path, `# ${stem(path)}\n\n`);
    this.openFile(path, link.heading, Boolean(link.newTab));
    this.setActiveMode('live');
  }

  protected openMind(path: string | null): void {
    if (!path || !isMarkdownPath(path)) return;
    const tab: MindTab = { id: uid(), kind: 'mind', path };
    const paneId = this.activePaneId();
    this.panes.update((panes) => panes.map((pane) => pane.id === paneId ? { ...pane, tabs: [...pane.tabs, tab], activeId: tab.id } : pane));
    this.palette.set(null);
    this.remember();
  }

  protected toggleMind(paneId: string, tabId: string): void {
    this.panes.update((panes) => panes.map((pane) => pane.id !== paneId ? pane : {
      ...pane,
      tabs: pane.tabs.map((tab) => tab.id === tabId && tab.kind === 'file' ? { ...tab, mind: !tab.mind } : tab)
    }));
    this.remember();
  }

  protected toggleActiveMind(): void {
    const pane = this.panes().find((item) => item.id === this.activePaneId());
    const tab = pane ? this.fileTab(pane) : null;
    if (pane && tab && isMarkdownPath(tab.path)) this.toggleMind(pane.id, tab.id);
    else this.openMind(this.activePath());
    this.palette.set(null);
  }

  protected onMindActivate(event: MindActivation & { path: string }, fromFullMap = false): void {
    if (event.type === 'note') {
      void this.openMindTarget(event, fromFullMap);
      return;
    }
    const line = event.heading ? lineOfHeading(this.vault.text(event.path), event.heading) : Math.max(1, event.line);
    this.showMindDestination(event.path, line, event.split, fromFullMap, event.heading);
  }

  protected closeMindNote(): void {
    this.mindNotePreview.set(null);
  }

  private showMindDestination(path: string, line: number, split: boolean, fromFullMap: boolean, heading?: string): void {
    if (split) {
      this.openInOtherPane(path, line);
      return;
    }
    if (fromFullMap) {
      const section = heading ?? extractHeadings(this.vault.text(path)).filter((item) => item.line <= line).at(-1)?.text;
      this.closeHoverPreview();
      this.mindNotePreview.set({ path, heading: section });
      return;
    }
    const pane = this.panes().find((item) => item.id === this.activePaneId());
    if (pane && this.fileTab(pane)?.path === path) {
      this.mindBridge.focusLine(path, line);
      return;
    }
    this.openFile(path, heading ?? extractHeadings(this.vault.text(path)).filter(h => h.line <= line).at(-1)?.text);
    this.mindBridge.focusLine(path, line);
  }

  private defaultFileMode(path: string): FileMode {
    // G-02 narrowed at integration: plain markdown pages open editable
    // (Visual) by default. App pages are markdown too, but their host only
    // renders in Read, so they (like structured documents, databases and
    // canvases) open in Read; editing stays one click away.
    return this.vault.writable() && isMarkdownPath(path) && !this.appPageFor(path) ? 'live' : 'read';
  }

  private ensureLive(path: string): void {
    this.panes.update((panes) => panes.map((pane) => ({
      ...pane,
      tabs: pane.tabs.map((tab) => tab.kind === 'file' && tab.path === path && tab.mode === 'read' ? { ...tab, mode: 'live' as const } : tab)
    })));
  }

  private openInOtherPane(path: string, line: number): void {
    if (this.panes().length < 2) this.split();
    const currentId = this.activePaneId();
    const other = this.panes().find((pane) => pane.id !== currentId) ?? this.panes()[1];
    if (!other) return;
    const existing = other.tabs.find((tab) => tab.kind === 'file' && tab.path === path);
    if (existing) {
      this.panes.update((panes) => panes.map((pane) => pane.id === other.id ? {
        ...pane,
        activeId: existing.id,
        tabs: pane.tabs.map((tab) => tab.id === existing.id && tab.kind === 'file' ? { ...tab, mode: tab.mode } : tab)
      } : pane));
    } else {
      const tab: FileTab = { id: uid(), kind: 'file', path, mode: this.defaultFileMode(path) };
      this.panes.update((panes) => panes.map((pane) => pane.id === other.id ? { ...pane, tabs: [...pane.tabs, tab], activeId: tab.id } : pane));
    }
    this.lastFile.set(path);
    this.mindBridge.focusLine(path, line);
    this.remember();
  }

  private async openMindTarget(event: MindActivation & { path: string }, fromFullMap: boolean): Promise<void> {
    if (!event.target) {
      const line = event.heading ? lineOfHeading(this.vault.text(event.path), event.heading) : Math.max(1, event.line);
      this.showMindDestination(event.path, line, event.split, fromFullMap, event.heading);
      return;
    }
    let resolved = resolveLinkTarget(event.target, this.vault.filePaths());
    if (!resolved) {
      if (!this.vault.writable()) {
        this.vault.error.set(`No note named “${event.target}”. This vault cannot create files.`);
        return;
      }
      resolved = ensureNotePath(event.target);
      if (!this.vault.filePaths().includes(resolved)) await this.vault.createFile(resolved, `# ${stem(resolved)}\n\n`);
    }
    const line = event.heading ? lineOfHeading(this.vault.text(resolved), event.heading) : 1;
    this.showMindDestination(resolved, line, event.split, fromFullMap, event.heading);
  }

  protected openLocalGraph(): void {
    this.localGraphFocus.set(this.activePath());
    this.rightOpen.set(true);
    this.rightTab.set('graph');
    this.palette.set(null);
  }

  protected openGraph(scope: 'vault' | 'local'): void {
    const tab: GraphTab = { id: uid(), kind: 'graph', scope, focusPath: this.activePath() };
    const paneId = this.activePaneId();
    this.panes.update((panes) => panes.map((pane) => pane.id === paneId ? { ...pane, tabs: [...pane.tabs, tab], activeId: tab.id } : pane));
    this.palette.set(null);
    this.remember();
  }

  protected openGraphNote(graphPaneId: string, graphRequest: GraphOpenRequest): void {
    const { path, newTab } = normalizeOpenRequest(graphRequest);
    if (!this.vault.filePaths().includes(path)) return;
    const panes = this.panes();
    const adjacent = panes.find((pane) => pane.id !== graphPaneId);
    const pane = adjacent ?? { id: uid(), tabs: [], activeId: '' };
    const existing = newTab ? undefined : pane.tabs.find((tab) => tab.kind === 'file' && tab.path === path);
    const tab: WorkspaceTab = existing ?? { id: uid(), kind: 'file', path, mode: this.defaultFileMode(path) };
    const next = { ...pane, tabs: existing ? pane.tabs : [...pane.tabs, tab], activeId: tab.id };
    this.closeHoverPreview();
    this.rememberRecent(path);
    this.lastFile.set(path);
    this.panes.set(adjacent ? panes.map((item) => item.id === pane.id ? next : item) : [...panes, next]);
    this.activePaneId.set(next.id);
    this.remember();
    this.publishUrl(path, tab.kind === 'file' ? tab.heading : undefined);
  }

  protected activateTab(paneId: string, tabId: string): void {
    this.closeHoverPreview();
    this.board.set(null);
    this.activePaneId.set(paneId);
    const pane = this.panes().find((item) => item.id === paneId);
    const tab = pane?.tabs.find((item) => item.id === tabId);
    if (tab?.kind === 'file') this.lastFile.set(tab.path);
    this.panes.update((panes) => panes.map((item) => item.id === paneId ? { ...item, activeId: tabId } : item));
    this.remember();
    if (tab?.kind === 'file') this.publishUrl(tab.path, tab.heading);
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
    const active = this.currentFileTab();
    if (active) this.publishUrl(active.path,active.heading);
  }

  protected closeActiveTab(): void {
    const pane = this.panes().find((item) => item.id === this.activePaneId());
    if (pane?.activeId) this.closeTab(pane.id, pane.activeId);
  }

  protected async setMode(paneId: string, tabId: string, mode: FileMode): Promise<void> {
    const tab = this.panes().find(p => p.id === paneId)?.tabs.find(t => t.id === tabId);
    if (tab?.kind !== 'file' || tab.mode === mode) return;
    if (mode === 'live' && !this.vault.writable()) return;
    try {await this.vault.flushEditors(tab.path);} catch(e) {this.vault.error.set((e as Error).message);return;}
    if (this.vault.dirty(tab.path) || this.vault.conflict()?.path === tab.path) {
      this.vault.error.set('Save or resolve this file’s pending changes before switching modes.');
      return;
    }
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
    for (const canvas of this.canvases()) canvas.flush();
  }

  protected openBreadcrumb(pane: string, folder: string, event?: Event): void {
    if(event?.currentTarget instanceof HTMLElement) this.crumbTrigger = event.currentTarget;
    this.breadcrumb.set({pane,folder});
    this.leftTab.set('files');
    this.revealPath.set(folder); this.revealTick.update(n => n + 1);
    requestAnimationFrame(() => {
      if(this.breadcrumb()?.pane === pane && this.breadcrumb()?.folder === folder) document.querySelector<HTMLElement>('[data-breadcrumb-nav] [role="menu"] [role="menuitem"]')?.focus();
    });
  }
  protected chooseBreadcrumb(entry: FolderEntry): void {
    const pane = this.breadcrumb()?.pane ?? this.activePaneId();
    if(entry.kind === 'folder') {this.openBreadcrumb(pane,entry.path);return;}
    this.breadcrumb.set(null); this.activePaneId.set(pane); this.openFile(entry.path);
  }
  protected breadcrumbParent(): void {
    const current=this.breadcrumb(); if(current) this.openBreadcrumb(current.pane,current.folder.split('/').slice(0,-1).join('/'));
  }
  protected closeBreadcrumb(focus=false): void {this.breadcrumb.set(null);if(focus && this.crumbTrigger?.isConnected) this.crumbTrigger.focus();}
  protected breadcrumbKeys(event: KeyboardEvent): void {
    if(!['ArrowDown','ArrowUp','Home','End'].includes(event.key)) return;
    const menu=(event.currentTarget as HTMLElement), items=[...menu.querySelectorAll<HTMLButtonElement>('[data-folder-entry]')];
    if(!items.length)return;event.preventDefault();const index=items.indexOf(document.activeElement as HTMLButtonElement);
    const next=event.key==='Home'?0:event.key==='End'?items.length-1:(index+(event.key==='ArrowUp'?-1:1)+items.length)%items.length;items[next]?.focus();
  }
  @HostListener('document:click', ['$event']) protected closeBreadcrumbOutside(event: MouseEvent): void {
    if(this.breadcrumb() && event.target instanceof Element && !event.target.closest('[data-breadcrumb-nav]')) this.closeBreadcrumb();
  }

  protected crumbs(path: string): Array<{ name: string; path: string }> {
    const parts = path.split('/');
    const crumbs: Array<{ name: string; path: string }> = [];
    let acc = '';
    for (const part of parts) {
      acc = acc ? `${acc}/${part}` : part;
      crumbs.push({ name: part, path: acc });
    }
    return crumbs;
  }

  protected reveal(path: string): void {
    if (!path) return;
    this.leftOpen.set(true);
    this.leftTab.set('files');
    this.revealPath.set(path); this.revealTick.update(n => n + 1);
  }

  protected openWhere(event: { path: string; where: 'tab' | 'right' }): void {
    if (event.where === 'right') this.openToTheRight(event.path);
    else this.openFile(event.path, undefined, true);
  }

  protected format(kind: 'bold' | 'italic' | 'link' | 'h2' | 'list' | 'task' | 'quote' | 'code'): void {
    const path = this.activePath();
    this.editors().find((editor) => editor.path() === path)?.format(kind);
  }

  protected toggleToolbar(): void {
    this.editorToolbar.update((on) => !on);
    localStorage.setItem('mindspace-editor-toolbar', this.editorToolbar() ? '1' : '0');
  }

  protected setAccent(color: string): void {
    this.accent.set(color);
  }

  protected setProperties(mode: string): void {
    const next = mode === 'hidden' || mode === 'sidebar' ? mode : 'inline';
    this.propertiesMode.set(next);
    localStorage.setItem('mindspace-properties-mode', next);
    if (next === 'sidebar') {
      this.rightOpen.set(true);
      this.rightTab.set('properties');
    }
  }

  protected dismissToast(toast: ToastNote): void {
    const visible = this.toastQueue().visible;
    if (!visible || visible.id !== toast.id) return;
    if (toast.hint) localStorage.setItem(toast.key ?? 'mindspace-hint-server', 'off');
    this.toastQueue.update((q) => dismissVisibleToast(q, toast.id));
    this.armToastTimer();
  }

  /** Pause auto-dismissal while the person hovers, focuses or touches the toast. */
  protected pauseToast(): void {
    if (this.toastTimeout) clearTimeout(this.toastTimeout);
    this.toastTimeout = null;
    if (this.toastTimer) this.toastTimer = pauseToastTimer(this.toastTimer, Date.now());
  }

  protected resumeToast(): void {
    if (!this.toastTimer || this.toastTimer.startedAt !== null) return;
    this.toastTimer = resumeToastTimer(this.toastTimer, Date.now());
    this.scheduleToastTimer();
  }

  private armToastTimer(): void {
    if (this.toastTimeout) clearTimeout(this.toastTimeout);
    this.toastTimeout = null;
    const visible = this.toastQueue().visible;
    this.toastTimer = visible ? startToastTimer(Date.now(), toastBudgetMs(visible)) : null;
    this.scheduleToastTimer();
  }

  private scheduleToastTimer(): void {
    if (this.toastTimeout) clearTimeout(this.toastTimeout);
    this.toastTimeout = null;
    const timer = this.toastTimer;
    const visible = this.toastQueue().visible;
    if (!timer || !visible || timer.startedAt === null) return;
    const remaining = toastTimerRemaining(timer, Date.now());
    if (!Number.isFinite(remaining)) return;
    this.toastTimeout = setTimeout(() => this.dismissToast(visible), Math.max(0, remaining));
  }

  protected startResize(side: 'left' | 'right', event: PointerEvent): void {
    event.preventDefault();
    const startX = event.clientX;
    const start = side === 'left' ? this.leftWidth() : this.rightWidth();
    const move = (next: PointerEvent) => {
      const dx = next.clientX - startX;
      const width = Math.min(side === 'left' ? 400 : 560, Math.max(side === 'left' ? 220 : 180, side === 'left' ? start + dx : start - dx));
      if (side === 'left') this.leftWidth.set(width);
      else this.rightWidth.set(width);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      localStorage.setItem('mindspace-left-width', String(this.leftWidth()));
      localStorage.setItem('mindspace-right-width', String(this.rightWidth()));
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  }

  private pushToast(text: string, hint: boolean, key?: string, persistent = false): void {
    const id = ++this.toastSeq;
    const toast: ToastNote = { id, text, hint, key, persistent };
    const hadVisible = this.toastQueue().visible !== null;
    this.toastQueue.update((q) => enqueueToast(q, toast));
    // A newly visible toast starts its minimum display time; queued toasts
    // wait their turn instead of replacing the one being read.
    if (!hadVisible) this.armToastTimer();
  }

  private rememberRecent(path: string): void {
    const name = this.vault.name();
    if (!name) return;
    const next = [path, ...this.recentFiles().filter((item) => item !== path)].slice(0, 8);
    this.recentFiles.set(next);
    localStorage.setItem(`mindspace-recent:${name}`, JSON.stringify(next));
  }

  private openToTheRight(path: string): void {
    if (this.panes().length < 2) this.split();
    const right = this.panes()[1];
    if (!right) return;
    const existing = right.tabs.find((tab) => tab.kind === 'file' && tab.path === path);
    if (existing) {
      this.panes.update((panes) => panes.map((pane) => pane.id === right.id ? { ...pane, activeId: existing.id } : pane));
      this.activePaneId.set(right.id);
      this.remember();
      return;
    }
    const tab: FileTab = { id: uid(), kind: 'file', path, mode: this.defaultFileMode(path) };
    this.panes.update((panes) => panes.map((pane) => pane.id === right.id ? { ...pane, tabs: [...pane.tabs, tab], activeId: tab.id } : pane));
    this.activePaneId.set(right.id);
    this.rememberRecent(path);
    this.remember();
  }

  private async dailyNote(): Promise<void> {
    const day = new Date().toISOString().slice(0, 10);
    const path = `Daily Notes/${day}.md`;
    const created = !this.vault.filePaths().includes(path);
    if (created) {
      const template = this.vault.text('Templates/Daily.md') || `# ${day}\n\n`;
      const time = new Date().toTimeString().slice(0, 5);
      const filled = template.replaceAll('{{date}}', day).replaceAll('{{time}}', time).replaceAll('{{title}}', day);
      await this.vault.createFile(path, filled);
    }
    this.openFile(path);
    if (created) this.setActiveMode('live');
    this.palette.set(null);
  }

  protected async newConnectedDocument(): Promise<void> {
    const path=`Page ${crypto.randomUUID().slice(0,8)}.mindpage.json`;
    await this.vault.createFile(path,serializeDocument(newDocument()));
    if(this.vault.filePaths().includes(path)){this.openFile(path);this.setActiveMode('live');}this.palette.set(null);
  }
  protected async newReactComponent():Promise<void> {
    try {const path=await this.componentLibrary.create();this.openFile(path);this.setActiveMode('live');this.palette.set(null);}catch(e){this.vault.error.set((e as Error).message);}
  }
  protected async newDatabase(): Promise<void> {
    const path = `Database ${crypto.randomUUID().slice(0, 8)}.database.json`;
    await this.vault.createFile(path, serializeDatabase(newDatabase()));
    if (this.vault.filePaths().includes(path)) { this.openFile(path); this.setActiveMode('live'); }
    this.palette.set(null);
  }

  protected async newDrawing():Promise<void> {
    const path=`Drawing ${crypto.randomUUID().slice(0,8)}.excalidraw`;
    await this.vault.createFile(path,JSON.stringify({type:'excalidraw',version:2,source:'Mindspace',elements:[],appState:{},files:{}}));
    if(this.vault.filePaths().includes(path)){ this.openFile(path); this.setActiveMode('live'); }this.palette.set(null);
  }

  private async newCanvas(): Promise<void> {
    const count = this.vault.filePaths().filter((file) => file.endsWith('.canvas') && file.startsWith('Untitled')).length + 1;
    const path = `Untitled ${count}.canvas`;
    await this.vault.createFile(path, '{ "nodes": [], "edges": [] }\n');
    this.openFile(path); this.setActiveMode('live');
    this.palette.set(null);
  }

  protected toggleBookmarkPath(path: string): void {
    this.bookmarkPath(path);
  }

  private toggleBookmark(): void {
    const path = this.activePath();
    if (path) this.bookmarkPath(path);
  }

  private bookmarkPath(path: string): void {
    const name = this.vault.name();
    if (!path || !name) return;
    const next = this.bookmarks().includes(path) ? this.bookmarks().filter((item) => item !== path) : [...this.bookmarks(), path];
    this.bookmarks.set(next);
    localStorage.setItem(`mindspace-bookmarks:${name}`, JSON.stringify(next));
    this.palette.set(null);
  }

  private async insertTemplate(): Promise<void> {
    const template = this.vault.filePaths().find((path) => path.startsWith('Templates/') && path.endsWith('.md'));
    const active = this.activePath();
    if (!template || !active || !isMarkdownPath(active)) {
      if (template) this.openFile(template);
      this.palette.set(null);
      return;
    }
    const day = new Date().toISOString().slice(0, 10);
    const body = this.vault.text(template).replace(/^---[\s\S]*?\n---\n?/, '');
    const filled = body.replaceAll('{{date}}', day).replaceAll('{{time}}', new Date().toTimeString().slice(0, 5)).replaceAll('{{title}}', stem(active));
    await this.vault.writeText(active, `${this.vault.text(active).replace(/\s*$/, '')}\n\n${filled}`, 'template');
    this.palette.set(null);
  }

  private async newNote(): Promise<void> {
    const path = ensureNotePath(`Untitled ${this.vault.filePaths().filter((file) => file.startsWith('Untitled')).length + 1}`);
    await this.vault.createFile(path, `# ${stem(path)}\n\n`);
    this.openFile(path); this.setActiveMode('live');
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
      focused:pane.id === this.activePaneId(),
      activeIndex:pane.tabs.findIndex(t => t.id === pane.activeId),
      activePath:(pane.tabs.find(t => t.id === pane.activeId && t.kind === 'file') as FileTab | undefined)?.path,
      tabs: pane.tabs.map((tab) => tab.kind === 'file' ? { kind: 'file', path: tab.path, mode: tab.mode, mind: Boolean(tab.mind) } : tab.kind === 'mind' ? { kind: 'mind', path: tab.path } : { kind: 'graph', scope: tab.scope, focusPath: tab.focusPath })
    }));
    sessionStorage.setItem(`mindspace-tabs:${name}`, JSON.stringify(payload));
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

function rememberedNotice(message: string): string | null {
  if (message.startsWith('Welcome vault,')) return 'mindspace-hint-welcome';
  if (message.startsWith('Zip opened read-only')) return 'mindspace-hint-zip';
  if (message.startsWith('Folder upload is read-only')) return 'mindspace-hint-folder';
  return null;
}

function readWidth(key: string, fallback: number): number {
  const value = Number(localStorage.getItem(key));
  return Number.isFinite(value) && value >= 180 ? value : fallback;
}
