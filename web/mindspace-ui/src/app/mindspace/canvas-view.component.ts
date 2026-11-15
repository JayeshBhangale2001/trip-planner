import { AfterViewInit, Component, ElementRef, OnDestroy, computed, effect, inject, input, output, signal, viewChild } from '@angular/core';
import { DomSanitizer, type SafeHtml } from '@angular/platform-browser';
import {
  canvasColorHex,
  newCanvasId,
  parseCanvas,
  rgbChannels,
  serializeCanvas,
  type CanvasEdge,
  type CanvasFile,
  type CanvasGroupNode,
  type CanvasNode,
  type CanvasSide,
  type CanvasTextNode
} from './lib/canvas';
import { renderMarkdown, toggleTask } from './lib/markdown';
import { basename, isImagePath, isMarkdownPath } from './lib/paths';
import { parseWikiLinks, resolveLinkTarget } from './lib/wikilinks';
import { VaultService } from './vault.service';

interface Point {
  x: number;
  y: number;
}

type Drag =
  | { kind: 'pan'; x: number; y: number; panX: number; panY: number }
  | { kind: 'move'; id: string; x: number; y: number; nodeX: number; nodeY: number }
  | { kind: 'resize'; id: string; x: number; y: number; width: number; height: number }
  | { kind: 'link'; id: string; side: CanvasSide; x: number; y: number };

@Component({
  selector: 'app-canvas-view',
  template: `
    <div class="canvas-view" data-testid="canvas-view">
      <div class="canvas-toolbar">
        <button type="button" (click)="fit()">Fit</button>
        <button type="button" (click)="zoomBy(1.15)">+</button>
        <button type="button" (click)="zoomBy(1 / 1.15)">−</button>
        <span class="zoom-label">{{ zoomPercent() }}%</span>
        <button type="button" (click)="addText()">Text</button>
        <button type="button" (click)="addGroup()">Group</button>
        <button type="button" (click)="addLink()">Link</button>
        @if (selected()) {
          <span class="swatches">
            @for (swatch of swatches; track swatch) {
              <button type="button" class="swatch" [style.background]="swatch" (click)="paint(swatch)" [attr.aria-label]="swatch"></button>
            }
            <button type="button" class="swatch swatch-clear" (click)="paint(undefined)" aria-label="Clear color">×</button>
          </span>
          <button type="button" (click)="removeSelected()">Delete</button>
        }
        @if (linkDraft()) {
          <form class="link-draft" (submit)="commitLink($event)">
            <input name="url" type="url" placeholder="https://" required />
            <button type="submit">Add</button>
          </form>
        }
      </div>
      @if (problem()) {
        <p class="canvas-problem">{{ problem() }}</p>
      } @else {
        <div
          #viewport
          class="canvas-viewport"
          (pointerdown)="pointerDown($event)"
          (pointermove)="pointerMove($event)"
          (pointerup)="pointerUp($event)"
          (pointercancel)="pointerUp($event)"
          (wheel)="wheel($event)"
          (dblclick)="doubleClick($event)"
          (click)="click($event)"
          (keydown)="keyDown($event)"
          tabindex="0"
        >
          <div class="canvas-wrapper canvas-world" [style.width.px]="world().width" [style.height.px]="world().height" [style.transform]="transform()" [style.--zoom]="zoom()">
            <svg class="canvas-edges" [attr.width]="world().width" [attr.height]="world().height">
              <defs>
                @for (arrow of arrows(); track arrow.id) {
                  <marker [attr.id]="arrow.id" markerWidth="8" markerHeight="8" refX="6" refY="3" orient="auto" markerUnits="userSpaceOnUse">
                    <path d="M0,0 L8,3 L0,6 Z" [attr.fill]="arrow.color" />
                  </marker>
                }
              </defs>
              @for (edge of drawnEdges(); track edge.id) {
                <path class="canvas-display-path" [attr.d]="edge.d" [attr.stroke]="edge.color" [attr.marker-end]="edge.marker" [class.is-selected]="edge.id === selectedEdge()" (pointerdown)="selectEdge(edge.id, $event)" />
                @if (edge.label) {
                  <g class="canvas-path-label">
                    <rect [attr.x]="edge.labelX - labelWidth(edge.label) / 2" [attr.y]="edge.labelY - labelBand() / 2" [attr.width]="labelWidth(edge.label)" [attr.height]="labelBand()" [attr.rx]="labelBand() / 2" [attr.fill]="edge.color" />
                    <text [attr.x]="edge.labelX" [attr.y]="edge.labelY + labelBand() * 0.18" text-anchor="middle">{{ edge.label }}</text>
                  </g>
                }
              }
            </svg>
            @for (node of groups(); track node.id) {
              <div
                class="canvas-node canvas-node-group"
                [class.is-selected]="node.id === selected()"
                [attr.data-node]="node.id"
                [style.transform]="'translate(' + node.x + 'px,' + node.y + 'px)'"
                [style.width.px]="node.width"
                [style.height.px]="node.height"
                [style.--canvas-color]="channels(node.color)"
              >
                @if (editing() === node.id) {
                  <input class="canvas-group-edit" [value]="node.label || ''" (blur)="commitLabel(node.id, $event)" (keydown.enter)="$any($event.target).blur()" />
                } @else {
                  <div class="canvas-group-label">{{ node.label || 'Group' }}</div>
                }
                <div class="canvas-node-container" [style.border-color]="hex(node.color) || 'var(--line)'"></div>
              </div>
            }
            @for (node of cards(); track node.id) {
              <div
                class="canvas-node"
                [class.canvas-node-text]="node.type === 'text'"
                [class.canvas-node-file]="node.type === 'file'"
                [class.canvas-node-link]="node.type === 'link'"
                [class.is-selected]="node.id === selected()"
                [attr.data-node]="node.id"
                [style.transform]="'translate(' + node.x + 'px,' + node.y + 'px)'"
                [style.width.px]="node.width"
                [style.height.px]="node.height"
                [style.--canvas-color]="channels(node.color)"
              >
                <div class="canvas-node-container" [style.border-color]="hex(node.color) || 'transparent'" [style.background]="tint(node.color)">
                  @switch (node.type) {
                    @case ('text') {
                      @if (editing() === node.id) {
                        <textarea class="canvas-editor" [value]="node.text" (blur)="commitText(node.id, $event)"></textarea>
                      } @else if (showDetail(node)) {
                        <div class="canvas-node-content markdown-embed">
                          <div class="markdown-preview-view markdown-rendered" [innerHTML]="htmlFor(node)"></div>
                        </div>
                      } @else {
                        <div class="canvas-lod">{{ excerpt(node) }}</div>
                      }
                    }
                    @case ('file') {
                      <div class="canvas-node-content">
                        @if (imageUrl(node.file); as src) {
                          <img [src]="src" [alt]="fileName(node.file)" />
                        } @else if (noteHtml(node.file); as note) {
                          <div class="markdown-preview-view markdown-rendered file-note" [innerHTML]="note"></div>
                        } @else {
                          <div class="media-missing"><span>{{ fileName(node.file) }}</span><small>Not in this vault</small></div>
                        }
                      </div>
                    }
                    @case ('link') {
                      <div class="canvas-node-content link-card">
                        <a class="external-link" [href]="node.url" target="_blank" rel="noopener noreferrer">{{ node.url }}</a>
                      </div>
                    }
                  }
                </div>
                @if (node.id === selected()) {
                  <button type="button" class="resize-handle" data-resize="true" aria-label="Resize"></button>
                  @for (side of sides; track side) {
                    <button type="button" class="port" [attr.data-port]="side" [class]="'port port-' + side" [attr.aria-label]="'Connect from ' + side"></button>
                  }
                }
              </div>
            }
          </div>
        </div>
      }
    </div>
  `
})
export class CanvasViewComponent implements AfterViewInit, OnDestroy {
  readonly path = input.required<string>();
  readonly openLink = output<{ target: string; path?: string; heading?: string; newTab?: boolean }>();

  private readonly vault = inject(VaultService);
  private readonly sanitizer = inject(DomSanitizer);
  private readonly viewport = viewChild<ElementRef<HTMLElement>>('viewport');
  private readonly origin = `canvas:${crypto.randomUUID()}`;
  protected readonly doc = signal<CanvasFile>({ nodes: [], edges: [] });
  protected readonly problem = signal('');
  protected readonly selected = signal<string | null>(null);
  protected readonly selectedEdge = signal<string | null>(null);
  protected readonly editing = signal<string | null>(null);
  protected readonly linkDraft = signal(false);
  protected readonly panX = signal(36);
  protected readonly panY = signal(28);
  protected readonly zoom = signal(1);
  protected readonly viewSize = signal({ w: 1400, h: 900 });
  protected readonly sides: CanvasSide[] = ['top', 'right', 'bottom', 'left'];
  protected readonly swatches = ['#D99A1E', '#3E8E5E', '#3B6FA8', '#C0573E', '#7A5BA6', '#6E6A86'];
  private drag: Drag | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private loadedPath = '';
  private readonly htmlCache = new Map<string, SafeHtml>();

  protected readonly groups = computed(() => this.doc().nodes.filter((node): node is CanvasGroupNode => node.type === 'group'));
  protected readonly cards = computed(() => this.doc().nodes.filter((node) => node.type !== 'group'));
  protected readonly zoomPercent = computed(() => Math.round(this.zoom() * 100));
  protected readonly transform = computed(() => `translate(${this.panX()}px, ${this.panY()}px) scale(${this.zoom()})`);
  protected readonly world = computed(() => {
    let width = 1200;
    let height = 800;
    for (const node of this.doc().nodes) {
      width = Math.max(width, node.x + node.width + 240);
      height = Math.max(height, node.y + node.height + 240);
    }
    return { width, height };
  });
  protected readonly drawnEdges = computed(() => {
    const byId = new Map(this.doc().nodes.map((node) => [node.id, node]));
    return this.doc().edges.flatMap((edge) => {
      const from = byId.get(edge.fromNode);
      const to = byId.get(edge.toNode);
      if (!from || !to) return [];
      const sides = chooseSides(from, to, edge);
      const start = sidePoint(from, sides.fromSide);
      const end = sidePoint(to, sides.toSide);
      const distance = Math.max(48, Math.hypot(end.x - start.x, end.y - start.y) * 0.35);
      const c1 = offset(start, sides.fromSide, distance);
      const c2 = offset(end, sides.toSide, distance);
      const color = canvasColorHex(edge.color) ?? '#8a8175';
      const mid = cubic(start, c1, c2, end, 0.5);
      const arrow = (edge.toEnd ?? 'arrow') === 'arrow';
      return [{
        id: edge.id,
        d: `M ${start.x} ${start.y} C ${c1.x} ${c1.y}, ${c2.x} ${c2.y}, ${end.x} ${end.y}`,
        color,
        marker: arrow ? `url(#arrow-${edge.id})` : null,
        label: edge.label,
        labelX: mid.x,
        labelY: mid.y
      }];
    });
  });
  protected readonly arrows = computed(() => this.drawnEdges().filter((edge) => edge.marker).map((edge) => ({ id: `arrow-${edge.id}`, color: edge.color })));

  constructor() {
    effect(() => {
      const path = this.path();
      const text = this.vault.text(path);
      const write = this.vault.lastWrite();
      if (this.loadedPath === path && write?.origin === this.origin) return;
      this.loadedPath = path;
      this.htmlCache.clear();
      try {
        this.doc.set(parseCanvas(text));
        this.problem.set('');
        setTimeout(() => this.frameReadable());
      } catch (err) {
        this.problem.set(err instanceof Error ? err.message : 'Could not read this canvas.');
      }
    });
    effect(() => {
      const files = this.fileRefs();
      for (const file of files) void this.vault.ensureUrl(file);
    });
  }

  ngAfterViewInit(): void {
    const element = this.viewport()?.nativeElement;
    if (!element) return;
    this.resizeObserver = new ResizeObserver(() => {
      this.viewSize.set({ w: element.clientWidth, h: element.clientHeight });
    });
    this.resizeObserver.observe(element);
    this.viewSize.set({ w: element.clientWidth, h: element.clientHeight });
    this.frameReadable();
  }

  ngOnDestroy(): void {
    this.resizeObserver?.disconnect();
    if (this.saveTimer) clearTimeout(this.saveTimer);
  }

  protected hex(color: string | undefined): string | null {
    return canvasColorHex(color);
  }

  protected channels(color: string | undefined): string {
    const hex = canvasColorHex(color);
    return hex ? rgbChannels(hex) : '110 106 134';
  }

  protected tint(_color: string | undefined): string {
    return 'var(--card)';
  }

  /** Full markdown near 100% zoom, and only for cards in view. Far zoom is a map. */
  protected showDetail(node: CanvasNode): boolean {
    const zoom = this.zoom();
    if (zoom < 0.5) return false;
    const { w, h } = this.viewSize();
    const left = -this.panX() / zoom - 400;
    const top = -this.panY() / zoom - 400;
    const right = left + w / zoom + 800;
    const bottom = top + h / zoom + 800;
    return node.x < right && node.x + node.width > left && node.y < bottom && node.y + node.height > top;
  }

  protected excerpt(node: CanvasTextNode): string {
    const line = node.text
      .split('\n')
      .map((row) => row.trim())
      .find((row) => row && row !== '---' && !row.startsWith('|') && !row.startsWith('>'));
    return (line ?? 'Note').replace(/^#{1,6}\s+/, '').replace(/[*_`[\]]/g, '').slice(0, 96);
  }

  protected fileName(path: string): string {
    return basename(path);
  }

  protected imageUrl(file: string): string | null {
    const resolved = this.resolveFile(file);
    if (!resolved || !isImagePath(resolved)) return null;
    return this.vault.urls()[resolved] ?? null;
  }

  protected noteHtml(file: string): SafeHtml | null {
    const resolved = this.resolveFile(file);
    if (!resolved || !isMarkdownPath(resolved)) return null;
    const text = this.vault.text(resolved);
    if (!text) return null;
    return this.cached(`file:${resolved}:${text.length}`, text);
  }

  protected htmlFor(node: CanvasTextNode): SafeHtml {
    return this.cached(`${node.id}:${node.text}:${Object.keys(this.vault.urls()).length}`, node.text);
  }

  protected labelBand(): number {
    return 28;
  }

  protected labelWidth(label: string): number {
    return Math.max(72, label.length * 8.1 + 32);
  }

  /** Open at 100% on the top-left of the board so card text is the size it was written at. */
  private frameReadable(): void {
    const nodes = this.doc().nodes;
    if (!nodes.length) return;
    const minX = Math.min(...nodes.map((node) => node.x));
    const minY = Math.min(...nodes.map((node) => node.y));
    this.zoom.set(1);
    this.panX.set(36 - minX);
    this.panY.set(28 - minY);
  }

  protected fit(): void {
    const viewport = this.viewport()?.nativeElement;
    if (!viewport) return;
    const nodes = this.doc().nodes;
    if (!nodes.length) return;
    const minX = Math.min(...nodes.map((node) => node.x));
    const minY = Math.min(...nodes.map((node) => node.y));
    const maxX = Math.max(...nodes.map((node) => node.x + node.width));
    const maxY = Math.max(...nodes.map((node) => node.y + node.height));
    const width = Math.max(1, maxX - minX);
    const height = Math.max(1, maxY - minY);
    const zoom = Math.min((viewport.clientWidth - 48) / width, (viewport.clientHeight - 48) / height, 1.2);
    this.zoom.set(Math.max(0.05, zoom));
    this.panX.set((viewport.clientWidth - width * this.zoom()) / 2 - minX * this.zoom());
    this.panY.set((viewport.clientHeight - height * this.zoom()) / 2 - minY * this.zoom());
  }

  protected zoomBy(factor: number): void {
    this.zoom.set(clamp(this.zoom() * factor, 0.05, 2.5));
  }

  protected addText(): void {
    const at = this.viewCenter();
    this.addNode({ id: newCanvasId(), type: 'text', x: at.x, y: at.y, width: 360, height: 180, text: 'New note' });
  }

  protected addGroup(): void {
    const at = this.viewCenter();
    this.addNode({ id: newCanvasId(), type: 'group', x: at.x - 40, y: at.y - 40, width: 480, height: 320, label: 'Group', color: '4' });
  }

  protected addLink(): void {
    this.linkDraft.set(true);
  }

  protected commitLink(event: Event): void {
    event.preventDefault();
    const form = event.target;
    if (!(form instanceof HTMLFormElement)) return;
    const url = String(new FormData(form).get('url') ?? '');
    const at = this.viewCenter();
    this.addNode({ id: newCanvasId(), type: 'link', x: at.x, y: at.y, width: 280, height: 90, url });
    this.linkDraft.set(false);
  }

  protected paint(color: string | undefined): void {
    const edgeId = this.selectedEdge();
    if (edgeId) {
      this.update({ ...this.doc(), edges: this.doc().edges.map((edge) => (edge.id === edgeId ? { ...edge, color } : edge)) });
      return;
    }
    const id = this.selected();
    if (!id) return;
    this.update({ ...this.doc(), nodes: this.doc().nodes.map((node) => (node.id === id ? { ...node, color } : node)) });
  }

  protected removeSelected(): void {
    const edgeId = this.selectedEdge();
    if (edgeId) {
      this.update({ ...this.doc(), edges: this.doc().edges.filter((edge) => edge.id !== edgeId) });
      this.selectedEdge.set(null);
      return;
    }
    const id = this.selected();
    if (!id) return;
    this.update({
      nodes: this.doc().nodes.filter((node) => node.id !== id),
      edges: this.doc().edges.filter((edge) => edge.fromNode !== id && edge.toNode !== id)
    });
    this.selected.set(null);
  }

  protected selectEdge(id: string, event: PointerEvent): void {
    event.stopPropagation();
    this.selectedEdge.set(id);
    this.selected.set(null);
  }

  protected pointerDown(event: PointerEvent): void {
    if (event.button !== 0) return;
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;
    if (target.closest('a, input, textarea, .canvas-toolbar')) return;
    const node = target.closest('[data-node]') as HTMLElement | null;
    const id = node?.dataset['node'] ?? null;
    this.viewport()?.nativeElement.focus();
    if (target.dataset['port'] && id) {
      this.drag = { kind: 'link', id, side: target.dataset['port'] as CanvasSide, x: event.clientX, y: event.clientY };
      event.preventDefault();
      return;
    }
    if (target.dataset['resize'] && id) {
      const current = this.doc().nodes.find((item) => item.id === id);
      if (!current) return;
      this.drag = { kind: 'resize', id, x: event.clientX, y: event.clientY, width: current.width, height: current.height };
      event.preventDefault();
      return;
    }
    if (id) {
      const current = this.doc().nodes.find((item) => item.id === id);
      if (!current) return;
      this.selected.set(id);
      this.selectedEdge.set(null);
      this.drag = { kind: 'move', id, x: event.clientX, y: event.clientY, nodeX: current.x, nodeY: current.y };
      return;
    }
    this.selected.set(null);
    this.selectedEdge.set(null);
    this.drag = { kind: 'pan', x: event.clientX, y: event.clientY, panX: this.panX(), panY: this.panY() };
  }

  protected pointerMove(event: PointerEvent): void {
    const drag = this.drag;
    if (!drag) return;
    const zoom = this.zoom();
    if (drag.kind === 'pan') {
      this.panX.set(drag.panX + event.clientX - drag.x);
      this.panY.set(drag.panY + event.clientY - drag.y);
      return;
    }
    const dx = (event.clientX - drag.x) / zoom;
    const dy = (event.clientY - drag.y) / zoom;
    if (drag.kind === 'move') {
      this.patchNode(drag.id, { x: Math.round(drag.nodeX + dx), y: Math.round(drag.nodeY + dy) });
    } else if (drag.kind === 'resize') {
      this.patchNode(drag.id, { width: Math.max(120, Math.round(drag.width + dx)), height: Math.max(64, Math.round(drag.height + dy)) });
    }
  }

  protected pointerUp(event: PointerEvent): void {
    const drag = this.drag;
    this.drag = null;
    if (!drag) return;
    if (drag.kind === 'link') {
      const hit = document.elementFromPoint(event.clientX, event.clientY)?.closest('[data-node]') as HTMLElement | null;
      const to = hit?.dataset['node'];
      if (to && to !== drag.id) {
        const edge: CanvasEdge = { id: newCanvasId(), fromNode: drag.id, fromSide: drag.side, toNode: to, toSide: opposite(drag.side), toEnd: 'arrow' };
        this.update({ ...this.doc(), edges: [...this.doc().edges, edge] });
      }
      return;
    }
    if (drag.kind !== 'pan') this.persist();
  }

  protected wheel(event: WheelEvent): void {
    if (!event.ctrlKey && !event.metaKey) {
      this.panX.update((value) => value - event.deltaX);
      this.panY.update((value) => value - event.deltaY);
      event.preventDefault();
      return;
    }
    event.preventDefault();
    const viewport = this.viewport()?.nativeElement.getBoundingClientRect();
    if (!viewport) return;
    const previous = this.zoom();
    const next = clamp(previous * (event.deltaY > 0 ? 0.92 : 1.08), 0.05, 2.5);
    const px = event.clientX - viewport.left;
    const py = event.clientY - viewport.top;
    this.panX.set(px - ((px - this.panX()) / previous) * next);
    this.panY.set(py - ((py - this.panY()) / previous) * next);
    this.zoom.set(next);
  }

  protected doubleClick(event: MouseEvent): void {
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;
    const node = target.closest('[data-node]') as HTMLElement | null;
    const id = node?.dataset['node'];
    if (!id) return;
    const current = this.doc().nodes.find((item) => item.id === id);
    if (current?.type === 'text' || current?.type === 'group') this.editing.set(id);
  }

  protected click(event: MouseEvent): void {
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;
    const link = target.closest('a.internal-link');
    if (link instanceof HTMLElement) {
      event.preventDefault();
      event.stopPropagation();
      this.openLink.emit({ target: link.dataset['href'] ?? '', path: link.dataset['path'], heading: link.dataset['heading'] });
      return;
    }
    const box = target.closest('input.task-box');
    const node = target.closest('[data-node]') as HTMLElement | null;
    if (box instanceof HTMLInputElement && node?.dataset['node']) {
      event.preventDefault();
      const id = node.dataset['node'];
      const current = this.doc().nodes.find((item) => item.id === id);
      if (current?.type !== 'text') return;
      const index = Number(box.dataset['task'] ?? '-1');
      this.patchNode(id, { text: toggleTask(current.text, index) });
      this.htmlCache.delete(`${id}:${current.text}`);
      this.persist();
    }
  }

  protected keyDown(event: KeyboardEvent): void {
    if (event.key !== 'Delete' && event.key !== 'Backspace') return;
    if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return;
    event.preventDefault();
    this.removeSelected();
  }

  protected commitText(id: string, event: Event): void {
    const target = event.target;
    if (!(target instanceof HTMLTextAreaElement)) return;
    const current = this.doc().nodes.find((node) => node.id === id);
    if (current?.type === 'text') this.htmlCache.delete(`${id}:${current.text}`);
    this.patchNode(id, { text: target.value });
    this.editing.set(null);
    this.persist();
  }

  protected commitLabel(id: string, event: Event): void {
    const target = event.target;
    if (!(target instanceof HTMLInputElement)) return;
    this.patchNode(id, { label: target.value });
    this.editing.set(null);
    this.persist();
  }

  private fileRefs(): string[] {
    const files = this.vault.filePaths();
    const refs: string[] = [];
    for (const node of this.doc().nodes) {
      if (node.type === 'file') {
        const resolved = resolveLinkTarget(node.file, files);
        if (resolved && isImagePath(resolved)) refs.push(resolved);
      }
      if (node.type === 'text') {
        for (const link of parseWikiLinks(node.text)) {
          if (!link.embed || !link.target) continue;
          const resolved = resolveLinkTarget(link.target, files);
          if (resolved && isImagePath(resolved)) refs.push(resolved);
        }
      }
    }
    return refs;
  }

  private resolveFile(file: string): string | null {
    return resolveLinkTarget(file, this.vault.filePaths());
  }

  private cached(key: string, markdown: string): SafeHtml {
    const found = this.htmlCache.get(key);
    if (found) return found;
    const html = this.sanitizer.bypassSecurityTrustHtml(renderMarkdown(markdown, {
      files: this.vault.filePaths(),
      lookup: (path) => ({ url: this.vault.urls()[path], text: this.vault.texts().get(path) })
    }));
    this.htmlCache.set(key, html);
    return html;
  }

  private addNode(node: CanvasNode): void {
    this.update({ ...this.doc(), nodes: [...this.doc().nodes, node] });
    this.selected.set(node.id);
    if (node.type === 'text') this.editing.set(node.id);
  }

  private patchNode(id: string, patch: Record<string, unknown>): void {
    this.doc.set({
      ...this.doc(),
      nodes: this.doc().nodes.map((node) => (node.id === id ? ({ ...node, ...patch } as CanvasNode) : node))
    });
  }

  private update(next: CanvasFile): void {
    this.doc.set(next);
    this.persist();
  }

  private persist(): void {
    this.vault.touchDirty(this.path());
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => {
      void this.vault.writeText(this.path(), serializeCanvas(this.doc()), this.origin);
    }, 350);
  }

  private viewCenter(): Point {
    const viewport = this.viewport()?.nativeElement;
    const zoom = this.zoom();
    const width = viewport?.clientWidth ?? 800;
    const height = viewport?.clientHeight ?? 600;
    return {
      x: Math.round((width / 2 - this.panX()) / zoom),
      y: Math.round((height / 2 - this.panY()) / zoom)
    };
  }
}

function chooseSides(from: CanvasNode, to: CanvasNode, edge: CanvasEdge): { fromSide: CanvasSide; toSide: CanvasSide } {
  if (edge.fromSide && edge.toSide) return { fromSide: edge.fromSide, toSide: edge.toSide };
  const dx = to.x + to.width / 2 - (from.x + from.width / 2);
  const dy = to.y + to.height / 2 - (from.y + from.height / 2);
  if (Math.abs(dx) > Math.abs(dy)) {
    return dx >= 0 ? { fromSide: 'right', toSide: 'left' } : { fromSide: 'left', toSide: 'right' };
  }
  return dy >= 0 ? { fromSide: 'bottom', toSide: 'top' } : { fromSide: 'top', toSide: 'bottom' };
}

function sidePoint(node: CanvasNode, side: CanvasSide): Point {
  if (side === 'top') return { x: node.x + node.width / 2, y: node.y };
  if (side === 'bottom') return { x: node.x + node.width / 2, y: node.y + node.height };
  if (side === 'left') return { x: node.x, y: node.y + node.height / 2 };
  return { x: node.x + node.width, y: node.y + node.height / 2 };
}

function offset(point: Point, side: CanvasSide, distance: number): Point {
  if (side === 'top') return { x: point.x, y: point.y - distance };
  if (side === 'bottom') return { x: point.x, y: point.y + distance };
  if (side === 'left') return { x: point.x - distance, y: point.y };
  return { x: point.x + distance, y: point.y };
}

function cubic(p0: Point, p1: Point, p2: Point, p3: Point, t: number): Point {
  const u = 1 - t;
  return {
    x: u * u * u * p0.x + 3 * u * u * t * p1.x + 3 * u * t * t * p2.x + t * t * t * p3.x,
    y: u * u * u * p0.y + 3 * u * u * t * p1.y + 3 * u * t * t * p2.y + t * t * t * p3.y
  };
}

function opposite(side: CanvasSide): CanvasSide {
  if (side === 'top') return 'bottom';
  if (side === 'bottom') return 'top';
  if (side === 'left') return 'right';
  return 'left';
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
