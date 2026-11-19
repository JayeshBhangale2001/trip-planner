import { compileGraphQuery, type QueryDocument } from './graph-query';
import { canvasPlainText, parseCanvas } from './canvas';
import { parseFrontmatter, type FrontmatterValue } from './frontmatter';
import { extractTags } from './markdown';
import { extname, isCanvasPath, isImagePath, stem } from './paths';
import { isImageTarget, parseWikiLinks, resolveLinkTarget } from './wikilinks';

export interface GraphNode {
  id: string;
  label: string;
  path?: string;
  unresolved: boolean;
  kind: 'note' | 'tag' | 'attachment' | 'unresolved';
  tags: string[];
  content?: string;
  /** Incident links in the full vault graph, before filters. */
  degree: number;
  /** Creation time in epoch millis. Zero when the note has no date. */
  created: number;
  dated: boolean;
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
  existingFilesOnly: boolean;
  showOrphans: boolean;
}

export interface LocalGraphOptions {
  depth: number;
  incoming: boolean;
  outgoing: boolean;
  neighborLinks: boolean;
}

export interface ProjectOptions extends GraphFilter, LocalGraphOptions {
  nodeSize: number;
}

export interface DisplayNode extends GraphNode {
  reveal: number;
  radius: number;
}

export interface DisplayModel {
  nodes: DisplayNode[];
  links: GraphLink[];
}

export interface GraphThemeColors {
  node: string;
  link: string;
  tag: string;
  attachment: string;
  unresolved: string;
  label: string;
  focus: string;
  bg: string;
}

const DATE_KEYS = ['created', 'createdat', 'created-at', 'date'];
const EXTRA_ATTACHMENTS = new Set(['pdf', 'mp3', 'mp4', 'wav', 'm4a', 'ogg', 'webm', 'mov']);

/**
 * Link index for the open vault. Rebuilt from note text, so editor saves and
 * MCP writes show up as soon as the vault text map changes.
 */
export function buildGraph(texts: ReadonlyMap<string, string>, files: readonly string[] = [...texts.keys()]): GraphModel {
  const notePaths = [...texts.keys()].filter((path) => path.endsWith('.md') || isCanvasPath(path));
  const nodes = new Map<string, GraphNode>();
  const links: GraphLink[] = [];
  const seen = new Set<string>();
  const ensure = (path: string | null, label: string, kind: GraphNode['kind']): string => {
    const id = path ?? `missing:${label.toLowerCase()}`;
    if (!nodes.has(id)) {
      const stamp = path ? noteCreated(path, texts.get(path) ?? '') : { time: 0, dated: false };
      nodes.set(id, {
        id,
        label: path ? stem(path) : label,
        path: path ?? undefined,
        unresolved: kind === 'unresolved',
        kind,
        tags: [],
        degree: 0,
        created: stamp.time,
        dated: stamp.dated
      });
    }
    return id;
  };
  for (const path of files) {
    if (!isAttachmentFile(path) || nodes.has(path)) continue;
    const stamp = noteCreated(path, '');
    nodes.set(path, {
      id: path,
      label: stem(path),
      path,
      unresolved: false,
      kind: 'attachment',
      tags: [],
      degree: 0,
      created: stamp.time,
      dated: stamp.dated
    });
  }
  for (const path of notePaths) {
    const id = ensure(path, stem(path), 'note');
    const source = textOf(path, texts.get(path) ?? '');
    const tags = path.endsWith('.md') ? extractTags(source) : [];
    const stamp = noteCreated(path, source);
    const node = nodes.get(id);
    if (node) {
      node.tags = tags;
      node.content = path.endsWith('.md') ? parseFrontmatter(source).body : source;
      node.created = stamp.time;
      node.dated = stamp.dated;
    }
    for (const tag of tags) {
      const tagId = `tag:${tag.toLowerCase()}`;
      if (!nodes.has(tagId)) {
        nodes.set(tagId, {
          id: tagId,
          label: `#${tag}`,
          unresolved: false,
          kind: 'tag',
          tags: [tag],
          degree: 0,
          created: 0,
          dated: false
        });
      }
      pushLink(links, seen, path, tagId);
    }
    for (const link of parseWikiLinks(source)) {
      if (!link.target) continue;
      const resolved = resolveLinkTarget(link.target, files);
      if ((link.embed && isImageTarget(link.target) && !resolved) || (isImageTarget(link.target) && !resolved)) continue;
      let target: string;
      if (resolved && isAttachmentFile(resolved)) {
        if (!nodes.has(resolved)) {
          const attachmentStamp = noteCreated(resolved, '');
          nodes.set(resolved, {
            id: resolved,
            label: stem(resolved),
            path: resolved,
            unresolved: false,
            kind: 'attachment',
            tags: [],
            degree: 0,
            created: attachmentStamp.time,
            dated: attachmentStamp.dated
          });
        }
        target = resolved;
      } else if (resolved) {
        target = ensure(resolved, link.target, 'note');
      } else {
        target = ensure(null, link.target, 'unresolved');
      }
      if (target !== path) pushLink(links, seen, path, target);
    }
  }
  const degree = new Map<string, number>();
  for (const link of links) {
    degree.set(link.source, (degree.get(link.source) ?? 0) + 1);
    degree.set(link.target, (degree.get(link.target) ?? 0) + 1);
  }
  for (const node of nodes.values()) node.degree = degree.get(node.id) ?? 0;
  return { nodes: [...nodes.values()], links };
}

export function filterGraph(model: GraphModel, filter: GraphFilter): GraphModel {
  const orphans = orphanIds(model);
  const nodes = model.nodes.filter((node) => {
    if (node.kind === 'tag' && !filter.showTags) return false;
    if (node.kind === 'attachment' && !filter.showAttachments) return false;
    if ((node.kind === 'unresolved' || node.unresolved) && filter.existingFilesOnly) return false;
    if (!filter.showOrphans && orphans.has(node.id)) return false;
    return matchesQuery(node, filter.query);
  });
  const ids = new Set(nodes.map((node) => node.id));
  return { nodes, links: model.links.filter((link) => ids.has(link.source) && ids.has(link.target)) };
}

export function localGraph(model: GraphModel, focus: string | null, options: LocalGraphOptions): GraphModel {
  const center = resolveFocus(model, focus);
  if (!center) return { nodes: [], links: [] };
  const depth = Math.min(5, Math.max(1, Math.round(options.depth)));
  const outgoing = new Map<string, string[]>();
  const incoming = new Map<string, string[]>();
  for (const link of model.links) {
    const from = outgoing.get(link.source) ?? [];
    from.push(link.target);
    outgoing.set(link.source, from);
    const to = incoming.get(link.target) ?? [];
    to.push(link.source);
    incoming.set(link.target, to);
  }
  const keep = new Set<string>([center]);
  const spine = new Set<string>();
  let frontier = new Set<string>([center]);
  for (let step = 0; step < depth && frontier.size; step++) {
    const next = new Set<string>();
    for (const id of frontier) {
      if (options.outgoing) {
        for (const target of outgoing.get(id) ?? []) {
          spine.add(`${id}->${target}`);
          if (!keep.has(target)) next.add(target);
        }
      }
      if (options.incoming) {
        for (const source of incoming.get(id) ?? []) {
          spine.add(`${source}->${id}`);
          if (!keep.has(source)) next.add(source);
        }
      }
    }
    for (const id of next) keep.add(id);
    frontier = next;
  }
  return {
    nodes: model.nodes.filter((node) => keep.has(node.id)),
    links: model.links.filter((link) => {
      if (!keep.has(link.source) || !keep.has(link.target)) return false;
      if (options.neighborLinks) return true;
      return spine.has(`${link.source}->${link.target}`);
    })
  };
}

/** Previous depth-only neighborhood. Incoming, outgoing, and neighbor links stay on. */
export function neighborhood(model: GraphModel, path: string | null, depth = 1): GraphModel {
  return localGraph(model, path, { depth, incoming: true, outgoing: true, neighborLinks: true });
}

export function projectGraph(model: GraphModel, options: ProjectOptions, scope: 'vault' | 'local', focus: string | null): DisplayModel {
  const filtered = filterGraph(model, options);
  const scoped = scope === 'local' ? localGraph(filtered, focus, options) : filtered;
  const reveal = revealSchedule(scoped.nodes, scoped.links);
  const nodes = scoped.nodes.map((node) => ({
    ...node,
    reveal: reveal.get(node.id) ?? 0,
    radius: nodeRadius(node.degree, options.nodeSize, node.unresolved || node.kind === 'unresolved')
  }));
  disambiguate(nodes);
  return { nodes, links: scoped.links };
}

export interface GraphDistances {
  levels: ReadonlyMap<string, number>;
  parents: ReadonlyMap<string, { node: string; link: GraphLink }>;
}

/** Breadth-first levels from the focus over the visible note-to-note links. */
export function graphDistances(
  model: GraphModel,
  focus: string | null,
  direction: Pick<LocalGraphOptions, 'incoming' | 'outgoing'>,
  depth = Infinity
): GraphDistances {
  const levels = new Map<string, number>();
  const parents = new Map<string, { node: string; link: GraphLink }>();
  const notes = new Set(model.nodes.filter((node) => node.kind === 'note').map((node) => node.id));
  if (!focus || !notes.has(focus)) return { levels, parents };

  const adjacent = new Map<string, Array<{ node: string; link: GraphLink }>>();
  const add = (from: string, to: string, link: GraphLink) => {
    const steps = adjacent.get(from) ?? [];
    steps.push({ node: to, link });
    adjacent.set(from, steps);
  };
  for (const link of model.links) {
    if (!notes.has(link.source) || !notes.has(link.target)) continue;
    if (direction.outgoing) add(link.source, link.target, link);
    if (direction.incoming) add(link.target, link.source, link);
  }

  levels.set(focus, 0);
  const queue: string[] = [focus];
  for (let i = 0; i < queue.length; i++) {
    const node = queue[i]!;
    const level = levels.get(node)!;
    if (level >= depth) continue;
    const steps = adjacent.get(node) ?? [];
    steps.sort((a, b) => a.node.localeCompare(b.node) || a.link.source.localeCompare(b.link.source));
    for (const step of steps) {
      if (levels.has(step.node)) continue;
      levels.set(step.node, level + 1);
      parents.set(step.node, { node, link: step.link });
      queue.push(step.node);
    }
  }
  return { levels, parents };
}

export interface GraphHighlight {
  nodes: Set<string>;
  links: Set<GraphLink>;
  trace: Set<GraphLink>;
}

export function graphHighlight(
  model: GraphModel,
  distances: GraphDistances,
  selected: string,
  options: { sameLevel: boolean; nextLevel: boolean; trace: boolean }
): GraphHighlight {
  const { levels, parents } = distances;
  const level = levels.get(selected);
  const nodes = new Set([selected]);
  const links = new Set<GraphLink>();
  const trace = new Set<GraphLink>();
  if (level === undefined) return { nodes, links, trace };
  if (options.sameLevel) {
    for (const [id, distance] of levels) {
      if (distance === level) nodes.add(id);
    }
  }
  for (const link of model.links) {
    const source = levels.get(link.source);
    const target = levels.get(link.target);
    if (options.sameLevel && source === level && target === level) links.add(link);
    if (!options.nextLevel) continue;
    const neighbor = link.source === selected ? link.target : link.target === selected ? link.source : null;
    if (neighbor && levels.get(neighbor) === level + 1) {
      nodes.add(neighbor);
      links.add(link);
    }
  }
  if (options.trace) {
    for (let cursor = parents.get(selected); cursor; cursor = parents.get(cursor.node)) {
      nodes.add(cursor.node);
      links.add(cursor.link);
      trace.add(cursor.link);
    }
  }
  return { nodes, links, trace };
}

export function matchesQuery(node: QueryDocument, query: string): boolean {
  return compileGraphQuery(query).matches(node);
}

/** An empty group query colors nothing, so a new row does not paint the whole graph. */
export function matchesGroup(node: QueryDocument, query: string): boolean {
  if (!query.trim()) return false;
  return matchesQuery(node, query);
}

export function nodeColor(
  node: QueryDocument & Pick<GraphNode, 'kind' | 'unresolved'>,
  groups: ReadonlyArray<{ query: string; color: string }>,
  theme: Pick<GraphThemeColors, 'node' | 'tag' | 'attachment' | 'unresolved'>
): string {
  for (const group of groups) {
    if (matchesGroup(node, group.query)) return group.color;
  }
  if (node.kind === 'tag') return theme.tag;
  if (node.kind === 'attachment') return theme.attachment;
  if (node.unresolved || node.kind === 'unresolved') return theme.unresolved;
  return theme.node;
}

export function nodeRadius(degree: number, nodeSize: number, unresolved: boolean): number {
  const base = unresolved ? 4.2 : 7.2 + Math.sqrt(Math.max(0, degree)) * 3.1;
  return Math.min(32, base) * clamp(nodeSize, 0.3, 3);
}

/** 0 hides labels, 1 shows them only when zoomed well in. */
export function labelAlpha(scale: number, textFade: number): number {
  const full = 0.22 + clamp(textFade, 0, 1) * 2.15;
  const start = full * 0.62;
  if (scale >= full) return 1;
  if (scale <= start) return 0;
  return (scale - start) / (full - start);
}

export function noteCreated(path: string, text: string): { time: number; dated: boolean } {
  if (text.startsWith('---')) {
    const lower = new Map(Object.entries(parseFrontmatter(text).data).map(([key, value]) => [key.toLowerCase(), value]));
    for (const key of DATE_KEYS) {
      const value = lower.get(key);
      if (value == null) continue;
      const time = coerceTime(value);
      if (time != null) return { time, dated: true };
    }
  }
  const match = /(?:^|\/)(\d{4})-(\d{2})-(\d{2})(?![0-9])/.exec(path);
  if (match) {
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) return { time: Date.UTC(year, month - 1, day), dated: true };
  }
  return { time: 0, dated: false };
}

/**
 * Maps each node onto a 0..1 playback position ordered by creation time.
 * Notes that share a timestamp appear together. Undated notes lead the timeline.
 * Tags and attachments appear with the earliest dated note they touch.
 */
export function revealSchedule(nodes: readonly GraphNode[], links: readonly GraphLink[]): Map<string, number> {
  const stamps = new Map<string, { time: number; dated: boolean }>();
  for (const node of nodes) {
    if (node.kind === 'tag' || node.kind === 'attachment') continue;
    stamps.set(node.id, { time: node.created, dated: node.dated });
  }
  for (const node of nodes) {
    if (node.kind !== 'tag' && node.kind !== 'attachment') continue;
    let best: { time: number; dated: boolean } | null = null;
    for (const link of links) {
      const otherId = link.source === node.id ? link.target : link.target === node.id ? link.source : '';
      if (!otherId) continue;
      const other = stamps.get(otherId);
      if (!other?.dated) continue;
      if (!best || other.time < best.time) best = other;
    }
    stamps.set(node.id, best ?? { time: node.created, dated: node.dated });
  }
  const datedTimes = [...new Set([...stamps.values()].filter((stamp) => stamp.dated).map((stamp) => stamp.time))].sort((a, b) => a - b);
  const undated = [...stamps.entries()].filter(([, stamp]) => !stamp.dated).map(([id]) => id).sort();
  const reveal = new Map<string, number>();
  if (!datedTimes.length) {
    undated.forEach((id, index) => reveal.set(id, undated.length <= 1 ? 0 : index / (undated.length - 1)));
    return reveal;
  }
  const rank = new Map(datedTimes.map((time, index) => [time, datedTimes.length === 1 ? 0 : index / (datedTimes.length - 1)]));
  const lead = undated.length ? Math.min(0.2, 0.04 * undated.length) : 0;
  undated.forEach((id, index) => reveal.set(id, undated.length <= 1 ? 0 : (index / (undated.length - 1)) * lead));
  for (const [id, stamp] of stamps) {
    if (!stamp.dated) continue;
    reveal.set(id, lead + (rank.get(stamp.time) ?? 0) * (1 - lead));
  }
  return reveal;
}

function disambiguate(nodes: DisplayNode[]): void {
  const counts = new Map<string, number>();
  for (const node of nodes) counts.set(node.label, (counts.get(node.label) ?? 0) + 1);
  for (const node of nodes) {
    if ((counts.get(node.label) ?? 0) < 2 || !node.path?.includes('/')) continue;
    const folder = node.path.slice(0, node.path.lastIndexOf('/'));
    node.label = `${node.label} (${folder})`;
  }
}

function orphanIds(model: GraphModel): Set<string> {
  const byId = new Map(model.nodes.map((node) => [node.id, node]));
  const linked = new Set<string>();
  for (const link of model.links) {
    const source = byId.get(link.source);
    const target = byId.get(link.target);
    if (!source || !target || source.kind === 'tag' || target.kind === 'tag') continue;
    linked.add(source.id);
    linked.add(target.id);
  }
  const orphans = new Set<string>();
  for (const node of model.nodes) {
    if (node.kind === 'unresolved' || node.unresolved) continue;
    if (!linked.has(node.id)) orphans.add(node.id);
  }
  return orphans;
}

function resolveFocus(model: GraphModel, focus: string | null): string | null {
  if (!focus) return null;
  if (model.nodes.some((node) => node.id === focus)) return focus;
  return model.nodes.find((node) => node.path === focus)?.id ?? null;
}

function pushLink(links: GraphLink[], seen: Set<string>, source: string, target: string): void {
  const key = `${source}->${target}`;
  if (seen.has(key)) return;
  seen.add(key);
  links.push({ source, target });
}

function isAttachmentFile(path: string): boolean {
  return isImagePath(path) || EXTRA_ATTACHMENTS.has(extname(path).slice(1));
}

function textOf(path: string, raw: string): string {
  if (!isCanvasPath(path)) return raw;
  try {
    const canvas = parseCanvas(raw);
    const files = canvas.nodes.filter((node) => node.type === 'file').map((node) => `[[${node.file}]]`).join('\n');
    return `${canvasPlainText(canvas)}\n${files}`;
  } catch {
    return raw;
  }
}

function coerceTime(value: FrontmatterValue): number | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!/^\d{4}-\d{2}-\d{2}/.test(trimmed)) return null;
  const time = Date.parse(trimmed.length === 10 ? `${trimmed}T00:00:00Z` : trimmed);
  return Number.isNaN(time) ? null : time;
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}
