import { mountComponentFile } from './component-mount';
import { resolveVaultLink } from './lib/note-navigation';
import { IconComponent } from './icon.component';
import { commandIcon } from './lib/presentation';
import { mountDatabase } from './database-mount';
import { ApplicationRef, EnvironmentInjector } from '@angular/core';
import { isDatabasePath, newDatabase, serializeDatabase } from './lib/database';
import {PageTools} from './lib/file-export';
import { isNativeApp } from './lib/platform';
import {
  AfterViewInit,
  Component,
  ElementRef,
  HostListener,
  OnDestroy,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { Editor, type ChainedCommands, type JSONContent } from '@tiptap/core';
import { Selection, TextSelection, type SelectionBookmark } from '@tiptap/pm/state';
import { moveTableColumn, moveTableRow, selectedRect } from '@tiptap/pm/tables';
import {
  PAGE_COMMANDS,
  contextualPageCommands,
  pageSlashAt,
  type PageCommand,
} from './lib/editor-commands';
import { frontmatterPrefix, pageExtensions, pageMarkdown, resetEditorHistory, setPageContent } from './lib/page-editor';
import {
  BACKGROUND_COLORS,
  FONT_SIZES,
  FONTS,
  TEXT_COLORS,
  safeEditorUrl,
  sanitizeRichHtml,
} from './lib/rich-html';
import {
  basename,
  dirname,
  ensureNotePath,
  extname,
  isImagePath,
  isMarkdownPath,
  joinPath,
  stem,
} from './lib/paths';
import { parseWikiInner, resolveLinkTarget } from './lib/wikilinks';
import { extractHeadings } from './lib/markdown';
import { splitFrontmatter } from './lib/frontmatter';
import { MindMapBridge } from './mind-map.bridge';
import { PropertiesComponent } from './properties.component';
import { VaultService } from './vault.service';



type Panel =
  | 'database-link'
  | 'table-layout'
  | 'table'
  | 'style'
  | 'image'
  | 'attachment'
  | 'link'
  | 'page'
  | 'embed'
  | 'new-page'
  | 'block-ref'
  | 'tag'
  | 'template'
  | 'properties'
  | 'math'
  | 'inline-math'
  | 'mermaid'
  | 'code-block'
  | 'callout'
  | 'toggle'
  | 'inline-field'
  | 'inline-formula'
  | 'raw'
  | 'find'
  | null;
@Component({
  selector: 'app-visual-page',
  imports: [PropertiesComponent, IconComponent],
  templateUrl: './visual-page.component.html',
  styleUrl: './visual-page.component.scss',
})
export class VisualPageComponent implements AfterViewInit, OnDestroy {
  readonly heading = input<string | undefined>(undefined);
  readonly path = input.required<string>();
  readonly openLink = output<{
    target: string;
    path?: string;
    heading?: string;
    newTab?: boolean;
  }>();
  protected readonly vault = inject(VaultService);
  private readonly bridge = inject(MindMapBridge);
  private readonly appRef = inject(ApplicationRef);
  private readonly environment = inject(EnvironmentInjector);
  private readonly surface = viewChild.required<ElementRef<HTMLElement>>('surface');
  protected engine: Editor | null = null;
  protected readonly palette = signal<string | null>(null);
  protected readonly panel = signal<Panel>(null);
  protected readonly panelTitle = computed(
    () =>
      (
        ({
          raw: 'Edit source block',
          style: 'Colors and typography',
          page: 'Link to page',
          embed: 'Embed note',
          'new-page': 'Create page',
          'block-ref': 'Block reference',
          attachment: 'Files and media',
          'inline-math': 'Inline math',
          'code-block': 'Code block',
          find: 'Find and replace',
        }) as Record<string, string>
      )[this.panel() ?? ''] ?? (this.panel() ?? '').replace(/^./, (c) => c.toUpperCase()),
  );
  protected readonly value = signal('');
  protected readonly title = signal('');
  protected readonly pickerQuery = signal('');
  protected readonly number = signal(3);
  protected readonly rows = signal(3);
  protected readonly selected = signal(0);
  protected readonly error = signal('');
  protected readonly busy = signal(false);
  protected readonly selectedText = signal(false);
  protected readonly words = signal(0);
  protected readonly chars = signal(0);
  protected readonly blockMenu = signal(false);
  protected readonly currentBlock = signal('paragraph');
  protected readonly tick = signal(0);
  protected readonly colors = TEXT_COLORS;
  protected readonly backgrounds = BACKGROUND_COLORS;
  protected readonly fonts = FONTS;
  protected readonly sizes = FONT_SIZES;
  protected readonly commandIcon = commandIcon;
  protected readonly formatTools = signal(false);
  protected readonly gutter = signal<{ top: number; pos: number; below: boolean } | null>(null);
  protected readonly turnInto = signal(false);
  protected readonly toolbar = [
    'bold',
    'italic',
    'underline',
    'strike',
    'highlight',
    'code',
    'bullet',
    'numbered',
    'task',
  ];
  protected readonly results = computed(() => {
    this.tick();
    return contextualPageCommands(this.palette() ?? '', {
      inTable: Boolean(this.engine?.isActive('table')),
      canUndo: this.engine?.can().undo() ?? false,
      canRedo: this.engine?.can().redo() ?? false,
      turnInto: this.turnInto(),
    });
  });
  protected readonly items = computed(() => {
    const panel = this.panel();
    const query = this.pickerQuery().toLowerCase();
    return this.vault
      .filePaths()
      .filter((path) => {
        if (panel === 'database-link') return isDatabasePath(path);
        if (panel === 'template') return path.startsWith('Templates/') && isMarkdownPath(path);
        if (panel === 'image') return isImagePath(path);
        if (panel === 'attachment') return !isMarkdownPath(path) && !path.endsWith('.canvas');
        return isMarkdownPath(path);
      })
      .filter((path) => path.toLowerCase().includes(query))
      .sort();
  });
  protected readonly menuTop = signal(160);
  protected readonly menuLeft = signal(320);
  protected readonly menuAbove = signal(false);
  protected readonly menuHeight = signal(520);
  private loadedPath = '';
  private incoming = '';
  private prefix = '';
  private origin = crypto.randomUUID();
  private dirty = false;
  private readonly unregister = this.vault.registerEditor(
    this.origin,
    () => this.loadedPath,
    () => this.flush(),
  );
  private suppress = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private bookmark: SelectionBookmark | null = null;
  private targetPath = '';
  private slashRange: { from: number; to: number } | null = null;
  private rawTarget: { pos: number; inline: boolean } | null = null;
  private lastFocus = -1;
  private dragIndex = -1;
  private editingBlock: { pos: number; size: number; type: string } | null = null;

  constructor() {
    effect(() => {
      if (!this.panel()) return;
      requestAnimationFrame(() => {
        const dialog = this.surface()
          ?.nativeElement.closest('app-visual-page')
          ?.querySelector<HTMLElement>('[role="dialog"]');
        (
          dialog?.querySelector<HTMLElement>('input,textarea,select') ??
          dialog?.querySelector<HTMLElement>('button')
        )?.focus();
      });
    });
    effect(() => {
      this.path();
      this.vault.texts();
      this.vault.lastWrite();
      this.vault.writable();
      untracked(() => this.sync());
    });
    effect(() => {
      const heading = this.heading();
      untracked(() => {
        if (heading && this.engine) this.navigateHeading(heading);
      });
    });
    effect(() => {
      const focus = this.bridge.focusRequest();
      untracked(() => this.applyMindFocus(focus));
    });
  }
  private applyMindFocus(focus: ReturnType<MindMapBridge['focusRequest']>): void {
    const editor = this.engine;
    if (!editor || !focus || focus.path !== this.path() || focus.nonce === this.lastFocus) return;
    this.lastFocus = focus.nonce;
    let pos = 1;
    const bodyLine = Math.max(1, focus.line - this.prefix.split('\n').length + (this.prefix ? 1 : 0));
    const heading = extractHeadings(editor.getMarkdown()).filter((item) => item.line <= bodyLine).at(-1);
    if (heading)
      editor.state.doc.descendants((node, offset) => {
        if (node.type.name === 'heading' && node.textContent === heading.text) pos = offset + 1;
      });
    editor.commands.setTextSelection(pos);
    editor.commands.scrollIntoView();
  }
  ngAfterViewInit(): void {
    this.engine = new Editor({
      element: this.surface().nativeElement,
      extensions: pageExtensions({
        mountComponent:(host,path)=>mountComponentFile(host,path,this.environment,this.appRef,link=>this.openLink.emit(link)),
        mountDatabase: (host, path) =>
          mountDatabase(host, path, this.environment, this.appRef, (link) =>
            this.openLink.emit(link),
          ),
        markdownContext: () => ({
          files: this.vault.filePaths(),
          sourcePath: this.loadedPath,
          vaultName: this.vault.kind() === 'server' ? this.vault.name() : undefined,
          fieldSource: this.engine
            ? this.prefix + this.engine.getMarkdown()
            : this.vault.text(this.loadedPath),
          lookup: (path) => ({
            url: this.vault.urls()[path],
            text:
              path === this.loadedPath && this.engine
                ? this.engine.getMarkdown()
                : this.vault.text(path),
          }),
        }),
        resolveUrl: (path) =>
          this.vault.urls()[path] ??
          this.vault.urls()[resolveLinkTarget(path, this.vault.filePaths()) ?? ''] ??
          null,
        openSource: (source, pos, inline) => {
          this.remember();
          this.rawTarget = { pos, inline };
          this.value.set(source);
          this.panel.set('raw');
        },
      }),
      editable: this.vault.writable(),
      editorProps: {
        attributes: {
          class: 'visual-document',
          'data-mindspace-editor': 'true',
          role: 'textbox',
          'aria-label': 'Page content',
          'aria-multiline': 'true',
          spellcheck: 'true',
          'data-testid': 'visual-editor',
        },
        transformPastedHTML: (html) => sanitizeRichHtml(html),
        handleKeyDown: (_view, event) => this.key(event),
        handlePaste: (_view, event) => {
          const file = event.clipboardData?.files[0];
          if (!file || !this.vault.writable()) return false;
          this.remember();
          void this.upload(file);
          return true;
        },
        handleDrop: (_view, event) => {
          const file = event.dataTransfer?.files[0];
          if (file && this.vault.writable()) {
            event.preventDefault();
            const point = this.engine?.view.posAtCoords({
              left: event.clientX,
              top: event.clientY,
            });
            if (point) this.engine?.commands.setTextSelection(point.pos);
            this.remember();
            void this.upload(file);
            return true;
          }
          return false;
        },
        handleClick: (_view, _pos, event) => event.defaultPrevented || this.handleAnchor(event),
      },
      onTransaction: ({ transaction }) => {
        if (this.bookmark) this.bookmark = this.bookmark.map(transaction.mapping);
        if (this.slashRange)
          this.slashRange = {
            from: transaction.mapping.map(this.slashRange.from),
            to: transaction.mapping.map(this.slashRange.to),
          };
      },
      onUpdate: () => {
        if (this.suppress || !this.engine?.isEditable) return;
        this.dirty = true;
        this.vault.touchDirty(this.loadedPath);
        this.vault.saveState.set('saving');
        if (this.timer) clearTimeout(this.timer);
        this.timer = setTimeout(() => {
          this.timer = null;
          void this.flush();
        }, 500);
        this.publish();
      },
      onSelectionUpdate: () => this.publish(),
    });
    this.surface().nativeElement.addEventListener('click', this.captureAnchor, true);
    this.sync();
    this.publish();
    if (this.heading()) this.navigateHeading(this.heading()!);
    this.applyMindFocus(this.bridge.focusRequest());
  }
  private readonly captureAnchor = (event: MouseEvent): void => {
    if (
      event.target instanceof Element &&
      event.target.closest('a') &&
      !event.target.closest('app-database-view,app-component-file')
    ) {
      if (this.handleAnchor(event)) event.stopPropagation();
    }
  };
  private handleAnchor(event: MouseEvent): boolean {
    const a = (event.target as Element)?.closest('a');
    if (!a) return false;
    event.preventDefault();
    if (a.getAttribute('data-link-error')) {
      this.vault.error.set(a.getAttribute('data-link-error')!);
      return true;
    }
    const resolved = resolveVaultLink(a.getAttribute('href') ?? '', {
      files: this.vault.filePaths(),
      sourcePath: this.loadedPath,
      vaultName: this.vault.name(),
      origin: location.origin,
    });
    if (resolved) {
      if (resolved.invalid) this.vault.error.set('Invalid vault link');
      else this.openLink.emit({ ...resolved, newTab: event.ctrlKey || event.metaKey });
      return true;
    }
    const path = a.getAttribute('data-path');
    const target = a.getAttribute('data-href');
    if (!target && !path && a.getAttribute('data-heading')) {
      this.navigateHeading(a.getAttribute('data-heading')!);
      return true;
    }
    if (target || path)
      this.openLink.emit({
        target: target ?? path ?? '',
        path: path ?? undefined,
        heading: a.getAttribute('data-heading') ?? undefined,
        newTab: event.ctrlKey || event.metaKey,
      });
    else if (a.getAttribute('href')?.startsWith('#')) {
      this.navigateHeading(a.getAttribute('href')!.slice(1));
    } else {
      const href = a.getAttribute('href') ?? '';
      if (/^(?:https?:|mailto:|tel:|blob:)/i.test(href) && safeEditorUrl(href))
        window.open(href, '_blank', 'noopener,noreferrer');
      else this.vault.error.set('Invalid or unavailable link.');
    }
    return true;
  }

  ngOnDestroy(): void {
    this.surface().nativeElement.removeEventListener('click', this.captureAnchor, true);
    this.unregister();
    void this.flush();
    if (this.timer) clearTimeout(this.timer);
    this.engine?.destroy();
  }
  closeTransient(): boolean {
    if (!this.panel() && this.palette() === null && !this.blockMenu()) return false;
    this.close();
    this.focus();
    return true;
  }
  focus(): void {
    this.engine?.commands.focus();
  }
  async flush(): Promise<void> {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (!this.engine || !this.loadedPath || !this.dirty || !this.vault.writable()) return;
    const text = pageMarkdown(this.engine, this.prefix);
    const path = this.loadedPath;
    this.dirty = false;
    this.incoming = text;
    await this.vault.writeText(path, text, this.origin);
    if (
      this.loadedPath === path &&
      this.vault.text(path) !== text &&
      this.vault.saveState() === 'error'
    )
      this.dirty = true;
  }
  private sync(): void {
    const e = this.engine;
    if (!e) return;
    const path = this.path();
    const text = this.vault.editingText(path);
    e.setEditable(this.vault.writable(), false);
    if (
      this.loadedPath === path &&
      (this.incoming === text ||
        (this.vault.lastWrite()?.origin === this.origin && this.vault.lastWrite()?.path === path))
    )
      return;
    if (this.loadedPath === path && this.vault.lastWrite()?.origin === 'properties') {
      this.prefix = frontmatterPrefix(text);
      this.incoming = text;
      return;
    }
    if (path !== this.loadedPath) {
      void this.flush();
      this.close(false);
    }
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (
      this.loadedPath === path &&
      splitFrontmatter(text).body === splitFrontmatter(this.incoming).body
    ) {
      this.prefix = frontmatterPrefix(text);
      this.incoming = text;
      return;
    }
    if (path === this.loadedPath && this.panel()) {
      this.close(false);
      this.error.set(
        'The note changed remotely. Reopen the insert menu to choose a new insertion point.',
      );
    }
    this.prefix = frontmatterPrefix(text);
    this.loadedPath = path;
    this.incoming = text;
    this.dirty = text !== this.vault.text(path);
    this.suppress = true;
    try {
      setPageContent(e, text);
    } catch {
      e.commands.setContent(
        {
          type: 'doc',
          content: [{ type: 'vaultBlock', attrs: { source: splitFrontmatter(text).body } }],
        },
        { emitUpdate: false },
      );
      resetEditorHistory(e);
    } finally {
      this.suppress = false;
    }
    this.publish(false);
  }
  private publish(slash = true): void {
    const e = this.engine;
    if (!e) return;
    this.tick.update((n) => n + 1);
    const text = e.getText();
    this.words.set(text.match(/\S+/g)?.length ?? 0);
    this.chars.set(text.length);
    this.selectedText.set(!e.state.selection.empty);
    this.currentBlock.set(
      e.state.selection.$from.depth ? e.state.selection.$from.node(1).type.name : 'paragraph',
    );
    const $from = e.state.selection.$from;
    if (!this.suppress && $from.depth) {
      const previous = e.state.doc.cut(0, $from.before(1));
      const before = e.markdown?.serialize(previous.toJSON()) ?? '';
      this.bridge.reportCursor(
        this.loadedPath,
        this.prefix.split('\n').length + before.split('\n').length,
      );
    }
    if (
      slash &&
      !this.panel() &&
      e.isFocused &&
      e.isEditable &&
      e.state.selection.empty &&
      !e.view.composing
    ) {
      const before = $from.parent.textBetween(0, $from.parentOffset, '\n', '\ufffc');
      const match = pageSlashAt(before, e.isActive('codeBlock') || e.isActive('code'));
      if (match) {
        this.turnInto.set(false);
        this.positionMenu();
        this.palette.set(match.query);
        this.slashRange = { from: $from.start() + match.offset, to: $from.pos };
        this.targetPath = this.loadedPath;
        this.bookmark = e.state.selection.getBookmark();
        this.selected.set(0);
      } else if (this.slashRange) {
        this.palette.set(null);
        this.slashRange = null;
      }
    }
    this.refreshToc();
  }
  private key(event: KeyboardEvent): boolean {
    if (event.isComposing) return false;
    if ((event.ctrlKey || event.metaKey) && (event.key === 'End' || event.key === 'Home')) {
      const e = this.engine;
      if (!e) return false;
      const selection =
        event.key === 'End' ? Selection.atEnd(e.state.doc) : Selection.atStart(e.state.doc);
      e.view.dispatch(
        e.state.tr
          .setSelection(
            event.shiftKey
              ? TextSelection.create(e.state.doc, e.state.selection.anchor, selection.to)
              : selection,
          )
          .scrollIntoView(),
      );
      return true;
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f') {
      this.openPanel('find');
      event.preventDefault();
      return true;
    }
    if (this.palette() !== null) {
      if (event.key === 'Escape') {
        this.close();
        return true;
      }
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        this.selected.update(
          (n) =>
            (n + (event.key === 'ArrowDown' ? 1 : -1) + Math.max(1, this.results().length)) %
            Math.max(1, this.results().length),
        );
        return true;
      }
      if (event.key === 'Enter') {
        const command = this.results()[this.selected()];
        if (command) this.run(command);
        return true;
      }
    }
    return false;
  }
  @HostListener('document:pointerdown', ['$event']) protected outside(event: PointerEvent): void {
    if (this.palette() === null || !(event.target instanceof Element)) return;
    if (!event.target.closest('.command-menu, .page-tools, .visual-document')) this.close(false);
  }
  @HostListener('document:keydown', ['$event']) protected trapDialog(event: KeyboardEvent): void {
    if (event.key !== 'Tab' || !this.panel()) return;
    const dialog = this.surface()
      ?.nativeElement.closest('app-visual-page')
      ?.querySelector('[role="dialog"]');
    const items = [
      ...(dialog?.querySelectorAll<HTMLElement>(
        'button:not(:disabled),input:not(:disabled),textarea:not(:disabled),select:not(:disabled),a[href]',
      ) ?? []),
    ].filter((el) => el.getClientRects().length);
    const first = items[0],
      last = items.at(-1);
    if (!first || !last) return;
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }
  @HostListener('document:keydown.escape') protected escape(): void {
    if (this.panel() || this.palette() !== null || this.blockMenu()) this.close();
  }
  protected read(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }
  protected label(id: string): string {
    return PAGE_COMMANDS.find((c) => c.id === id)?.label ?? id;
  }
  protected active(id: string): boolean {
    this.tick();
    return Boolean(
      this.engine?.isActive(
        (
          { bullet: 'bulletList', numbered: 'orderedList', task: 'taskList' } as Record<
            string,
            string
          >
        )[id] ?? id,
      ),
    );
  }
  protected available(command: PageCommand): boolean {
    this.tick();
    if (['find', 'export', 'print'].includes(command.id)) return true;
    if (!this.engine?.isEditable) return false;
    if (/^(row-|column-|table-)/.test(command.id)) return this.engine.isActive('table');
    if (command.id === 'undo') return this.engine.can().undo();
    if (command.id === 'redo') return this.engine.can().redo();
    return true;
  }
  protected remember(): void {
    if (!this.engine) return;
    this.bookmark = this.engine.state.selection.getBookmark();
    this.targetPath = this.loadedPath;
  }
  protected menuKey(event: KeyboardEvent): void {
    if (this.key(event)) event.preventDefault();
  }
  @HostListener('window:resize')
  protected repositionMenu(): void {
    if (this.palette() !== null) this.positionMenu();
  }
  private positionMenu(): void {
    const e = this.engine;
    if (!e) return;
    const rect = e.view.coordsAtPos(e.state.selection.from);
    const inset = 8;
    const viewportHeight = window.innerHeight;
    const belowTop = Math.max(inset, rect.bottom + inset);
    const aboveBottom = Math.min(viewportHeight - inset, rect.top - inset);
    const below = viewportHeight - inset - belowTop;
    const above = aboveBottom - inset;
    const preferredHeight = Math.min(0.6 * viewportHeight, 520);
    const openAbove = below < preferredHeight && above > below;

    this.menuAbove.set(openAbove);
    this.menuTop.set(openAbove ? aboveBottom : belowTop);
    this.menuHeight.set(Math.max(0, openAbove ? above : below));
    this.menuLeft.set(Math.max(inset, Math.min(rect.left, window.innerWidth - 340 - inset)));
  }
  showInsert(): void {
    this.turnInto.set(false);
    this.positionMenu();
    this.remember();
    this.slashRange = null;
    this.palette.set('');
    this.selected.set(0);
  }
  /** B-07: Turn Into sits at the caret block and lists only in-place conversions. */
  showTurnInto(): void {
    this.positionMenu();
    this.remember();
    this.slashRange = null;
    this.turnInto.set(true);
    this.palette.set('');
    this.selected.set(0);
  }
  protected openPanel(panel: Panel): void {
    this.remember();
    this.value.set('');
    this.title.set('');
    this.pickerQuery.set('');
    this.error.set('');
    this.panel.set(panel);
    this.palette.set(null);
  }
  protected close(restoreFocus = true): void {
    this.turnInto.set(false);
    this.panel.set(null);
    this.palette.set(null);
    this.blockMenu.set(false);
    this.bookmark = null;
    this.slashRange = null;
    this.rawTarget = null;
    this.editingBlock = null;
    this.error.set('');
    if (restoreFocus) this.engine?.commands.focus();
  }
  private chain(): ChainedCommands | null {
    const e = this.engine;
    if (!e || !e.isEditable || (this.targetPath && this.targetPath !== this.loadedPath))
      return null;
    try {
      if (this.bookmark)
        e.view.dispatch(e.state.tr.setSelection(this.bookmark.resolve(e.state.doc)));
    } catch {
      this.error.set('The insertion point changed. Select a block and try again.');
      return null;
    }
    const chain = e.chain().focus();
    if (this.slashRange) chain.deleteRange(this.slashRange);
    this.slashRange = null;
    this.bookmark = null;
    return chain;
  }
  executeId(id: string): void {
    const command = PAGE_COMMANDS.find((c) => c.id === id);
    if (command) this.run(command);
  }
  protected slashGroup(category: string): string {
    if (category === 'Text' || category === 'Lists' || category === 'Tables') return 'Basic blocks';
    if (category === 'Mindspace') return 'Mindspace';
    if (category === 'Media') return 'Media';
    return 'Advanced';
  }
  protected run(command: PageCommand): void {
    if (!this.available(command)) return;
    if (!this.bookmark) this.remember();
    this.turnInto.set(false);
    this.palette.set(null);
    this.error.set('');
    const action = command.action ?? command.id;
    if (action === 'database') {
      void this.createDatabase();
      return;
    }
    if (action === 'inline-field' || action === 'inline-formula') {
      if (action === 'inline-field') {
        this.value.set('Price');
        this.title.set('25');
      } else {
        this.value.set('prop("Total")');
        this.title.set('');
      }
      this.panel.set(action);
      return;
    }
    if (action === 'mindspace-link') {
      this.insertMarkdown(String(command.value ?? ''));
      return;
    }

    if (
      [
        'database-link',
        'style',
        'table-layout',
        'table',
        'image',
        'attachment',
        'link',
        'page',
        'embed',
        'new-page',
        'block-ref',
        'tag',
        'template',
        'properties',
        'math',
        'inline-math',
        'mermaid',
        'code-block',
        'callout',
        'toggle',
        'find',
      ].includes(action)
    ) {
      if (action === 'image') this.number.set(400);
      if (action === 'table-layout') {this.rows.set(0);this.number.set(180);this.openPanel('table-layout');this.value.set('wrap');return;}
      if (action === 'table') {
        this.number.set(3);
        this.rows.set(3);
      }
      if (action === 'properties') {
        const path = this.loadedPath;
        void this.flush().then(() => {
          if (this.loadedPath === path) this.panel.set('properties');
        });
        return;
      }
      this.value.set(
        action === 'math' ? 'E = mc^2' : action === 'mermaid' ? 'graph LR\n  A --> B' : '',
      );
      this.title.set('');
      this.pickerQuery.set('');
      this.panel.set(action as Panel);
      if (action === 'properties') void this.flush();
      return;
    }
    if (action === 'export') {
      void this.download();
      return;
    }
    if (action === 'print') {
      void this.print();
      return;
    }
    const chain = this.chain();
    if (!chain) return;
    const toggles: Record<string, () => ChainedCommands> = {
      bold: () => chain.toggleBold(),
      italic: () => chain.toggleItalic(),
      underline: () => chain.toggleUnderline(),
      strike: () => chain.toggleStrike(),
      highlight: () => chain.toggleHighlight(),
      code: () => chain.toggleCode(),
      subscript: () => chain.toggleSubscript(),
      superscript: () => chain.toggleSuperscript(),
      bullet: () => chain.toggleBulletList(),
      numbered: () => chain.toggleOrderedList(),
      task: () => chain.toggleTaskList(),
      quote: () => chain.toggleBlockquote(),
      undo: () => chain.undo(),
      redo: () => chain.redo(),
    };
    if (toggles[action]) toggles[action]().run();
    else if (action === 'paragraph') chain.setParagraph().run();
    else if (action === 'heading')
      chain.setHeading({ level: command.value as 1 | 2 | 3 | 4 | 5 | 6 }).run();
    else if (action === 'divider') chain.setHorizontalRule().run();
    else if (action === 'clear') chain.unsetAllMarks().clearNodes().run();
    else if (action === 'date' || action === 'time')
      chain
        .insertContent(
          action === 'date'
            ? new Date().toLocaleDateString('en-CA')
            : new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        )
        .run();
    else if (action === 'toc')
      chain.insertContent({ type: 'vaultBlock', attrs: { source: '<!--mindspace:toc-->' } }).run();
    else if (action === 'columns')
      chain
        .insertContent({
          type: 'pageColumns',
          attrs: { count: command.value },
          content: Array.from({ length: Number(command.value) }, () => ({
            type: 'pageColumn',
            content: [{ type: 'paragraph' }],
          })),
        })
        .run();
    else if (/^(row-|column-|table-)/.test(action)) this.tableAction(action, chain);
    this.engine?.view.focus();
    this.publish(false);
  }
  private async createDatabase(): Promise<void> {
    const path = this.loadedPath;
    const file = joinPath(
      dirname(path),
      `Database ${crypto.randomUUID().slice(0, 8)}.database.json`,
    );
    await this.vault.createFile(file, serializeDatabase(newDatabase('New database')));
    if (this.loadedPath !== path || !this.vault.filePaths().includes(file)) return;
    this.insertMarkdown(`[[${file}|New database]]`);
    await this.flush();
    this.openLink.emit({ target: file, path: file });
  }
  protected hoverBlock(event: MouseEvent): void {
    const root = this.engine?.view.dom;
    let block = event.target instanceof HTMLElement ? event.target : null;
    if (this.dragIndex >= 0 || !root || !block || !root.contains(block)) return;
    if (block.closest('app-database-view,app-component-file')) {
      this.clearGutter();
      return;
    }
    while (block.parentElement && block.parentElement !== root) block = block.parentElement;
    if (block === root) return;
    try {
      const at = this.engine!.view.posAtDOM(block, 0),
        resolved = this.engine!.state.doc.resolve(at);
      const pos = resolved.depth ? resolved.before(1) : at;
      const section = this.surface().nativeElement.closest('.page-editor')!.getBoundingClientRect();
      const rect = block.getBoundingClientRect();
      this.gutter.set({
        pos,
        top: rect.top - section.top,
        below: event.clientY >= rect.top + rect.height / 2,
      });
    } catch {
      this.gutter.set(null);
    }
  }
  protected clearGutter(): void {
    if (this.dragIndex < 0) this.gutter.set(null);
  }
  protected gutterAction(insert: boolean): void {
    const gutter = this.gutter(),
      e = this.engine;
    if (!gutter || !e?.isEditable) return;
    const node = e.state.doc.nodeAt(gutter.pos);
    if (!node) return;
    if (insert) {
      const at = gutter.below ? gutter.pos + node.nodeSize : gutter.pos;
      e.chain()
        .focus()
        .insertContentAt(at, { type: 'paragraph' })
        .setTextSelection(at + 1)
        .run();
      this.showInsert();
    } else {
      if (node.isTextblock) e.commands.setTextSelection(gutter.pos + 1);
      else e.commands.setNodeSelection(gutter.pos);
      this.blockMenu.set(true);
      this.publish(false);
    }
  }
  private tableAction(action: string, chain: ChainedCommands): void {
    const actions: Record<string, () => ChainedCommands> = {
      'row-before': () => chain.addRowBefore(),
      'row-after': () => chain.addRowAfter(),
      'row-delete': () => chain.deleteRow(),
      'column-before': () => chain.addColumnBefore(),
      'column-after': () => chain.addColumnAfter(),
      'column-delete': () => chain.deleteColumn(),
      'table-header': () => chain.toggleHeaderRow(),
      'table-delete': () => chain.deleteTable(),
    };
    if (actions[action]) {
      actions[action]().run();
      return;
    }
    const e = this.engine!;
    chain.run();
    try {
      const rect = selectedRect(e.state);
      const isRow = action.startsWith('row');
      const from = isRow ? rect.top : rect.left;
      const to = from + (['row-up', 'column-left'].includes(action) ? -1 : 1);
      if (to < 0 || to >= (isRow ? rect.map.height : rect.map.width)) return;
      (isRow ? moveTableRow : moveTableColumn)({ from, to })(e.state, e.view.dispatch);
    } catch {
      this.error.set('Select a table cell first.');
    }
  }
  insertMarkdown(markdown: string): void {
    const chain = this.chain();
    const parsed = this.engine?.markdown?.parse(markdown);
    if (chain && parsed) chain.insertContent(parsed.content ?? []).run();
    this.panel.set(null);
    this.publish(false);
  }
  protected async submit(): Promise<void> {
    const panel = this.panel();
    const value = this.value().trim();
    this.error.set('');
    if (panel === 'table-layout') {
      const e=this.engine;if(!e?.isActive('table')){this.error.set('Select a table cell first.');return;}
      const $from=e.state.selection.$from;let tableDepth=$from.depth;while(tableDepth>0&&$from.node(tableDepth).type.name!=='table')tableDepth--;
      if(!tableDepth)return;
      const tr=e.state.tr;const table=$from.node(tableDepth),tablePos=$from.before(tableDepth);
      tr.setNodeMarkup(tablePos,undefined,{...table.attrs,layoutWrap:this.value()!=='nowrap'});
      let rowDepth=$from.depth;while(rowDepth>tableDepth&&$from.node(rowDepth).type.name!=='tableRow')rowDepth--;
      if(rowDepth>tableDepth)tr.setNodeMarkup($from.before(rowDepth),undefined,{...$from.node(rowDepth).attrs,layoutHeight:this.rows()?Math.min(1200,Math.max(32,this.rows())):null});
      let cellDepth=$from.depth;while(cellDepth>tableDepth&&!['tableCell','tableHeader'].includes($from.node(cellDepth).type.name))cellDepth--;
      if(cellDepth>tableDepth){const cell=$from.node(cellDepth);tr.setNodeMarkup($from.before(cellDepth),undefined,{...cell.attrs,colwidth:this.number()?[Math.min(1200,Math.max(70,this.number()))]:null});}
      e.view.dispatch(tr);this.publish(false);
    } else if (panel === 'table') {
      this.chain()
        ?.insertTable({
          rows: Math.max(1, Math.min(30, this.rows())),
          cols: Math.max(1, Math.min(12, this.number())),
          withHeaderRow: true,
        })
        .run();
    } else if (panel === 'link') {
      if (!value || !safeEditorUrl(value)) {
        this.error.set('Enter a safe web address or relative link.');
        return;
      }
      const chain = this.chain();
      if (this.engine?.state.selection.empty)
        chain
          ?.insertContent({
            type: 'text',
            text: this.title() || value,
            marks: [{ type: 'link', attrs: { href: value } }],
          })
          .run();
      else chain?.extendMarkRange('link').setLink({ href: value }).run();
    } else if (panel === 'image' || panel === 'attachment') {
      if (!value || !safeEditorUrl(value)) {
        this.error.set('Choose a file or enter an https URL.');
        return;
      }
      await this.insertMedia(value, panel === 'image');
    } else if (panel === 'inline-field') {
      const name = value.trim();
      if (!name || name.includes('::') || /[\r\n]/.test(name)) {
        this.error.set('Enter a field name without "::".');
        return;
      }
      this.chain()?.insertContent(`${name}:: ${this.title().trim()}`).run();
    } else if (panel === 'inline-formula') {
      const expression = value.trim();
      if (!expression || /[\r\n]/.test(expression)) {
        this.error.set('Enter a formula expression.');
        return;
      }
      this.chain()?.insertContent(`{{= ${expression} }}`).run();
    } else if (panel === 'tag') {
      if (!/^#?[\p{L}\p{N}_/-]+$/u.test(value)) {
        this.error.set('Use a tag name without spaces.');
        return;
      }
      this.chain()
        ?.insertContent(`#${value.replace(/^#/, '')} `)
        .run();
    } else if (panel === 'new-page') {
      if (!value) {
        this.error.set('Enter a page title.');
        return;
      }
      const path = ensureNotePath(
        joinPath(dirname(this.loadedPath), value.replace(/[\\/:*?"<>|]/g, '-')),
      );
      if (this.vault.filePaths().includes(path)) {
        this.error.set('A page with this name already exists.');
        return;
      }
      const previousPath = this.loadedPath;
      await this.vault.createFile(path, `# ${stem(path)}\n\n`);
      if (previousPath !== this.loadedPath) return;
      this.insertReference(path, false);
    } else if (panel === 'code-block')
      this.replacingChain('codeBlock')
        ?.insertContent({
          type: 'codeBlock',
          attrs: { language: value || null },
          content: [{ type: 'text', text: this.title() || 'Write code here' }],
        })
        .run();
    else if (panel === 'math' || panel === 'mermaid' || panel === 'inline-math') {
      if (!value) {
        this.error.set('Enter some content.');
        return;
      }
      this.chain()
        ?.insertContent({
          type: panel === 'inline-math' ? 'vaultInline' : 'vaultBlock',
          attrs: {
            source:
              panel === 'math'
                ? `$$\n${value}\n$$`
                : panel === 'mermaid'
                  ? `\`\`\`mermaid\n${value}\n\`\`\``
                  : `$${value}$`,
          },
        })
        .run();
    } else if (panel === 'callout' || panel === 'toggle') {
      const type = panel === 'callout' ? 'callout' : 'toggleBlock';
      if (this.engine?.isActive(type) && !this.slashRange) {
        this.chain()
          ?.updateAttributes(type, {
            title: this.title() || (panel === 'callout' ? 'Note' : 'Toggle'),
            ...(panel === 'callout' ? { type: value || 'note' } : {}),
          })
          .run();
        this.panel.set(null);
        return;
      }
      this.chain()
        ?.insertContent({
          type: panel === 'callout' ? 'callout' : 'toggleBlock',
          attrs:
            panel === 'callout'
              ? {
                  title: this.title() || 'Note',
                  type: ['note', 'tip', 'warning', 'important', 'todo', 'info'].includes(value)
                    ? value
                    : 'note',
                }
              : { title: this.title() || 'Toggle' },
          content: [{ type: 'paragraph' }],
        })
        .run();
    } else if (panel === 'raw') {
      const target = this.rawTarget;
      if (!target || !this.engine || this.targetPath !== this.loadedPath) return;
      const node = this.engine.state.doc.nodeAt(target.pos);
      if (!node) return;
      this.engine
        .chain()
        .focus()
        .deleteRange({ from: target.pos, to: target.pos + node.nodeSize })
        .insertContent({
          type: target.inline ? 'vaultInline' : 'vaultBlock',
          attrs: { source: this.value() },
        })
        .run();
    } else if (panel === 'block-ref') {
      if (!value) {
        this.error.set('Choose a note and enter its block ID.');
        return;
      }
      this.insertReference(value, false);
    } else return;
    this.panel.set(null);
    this.bookmark = null;
    this.slashRange = null;
    this.publish(false);
  }
  protected async pick(path: string): Promise<void> {
    if (this.panel() === 'template') {
      const template = splitFrontmatter(this.vault.text(path))
        .body.replaceAll('{{date}}', new Date().toLocaleDateString('en-CA'))
        .replaceAll(
          '{{time}}',
          new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        )
        .replaceAll('{{title}}', stem(this.loadedPath));
      this.insertMarkdown(template);
    } else if (this.panel() === 'image' || this.panel() === 'attachment') {
      await this.insertMedia(path, this.panel() === 'image');
      this.panel.set(null);
    } else if (this.panel() === 'block-ref') this.value.set(`${path.replace(/\.md$/i, '')}#^`);
    else {
      this.insertReference(path, this.panel() === 'embed' || this.panel() === 'database-link');
      this.panel.set(null);
    }
  }
  private insertReference(path: string, embed: boolean): void {
    const target = path.replace(/\.md$/i, '') + (this.value().startsWith('#') ? this.value() : '');
    const alias = this.title() ? `|${this.title()}` : '';
    this.chain()
      ?.insertContent({
        type: 'vaultInline',
        attrs: { source: `${embed ? '!' : ''}[[${target}${alias}]]` },
      })
      .run();
  }
  private replacingChain(type: string): ChainedCommands | null {
    const chain = this.chain();
    if (this.editingBlock?.type === type)
      chain?.deleteRange({
        from: this.editingBlock.pos,
        to: this.editingBlock.pos + this.editingBlock.size,
      });
    this.editingBlock = null;
    return chain;
  }
  private async insertMedia(path: string, image: boolean): Promise<void> {
    const previous = this.loadedPath;
    const vaultPath = this.vault.filePaths().includes(path)
      ? path
      : resolveLinkTarget(path, this.vault.filePaths());
    if (vaultPath) await this.vault.ensureUrl(vaultPath);
    if (previous !== this.loadedPath) return;
    if (image)
      this.replacingChain('image')
        ?.insertContent({
          type: 'image',
          attrs: {
            src: vaultPath ?? path,
            alt: basename(path),
            title: this.title(),
            width: this.number() > 0 ? Math.max(80, Math.min(1600, this.number())) : 400,
            caption: this.title(),
          },
        })
        .run();
    else {
      const ext = extname(path);
      const kind =
        ext === '.pdf'
          ? 'pdf'
          : ['.mp3', '.m4a', '.ogg', '.wav'].includes(ext)
            ? 'audio'
            : ['.mp4', '.webm', '.mov'].includes(ext)
              ? 'video'
              : 'file';
      this.chain()
        ?.insertContent({ type: 'vaultMedia', attrs: { path: vaultPath ?? path, kind } })
        .run();
    }
  }
  protected fileChanged(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (file) void this.upload(file);
    input.value = '';
  }
  private async upload(file: File): Promise<void> {
    if (!this.engine?.isEditable || this.busy()) return;
    if (!this.bookmark) this.remember();
    const previous = this.loadedPath;
    this.busy.set(true);
    this.error.set('');
    try {
      const path = await this.vault.attachFile(file);
      if (previous !== this.loadedPath) return;
      await this.insertMedia(path, isImagePath(path));
      this.panel.set(null);
    } catch (error) {
      this.error.set(error instanceof Error ? error.message : 'Could not upload that file.');
    } finally {
      this.busy.set(false);
    }
  }
  protected style(kind: string, value: string): void {
    const chain = this.chain();
    if (!chain) return;
    if (kind === 'color') value ? chain.setColor(value).run() : chain.unsetColor().run();
    if (kind === 'background')
      value ? chain.setBackgroundColor(value).run() : chain.unsetBackgroundColor().run();
    if (kind === 'font') chain.setFontFamily(value).run();
    if (kind === 'size') chain.setFontSize(value).run();
    if (kind === 'align') chain.setTextAlign(value).run();
    this.remember();
    this.publish(false);
  }
  protected blockSettings(): void {
    const e = this.engine;
    if (!e) return;
    this.remember();
    const node =
      e.state.selection instanceof TextSelection
        ? e.state.selection.$from.node(1)
        : e.state.doc.nodeAt(e.state.selection.from);
    if (!node) return;
    const type = node.type.name;
    this.editingBlock = {
      pos:
        e.state.selection instanceof TextSelection
          ? e.state.selection.$from.before(1)
          : e.state.selection.from,
      size: node.nodeSize,
      type,
    };
    if (type === 'image') {
      this.panel.set('image');
      this.value.set(node.attrs['src']);
      this.title.set(node.attrs['caption'] ?? '');
      this.number.set(node.attrs['width'] ?? 400);
    } else if (type === 'toggleBlock' || type === 'callout') {
      this.panel.set(type === 'callout' ? 'callout' : 'toggle');
      this.title.set(node.attrs['title']);
      this.value.set(node.attrs['type'] ?? '');
    } else if (type === 'codeBlock') {
      this.panel.set('code-block');
      this.value.set(node.attrs['language'] ?? '');
      this.title.set(node.textContent);
    } else if (type === 'vaultBlock' || type === 'vaultInline') {
      this.rawTarget = {
        pos:
          e.state.selection instanceof TextSelection
            ? e.state.selection.$from.before(1)
            : e.state.selection.from,
        inline: type === 'vaultInline',
      };
      this.value.set(node.attrs['source']);
      this.panel.set('raw');
    } else this.showInsert();
    this.blockMenu.set(false);
  }
  protected blockAction(action: string): void {
    const e = this.engine;
    if (!e?.isEditable || !e.state.selection.$from.depth) return;
    const $from = e.state.selection.$from;
    const pos = $from.before(1);
    const node = $from.node(1);
    if (action === 'delete') e.commands.deleteRange({ from: pos, to: pos + node.nodeSize });
    if (action === 'duplicate') e.commands.insertContentAt(pos + node.nodeSize, node.toJSON());
    if (action === 'before' || action === 'after')
      e.commands.insertContentAt(action === 'before' ? pos : pos + node.nodeSize, {
        type: 'paragraph',
      });
    if (action === 'up' || action === 'down')
      this.moveBlock($from.index(0), $from.index(0) + (action === 'up' ? -1 : 1));
    if (action === 'indent')
      e.chain()
        .focus()
        .sinkListItem(e.isActive('taskList') ? 'taskItem' : 'listItem')
        .run();
    if (action === 'outdent')
      e.chain()
        .focus()
        .liftListItem(e.isActive('taskList') ? 'taskItem' : 'listItem')
        .run();
    this.blockMenu.set(false);
    this.publish(false);
  }
  private moveBlock(from: number, to: number): void {
    const e = this.engine;
    if (!e || to < 0 || to >= e.state.doc.childCount || from === to) return;
    const children: JSONContent[] = [];
    e.state.doc.forEach((node) => children.push(node.toJSON()));
    const [moved] = children.splice(from, 1);
    children.splice(to, 0, moved);
    // A single ProseMirror transaction keeps reordering undoable without resetting history.
    const doc = e.schema.nodeFromJSON({ type: 'doc', content: children });
    const tr = e.state.tr.replaceWith(0, e.state.doc.content.size, doc.content);
    let position = 1;
    for (let i = 0; i < to; i++) position += doc.child(i).nodeSize;
    tr.setSelection(Selection.near(tr.doc.resolve(Math.min(position, tr.doc.content.size))));
    e.view.dispatch(tr.scrollIntoView());
  }
  protected dragStart(event: DragEvent): void {
    const editor = this.engine;
    const gutter = this.gutter();
    if (!editor?.isEditable || !gutter || !event.dataTransfer) {
      event.preventDefault();
      return;
    }
    this.dragIndex = editor.state.doc.resolve(gutter.pos).index(0);
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('application/x-mindspace-block', String(this.dragIndex));
  }
  protected dropBlock(event: DragEvent): void {
    const editor = this.engine;
    if (this.dragIndex < 0 || !editor?.isEditable ||
        !event.dataTransfer?.types.includes('application/x-mindspace-block')) return;
    event.preventDefault();
    event.stopPropagation();

    const point = editor.view.posAtCoords({ left: event.clientX, top: event.clientY });
    if (point) {
      const target = Math.min(editor.state.doc.resolve(point.pos).index(0), editor.state.doc.childCount - 1);
      this.moveBlock(this.dragIndex, target);
    }
    this.dragEnd();
  }
  protected dragEnd(): void {
    this.dragIndex = -1;
    this.clearGutter();
  }
  protected dragOver(event: DragEvent): void {
    if (this.dragIndex < 0 || !event.dataTransfer?.types.includes('application/x-mindspace-block')) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
  }
  protected findNext(replace = false, all = false): void {
    const e = this.engine;
    const needle = this.value();
    if (!e || !needle) return;
    const matches: { from: number; to: number }[] = [];
    e.state.doc.descendants((node, pos) => {
      if (!node.isTextblock) return;
      const haystack = node.textBetween(0, node.content.size, '', '\ufffc').toLowerCase();
      let index = haystack.indexOf(needle.toLowerCase());
      while (index >= 0) {
        matches.push({ from: pos + 1 + index, to: pos + 1 + index + needle.length });
        index = haystack.indexOf(needle.toLowerCase(), index + Math.max(1, needle.length));
      }
    });
    if (!matches.length) {
      this.error.set('No matches.');
      return;
    }
    this.error.set(`${matches.length} matches`);
    if (all && e.isEditable) {
      const tr = e.state.tr;
      for (const m of matches.reverse()) tr.insertText(this.title(), m.from, m.to);
      e.view.dispatch(tr);
      return;
    }
    const match =
      (replace
        ? matches.find((m) => m.from === e.state.selection.from && m.to === e.state.selection.to)
        : undefined) ??
      matches.find((m) => m.from >= e.state.selection.to) ??
      matches[0];
    if (replace && e.isEditable) e.chain().insertContentAt(match, this.title()).run();
    else e.chain().setTextSelection(match).scrollIntoView().run();
  }
  private refreshToc(): void {
    const e = this.engine;
    if (!e) return;
    const headings: { title: string; pos: number }[] = [];
    e.state.doc.descendants((node, pos) => {
      if (node.type.name === 'heading') headings.push({ title: node.textContent, pos: pos + 1 });
    });
    for (const block of e.view.dom.querySelectorAll<HTMLElement>('[data-page-toc]')) {
      block.replaceChildren();
      const title = document.createElement('strong');
      title.textContent = 'Contents';
      block.append(title);
      for (const h of headings) {
        const button = document.createElement('button');
        button.textContent = h.title;
        button.type = 'button';
        button.addEventListener('click', () =>
          e.chain().focus().setTextSelection(h.pos).scrollIntoView().run(),
        );
        block.append(button);
      }
    }
  }
  private navigateHeading(slug: string): void {
    const e = this.engine;
    if (!e) return;
    e.state.doc.descendants((node, pos) => {
      if (
        slug.startsWith('^')
          ? node.type.name === 'vaultInline' && node.attrs['source'] === slug
          : node.type.name === 'heading' &&
            node.textContent.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-') ===
              slug.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-')
      )
        e.chain()
          .focus()
          .setTextSelection(pos + 1)
          .scrollIntoView()
          .run();
    });
  }
  private async download(): Promise<void> {
    if (!this.engine) return;
    const text = pageMarkdown(this.engine, this.prefix),
      name = basename(this.loadedPath);
    try {
      if (isNativeApp()) {
        await PageTools.exportMarkdown({ name, text });
        return;
      }
      const url = URL.createObjectURL(new Blob([text], { type: 'text/markdown' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      this.error.set('Could not export this note.');
    }
  }
  private async print(): Promise<void> {
    await this.flush();
    const root = this.surface().nativeElement.closest('app-visual-page');
    root?.classList.add('printing-page');
    try {
      if (isNativeApp()) await PageTools.print({ name: stem(this.loadedPath) });
      else window.print();
    } catch {
      this.error.set('Printing is unavailable on this device.');
    } finally {
      root?.classList.remove('printing-page');
    }
  }
}
