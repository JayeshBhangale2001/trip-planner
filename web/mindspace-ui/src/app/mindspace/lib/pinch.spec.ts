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

describe('pinch anchor while translating', () => {
  it.each([0.05, 0.5, 1, 2])('preserves the world point under the moving midpoint at zoom %s', zoom => {
    const start = { distance: 100, zoom, panX: -120, panY: 40, cx: 180, cy: 240 };
    const next = applyPinch(start, 120, { x: 200, y: 265 }, 0.05, 2.8);
    expect((200 - next.panX) / next.zoom).toBeCloseTo((180 - start.panX) / zoom);
    expect((265 - next.panY) / next.zoom).toBeCloseTo((240 - start.panY) / zoom);
  });
});
