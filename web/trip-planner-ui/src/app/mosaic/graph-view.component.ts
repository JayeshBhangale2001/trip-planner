import { AfterViewInit, Component, ElementRef, OnDestroy, effect, inject, input, output, viewChild } from '@angular/core';
import { buildGraph, neighborhood, type GraphModel, type GraphNode } from './lib/graph';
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

const COLORS: Record<string, string> = {
  Days: '#3e8e5e',
  Places: '#3b6fa8',
  Attachments: '#8a6d3b',
  vault: '#b8860b',
  missing: '#8d8380'
};

@Component({
  selector: 'app-graph-view',
  template: `
    <div class="graph-view" data-testid="graph-view">
      <div class="canvas-toolbar">
        <strong>{{ scope() === 'local' ? 'Local graph' : 'Graph' }}</strong>
        <span class="quiet">{{ label() }}</span>
      </div>
      <canvas #surface (click)="click($event)"></canvas>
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
  private nodes: SimNode[] = [];
  private links: Array<{ source: number; target: number }> = [];
  private frame = 0;
  private running = false;

  constructor() {
    effect(() => {
      const texts = this.vault.texts();
      const scope = this.scope();
      const focus = this.focusPath();
      const model = scope === 'local' ? neighborhood(buildGraph(texts), focus) : buildGraph(texts);
      this.load(model);
    });
  }

  ngAfterViewInit(): void {
    const canvas = this.surface().nativeElement;
    const observer = new ResizeObserver(() => this.resize());
    observer.observe(this.host.nativeElement);
    this.resize();
    this.observer = observer;
  }

  ngOnDestroy(): void {
    this.running = false;
    cancelAnimationFrame(this.frame);
    this.observer?.disconnect();
  }

  protected label(): string {
    return `${this.nodes.length} notes · ${this.links.length} links`;
  }

  protected click(event: MouseEvent): void {
    const canvas = this.surface().nativeElement;
    const rect = canvas.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    const hit = this.nodes.find((node) => Math.hypot(node.x - x, node.y - y) < 18 + Math.min(10, node.label.length));
    if (hit?.path) this.openPath.emit(hit.path);
  }

  private observer: ResizeObserver | null = null;

  private load(model: GraphModel): void {
    const previous = new Map(this.nodes.map((node) => [node.id, node]));
    const width = this.surface()?.nativeElement.clientWidth || 800;
    const height = this.surface()?.nativeElement.clientHeight || 600;
    this.nodes = model.nodes.map((node, index) => {
      const kept = previous.get(node.id);
      const angle = (index / Math.max(1, model.nodes.length)) * Math.PI * 2;
      return {
        ...node,
        x: kept?.x ?? width / 2 + Math.cos(angle) * 180,
        y: kept?.y ?? height / 2 + Math.sin(angle) * 180,
        vx: kept?.vx ?? 0,
        vy: kept?.vy ?? 0
      } satisfies SimNode;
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
      if (steps < 360) this.frame = requestAnimationFrame(tick);
      else this.running = false;
    };
    this.frame = requestAnimationFrame(tick);
  }

  private simulate(): void {
    const nodes = this.nodes;
    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        const a = nodes[i]!;
        const b = nodes[j]!;
        let dx = b.x - a.x || 0.1;
        let dy = b.y - a.y || 0.1;
        const dist = Math.hypot(dx, dy) || 1;
        const force = 6200 / (dist * dist);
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
      const force = (dist - 150) * 0.01;
      a.vx += (dx / dist) * force;
      a.vy += (dy / dist) * force;
      b.vx -= (dx / dist) * force;
      b.vy -= (dy / dist) * force;
    }
    const canvas = this.surface()?.nativeElement;
    const cx = (canvas?.clientWidth ?? 800) / 2;
    const cy = (canvas?.clientHeight ?? 600) / 2;
    for (const node of nodes) {
      node.vx = (node.vx + (cx - node.x) * 0.008) * 0.78;
      node.vy = (node.vy + (cy - node.y) * 0.008) * 0.78;
      node.x += node.vx;
      node.y += node.vy;
    }
  }

  private resize(): void {
    const canvas = this.surface()?.nativeElement;
    const host = this.host.nativeElement as HTMLElement;
    if (!canvas) return;
    const ratio = window.devicePixelRatio || 1;
    canvas.width = Math.max(1, host.clientWidth * ratio);
    canvas.height = Math.max(1, Math.max(200, host.clientHeight - 42) * ratio);
    canvas.style.width = `${host.clientWidth}px`;
    canvas.style.height = `${Math.max(200, host.clientHeight - 42)}px`;
    this.draw();
  }

  private draw(): void {
    const canvas = this.surface()?.nativeElement;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const ratio = window.devicePixelRatio || 1;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    ctx.clearRect(0, 0, width, height);
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(120, 100, 70, 0.35)';
    for (const link of this.links) {
      const a = this.nodes[link.source];
      const b = this.nodes[link.target];
      if (!a || !b) continue;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
    for (const node of this.nodes) {
      const color = COLORS[node.group] ?? (node.unresolved ? COLORS['missing'] : COLORS['vault']);
      ctx.beginPath();
      ctx.fillStyle = color ?? '#b8860b';
      ctx.globalAlpha = node.unresolved ? 0.45 : 0.95;
      ctx.arc(node.x, node.y, node.unresolved ? 4 : 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.fillStyle = getComputedStyle(canvas).getPropertyValue('--ink') || '#1c1915';
      ctx.font = '12px "Source Sans 3", sans-serif';
      ctx.fillText(node.label, node.x + 9, node.y + 4);
    }
  }
}

export type { GraphNode };
