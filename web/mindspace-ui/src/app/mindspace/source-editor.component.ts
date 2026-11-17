import { afterNextRender, Component, effect, ElementRef, inject, input, OnDestroy, output, untracked, viewChild } from '@angular/core';
import { autocompletion, type CompletionContext } from '@codemirror/autocomplete';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { markdown } from '@codemirror/lang-markdown';
import { bracketMatching, defaultHighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { highlightSelectionMatches, searchKeymap } from '@codemirror/search';
import { Compartment, EditorState, RangeSetBuilder, type Extension, type Transaction } from '@codemirror/state';
import { Decoration, EditorView, ViewPlugin, WidgetType, drawSelection, keymap, lineNumbers, placeholder, type DecorationSet, type ViewUpdate } from '@codemirror/view';
import { MindMapBridge } from './mind-map.bridge';
import { isImagePath } from './lib/paths';
import { frontmatterPrefix } from './lib/page-editor';
import { PAGE_COMMANDS } from './lib/editor-commands';
import { slashAt } from './lib/slash-commands';
import { parseWikiInner, resolveLinkTarget } from './lib/wikilinks';
import { VaultService } from './vault.service';

type Span = { from: number; to: number; deco: Decoration; point: boolean };

class WikiWidget extends WidgetType {
  constructor(
    readonly label: string,
    readonly href: string,
    readonly heading: string | undefined,
    readonly unresolved: boolean
  ) {
    super();
  }

  override eq(other: WidgetType): boolean {
    return other instanceof WikiWidget && other.label === this.label && other.href === this.href && other.unresolved === this.unresolved;
  }

  toDOM(): HTMLElement {
    const link = document.createElement('a');
    link.className = `internal-link${this.unresolved ? ' is-unresolved' : ''}`;
    link.textContent = this.label;
    link.href = '#';
    link.dataset['href'] = this.href;
    if (this.heading) link.dataset['heading'] = this.heading;
    return link;
  }

  override ignoreEvent(): boolean {
    return false;
  }
}

class ImageWidget extends WidgetType {
  constructor(
    readonly src: string | null,
    readonly name: string,
    readonly width?: number
  ) {
    super();
  }

  override eq(other: WidgetType): boolean {
    return other instanceof ImageWidget && other.src === this.src && other.name === this.name && other.width === this.width;
  }

  toDOM(): HTMLElement {
    if (!this.src) {
      const missing = document.createElement('span');
      missing.className = 'media-missing';
      missing.innerHTML = `<span>${escapeText(this.name)}</span><small>Not in this vault</small>`;
      return missing;
    }
    const image = document.createElement('img');
    image.src = this.src;
    image.alt = this.name;
    image.className = 'cm-live-image';
    if (this.width) image.style.width = `${this.width}px`;
    return image;
  }
}

class TaskWidget extends WidgetType {
  constructor(readonly checked: boolean) {
    super();
  }

  override eq(other: WidgetType): boolean {
    return other instanceof TaskWidget && other.checked === this.checked;
  }

  toDOM(): HTMLElement {
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.className = 'task-box';
    box.checked = this.checked;
    return box;
  }

  override ignoreEvent(): boolean {
    return false;
  }
}

@Component({
  selector: 'app-source-editor',
  template: `<div #host class="cm-host" data-testid="editor"></div>`
})
export class SourceEditorComponent implements OnDestroy {
  readonly path = input.required<string>();
  readonly mode = input<'live' | 'source'>('live');
  readonly mobileSlash = input(false);
  readonly openLink = output<{ target: string; path?: string; heading?: string; newTab?: boolean }>();
  readonly slash = output<{ query: string; from: number } | null>();

  private readonly host = viewChild.required<ElementRef<HTMLElement>>('host');
  private readonly vault = inject(VaultService);
  private readonly bridge = inject(MindMapBridge);
  private readonly origin = crypto.randomUUID();
  private view: EditorView | null = null;
  private readonly unregister = this.vault.registerEditor(this.origin, () => this.loadedPath, () => this.flush());
  private loadedPath = '';
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly preview = new Compartment();
  private readonly gutter = new Compartment();
  private readonly focusMark = new Compartment();
  private readonly cursorPath = { current: '' };
  private quietCursor = false;
  private revealedNonce = -1;
  private suppress = false;

  constructor() {
    afterNextRender(() => this.mount());
    effect(() => {
      this.path();
      this.mode();
      this.vault.texts();
      this.vault.urls();
      this.vault.lastWrite();
      untracked(() => this.sync());
    });
    effect(() => {
      const request = this.bridge.focusRequest();
      this.path();
      untracked(() => {
        if (!request || request.path !== this.path()) return;
        this.applyFocus(false);
      });
    });
  }

  ngOnDestroy(): void {
    this.unregister();
    if (this.saveTimer) this.flush();
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.view?.destroy();
  }

  flush(): Promise<void> {
    if (!this.view) return Promise.resolve();
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = null;
    const text = this.view.state.doc.toString();
    if (text === this.vault.text(this.path())) return Promise.resolve();
    return this.vault.writeText(this.path(), text, this.origin);
  }

  focus(): void {
    this.view?.focus();
  }

  applySlash(insert: string, from: number): void {
    if (!this.vault.writable()) return;
    const view = this.view;
    if (!view) return;
    const to = Math.max(from, view.state.selection.main.head);
    view.dispatch({
      changes: { from, to, insert },
      selection: { anchor: from + insert.length }
    });
    view.focus();
    this.slash.emit(null);
  }

  format(kind: 'bold' | 'italic' | 'link' | 'h2' | 'list' | 'task' | 'quote' | 'code'): void {
    if (!this.vault.writable()) return;
    const view = this.view;
    if (!view) return;
    if (kind === 'bold') wrapSelection(view, '**');
    else if (kind === 'italic') wrapSelection(view, '*');
    else if (kind === 'link') wrapSelection(view, '[[', ']]');
    else if (kind === 'code') wrapSelection(view, '`');
    else {
      const line = view.state.doc.lineAt(view.state.selection.main.from);
      const prefix = kind === 'h2' ? '## ' : kind === 'list' ? '- ' : kind === 'task' ? '- [ ] ' : '> ';
      view.dispatch({ changes: { from: line.from, insert: prefix } });
    }
    view.focus();
  }

  private mount(): void {
    const parent = this.host().nativeElement;
    this.cursorPath.current = this.path();
    this.view = new EditorView({
      parent,
      state: this.createState(this.vault.editingText(this.path())),
      dispatchTransactions: (transactions: readonly Transaction[], view: EditorView) => {
        view.update(transactions);
        if (!this.suppress && transactions.some((transaction) => transaction.docChanged)) {
          this.vault.touchDirty(this.path());
          this.queueSave(view.state.doc.toString());
        }
      }
    });
    this.loadedPath = this.path();
    this.applyFocus(false);
  }

  private sync(): void {
    const view = this.view;
    if (!view) return;
    const path = this.path();
    this.cursorPath.current = path;
    const text = this.vault.text(path);
    const write = this.vault.lastWrite();
    const mode = this.mode();
    const external = write?.path === path && write.origin !== this.origin;
    if (this.loadedPath === path && write?.path === path && write.origin === 'properties') {
      const previous = frontmatterPrefix(view.state.doc.toString()), next = frontmatterPrefix(text);
      if (previous !== next) { this.suppress = true; try { view.dispatch({ changes: { from: 0, to: previous.length, insert: next } }); } finally { this.suppress = false; } }
      return;
    }
    if (external && this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    this.suppress = true;
    let replaced = false;
    try {
      view.dispatch({
        effects: [
          this.preview.reconfigure(mode === 'live' ? this.liveExtension() : []),
          this.gutter.reconfigure(mode === 'source' ? lineNumbers() : [])
        ]
      });
      if (this.loadedPath === path && write?.origin === this.origin && write.path === path) return;
      this.loadedPath = path;
      if (view.state.doc.toString() !== text) {
        this.quietCursor = external;
        replaced = true;
        try {
          view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } });
        } finally {
          this.quietCursor = false;
        }
      }
    } finally {
      this.suppress = false;
    }
    if (replaced && external) this.applyFocus(true);
  }

  private applyFocus(force: boolean): void {
    const request = this.bridge.focusRequest();
    if (!request || request.path !== this.path() || !this.view) return;
    if (!force && request.nonce === this.revealedNonce) return;
    this.revealedNonce = request.nonce;
    this.revealLine(request.line);
  }

  private revealLine(line: number): void {
    const view = this.view;
    if (!view || line <= 0) return;
    const clamped = Math.min(Math.max(1, line), view.state.doc.lines);
    const docLine = view.state.doc.line(clamped);
    const mark = Decoration.line({
      class: 'cm-mind-focus',
      attributes: { style: 'background: rgba(124, 58, 237, 0.22); box-shadow: inset 4px 0 0 #7c3aed;' }
    }).range(docLine.from);
    this.suppress = true;
    try {
      view.dispatch({
        selection: { anchor: docLine.from },
        effects: [EditorView.scrollIntoView(docLine.from, { y: 'center' }), this.focusMark.reconfigure(EditorView.decorations.of(Decoration.set([mark])))]
      });
    } finally {
      this.suppress = false;
    }
    requestAnimationFrame(() => {
      const coords = view.coordsAtPos(docLine.from);
      if (!coords) return;
      const hit = document.elementFromPoint(Math.min(coords.right - 4, coords.left + 24), (coords.top + coords.bottom) / 2);
      hit?.closest('.cm-line')?.classList.add('cm-mind-focus');
    });
  }

  private publishSlash(view: EditorView): void {
    const head = view.state.selection.main.head;
    const line = view.state.doc.lineAt(head);
    const before = view.state.sliceDoc(line.from, head);
    const found = slashAt(before);
    this.slash.emit(found ? { query: found.query, from: line.from } : null);
  }

  private queueSave(text: string): void {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.vault.saveState.set('saving');
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      void this.vault.writeText(this.path(), text, this.origin);
    }, 500);
  }

  private createState(doc: string): EditorState {
    return EditorState.create({
      doc,
      extensions: [
        EditorState.readOnly.of(!this.vault.writable()),
        EditorView.editable.of(this.vault.writable()),
        history(),
        drawSelection(),
        bracketMatching(),
        highlightSelectionMatches(),
        syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
        markdown(),
        keymap.of([
          ...defaultKeymap,
          ...historyKeymap,
          ...searchKeymap,
          indentWithTab,
          { key: 'Mod-b', run: (target) => wrapSelection(target, '**') },
          { key: 'Mod-i', run: (target) => wrapSelection(target, '*') },
          { key: 'Mod-k', run: (target) => wrapSelection(target, '[[', ']]') }
        ]),
        ...(this.mobileSlash() ? [] : [autocompletion({ override: [slashCompletions] })]),
        placeholder('Start writing…'),
        this.gutter.of(this.mode() === 'source' ? lineNumbers() : []),
        this.preview.of(this.mode() === 'live' ? this.liveExtension() : []),
        this.focusMark.of(EditorView.decorations.of(Decoration.none)),
        EditorView.updateListener.of((update) => {
          if (this.mobileSlash() && (update.docChanged || update.selectionSet)) this.publishSlash(update.view);
          if (this.quietCursor || (!update.selectionSet && !update.docChanged)) return;
          const line = update.state.doc.lineAt(update.state.selection.main.head).number;
          const current = this.cursorPath.current;
          if (current) this.bridge.reportCursor(current, line);
        }),
        EditorView.lineWrapping,
        EditorView.theme({
          '&': { height: '100%', background: 'transparent', fontSize: '17px' },
          '.cm-scroller': { fontFamily: '"Source Sans 3", "Segoe UI", sans-serif', lineHeight: '1.6' },
          '.cm-content': { padding: '1.2rem 0 4rem', maxWidth: '72ch' },
          '.cm-gutters': { background: 'transparent', border: 'none', color: 'var(--faint)' },
          '&.cm-focused': { outline: 'none' }
        })
      ]
    });
  }

  private liveExtension(): Extension {
    const vault = this.vault;
    const open = (target: string, resolved: string | undefined, heading: string | undefined, newTab: boolean) => this.openLink.emit({ target, path: resolved, heading, newTab });
    return ViewPlugin.fromClass(
      class {
        decorations: DecorationSet;
        constructor(view: EditorView) {
          this.decorations = build(view, vault);
        }
        update(update: ViewUpdate): void {
          if (update.docChanged || update.selectionSet || update.viewportChanged || update.transactions.length) {
            this.decorations = build(update.view, vault);
          }
        }
      },
      {
        decorations: (plugin) => plugin.decorations,
        eventHandlers: {
          click(event, view) {
            const target = event.target;
            if (!(target instanceof HTMLElement)) return false;
            if (target instanceof HTMLInputElement && target.classList.contains('task-box')) {
              const pos = view.posAtDOM(target);
              const line = view.state.doc.lineAt(pos);
              const match = /^((?:[ \t]*>[ \t]*)*)([ \t]*[-*+][ \t]+)\[([ xX])\]/.exec(line.text);
              if (!match) return true;
              const at = line.from + (match[1]?.length ?? 0) + (match[2]?.length ?? 0) + 1;
              view.dispatch({ changes: { from: at, to: at + 1, insert: match[3] === ' ' ? 'x' : ' ' } });
              event.preventDefault();
              return true;
            }
            const link = target.closest('a.internal-link');
            if (link instanceof HTMLElement) {
              event.preventDefault();
              const files = vault.filePaths();
              const href = link.dataset['href'] ?? '';
              open(href, resolveLinkTarget(href, files) ?? undefined, link.dataset['heading'], event.metaKey || event.ctrlKey);
              return true;
            }
            return false;
          }
        }
      }
    );
  }
}

function build(view: EditorView, vault: VaultService): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>();
  const selection = view.state.selection.main;
  const files = vault.filePaths();
  const urls = vault.urls();
  for (const { from, to } of view.visibleRanges) {
    let line = view.state.doc.lineAt(from);
    while (line.from <= to) {
      const active = selection.from <= line.to && selection.to >= line.from;
      if (!active) {
        const spans = lineSpans(line.text, line.from, files, urls);
        let cursor = -1;
        for (const span of spans) {
          if (span.from < line.from || span.to > line.to + 1) continue;
          if (span.from < cursor) continue;
          if (span.from === cursor && !span.point) continue;
          builder.add(span.from, span.to, span.deco);
          cursor = span.point ? span.from : span.to;
        }
      }
      if (line.to >= view.state.doc.length) break;
      line = view.state.doc.line(line.number + 1);
    }
  }
  return builder.finish();
}

function lineSpans(text: string, offset: number, files: readonly string[], urls: Record<string, string>): Span[] {
  const spans: Span[] = [];
  const hide = Decoration.replace({});
  const heading = /^(#{1,6})[ \t]+/.exec(text);
  if (heading) {
    const level = heading[1]?.length ?? 1;
    spans.push({ from: offset, to: offset, deco: Decoration.line({ class: `cm-live-h${level}` }), point: true });
    spans.push({ from: offset, to: offset + (heading[1]?.length ?? 0), deco: hide, point: false });
  }
  const task = /^((?:[ \t]*>[ \t]*)*)([ \t]*[-*+][ \t]+)\[([ xX])\]/.exec(text);
  if (task) {
    const start = offset + (task[1]?.length ?? 0) + (task[2]?.length ?? 0);
    spans.push({ from: start, to: start + 3, deco: Decoration.replace({ widget: new TaskWidget(task[3] !== ' ') }), point: false });
  }
  if (/^>\s*\[!([A-Za-z0-9-]+)/.test(text)) {
    const type = /^>\s*\[!([A-Za-z0-9-]+)/.exec(text)?.[1]?.toLowerCase() ?? 'note';
    spans.push({ from: offset, to: offset, deco: Decoration.line({ class: `cm-callout cm-callout-${type}` }), point: true });
  } else if (text.startsWith('>')) {
    spans.push({ from: offset, to: offset, deco: Decoration.line({ class: 'cm-quote' }), point: true });
  }
  for (const match of text.matchAll(/(!?)\[\[([^\[\]\n]+?)\]\]/g)) {
    const link = parseWikiInner(match[2] ?? '', Boolean(match[1]));
    if (!link) continue;
    const start = offset + (match.index ?? 0);
    const end = start + match[0].length;
    if (link.embed) {
      const resolved = link.target ? resolveLinkTarget(link.target, files) : null;
      const image = !resolved || isImagePath(resolved) || /\.(png|jpe?g|gif|webp|svg)$/i.test(link.target);
      if (image) {
        const name = (resolved ?? link.target).split('/').pop() || 'image';
        spans.push({
          from: start,
          to: end,
          deco: Decoration.replace({ widget: new ImageWidget(resolved ? urls[resolved] ?? null : null, name, link.width) }),
          point: false
        });
        continue;
      }
    }
    const resolved = link.target ? resolveLinkTarget(link.target, files) : null;
    const label = link.display || link.target || link.heading || 'link';
    spans.push({
      from: start,
      to: end,
      deco: Decoration.replace({ widget: new WikiWidget(label, link.target, link.heading, Boolean(link.target) && !resolved) }),
      point: false
    });
  }
  for (const match of text.matchAll(/\*\*([^*\n]+)\*\*/g)) {
    const start = offset + (match.index ?? 0);
    spans.push({ from: start, to: start + 2, deco: hide, point: false });
    spans.push({ from: start + 2, to: start + 2 + (match[1]?.length ?? 0), deco: Decoration.mark({ class: 'cm-strong' }), point: false });
    spans.push({ from: start + match[0].length - 2, to: start + match[0].length, deco: hide, point: false });
  }
  spans.sort((a, b) => a.from - b.from || Number(b.point) - Number(a.point) || a.to - b.to);
  return spans;
}

function wrapSelection(view: EditorView, before: string, after = before): boolean {
  const selection = view.state.selection.main;
  const picked = view.state.sliceDoc(selection.from, selection.to) || 'text';
  view.dispatch({
    changes: { from: selection.from, to: selection.to, insert: before + picked + after },
    selection: { anchor: selection.from + before.length, head: selection.from + before.length + picked.length }
  });
  return true;
}

function slashCompletions(context: CompletionContext) {
  const match = context.matchBefore(/\/[\w-]*/);
  if (!match) return null;
  const line = context.state.doc.lineAt(match.from);
  if (context.state.sliceDoc(line.from, match.from).trim() !== '') return null;
  const snippets: Record<string,string> = {
    paragraph: '', h1: '# ', h2: '## ', h3: '### ', h4: '#### ', h5: '##### ', h6: '###### ',
    bullet: '- ', numbered: '1. ', task: '- [ ] ', quote: '> ', callout: '> [!note] Note\n> ',
    'code-block': '```\n\n```', math: '$$\n\n$$', mermaid: '```mermaid\ngraph LR\n  A --> B\n```\n',
    table: '| Column | Column |\n| --- | --- |\n|  |  |\n', divider: '---\n', page: '[[',
    toggle: '<details><summary>More</summary><div data-toggle-body="true"><p>Content</p></div></details>',
  };
  const items = PAGE_COMMANDS.filter(c => snippets[c.id] !== undefined).map(c => [c.id,c.label,snippets[c.id]]);
  return {
    from: match.from,
    options: items.map(([label, detail, insert]) => ({ label: `/${label}`, detail, apply: insert }))
  };
}

function escapeText(value: string): string {
  return value.replace(/[&<>]/g, (char) => (char === '&' ? '&amp;' : char === '<' ? '&lt;' : '&gt;'));
}
