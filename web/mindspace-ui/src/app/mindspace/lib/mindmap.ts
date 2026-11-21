import { buildContentMap, contentDigest, sourceMarkdown, type ContentNode, type MapSource, type MapDocument } from './content-map';
import { pageHeading } from './rich-html';
import katex from 'katex';
import { splitFrontmatter } from './frontmatter';
import { parseWikiInner } from './wikilinks';

export interface MindLink {
  kind: 'wiki' | 'url';
  target: string;
  heading?: string;
  label: string;
}

export interface MindNode {
  id: string;
  /** Plain text used for layout, search, and tests. */
  text: string;
  /** Markdown source of the node title, without the heading or list marker. */
  raw: string;
  html: string;
  derived?: boolean;
  source?: MapSource;
  detail?: string;
  kind: 'root' | 'heading' | 'list';
  /** Heading depth 1–6, list depth `100 + indent/2`, or 0 for a synthetic root. */
  level: number;
  indent: number;
  /** Marker prefix, including the trailing space (`## `, `- [ ] `). */
  marker: string;
  /** 1-based line in the full note. `0` when the root is the file name. */
  line: number;
  /** Exclusive 1-based line where this subtree ends. */
  endLine: number;
  checked?: boolean;
  links: MindLink[];
  children: MindNode[];
}

export interface MindActivation {
  type: 'source' | 'note' | 'external';
  /** 1-based line in the source note. */
  line: number;
  /** Wikilink target. Empty when the click stays in the current note. */
  target: string;
  heading?: string;
  href?: string;
  /** Ctrl/Cmd-click opens the destination in a split. */
  split: boolean;
}

export interface MindEdit {
  markdown: string;
  focusLine: number;
}

interface Draft {
  kind: 'heading' | 'list';
  level: number;
  indent: number;
  raw: string;
  marker: string;
  line: number;
  text: string;
  html: string;
  links: MindLink[];
  checked?: boolean;
}

const NEW_NODE = 'New node';

export function frontmatterLineOffset(markdown: string): number {
  const split = splitFrontmatter(markdown);
  const headLength = markdown.length - split.body.length;
  if (headLength <= 0) return 0;
  return markdown.slice(0, headLength).split(/\r?\n/).length - 1;
}

export function buildMindMap(markdown: string, title: string): MindNode {
  const offset = frontmatterLineOffset(markdown);
  const body = splitFrontmatter(markdown).body;
  const lines = body.split(/\r?\n/);
  const drafts: Draft[] = [];
  let fence = false;
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index] ?? '';
    if (/^\s*(```|~~~)/.test(line)) {
      fence = !fence;
      continue;
    }
    if (fence) continue;
    const heading = pageHeading(line);
    if (heading) {
      const raw = heading.raw.trim();
      const rendered = renderMindInline(raw);
      drafts.push({
        kind: 'heading',
        level: heading.level,
        indent: 0,
        raw,
        marker: `${'#'.repeat(heading.level)} `,
        line: offset + index + 1,
        text: rendered.text,
        html: rendered.html,
        links: rendered.links
      });
      continue;
    }
    const item = /^(\s*)([-*+]|\d+[.)])(\s+)(\[[ xX]\][ \t]+)?(.*)$/.exec(line);
    if (!item) continue;
    const raw = (item[5] ?? '').trim();
    const rendered = renderMindInline(raw);
    const indent = item[1]?.length ?? 0;
    const checked = item[4] ? /x/i.test(item[4]) : undefined;
    drafts.push({
      kind: 'list',
      level: 100 + Math.floor(indent / 2),
      indent,
      raw,
      marker: `${item[1] ?? ''}${item[2] ?? '-'}${item[3] ?? ' '}${item[4] ?? ''}`,
      line: offset + index + 1,
      text: rendered.text,
      html: taskHtml(checked, rendered.html),
      links: rendered.links,
      checked
    });
  }

  const root: MindNode = {
    id: 'root',
    text: title,
    raw: title,
    html: escapeHtml(title),
    kind: 'root',
    level: 0,
    indent: 0,
    marker: '',
    line: 0,
    endLine: lineCount(markdown) + 1,
    links: [],
    children: []
  };
  if (drafts[0]?.kind === 'heading' && drafts[0].level === 1) {
    const first = drafts.shift()!;
    root.text = first.text || title;
    root.raw = first.raw || title;
    root.html = first.html || escapeHtml(title);
    root.level = 1;
    root.marker = first.marker;
    root.line = first.line;
    root.links = first.links;
  }

  const stack: Array<{ level: number; node: MindNode }> = [{ level: 0, node: root }];
  const used = new Map<string, number>();
  for (const item of drafts) {
    if (!item.text && !item.raw) continue;
    while (stack.length > 1 && stack[stack.length - 1]!.level >= item.level) stack.pop();
    const parent = stack[stack.length - 1]!.node;
    const node = draftNode(item, parent, used);
    parent.children.push(node);
    stack.push({ level: item.level, node });
  }
  assignEnds(root, lineCount(markdown) + 1);
  return root;
}

/**
 * What a click on a node should do.
 * A node that is a wikilink, or contains one, opens that note.
 * A node whose whole text is an external link opens that link.
 * Anything else jumps to the heading or list line in the source note.
 * `split` is true for Ctrl/Cmd-click.
 */
export function activateNode(node: MindNode, split: boolean): MindActivation {
  const wiki = node.links.find((link) => link.kind === 'wiki' && (link.target || link.heading));
  if (wiki) {
    if (!wiki.target) {
      return { type: 'source', line: Math.max(1, node.line), target: '', heading: wiki.heading, split };
    }
    return { type: 'note', line: node.line, target: wiki.target, heading: wiki.heading, split };
  }
  const external = soleExternal(node);
  if (external) return { type: 'external', line: node.line, target: '', href: external.target, split };
  return {
    type: 'source',
    line: Math.max(1, node.line),
    target: '',
    heading: node.kind === 'heading' ? node.text : undefined,
    split
  };
}

/** Click on a rendered link inside a node. External links open in a new tab. */
export function activationForClick(node: MindNode, input: { split: boolean; linkIndex?: number }): MindActivation {
  if (input.linkIndex != null && input.linkIndex >= 0) {
    const link = node.links[input.linkIndex];
    if (link) return activationForLink(link, input.split, node.line);
  }
  return activateNode(node, input.split);
}

export function lineOfHeading(markdown: string, heading: string): number {
  const offset = frontmatterLineOffset(markdown);
  const lines = splitFrontmatter(markdown).body.split(/\r?\n/);
  const wanted = heading.trim().toLowerCase();
  let fence = false;
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index] ?? '';
    if (/^\s*(```|~~~)/.test(line)) {
      fence = !fence;
      continue;
    }
    if (fence) continue;
    const match = pageHeading(line);
    if (!match) continue;
    if (plainText(match.raw).toLowerCase() === wanted) return offset + index + 1;
  }
  return 1;
}

export function findMindNode(root: MindNode, id: string): MindNode | null {
  if (root.id === id) return root;
  for (const child of root.children) {
    const found = findMindNode(child, id);
    if (found) return found;
  }
  return null;
}

export function findParent(root: MindNode, id: string): MindNode | null {
  for (const child of root.children) {
    if (child.id === id) return root;
    const found = findParent(child, id);
    if (found) return found;
  }
  return null;
}

/** Deepest node whose source range contains the 1-based editor line. */
export function nodeAtLine(root: MindNode, line: number): MindNode | null {
  let best: MindNode | null = null;
  let bestDepth = -1;
  const walk = (node: MindNode, depth: number) => {
    if (node.line > 0 && line >= node.line && line < node.endLine && depth >= bestDepth) {
      best = node;
      bestDepth = depth;
    }
    for (const child of node.children) walk(child, depth + 1);
  };
  walk(root, 0);
  return best ?? (line > 0 ? root : null);
}

export function canReparent(root: MindNode, nodeId: string, parentId: string): boolean {
  const node = findMindNode(root, nodeId);
  const parent = findMindNode(root, parentId);
  if (!node || !parent || node.derived || parent.derived || node.kind === 'root' || node.line <= 0) return false;
  if (node.id === parent.id) return false;
  if (parent.line >= node.line && parent.line < node.endLine) return false;
  return true;
}

export function renameNode(markdown: string, root: MindNode, id: string, raw: string): MindEdit {
  const node = findMindNode(root, id);
  const clean = raw.replace(/[\r\n]+/g, ' ').trim();
  if (!node || node.derived || !clean) return { markdown, focusLine: Math.max(1, node?.line ?? 1) };
  if (node.line <= 0) {
    const body = splitFrontmatter(markdown).body;
    const prefix = markdown.slice(0, markdown.length - body.length);
    const separator = prefix && !prefix.endsWith('\n') ? '\n' : '';
    const next = `${prefix}${separator}# ${clean}\n${body.replace(/^\n/, '')}`;
    return { markdown: next, focusLine: frontmatterLineOffset(next) + 1 };
  }
  const lines = splitLines(markdown);
  lines[node.line - 1] = replaceContent(lines[node.line - 1] ?? '', node, clean);
  return { markdown: lines.join('\n'), focusLine: node.line };
}

export function addChildNode(markdown: string, root: MindNode, id: string): MindEdit {
  const node = findMindNode(root, id);
  if (!node || node.derived) return { markdown, focusLine: 1 };
  const lines = splitLines(markdown);
  const index = insertionIndex(lines, node);
  lines.splice(index, 0, childMarker(node));
  return { markdown: lines.join('\n'), focusLine: index + 1 };
}

export function addSiblingNode(markdown: string, root: MindNode, id: string): MindEdit {
  const node = findMindNode(root, id);
  if (node?.derived) return {markdown,focusLine:Math.max(1,node.line)};
  if (!node || node.kind === 'root') return addChildNode(markdown, root, root.id);
  const lines = splitLines(markdown);
  const index = insertionIndex(lines, node);
  lines.splice(index, 0, siblingMarker(node));
  return { markdown: lines.join('\n'), focusLine: index + 1 };
}

export function deleteMindNode(markdown: string, root: MindNode, id: string): MindEdit {
  const node = findMindNode(root, id);
  const parent = findParent(root, id);
  if (!node || node.derived || node.kind === 'root' || node.line <= 0) return { markdown, focusLine: Math.max(1, root.line) };
  const lines = splitLines(markdown);
  const start = node.line - 1;
  const end = Math.max(start, Math.min(lines.length, node.endLine - 1));
  lines.splice(start, end - start);
  return { markdown: lines.join('\n'), focusLine: Math.max(1, parent?.line ?? root.line) };
}

export function reparentMindNode(markdown: string, root: MindNode, id: string, parentId: string): MindEdit {
  const node = findMindNode(root, id);
  const parent = findMindNode(root, parentId);
  if (!node || !parent || !canReparent(root, id, parentId)) return { markdown, focusLine: Math.max(1, node?.line ?? 1) };
  const lines = splitLines(markdown);
  const start = node.line - 1;
  const end = Math.max(start, Math.min(lines.length, node.endLine - 1));
  const block = retargetBlock(lines.slice(start, end), node, parent);
  while (block.length > 1 && !block[block.length - 1]!.trim()) block.pop();
  lines.splice(start, end - start);
  const count = end - start;
  const shift = (line: number) => (line >= node.endLine ? line - count : line);
  const floor = parent.line > 0 ? shift(parent.line) : 0;
  let at = Math.max(floor, Math.min(lines.length, shift(parent.endLine) - 1));
  while (at > floor && !(lines[at - 1] ?? '').trim()) at -= 1;
  lines.splice(at, 0, ...block);
  return { markdown: lines.join('\n'), focusLine: at + 1 };
}

export function renderMindInline(raw: string): { html: string; text: string; links: MindLink[] } {
  const links: MindLink[] = [];
  const slots: string[] = [];
  const hold = (html: string) => {
    const token = `\u0000M${slots.length}\u0000`;
    slots.push(html);
    return token;
  };
  let source = raw;
  source = source.replace(/`([^`\n]+)`/g, (_match, code: string) => hold(`<code>${escapeHtml(code)}</code>`));
  source = source.replace(/(?<!\$)\$(?!\$)([^$\n]+?)\$(?!\$)/g, (_match, tex: string) => hold(mathHtml(tex)));
  source = source.replace(/(!?)\[\[([^\]\n]+?)\]\]/g, (match, bang: string, inner: string) => {
    const link = parseWikiInner(inner, Boolean(bang));
    if (!link) return match;
    const label = link.display || link.target || link.heading || 'link';
    const index = links.length;
    links.push({ kind: 'wiki', target: link.target, heading: link.heading, label });
    return hold(`<a class="internal-link" href="#" data-mind-link="${index}">${escapeHtml(label)}</a>`);
  });
  source = source.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (match, label: string, href: string) => {
    const safe = safeUrl(href);
    if (!safe) return match;
    const index = links.length;
    links.push({ kind: 'url', target: safe, label });
    return hold(`<a class="external-link" href="${escapeHtml(safe)}" data-mind-link="${index}" target="_blank" rel="noopener noreferrer">${escapeHtml(label)}</a>`);
  });
  const html = source
    .split(/(\u0000M\d+\u0000)/)
    .map((part) => {
      const token = /^\u0000M(\d+)\u0000$/.exec(part);
      if (token) return slots[Number(token[1])] ?? '';
      return emphasize(escapeHtml(part));
    })
    .join('');
  return { html, text: plainText(raw), links };
}

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => {
    switch (char) {
      case '&':
        return '&amp;';
      case '<':
        return '&lt;';
      case '>':
        return '&gt;';
      case '"':
        return '&quot;';
      default:
        return '&#39;';
    }
  });
}

function activationForLink(link: MindLink, split: boolean, line: number): MindActivation {
  if (link.kind === 'wiki') {
    if (!link.target) return { type: 'source', line: Math.max(1, line), target: '', heading: link.heading, split };
    return { type: 'note', line, target: link.target, heading: link.heading, split };
  }
  if (link.target) return { type: 'external', line, target: '', href: link.target, split };
  return { type: 'source', line: Math.max(1, line), target: '', split };
}

function soleExternal(node: MindNode): MindLink | null {
  const urls = node.links.filter((link) => link.kind === 'url' && /^(https?:|mailto:)/i.test(link.target));
  if (urls.length !== 1 || node.links.some((link) => link.kind === 'wiki')) return null;
  const url = urls[0]!;
  const raw = node.raw.trim();
  if (/^\[[^\]]+\]\([^)]+\)$/.test(raw)) return url;
  if (node.text.trim().toLowerCase() === url.label.trim().toLowerCase()) return url;
  return null;
}

function draftNode(item: Draft, parent: MindNode, used: Map<string, number>): MindNode {
  const base = `${parent.id}/${foldSlug(item.text || item.raw || 'node')}`;
  const seen = used.get(base) ?? 0;
  used.set(base, seen + 1);
  return {
    id: seen === 0 ? base : `${base}~${seen + 1}`,
    text: item.text,
    raw: item.raw,
    html: item.html,
    kind: item.kind,
    level: item.level,
    indent: item.indent,
    marker: item.marker,
    line: item.line,
    endLine: item.line + 1,
    checked: item.checked,
    links: item.links,
    children: []
  };
}

function assignEnds(node: MindNode, boundary: number): void {
  for (let index = 0; index < node.children.length; index++) {
    const child = node.children[index]!;
    const next = node.children[index + 1]?.line ?? boundary;
    assignEnds(child, next);
  }
  node.endLine = boundary;
}

function taskHtml(checked: boolean | undefined, html: string): string {
  if (checked === undefined) return html;
  return `<span class="mind-check${checked ? ' is-done' : ''}" aria-hidden="true"></span>${html}`;
}

function emphasize(escaped: string): string {
  return escaped
    .replace(/\*\*([^*]+)\*\*|__([^_]+)__/g, (_match, star?: string, under?: string) => `<strong>${star ?? under ?? ''}</strong>`)
    .replace(/(^|[\s(])\*([^*\n]+)\*(?!\*)/g, '$1<em>$2</em>')
    .replace(/(^|[\s(])_([^_\n]+)_(?!_)/g, '$1<em>$2</em>')
    .replace(/~~([^~\n]+)~~/g, '<del>$1</del>')
    .replace(/(^|[\s([{>])#([A-Za-z][A-Za-z0-9_/-]*)/g, '$1<span class="mind-tag">#$2</span>');
}

function plainText(raw: string): string {
  return raw
    .replace(/`([^`\n]+)`/g, '$1')
    .replace(/(?<!\$)\$(?!\$)([^$\n]+?)\$(?!\$)/g, '$1')
    .replace(/(!?)\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|([^\]]+))?\]\]/g, (_raw, _bang: string, target: string, alias?: string) => alias?.trim() || target.trim())
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\*\*|__|~~/g, '')
    .replace(/(^|[\s(])[*_]+|[ *_]+(?=$|[\s).,;:!?])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

function mathHtml(tex: string): string {
  try {
    return katex.renderToString(tex.trim(), { throwOnError: false });
  } catch {
    return `<code>${escapeHtml(tex)}</code>`;
  }
}

function safeUrl(href: string): string {
  const value = href.trim();
  if (/^(https?:|mailto:)/i.test(value)) return value;
  return '';
}

function foldSlug(text: string): string {
  const slug = text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug || 'node';
}

function splitLines(markdown: string): string[] {
  return markdown.split(/\r?\n/);
}

function lineCount(markdown: string): number {
  return splitLines(markdown).length;
}

function replaceContent(line: string, node: MindNode, raw: string): string {
  const html = /^(<h([1-6])\b[^>]*>).*?(<\/h\2>\s*)$/.exec(line);
  if (html) return `${html[1]}${escapeHtml(raw)}${html[3]}`;
  if (node.kind === 'heading' || /^(#{1,6})[ \t]+/.test(line)) {
    const match = /^(#{1,6}[ \t]+)/.exec(line);
    return `${match?.[1] ?? node.marker}${raw}`;
  }
  const match = /^(\s*(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\][ \t]+)?)/.exec(line);
  return `${match?.[1] ?? node.marker}${raw}`;
}

function insertionIndex(lines: string[], node: MindNode): number {
  let index = Math.max(0, Math.min(lines.length, node.line <= 0 ? lines.length : node.endLine - 1));
  const floor = node.line <= 0 ? 0 : node.line;
  while (index > floor && !(lines[index - 1] ?? '').trim()) index -= 1;
  return index;
}

function childMarker(parent: MindNode): string {
  if (parent.kind === 'list') return `${' '.repeat(parent.indent + 2)}- ${NEW_NODE}`;
  const lists = parent.children.filter((child) => child.kind === 'list');
  const headings = parent.children.filter((child) => child.kind === 'heading');
  if (parent.level >= 6 || (lists.length > 0 && headings.length === 0)) {
    const indent = lists[0]?.indent ?? 0;
    return `${' '.repeat(indent)}- ${NEW_NODE}`;
  }
  const level = parent.level <= 0 ? 1 : Math.min(6, parent.level + 1);
  return `${'#'.repeat(level)} ${NEW_NODE}`;
}

function siblingMarker(node: MindNode): string {
  if (node.kind === 'heading') return `${'#'.repeat(Math.min(6, Math.max(1, node.level)))} ${NEW_NODE}`;
  const bullet = /^\s*\*/.test(node.marker) ? '*' : /^\s*\+/.test(node.marker) ? '+' : /^\s*\d/.test(node.marker) ? '1.' : '-';
  return `${' '.repeat(node.indent)}${bullet} ${NEW_NODE}`;
}

function retargetBlock(block: string[], node: MindNode, parent: MindNode): string[] {
  if (node.kind === 'heading' && parent.kind === 'list') return headingsToLists(block, node, parent.indent + 2);
  if (node.kind === 'heading') {
    const nextLevel = Math.min(6, Math.max(1, (parent.level || 0) + 1));
    return mapStructural(block, (line) => shiftHeading(line, nextLevel - node.level));
  }
  const desired = parent.kind === 'list' ? parent.indent + 2 : 0;
  return mapStructural(block, (line) => shiftIndent(line, desired - node.indent));
}

function headingsToLists(block: string[], node: MindNode, baseIndent: number): string[] {
  return mapStructural(block, (line) => {
    const heading = /^(#{1,6})[ \t]+(.+)$/.exec(line);
    if (heading) {
      const depth = Math.max(0, (heading[1]?.length ?? node.level) - node.level);
      return `${' '.repeat(baseIndent + depth * 2)}- ${heading[2]?.trim() ?? ''}`;
    }
    const list = /^([ \t]*)([-*+]|\d+[.)])([ \t]+.*)$/.exec(line);
    if (list) return `${' '.repeat(baseIndent + 2 + (list[1]?.length ?? 0))}${list[2] ?? '-'}${list[3] ?? ''}`;
    if (!line.trim()) return line;
    return `${' '.repeat(baseIndent + 2)}${line.trimStart()}`;
  });
}

function shiftHeading(line: string, delta: number): string {
  const match = /^(#{1,6})([ \t]+.*)$/.exec(line);
  if (!match || delta === 0) return line;
  const level = Math.min(6, Math.max(1, (match[1]?.length ?? 1) + delta));
  return `${'#'.repeat(level)}${match[2] ?? ''}`;
}

function shiftIndent(line: string, delta: number): string {
  if (!line.trim() || delta === 0) return line;
  if (delta > 0) return `${' '.repeat(delta)}${line}`;
  let index = 0;
  while (index < -delta && line[index] === ' ') index += 1;
  return line.slice(index);
}

function mapStructural(block: string[], mapLine: (line: string) => string): string[] {
  let fence = false;
  return block.map((line) => {
    if (/^\s*(```|~~~)/.test(line)) {
      fence = !fence;
      return line;
    }
    if (fence) return line;
    return mapLine(line);
  });
}

/** Preserve outline IDs for editable headings while adding read-only content branches. */
export function contentMindTree(path: string, files: Record<string,string>, saved?: MapDocument): MindNode {
  const original=buildMindMap(files[path]??'', path.split('/').at(-1)??path);
  const outlines=new Map<string,MindNode>();
  const index=(n:MindNode)=>{outlines.set(n.kind+':'+n.line,n);n.children.forEach(index);};index(original);
  const doc=saved??buildContentMap(path,files);
  const adapt=(n:ContentNode):MindNode=>{
    const structural=!saved&&n.source.path===path?outlines.get(n.kind+':'+n.source.line):undefined;
    const inline=renderMindInline(n.label);
    return {...(structural??{id:n.id,text:n.label,raw:n.label,html:inline.html,kind:'list' as const,level:100,indent:0,marker:'',line:n.source.line,endLine:n.source.endLine,links:[]}),
      derived:!structural,source:n.source,detail:saved && saved.sources[n.source.path]?.digest !== contentDigest(files[n.source.path]??'') ? 'This source changed after the map was saved. Rebuild the map to restore precise section links.\n\n'+(n.source.path.endsWith('.database.json') ? sourceMarkdown({...n, body:undefined},files) : (files[n.source.path]??'The source is unavailable.')) : sourceMarkdown(n,files),children:n.children.map(adapt)};
  };
  const root=adapt(doc.root);root.id='root';root.kind='root';return root;
}
