import { canvasPlainText, parseCanvas } from './canvas';
import { isCanvasPath, stem } from './paths';
import { isImageTarget, parseWikiLinks, resolveLinkTarget } from './wikilinks';

export interface GraphNode {
  id: string;
  label: string;
  path?: string;
  unresolved: boolean;
  group: string;
}

export interface GraphLink {
  source: string;
  target: string;
}

export interface GraphModel {
  nodes: GraphNode[];
  links: GraphLink[];
}

export function buildGraph(texts: ReadonlyMap<string, string>): GraphModel {
  const notePaths = [...texts.keys()].filter((path) => path.endsWith('.md') || isCanvasPath(path));
  const nodes = new Map<string, GraphNode>();
  const links: GraphLink[] = [];
  const seen = new Set<string>();
  const ensure = (path: string | null, label: string): string => {
    const id = path ?? `missing:${label.toLowerCase()}`;
    if (!nodes.has(id)) {
      const folder = path?.includes('/') ? path.slice(0, path.indexOf('/')) : path ? 'vault' : 'missing';
      nodes.set(id, { id, label: path ? stem(path) : label, path: path ?? undefined, unresolved: !path, group: folder });
    }
    return id;
  };
  for (const path of notePaths) {
    ensure(path, stem(path));
    const raw = texts.get(path) ?? '';
    const source = textOf(path, raw);
    for (const link of parseWikiLinks(source)) {
      if (!link.target || (link.embed && isImageTarget(link.target))) continue;
      const resolved = resolveLinkTarget(link.target, notePaths);
      const target = ensure(resolved, link.target);
      if (target === path) continue;
      const key = `${path}->${target}`;
      if (seen.has(key)) continue;
      seen.add(key);
      links.push({ source: path, target });
    }
  }
  return { nodes: [...nodes.values()], links };
}

export function neighborhood(model: GraphModel, path: string | null): GraphModel {
  if (!path) return model;
  const keep = new Set<string>([path]);
  for (const link of model.links) {
    if (link.source === path) keep.add(link.target);
    if (link.target === path) keep.add(link.source);
  }
  return {
    nodes: model.nodes.filter((node) => keep.has(node.id)),
    links: model.links.filter((link) => keep.has(link.source) && keep.has(link.target))
  };
}

function textOf(path: string, raw: string): string {
  if (!isCanvasPath(path)) return raw;
  try {
    return canvasPlainText(parseCanvas(raw));
  } catch {
    return raw;
  }
}
