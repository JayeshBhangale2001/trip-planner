export type CanvasSide = 'top' | 'right' | 'bottom' | 'left';
export type CanvasArrow = 'none' | 'arrow';
export type CanvasBackgroundStyle = 'cover' | 'ratio' | 'repeat';
export type CanvasShape = 'rectangle' | 'rounded' | 'pill' | 'diamond';
export type CanvasEdgeStyle = 'curve' | 'straight' | 'step' | 'avoid';

interface CanvasNodeBase {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  color?: string;
  /** Extra visual, ignored by JSON Canvas 1.0 readers. */
  shape?: CanvasShape;
  /** Unknown keys kept so a round-trip does not strip another app's fields. */
  extra?: Record<string, unknown>;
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
  /** Extra path style, ignored by JSON Canvas 1.0 readers. */
  style?: CanvasEdgeStyle;
  extra?: Record<string, unknown>;
}

export interface CanvasFile {
  nodes: CanvasNode[];
  edges: CanvasEdge[];
}

const SIDES = new Set<CanvasSide>(['top', 'right', 'bottom', 'left']);
const ARROWS = new Set<CanvasArrow>(['none', 'arrow']);
const BACKGROUNDS = new Set<CanvasBackgroundStyle>(['cover', 'ratio', 'repeat']);
const SHAPES = new Set<CanvasShape>(['rectangle', 'rounded', 'pill', 'diamond']);
const EDGE_STYLES = new Set<CanvasEdgeStyle>(['curve', 'straight', 'step', 'avoid']);
const NODE_KEYS = new Set(['id', 'type', 'x', 'y', 'width', 'height', 'color', 'text', 'file', 'subpath', 'url', 'label', 'background', 'backgroundStyle']);
const EDGE_KEYS = new Set(['id', 'fromNode', 'toNode', 'fromSide', 'toSide', 'fromEnd', 'toEnd', 'color', 'label']);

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
  const shape = takeShape(node['shape']);
  const extra = unknownFields(node, NODE_KEYS);
  if (shape && extra) delete extra['shape'];
  const kept = extra && Object.keys(extra).length ? extra : undefined;
  const withExtras = { ...base, ...(shape ? { shape } : {}), ...(kept ? { extra: kept } : {}) };
  if (type === 'text') {
    return { ...withExtras, type, text: expectText(node['text'], `Text node ${base.id} text`) };
  }
  if (type === 'file') {
    const file = expectString(node['file'], `File node ${base.id} file`);
    const subpath = optionalString(node['subpath']);
    return subpath ? { ...withExtras, type, file, subpath } : { ...withExtras, type, file };
  }
  if (type === 'link') {
    return { ...withExtras, type, url: expectString(node['url'], `Link node ${base.id} url`) };
  }
  if (type === 'group') {
    const group: CanvasGroupNode = { ...withExtras, type };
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
  const style = takeEdgeStyle(edge['style']);
  if (style) parsed.style = style;
  const extra = unknownFields(edge, EDGE_KEYS);
  if (style && extra) delete extra['style'];
  if (extra && Object.keys(extra).length) parsed.extra = extra;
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
  if (node.shape) out['shape'] = node.shape;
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
  return attachExtra(out, node.extra);
}

function serializeEdge(edge: CanvasEdge): Record<string, unknown> {
  const out: Record<string, unknown> = { id: edge.id, fromNode: edge.fromNode, toNode: edge.toNode };
  if (edge.fromSide) out['fromSide'] = edge.fromSide;
  if (edge.toSide) out['toSide'] = edge.toSide;
  if (edge.fromEnd) out['fromEnd'] = edge.fromEnd;
  if (edge.toEnd) out['toEnd'] = edge.toEnd;
  if (edge.color) out['color'] = edge.color;
  if (edge.label) out['label'] = edge.label;
  if (edge.style) out['style'] = edge.style;
  return attachExtra(out, edge.extra);
}

function expectRecord(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new CanvasParseError(`${label} must be an object.`);
  }
  return value as Record<string, unknown>;
}

// Empty and whitespace-only text cards are valid JSON Canvas content.
function expectText(value: unknown, label: string): string {
  if (typeof value !== 'string') throw new CanvasParseError(`${label} must be a string.`);
  return value;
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

function takeShape(value: unknown): CanvasShape | undefined {
  return typeof value === 'string' && SHAPES.has(value as CanvasShape) ? (value as CanvasShape) : undefined;
}

function takeEdgeStyle(value: unknown): CanvasEdgeStyle | undefined {
  return typeof value === 'string' && EDGE_STYLES.has(value as CanvasEdgeStyle) ? (value as CanvasEdgeStyle) : undefined;
}

function unknownFields(record: Record<string, unknown>, known: Set<string>): Record<string, unknown> | undefined {
  const extra: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(record)) {
    if (known.has(key) || value === undefined) continue;
    extra[key] = value;
  }
  return Object.keys(extra).length ? extra : undefined;
}

function attachExtra(out: Record<string, unknown>, extra: Record<string, unknown> | undefined): Record<string, unknown> {
  if (!extra) return out;
  for (const [key, value] of Object.entries(extra)) {
    if (!(key in out)) out[key] = value;
  }
  return out;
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
