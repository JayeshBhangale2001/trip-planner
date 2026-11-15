export type RemoteAction = 'ignore' | 'apply' | 'conflict';

export interface RemoteChange {
  deleted?: boolean;
  revision: number;
  text?: string;
  ackedRevision: number;
  pendingText?: string;
  dirty: boolean;
  localText: string;
}

/**
 * Decide what a polled server change means for the open editor.
 * Our own PUT echoes back on the next poll. That echo must not reload the file.
 */
export function classifyRemoteChange(change: RemoteChange): RemoteAction {
  if (!change.deleted && change.revision > 0 && change.revision <= change.ackedRevision) return 'ignore';
  if (!change.deleted && change.pendingText !== undefined && change.text === change.pendingText) return 'ignore';
  if (change.dirty) {
    if (!change.deleted && change.text !== undefined && change.text === change.localText) return 'ignore';
    return 'conflict';
  }
  return 'apply';
}

export type CanvasSyncPlan = 'skip' | 'frame' | 'preserve';

/**
 * How the canvas should react when vault text changes.
 * Selection and pan/zoom are not file edits. A reload of the same text, or of our own write, keeps the viewport.
 * An external edit replaces the document and still keeps the viewport and selection.
 */
export function canvasSyncPlan(input: {
  pathChanged: boolean;
  incoming: string;
  applied: string;
  ownWrite: boolean;
}): CanvasSyncPlan {
  if (!input.pathChanged && input.ownWrite) return 'skip';
  if (!input.pathChanged && input.incoming === input.applied) return 'skip';
  if (input.pathChanged || input.applied === '') return 'frame';
  return 'preserve';
}

export type GestureKind = 'select' | 'pan' | 'move' | 'resize' | 'marquee' | 'link';

/** A click that only changes selection or the viewport must not write the canvas. */
export function gestureWrites(kind: GestureKind, distance: number): boolean {
  if (kind === 'select' || kind === 'pan' || kind === 'marquee') return false;
  if (kind === 'link') return distance >= 3;
  return distance >= 3;
}
