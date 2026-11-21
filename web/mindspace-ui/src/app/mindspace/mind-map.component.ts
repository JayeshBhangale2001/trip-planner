import { AiMapComponent } from './ai-map.component';
import { ReadingComponent } from './reading.component';
import { contentMindTree } from './lib/mindmap';
import { validateMapDocument, mapForSave, buildContentMap, mapIsStale } from './lib/content-map';
import {
  Component,
  ElementRef,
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
import { IconComponent } from './icon.component';
import { DomSanitizer, type SafeHtml } from '@angular/platform-browser';
import { MindMapBridge } from './mind-map.bridge';
import {
  activationForClick,
  addChildNode,
  addSiblingNode,
  buildMindMap,
  canReparent,
  deleteMindNode,
  findMindNode,
  findParent,
  nodeAtLine,
  renameNode,
  reparentMindNode,
  type MindActivation,
  type MindNode,
} from './lib/mindmap';
import { stem } from './lib/paths';
import { PointerSession, applyPinch, pointerDistance, pointerMidpoint } from './lib/pinch';
import { PlatformService } from './platform.service';
import { VaultService } from './vault.service';

interface Box {
  id: string;
  text: string;
  html: string;
  x: number;
  y: number;
  w: number;
  h: number;
  depth: number;
  color: string;
  parentId: string;
  descendants: number;
  hasChildren: boolean;
  subtree: number;
  children: Box[];
}

interface Link {
  id: string;
  from: string;
  to: string;
  color: string;
}

interface BranchFocus {
  id: string;
  folds: Set<string>;
  viewport: { x: number; y: number; scale: number };
}

interface Gesture {
  kind: 'pan' | 'node';
  id: string;
  x: number;
  y: number;
  panX: number;
  panY: number;
  moved: boolean;
}

const BRANCHES = [
  '#6096e6',
  '#e07a5f',
  '#3aa87a',
  '#e0a84a',
  '#e07a9a',
  '#7c6aef',
  '#2aa7a0',
  '#f08a5d',
  '#6cb6ff',
  '#c084fc',
];
const ROOT_COLOR = '#8b909a';

@Component({
  selector: 'app-mind-map',
  styles: `
    :host {
      position: relative;
    }
    .map-source-card {
      position: absolute;
      right: 0;
      top: 0;
      bottom: 0;
      width: min(460px, 90%);
      overflow: auto;
      background: var(--stage);
      color: var(--ink);
      padding: 16px;
      z-index: 20;
      box-shadow: 0 0 20px #0003;
      box-sizing: border-box;
    }
    .map-source-card header {
      display: flex;
      justify-content: space-between;
      gap: 12px;
    }
    .map-source-card button {
      min-height: 44px;
      border: 1px solid #deddda;
      background: transparent;
      color: inherit;
      padding: 6px 12px;
      border-radius: 7px;
      cursor: pointer;
    }
    .map-source-card header {
      padding-bottom: 12px;
      border-bottom: 1px solid #deddda;
      margin-bottom: 12px;
    }
    .map-source-card app-reading {
      display: block;
      padding-top: 12px;
    }
    @media (max-width: 767px) {
      .map-source-card {
        position: fixed;
        left: 0;
        right: 0;
        top: 25dvh;
        bottom: 0;
        width: 100%;
        border-radius: 16px 16px 0 0;
        z-index: 100;
      }
    }
  `,
  imports: [IconComponent, ReadingComponent, AiMapComponent],
  template: `
    @if (preview(); as node) {
      <aside
        class="map-source-card"
        role="dialog"
        aria-label="Node content"
        (keydown.escape)="preview.set(null)"
      >
        <header>
          <strong>{{ node.text }}</strong><button type="button" (click)="preview.set(null)">
            Close
          </button>
        </header>
        <button type="button" (click)="openPreviewSource()">Open source</button>
        <app-reading
          [path]="node.source?.path ?? path()"
          [content]="node.detail ?? ''"
          [readonly]="true"
          (openLink)="previewLink($event)"
        />
      </aside>
    }
    <div
      #map
      class="mind-map"
      data-testid="mind-map"
      tabindex="0"
      [class.is-gesturing]="gesturing()"
      [class.is-gliding]="gliding()"
      (keydown)="onMapKey($event)"
      (wheel)="wheel($event)"
    >
      <div class="mind-dock">
        <button type="button" class="view-control" [disabled]="readonly() || mapBusy()" (click)="saveMap()">
          {{ saveLabel() }}</button>@if (!readonly()) { <app-ai-map [path]="path()" /> }<span
          [attr.role]="mapError() ? 'alert' : 'status'"
          >{{ mapMessage() }}</span
        >
        @if (stale()) {
          <span role="status">Sources changed · rebuild this map</span>
        }
        <span class="quiet mind-title">{{ stem(path()) }}</span>
        <button type="button" class="icon-btn" title="Fit to view" (click)="fit()">
          <app-icon name="scan" />
        </button>
        <button
          type="button"
          class="icon-btn"
          title="Centre on the selected node"
          (click)="centre()"
        >
          <app-icon name="focus" />
        </button>
        @if (branchFocus()) {
          <button type="button" class="view-control" (click)="showAllBranches()">Show all</button>
        } @else {
          <button type="button" class="view-control" (click)="focusBranch()">Focus branch</button>
        }
        <button type="button" class="icon-btn" title="Zoom in" (click)="zoom(1.15)">
          <app-icon name="zoom-in" />
        </button>
        <button type="button" class="icon-btn" title="Zoom out" (click)="zoom(1 / 1.15)">
          <app-icon name="zoom-out" />
        </button>
        <button type="button" class="icon-btn" title="Expand all branches" (click)="expandAll()">
          <app-icon name="chevrons" />
        </button>
        <button
          type="button"
          class="icon-btn"
          title="Collapse all branches"
          (click)="collapseAll()"
        >
          <app-icon name="collapse" />
        </button>
        <label class="mind-level"
          >Level
          <select aria-label="Expand to level" (change)="onLevel($event)">
            <option value="0">All</option>
            @for (level of levels; track level) {
              <option [value]="level">{{ level }}</option>
            }
          </select>
        </label>
        <button type="button" class="icon-btn" title="Download SVG" (click)="exportSvg()">
          <app-icon name="download" />
        </button>
        <button type="button" class="icon-btn" title="Download PNG" (click)="exportPng()">
          <app-icon name="image" />
        </button>
      </div>
      <svg
        #surface
        (pointerdown)="down($event)"
        (pointermove)="move($event)"
        (pointerup)="up($event)"
        (pointercancel)="up($event)"
        (click)="nodeClicked($event)"
        (dblclick)="editFromEvent($event)"
      >
        <g
          class="mind-camera"
          [style.transform]="'translate(' + panX() + 'px, ' + panY() + 'px) scale(' + scale() + ')'"
        >
          @for (link of links(); track link.id) {
            <path
              [attr.d]="linkPath(link)"
              class="mind-link"
              [class.is-muted]="!inFocusedBranch(link.from) || !inFocusedBranch(link.to)"
              [attr.stroke]="link.color"
            />
          }
          @for (box of flat(); track box.id) {
            <g
              class="mind-node"
              [class.is-selected]="box.id === selected()"
              [class.is-muted]="!inFocusedBranch(box.id)"
              [class.is-drop]="box.id === dropTarget()"
              [attr.transform]="'translate(' + xOf(box) + ' ' + yOf(box) + ')'"
              [attr.data-id]="box.id"
              [attr.data-text]="box.text"
              data-testid="mind-node"
            >
              <rect
                class="mind-node-card"
                [attr.width]="box.w"
                [attr.height]="box.h"
                rx="8"
                [attr.stroke]="box.color"
              />
              <foreignObject [attr.width]="box.w" [attr.height]="box.h">
                <div
                  class="mind-label"
                  xmlns="http://www.w3.org/1999/xhtml"
                  [innerHTML]="htmlFor(box.id)"
                ></div>
              </foreignObject>
              @if (box.hasChildren) {
                <g
                  class="mind-fold"
                  [attr.transform]="
                    'translate(' + (box.w + (platform.mobile() ? 28 : 12)) + ' ' + box.h / 2 + ')'
                  "
                  (click)="toggleFold($event, box.id)"
                  (pointerdown)="$event.stopPropagation()"
                >
                  <circle [attr.r]="platform.mobile() ? 22 : 11" class="mind-fold-hit" />
                  <circle r="8" [attr.fill]="box.color" />
                  <text class="mind-fold-label" y="3.5">{{ foldLabel(box) }}</text>
                </g>
              }
            </g>
          }
        </g>
      </svg>
      @if (editing(); as edit) {
        <input
          #rename
          class="mind-edit"
          [style.left.px]="edit.x"
          [style.top.px]="edit.y"
          [style.width.px]="edit.w"
          [style.height.px]="edit.h"
          [attr.value]="edit.raw"
          aria-label="Rename node"
          (input)="onEditInput($event)"
          (keydown)="onEditKey($event)"
          (blur)="onEditBlur()"
        />
      }
    </div>
  `,
})
export class MindMapComponent implements OnDestroy {
  readonly path = input.required<string>();
  readonly readonly = input(false);
  private readonly closeReadEditor = effect(() => { if (this.readonly()) this.editing.set(null); });
  readonly jumpToSource = input(false);
  readonly activate = output<MindActivation & { path: string }>();

  private readonly vault = inject(VaultService);
  protected readonly platform = inject(PlatformService);
  private readonly pointers = new PointerSession();
  private readonly bridge = inject(MindMapBridge);
  private readonly sanitizer = inject(DomSanitizer);
  private readonly mapEl = viewChild<ElementRef<HTMLElement>>('map');
  private readonly svgEl = viewChild<ElementRef<SVGSVGElement>>('surface');
  private readonly renameEl = viewChild<ElementRef<HTMLInputElement>>('rename');
  protected readonly stem = stem;
  protected readonly levels = [1, 2, 3, 4, 5, 6];
  protected readonly collapsed = signal<Set<string>>(new Set());
  protected readonly selected = signal('root');
  protected readonly branchFocus = signal<BranchFocus | null>(null);
  protected readonly scale = signal(1);
  protected readonly panX = signal(48);
  protected readonly panY = signal(48);
  protected readonly gesturing = signal(false);
  protected readonly gliding = signal(false);
  protected readonly dropTarget = signal<string | null>(null);
  protected readonly editing = signal<{
    id: string;
    raw: string;
    x: number;
    y: number;
    w: number;
    h: number;
  } | null>(null);
  protected readonly anim = signal(1);

  protected readonly stale = computed(() => {
    if (!this.path().endsWith('.mindmap.json')) return false;
    try {
      return mapIsStale(
        validateMapDocument(JSON.parse(this.vault.text(this.path()))),
        Object.fromEntries(this.vault.texts()),
      );
    } catch {
      return true;
    }
  });
  protected readonly preview = signal<MindNode | null>(null);
  protected readonly mapMessage = signal('');
  protected readonly mapError = signal(false);
  protected readonly mapBusy = signal(false);
  protected readonly saveLabel = computed(() => {
    if (!this.path().endsWith('.mindmap.json')) return 'Save map';
    try {
      return validateMapDocument(JSON.parse(this.vault.text(this.path()))).origin === 'local'
        ? 'Rebuild map'
        : 'Rebuild copy';
    } catch {
      return 'Rebuild map';
    }
  });
  private readonly tree = computed(() => {
    const files = Object.fromEntries(this.vault.texts());
    if (this.path().endsWith('.mindmap.json')) {
      try {
        const doc = validateMapDocument(JSON.parse(this.vault.text(this.path())));
        return contentMindTree(doc.sourcePath, files, doc);
      } catch {
        return buildMindMap(
          '# Invalid map\nOpen the source document and rebuild this map.',
          stem(this.path()),
        );
      }
    }
    try {
      return contentMindTree(this.path(), files);
    } catch {
      return buildMindMap(this.vault.text(this.path()), stem(this.path()));
    }
  });
  protected openPreviewSource() {
    const n = this.preview();
    if (n)
      this.activate.emit({
        type: 'note',
        path: this.path(),
        target: n.source?.path ?? this.path(),
        line: n.source?.line ?? 1,
        split: false,
      });
  }
  protected previewLink(link: {
    target: string;
    path?: string;
    heading?: string;
    newTab?: boolean;
  }) {
    this.activate.emit({
      type: 'note',
      path: this.path(),
      target: link.path ?? link.target,
      heading: link.heading,
      line: 1,
      split: !!link.newTab,
    });
  }
  protected async saveMap() {
    if (this.mapBusy()) return;
    this.mapBusy.set(true);
    this.mapError.set(false);
    try {
      if (this.readonly() || !this.vault.writable()) throw Error('This vault is read-only.');
      const files = Object.fromEntries(this.vault.texts());
      const source = this.path().endsWith('.mindmap.json')
        ? validateMapDocument(JSON.parse(this.vault.text(this.path()))).sourcePath
        : this.path();
      const doc = buildContentMap(
        source,
        files,
        Object.fromEntries(Object.keys(files).map((p) => [p, this.vault.revision(p)])),
      );
      let destination = this.path().endsWith('.mindmap.json')
        ? this.path()
        : source.replace(/\.[^/.]+$/, '') + '.mindmap.json';
      if (files[destination]) {
        let replaceable = false;
        try {
          replaceable = validateMapDocument(JSON.parse(files[destination]!)).origin === 'local';
        } catch {}
        if (!replaceable)
          destination =
            destination.replace(/\.mindmap\.json$/, '') +
            ' rebuilt ' +
            crypto.randomUUID().slice(0, 8) +
            '.mindmap.json';
      }
      const serialized = mapForSave(doc);
      await this.vault.writeText(destination, serialized, 'map');
      if (this.vault.text(destination) !== serialized)
        throw Error('Map could not be saved. Resolve the conflict or retry.');
      this.mapMessage.set('Saved ' + destination);
    } catch (e) {
      this.mapError.set(true);
      this.mapMessage.set((e as Error).message);
    } finally {
      this.mapBusy.set(false);
    }
  }

  private readonly visibleFolds = computed(() => this.branchFocus()?.folds ?? this.collapsed());
  private readonly focusedNodes = computed(() => {
    const focus = this.branchFocus();
    if (!focus) return null;
    const tree = this.tree();
    const selected = findMindNode(tree, focus.id);
    if (!selected) return null;
    const nodes = new Set<string>();
    const addBranch = (node: MindNode) => {
      nodes.add(node.id);
      for (const child of node.children) addBranch(child);
    };
    addBranch(selected);
    for (let parent = findParent(tree, selected.id); parent; parent = findParent(tree, parent.id))
      nodes.add(parent.id);
    return nodes;
  });
  private readonly laid = computed(() =>
    layoutTree(this.tree(), this.visibleFolds(), 0, ROOT_COLOR, '', this.platform.mobile()),
  );
  protected readonly flat = computed(() => flatten(this.laid()));
  protected readonly links = computed(() => linksOf(this.laid()));
  protected readonly html = computed(() => {
    const map = new Map<string, SafeHtml>();
    for (const box of this.flat())
      map.set(box.id, this.sanitizer.bypassSecurityTrustHtml(box.html));
    return map;
  });

  private gesture: Gesture | null = null;
  private dragId: string | null = null;
  private pressedId = '';
  private suppressClick = false;
  private clickTimer: ReturnType<typeof setTimeout> | null = null;
  private frame = 0;
  private glideTimer: ReturnType<typeof setTimeout> | null = null;
  private origins = new Map<string, { x: number; y: number }>();
  private shown = new Map<string, { x: number; y: number }>();
  private foldKeyLoaded = '';
  private draft = '';
  private pendingLine = 0;
  private pendingEdit = false;
  private holdCursor = false;
  private fittedFor = '';
  private lastNodeClick = 0;
  private lastNodeId = '';

  constructor() {
    effect(() => {
      const key = `mindspace-mind-fold:${this.vault.name()}:${this.path()}`;
      untracked(() => {
        if (this.foldKeyLoaded === key) return;
        this.foldKeyLoaded = key;
        this.branchFocus.set(null);
        this.collapsed.set(readFolds(key));
        this.fittedFor = '';
      });
    });
    effect(() => {
      const next = this.flat();
      untracked(() => this.beginAnimation(next));
    });
    effect(() => {
      const built = this.tree();
      const path = this.path();
      untracked(() => {
        if (!findMindNode(built, this.selected())) this.selected.set(built.id);
        const focus = this.branchFocus();
        if (focus && !findMindNode(built, focus.id)) this.showAllBranches();
        if (this.fittedFor === path) return;
        this.fittedFor = path;
        queueMicrotask(() => this.fit());
      });
    });
    effect(() => {
      const built = this.tree();
      untracked(() => {
        const line = this.pendingLine;
        if (!line) return;
        const node = nodeAtLine(built, line);
        this.pendingLine = 0;
        const edit = this.pendingEdit;
        this.pendingEdit = false;
        this.holdCursor = false;
        if (!node) return;
        this.selected.set(node.id);
        if (edit) queueMicrotask(() => this.startEdit(node.id));
      });
    });
    effect(() => {
      const request = this.bridge.focusRequest();
      const path = this.path();
      const svg = this.svgEl()?.nativeElement;
      if (!request || request.path !== path || !svg) return;
      const node = nodeAtLine(this.tree(), request.line);
      if (!node || !untracked(() => this.inFocusedBranch(node.id))) return;
      this.selected.set(node.id);
      queueMicrotask(() => this.ensureNodeVisible(node.id));
    });
    effect((onCleanup) => {
      const svg = this.svgEl()?.nativeElement;
      if (!svg) return;
      let width = svg.clientWidth;
      let height = svg.clientHeight;
      const observer = new ResizeObserver(() => {
        if (width === svg.clientWidth && height === svg.clientHeight) return;
        width = svg.clientWidth;
        height = svg.clientHeight;
        if (this.branchFocus()) this.fit();
        else this.ensureNodeVisible(this.selected());
      });
      observer.observe(svg);
      onCleanup(() => observer.disconnect());
    });
    effect(() => {
      const cursor = this.bridge.cursor();
      const built = this.tree();
      const path = this.path();
      if (!cursor || cursor.path !== path) return;
      const node = nodeAtLine(built, cursor.line);
      if (!node) return;
      untracked(() => {
        if (this.holdCursor || this.selected() === node.id || !this.inFocusedBranch(node.id))
          return;
        this.selected.set(node.id);
        this.ensureNodeVisible(node.id);
      });
    });
  }

  ngOnDestroy(): void {
    if (this.frame) cancelAnimationFrame(this.frame);
    if (this.clickTimer) clearTimeout(this.clickTimer);
    if (this.glideTimer) clearTimeout(this.glideTimer);
  }

  protected htmlFor(id: string): SafeHtml {
    return this.html().get(id) ?? '';
  }

  protected xOf(box: Box): number {
    const from = this.origins.get(box.id);
    if (!from) return box.x;
    const t = ease(this.anim());
    return from.x + (box.x - from.x) * t;
  }

  protected yOf(box: Box): number {
    const from = this.origins.get(box.id);
    if (!from) return box.y;
    const t = ease(this.anim());
    return from.y + (box.y - from.y) * t;
  }

  protected linkPath(link: Link): string {
    const from = this.flat().find((box) => box.id === link.from);
    const to = this.flat().find((box) => box.id === link.to);
    if (!from || !to) return '';
    const x1 = this.xOf(from) + from.w;
    const y1 = this.yOf(from) + from.h / 2;
    const x2 = this.xOf(to);
    const y2 = this.yOf(to) + to.h / 2;
    const bend = Math.max(28, (x2 - x1) / 2);
    return `M ${x1} ${y1} C ${x1 + bend} ${y1}, ${x2 - bend} ${y2}, ${x2} ${y2}`;
  }

  protected foldLabel(box: Box): string {
    return this.visibleFolds().has(box.id) ? String(box.descendants) : '–';
  }

  protected zoom(factor: number): void {
    this.scale.update((value) => clamp(value * factor));
  }

  protected inFocusedBranch(id: string): boolean {
    return this.focusedNodes()?.has(id) ?? true;
  }

  protected focusBranch(): void {
    const tree = this.tree();
    const id = this.selected();
    if (!findMindNode(tree, id)) return;
    const folds = new Set(this.collapsed());
    folds.delete(id);
    for (let parent = findParent(tree, id); parent; parent = findParent(tree, parent.id))
      folds.delete(parent.id);
    this.branchFocus.set({
      id,
      folds,
      viewport: { x: this.panX(), y: this.panY(), scale: this.scale() },
    });
    this.fit();
  }

  protected showAllBranches(): void {
    const focus = this.branchFocus();
    if (!focus) return;
    this.branchFocus.set(null);
    if (!this.flat().some((box) => box.id === this.selected())) {
      const visible = new Set(this.flat().map((box) => box.id));
      const tree = this.tree();
      let node = findMindNode(tree, this.selected());
      while (node && !visible.has(node.id)) node = findParent(tree, node.id);
      this.selected.set(node?.id ?? tree.id);
    }
    this.glide();
    this.panX.set(focus.viewport.x);
    this.panY.set(focus.viewport.y);
    this.scale.set(focus.viewport.scale);
  }

  protected fit(): void {
    const svg = this.svgEl()?.nativeElement;
    const boxes = this.flat().filter((box) => this.inFocusedBranch(box.id));
    if (!svg || !boxes.length) return;
    const minX = Math.min(...boxes.map((box) => box.x));
    const minY = Math.min(...boxes.map((box) => box.y));
    const maxX = Math.max(...boxes.map((box) => box.x + box.w + 28));
    const maxY = Math.max(...boxes.map((box) => box.y + box.h));
    const width = Math.max(1, maxX - minX);
    const height = Math.max(1, maxY - minY);
    const pad = 32;
    const availableW = svg.clientWidth || 640;
    const availableH = svg.clientHeight || 420;
    this.glide();
    this.scale.set(
      clamp(Math.min((availableW - pad * 2) / width, (availableH - pad * 2) / height)),
    );
    const scale = this.scale();
    this.panX.set((availableW - width * scale) / 2 - minX * scale);
    this.panY.set((availableH - height * scale) / 2 - minY * scale);
  }

  protected centre(): void {
    this.centreOn(this.selected() || this.flat()[0]?.id || 'root', true);
  }

  protected expandAll(): void {
    this.setCollapsed(new Set());
  }

  protected collapseAll(): void {
    const next = new Set<string>();
    const walk = (node: MindNode) => {
      if (node.children.length) next.add(node.id);
      for (const child of node.children) walk(child);
    };
    walk(this.tree());
    this.setCollapsed(next);
  }

  protected onLevel(event: Event): void {
    const target = event.target;
    if (!(target instanceof HTMLSelectElement)) return;
    const level = Number(target.value);
    if (!level) {
      this.expandAll();
      return;
    }
    const next = new Set<string>();
    const walk = (node: MindNode, depth: number) => {
      if (depth >= level && node.children.length) next.add(node.id);
      for (const child of node.children) walk(child, depth + 1);
    };
    walk(this.tree(), 0);
    this.setCollapsed(next);
  }

  protected exportSvg(): void {
    this.download(
      new Blob([this.standaloneSvg()], { type: 'image/svg+xml' }),
      `${stem(this.path())}-mind-map.svg`,
    );
  }

  protected exportPng(): void {
    const { width, height, originX, originY } = this.bounds();
    const ratio = 2;
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.ceil(width * ratio));
    canvas.height = Math.max(1, Math.ceil(height * ratio));
    const context = canvas.getContext('2d');
    if (!context) return;
    context.scale(ratio, ratio);
    context.fillStyle = this.cssColor('--canvas-background', '#1e1e1e');
    context.fillRect(0, 0, width, height);
    const ink = this.cssColor('--ink', '#222');
    context.lineWidth = 1.6;
    context.font = '13.5px sans-serif';
    context.textBaseline = 'middle';
    for (const link of this.links()) {
      const from = this.flat().find((box) => box.id === link.from);
      const to = this.flat().find((box) => box.id === link.to);
      if (!from || !to) continue;
      context.strokeStyle = link.color;
      context.beginPath();
      const x1 = from.x + originX + from.w;
      const y1 = from.y + originY + from.h / 2;
      const x2 = to.x + originX;
      const y2 = to.y + originY + to.h / 2;
      const bend = Math.max(28, (x2 - x1) / 2);
      context.moveTo(x1, y1);
      context.bezierCurveTo(x1 + bend, y1, x2 - bend, y2, x2, y2);
      context.stroke();
    }
    for (const box of this.flat()) {
      const x = box.x + originX;
      const y = box.y + originY;
      roundRect(context, x, y, box.w, box.h, 8);
      context.fillStyle = this.cssColor('--card', '#fff');
      context.fill();
      context.strokeStyle = box.color;
      context.lineWidth = box.id === this.selected() ? 2.75 : 1.5;
      context.stroke();
      context.fillStyle = ink;
      context.fillText(box.text, x + 12, y + box.h / 2, box.w - 20);
    }
    canvas.toBlob((blob) => {
      if (blob) this.download(blob, `${stem(this.path())}-mind-map.png`);
    }, 'image/png');
  }

  protected wheel(event: WheelEvent): void {
    event.preventDefault();
    const svg = this.svgEl()?.nativeElement;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const mx = event.clientX - rect.left;
    const my = event.clientY - rect.top;
    const current = this.scale();
    const next = clamp(current * (event.deltaY > 0 ? 0.92 : 1.08));
    const ratio = next / current;
    this.panX.set(mx - (mx - this.panX()) * ratio);
    this.panY.set(my - (my - this.panY()) * ratio);
    this.scale.set(next);
  }

  protected down(event: PointerEvent): void {
    if (event.button !== 0 && event.pointerType === 'mouse') return;
    this.pointers.down(event.pointerId, event.clientX, event.clientY);
    if (this.pointers.pinching) {
      const pair = this.pointers.pair();
      this.gesture = null;
      if (!pair) return;
      const center = pointerMidpoint(pair[0], pair[1]);
      this.pointers.pinch = {
        distance: Math.max(1, pointerDistance(pair[0], pair[1])),
        zoom: this.scale(),
        panX: this.panX(),
        panY: this.panY(),
        cx: center.x,
        cy: center.y,
      };
      return;
    }
    this.focusMap();
    const target = event.target;
    if (!(target instanceof Element) || target.closest('.mind-fold')) return;
    const node = target.closest('.mind-node');
    const id = node?.getAttribute('data-id') ?? '';
    this.pressedId = id;
    this.gesture = {
      kind: node && !this.platform.mobile() ? 'node' : 'pan',
      id,
      x: event.clientX,
      y: event.clientY,
      panX: this.panX(),
      panY: this.panY(),
      moved: false,
    };
    if (!node || this.platform.mobile()) {
      this.gesturing.set(true);
      (event.currentTarget as Element).setPointerCapture?.(event.pointerId);
    }
  }

  protected move(event: PointerEvent): void {
    this.pointers.move(event.pointerId, event.clientX, event.clientY);
    if (this.pointers.pinch && this.pointers.pinching) {
      const pair = this.pointers.pair();
      if (!pair) return;
      const next = applyPinch(
        this.pointers.pinch,
        pointerDistance(pair[0], pair[1]),
        pointerMidpoint(pair[0], pair[1]),
        0.2,
        2.8,
      );
      this.scale.set(next.zoom);
      this.panX.set(next.panX);
      this.panY.set(next.panY);
      return;
    }
    const gesture = this.gesture;
    if (!gesture) return;
    const distance = Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y);
    if (distance > 10) gesture.moved = true;
    if (gesture.kind === 'node' && gesture.moved && !this.dragId) {
      this.gesturing.set(true);
      (event.currentTarget as Element).setPointerCapture?.(event.pointerId);
    }
    if (gesture.kind === 'pan') {
      this.panX.set(gesture.panX + event.clientX - gesture.x);
      this.panY.set(gesture.panY + event.clientY - gesture.y);
      return;
    }
    if (!gesture.moved) return;
    this.dragId = gesture.id;
    const hit = this.nodeAt(event);
    this.dropTarget.set(hit && canReparent(this.tree(), gesture.id, hit) ? hit : null);
  }

  protected up(event: PointerEvent): void {
    const pinching = this.pointers.pinching;
    this.pointers.up(event.pointerId);
    if (pinching) {
      this.suppressClick = true;
      this.gesture = null;
      this.gesturing.set(false);
      return;
    }
    const gesture = this.gesture;
    const drop = this.dropTarget();
    const dragged = this.dragId;
    this.gesture = null;
    this.dragId = null;
    this.dropTarget.set(null);
    this.gesturing.set(false);
    if (!gesture) return;
    if (this.platform.mobile() && gesture.moved) this.suppressClick = true;
    if (gesture.kind === 'node' && gesture.moved) {
      this.suppressClick = true;
      if (dragged && drop) this.reparent(dragged, drop);
      return;
    }
    if (event.type === 'pointercancel') this.suppressClick = true;
  }

  protected nodeClicked(event: MouseEvent): void {
    const id = this.nodeFromEvent(event) || this.pressedId;
    this.pressedId = '';
    if (!id) return;
    if (this.eventInFold(event)) return;
    if (event.target instanceof Element && event.target.closest('a')) event.preventDefault();
    if (this.suppressClick) {
      this.suppressClick = false;
      return;
    }
    const now = performance.now();
    if (id === this.lastNodeId && now - this.lastNodeClick < 450) {
      this.lastNodeId = '';
      this.lastNodeClick = 0;
      this.clearClick();
      this.startEdit(id);
      return;
    }
    this.lastNodeId = id;
    this.lastNodeClick = now;
    this.selected.set(id);
    const linkIndex = this.linkFromEvent(event);
    const split = event.metaKey || event.ctrlKey;
    this.clearClick();
    this.clickTimer = setTimeout(() => {
      this.clickTimer = null;
      if (this.editing()) return;
      this.follow(id, split, linkIndex);
    }, 280);
  }

  protected editFromEvent(event: MouseEvent): void {
    const id = this.nodeFromEvent(event);
    if (!id || this.eventInFold(event)) return;
    event.preventDefault();
    event.stopPropagation();
    this.lastNodeId = '';
    this.clearClick();
    this.startEdit(id);
  }

  protected toggleFold(event: MouseEvent, id: string): void {
    event.stopPropagation();
    event.preventDefault();
    this.clearClick();
    this.toggleId(id);
  }

  protected onMapKey(event: KeyboardEvent): void {
    if (
      event.target instanceof Element &&
      event.target.closest('input, textarea, select, button, a')
    )
      return;
    const key = event.key;
    if (key === 'Escape' && this.branchFocus()) {
      this.showAllBranches();
    } else if (key === 'ArrowDown') {
      event.preventDefault();
      this.moveSibling(1);
    } else if (key === 'ArrowUp') {
      event.preventDefault();
      this.moveSibling(-1);
    } else if (key === 'ArrowRight') {
      event.preventDefault();
      this.moveInto();
    } else if (key === 'ArrowLeft') {
      event.preventDefault();
      this.moveOut();
    } else if (key === 'Enter') {
      event.preventDefault();
      if (event.shiftKey) this.addSibling(this.selected());
      else this.follow(this.selected(), event.metaKey || event.ctrlKey);
    } else if (key === ' ') {
      event.preventDefault();
      this.toggleId(this.selected());
    } else if (key === 'Tab') {
      event.preventDefault();
      this.addChild(this.selected());
    } else if (key === 'Delete' || key === 'Backspace') {
      event.preventDefault();
      this.removeNode(this.selected());
    } else if (key === 'F2') {
      event.preventDefault();
      this.startEdit(this.selected());
    }
  }

  protected onEditInput(event: Event): void {
    if (event.target instanceof HTMLInputElement) this.draft = event.target.value;
  }

  protected onEditKey(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      event.preventDefault();
      this.editing.set(null);
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      this.finishEdit(event.shiftKey ? undefined : 'sibling');
      return;
    }
    if (event.key === 'Tab') {
      event.preventDefault();
      this.finishEdit('child');
    }
  }

  protected onEditBlur(): void {
    this.finishEdit();
  }

  private nodeFromEvent(event: Event): string | null {
    for (const item of event.composedPath()) {
      if (item instanceof Element && item.classList.contains('mind-node'))
        return item.getAttribute('data-id');
    }
    return null;
  }

  private linkFromEvent(event: Event): number | undefined {
    for (const item of event.composedPath()) {
      if (item instanceof HTMLElement && item.dataset['mindLink']) {
        const index = Number(item.dataset['mindLink']);
        return Number.isFinite(index) ? index : undefined;
      }
    }
    return undefined;
  }

  private eventInFold(event: Event): boolean {
    return event
      .composedPath()
      .some((item) => item instanceof Element && item.classList.contains('mind-fold'));
  }

  private follow(id: string, split: boolean, linkIndex?: number): void {
    if (this.editing()) return;
    const node = findMindNode(this.tree(), id);
    if (!node) return;
    this.selected.set(id);
    this.ensureNodeVisible(id);
    if (!split && (linkIndex == null || linkIndex < 0) && node.source) {
      this.preview.set(node);
      return;
    }
    const action: MindActivation =
      this.jumpToSource() && (linkIndex == null || linkIndex < 0)
        ? { type: 'source', line: Math.max(1, node.line), target: '', split }
        : activationForClick(node, { split, linkIndex });
    if (action.type === 'external' && action.href) {
      window.open(action.href, '_blank', 'noopener,noreferrer');
      return;
    }
    this.activate.emit({ ...action, path: this.path() });
  }

  private startEdit(id: string): void {
    if (this.readonly() || !this.vault.writable()) return;
    const node = findMindNode(this.tree(), id);
    const map = this.mapEl()?.nativeElement;
    const nodeEl = map?.querySelector(`[data-id="${cssEscape(id)}"]`);
    if (!node || node.derived || !map || !(nodeEl instanceof Element)) return;
    const mapBox = map.getBoundingClientRect();
    const rect = nodeEl.getBoundingClientRect();
    this.draft = node.raw;
    this.selected.set(id);
    this.editing.set({
      id,
      raw: node.raw,
      x: rect.left - mapBox.left,
      y: rect.top - mapBox.top,
      w: Math.max(140, rect.width),
      h: Math.max(32, rect.height),
    });
    setTimeout(() => {
      const input = this.renameEl()?.nativeElement;
      if (!input) return;
      input.value = node.raw;
      input.focus();
      input.select();
    }, 0);
  }

  private finishEdit(and?: 'child' | 'sibling'): void {
    const edit = this.editing();
    if (!edit) return;
    this.editing.set(null);
    const title = stem(this.path());
    let markdown = this.vault.text(this.path());
    let built = this.tree();
    let id = edit.id;
    const node = findMindNode(built, id);
    const raw = this.draft.trim();
    if (node && raw && raw !== node.raw) {
      const renamed = renameNode(markdown, built, id, raw);
      markdown = renamed.markdown;
      built = buildMindMap(markdown, title);
      id = nodeAtLine(built, renamed.focusLine)?.id ?? id;
    }
    if (and === 'child') {
      const next = addChildNode(markdown, built, id);
      this.persist(next.markdown, next.focusLine, true);
      return;
    }
    if (and === 'sibling') {
      const next = addSiblingNode(markdown, built, id);
      this.persist(next.markdown, next.focusLine, true);
      return;
    }
    if (node && raw && raw !== node.raw) this.persist(markdown, node.line || 1, false);
  }

  private addChild(id: string): void {
    if (findMindNode(this.tree(), id)?.derived) return;
    const next = addChildNode(this.vault.text(this.path()), this.tree(), id);
    this.persist(next.markdown, next.focusLine, true);
  }

  private addSibling(id: string): void {
    if (findMindNode(this.tree(), id)?.derived) return;
    const next = addSiblingNode(this.vault.text(this.path()), this.tree(), id);
    this.persist(next.markdown, next.focusLine, true);
  }

  private removeNode(id: string): void {
    if (findMindNode(this.tree(), id)?.derived) return;
    const next = deleteMindNode(this.vault.text(this.path()), this.tree(), id);
    this.persist(next.markdown, next.focusLine, false);
  }

  private reparent(id: string, parentId: string): void {
    if (findMindNode(this.tree(), id)?.derived || findMindNode(this.tree(), parentId)?.derived)
      return;
    const next = reparentMindNode(this.vault.text(this.path()), this.tree(), id, parentId);
    this.persist(next.markdown, next.focusLine, false);
  }

  private persist(markdown: string, focusLine: number, edit: boolean): void {
    if (markdown === this.vault.text(this.path())) {
      const node = nodeAtLine(this.tree(), focusLine);
      if (node) this.selected.set(node.id);
      if (edit && node) this.startEdit(node.id);
      return;
    }
    if (this.readonly() || !this.vault.writable()) {
      this.vault.error.set('This vault is read-only.');
      return;
    }
    this.pendingLine = focusLine;
    this.pendingEdit = edit;
    this.holdCursor = true;
    const path = this.path();
    void this.vault.writeText(path, markdown, 'mind-map').then(() => {
      if (this.vault.text(path) === markdown) return;
      this.holdCursor = false;
      this.pendingLine = 0;
      this.pendingEdit = false;
    });
  }

  private toggleId(id: string): void {
    const node = findMindNode(this.tree(), id);
    if (!node?.children.length) return;
    const next = new Set(this.visibleFolds());
    if (next.has(id)) next.delete(id);
    else next.add(id);
    this.setCollapsed(next);
    if (!this.flat().some((box) => box.id === this.selected())) this.selected.set(id);
  }

  private moveSibling(delta: number): void {
    const id = this.selected();
    const parent = findParent(this.tree(), id);
    if (!parent) {
      const first = this.tree().children.find((child) => this.isVisible(child));
      if (delta > 0 && first) this.select(first.id);
      return;
    }
    const siblings = parent.children.filter((child) => this.isVisible(child));
    const index = siblings.findIndex((child) => child.id === id);
    const next = siblings[index + delta];
    if (next) this.select(next.id);
  }

  private moveInto(): void {
    const node = findMindNode(this.tree(), this.selected());
    if (!node?.children.length) return;
    if (this.visibleFolds().has(node.id)) this.toggleId(node.id);
    const first = node.children[0];
    if (first) this.select(first.id);
  }

  private moveOut(): void {
    const node = findMindNode(this.tree(), this.selected());
    if (!node) return;
    if (node.children.length && !this.visibleFolds().has(node.id)) {
      this.toggleId(node.id);
      return;
    }
    const parent = findParent(this.tree(), node.id);
    if (parent) this.select(parent.id);
  }

  private select(id: string): void {
    this.selected.set(id);
    this.centreOn(id, false);
  }

  private isVisible(node: MindNode): boolean {
    const parent = findParent(this.tree(), node.id);
    if (!parent) return true;
    if (this.visibleFolds().has(parent.id)) return false;
    return this.isVisible(parent);
  }

  private ensureNodeVisible(id: string): void {
    const svg = this.svgEl()?.nativeElement;
    const box = this.flat().find((item) => item.id === id);
    if (!svg || !box) return;
    const scale = this.scale();
    const x = box.x * scale + this.panX();
    const y = box.y * scale + this.panY();
    if (
      x < 8 ||
      y < 8 ||
      x + box.w * scale > svg.clientWidth - 8 ||
      y + box.h * scale > svg.clientHeight - 8
    ) {
      this.centreOn(id, false, true);
    }
  }

  private centreOn(id: string, glide: boolean, fitNode = false): void {
    const svg = this.svgEl()?.nativeElement;
    const box = this.flat().find((item) => item.id === id);
    if (!svg || !box || svg.clientWidth < 20) return;
    if (glide) this.glide();
    if (fitNode && svg.clientHeight > 24) {
      const scale = Math.min(
        (svg.clientWidth - 20) / (box.w + 28),
        (svg.clientHeight - 20) / box.h,
      );
      this.scale.update((current) => clamp(Math.min(current, scale)));
    }
    const scale = this.scale();
    this.panX.set(svg.clientWidth / 2 - (box.x + box.w / 2) * scale);
    this.panY.set(svg.clientHeight / 2 - (box.y + box.h / 2) * scale);
  }

  private nodeAt(event: PointerEvent): string | null {
    const element = document.elementFromPoint(event.clientX, event.clientY);
    return element instanceof Element
      ? (element.closest('.mind-node')?.getAttribute('data-id') ?? null)
      : null;
  }

  private setCollapsed(next: Set<string>): void {
    const focus = this.branchFocus();
    if (focus) {
      const tree = this.tree();
      for (let parent = findParent(tree, focus.id); parent; parent = findParent(tree, parent.id))
        next.delete(parent.id);
      this.branchFocus.set({ ...focus, folds: next });
      return;
    }
    this.collapsed.set(next);
    if (!this.foldKeyLoaded) return;
    try {
      localStorage.setItem(this.foldKeyLoaded, JSON.stringify([...next]));
    } catch {
      /* the fold memory is a convenience */
    }
  }

  private focusMap(): void {
    this.mapEl()?.nativeElement.focus({ preventScroll: true });
  }

  private clearClick(): void {
    if (!this.clickTimer) return;
    clearTimeout(this.clickTimer);
    this.clickTimer = null;
  }

  private glide(): void {
    this.gliding.set(true);
    if (this.glideTimer) clearTimeout(this.glideTimer);
    this.glideTimer = setTimeout(() => this.gliding.set(false), 320);
  }

  private beginAnimation(next: Box[]): void {
    const reduce =
      typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    const origins = new Map<string, { x: number; y: number }>();
    for (const box of next) {
      const previous = this.shown.get(box.id) ?? this.shown.get(box.parentId);
      origins.set(box.id, previous ?? { x: box.x, y: box.y });
    }
    this.origins = origins;
    if (reduce || this.shown.size === 0) {
      this.shown = new Map(next.map((box) => [box.id, { x: box.x, y: box.y }]));
      this.anim.set(1);
      return;
    }
    this.anim.set(0);
    if (this.frame) cancelAnimationFrame(this.frame);
    const started = performance.now();
    const step = (now: number) => {
      const progress = Math.min(1, (now - started) / 280);
      this.anim.set(progress);
      for (const box of this.flat()) this.shown.set(box.id, { x: this.xOf(box), y: this.yOf(box) });
      if (progress < 1) this.frame = requestAnimationFrame(step);
      else this.frame = 0;
    };
    this.frame = requestAnimationFrame(step);
  }

  private bounds(): { width: number; height: number; originX: number; originY: number } {
    const boxes = this.flat();
    const pad = 28;
    const minX = Math.min(...boxes.map((box) => box.x));
    const minY = Math.min(...boxes.map((box) => box.y));
    const maxX = Math.max(...boxes.map((box) => box.x + box.w + 28));
    const maxY = Math.max(...boxes.map((box) => box.y + box.h));
    return {
      width: maxX - minX + pad * 2,
      height: maxY - minY + pad * 2,
      originX: pad - minX,
      originY: pad - minY,
    };
  }

  private standaloneSvg(): string {
    const { width, height, originX, originY } = this.bounds();
    const ink = this.cssColor('--ink', '#222');
    const card = this.cssColor('--card', '#fff');
    const background = this.cssColor('--canvas-background', '#fff');
    const parts = this.links().flatMap((link) => {
      const from = this.flat().find((box) => box.id === link.from);
      const to = this.flat().find((box) => box.id === link.to);
      if (!from || !to) return [];
      const x1 = from.x + originX + from.w;
      const y1 = from.y + originY + from.h / 2;
      const x2 = to.x + originX;
      const y2 = to.y + originY + to.h / 2;
      const bend = Math.max(28, (x2 - x1) / 2);
      return [
        `<path d="M ${x1} ${y1} C ${x1 + bend} ${y1}, ${x2 - bend} ${y2}, ${x2} ${y2}" fill="none" stroke="${link.color}" stroke-width="1.6"/>`,
      ];
    });
    for (const box of this.flat()) {
      const x = box.x + originX;
      const y = box.y + originY;
      parts.push(
        `<rect x="${x}" y="${y}" width="${box.w}" height="${box.h}" rx="8" fill="${card}" stroke="${box.color}" stroke-width="${box.id === this.selected() ? 2.75 : 1.5}"/>`,
      );
      parts.push(
        `<foreignObject x="${x}" y="${y}" width="${box.w}" height="${box.h}"><div xmlns="http://www.w3.org/1999/xhtml" style="box-sizing:border-box;height:100%;display:flex;align-items:center;padding:4px 10px;color:${ink};font:13.5px/1.35 sans-serif;overflow:hidden;">${box.html}</div></foreignObject>`,
      );
    }
    return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><rect width="100%" height="100%" fill="${background}"/>${parts.join('')}</svg>`;
  }

  private cssColor(name: string, fallback: string): string {
    const host = this.mapEl()?.nativeElement ?? document.documentElement;
    const value = getComputedStyle(host).getPropertyValue(name).trim();
    return value || fallback;
  }

  private download(blob: Blob, name: string): void {
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = name;
    anchor.click();
    URL.revokeObjectURL(url);
  }
}

function layoutTree(
  node: MindNode,
  collapsed: Set<string>,
  depth = 0,
  color = ROOT_COLOR,
  parentId = '',
  roomy = false,
): Box {
  const size = measure(node.text, roomy);
  const open = !collapsed.has(node.id) && node.children.length > 0;
  const children = open
    ? node.children.map((child, index) =>
        layoutTree(
          child,
          collapsed,
          depth + 1,
          depth === 0 ? BRANCHES[index % BRANCHES.length]! : color,
          node.id,
          roomy,
        ),
      )
    : [];
  const kids =
    children.reduce((sum, child) => sum + child.subtree, 0) + 16 * Math.max(0, children.length - 1);
  const subtree = Math.max(size.h, kids);
  let cursor = (subtree - kids) / 2;
  for (const child of children) {
    shift(child, size.w + 72, cursor);
    cursor += child.subtree + 16;
  }
  return {
    id: node.id,
    text: node.text,
    html: node.html,
    x: 0,
    y: (subtree - size.h) / 2,
    w: size.w,
    h: size.h,
    depth,
    color,
    parentId,
    descendants: countDescendants(node),
    hasChildren: node.children.length > 0,
    subtree,
    children,
  };
}

function shift(box: Box, dx: number, dy: number): void {
  box.x += dx;
  box.y += dy;
  for (const child of box.children) shift(child, dx, dy);
}

function flatten(box: Box, into: Box[] = []): Box[] {
  into.push(box);
  for (const child of box.children) flatten(child, into);
  return into;
}

function linksOf(box: Box, into: Link[] = []): Link[] {
  for (const child of box.children) {
    into.push({ id: `${box.id}>${child.id}`, from: box.id, to: child.id, color: child.color });
    linksOf(child, into);
  }
  return into;
}

function countDescendants(node: MindNode): number {
  let count = 0;
  const walk = (item: MindNode) => {
    for (const child of item.children) {
      count += 1;
      walk(child);
    }
  };
  walk(node);
  return count;
}

function measure(text: string, roomy = false): { w: number; h: number } {
  const max = roomy ? 300 : 248;
  const natural = Math.max(roomy ? 64 : 28, text.length * (roomy ? 9.4 : 7.15));
  const inner = Math.min(max, natural);
  const lines = Math.max(1, Math.ceil(natural / max));
  return {
    w: inner + (roomy ? 36 : 26),
    h: Math.max(roomy ? 52 : 36, lines * (roomy ? 26 : 18) + (roomy ? 20 : 16)),
  };
}

function clamp(value: number): number {
  return Math.min(2.6, Math.max(0.25, value));
}

function ease(value: number): number {
  const t = Math.min(1, Math.max(0, value));
  return 1 - Math.pow(1 - t, 3);
}

function readFolds(key: string): Set<string> {
  try {
    const raw = localStorage.getItem(key);
    const ids = raw ? (JSON.parse(raw) as unknown) : [];
    return new Set(
      Array.isArray(ids) ? ids.filter((id): id is string => typeof id === 'string') : [],
    );
  } catch {
    return new Set();
  }
}

function cssEscape(value: string): string {
  return typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(value) : value.replace(/"/g, '\\"');
}

function roundRect(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  context.beginPath();
  context.moveTo(x + radius, y);
  context.arcTo(x + width, y, x + width, y + height, radius);
  context.arcTo(x + width, y + height, x, y + height, radius);
  context.arcTo(x, y + height, x, y, radius);
  context.arcTo(x, y, x + width, y, radius);
  context.closePath();
}
