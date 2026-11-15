import { describe, expect, it } from 'vitest';
import type { CanvasFile } from './canvas';
import { alignNodes, applyDrag, childIds, cloneSelection, expandMoving } from './canvas-edit';

const board: CanvasFile = {
  nodes: [
    { id: 'g', type: 'group', x: 0, y: 0, width: 200, height: 200, label: 'Box' },
    { id: 'in', type: 'text', x: 20, y: 20, width: 40, height: 40, text: 'in' },
    { id: 'out', type: 'text', x: 400, y: 400, width: 40, height: 40, text: 'out' }
  ],
  edges: [{ id: 'e', fromNode: 'in', toNode: 'out' }]
};

describe('canvas editing', () => {
  it('moves a group together with the cards inside it', () => {
    expect(childIds(board.nodes, 'g')).toEqual(['in']);
    const starts = new Map(expandMoving(board.nodes, ['g']).map((id) => {
      const node = board.nodes.find((item) => item.id === id)!;
      return [id, { x: node.x, y: node.y }] as const;
    }));
    const moved = applyDrag(board, starts, 30, 10, false);
    expect(moved.nodes.find((node) => node.id === 'g')).toMatchObject({ x: 30, y: 10 });
    expect(moved.nodes.find((node) => node.id === 'in')).toMatchObject({ x: 50, y: 30 });
    expect(moved.nodes.find((node) => node.id === 'out')).toMatchObject({ x: 400, y: 400 });
  });

  it('aligns selected cards to the left edge', () => {
    const aligned = alignNodes(board, ['in', 'out'], 'left');
    expect(aligned.nodes.find((node) => node.id === 'out')?.x).toBe(20);
    expect(aligned.nodes.find((node) => node.id === 'in')?.x).toBe(20);
  });

  it('duplicates a selection with new ids and keeps the edge between copies', () => {
    const copy = cloneSelection(board, ['in', 'out'], 16);
    expect(copy.ids).toHaveLength(2);
    expect(copy.ids.every((id) => id !== 'in' && id !== 'out')).toBe(true);
    expect(copy.doc.edges.some((edge) => copy.ids.includes(edge.fromNode) && copy.ids.includes(edge.toNode))).toBe(true);
    expect(copy.doc.nodes).toHaveLength(5);
  });
});
