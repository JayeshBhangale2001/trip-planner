export type CanvasSide = 'top' | 'right' | 'bottom' | 'left';
export type CanvasArrow = 'none' | 'arrow';
export type CanvasBackgroundStyle = 'cover' | 'ratio' | 'repeat';

interface CanvasNodeBase {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  color?: string;
}

export interface CanvasTextNode extends CanvasNodeBase {
  type: 'text';
  text: string;
}

export interface CanvasFileNode extends CanvasNodeBase {
  type: 'file';
  file: string;
  subpath?: string;
}

export interface CanvasLinkNode extends CanvasNodeBase {
  type: 'link';
  url: string;
}

export interface CanvasGroupNode extends CanvasNodeBase {
  type: 'group';
  label?: string;
  background?: string;
  backgroundStyle?: CanvasBackgroundStyle;
}

export type CanvasNode = CanvasTextNode | CanvasFileNode | CanvasLinkNode | CanvasGroupNode;

export interface CanvasEdge {
  id: string;
  fromNode: string;
  toNode: string;
  fromSide?: CanvasSide;
  toSide?: CanvasSide;
  fromEnd?: CanvasArrow;
  toEnd?: CanvasArrow;
  color?: string;
  label?: string;
}

export interface CanvasFile {
  nodes: CanvasNode[];
  edges: CanvasEdge[];
}

const SIDES = new Set<CanvasSide>(['top', 'right', 'bottom', 'left']);
const ARROWS = new Set<CanvasArrow>(['none', 'arrow']);
const BACKGROUNDS = new Set<CanvasBackgroundStyle>(['cover', 'ratio', 'repeat']);

const PRESET_COLORS: Record<string, string> = {
  '1': '#e04f4f',
  '2': '#e0943f',
  '3': '#d6c945',
  '4': '#3e9a57',
  '5': '#3aafaf',
  '6': '#8a6ad4'
};

export class CanvasParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CanvasParseError';
  }
}

export function parseCanvas(json: string): CanvasFile {
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch {
    throw new CanvasParseError('Canvas file is not valid JSON.');
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new CanvasParseError('Canvas file must be a JSON object.');
  }
  const record = value as Record<string, unknown>;
  if (!Array.isArray(record['nodes'])) throw new CanvasParseError('Canvas file is missing a nodes array.');
  if (record['edges'] !== undefined && !Array.isArray(record['edges'])) {
    throw new CanvasParseError('Canvas edges must be an array.');
  }
  const nodes = record['nodes'].map((node, index) => parseNode(node, index));
  const edges = (Array.isArray(record['edges']) ? record['edges'] : []).map((edge, index) => parseEdge(edge, index));
  return { nodes, edges };
}

export function serializeCanvas(canvas: CanvasFile): string {
  return `${JSON.stringify({ nodes: canvas.nodes.map(serializeNode), edges: canvas.edges.map(serializeEdge) }, null, 2)}\n`;
}

export function canvasColorHex(color: string | undefined): string | null {
  if (!color) return null;
  if (PRESET_COLORS[color]) return PRESET_COLORS[color];
  if (/^#[0-9a-f]{6}$/i.test(color)) return color;
  if (/^#[0-9a-f]{3}$/i.test(color)) {
    const hex = color.slice(1);
    return `#${hex[0]}${hex[0]}${hex[1]}${hex[1]}${hex[2]}${hex[2]}`;
  }
  return null;
}

export function rgbChannels(hex: string): string {
  const value = Number.parseInt(hex.slice(1), 16);
  return `${(value >> 16) & 255} ${(value >> 8) & 255} ${value & 255}`;
}

export function newCanvasId(): string {
  const bytes = new Uint8Array(8);
  globalThis.crypto.getRandomValues(bytes);
  return [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function canvasPlainText(canvas: CanvasFile): string {
  return canvas.nodes
    .filter((node): node is CanvasTextNode => node.type === 'text')
    .map((node) => node.text)
    .join('\n');
}

function parseNode(value: unknown, index: number): CanvasNode {
  const node = expectRecord(value, `Node ${index + 1}`);
  const type = expectString(node['type'], `Node ${index + 1} type`);
  const base = {
    id: expectString(node['id'], `Node ${index + 1} id`),
    x: expectNumber(node['x'], `Node ${index + 1} x`),
    y: expectNumber(node['y'], `Node ${index + 1} y`),
    width: expectNumber(node['width'], `Node ${index + 1} width`),
    height: expectNumber(node['height'], `Node ${index + 1} height`),
    ...optionalColor(node['color'], `Node ${index + 1} color`)
  };
  if (type === 'text') {
    return { ...base, type, text: expectString(node['text'], `Text node ${base.id} text`) };
  }
  if (type === 'file') {
    const file = expectString(node['file'], `File node ${base.id} file`);
    const subpath = optionalString(node['subpath']);
    return subpath ? { ...base, type, file, subpath } : { ...base, type, file };
  }
  if (type === 'link') {
    return { ...base, type, url: expectString(node['url'], `Link node ${base.id} url`) };
  }
  if (type === 'group') {
    const group: CanvasGroupNode = { ...base, type };
    const label = optionalString(node['label']);
    const background = optionalString(node['background']);
    if (label) group.label = label;
    if (background) group.background = background;
    if (node['backgroundStyle'] !== undefined) {
      const style = expectString(node['backgroundStyle'], `Group ${base.id} backgroundStyle`);
      if (!BACKGROUNDS.has(style as CanvasBackgroundStyle)) {
        throw new CanvasParseError(`Group ${base.id} has an unknown backgroundStyle.`);
      }
      group.backgroundStyle = style as CanvasBackgroundStyle;
    }
    return group;
  }
  throw new CanvasParseError(`Node ${base.id || index + 1} has an unknown type "${type}".`);
}

function parseEdge(value: unknown, index: number): CanvasEdge {
  const edge = expectRecord(value, `Edge ${index + 1}`);
  const parsed: CanvasEdge = {
    id: expectString(edge['id'], `Edge ${index + 1} id`),
    fromNode: expectString(edge['fromNode'], `Edge ${index + 1} fromNode`),
    toNode: expectString(edge['toNode'], `Edge ${index + 1} toNode`)
  };
  if (edge['fromSide'] !== undefined) parsed.fromSide = expectSide(edge['fromSide'], parsed.id);
  if (edge['toSide'] !== undefined) parsed.toSide = expectSide(edge['toSide'], parsed.id);
  if (edge['fromEnd'] !== undefined) parsed.fromEnd = expectArrow(edge['fromEnd'], parsed.id);
  if (edge['toEnd'] !== undefined) parsed.toEnd = expectArrow(edge['toEnd'], parsed.id);
  const color = optionalString(edge['color']);
  const label = optionalString(edge['label']);
  if (color) parsed.color = color;
  if (label) parsed.label = label;
  return parsed;
}

function serializeNode(node: CanvasNode): Record<string, unknown> {
  const out: Record<string, unknown> = {
    id: node.id,
    type: node.type,
    x: node.x,
    y: node.y,
    width: node.width,
    height: node.height
  };
  if (node.color) out['color'] = node.color;
  if (node.type === 'text') out['text'] = node.text;
  if (node.type === 'file') {
    out['file'] = node.file;
    if (node.subpath) out['subpath'] = node.subpath;
  }
  if (node.type === 'link') out['url'] = node.url;
  if (node.type === 'group') {
    if (node.label) out['label'] = node.label;
    if (node.background) out['background'] = node.background;
    if (node.backgroundStyle) out['backgroundStyle'] = node.backgroundStyle;
  }
  return out;
}

function serializeEdge(edge: CanvasEdge): Record<string, unknown> {
  const out: Record<string, unknown> = { id: edge.id, fromNode: edge.fromNode, toNode: edge.toNode };
  if (edge.fromSide) out['fromSide'] = edge.fromSide;
  if (edge.toSide) out['toSide'] = edge.toSide;
  if (edge.fromEnd) out['fromEnd'] = edge.fromEnd;
  if (edge.toEnd) out['toEnd'] = edge.toEnd;
  if (edge.color) out['color'] = edge.color;
  if (edge.label) out['label'] = edge.label;
  return out;
}

function expectRecord(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new CanvasParseError(`${label} must be an object.`);
  }
  return value as Record<string, unknown>;
}

function expectString(value: unknown, label: string): string {
  if (typeof value !== 'string' || !value.trim()) throw new CanvasParseError(`${label} must be a string.`);
  return value;
}

function optionalString(value: unknown): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string') throw new CanvasParseError('Expected a string.');
  return value;
}

function expectNumber(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new CanvasParseError(`${label} must be a finite number.`);
  return value;
}

function optionalColor(value: unknown, label: string): { color?: string } {
  if (value === undefined) return {};
  return { color: expectString(value, label) };
}

function expectSide(value: unknown, id: string): CanvasSide {
  if (typeof value !== 'string' || !SIDES.has(value as CanvasSide)) {
    throw new CanvasParseError(`Edge ${id} has an unknown side.`);
  }
  return value as CanvasSide;
}

function expectArrow(value: unknown, id: string): CanvasArrow {
  if (typeof value !== 'string' || !ARROWS.has(value as CanvasArrow)) {
    throw new CanvasParseError(`Edge ${id} has an unknown arrow end.`);
  }
  return value as CanvasArrow;
}
