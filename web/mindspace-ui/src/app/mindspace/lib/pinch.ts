export interface PointerPoint {
  x: number;
  y: number;
}

export interface PinchStart {
  distance: number;
  zoom: number;
  panX: number;
  panY: number;
  cx: number;
  cy: number;
}

export function pointerDistance(a: PointerPoint, b: PointerPoint): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function pointerMidpoint(a: PointerPoint, b: PointerPoint): PointerPoint {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

/** Zoom around the gesture centre, then follow the fingers if they also slide. */
export function applyPinch(start: PinchStart, nextDistance: number, nextCenter: PointerPoint, min: number, max: number): { zoom: number; panX: number; panY: number } {
  const zoom = clamp(start.zoom * (nextDistance / Math.max(1, start.distance)), min, max);
  const ratio = zoom / (start.zoom || 1);
  return {
    zoom,
    panX: nextCenter.x - (start.cx - start.panX) * ratio,
    panY: nextCenter.y - (start.cy - start.panY) * ratio
  };
}

export class PointerSession {
  readonly points = new Map<number, PointerPoint>();
  pinch: PinchStart | null = null;

  down(id: number, x: number, y: number): void {
    this.points.set(id, { x, y });
  }

  move(id: number, x: number, y: number): void {
    if (this.points.has(id)) this.points.set(id, { x, y });
  }

  up(id: number): void {
    this.points.delete(id);
    if (this.points.size < 2) this.pinch = null;
  }

  get pinching(): boolean {
    return this.points.size >= 2;
  }

  pair(): [PointerPoint, PointerPoint] | null {
    const values = [...this.points.values()];
    if (values.length < 2 || !values[0] || !values[1]) return null;
    return [values[0], values[1]];
  }
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
