import { Marked, type Token, type Tokens } from 'marked';
import { frontmatterTags, parseFrontmatter, splitFrontmatter, type FrontmatterValue } from './frontmatter';
import { basename, isImagePath, stem } from './paths';
import { isImageTarget, parseWikiInner, parseWikiLinks, resolveLinkTarget, type WikiLink } from './wikilinks';

export interface Heading {
  level: number;
  text: string;
  id: string;
  line: number;
}

export interface RenderLookup {
  url?: string;
  text?: string;
}

export interface RenderContext {
  files?: readonly string[];
  lookup?: (path: string) => RenderLookup | null;
  stack?: string[];
}

interface RendererThis {
  parser: { parseInline: (tokens: Token[]) => string };
}

const marked = new Marked({ gfm: true });
marked.use({
  renderer: {
    heading(this: RendererThis, token: Tokens.Heading) {
      const inner = this.parser.parseInline(token.tokens);
      const id = slugify(token.text);
      return `<h${token.depth} id="${id}">${inner}</h${token.depth}>\n`;
    },
    link(this: RendererThis, token: Tokens.Link) {
      const inner = this.parser.parseInline(token.tokens);
      const href = safeUrl(token.href);
      const title = token.title ? ` title="${escapeHtml(token.title)}"` : '';
      return `<a class="external-link" href="${escapeHtml(href)}"${title} target="_blank" rel="noopener noreferrer">${inner}</a>`;
    },
    image(token: Tokens.Image) {
      const href = safeUrl(token.href);
      return `<img src="${escapeHtml(href)}" alt="${escapeHtml(token.text)}">`;
    },
    html(token: { text: string }) {
      return escapeHtml(token.text);
    }
  }
});

const WIKI_PATTERN = /(!?)\[\[([^\[\]\n]+?)\]\]/g;
const CALLOUT_START = /^>\s*\[!([A-Za-z0-9-]+)\]([+-])?(?:[ \t]+(.*?))?[ \t]*$/;

export function renderMarkdown(source: string, ctx: RenderContext = {}): string {
  const { body } = splitFrontmatter(source);
  return renderBlocks(body, ctx, true);
}

export function extractHeadings(markdown: string): Heading[] {
  const body = splitFrontmatter(markdown).body;
  const lines = body.split(/\r?\n/);
  const ranges = fencedRanges(body);
  let offset = 0;
  const used = new Map<string, number>();
  const headings: Heading[] = [];
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index] ?? '';
    const hidden = ranges.some(([start, end]) => offset >= start && offset < end);
    const match = /^(#{1,6})[ \t]+(.+?)[ \t]*#*[ \t]*$/.exec(line);
    if (!hidden && match) {
      const text = plainInline(match[2] ?? '');
      let id = slugify(text);
      const seen = used.get(id) ?? 0;
      used.set(id, seen + 1);
      if (seen > 0) id = `${id}-${seen}`;
      headings.push({ level: (match[1] ?? '#').length, text, id, line: index + 1 });
    }
    offset += line.length + 1;
  }
  return headings;
}

export function extractTags(markdown: string, data?: Record<string, FrontmatterValue>): string[] {
  const parsed = data ?? parseFrontmatter(markdown).data;
  const body = splitFrontmatter(markdown).body;
  const masked = body.replace(/```[\s\S]*?```|~~~[\s\S]*?~~~|`[^`\n]*`/g, ' ');
  const tags = new Set<string>(frontmatterTags(parsed));
  for (const match of masked.matchAll(/(^|[\s([{>])#([A-Za-z][A-Za-z0-9_/-]*)/g)) {
    tags.add(match[2] ?? '');
  }
  return [...tags].filter(Boolean).sort((a, b) => a.localeCompare(b));
}

export function toggleTask(markdown: string, index: number): string {
  const ranges = fencedRanges(markdown);
  let seen = 0;
  return markdown.replace(/^((?:[ \t]*>[ \t]*)*)([ \t]*[-*+][ \t]+)\[([ xX])\]/gm, (full, _quotes: string, _pre: string, mark: string, offset: number) => {
    if (ranges.some(([start, end]) => offset >= start && offset < end)) return full;
    const current = seen++;
    if (current !== index) return full;
    const next = mark === ' ' ? 'x' : ' ';
    return full.replace(/\[[ xX]\]/, `[${next}]`);
  });
}

export function linkedPaths(markdown: string, files: readonly string[]): string[] {
  const paths = new Set<string>();
  for (const link of parseWikiLinks(markdown)) {
    if (!link.target) continue;
    const resolved = resolveLinkTarget(link.target, files);
    if (resolved) paths.add(resolved);
  }
  return [...paths];
}

export function slugify(text: string): string {
  const plain = plainInline(text)
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&[a-z]+;/g, ' ')
    .replace(/[^a-z0-9\s-]/g, ' ')
    .trim()
    .replace(/\s+/g, '-');
  return plain || 'section';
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

function renderBlocks(body: string, ctx: RenderContext, decorate: boolean): string {
  const blocks: string[] = [];
  const stash = (html: string) => {
    const token = `%%MOSAIC${blocks.length}%%`;
    blocks.push(html);
    return token;
  };
  const masked = maskCode(body);
  let text = transformCallouts(masked.text, (type, fold, title, inner) => {
    const restored = unmaskCode(inner, masked.blocks);
    const innerHtml = renderBlocks(restored, ctx, false);
    const titleHtml = inlineMarkdown(title);
    return stash(calloutHtml(type, fold, titleHtml, innerHtml));
  });
  text = text.replace(WIKI_PATTERN, (raw, bang: string, inner: string) => {
    const link = parseWikiInner(inner, Boolean(bang));
    if (!link) return raw;
    if (link.embed) return stash(embedHtml(link, ctx));
    return stash(anchorHtml(link, ctx));
  });
  text = unmaskCode(text, masked.blocks);
  let html = parseMd(text);
  html = html.replace(/<p>\s*(%%MOSAIC\d+%%)\s*<\/p>/g, '$1');
  html = html.replace(/%%MOSAIC(\d+)%%/g, (_raw, id: string) => blocks[Number(id)] ?? '');
  return decorate ? decorateTasks(html) : html;
}

function transformCallouts(source: string, make: (type: string, fold: 'open' | 'closed', title: string, inner: string) => string): string {
  const lines = source.split('\n');
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? '';
    const match = CALLOUT_START.exec(line);
    if (!match) {
      out.push(line);
      continue;
    }
    const inner: string[] = [];
    i += 1;
    while (i < lines.length && /^>/.test(lines[i] ?? '')) {
      inner.push((lines[i] ?? '').replace(/^>[ \t]?/, ''));
      i += 1;
    }
    i -= 1;
    out.push(make((match[1] ?? 'note').toLowerCase(), match[2] === '-' ? 'closed' : 'open', match[3] ?? '', inner.join('\n')));
  }
  return out.join('\n');
}

function calloutHtml(type: string, fold: 'open' | 'closed', titleHtml: string, innerHtml: string): string {
  const collapsed = fold === 'closed' ? ' is-collapsed' : '';
  const label = titleHtml.trim() || type;
  return `<div class="callout${collapsed}" data-callout="${escapeHtml(type)}"><div class="callout-title" role="button" tabindex="0" aria-expanded="${fold === 'open'}"><span class="callout-icon" aria-hidden="true"></span><span class="callout-title-inner">${label}</span></div><div class="callout-content">${innerHtml}</div></div>`;
}

function anchorHtml(link: Omit<WikiLink, 'index' | 'length'>, ctx: RenderContext): string {
  const files = ctx.files ?? [];
  const resolved = link.target ? resolveLinkTarget(link.target, files) : null;
  const label = link.display || link.target || link.heading || 'Untitled';
  const unresolved = Boolean(link.target) && !resolved;
  const attrs = [
    `class="internal-link${unresolved ? ' is-unresolved' : ''}"`,
    `data-href="${escapeHtml(link.target)}"`,
    resolved ? `data-path="${escapeHtml(resolved)}"` : '',
    link.heading ? `data-heading="${escapeHtml(link.heading)}"` : '',
    'href="#"'
  ].filter(Boolean);
  return `<a ${attrs.join(' ')}>${escapeHtml(label)}</a>`;
}

function embedHtml(link: Omit<WikiLink, 'index' | 'length'>, ctx: RenderContext): string {
  const files = ctx.files ?? [];
  const resolved = link.target ? resolveLinkTarget(link.target, files) : null;
  const width = link.width ? ` style="width:${link.width}px${link.height ? `;height:${link.height}px` : ''}"` : '';
  if (!resolved) {
    return missingMedia(link.target || 'embed');
  }
  if (isImagePath(resolved) || isImageTarget(link.target)) {
    const url = ctx.lookup?.(resolved)?.url;
    if (!url) return missingMedia(basename(resolved), resolved);
    return `<span class="image-embed"><img src="${escapeHtml(url)}" alt="${escapeHtml(basename(resolved))}"${width}></span>`;
  }
  const stack = ctx.stack ?? [];
  if (stack.includes(resolved) || stack.length > 3) {
    return `<div class="markdown-embed is-cycle" data-path="${escapeHtml(resolved)}">Already shown</div>`;
  }
  const note = ctx.lookup?.(resolved)?.text;
  if (note == null) return missingMedia(stem(resolved), resolved);
  let body = splitFrontmatter(note).body;
  if (link.heading) body = sliceHeading(body, link.heading);
  const html = renderBlocks(body, { ...ctx, stack: [...stack, resolved] }, false);
  const title = anchorHtml({ ...link, embed: false, display: link.display || stem(resolved) }, ctx);
  return `<div class="markdown-embed" data-path="${escapeHtml(resolved)}"><div class="markdown-embed-title">${title}</div><div class="markdown-embed-content">${html}</div></div>`;
}

function missingMedia(name: string, path?: string): string {
  const attr = path ? ` data-path="${escapeHtml(path)}"` : ` data-target="${escapeHtml(name)}"`;
  return `<span class="image-embed is-missing"${attr}><span class="media-missing"><span>${escapeHtml(basename(name))}</span><small>Not in this vault</small></span></span>`;
}

function sliceHeading(body: string, heading: string): string {
  const wanted = slugify(heading);
  const lines = body.split(/\r?\n/);
  let start = -1;
  let level = 6;
  for (let i = 0; i < lines.length; i++) {
    const match = /^(#{1,6})[ \t]+(.+?)\s*$/.exec(lines[i] ?? '');
    if (!match) continue;
    if (slugify(match[2] ?? '') === wanted) {
      start = i + 1;
      level = (match[1] ?? '#').length;
      break;
    }
  }
  if (start < 0) return body;
  let end = lines.length;
  for (let i = start; i < lines.length; i++) {
    const match = /^(#{1,6})[ \t]+/.exec(lines[i] ?? '');
    if (match && (match[1] ?? '').length <= level) {
      end = i;
      break;
    }
  }
  return lines.slice(start, end).join('\n');
}

function decorateTasks(html: string): string {
  let index = 0;
  return html.replace(/<input\b[^>]*>/gi, (tag) => {
    if (!/\btype="checkbox"/i.test(tag)) return tag;
    const checked = /\schecked(?:=|\s|>|"|$)/i.test(tag);
    const task = index++;
    return `<input type="checkbox" class="task-box" data-task="${task}"${checked ? ' checked' : ''}>`;
  });
}

function inlineMarkdown(source: string): string {
  if (!source.trim()) return '';
  const html = parseMd(source);
  return html.replace(/^<p>/, '').replace(/<\/p>\n?$/, '');
}

function parseMd(source: string): string {
  return marked.parse(source, { async: false }) as string;
}

function maskCode(markdown: string): { text: string; blocks: string[] } {
  const blocks: string[] = [];
  const text = markdown.replace(/```[\s\S]*?```|~~~[\s\S]*?~~~|`[^`\n]*`/g, (raw) => {
    const token = `%%CODE${blocks.length}%%`;
    blocks.push(raw);
    return token;
  });
  return { text, blocks };
}

function unmaskCode(text: string, blocks: string[]): string {
  return text.replace(/%%CODE(\d+)%%/g, (_raw, id: string) => blocks[Number(id)] ?? '');
}

function fencedRanges(markdown: string): Array<[number, number]> {
  const ranges: Array<[number, number]> = [];
  for (const match of markdown.matchAll(/```[\s\S]*?```|~~~[\s\S]*?~~~/g)) {
    const index = match.index ?? 0;
    ranges.push([index, index + match[0].length]);
  }
  return ranges;
}

function plainInline(text: string): string {
  return text
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/(!?)\[\[([^\]]+)\]\]/g, (_raw, _bang: string, inner: string) => {
      const pipe = inner.lastIndexOf('|');
      if (pipe >= 0) return inner.slice(pipe + 1).trim();
      return inner.replace(/#.*$/, '').trim();
    })
    .replace(/[*_~`]/g, '')
    .trim();
}

function safeUrl(href: string): string {
  const value = href.trim();
  if (/^(https?:|mailto:)/i.test(value)) return value;
  if (value.startsWith('#') || value.startsWith('/')) return value;
  return '#';
}
