import { isComponentInstancePath } from './component-library';
import { wikiTablePipes } from './wiki-tables';
import { resolveVaultLink } from './note-navigation';
import { isDatabasePath } from './database';
import { sanitizeRichHtml, safeEditorUrl, pageHeading } from './rich-html';
import { inlineCalculator } from './inline-fields';
import { formatFormula } from './formula';
import hljs from 'highlight.js/lib/core';
import bash from 'highlight.js/lib/languages/bash';
import css from 'highlight.js/lib/languages/css';
import javascript from 'highlight.js/lib/languages/javascript';
import json from 'highlight.js/lib/languages/json';
import markdownLang from 'highlight.js/lib/languages/markdown';
import python from 'highlight.js/lib/languages/python';
import sql from 'highlight.js/lib/languages/sql';
import typescript from 'highlight.js/lib/languages/typescript';
import xml from 'highlight.js/lib/languages/xml';
import yaml from 'highlight.js/lib/languages/yaml';
import katex from 'katex';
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
  footnotes?: Array<{ id: string; body: string }>;
  richDepth?: number;
  contents?: Heading[];
  fieldSource?: string;
  sourcePath?: string;
  vaultName?: string;
  origin?: string;
}

hljs.registerLanguage('javascript', javascript);
hljs.registerLanguage('typescript', typescript);
hljs.registerLanguage('python', python);
hljs.registerLanguage('css', css);
hljs.registerLanguage('xml', xml);
hljs.registerLanguage('json', json);
hljs.registerLanguage('bash', bash);
hljs.registerLanguage('yaml', yaml);
hljs.registerLanguage('markdown', markdownLang);
hljs.registerLanguage('sql', sql);
const LANG_ALIAS: Record<string, string> = { js: 'javascript', jsx: 'javascript', ts: 'typescript', tsx: 'typescript', py: 'python', sh: 'bash', shell: 'bash', yml: 'yaml', md: 'markdown', html: 'xml', svg: 'xml' };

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
      if (token.href.startsWith('#')) return `<a class="heading-link" href="${escapeHtml(token.href)}">${inner}</a>`;
      const href = safeUrl(token.href);
      const title = token.title ? ` title="${escapeHtml(token.title)}"` : '';
      return `<a class="external-link" data-note-href="${escapeHtml(token.href)}" href="${escapeHtml(href)}"${title}${href === '#' ? '' : ' target="_blank" rel="noopener noreferrer"'}>${inner}</a>`;
    },
    image(token: Tokens.Image) {
      const href = safeUrl(token.href);
      return `<img src="${escapeHtml(href)}" alt="${escapeHtml(token.text)}">`;
    },
    html(token: { text: string }) {
      return escapeHtml(token.text);
    },
    code(token: Tokens.Code) {
      const lang = (token.lang || '').trim().toLowerCase();
      if (lang === 'mermaid') return `<div class="mermaid-block"><pre class="mermaid-src">${escapeHtml(token.text)}</pre></div>\n`;
      const highlighted = highlightSource(token.text, lang);
      const cls = lang ? ` class="hljs language-${escapeHtml(lang)}"` : ' class="hljs"';
      return `<pre class="code-block"><code${cls}>${highlighted}</code></pre>\n`;
    }
  }
});

const WIKI_PATTERN = /(!?)\[\[([^\[\]\n]+?)\]\]/g;
const CALLOUT_START = /^>\s*\[!([A-Za-z0-9-]+)\]([+-])?(?:[ \t]+(.*?))?[ \t]*$/;

export function renderMarkdown(source: string, ctx: RenderContext = {}): string {
  const { body: originalBody } = splitFrontmatter(source);
  const headings = originalBody.includes('<!--mindspace:toc-->') ? ctx.contents ?? extractHeadings(originalBody) : [];
  const body = originalBody.replaceAll('<!--mindspace:toc-->', headings.map(h => `${'  '.repeat(Math.max(0, h.level - 1))}- [${h.text}](#${h.id})`).join('\n'));
  const masked = maskCode(body);
  const calculator = inlineCalculator(ctx.fieldSource ?? source);
  const expressions: string[] = [];
  const protectedExpressions = masked.text.replace(/\{\{=([\s\S]*?)\}\}/g, (_raw, expression: string) => {
    expressions.push(unmaskCode(expression, masked.blocks));
    return `\u0000F${expressions.length - 1}\u0000`;
  });
  const plain = omitComments(protectedExpressions).replace(/\u0000F(\d+)\u0000/g, (_raw, id: string) => {
    const expression = expressions[Number(id)] ?? '';
    try { return `<span data-ms-calculation="true" title="${escapeHtml(expression.trim())}">${escapeHtml(formatFormula(calculator.evaluate(expression.trim())))}</span>`; }
    catch (e) { return `<span data-ms-calculation="true" class="formula-error" title="${escapeHtml(expression.trim())}">⚠ ${escapeHtml((e as Error).message)}</span>`; }
  });
  const notes = extractFootnotes(plain);
  const restored = unmaskCode(notes.text, masked.blocks);
  let html = renderBlocks(restored, { ...ctx, contents: ctx.contents ?? extractHeadings(originalBody), footnotes: notes.notes }, true);
  if (notes.notes.length) html += footnoteSection(notes.notes);
  return rewriteVaultLinks(html, ctx);
}

function vaultLinkHref(path: string | undefined, heading: string | undefined, ctx: RenderContext): string {
  if(!path || !ctx.vaultName) return '#';
  if(path === '/') return `/v/${encodeURIComponent(ctx.vaultName)}`;
  return `/v/${encodeURIComponent(ctx.vaultName)}/${path.split('/').map(encodeURIComponent).join('/')}${heading ? '?heading=' + encodeURIComponent(heading) : ''}`;
}

function rewriteVaultLinks(html: string, ctx: RenderContext): string {
  return html.replace(/<a\b([^>]*?)\shref="([^"]*)"([^>]*)>([\s\S]*?)<\/a>/gi, (raw, before: string, href: string, after: string, label: string) => {
    if (/class="[^"]*internal-link/.test(before + after)) return raw;
    const original = /data-note-href="([^"]*)"/.exec(before + after)?.[1] ?? href;
    const value = original.replace(/&amp;/g,'&').replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/&lt;/g,'<').replace(/&gt;/g,'>');
    const link = resolveVaultLink(value, {files:ctx.files ?? [], sourcePath:ctx.sourcePath, vaultName:ctx.vaultName, origin:ctx.origin ?? (typeof location !== 'undefined' ? location.origin : undefined)});
    if (!link) {
      if(href === '#' && !value.startsWith('#')) return `<a class="internal-link is-unresolved" data-link-error="Invalid or unavailable link" href="#">${label}</a>`;
      return raw;
    }
    const attrs = [`class="internal-link${!link.path ? ' is-unresolved' : ''}"`, `data-href="${escapeHtml(link.target)}"`, link.path ? `data-path="${escapeHtml(link.path)}"` : '', link.heading ? `data-heading="${escapeHtml(link.heading)}"` : '', link.invalid ? 'data-link-error="Invalid vault link"' : '', `href="${escapeHtml(vaultLinkHref(link.path, link.heading, ctx))}"`].filter(Boolean);
    return `<a ${attrs.join(' ')}>${label}</a>`;
  });
}

export function countNote(markdown: string): { words: number; characters: number } {
  const body = splitFrontmatter(markdown).body.replace(/%%[\s\S]*?%%/g, '');
  const words = body.trim() ? body.trim().split(/\s+/).filter(Boolean).length : 0;
  return { words, characters: body.length };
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
    const match = pageHeading(line);
    if (!hidden && match) {
      const text = plainInline(match.raw);
      let id = slugify(text);
      const seen = used.get(id) ?? 0;
      used.set(id, seen + 1);
      if (seen > 0) id = `${id}-${seen}`;
      headings.push({ level: match.level, text, id, line: index + 1 });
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
  for (const match of markdown.matchAll(/(?:src|data-vault-media)="([^"]+)"|!\[[^\]]*\]\((?:<([^>]+)>|([^\s)]+))/g)) {
    const path = match[1] ?? match[2] ?? match[3];
    const resolved = resolveLinkTarget(path, files); if (resolved) paths.add(resolved);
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
    const token = `%%MINDSPACE${blocks.length}%%`;
    blocks.push(html);
    return token;
  };
  let prepared = wikiTablePipes(body, false);
  // Protect complete rich fragments before wikilink replacement can touch HTML attributes.
  if (typeof document !== 'undefined') {
    for (const token of marked.lexer(body)) {
      if (token.type === 'html' && /^<(?:p|h[1-6]|div|details|figure|table|ul|ol|blockquote)\b/i.test(token.raw)) prepared = prepared.replace(token.raw, stash(renderRichFragment(token.raw, ctx)));
    }
    prepared = prepared.replace(/<(u|sub|sup|span|mark)\b[^>]*>[\s\S]*?<\/\1>/gi, raw => stash(renderRichFragment(raw, ctx)));
  }
  const masked = maskCode(prepared);
  let text = transformCallouts(masked.text, (type, fold, title, inner) => {
    const restored = unmaskCode(inner, masked.blocks);
    const innerHtml = renderBlocks(restored, ctx, false);
    const titleHtml = inlineMarkdown(title);
    return stash(calloutHtml(type, fold, titleHtml, innerHtml));
  });
  text = text.replace(/\$\$([\s\S]+?)\$\$/g, (_raw, tex: string) => stash(mathHtml(tex, true)));
  text = text.replace(/(?<!\$)\$(?!\$)((?:\\.|[^\s$])(?:(?:\\.|[^$\n])*?(?:\\.|[^\s$]))?)\$/g, (_raw, tex: string) => stash(mathHtml(tex, false)));
  text = text.replace(/==([^=\n]+?)==/g, (_raw, inner: string) => stash(`<mark>${escapeHtml(inner)}</mark>`));
  text = replaceFootnotes(text, ctx, stash);
  text = text.replace(/(?:[ \t]+|^)\^([A-Za-z0-9-]+)(?=\n|$)/gm, (_raw, id: string) => stash(`<span class="block-anchor" id="block-${escapeHtml(id)}">^${escapeHtml(id)}</span>`));
  text = text.replace(WIKI_PATTERN, (raw, bang: string, inner: string) => {
    const link = parseWikiInner(inner, Boolean(bang));
    if (!link) return raw;
    if (link.embed) return stash(embedHtml(link, ctx));
    return stash(anchorHtml(link, ctx));
  });
  text = unmaskCode(text, masked.blocks);
  let html = parseMd(text);
  html = html.replace(/<p>\s*(%%MINDSPACE\d+%%)\s*<\/p>/g, '$1');
  html = html.replace(/%%MINDSPACE(\d+)%%/g, (_raw, id: string) => blocks[Number(id)] ?? '');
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
  const resolved = link.target ? resolveVaultLink(link.target, {files, sourcePath:ctx.sourcePath})?.path ?? resolveLinkTarget(link.target, files) : null;
  const label = link.display || link.target || link.heading || 'Untitled';
  const unresolved = Boolean(link.target) && !resolved;
  const attrs = [
    `class="internal-link${unresolved ? ' is-unresolved' : ''}"`,
    `data-href="${escapeHtml(link.target)}"`,
    resolved ? `data-path="${escapeHtml(resolved)}"` : '',
    link.heading || link.block ? `data-heading="${escapeHtml(link.block ? '^' + link.block : link.heading!)}"` : '',
    `href="${escapeHtml(vaultLinkHref(resolved ?? undefined, link.block ? '^' + link.block : link.heading, ctx))}"`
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
  if (isComponentInstancePath(resolved)) return `<div class="component-embed" data-ms-component="${escapeHtml(resolved)}">${anchorHtml({ ...link, embed: false, display: link.display || stem(resolved) }, ctx)}</div>`;
  if (isDatabasePath(resolved)) return `<div class="database-embed" data-ms-database="${escapeHtml(resolved)}" data-ms-database-view="${escapeHtml(link.heading?.startsWith('view:') ? link.heading.slice(5) : '')}">${anchorHtml({ ...link, embed: false, display: link.display || stem(resolved) }, ctx)}</div>`;
  const embeddedSource = ctx.lookup?.(resolved)?.text;
  if (embeddedSource != null) {
    const appId = parseFrontmatter(embeddedSource).data['mindspace-app'];
    if (typeof appId === 'string' && appId.trim()) {
      return `<div class="app-page-embed" data-app-page="${escapeHtml(appId.trim())}"><span class="app-page-embed-title">${escapeHtml(link.display || stem(resolved))}</span>${anchorHtml({ ...link, embed: false, display: 'Open' }, ctx)}</div>`;
    }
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
  if (link.block) body = sliceBlock(body, link.block);
  const html = renderBlocks(body, { ...ctx, stack: [...stack, resolved] }, false);
  const title = anchorHtml({ ...link, embed: false, display: link.display || stem(resolved) }, ctx);
  return `<div class="markdown-embed" data-path="${escapeHtml(resolved)}"><div class="markdown-embed-title">${title}</div><div class="markdown-embed-content">${html}</div></div>`;
}

function missingMedia(name: string, path?: string): string {
  const attr = path ? ` data-path="${escapeHtml(path)}"` : ` data-target="${escapeHtml(name)}"`;
  return `<span class="image-embed is-missing"${attr}><span class="media-missing"><span>${escapeHtml(basename(name))}</span><small>Not in this vault</small></span></span>`;
}

function sliceHeading(body: string, heading: string): string {
  const wanted = slugify(heading), lines = body.split(/\r?\n/); let start = -1, level = 6;
  for (let i = 0; i < lines.length; i++) { const match = pageHeading(lines[i]); if (match && slugify(match.raw) === wanted) { start = i + 1; level = match.level; break; } }
  if (start < 0) return body;
  let end = lines.length;
  for (let i = start; i < lines.length; i++) { const match = pageHeading(lines[i]); if (match && match.level <= level) { end = i; break; } }
  return lines.slice(start, end).join('\n');
}
function sliceBlock(body: string, id: string): string {
  const lines = body.split(/\r?\n/), suffix = `^${id}`;
  const at = lines.findIndex(line => line.trimEnd().endsWith(suffix));
  if (at < 0) return `Block ${id} was not found.`;
  let start = at; while (start > 0 && lines[start - 1].trim()) start--;
  return lines.slice(start, at + 1).join('\n').replace(suffix, '');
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
    const token = `\u0000C${blocks.length}\u0000`;
    blocks.push(raw);
    return token;
  });
  return { text, blocks };
}

function unmaskCode(text: string, blocks: string[]): string {
  return text.replace(/\u0000C(\d+)\u0000/g, (_raw, id: string) => blocks[Number(id)] ?? '');
}

function omitComments(text: string): string {
  return text.replace(/%%[\s\S]*?%%/g, '');
}

function extractFootnotes(source: string): { text: string; notes: Array<{ id: string; body: string }> } {
  const notes: Array<{ id: string; body: string }> = [];
  const lines = source.split('\n');
  const kept: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const match = /^\[\^([^\]]+)\]:[ \t]*(.*)$/.exec(lines[i] ?? '');
    if (!match) {
      kept.push(lines[i] ?? '');
      continue;
    }
    const body = [match[2] ?? ''];
    while (i + 1 < lines.length && /^[ \t]+\S/.test(lines[i + 1] ?? '')) {
      i += 1;
      body.push((lines[i] ?? '').trim());
    }
    notes.push({ id: match[1] ?? '', body: body.join(' ') });
  }
  return { text: kept.join('\n'), notes };
}

function replaceFootnotes(text: string, ctx: RenderContext, stash: (html: string) => string): string {
  const notes = ctx.footnotes ?? [];
  if (!notes.length) return text;
  return text.replace(/\[\^([^\]]+)\](?!:)/g, (raw, id: string) => {
    const index = notes.findIndex((note) => note.id === id);
    if (index < 0) return raw;
    return stash(`<sup class="footnote-ref" id="fnref-${escapeHtml(id)}"><a href="#fn-${escapeHtml(id)}">${index + 1}</a></sup>`);
  });
}

function footnoteSection(notes: Array<{ id: string; body: string }>): string {
  const items = notes.map((note, index) => `<li id="fn-${escapeHtml(note.id)}" value="${index + 1}">${inlineMarkdown(note.body)} <a class="footnote-back" href="#fnref-${escapeHtml(note.id)}">↩</a></li>`).join('');
  return `<section class="footnotes"><ol>${items}</ol></section>`;
}

function mathHtml(tex: string, display: boolean): string {
  try {
    return katex.renderToString(tex.trim(), { displayMode: display, throwOnError: false });
  } catch {
    return `<code>${escapeHtml(tex)}</code>`;
  }
}

function highlightSource(code: string, lang: string): string {
  const name = LANG_ALIAS[lang] ?? lang;
  if (name && hljs.getLanguage(name)) return hljs.highlight(code, { language: name }).value;
  return escapeHtml(code);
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
  if (/^(https?:|mailto:|tel:)/i.test(value)) return value;
  if (value.startsWith('#') || value.startsWith('/')) return value;
  return '#';
}

function renderRichFragment(source: string, ctx: RenderContext): string {
  if ((ctx.richDepth ?? 0) > 12) return escapeHtml(source);
  const template = document.createElement('template'); template.innerHTML = sanitizeRichHtml(source);
  for (const heading of template.content.querySelectorAll<HTMLElement>('h1,h2,h3,h4,h5,h6')) heading.id = slugify(heading.textContent ?? '');
  for (const element of template.content.querySelectorAll<HTMLElement>('[data-ms-inline], [data-ms-block]')) {
    const raw = element.getAttribute('data-ms-inline') ?? element.getAttribute('data-ms-block') ?? '';
    element.innerHTML = renderMarkdown(raw, { ...ctx, richDepth: (ctx.richDepth ?? 0) + 1 });
  }
  for (const image of template.content.querySelectorAll<HTMLImageElement>('img')) {
    const path = image.getAttribute('src') ?? '';
    const resolved = resolveLinkTarget(path, ctx.files ?? []);
    const url = resolved ? ctx.lookup?.(resolved)?.url : safeEditorUrl(path) ? path : '';
    if (url) image.src = url; else image.removeAttribute('src');
  }
  for (const media of template.content.querySelectorAll<HTMLElement>('[data-vault-media]')) {
    const path = media.getAttribute('data-vault-media') ?? '';
    const resolved = resolveLinkTarget(path, ctx.files ?? []);
    const url = resolved ? ctx.lookup?.(resolved)?.url : /^https?:/i.test(path) && safeEditorUrl(path) ? path : null;
    media.replaceChildren();
    if (url) {
      const kind = media.getAttribute('data-media-kind');
      if (kind === 'audio' || kind === 'video') { const player = document.createElement(kind); player.src = url; player.controls = true; player.style.maxWidth = '100%'; media.append(player); }
      if (kind === 'pdf' && url.startsWith('blob:')) { const frame = document.createElement('iframe'); frame.src = url; frame.title = basename(path); frame.setAttribute('sandbox', ''); frame.style.width = '100%'; frame.style.height = '400px'; media.append(frame); }
      const link = document.createElement('a'); link.href = url; link.textContent = basename(path); link.target = '_blank'; link.rel = 'noopener noreferrer'; media.append(link);
    } else media.textContent = `Attachment unavailable: ${basename(path)}`;
  }
  return template.innerHTML;
}
