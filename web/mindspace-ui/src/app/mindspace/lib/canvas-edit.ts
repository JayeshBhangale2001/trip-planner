import { newCanvasId, type CanvasEdge, type CanvasFile, type CanvasNode, type CanvasSide } from './canvas';

export const GRID = 20;

export type AlignMode = 'left' | 'right' | 'top' | 'bottom' | 'center-x' | 'center-y';

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function snap(value: number, enabled: boolean): number {
  if (!enabled) return Math.round(value);
  return Math.round(value / GRID) * GRID;
}

export function intersects(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

export function centerInside(outer: Rect, inner: Rect): boolean {
  const x = inner.x + inner.width / 2;
  const y = inner.y + inner.height / 2;
  return x >= outer.x && x <= outer.x + outer.width && y >= outer.y && y <= outer.y + outer.height;
}

export function childIds(nodes: readonly CanvasNode[], groupId: string): string[] {
  const group = nodes.find((node) => node.id === groupId);
  if (!group || group.type !== 'group') return [];
  const groups = nodes.filter((node) => node.type === 'group' && node.id !== groupId);
  return nodes.filter((node) => {
    if (node.id === groupId || node.type === 'group') return false;
    if (!centerInside(group, node)) return false;
    const area = group.width * group.height;
    return !groups.some((other) => other.width * other.height < area && centerInside(other, node));
  }).map((node) => node.id);
}

export function expandMoving(nodes: readonly CanvasNode[], ids: readonly string[]): string[] {
  const moving = new Set(ids);
  for (const id of ids) {
    const node = nodes.find((item) => item.id === id);
    if (node?.type === 'group') {
      for (const child of childIds(nodes, id)) moving.add(child);
    }
  }
  return [...moving];
}

export function applyDrag(
  doc: CanvasFile,
  starts: ReadonlyMap<string, { x: number; y: number }>,
  dx: number,
  dy: number,
  snapOn: boolean
): CanvasFile {
  return {
    ...doc,
    nodes: doc.nodes.map((node) => {
      const start = starts.get(node.id);
      if (!start) return node;
      return { ...node, x: snap(start.x + dx, snapOn), y: snap(start.y + dy, snapOn) };
    })
  };
}

export function alignNodes(doc: CanvasFile, ids: readonly string[], mode: AlignMode): CanvasFile {
  const picked = doc.nodes.filter((node) => ids.includes(node.id));
  if (picked.length < 2) return doc;
  const left = Math.min(...picked.map((node) => node.x));
  const right = Math.max(...picked.map((node) => node.x + node.width));
  const top = Math.min(...picked.map((node) => node.y));
  const bottom = Math.max(...picked.map((node) => node.y + node.height));
  const set = new Set(ids);
  return {
    ...doc,
    nodes: doc.nodes.map((node) => {
      if (!set.has(node.id)) return node;
      if (mode === 'left') return { ...node, x: left };
      if (mode === 'right') return { ...node, x: right - node.width };
      if (mode === 'top') return { ...node, y: top };
      if (mode === 'bottom') return { ...node, y: bottom - node.height };
      if (mode === 'center-x') return { ...node, x: (left + right) / 2 - node.width / 2 };
      return { ...node, y: (top + bottom) / 2 - node.height / 2 };
    })
  };
}

export function distributeNodes(doc: CanvasFile, ids: readonly string[], axis: 'x' | 'y'): CanvasFile {
  const picked = doc.nodes.filter((node) => ids.includes(node.id)).sort((a, b) => (axis === 'x' ? a.x - b.x : a.y - b.y));
  if (picked.length < 3) return doc;
  const first = picked[0];
  const last = picked[picked.length - 1];
  if (!first || !last) return doc;
  const span = axis === 'x' ? last.x + last.width - first.x : last.y + last.height - first.y;
  const total = picked.reduce((sum, node) => sum + (axis === 'x' ? node.width : node.height), 0);
  const gap = (span - total) / (picked.length - 1);
  let cursor = axis === 'x' ? first.x : first.y;
  const pos = new Map<string, number>();
  for (const node of picked) {
    pos.set(node.id, cursor);
    cursor += (axis === 'x' ? node.width : node.height) + gap;
  }
  return {
    ...doc,
    nodes: doc.nodes.map((node) => {
      const next = pos.get(node.id);
      if (next === undefined) return node;
      return axis === 'x' ? { ...node, x: Math.round(next) } : { ...node, y: Math.round(next) };
    })
  };
}

export function arrangeNodes(doc: CanvasFile, ids: readonly string[]): CanvasFile {
  const picked = doc.nodes.filter((node) => ids.includes(node.id));
  if (picked.length < 2) return doc;
  const originX = Math.min(...picked.map((node) => node.x));
  const originY = Math.min(...picked.map((node) => node.y));
  const cols = Math.ceil(Math.sqrt(picked.length));
  const gap = GRID;
  const cellW = Math.max(...picked.map((node) => node.width)) + gap;
  const cellH = Math.max(...picked.map((node) => node.height)) + gap;
  const pos = new Map<string, { x: number; y: number }>();
  picked.forEach((node, index) => {
    pos.set(node.id, { x: originX + (index % cols) * cellW, y: originY + Math.floor(index / cols) * cellH });
  });
  return {
    ...doc,
    nodes: doc.nodes.map((node) => {
      const next = pos.get(node.id);
      return next ? { ...node, x: next.x, y: next.y } : node;
    })
  };
}

export function cloneSelection(doc: CanvasFile, ids: readonly string[], offset = 32): { doc: CanvasFile; ids: string[] } {
  const selected = new Set(ids);
  const idMap = new Map<string, string>();
  const copies: CanvasNode[] = [];
  for (const node of doc.nodes) {
    if (!selected.has(node.id)) continue;
    const id = newCanvasId();
    idMap.set(node.id, id);
    copies.push({ ...node, id, x: node.x + offset, y: node.y + offset });
  }
  const edges: CanvasEdge[] = doc.edges
    .filter((edge) => selected.has(edge.fromNode) && selected.has(edge.toNode))
    .map((edge) => ({
      ...edge,
      id: newCanvasId(),
      fromNode: idMap.get(edge.fromNode) ?? edge.fromNode,
      toNode: idMap.get(edge.toNode) ?? edge.toNode
    }));
  return {
    doc: { nodes: [...doc.nodes, ...copies], edges: [...doc.edges, ...edges] },
    ids: copies.map((node) => node.id)
  };
}

export function boundsOf(nodes: readonly Rect[]): Rect | null {
  if (!nodes.length) return null;
  const x = Math.min(...nodes.map((node) => node.x));
  const y = Math.min(...nodes.map((node) => node.y));
  const right = Math.max(...nodes.map((node) => node.x + node.width));
  const bottom = Math.max(...nodes.map((node) => node.y + node.height));
  return { x, y, width: right - x, height: bottom - y };
}

interface Point {
  x: number;
  y: number;
}

export function sidePoint(node: Rect, side: CanvasSide): Point {
  if (side === 'top') return { x: node.x + node.width / 2, y: node.y };
  if (side === 'bottom') return { x: node.x + node.width / 2, y: node.y + node.height };
  if (side === 'left') return { x: node.x, y: node.y + node.height / 2 };
  return { x: node.x + node.width, y: node.y + node.height / 2 };
}

export function nearestSide(from: Rect, to: Point): CanvasSide {
  const cx = from.x + from.width / 2;
  const cy = from.y + from.height / 2;
  const dx = to.x - cx;
  const dy = to.y - cy;
  if (Math.abs(dx) > Math.abs(dy)) return dx >= 0 ? 'right' : 'left';
  return dy >= 0 ? 'bottom' : 'top';
}

export function oppositeSide(side: CanvasSide): CanvasSide {
  if (side === 'top') return 'bottom';
  if (side === 'bottom') return 'top';
  if (side === 'left') return 'right';
  return 'left';
}

export function presentationOrder(nodes: readonly CanvasNode[]): CanvasNode[] {
  const reading = (a: CanvasNode, b: CanvasNode) => Math.round(a.y / 48) - Math.round(b.y / 48) || a.x - b.x;
  const used = new Set<string>();
  const sequence: CanvasNode[] = [];
  for (const group of nodes.filter((node) => node.type === 'group').sort(reading)) {
    sequence.push(group);
    used.add(group.id);
    for (const child of nodes.filter((node) => childIds(nodes, group.id).includes(node.id)).sort(reading)) {
      if (used.has(child.id)) continue;
      sequence.push(child);
      used.add(child.id);
    }
  }
  for (const node of nodes.filter((item) => item.type !== 'group').sort(reading)) {
    if (!used.has(node.id)) sequence.push(node);
  }
  return sequence;
}

export function routeAround(from: Point, to: Point, obstacles: readonly Rect[]): Point[] {
  const margin = 16;
  const blocks = obstacles.map((rect) => ({
    x: rect.x - margin,
    y: rect.y - margin,
    width: rect.width + margin * 2,
    height: rect.height + margin * 2
  }));
  let minX = Math.min(from.x, to.x);
  let minY = Math.min(from.y, to.y);
  let maxX = Math.max(from.x, to.x);
  let maxY = Math.max(from.y, to.y);
  for (const block of blocks) {
    minX = Math.min(minX, block.x);
    minY = Math.min(minY, block.y);
    maxX = Math.max(maxX, block.x + block.width);
    maxY = Math.max(maxY, block.y + block.height);
  }
  minX -= CELL;
  minY -= CELL;
  maxX += CELL;
  maxY += CELL;
  const cols = Math.max(2, Math.ceil((maxX - minX) / CELL));
  const rows = Math.max(2, Math.ceil((maxY - minY) / CELL));
  if (cols * rows > 8000 || cols > 200 || rows > 200) return [from, to];

  const key = (c: number, r: number) => r * cols + c;
  const center = (c: number, r: number): Point => ({ x: minX + (c + 0.5) * CELL, y: minY + (r + 0.5) * CELL });
  const toCell = (point: Point) => ({
    c: Math.max(0, Math.min(cols - 1, Math.floor((point.x - minX) / CELL))),
    r: Math.max(0, Math.min(rows - 1, Math.floor((point.y - minY) / CELL)))
  });
  const start = toCell(from);
  const goal = toCell(to);
  const blocked = (c: number, r: number) => {
    if ((c === start.c && r === start.r) || (c === goal.c && r === goal.r)) return false;
    const point = center(c, r);
    return blocks.some((block) => point.x >= block.x && point.x <= block.x + block.width && point.y >= block.y && point.y <= block.y + block.height);
  };
  const open: Array<{ c: number; r: number; f: number }> = [{ c: start.c, r: start.r, f: 0 }];
  const came = new Map<number, number>();
  const score = new Map<number, number>([[key(start.c, start.r), 0]]);
  const closed = new Set<number>();
  let found = false;
  while (open.length) {
    open.sort((a, b) => a.f - b.f);
    const current = open.shift();
    if (!current) break;
    const id = key(current.c, current.r);
    if (closed.has(id)) continue;
    closed.add(id);
    if (current.c === goal.c && current.r === goal.r) {
      found = true;
      break;
    }
    for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const c = current.c + dc;
      const r = current.r + dr;
      if (c < 0 || r < 0 || c >= cols || r >= rows || blocked(c, r)) continue;
      const next = key(c, r);
      const tentative = (score.get(id) ?? Number.POSITIVE_INFINITY) + 1;
      if (tentative >= (score.get(next) ?? Number.POSITIVE_INFINITY)) continue;
      came.set(next, id);
      score.set(next, tentative);
      open.push({ c, r, f: tentative + Math.abs(c - goal.c) + Math.abs(r - goal.r) });
    }
  }
  if (!found) return [from, to];
  const cells: Array<{ c: number; r: number }> = [];
  let cursor = key(goal.c, goal.r);
  const startKey = key(start.c, start.r);
  while (cursor !== startKey) {
    cells.push({ c: cursor % cols, r: Math.floor(cursor / cols) });
    const previous = came.get(cursor);
    if (previous === undefined) return [from, to];
    cursor = previous;
  }
  cells.push({ c: start.c, r: start.r });
  cells.reverse();
  const points: Point[] = [from];
  for (let index = 1; index < cells.length - 1; index += 1) {
    const prev = cells[index - 1];
    const curr = cells[index];
    const next = cells[index + 1];
    if (!prev || !curr || !next) continue;
    if (prev.c - curr.c !== curr.c - next.c || prev.r - curr.r !== curr.r - next.r) points.push(center(curr.c, curr.r));
  }
  points.push(to);
  return points;
}

const CELL = 20;

export function edgePath(from: Point, to: Point, fromSide: CanvasSide, toSide: CanvasSide, style: 'curve' | 'straight' | 'step' | 'avoid', obstacles: readonly Rect[] = []): string {
  if (style === 'avoid') {
    return routeAround(from, to, obstacles).map((point, index) => `${index === 0 ? 'M' : 'L'} ${point.x} ${point.y}`).join(' ');
  }
  if (style === 'straight') return `M ${from.x} ${from.y} L ${to.x} ${to.y}`;
  if (style === 'step') {
    const midX = (from.x + to.x) / 2;
    const midY = (from.y + to.y) / 2;
    const horizontal = fromSide === 'left' || fromSide === 'right';
    return horizontal
      ? `M ${from.x} ${from.y} L ${midX} ${from.y} L ${midX} ${to.y} L ${to.x} ${to.y}`
      : `M ${from.x} ${from.y} L ${from.x} ${midY} L ${to.x} ${midY} L ${to.x} ${to.y}`;
  }
  const distance = Math.max(48, Math.hypot(to.x - from.x, to.y - from.y) * 0.35);
  const c1 = nudge(from, fromSide, distance);
  const c2 = nudge(to, toSide, distance);
  return `M ${from.x} ${from.y} C ${c1.x} ${c1.y}, ${c2.x} ${c2.y}, ${to.x} ${to.y}`;
}

/** Halfway along a path made of move and straight-line segments. */
export function polylineMidpoint(path: string): Point {
  const coordinates = (path.match(/[-+]?\d*\.?\d+(?:e[-+]?\d+)?/gi) ?? []).map(Number);
  const segments: { start: Point; end: Point; length: number }[] = [];
  let total = 0;
  for (let i = 2; i + 1 < coordinates.length; i += 2) {
    const start = { x: coordinates[i - 2]!, y: coordinates[i - 1]! };
    const end = { x: coordinates[i]!, y: coordinates[i + 1]! };
    const length = Math.hypot(end.x - start.x, end.y - start.y);
    if (length === 0) continue;
    segments.push({ start, end, length });
    total += length;
  }
  let remaining = total / 2;
  for (const { start, end, length } of segments) {
    if (remaining <= length) {
      const t = remaining / length;
      return { x: start.x + (end.x - start.x) * t, y: start.y + (end.y - start.y) * t };
    }
    remaining -= length;
  }
  return { x: coordinates[0] ?? 0, y: coordinates[1] ?? 0 };
}

function nudge(point: Point, side: CanvasSide, distance: number): Point {
  if (side === 'top') return { x: point.x, y: point.y - distance };
  if (side === 'bottom') return { x: point.x, y: point.y + distance };
  if (side === 'left') return { x: point.x - distance, y: point.y };
  return { x: point.x + distance, y: point.y };
}
