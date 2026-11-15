import { AfterViewInit, Component, ElementRef, OnDestroy, effect, inject, input, output, signal, viewChild } from '@angular/core';
import { buildGraph, filterGraph, groupColor, neighborhood, type GraphModel } from './lib/graph';
import { VaultService } from './vault.service';

interface SimNode {
  id: string;
  label: string;
  path?: string;
  unresolved: boolean;
  group: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
}

@Component({
  selector: 'app-graph-view',
  template: `
    <div class="graph-view" data-testid="graph-view">
      <div class="canvas-toolbar">
        <strong>{{ scope() === 'local' ? 'Local graph' : 'Graph view' }}</strong>
        <span class="quiet">{{ label() }}</span>
        <button type="button" (click)="showSettings.update((open) => !open)">Display</button>
      </div>
      <div class="graph-stage">
        @if (showSettings()) {
          <aside class="graph-controls">
            <label>Search<input [value]="query()" (input)="query.set($any($event.target).value)" /></label>
            <label class="check"><input type="checkbox" [checked]="showTags()" (change)="showTags.set($any($event.target).checked)" /> Tags</label>
            <label class="check"><input type="checkbox" [checked]="showAttachments()" (change)="showAttachments.set($any($event.target).checked)" /> Attachments</label>
            <label class="check"><input type="checkbox" [checked]="showOrphans()" (change)="showOrphans.set($any($event.target).checked)" /> Orphans</label>
            <label class="check"><input type="checkbox" [checked]="showUnresolved()" (change)="showUnresolved.set($any($event.target).checked)" /> Unresolved</label>
            @if (scope() === 'local') {
              <label>Depth <input type="range" min="1" max="3" [value]="depth()" (input)="depth.set(+$any($event.target).value)" /></label>
            }
            <label>Node size <input type="range" min="0.6" max="2.2" step="0.1" [value]="nodeSize()" (input)="nodeSize.set(+$any($event.target).value)" /></label>
            <label>Link distance <input type="range" min="60" max="280" [value]="linkDistance()" (input)="linkDistance.set(+$any($event.target).value)" /></label>
            <label>Repel <input type="range" min="0.4" max="2.4" step="0.1" [value]="repel()" (input)="repel.set(+$any($event.target).value)" /></label>
            <label>Center force <input type="range" min="0.2" max="2" step="0.1" [value]="center()" (input)="center.set(+$any($event.target).value)" /></label>
            <div class="graph-groups">
              @for (group of groups(); track group) {
                <button type="button" (click)="toggleGroup(group)"><span class="swatch" [style.background]="color(group)"></span>{{ group }}</button>
              }
            </div>
          </aside>
        }
        <canvas #surface (pointerdown)="down($event)" (pointermove)="move($event)" (pointerup)="up($event)" (pointerleave)="up($event)" (wheel)="wheel($event)"></canvas>
      </div>
    </div>
  `
})
export class GraphViewComponent implements AfterViewInit, OnDestroy {
  readonly scope = input<'vault' | 'local'>('vault');
  readonly focusPath = input<string | null>(null);
  readonly openPath = output<string>();

  private readonly surface = viewChild.required<ElementRef<HTMLCanvasElement>>('surface');
  private readonly host = inject(ElementRef<HTMLElement>);
  private readonly vault = inject(VaultService);
  protected readonly query = signal('');
  protected readonly showTags = signal(true);
  protected readonly showAttachments = signal(false);
  protected readonly showOrphans = signal(true);
  protected readonly showUnresolved = signal(true);
  protected readonly showSettings = signal(true);
  protected readonly depth = signal(1);
  protected readonly nodeSize = signal(1);
  protected readonly linkDistance = signal(140);
  protected readonly repel = signal(1);
  protected readonly center = signal(1);
  protected readonly hiddenGroups = signal<string[]>([]);
  protected readonly groups = signal<string[]>([]);
  private nodes: SimNode[] = [];
  private links: Array<{ source: number; target: number }> = [];
  private frame = 0;
  private running = false;
  private panX = 0;
  private panY = 0;
  private scale = 1;
  private drag: { kind: 'pan' | 'node'; id?: string; x: number; y: number; moved: boolean } | null = null;
  private observer: ResizeObserver | null = null;

  constructor() {
    effect(() => {
      const texts = this.vault.texts();
      const files = this.vault.filePaths();
      const model = filterGraph(buildGraph(texts, files), {
        query: this.query(),
        showTags: this.showTags(),
        showAttachments: this.showAttachments(),
        showOrphans: this.showOrphans(),
        showUnresolved: this.showUnresolved(),
        hiddenGroups: this.hiddenGroups()
      });
      const scoped = this.scope() === 'local' ? neighborhood(model, this.focusPath(), this.depth()) : model;
      this.linkDistance();
      this.repel();
      this.center();
      this.nodeSize();
      this.groups.set([...new Set(scoped.nodes.map((node) => node.group))].sort());
      this.load(scoped);
    });
  }

  ngAfterViewInit(): void {
    const canvas = this.surface().nativeElement;
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(this.host.nativeElement);
    this.resize();
  }

  ngOnDestroy(): void {
    this.running = false;
    cancelAnimationFrame(this.frame);
    this.observer?.disconnect();
  }

  protected label(): string {
    return `${this.nodes.length} notes · ${this.links.length} links`;
  }

  protected color(group: string): string {
    return groupColor(group);
  }

  protected toggleGroup(group: string): void {
    this.hiddenGroups.update((groups) => groups.includes(group) ? groups.filter((item) => item !== group) : [...groups, group]);
  }

  protected down(event: PointerEvent): void {
    const hit = this.hit(event);
    this.drag = { kind: hit ? 'node' : 'pan', id: hit?.id, x: event.clientX, y: event.clientY, moved: false };
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
  }

  protected move(event: PointerEvent): void {
    if (!this.drag) return;
    const dx = event.clientX - this.drag.x;
    const dy = event.clientY - this.drag.y;
    if (Math.hypot(dx, dy) > 3) this.drag.moved = true;
    this.drag.x = event.clientX;
    this.drag.y = event.clientY;
    if (this.drag.kind === 'pan') {
      this.panX += dx;
      this.panY += dy;
    } else {
      const node = this.nodes.find((item) => item.id === this.drag?.id);
      if (node) {
        node.x += dx / this.scale;
        node.y += dy / this.scale;
        node.vx = 0;
        node.vy = 0;
      }
    }
    this.draw();
  }

  protected up(event: PointerEvent): void {
    const drag = this.drag;
    this.drag = null;
    if (!drag?.moved && drag?.kind === 'node') {
      const node = this.nodes.find((item) => item.id === drag.id);
      if (node?.path) this.openPath.emit(node.path);
    }
    if (event.currentTarget instanceof HTMLElement && event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }

  protected wheel(event: WheelEvent): void {
    event.preventDefault();
    const next = Math.min(2.6, Math.max(0.25, this.scale * (event.deltaY > 0 ? 0.92 : 1.08)));
    this.scale = next;
    this.draw();
  }

  private hit(event: PointerEvent): SimNode | undefined {
    const point = this.world(event);
    return this.nodes.find((node) => Math.hypot(node.x - point.x, node.y - point.y) < 16);
  }

  private world(event: PointerEvent): { x: number; y: number } {
    const rect = this.surface().nativeElement.getBoundingClientRect();
    return { x: (event.clientX - rect.left - this.panX) / this.scale, y: (event.clientY - rect.top - this.panY) / this.scale };
  }

  private load(model: GraphModel): void {
    const previous = new Map(this.nodes.map((node) => [node.id, node]));
    const width = this.surface()?.nativeElement.clientWidth || 800;
    const height = this.surface()?.nativeElement.clientHeight || 600;
    this.nodes = model.nodes.map((node, index) => {
      const kept = previous.get(node.id);
      const angle = (index / Math.max(1, model.nodes.length)) * Math.PI * 2;
      return {
        id: node.id,
        label: node.label,
        path: node.path,
        unresolved: node.unresolved,
        group: node.group,
        x: kept?.x ?? width / 2 + Math.cos(angle) * 180,
        y: kept?.y ?? height / 2 + Math.sin(angle) * 180,
        vx: kept?.vx ?? 0,
        vy: kept?.vy ?? 0
      };
    });
    const index = new Map(this.nodes.map((node, i) => [node.id, i]));
    this.links = model.links.flatMap((link) => {
      const source = index.get(link.source);
      const target = index.get(link.target);
      return source === undefined || target === undefined ? [] : [{ source, target }];
    });
    this.kick();
  }

  private kick(): void {
    if (this.running) return;
    this.running = true;
    let steps = 0;
    const tick = () => {
      if (!this.running) return;
      this.simulate();
      this.draw();
      steps += 1;
      if (steps < 280) this.frame = requestAnimationFrame(tick);
      else this.running = false;
    };
    this.frame = requestAnimationFrame(tick);
  }

  private simulate(): void {
    const nodes = this.nodes;
    const repel = 5200 * this.repel();
    const distance = this.linkDistance();
    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        const a = nodes[i]!;
        const b = nodes[j]!;
        let dx = b.x - a.x || 0.1;
        let dy = b.y - a.y || 0.1;
        const dist = Math.hypot(dx, dy) || 1;
        const force = repel / (dist * dist);
        dx = (dx / dist) * force;
        dy = (dy / dist) * force;
        a.vx -= dx;
        a.vy -= dy;
        b.vx += dx;
        b.vy += dy;
      }
    }
    for (const link of this.links) {
      const a = nodes[link.source]!;
      const b = nodes[link.target]!;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dist = Math.hypot(dx, dy) || 1;
      const force = (dist - distance) * 0.012;
      a.vx += (dx / dist) * force;
      a.vy += (dy / dist) * force;
      b.vx -= (dx / dist) * force;
      b.vy -= (dy / dist) * force;
    }
    const canvas = this.surface()?.nativeElement;
    const cx = (canvas?.clientWidth ?? 800) / 2;
    const cy = (canvas?.clientHeight ?? 600) / 2;
    const center = 0.008 * this.center();
    for (const node of nodes) {
      node.vx = (node.vx + (cx - node.x) * center) * 0.78;
      node.vy = (node.vy + (cy - node.y) * center) * 0.78;
      node.x += node.vx;
      node.y += node.vy;
    }
  }

  private resize(): void {
    const canvas = this.surface()?.nativeElement;
    const host = this.host.nativeElement as HTMLElement;
    if (!canvas) return;
    const ratio = window.devicePixelRatio || 1;
    const height = Math.max(200, host.clientHeight - 42);
    canvas.width = Math.max(1, host.clientWidth * ratio);
    canvas.height = height * ratio;
    canvas.style.width = `${host.clientWidth}px`;
    canvas.style.height = `${height}px`;
    this.draw();
  }

  private draw(): void {
    const canvas = this.surface()?.nativeElement;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const ratio = window.devicePixelRatio || 1;
    ctx.setTransform(ratio * this.scale, 0, 0, ratio * this.scale, this.panX * ratio, this.panY * ratio);
    const width = canvas.clientWidth / this.scale;
    const height = canvas.clientHeight / this.scale;
    ctx.clearRect(-this.panX / this.scale, -this.panY / this.scale, width, height);
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(167, 139, 250, 0.35)';
    for (const link of this.links) {
      const a = this.nodes[link.source];
      const b = this.nodes[link.target];
      if (!a || !b) continue;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
    const ink = getComputedStyle(canvas).color || '#dcddde';
    for (const node of this.nodes) {
      ctx.beginPath();
      ctx.fillStyle = groupColor(node.group);
      ctx.globalAlpha = node.unresolved ? 0.4 : 0.95;
      ctx.arc(node.x, node.y, (node.unresolved ? 4 : 6) * this.nodeSize(), 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 0.9;
      ctx.fillStyle = ink;
      ctx.font = '12px ui-sans-serif, system-ui, sans-serif';
      ctx.fillText(node.label, node.x + 10, node.y + 4);
    }
    ctx.globalAlpha = 1;
  }
}
