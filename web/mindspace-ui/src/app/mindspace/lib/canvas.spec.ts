import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CanvasParseError, canvasColorHex, parseCanvas, serializeCanvas, type CanvasFile, type CanvasTextNode } from './canvas';

const samplePath = new URL('../../../../../../samples/welcome-vault/Maps/Welcome.canvas', import.meta.url);

describe('parseCanvas', () => {
  it('parses the welcome canvas', () => {
    const canvas = parseCanvas(readFileSync(samplePath, 'utf8'));
    expect(canvas.nodes.length).toBeGreaterThan(1);
    expect(canvas.nodes.some((node) => node.type === 'text')).toBe(true);
    expect(canvas.nodes.some((node) => node.type === 'file')).toBe(true);
    const intro = canvas.nodes.find((node) => node.type === 'text') as CanvasTextNode;
    expect(intro.text).toContain('Mindspace');
  });

  it('keeps nodes, edges, colours, and labels through a save', () => {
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

  it('keeps shapes, edge styles, and unknown keys', () => {
    const canvas: CanvasFile = {
      nodes: [
        { id: 't', type: 'text', x: 0, y: 0, width: 80, height: 40, text: 'Hi', shape: 'pill', extra: { plugin: true } }
      ],
      edges: [{ id: 'e', fromNode: 't', toNode: 't', style: 'step', extra: { route: 'custom' } }]
    };
    expect(parseCanvas(serializeCanvas(canvas))).toEqual(canvas);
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


describe('blank canvas text cards', () => {
  it.each(['', ' ', '\n\t', 'Actual text'])('preserves text %j and the rest of the board', text => {
    const raw = { nodes: [
      { id: 'blank', type: 'text', x: 0, y: 0, width: 200, height: 100, text },
      { id: 'note', type: 'text', x: 250, y: 0, width: 200, height: 100, text: 'Trip board' }
    ], edges: [{ id: 'e', fromNode: 'blank', toNode: 'note' }] };
    expect(JSON.parse(serializeCanvas(parseCanvas(JSON.stringify(raw))))).toEqual(raw);
  });
  it.each([null, 42, false, {}, []])('still rejects non-string text %j', text => {
    expect(() => parseCanvas(JSON.stringify({ nodes: [
      { id: 'bad', type: 'text', x: 0, y: 0, width: 200, height: 100, text }
    ] }))).toThrow(/text must be a string/);
  });
});
