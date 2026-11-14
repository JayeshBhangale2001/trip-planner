import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CanvasParseError, canvasColorHex, parseCanvas, serializeCanvas, type CanvasFile, type CanvasTextNode } from './canvas';

const samplePath = new URL('../../../../../../samples/demo-vault/Trip Board.canvas', import.meta.url);

describe('parseCanvas', () => {
  it('parses the Himachal trip board', () => {
    const canvas = parseCanvas(readFileSync(samplePath, 'utf8'));
    expect(canvas.nodes).toHaveLength(127);
    expect(canvas.edges).toHaveLength(10);
    expect(canvas.nodes.filter((node) => node.type === 'group')).toHaveLength(10);
    expect(canvas.nodes.filter((node) => node.type === 'file')).toHaveLength(52);
    expect(canvas.nodes.filter((node) => node.type === 'text')).toHaveLength(65);
    const hero = canvas.nodes.find((node) => node.type === 'text' && node.text.includes('Himachal 2027')) as CanvasTextNode;
    expect(hero.width).toBe(1800);
    const labeled = canvas.edges.find((edge) => edge.label?.includes('IndiGo'));
    expect(labeled).toMatchObject({ fromSide: 'bottom', toSide: 'top', toEnd: 'arrow', color: '#D99A1E' });
  });

  it('round-trips nodes, edges, colours, and labels', () => {
    const original = parseCanvas(readFileSync(samplePath, 'utf8'));
    const again = parseCanvas(serializeCanvas(original));
    expect(again).toEqual(original);
  });

  it('serializes a hand-built canvas with every node type', () => {
    const canvas: CanvasFile = {
      nodes: [
        { id: 't', type: 'text', x: 0, y: 0, width: 200, height: 80, color: '1', text: 'Hello' },
        { id: 'f', type: 'file', x: 10, y: 10, width: 100, height: 100, file: 'a.jpg', subpath: '#Crop' },
        { id: 'l', type: 'link', x: 20, y: 20, width: 120, height: 60, url: 'https://example.com' },
        { id: 'g', type: 'group', x: -10, y: -10, width: 400, height: 300, label: 'Day', color: '#3E8E5E', background: 'bg.jpg', backgroundStyle: 'cover' }
      ],
      edges: [{ id: 'e', fromNode: 't', toNode: 'l', fromSide: 'right', toSide: 'left', fromEnd: 'none', toEnd: 'arrow', color: '4', label: 'go' }]
    };
    expect(parseCanvas(serializeCanvas(canvas))).toEqual(canvas);
    expect(canvasColorHex('4')).toBe('#3e9a57');
    expect(canvasColorHex('#abc')).toBe('#aabbcc');
  });

  it('rejects malformed canvas files', () => {
    expect(() => parseCanvas('{')).toThrow(CanvasParseError);
    expect(() => parseCanvas('[]')).toThrow(/JSON object/);
    expect(() => parseCanvas('{"edges":[]}')).toThrow(/nodes/);
    expect(() => parseCanvas('{"nodes":[{"id":"a","type":"text","x":0,"y":0,"width":1,"height":1}]}')).toThrow(/text/);
    expect(() => parseCanvas('{"nodes":[{"id":"a","type":"card","x":0,"y":0,"width":1,"height":1}]}')).toThrow(/unknown type/);
    expect(() => parseCanvas('{"nodes":[],"edges":[{"id":"e","fromNode":"a","toNode":"b","fromSide":"middle"}]}')).toThrow(/side/);
  });
});
