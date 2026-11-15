import { canvasPlainText, parseCanvas } from './canvas';
import { extractTags } from './markdown';
import { isCanvasPath, isImagePath, stem } from './paths';
import { isImageTarget, parseWikiLinks, resolveLinkTarget } from './wikilinks';

export interface GraphNode {
  id: string;
  label: string;
  path?: string;
  unresolved: boolean;
  group: string;
  kind: 'note' | 'tag' | 'attachment' | 'unresolved';
  tags: string[];
}

export interface GraphLink {
  source: string;
  target: string;
}

export interface GraphModel {
  nodes: GraphNode[];
  links: GraphLink[];
}

export interface GraphFilter {
  query: string;
  showTags: boolean;
  showAttachments: boolean;
  showOrphans: boolean;
  showUnresolved: boolean;
  hiddenGroups: string[];
}

export function buildGraph(texts: ReadonlyMap<string, string>, files: readonly string[] = [...texts.keys()]): GraphModel {
  const notePaths = [...texts.keys()].filter((path) => path.endsWith('.md') || isCanvasPath(path));
  const nodes = new Map<string, GraphNode>();
  const links: GraphLink[] = [];
  const seen = new Set<string>();
  const ensure = (path: string | null, label: string, kind: GraphNode['kind']): string => {
    const id = path ?? `missing:${label.toLowerCase()}`;
    if (!nodes.has(id)) {
      nodes.set(id, {
        id,
        label: path ? stem(path) : label,
        path: path ?? undefined,
        unresolved: kind === 'unresolved',
        group: path ? groupOf(path) : 'Unresolved',
        kind,
        tags: []
      });
    }
    return id;
  };
  for (const path of files) {
    if (!isImagePath(path)) continue;
    nodes.set(path, { id: path, label: stem(path), path, unresolved: false, group: 'Attachments', kind: 'attachment', tags: [] });
  }
  for (const path of notePaths) {
    const id = ensure(path, stem(path), 'note');
    const raw = texts.get(path) ?? '';
    const source = textOf(path, raw);
    const tags = path.endsWith('.md') ? extractTags(source) : [];
    const node = nodes.get(id);
    if (node) node.tags = tags;
    for (const tag of tags) {
      const tagId = `tag:${tag.toLowerCase()}`;
      if (!nodes.has(tagId)) nodes.set(tagId, { id: tagId, label: `#${tag}`, unresolved: false, group: 'Tags', kind: 'tag', tags: [tag] });
      const key = `${path}->${tagId}`;
      if (!seen.has(key)) {
        seen.add(key);
        links.push({ source: path, target: tagId });
      }
    }
    for (const link of parseWikiLinks(source)) {
      if (!link.target) continue;
      const image = link.embed && isImageTarget(link.target);
      const resolved = resolveLinkTarget(link.target, files);
      if (image) {
        if (!resolved) continue;
        const key = `${path}->${resolved}`;
        if (seen.has(key)) continue;
        seen.add(key);
        links.push({ source: path, target: resolved });
        continue;
      }
      const target = resolved ? ensure(resolved, link.target, isImagePath(resolved) ? 'attachment' : 'note') : ensure(null, link.target, 'unresolved');
      if (target === path) continue;
      const key = `${path}->${target}`;
      if (seen.has(key)) continue;
      seen.add(key);
      links.push({ source: path, target });
    }
  }
  return { nodes: [...nodes.values()], links };
}

export function filterGraph(model: GraphModel, filter: GraphFilter): GraphModel {
  const noteDegree = new Map<string, number>();
  for (const link of model.links) {
    const source = model.nodes.find((node) => node.id === link.source);
    const target = model.nodes.find((node) => node.id === link.target);
    if (source?.kind === 'note' && target?.kind === 'note') {
      noteDegree.set(link.source, (noteDegree.get(link.source) ?? 0) + 1);
      noteDegree.set(link.target, (noteDegree.get(link.target) ?? 0) + 1);
    }
  }
  const query = filter.query.trim().toLowerCase();
  const hidden = new Set(filter.hiddenGroups);
  const nodes = model.nodes.filter((node) => {
    if (node.kind === 'tag' && !filter.showTags) return false;
    if (node.kind === 'attachment' && !filter.showAttachments) return false;
    if (node.kind === 'unresolved' && !filter.showUnresolved) return false;
    if (node.kind === 'note' && !filter.showOrphans && (noteDegree.get(node.id) ?? 0) === 0) return false;
    if (hidden.has(node.group)) return false;
    if (!query) return true;
    return node.label.toLowerCase().includes(query) || (node.path ?? '').toLowerCase().includes(query) || node.tags.some((tag) => tag.toLowerCase().includes(query));
  });
  const ids = new Set(nodes.map((node) => node.id));
  return { nodes, links: model.links.filter((link) => ids.has(link.source) && ids.has(link.target)) };
}

export function neighborhood(model: GraphModel, path: string | null, depth = 1): GraphModel {
  if (!path) return { nodes: [], links: [] };
  const keep = new Set<string>([path]);
  let frontier = new Set<string>([path]);
  for (let step = 0; step < depth; step++) {
    const next = new Set<string>();
    for (const link of model.links) {
      if (frontier.has(link.source) && !keep.has(link.target)) next.add(link.target);
      if (frontier.has(link.target) && !keep.has(link.source)) next.add(link.source);
    }
    for (const id of next) keep.add(id);
    frontier = next;
  }
  return {
    nodes: model.nodes.filter((node) => keep.has(node.id)),
    links: model.links.filter((link) => keep.has(link.source) && keep.has(link.target))
  };
}

export function groupColor(group: string): string {
  if (group === 'Tags') return '#c792ea';
  if (group === 'Attachments') return '#e39b6a';
  if (group === 'Unresolved') return '#8b8680';
  const palette = ['#a78bfa', '#6cb6ff', '#4db6ac', '#e07a9a', '#c3e88d', '#82aaff', '#f0c674', '#89ddff'];
  let hash = 0;
  for (const char of group) hash = (hash * 33 + char.charCodeAt(0)) >>> 0;
  return palette[hash % palette.length] ?? '#a78bfa';
}

function groupOf(path: string): string {
  const slash = path.indexOf('/');
  return slash < 0 ? 'Notes' : path.slice(0, slash);
}

function textOf(path: string, raw: string): string {
  if (!isCanvasPath(path)) return raw;
  try {
    return canvasPlainText(parseCanvas(raw));
  } catch {
    return raw;
  }
}
