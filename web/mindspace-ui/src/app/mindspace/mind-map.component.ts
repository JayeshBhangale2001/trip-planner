import { Component, computed, input, signal } from '@angular/core';
import { buildMindMap, type MindNode } from './lib/mindmap';
import { stem } from './lib/paths';
import { VaultService } from './vault.service';
import { inject } from '@angular/core';

interface Box {
  id: string;
  text: string;
  x: number;
  y: number;
  w: number;
  h: number;
  depth: number;
  children: Box[];
}

@Component({
  selector: 'app-mind-map',
  template: `
    <div class="mind-map" data-testid="mind-map" (wheel)="wheel($event)" (pointerdown)="down($event)" (pointermove)="move($event)" (pointerup)="drag.set(null)">
      <div class="canvas-toolbar">
        <strong>Mind map</strong>
        <span class="quiet">{{ stem(path()) }}</span>
        <button type="button" (click)="fit()">Fit</button>
        <button type="button" (click)="zoom(1.15)">+</button>
        <button type="button" (click)="zoom(1 / 1.15)">−</button>
      </div>
      <svg [attr.viewBox]="'0 0 ' + width() + ' ' + height()" (click)="toggle($event)">
        <g [attr.transform]="'translate(' + panX() + ' ' + panY() + ') scale(' + scale() + ')'">
          @for (link of links(); track link.id) {
            <path [attr.d]="link.d" class="mind-link" />
          }
          @for (box of flat(); track box.id) {
            <g class="mind-node" [attr.transform]="'translate(' + box.x + ' ' + box.y + ')'" [attr.data-id]="box.id">
              <rect [attr.width]="box.w" [attr.height]="box.h" rx="8" [attr.fill]="fill(box.depth)" />
              <text x="12" [attr.y]="box.h / 2 + 4">{{ box.text }}</text>
              @if (hasChildren(box.id)) {
                <circle [attr.cx]="box.w" [attr.cy]="box.h / 2" r="7" class="mind-fold" />
              }
            </g>
          }
        </g>
      </svg>
    </div>
  `
})
export class MindMapComponent {
  readonly path = input.required<string>();
  private readonly vault = inject(VaultService);
  protected readonly stem = stem;
  protected readonly collapsed = signal<Set<string>>(new Set());
  protected readonly scale = signal(1);
  protected readonly panX = signal(40);
  protected readonly panY = signal(40);
  protected readonly drag = signal<{ x: number; y: number; panX: number; panY: number } | null>(null);
  private readonly tree = computed(() => buildMindMap(this.vault.text(this.path()), stem(this.path())));
  private readonly layout = computed(() => layoutTree(this.tree(), this.collapsed()));
  protected readonly flat = computed(() => flatten(this.layout()));
  protected readonly links = computed(() => linksOf(this.layout()));
  protected readonly width = computed(() => Math.max(640, ...this.flat().map((box) => box.x + box.w + 80)));
  protected readonly height = computed(() => Math.max(420, ...this.flat().map((box) => box.y + box.h + 40)));

  protected fill(depth: number): string {
    return ['#7c6aef', '#6cb6ff', '#4db6ac', '#e39b6a', '#e07a9a'][depth % 5] ?? '#7c6aef';
  }

  protected hasChildren(id: string): boolean {
    return Boolean(findNode(this.tree(), id)?.children.length);
  }

  protected toggle(event: MouseEvent): void {
    const node = event.target instanceof Element ? event.target.closest('.mind-node') : null;
    const id = node?.getAttribute('data-id');
    if (!id || !this.hasChildren(id)) return;
    this.collapsed.update((set) => {
      const next = new Set(set);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  protected zoom(factor: number): void {
    this.scale.update((value) => clamp(value * factor));
  }

  protected fit(): void {
    this.scale.set(1);
    this.panX.set(32);
    this.panY.set(32);
  }

  protected wheel(event: WheelEvent): void {
    event.preventDefault();
    this.scale.update((value) => clamp(value * (event.deltaY > 0 ? 0.92 : 1.08)));
  }

  protected down(event: PointerEvent): void {
    if (event.target instanceof Element && event.target.closest('.mind-node')) return;
    this.drag.set({ x: event.clientX, y: event.clientY, panX: this.panX(), panY: this.panY() });
  }

  protected move(event: PointerEvent): void {
    const drag = this.drag();
    if (!drag) return;
    this.panX.set(drag.panX + event.clientX - drag.x);
    this.panY.set(drag.panY + event.clientY - drag.y);
  }
}

function clamp(value: number): number {
  return Math.min(2.4, Math.max(0.35, value));
}

function layoutTree(node: MindNode, collapsed: Set<string>, depth = 0): Box {
  const w = Math.min(240, 28 + node.text.length * 7.2);
  const h = 32;
  const open = !collapsed.has(node.id) && node.children.length > 0;
  const children = open ? node.children.map((child) => layoutTree(child, collapsed, depth + 1)) : [];
  let y = 0;
  for (const child of children) {
    child.x = w + 56;
    child.y = y;
    y += child.h + subtreeHeight(child) - child.h + 12;
  }
  const total = Math.max(h, y - 12);
  return { id: node.id, text: node.text, x: 0, y: Math.max(0, (total - h) / 2), w, h, depth, children: children.map((child) => ({ ...child, y: child.y })) };
}

function subtreeHeight(box: Box): number {
  if (!box.children.length) return box.h;
  const last = box.children[box.children.length - 1]!;
  return last.y + subtreeHeight(last);
}

function flatten(box: Box, dx = 0, dy = 0, into: Box[] = []): Box[] {
  const x = box.x + dx;
  const y = box.y + dy;
  into.push({ ...box, x, y, children: [] });
  for (const child of box.children) flatten(child, x, y, into);
  return into;
}

function linksOf(box: Box, dx = 0, dy = 0, into: Array<{ id: string; d: string }> = []): Array<{ id: string; d: string }> {
  const x = box.x + dx;
  const y = box.y + dy;
  for (const child of box.children) {
    const cx = child.x + x;
    const cy = child.y + y;
    into.push({
      id: `${box.id}-${child.id}`,
      d: `M ${x + box.w} ${y + box.h / 2} C ${x + box.w + 24} ${y + box.h / 2}, ${cx - 24} ${cy + child.h / 2}, ${cx} ${cy + child.h / 2}`
    });
    linksOf(child, x, y, into);
  }
  return into;
}

function findNode(node: MindNode, id: string): MindNode | null {
  if (node.id === id) return node;
  for (const child of node.children) {
    const found = findNode(child, id);
    if (found) return found;
  }
  return null;
}
