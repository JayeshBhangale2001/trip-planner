import type { ConnectedDocument, DocumentBlock, RichNode } from './connected-document';
import {
  componentManifest,
  componentRegistry,
  parseComponentFile,
  type ComponentManifest,
} from './component-library';
import { formula, formulaClockNow, formatFormula, type FormulaValue } from './formula';
export interface PortableComponent {
  blockId: string;
  kind: 'inline' | 'library';
  id: string;
  name?: string;
  version: number;
  source: string;
  fallback?: string;
  manifest: ComponentManifest | null;
  instancePath?: string;
  definitionPath?: string;
  pinnedVersion?: number;
}
/**
 * One component block resolved as export data. The portable Markdown/HTML
 * still contains only an inert placeholder (it never executes component
 * code); this entry carries the manifest and the source for the version the
 * block actually uses, so an import can rebuild the component without the
 * vault. A block whose component cannot be resolved gets a `component`
 * notice instead of an entry — no source is invented.
 */
export interface PortableManifest {
  version: 1;
  title: string;
  properties: Record<string, FormulaValue>;
  notices: { id: string; type: string; message: string }[];
  assets: string[];
  components: PortableComponent[];
  nativeFile: string;
  sourceRecovery: boolean;
}
/** Portable text/HTML never embeds event code. Native JSON remains the lossless definition. */
export function portableDocument(
  d: ConnectedDocument,
  resolve: (name: string) => FormulaValue,
  files?: Record<string, string>,
): { markdown: string; html: string; nativeJson: string; manifest: PortableManifest } {
  const manifest: PortableManifest = {
    version: 1,
    title: d.title,
    properties: d.properties,
    notices: [],
    assets: [],
    components: [],
    nativeFile: 'page.mindpage.json',
    sourceRecovery: !!d.provenance,
  };
  const notice = (id: string, type: string, message: string) => {
    if (!manifest.notices.some((n) => n.id === id && n.type === type && n.message === message))
      manifest.notices.push({ id, type, message });
  };
  // Resolve every live component block (trash is not exported as blocks) to
  // manifest + source data. Instance blocks take precedence over inline
  // components, matching the mount host. Unresolvable blocks get a notice
  // and no entry; nothing is invented.
  let registryCache: ReturnType<typeof componentRegistry> | null = null;
  let registryError: string | null = null;
  let registryTried = false;
  const registry = (): ReturnType<typeof componentRegistry> | null => {
    if (registryTried) return registryCache;
    registryTried = true;
    if (!files) return null;
    try {
      registryCache = componentRegistry(files);
    } catch (e) {
      registryError = (e as Error).message;
    }
    return registryCache;
  };
  const collectComponents = (list: DocumentBlock[], depth = 0): void => {
    if (depth > 50) {
      notice(d.id, 'component', 'Component nesting limit exceeded during export.');
      return;
    }
    for (const b of list) {
      if (b.instancePath) {
        if (!files) {
          notice(
            b.id,
            'component',
            'Library component instance "' +
              b.instancePath +
              '" was not included because vault files were not supplied to this export; its source remains in the vault.',
          );
        } else {
          const raw = files[b.instancePath];
          if (raw === undefined) {
            notice(
              b.id,
              'component',
              'Library component instance "' +
                b.instancePath +
                '" is missing from the supplied vault files; no source was invented for the export.',
            );
          } else {
            let instance: ReturnType<typeof parseComponentFile> | null = null;
            try {
              instance = parseComponentFile(raw);
              if (instance.kind !== 'mindspace-component-instance')
                throw Error('Expected a component instance file.');
            } catch (e) {
              notice(
                b.id,
                'component',
                'Library component instance "' +
                  b.instancePath +
                  '" is invalid: ' +
                  (e as Error).message,
              );
              instance = null;
            }
            if (instance && instance.kind === 'mindspace-component-instance') {
              const reg = registry();
              if (registryError) {
                notice(
                  b.id,
                  'component',
                  'Component library could not be read for this export: ' + registryError,
                );
              } else if (!reg || !reg.definitions[instance.definition]) {
                notice(
                  b.id,
                  'component',
                  'Definition "' +
                    instance.definition +
                    '" for library instance "' +
                    b.instancePath +
                    '" is missing or malformed in the supplied vault files; no source was invented for the export.',
                );
              } else {
                const found = reg.definitions[instance.definition]!,
                  def = found.definition,
                  pinned = instance.componentVersion ?? b.componentVersion,
                  selected = pinned ?? def.version,
                  source =
                    selected === def.version
                      ? def.source
                      : def.previous.find((v) => v.version === selected)?.source;
                if (source === undefined) {
                  notice(
                    b.id,
                    'component',
                    'Pinned version ' +
                      selected +
                      ' of component "' +
                      def.id +
                      '" is not retained in its definition; no source was invented for the export.',
                  );
                } else {
                  try {
                    manifest.components.push({
                      blockId: b.id,
                      kind: 'library',
                      id: def.id,
                      name: def.name,
                      version: selected,
                      source,
                      fallback: def.fallback,
                      manifest: componentManifest(def),
                      instancePath: b.instancePath,
                      definitionPath: found.path,
                      ...(pinned !== undefined ? { pinnedVersion: pinned } : {}),
                    });
                  } catch (e) {
                    notice(
                      b.id,
                      'component',
                      'Component definition "' + def.id + '" is invalid: ' + (e as Error).message,
                    );
                  }
                }
              }
            }
          }
        }
      } else if (b.component) {
        const def = d.components.find((c) => c.id === b.component);
        if (!def) {
          notice(
            b.id,
            'component',
            'Inline component "' +
              b.component +
              '" is not defined in this document; no source was invented for the export.',
          );
        } else {
          const selected = b.componentVersion ?? def.version,
            source =
              selected === def.version
                ? def.source
                : def.previous?.find((v) => v.version === selected)?.source;
          if (source === undefined) {
            notice(
              b.id,
              'component',
              'Pinned version ' +
                selected +
                ' of inline component "' +
                def.id +
                '" is not retained in this document; no source was invented for the export.',
            );
          } else {
            manifest.components.push({
              blockId: b.id,
              kind: 'inline',
              id: def.id,
              name: def.name,
              version: selected,
              source,
              fallback: def.fallback,
              manifest: null,
              ...(b.componentVersion !== undefined
                ? { pinnedVersion: b.componentVersion }
                : {}),
            });
          }
        }
      } else if (b.type === 'component') {
        notice(
          b.id,
          'component',
          'Component block has no component or library instance reference; no source was invented for the export.',
        );
      }
      if (b.children) collectComponents(b.children, depth + 1);
    }
  };
  const escape = (v: string) =>
    v
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  const mdEscape = (v: string) => v.replace(/([\\`*_{}\[\]<>#+.!|~$-])/g, '\\$1');
  const safeUrl = (v: string) =>
    v === v.trim() &&
    !v.includes('\\') &&
    !/[\x00-\x1f<>]/.test(v) &&
    !/^\/\//.test(v) &&
    (!/^[a-z][\w+.-]*:/i.test(v) || /^(https?:\/\/|mailto:)/i.test(v));
  const target = (v: string) => '<' + v.replace(/>/g, '%3E').replace(/</g, '%3C') + '>';
  const fence = (text: string) =>
    '`'.repeat(Math.max(3, ...[...text.matchAll(/`+/g)].map((m) => m[0].length + 1)));
  function node(n: RichNode, mode: 'md' | 'html', block: string, depth = 0): string {
    if (depth > 25) throw Error('Export nesting limit exceeded.');
    const a = n.attrs ?? {},
      children = () => (n.content ?? []).map((c) => node(c, mode, block, depth + 1)).join('');
    if (n.type === 'text') {
      let value = mode === 'html' ? escape(n.text ?? '') : mdEscape(n.text ?? '');
      for (const mark of n.marks ?? []) {
        if (mark.type === 'code') {
          if (mode === 'html') value = '<code>' + escape(n.text ?? '') + '</code>';
          else {
            const code = n.text ?? '',
              delimiter = '`'.repeat(
                Math.max(1, ...[...code.matchAll(/`+/g)].map((m) => m[0].length + 1)),
              );
            value = delimiter + ' ' + code + ' ' + delimiter;
          }
        } else if (mark.type === 'link') {
          const href = String(mark.attrs?.['href'] ?? '');
          if (safeUrl(href))
            value =
              mode === 'html'
                ? '<a href="' + escape(href) + '">' + value + '</a>'
                : '[' + value + '](' + target(href) + ')';
          else notice(block, 'link', 'Unsafe URL exported as plain text.');
        } else {
          const tags: Record<string, string> = {
              bold: 'strong',
              italic: 'em',
              strike: 's',
              underline: 'u',
            },
            tag = tags[mark.type];
          if (tag) {
            const pairs: Record<string, string> = { bold: '**', italic: '*', strike: '~~' };
            value =
              mode === 'html' || mark.type === 'underline'
                ? '<' + tag + '>' + value + '</' + tag + '>'
                : pairs[mark.type] + value + pairs[mark.type];
          }
        }
      }
      return value;
    }
    if (n.type === 'inlineFormula') {
      notice(
        String(a['id'] ?? block),
        'inlineFormula',
        'Expression retained as a portable marker; interactive definition is in native JSON.',
      );
      const marker = '{{= ' + String(a['expression'] ?? '') + ' }}',
        delimiter = '`'.repeat(
          Math.max(1, ...[...marker.matchAll(/`+/g)].map((m) => m[0].length + 1)),
        );
      return mode === 'html'
        ? '<code>' + escape(marker) + '</code>'
        : delimiter + ' ' + marker + ' ' + delimiter;
    }
    if (n.type === 'inlineButton') {
      const label = '[Action: ' + String(a['label'] || a['action'] || '') + ']';
      notice(
        String(a['id'] ?? block),
        'inlineButton',
        'Button is a labelled placeholder; no action executes in the export.',
      );
      return mode === 'html'
        ? escape(label)
        : '[Action: ' + mdEscape(String(a['label'] || a['action'] || '')) + ']';
    }
    if (n.type === 'hardBreak') return mode === 'html' ? '<br>' : '  \n';
    if (n.type === 'horizontalRule') return mode === 'html' ? '<hr>' : '\n---\n';
    if (n.type === 'codeBlock') {
      const content = (n.content ?? []).map((c) => c.text ?? '').join(''),
        lang = String(a['language'] ?? '').replace(/[^\w+-]/g, '');
      if (mode === 'html')
        return (
          '<pre><code' +
          (lang ? ' class="language-' + lang + '"' : '') +
          '>' +
          escape(content) +
          '</code></pre>'
        );
      const delimiter = fence(content);
      return delimiter + lang + '\n' + content + '\n' + delimiter + '\n\n';
    }
    if (n.type === 'doc') return children();
    if (n.type === 'paragraph')
      return mode === 'html' ? '<p>' + children() + '</p>' : children() + '\n\n';
    if (n.type === 'heading') {
      const level = Math.min(6, Math.max(1, Number(a['level'] ?? 2)));
      return mode === 'html'
        ? '<h' + level + '>' + children() + '</h' + level + '>'
        : '#'.repeat(level) + ' ' + children() + '\n\n';
    }
    if (n.type === 'blockquote')
      return mode === 'html'
        ? '<blockquote>' + children() + '</blockquote>'
        : children()
            .trimEnd()
            .split('\n')
            .map((s) => '> ' + s)
            .join('\n') + '\n\n';
    if (n.type === 'bulletList' || n.type === 'orderedList') {
      const ordered = n.type === 'orderedList',
        start = Number(a['start'] ?? 1);
      if (mode === 'html')
        return (
          '<' +
          (ordered ? 'ol start="' + start + '"' : 'ul') +
          '>' +
          children() +
          '</' +
          (ordered ? 'ol' : 'ul') +
          '>'
        );
      return (
        (n.content ?? [])
          .map((c, index) => {
            const lines = node(c, mode, block, depth + 1)
                .trimEnd()
                .split('\n'),
              prefix = ordered ? start + index + '. ' : '- ';
            return (
              prefix +
              lines[0] +
              (lines.length > 1
                ? '\n' +
                  lines
                    .slice(1)
                    .map((s) => ' '.repeat(prefix.length) + s)
                    .join('\n')
                : '')
            );
          })
          .join('\n') + '\n\n'
      );
    }
    if (n.type === 'listItem') return mode === 'html' ? '<li>' + children() + '</li>' : children();
    if (n.type === 'table') {
      if (mode === 'html') return '<table>' + children() + '</table>';
      const rows = (n.content ?? []).map((r) =>
          (r.content ?? []).map((c) =>
            node(c, 'md', block, depth + 1)
              .trim()
              .replace(/\n+/g, '<br>')
              .replace(/(?<!\\)\|/g, '\\|'),
          ),
        ),
        head = rows[0] ?? [];
      if (!(n.content?.[0]?.content ?? []).every((c) => c.type === 'tableHeader'))
        notice(
          block,
          'table',
          'First row becomes a Markdown table header; full cell metadata remains in native JSON.',
        );
      return (
        (rows.length
          ? '| ' +
            head.join(' | ') +
            ' |\n| ' +
            head.map(() => '---').join(' | ') +
            ' |\n' +
            rows
              .slice(1)
              .map((r) => '| ' + r.join(' | ') + ' |')
              .join('\n')
          : '') + '\n\n'
      );
    }
    if (n.type === 'tableRow') return mode === 'html' ? '<tr>' + children() + '</tr>' : children();
    if (n.type === 'tableCell' || n.type === 'tableHeader') {
      if (mode === 'md') return children();
      const tag = n.type === 'tableHeader' ? 'th' : 'td',
        colspan = Number(a['colspan'] ?? 1),
        rowspan = Number(a['rowspan'] ?? 1);
      if (colspan !== 1 || rowspan !== 1)
        notice(block, 'table', 'Merged cells flatten in Markdown; HTML retains row/column spans.');
      return (
        '<' +
        tag +
        ' colspan="' +
        colspan +
        '" rowspan="' +
        rowspan +
        '">' +
        children() +
        '</' +
        tag +
        '>'
      );
    }
    notice(block, 'rich', 'Unsupported rich node exported as text: ' + n.type);
    return children();
  }
  function blocks(list: DocumentBlock[], mode: 'md' | 'html'): string {
    return list
      .map((b) => {
        const text = b.rich
            ? node(b.rich, mode, b.id).trimEnd()
            : mode === 'html'
              ? escape(b.text ?? '')
              : mdEscape(b.text ?? ''),
          child = blocks(b.children ?? [], mode);
        let out: string;
        switch (b.type) {
          case 'heading': {
            const level = b.level ?? 2;
            out =
              mode === 'html'
                ? '<h' + level + '>' + text.replace(/^<p>|<\/p>$/g, '') + '</h' + level + '>'
                : '#'.repeat(level) + ' ' + text;
            break;
          }
          case 'paragraph':
          case 'bullet':
          case 'task':
            out = b.rich ? text : mode === 'html' ? '<p>' + text + '</p>' : text;
            if (b.type === 'task')
              out =
                mode === 'html'
                  ? '<div>' + (b.checked ? '☑ ' : '☐ ') + out + '</div>'
                  : '- [' + (b.checked ? 'x' : ' ') + '] ' + out;
            if (b.type === 'bullet')
              out = mode === 'html' ? '<ul><li>' + out + '</li></ul>' : '- ' + out;
            break;
          case 'toggle':
          case 'callout':
            out =
              mode === 'html'
                ? '<details' +
                  (b.type === 'callout' || !b.collapsed ? ' open' : '') +
                  '><summary>' +
                  text +
                  '</summary>' +
                  child +
                  '</details>'
                : '> [!NOTE]' +
                  (b.type === 'toggle' ? (b.collapsed ? '-' : '+') : '') +
                  ' ' +
                  text +
                  '\n' +
                  child
                    .trimEnd()
                    .split('\n')
                    .map((s) => '> ' + s)
                    .join('\n');
            return out;
          case 'divider':
            out = mode === 'html' ? '<hr>' : '---';
            break;
          case 'image':
          case 'link': {
            const href = b.url ?? '';
            if (!safeUrl(href)) {
              out = text;
              notice(b.id, b.type, 'Unsafe URL exported as plain text.');
              break;
            }
            if (b.type === 'image') {
              if (!/^(https?:\/\/)/i.test(href) && !manifest.assets.includes(href))
                manifest.assets.push(href);
              out =
                mode === 'html'
                  ? '<img src="' + escape(href) + '" alt="' + escape(b.text ?? '') + '">'
                  : '![' + mdEscape(b.text ?? '') + '](' + target(href) + ')';
            } else
              out =
                mode === 'html'
                  ? '<a href="' + escape(href) + '">' + text + '</a>'
                  : '[' + text + '](' + target(href) + ')';
            break;
          }
          case 'diagram': {
            const lang = b.diagram === 'excalidraw' ? 'excalidraw' : 'mermaid';
            const body = b.text ?? '';
            out =
              mode === 'html'
                ? '<pre><code>' + escape(body) + '</code></pre>'
                : '```' + lang + '\n' + body.replaceAll('```', '\\`\\`\\`') + '\n```';
            notice(
              b.id,
              'diagram',
              'Diagram source exported as a fenced block. The live preview stays in the native page.',
            );
            break;
          }
          case 'formula': {
            try {
              const value = formatFormula(
                formula(b.expression ?? '', { property: resolve, now: formulaClockNow() }),
              );
              out = mode === 'html' ? '<p>' + escape(value) + '</p>' : mdEscape(value);
            } catch (e) {
              out =
                '[Formula error: ' +
                (mode === 'html' ? escape((e as Error).message) : mdEscape((e as Error).message)) +
                ']';
            }
            notice(
              b.id,
              'formula',
              'Calculated snapshot exported; formula definition remains in native JSON.',
            );
            break;
          }
          case 'columns':
            out = child;
            notice(b.id, 'columns', 'Columns flatten into reading order.');
            return out;
          default:
            notice(
              b.id,
              b.type,
              'Interactive block retained in native JSON; portable output contains a placeholder.',
            );
            const label =
              '[' +
              b.type +
              ': ' +
              (b.text || b.component || b.instancePath || b.binding || b.property || b.id) +
              ']';
            out =
              mode === 'html'
                ? '<aside>' + escape(label) + '</aside>'
                : '[' +
                  b.type +
                  ': ' +
                  mdEscape(
                    b.text || b.component || b.instancePath || b.binding || b.property || b.id,
                  ) +
                  ']';
        }
        return out + (child ? (mode === 'html' ? '' : '\n\n') + child : '');
      })
      .join(mode === 'html' ? '\n' : '\n\n');
  }
  collectComponents(d.blocks);
  const markdown = '# ' + mdEscape(d.title) + '\n\n' + blocks(d.blocks, 'md') + '\n',
    body = blocks(d.blocks, 'html'),
    html =
      '<!doctype html>\n<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' +
      escape(d.title) +
      '</title><style>body{max-width:900px;margin:32px auto;padding:16px;font:16px/1.6 system-ui}table{border-collapse:collapse;width:100%}td,th{border:1px solid #aaa;padding:8px}pre{white-space:pre-wrap;overflow-wrap:anywhere}img{max-width:100%}</style></head><body><h1>' +
      escape(d.title) +
      '</h1>' +
      body +
      '</body></html>';
  if (manifest.assets.length)
    notice(
      d.id,
      'assets',
      'Attachments are referenced by vault-relative path and are not embedded. Use full vault export to include assets.',
    );
  return { markdown, html, nativeJson: JSON.stringify(d, null, 2) + '\n', manifest };
}
