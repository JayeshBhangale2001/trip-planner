import { describe, expect, it } from 'vitest';
import { applyPinch } from './pinch';

describe('pinch zoom', () => {
  it('doubles the zoom around the centre the fingers started on', () => {
    const next = applyPinch({ distance: 100, zoom: 1, panX: 10, panY: 20, cx: 50, cy: 60 }, 200, { x: 50, y: 60 }, 0.05, 4);
    expect(next.zoom).toBe(2);
    expect(next.panX).toBe(-30);
    expect(next.panY).toBe(-20);
  });

  it('stays inside the zoom limits', () => {
    const next = applyPinch({ distance: 10, zoom: 2, panX: 0, panY: 0, cx: 0, cy: 0 }, 1000, { x: 0, y: 0 }, 0.2, 3);
    expect(next.zoom).toBe(3);
  });
});
