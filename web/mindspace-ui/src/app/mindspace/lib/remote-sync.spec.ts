import { describe, expect, it } from 'vitest';
import { canvasSyncPlan, classifyRemoteChange, gestureWrites } from './remote-sync';

describe('classifyRemoteChange', () => {
  it('ignores the echo of a write this client already acknowledged', () => {
    expect(classifyRemoteChange({
      revision: 8,
      text: '{"nodes":[],"edges":[]}',
      ackedRevision: 8,
      dirty: false,
      localText: '{"nodes":[],"edges":[]}'
    })).toBe('ignore');
  });

  it('ignores a poll that arrives while our own save is still in flight', () => {
    const text = '{"nodes":[{"id":"a"}],"edges":[]}';
    expect(classifyRemoteChange({
      revision: 9,
      text,
      ackedRevision: 4,
      pendingText: text,
      dirty: true,
      localText: '{"nodes":[],"edges":[]}'
    })).toBe('ignore');
  });

  it('treats a different remote text while we are dirty as a conflict', () => {
    expect(classifyRemoteChange({
      revision: 9,
      text: 'theirs',
      ackedRevision: 4,
      pendingText: 'ours',
      dirty: true,
      localText: 'ours-local'
    })).toBe('conflict');
  });

  it('applies a newer revision when we are not editing', () => {
    expect(classifyRemoteChange({
      revision: 10,
      text: 'from the assistant',
      ackedRevision: 8,
      dirty: false,
      localText: 'previous'
    })).toBe('apply');
  });
});

describe('canvasSyncPlan', () => {
  it('does not reload the canvas for our own write or an unchanged file', () => {
    expect(canvasSyncPlan({ pathChanged: false, incoming: 'next', applied: 'prev', ownWrite: true })).toBe('skip');
    expect(canvasSyncPlan({ pathChanged: false, incoming: 'same', applied: 'same', ownWrite: false })).toBe('skip');
  });

  it('frames the first open and preserves the viewport for an external edit', () => {
    expect(canvasSyncPlan({ pathChanged: true, incoming: 'board', applied: '', ownWrite: false })).toBe('frame');
    expect(canvasSyncPlan({ pathChanged: false, incoming: 'assistant edit', applied: 'board', ownWrite: false })).toBe('preserve');
  });
});

describe('gestureWrites', () => {
  it('does not treat selection, pan, or a click as a file edit', () => {
    expect(gestureWrites('select', 0)).toBe(false);
    expect(gestureWrites('pan', 40)).toBe(false);
    expect(gestureWrites('marquee', 2)).toBe(false);
    expect(gestureWrites('move', 1)).toBe(false);
    expect(gestureWrites('link', 1)).toBe(false);
    expect(gestureWrites('move', 12)).toBe(true);
    expect(gestureWrites('resize', 8)).toBe(true);
  });
});
