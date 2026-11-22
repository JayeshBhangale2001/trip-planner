import { Lexer, type Token, type Tokens } from 'marked';
import {
  parseDocument,
  serializeDocument,
  type ConnectedDocument,
  type DocumentBlock,
  type RichNode,
} from './connected-document';
import { splitFrontmatter, parseFrontmatter } from './frontmatter';
import { safeVaultPath } from './database';
import { stem, isImagePath } from './paths';
import { parseWikiLinks } from './wikilinks';
import { resolveVaultLink } from './note-navigation';
import { wikiTablePipes } from './wiki-tables';
export interface PromotionWarning {
  block: string;
  reason: string;
  source: string;
}
export interface PromotionComparison {
  block: string;
  type: string;
  diagram?: string;
  source: string;
}
export interface MarkdownPromotion {
  document: ConnectedDocument;
  report: {
    sourcePath: string;
    characters: number;
    blocks: number;
    warnings: PromotionWarning[];
    comparisons: PromotionComparison[];
    originalPreserved: true;
  };
}
function excalidrawScene(source: string): { type: string; elements: unknown[] } | null {
  try {
    const parsed = JSON.parse(source) as { type?: unknown; elements?: unknown };
    return parsed?.type === 'excalidraw' && Array.isArray(parsed.elements)
      ? { type: 'excalidraw', elements: parsed.elements }
      : null;
  } catch {
    return null;
  }
}
/** Explicit, loss-aware conversion. Unknown constructs remain source blocks, never evaluated HTML. */
export function promoteMarkdown(
  source: string,
  path: string,
  id: string,
  files: string[] = [],
  revision?: number,
): MarkdownPromotion {
  if (source.length > 200_000) throw Error('Markdown promotion is limited to 200,000 characters.');
  if (
    !safeVaultPath(path) ||
    !/\.md$/i.test(path) ||
    !id ||
    id.length > 120 ||
    ['__proto__', 'constructor', 'prototype'].includes(id)
  )
    throw Error('Invalid promotion source or identity.');
  if (files.length > 100_000) throw Error('Vault listing exceeds promotion limit.');
  const front = parseFrontmatter(source),
    warnings: PromotionWarning[] = [],
    d: ConnectedDocument = {
      version: 1,
      kind: 'mindspace-document',
      id,
      title: stem(path),
      properties: Object.fromEntries(
        Object.entries(front.data).filter(
          ([key]) => !['__proto__', 'prototype', 'constructor'].includes(key) && key.length <= 200,
        ),
      ),
      blocks: [],
      bindings: {},
      actions: [],
      components: [],
      provenance: {
        format: 'markdown',
        path,
        source,
        ...(revision !== undefined ? { revision } : {}),
      },
    };
  let sequence = 0,
    nodes = 0;
  const next = () => id + '-' + ++sequence,
    warn = (block: string, reason: string, raw: string) =>
      warnings.push({ block, reason, source: raw });
  const yaml = splitFrontmatter(source).yaml;
  if (yaml !== null)
    warn(
      id,
      'Supported frontmatter scalar/list fields become page properties; the original YAML is retained in recovery source.',
      yaml,
    );
  const decode = (text: string) =>
    text.replace(/&(?:amp|lt|gt|quot|apos|#\d+|#x[\da-f]+);/gi, (s) => {
      const names: Record<string, string> = {
        '&amp;': '&',
        '&lt;': '<',
        '&gt;': '>',
        '&quot;': '"',
        '&apos;': "'",
      };
      if (names[s.toLowerCase()]) return names[s.toLowerCase()]!;
      const value = s.toLowerCase().startsWith('&#x')
        ? parseInt(s.slice(3, -1), 16)
        : parseInt(s.slice(2, -1), 10);
      return Number.isFinite(value) && value > 0 && value <= 0x10ffff
        ? String.fromCodePoint(value)
        : s;
    });
  const url = (raw: string, block: string): string | null => {
    if (/^https?:\/\//i.test(raw) || /^mailto:[^\s]+$/i.test(raw)) return raw;
    if (raw.startsWith('#')) return '/' + path + raw;
    const resolved = resolveVaultLink(raw, { sourcePath: path, files });
    if (resolved && !resolved.invalid)
      return (
        '/' + (resolved.path ?? resolved.target) + (resolved.heading ? '#' + resolved.heading : '')
      );
    warn(block, 'Unresolved or unsafe link retained as text: ' + raw, raw);
    return null;
  };
  const text = (value: string, marks: RichNode['marks'] = []): RichNode => ({
    type: 'text',
    text: decode(value),
    ...(marks.length ? { marks } : {}),
  });
  const plain = (value: string, block: string, marks: RichNode['marks'] = []): RichNode[] => {
    const out: RichNode[] = [],
      links = parseWikiLinks(value);
    let cursor = 0;
    for (const link of links) {
      if (link.index > cursor) out.push(text(value.slice(cursor, link.index), marks));
      const raw = value.slice(link.index, link.index + link.length),
        target =
          link.target +
          (link.heading ? '#' + link.heading : '') +
          (link.block ? (link.heading ? '' : '#') + '^' + link.block : ''),
        href = url(target || '#' + (link.heading ?? ''), block),
        label = link.display || link.target || link.heading || raw;
      if (link.embed)
        warn(block, 'Inline embed retained as a link; original Markdown is recoverable.', raw);
      out.push(text(label, href ? [...marks, { type: 'link', attrs: { href } }] : marks));
      cursor = link.index + link.length;
    }
    if (cursor < value.length) out.push(text(value.slice(cursor), marks));
    return out.filter((n) => n.text !== undefined && n.text !== '');
  };
  function inline(
    tokens: Token[],
    block: string,
    marks: RichNode['marks'] = [],
    depth = 0,
  ): RichNode[] {
    if (depth > 20) throw Error('Inline promotion nesting exceeds 20.');
    const out: RichNode[] = [];
    for (const t of tokens) {
      if (++nodes > 10_000) throw Error('Promotion exceeds 10,000 rich nodes.');
      switch (t.type) {
        case 'text':
        case 'escape':
          out.push(...plain((t as Tokens.Text).text ?? t.raw, block, marks));
          break;
        case 'strong':
        case 'em':
        case 'del':
          out.push(
            ...inline(
              (t as Tokens.Strong).tokens,
              block,
              [
                ...marks,
                { type: t.type === 'strong' ? 'bold' : t.type === 'em' ? 'italic' : 'strike' },
              ],
              depth + 1,
            ),
          );
          break;
        case 'codespan':
          out.push({
            type: 'text',
            text: (t as Tokens.Codespan).text,
            marks: [...marks, { type: 'code' }],
          });
          break;
        case 'br':
          out.push({ type: 'hardBreak' });
          break;
        case 'link': {
          const link = t as Tokens.Link,
            href = url(link.href, block);
          out.push(
            ...inline(
              link.tokens,
              block,
              href ? [...marks, { type: 'link', attrs: { href } }] : marks,
              depth + 1,
            ),
          );
          break;
        }
        case 'image': {
          const image = t as Tokens.Image,
            href = url(image.href, block);
          out.push(
            text(
              image.text || image.href,
              href ? [...marks, { type: 'link', attrs: { href } }] : marks,
            ),
          );
          warn(block, 'Image mixed with text retained as an attachment link.', t.raw);
          break;
        }
        default:
          out.push(text(t.raw, marks));
          warn(block, 'Inline ' + t.type + ' retained as literal source.', t.raw);
      }
    }
    return out;
  }
  const rich = (content: RichNode[]): RichNode => ({ type: 'doc', content });
  const paragraph = (tokens: Token[], block: string): RichNode => ({
    type: 'paragraph',
    content: inline(tokens, block),
  });
  const fallback = (raw: string, reason: string): DocumentBlock => {
    const block = next();
    warn(block, reason, raw);
    return {
      id: block,
      type: 'paragraph',
      text: raw,
      rich: rich([
        {
          type: 'codeBlock',
          attrs: { language: 'markdown' },
          content: raw ? [{ type: 'text', text: raw }] : [],
        },
      ]),
    };
  };
  function convert(tokens: Token[], depth = 0): DocumentBlock[] {
    if (depth > 15) throw Error('Block promotion nesting exceeds 15.');
    const out: DocumentBlock[] = [];
    for (const token of tokens) {
      if (++nodes > 10_000) throw Error('Promotion is too complex.');
      const block = next();
      switch (token.type) {
        case 'space':
          break;
        case 'heading': {
          const t = token as Tokens.Heading;
          out.push({
            id: block,
            type: 'heading',
            level: t.depth,
            text: t.text,
            rich: rich([paragraph(t.tokens, block)]),
          });
          break;
        }
        case 'paragraph':
        case 'text': {
          const t = token as Tokens.Paragraph,
            parts = t.tokens ?? Lexer.lexInline(t.text ?? token.raw);
          const raw = (t.text ?? token.raw).trim(),
            wiki = parseWikiLinks(raw),
            embed =
              wiki.length === 1 &&
              wiki[0]!.embed &&
              wiki[0]!.index === 0 &&
              wiki[0]!.length === raw.length
                ? wiki[0]
                : undefined;
          if (embed && isImagePath(embed.target)) {
            const href = url(embed.target, block);
            if (href) {
              out.push({
                id: block,
                type: 'image',
                text: embed.display || stem(embed.target),
                url: href.startsWith('/') ? href.slice(1) : href,
              });
              if (embed.width || embed.height)
                warn(
                  block,
                  'Image dimensions remain in original source; native images fit the page.',
                  raw,
                );
              break;
            }
          }

          if (parts.length === 1 && parts[0]!.type === 'image') {
            const img = parts[0] as Tokens.Image,
              href = url(img.href, block);
            if (href)
              out.push({
                id: block,
                type: 'image',
                text: img.text,
                url: href.startsWith('/') ? href.slice(1) : href,
              });
            else out.push(fallback(token.raw, 'Image retained as source.'));
          } else
            out.push({
              id: block,
              type: 'paragraph',
              text: t.text ?? token.raw,
              rich: rich([paragraph(parts, block)]),
            });
          break;
        }
        case 'hr':
          out.push({ id: block, type: 'divider' });
          break;
        case 'code': {
          const t = token as Tokens.Code;
          const lang = (t.lang ?? '').split(/\s/)[0]?.toLowerCase() ?? '';
          if (lang === 'mermaid' || lang === 'excalidraw') {
            const diagramSource = t.text ?? '';
            if (diagramSource.length > 100_000) {
              out.push(
                fallback(
                  token.raw,
                  'Diagram source exceeds 100,000 characters and stays recoverable.',
                ),
              );
              break;
            }
            const scene = lang === 'excalidraw' ? excalidrawScene(diagramSource) : null;
            out.push({
              id: block,
              type: 'diagram',
              diagram: lang,
              text: diagramSource,
            });
            warn(
              block,
              lang === 'mermaid'
                ? 'Mermaid diagram promoted to a native block. The original fence remains in the recovery copy.'
                : scene
                  ? 'Excalidraw diagram promoted to a native block. The original fence remains in the recovery copy.'
                  : 'Excalidraw source is not a valid scene. It stays editable and is not rendered.',
              token.raw,
            );
            break;
          }
          out.push({
            id: block,
            type: 'paragraph',
            text: t.text,
            rich: rich([
              {
                type: 'codeBlock',
                attrs: { language: t.lang ?? '' },
                content: t.text ? [{ type: 'text', text: t.text }] : [],
              },
            ]),
          });
          break;
        }
        case 'blockquote': {
          const t = token as Tokens.Blockquote,
            callout = /^\[!([^\]]+)\]([+-])?\s*([^\n]*)\n?/.exec(t.text);
          if (callout) {
            const rest = t.text.slice(callout[0].length);
            out.push({
              id: block,
              type: callout[2] ? 'toggle' : 'callout',
              ...(callout[2] ? { collapsed: callout[2] === '-' } : {}),
              text: callout[3] || callout[1],
              children: convert(Lexer.lex(rest), depth + 1),
            });
          } else
            out.push({
              id: block,
              type: 'paragraph',
              text: t.text,
              rich: rich([
                { type: 'blockquote', content: convertRichBlocks(t.tokens, block, depth + 1) },
              ]),
            });
          break;
        }
        case 'list': {
          const t = token as Tokens.List;
          if (!t.items.some((item) => item.task)) {
            out.push({
              id: block,
              type: 'paragraph',
              text: t.raw,
              rich: rich([
                {
                  type: t.ordered ? 'orderedList' : 'bulletList',
                  ...(t.ordered ? { attrs: { start: t.start || 1 } } : {}),
                  content: t.items.map((item) => ({
                    type: 'listItem',
                    content: convertRichBlocks(item.tokens, block, depth + 1),
                  })),
                },
              ]),
            });
            break;
          }
          for (const item of t.items) {
            const itemId = next();
            if (item.task) {
              const content = convert(
                item.tokens.filter((t) => t.type !== 'checkbox'),
                depth + 1,
              );
              out.push({
                id: itemId,
                type: 'task',
                checked: !!item.checked,
                text: item.text,
                rich: content[0]?.rich,
                children: content.slice(1),
              });
            } else {
              out.push({
                id: itemId,
                type: 'paragraph',
                text: item.text,
                rich: rich([
                  {
                    type: t.ordered ? 'orderedList' : 'bulletList',
                    ...(t.ordered ? { attrs: { start: t.start || 1 } } : {}),
                    content: [
                      {
                        type: 'listItem',
                        content: convertRichBlocks(item.tokens, itemId, depth + 1),
                      },
                    ],
                  },
                ]),
              });
            }
          }
          break;
        }
        case 'table': {
          const t = token as Tokens.Table;
          const row = (cells: Tokens.TableCell[], header: boolean): RichNode => ({
            type: 'tableRow',
            content: cells.map((cell, index) => ({
              type: header ? 'tableHeader' : 'tableCell',
              attrs: {
                colspan: 1,
                rowspan: 1,
                ...(t.align[index] ? { textAlign: t.align[index] } : {}),
              },
              content: [paragraph(cell.tokens, block)],
            })),
          });
          out.push({
            id: block,
            type: 'paragraph',
            rich: rich([
              {
                type: 'table',
                content: [row(t.header, true), ...t.rows.map((c) => row(c, false))],
              },
            ]),
          });
          break;
        }
        default:
          out.push(fallback(token.raw, token.type + ' retained as recoverable source.'));
      }
    }
    return out;
  }
  function convertRichBlocks(tokens: Token[], block: string, depth: number): RichNode[] {
    const converted = convert(tokens, depth),
      out: RichNode[] = [];
    for (const b of converted) {
      if (b.rich) out.push(...(b.rich.content ?? []));
      else {
        out.push({ type: 'paragraph', content: b.text ? [text(b.text)] : [] });
        warn(
          block,
          'Nested ' + b.type + ' represented as text; full source retained.',
          b.text ?? '',
        );
      }
    }
    return out.length ? out : [{ type: 'paragraph' }];
  }
  d.blocks = convert(Lexer.lex(wikiTablePipes(front.body, true), { gfm: true }));
  if (!d.blocks.length) d.blocks = [{ id: next(), type: 'paragraph', text: '' }];
  const verified = parseDocument(serializeDocument(d));
  return {
    document: verified,
    report: {
      sourcePath: path,
      characters: source.length,
      blocks: (function count(list: DocumentBlock[]): number {
        return list.reduce((n, b) => n + 1 + count(b.children ?? []), 0);
      })(d.blocks),
      warnings,
      comparisons: (function compare(list: DocumentBlock[]): PromotionComparison[] {
        return list.flatMap((b) => [
          {
            block: b.id,
            type: b.type,
            ...(b.diagram ? { diagram: b.diagram } : {}),
            source: (warnings.find((w) => w.block === b.id)?.source ?? b.text ?? '').slice(0, 500),
          },
          ...compare(b.children ?? []),
        ]);
      })(d.blocks),
      originalPreserved: true,
    },
  };
}
