import { describe, expect, it } from 'vitest';
import type { CanvasFile } from './canvas';
import { alignNodes, applyDrag, childIds, cloneSelection, expandMoving, polylineMidpoint, presentationOrder, routeAround } from './canvas-edit';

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

  it('presents a group, then the cards inside it, then cards outside', () => {
    const order = presentationOrder(board.nodes).map((node) => node.id);
    expect(order.indexOf('g')).toBeLessThan(order.indexOf('in'));
    expect(order.indexOf('in')).toBeLessThan(order.indexOf('out'));
  });

  it('routes an edge around a card that blocks the straight line', () => {
    const points = routeAround({ x: 0, y: 50 }, { x: 220, y: 50 }, [{ x: 80, y: 10, width: 50, height: 80 }]);
    expect(points.some((point) => point.y < 10 || point.y > 90)).toBe(true);
  });
});

it('anchors connector controls halfway along straight and stepped paths', () => {
  expect(polylineMidpoint('M 10 20 L 110 20')).toEqual({ x: 60, y: 20 });
  expect(polylineMidpoint('M 0 0 L 10 0 L 10 0 L 10 30')).toEqual({ x: 10, y: 10 });
});
