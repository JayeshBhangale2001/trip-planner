import { isComponentInstancePath } from './component-library';
import { readTableLayouts, tableLayoutPrefix, type DocumentTableLayout } from './document-table-layout';
import { Marked, Lexer } from 'marked';
import { wikiTablePipes } from './wiki-tables';
import {
  Editor,
  Extension,
  Node,
  generateHTML,
  mergeAttributes,
  type Extensions,
  type JSONContent,
} from '@tiptap/core';
import { isDatabasePath } from './database';
import { parseWikiInner, resolveLinkTarget } from './wikilinks';
import StarterKit from '@tiptap/starter-kit';
import { Markdown, type MarkdownExtensionOptions } from '@tiptap/markdown';
import { TableKit } from '@tiptap/extension-table';
import Image from '@tiptap/extension-image';
import { TextStyleKit } from '@tiptap/extension-text-style';
import TaskList from '@tiptap/extension-task-list';
import TaskItem from '@tiptap/extension-task-item';
import Highlight from '@tiptap/extension-highlight';
import Subscript from '@tiptap/extension-subscript';
import Superscript from '@tiptap/extension-superscript';
import TextAlign from '@tiptap/extension-text-align';
import Placeholder from '@tiptap/extension-placeholder';
import { Paragraph } from '@tiptap/extension-paragraph';
import { Heading } from '@tiptap/extension-heading';
import { splitFrontmatter } from './frontmatter';
import { renderMarkdown, type RenderContext } from './markdown';
import { escapeHtml, safeEditorUrl, sanitizeRichHtml } from './rich-html';

export interface PageEditorContext {
  markdownContext?: () => RenderContext;
  mountComponent?: (host:HTMLElement,path:string)=>()=>void;
  mountDatabase?: (host: HTMLElement, path: string) => () => void;
  resolveUrl?: (path: string) => string | null;
  openSource?: (source: string, pos: number, inline: boolean) => void;
}
export function frontmatterPrefix(text: string): string {
  const { body } = splitFrontmatter(text);
  return text.slice(0, text.length - body.length);
}
export function pageMarkdown(editor: Editor, prefix: string): string {
  const layouts:DocumentTableLayout[]=[];
  editor.state.doc.descendants(node=>{if(node.type.name!=='table')return;const widths:DocumentTableLayout['widths']=[],heights:DocumentTableLayout['heights']=[];node.forEach(row=>{const cells:DocumentTableLayout['widths'][number]=[];row.forEach(cell=>cells.push(cell.attrs['colwidth']??null));widths.push(cells);heights.push(row.attrs['layoutHeight']??null);});layouts.push({widths,heights,wrap:node.attrs['layoutWrap']!==false});return false;});
  return prefix + tableLayoutPrefix(layouts) + editor.getMarkdown().trimEnd();
}
function rich(node: JSONContent): boolean {
  return (
    Boolean(node.attrs?.['textAlign'] && node.attrs['textAlign'] !== 'left') ||
    node.marks?.some((m) =>
      ['textStyle', 'subscript', 'superscript', 'underline'].includes(m.type),
    ) === true ||
    (node.content ?? []).some(rich)
  );
}

class VaultTableLexer<ParserOutput = string, RendererOutput = string> extends Lexer<ParserOutput, RendererOutput> {
  override lex(source: string) { return super.lex(wikiTablePipes(source, true)); }
}
export function pageExtensions(context: PageEditorContext = {}): Extensions {
  const parser = new Marked({ gfm: true });
  parser.Lexer = VaultTableLexer;
  let extensions: Extensions = [];
  const html = (node: JSONContent) =>
    sanitizeRichHtml(generateHTML({ type: 'doc', content: [node] }, extensions))
      .replace(/>(?=<(?:div|p|h[1-6]|details|figure|table|ul|ol|li|blockquote|pre)\b)/g, '>\n')
      .replace(/(?=<\/(?:div|details|figure|table|ul|ol|blockquote)>)/g, '\n');
  const inlinePattern =
    /^(?:\{\{=[^\n]*?\}\}|!?\[\[[^\]\n]+\]\]|\[\^[^\]\n]+\]|\$(?!\$)(?:\\.|[^$\n])+\$|%%[\s\S]*?%%|\^[-\w]+(?=\s|$))/;
  const RawInline = Node.create({
    name: 'vaultInline',
    group: 'inline',
    inline: true,
    atom: true,
    addAttributes: () => ({
      source: {
        default: '',
        parseHTML: (el) => el.getAttribute('data-ms-inline'),
        renderHTML: (attrs) => ({ 'data-ms-inline': attrs['source'] }),
      },
    }),
    parseHTML: () => [{ tag: 'span[data-ms-inline]' }],
    renderHTML: ({ node, HTMLAttributes }) => ['span', HTMLAttributes, node.attrs['source']],
    markdownTokenName: 'vaultInline',
    markdownTokenizer: {
      name: 'vaultInline',
      level: 'inline',
      start: (src) => src.search(/\{\{=|!?\[\[|\[\^|\$|%%|\^[-\w]/),
      tokenize(src) {
        const m = inlinePattern.exec(src);
        return m ? { type: 'vaultInline', raw: m[0], text: m[0] } : undefined;
      },
    },
    parseMarkdown: (token, h) => h.createNode('vaultInline', { source: token.raw }),
    renderMarkdown: (node) => node.attrs?.['source'] ?? '',
    addNodeView() {
      return ({ node, getPos }) => {
        const dom = document.createElement('span');
        dom.className = 'vault-inline';
        dom.contentEditable = 'false';
        const source = node.attrs['source'] as string;
        const rendered = renderMarkdown(source, context.markdownContext?.());
        dom.innerHTML = rendered.replace(/^<p>|<\/p>\n?$/g, '');
        const wiki = source.startsWith('![[') ? parseWikiInner(source.slice(3, -2), true) : null;
        const resolved = wiki ? resolveLinkTarget(wiki.target, context.markdownContext?.().files ?? []) : null;
        const unmount = resolved && isComponentInstancePath(resolved) ? context.mountComponent?.(dom,resolved) : resolved && isDatabasePath(resolved) ? context.mountDatabase?.(dom, resolved) : undefined;
        if (unmount) dom.classList.add('database-embed');
        dom.title = unmount ? '' : `${source} — double-click to edit`;
        dom.addEventListener('dblclick', (event) => {
          if (unmount) return;
          event.preventDefault();
          const pos = getPos();
          if (pos !== undefined) context.openSource?.(source, pos, true);
        });
        const refresh = () => {
          if (source.startsWith('{{=')) dom.innerHTML = renderMarkdown(source, context.markdownContext?.()).replace(/^<p>|<\/p>\n?$/g, '');
        };
        const onUpdate = () => queueMicrotask(refresh);
        this.editor.on('update', onUpdate);
        queueMicrotask(refresh);
        return { dom, stopEvent: () => Boolean(unmount), ignoreMutation: () => Boolean(unmount), destroy: () => { this.editor.off('update', onUpdate); unmount?.(); } };
      };
    },
  });
  const RawBlock = Node.create({
    name: 'vaultBlock',
    group: 'block',
    atom: true,
    draggable: true,
    addAttributes: () => ({
      source: {
        default: '',
        parseHTML: (el) => el.getAttribute('data-ms-block'),
        renderHTML: (a) => ({ 'data-ms-block': a['source'] }),
      },
    }),
    parseHTML: () => [{ tag: 'div[data-ms-block]' }],
    renderHTML: ({ node, HTMLAttributes }) => [
      'div',
      HTMLAttributes,
      ['pre', {}, node.attrs['source']],
    ],
    markdownTokenName: 'vaultBlock',
    priority: 990,
    markdownTokenizer: {
      name: 'vaultBlock',
      level: 'block',
      start: (src) => src.search(/\$\$|```mermaid|\[\^[^\]]+\]:|%%|<(?!!--mindspace)/),
      tokenize(src) {
        const m =
          /^(?:\$\$[\s\S]*?\$\$[ \t]*(?:\n|$)|```mermaid[^\n]*\n[\s\S]*?```[ \t]*(?:\n|$)|\[\^[^\]]+\]:[^\n]*(?:\n[ \t]+[^\n]*)*(?:\n|$)|%%[\s\S]*?%%(?:\n|$))/.exec(
            src,
          );
        if (m) return { type: 'vaultBlock', raw: m[0], text: m[0] };
        // Unknown HTML stays literal and editable through Source; only our inert rich markup is parsed.
        if (/^<(?:script|iframe|style|object|section|article|small|custom[\w-]*|!--)/i.test(src)) {
          const raw = /^(?:<!--[\s\S]*?-->|<([\w-]+)\b[^>]*>[\s\S]*?<\/\1>)[ \t]*(?:\n|$)/i.exec(
            src,
          )?.[0];
          if (raw) return { type: 'vaultBlock', raw, text: raw };
        }
        return undefined;
      },
    },
    parseMarkdown: (token, h) => h.createNode('vaultBlock', { source: token.raw }),
    renderMarkdown: (node) => node.attrs?.['source'] ?? '',
    addNodeView() {
      return ({ node, getPos }) => {
        const dom = document.createElement('div');
        dom.className = 'vault-special-block';
        dom.contentEditable = 'false';
        const source = node.attrs['source'] as string;
        if (source.trim() === '<!--mindspace:toc-->') dom.setAttribute('data-page-toc', 'true');
        else dom.innerHTML = renderMarkdown(source, context.markdownContext?.());
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = 'Edit block';
        button.addEventListener('click', () => {
          const pos = getPos();
          if (pos !== undefined) context.openSource?.(source, pos, false);
        });
        dom.prepend(button);
        if (source.startsWith('```mermaid'))
          void import('mermaid').then(async ({ default: mermaid }) => {
            mermaid.initialize({
              startOnLoad: false,
              securityLevel: 'strict',
              theme: document.documentElement.dataset['theme'] === 'light' ? 'default' : 'dark',
            });
            try {
              const result = await mermaid.render(
                `page${crypto.randomUUID().replace(/-/g, '')}`,
                source.replace(/^```mermaid[^\n]*\n|```\s*$/g, ''),
              );
              const pre = dom.querySelector('.mermaid-block');
              if (pre) pre.innerHTML = result.svg;
            } catch {
              /* source stays visible */
            }
          });
        return { dom };
      };
    },
  });
  const Callout = Node.create({
    name: 'callout',
    group: 'block',
    content: 'block+',
    defining: true,
    addAttributes: () => ({
      type: { default: 'note', parseHTML: (el) => el.getAttribute('data-mindspace-callout') },
      title: { default: 'Note', parseHTML: (el) => el.getAttribute('data-mindspace-title') },
    }),
    parseHTML: () => [{ tag: 'div[data-mindspace-callout]' }],
    renderHTML: ({ node }) => [
      'div',
      {
        'data-mindspace-callout': node.attrs['type'],
        'data-mindspace-title': node.attrs['title'],
        class: 'page-callout',
      },
      0,
    ],
    markdownTokenName: 'callout',
    markdownTokenizer: {
      name: 'callout',
      level: 'block',
      start: (src) => src.indexOf('> [!'),
      tokenize(src, _tokens, lexer) {
        const first = /^>\s*\[!([\w-]+)\]([+-])?[^\n]*(?:\n|$)/.exec(src);
        if (!first) return undefined;
        const raw = /^(?:>[^\n]*(?:\n|$))+/.exec(src)![0];
        const lines = raw.trimEnd().split('\n');
        const title = lines[0].replace(/^>\s*\[![\w-]+\][+-]?\s*/, '') || first[1];
        if (first[2]) return { type: 'vaultBlock', raw, text: raw };
        return {
          type: 'callout',
          raw,
          calloutType: first[1],
          title,
          tokens: lexer.blockTokens(
            lines
              .slice(1)
              .map((l) => l.replace(/^> ?/, ''))
              .join('\n'),
          ),
        };
      },
    },
    parseMarkdown: (token, h) =>
      h.createNode(
        'callout',
        { type: token['calloutType'], title: token['title'] },
        h.parseChildren(token.tokens ?? []).length
          ? h.parseChildren(token.tokens ?? [])
          : [{ type: 'paragraph' }],
      ),
    renderMarkdown: (node, h) =>
      `> [!${node.attrs?.['type'] ?? 'note'}] ${node.attrs?.['title'] ?? 'Note'}\n${h
        .renderChildren(node.content ?? [])
        .split('\n')
        .map((l) => `> ${l}`)
        .join('\n')}`,
  });
  const Toggle = Node.create({
    name: 'toggleBlock',
    group: 'block',
    content: 'block+',
    defining: true,
    addAttributes: () => ({
      title: {
        default: 'Toggle',
        parseHTML: (el) => el.querySelector('summary')?.textContent ?? 'Toggle',
      },
    }),
    parseHTML: () => [{ tag: 'details', contentElement: '[data-toggle-body]' }],
    renderHTML: ({ node }) => [
      'details',
      { open: true },
      ['summary', { contenteditable: 'false' }, node.attrs['title']],
      ['div', { 'data-toggle-body': 'true' }, 0],
    ],
    renderMarkdown: (node) => html(node),
  });
  const Column = Node.create({
    name: 'pageColumn',
    content: 'block+',
    defining: true,
    parseHTML: () => [{ tag: 'div[data-mindspace-column]' }],
    renderHTML: () => ['div', { 'data-mindspace-column': 'true' }, 0],
  });
  const Columns = Node.create({
    name: 'pageColumns',
    group: 'block',
    content: 'pageColumn{2,3}',
    defining: true,
    addAttributes: () => ({
      count: {
        default: 2,
        parseHTML: (el) => (Number(el.getAttribute('data-mindspace-columns')) === 3 ? 3 : 2),
      },
    }),
    parseHTML: () => [{ tag: 'div[data-mindspace-columns]' }],
    renderHTML: ({ node }) => ['div', { 'data-mindspace-columns': node.attrs['count'] }, 0],
    renderMarkdown: (node) => html(node),
  });
  const VaultImage = Image.extend({
    addAttributes() {
      return {
        ...this.parent?.(),
        width: { default: null },
        caption: {
          default: '',
          parseHTML: (el) => el.closest('figure')?.querySelector('figcaption')?.textContent ?? '',
        },
      };
    },
    parseHTML: () => [{ tag: 'img[src]' }],
    renderHTML: ({ node, HTMLAttributes }) => [
      'figure',
      { 'data-ms-image': 'true' },
      ['img', mergeAttributes(HTMLAttributes)],
      ['figcaption', {}, node.attrs['caption'] || ''],
    ],
    renderMarkdown: (node) =>
      node.attrs?.['width'] || node.attrs?.['caption']
        ? html(node)
        : `![${node.attrs?.['alt'] ?? ''}](<${node.attrs?.['src'] ?? ''}>)`,
    addNodeView() {
      return ({ node }) => {
        const dom = document.createElement('figure');
        const image = document.createElement('img');
        const caption = document.createElement('figcaption');
        const src = node.attrs['src'] as string;
        if (safeEditorUrl(src)) image.src = context.resolveUrl?.(src) ?? src;
        image.alt = node.attrs['alt'] ?? '';
        if (node.attrs['width']) image.style.width = `${node.attrs['width']}px`;
        caption.textContent = node.attrs['caption'];
        dom.append(image, caption);
        return { dom };
      };
    },
  });
  const Media = Node.create({
    name: 'vaultMedia',
    group: 'block',
    atom: true,
    draggable: true,
    addAttributes: () => ({ path: { default: '' }, kind: { default: 'file' } }),
    parseHTML: () => [
      {
        tag: 'div[data-vault-media]',
        getAttrs: (el) => ({
          path: el.getAttribute('data-vault-media'),
          kind: el.getAttribute('data-media-kind'),
        }),
      },
    ],
    renderHTML: ({ node }) => [
      'div',
      { 'data-vault-media': node.attrs['path'], 'data-media-kind': node.attrs['kind'] },
      ['a', { href: node.attrs['path'] }, node.attrs['path']],
    ],
    renderMarkdown: (node) =>
      `<div data-vault-media="${escapeHtml(node.attrs?.['path'] ?? '')}" data-media-kind="${escapeHtml(node.attrs?.['kind'] ?? 'file')}"><a href="${escapeHtml(safeEditorUrl(node.attrs?.['path'] ?? '') ? (node.attrs?.['path'] ?? '') : '')}">${escapeHtml(node.attrs?.['path'] ?? '')}</a></div>`,
    addNodeView() {
      return ({ node }) => {
        const dom = document.createElement('div');
        dom.contentEditable = 'false';
        dom.className = 'page-media';
        const path = node.attrs['path'] as string;
        const url =
          context.resolveUrl?.(path) ??
          (safeEditorUrl(path) && /^https?:/.test(path) ? path : null);
        if (url && ['audio', 'video'].includes(node.attrs['kind'])) {
          const media = document.createElement(node.attrs['kind']) as HTMLMediaElement;
          media.src = url;
          media.controls = true;
          dom.append(media);
        }
        if (url && node.attrs['kind'] === 'pdf' && url.startsWith('blob:')) {
          const frame = document.createElement('iframe');
          frame.src = url;
          frame.title = path;
          frame.setAttribute('sandbox', '');
          dom.append(frame);
        }
        const a = document.createElement('a');
        a.textContent = path;
        if (url) {
          a.href = url;
          a.target = '_blank';
          a.rel = 'noopener noreferrer';
        }
        dom.append(a);
        return { dom };
      };
    },
  });
  const TablePresentation = Extension.create({
    name:'tablePresentation',
    addGlobalAttributes(){return [
      {types:['tableRow'],attributes:{layoutHeight:{default:null,renderHTML:attrs=>attrs['layoutHeight']?{style:'height:'+attrs['layoutHeight']+'px'}:{}}}},
      {types:['table'],attributes:{layoutWrap:{default:true,renderHTML:attrs=>attrs['layoutWrap']===false?{'data-no-wrap':'true'}:{}}}},
    ];},
  });
  const PreservedHTML = Extension.create({ name: 'preservedHtml', addStorage: () => ({}) });
  extensions = [
    StarterKit.configure({
      paragraph: false,
      heading: false,
      trailingNode: { node: 'paragraph' },
      link: { openOnClick: false },
    }),
    Paragraph.extend({
      renderMarkdown: (node, h) => (rich(node) ? html(node) : h.renderChildren(node.content ?? [])),
    }),
    Heading.extend({
      renderMarkdown: (node, h) =>
        rich(node)
          ? html(node)
          : `${'#'.repeat(node.attrs?.['level'] ?? 1)} ${h.renderChildren(node.content ?? [])}`,
    }),
    TablePresentation,
    TableKit.configure({ table: { resizable: true, cellMinWidth: 70 } }),
    VaultImage,
    TextStyleKit,
    TaskList,
    TaskItem.configure({ nested: true }),
    Highlight.configure({ multicolor: false }),
    Subscript,
    Superscript,
    TextAlign.configure({ types: ['heading', 'paragraph'] }),
    Placeholder.configure({ placeholder: 'Write something, or type / for options…' }),
    RawBlock,
    RawInline,
    Callout,
    Toggle,
    Column,
    Columns,
    Media,
    PreservedHTML,
    BlockKeyboard,
    Markdown.configure({ marked: parser as unknown as MarkdownExtensionOptions['marked'] }),
  ];
  return extensions;
}
interface HistoryPluginLike {
  key: string;
  getState: (state: Editor['state']) => unknown;
  spec: {
    config?: unknown;
    state?: { init?: (config: unknown, state: Editor['state']) => unknown };
  };
}
function historyPlugin(editor: Editor): HistoryPluginLike | undefined {
  return editor.state.plugins.find((plugin) => {
    const key = (plugin as { key?: unknown }).key;
    return typeof key === 'string' && key.startsWith('history$');
  }) as unknown as HistoryPluginLike | undefined;
}
/**
 * G-06: undo must be operation-scoped. TipTap's setContent records the
 * initial document load as an undoable edit (it never marks the load
 * transaction addToHistory:false), so repeated Ctrl+Z used to revert to
 * the pre-load empty document. Reset the history plugin to a fresh empty
 * state after every load; prosemirror-history's applyTransaction returns
 * the supplied historyState directly, clearing both stacks.
 */
export function resetEditorHistory(editor: Editor): void {
  const plugin = historyPlugin(editor);
  if (!plugin) return;
  const spec = plugin.spec as {
    config?: unknown;
    state?: { init?: (config: unknown, state: Editor['state']) => unknown };
  };
  let fresh: unknown;
  try {
    fresh = spec.state?.init?.call(spec.state, spec.config, editor.state);
  } catch {
    fresh = undefined;
  }
  const state = fresh ?? plugin.getState(editor.state);
  if (!state) return;
  editor.view.dispatch(editor.state.tr.setMeta(plugin.key, { historyState: state }));
}
/**
 * B-01/B-03 (canonical spec A1912812): Enter splits blocks by context and
 * Tab indents lists. Normal paragraph/heading/list splits keep ProseMirror
 * and list-keymap defaults; this extension only claims the cases the
 * defaults get wrong:
 * - code blocks: Enter inserts a newline (Shift+Enter stays the only
 *   soft-break path elsewhere, via StarterKit's hardBreak);
 * - an empty list/task item, quote or callout at caret 0 reverts to a
 *   plain paragraph (or outdents when nested) instead of trapping;
 * - a heading at its end starts a paragraph below.
 * Per the revised spec the code-block rule supersedes the older Notion
 * exit-code behaviour; existing tests that relied on exiting a code
 * block with Enter must now use ArrowDown/the next block instead.
 */
const BlockKeyboard = Extension.create({
  name: 'mindspaceBlockKeyboard',
  addKeyboardShortcuts() {
    const ancestor = (editor: Editor, names: string[]) => {
      const $from = editor.state.selection.$from;
      for (let depth = $from.depth; depth > 0; depth--) {
        const name = $from.node(depth).type.name;
        if (names.includes(name)) return { depth, name };
      }
      return null;
    };
    return {
      Enter: ({ editor }) => {
        if (!editor.isEditable) return false;
        const { $from } = editor.state.selection;
        const parent = $from.parent;
        if (!parent.isTextblock) return false;
        if (parent.type.name === 'codeBlock') {
          editor.commands.insertContent('\n');
          return true;
        }
        const atEnd = $from.parentOffset === parent.content.size;
        if (parent.type.name === 'heading' && atEnd && editor.state.selection.empty) {
          return editor.commands.splitBlock();
        }
        if (parent.content.size === 0 && $from.parentOffset === 0) {
          const list = ancestor(editor, ['listItem', 'taskItem']);
          if (list) return editor.commands.liftListItem(list.name);
          if (ancestor(editor, ['blockquote', 'callout', 'toggleBlock'])) {
            return editor.commands.clearNodes();
          }
        }
        return false;
      },
      Tab: ({ editor }) => {
        if (!editor.isEditable || editor.isActive('table')) return false;
        if (editor.isActive('taskItem')) return editor.commands.sinkListItem('taskItem');
        if (editor.isActive('listItem')) return editor.commands.sinkListItem('listItem');
        return false;
      },
      'Shift-Tab': ({ editor }) => {
        if (!editor.isEditable || editor.isActive('table')) return false;
        if (editor.isActive('taskItem')) return editor.commands.liftListItem('taskItem');
        if (editor.isActive('listItem')) return editor.commands.liftListItem('listItem');
        return false;
      },
    };
  },
});
/** Parse through an allowlisted HTML boundary; unknown Markdown atoms remain source nodes. */
export function setPageContent(editor: Editor, source: string): void {
  const { body } = splitFrontmatter(source);
  const parsed=readTableLayouts(body);
  editor.commands.setContent(parsed.body, { contentType: 'markdown', emitUpdate: false });
  if(parsed.layouts.length){let index=0;const tr=editor.state.tr;editor.state.doc.descendants((node,pos)=>{if(node.type.name!=='table')return;const layout=parsed.layouts[index++];if(!layout)return false;tr.setNodeMarkup(pos,undefined,{...node.attrs,layoutWrap:layout.wrap});let rowIndex=0;node.forEach((row,rowOffset)=>{const r=rowIndex++;tr.setNodeMarkup(pos+1+rowOffset,undefined,{...row.attrs,layoutHeight:layout.heights[r]??null});let cellIndex=0;row.forEach((cell,cellOffset)=>{const width=layout.widths[r]?.[cellIndex++];if(width)tr.setNodeMarkup(pos+2+rowOffset+cellOffset,undefined,{...cell.attrs,colwidth:width});});});return false;});editor.view.dispatch(tr.setMeta('preventUpdate',true));}
  resetEditorHistory(editor);
}
