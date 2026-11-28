import { createElement as h, useEffect, useRef, useState } from 'react';
import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { Markdown } from '@tiptap/markdown';
import TaskList from '@tiptap/extension-task-list';
import TaskItem from '@tiptap/extension-task-item';
import { Marked } from 'marked';
import DOMPurify from 'dompurify';
import { richVisualHint, safeRichLink, RICH_TEXT_LIMIT } from './lib/app-rich-text';
import { resolveVaultLink } from './lib/note-navigation';
const escape = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const parser = new Marked({
  breaks: false,
  gfm: true,
  renderer: {
    html: ({ text }) => escape(text),
    image: ({ text }) => escape(text),
    checkbox: ({ checked }) => (checked ? '☑ ' : '☐ '),
    link({ href, tokens }) {
      const text = this.parser.parseInline(tokens);
      return safeRichLink(href)
        ? `<a href="${escape(href)}" target="_blank" rel="noopener noreferrer">${text}</a>`
        : text;
    },
  },
});
/** No media, formulas, embeds or component mounts; preview cannot execute vault content. */
export function richPreview(source: string): string {
  try {
    return DOMPurify.sanitize(parser.parse(source.slice(0, RICH_TEXT_LIMIT), { async: false }), {
      ALLOWED_TAGS: [
        'p',
        'br',
        'strong',
        'em',
        's',
        'del',
        'h1',
        'h2',
        'h3',
        'h4',
        'h5',
        'h6',
        'ul',
        'ol',
        'li',
        'blockquote',
        'pre',
        'code',
        'hr',
        'a',
        'table',
        'thead',
        'tbody',
        'tr',
        'th',
        'td',
      ],
      ALLOWED_ATTR: ['href', 'target', 'rel', 'start'],
      ALLOW_DATA_ATTR: false,
    });
  } catch {
    return '<pre>' + escape(source.slice(0, RICH_TEXT_LIMIT)) + '</pre>';
  }
}
export function RichValue(p: {
  value: unknown;
  open?: (path: string) => void;
  files?: readonly string[];
  sourcePath?: string;
}) {
  const [hint, setHint] = useState('');
  const source = typeof p.value === 'string' ? p.value : '';
  return h(
    'div',
    {
      className: 'rich-value',
      style: { overflowWrap: 'anywhere', maxWidth: '100%', overflowX: 'auto' },
      onClick: (e: React.MouseEvent) => {
        const a = (e.target as Element).closest('a');
        if (!a) return;
        const href = a.getAttribute('href') ?? '';
        if (!safeRichLink(href)) {
          e.preventDefault();
          return;
        }
        if (/^(https?:|mailto:|tel:)/i.test(href)) return;
        e.preventDefault();
        const link = resolveVaultLink(href, { files: p.files ?? [], sourcePath: p.sourcePath });
        if (link?.path && p.open) {
          setHint('');
          p.open(link.path);
        } else setHint('Open this link from a saved view with an available vault destination.');
      },
    },
    h('div', { dangerouslySetInnerHTML: { __html: richPreview(source) } }),
    source.length > RICH_TEXT_LIMIT &&
      h('p', { role: 'status' }, 'Preview limited to 10,000 characters. Source is unchanged.'),
    hint && h('p', { role: 'status' }, hint),
  );
}
export function richExtensions() {
  return [
    StarterKit.configure({
      heading: { levels: [1, 2, 3] },
      underline: false,
      link: {
        openOnClick: false,
        autolink: false,
        isAllowedUri: (url) => safeRichLink(url),
      },
    }),
    TaskList,
    TaskItem.configure({ nested: true }),
    Markdown,
  ];
}
export function RichField(p: {
  label: string;
  value: string;
  required?: boolean;
  disabled?: boolean;
  change: (v: string) => void;
}) {
  const [mode, setMode] = useState<'visual' | 'source' | 'preview'>(() =>
    richVisualHint(p.value) ? 'source' : 'visual',
  );
  const [ready, setReady] = useState(false);
  const host = useRef<HTMLDivElement>(null),
    editor = useRef<Editor | null>(null),
    current = useRef(p);
  current.current = p;
  const hint = richVisualHint(p.value),
    active = mode === 'visual' && hint ? 'source' : mode;
  useEffect(() => {
    if (active !== 'visual' || !host.current) return;
    const e = new Editor({
      element: host.current,
      extensions: richExtensions(),
      content: current.current.value,
      contentType: 'markdown',
      editable: !current.current.disabled,
      editorProps: {
        attributes: {
          role: 'textbox',
          'aria-label': p.label + ' rich text',
          'aria-multiline': 'true',
          style:
            'min-height:140px;padding:12px;border:1px solid var(--border,#555);border-radius:8px;white-space:pre-wrap;overflow-wrap:anywhere;',
        },
      },
      onUpdate: ({ editor: instance }) => current.current.change(instance.getMarkdown()),
    });
    editor.current = e;
    setReady(true);
    return () => {
      editor.current = null;
      e.destroy();
      setReady(false);
    };
  }, [active, p.label]);
  useEffect(() => {
    const e = editor.current;
    if (!e) return;
    e.setEditable(!p.disabled, false);
    if (e.getMarkdown() !== p.value && !e.view.composing)
      e.commands.setContent(p.value, { contentType: 'markdown', emitUpdate: false });
  }, [p.value, p.disabled]);
  const command = (name: string) => {
    const c = editor.current?.chain().focus();
    if (!c) return;
    switch (name) {
      case 'Bold':
        c.toggleBold().run();
        break;
      case 'Italic':
        c.toggleItalic().run();
        break;
      case 'Heading':
        c.toggleHeading({ level: 2 }).run();
        break;
      case 'Bullets':
        c.toggleBulletList().run();
        break;
      case 'Numbered list':
        c.toggleOrderedList().run();
        break;
      case 'Checklist':
        c.toggleTaskList().run();
        break;
      case 'Quote':
        c.toggleBlockquote().run();
        break;
      case 'Code':
        c.toggleCodeBlock().run();
        break;
      case 'Undo':
        c.undo().run();
        break;
      case 'Redo':
        c.redo().run();
        break;
    }
  };
  return h(
    'section',
    {
      className: 'rich-field',
      'aria-label': p.label,
      style: { minWidth: 0, gridColumn: '1 / -1' },
    },
    h('strong', null, p.label + (p.required ? ' *' : '')),
    h(
      'div',
      {
        role: 'group',
        'aria-label': p.label + ' mode',
        style: { display: 'flex', gap: 6, flexWrap: 'wrap', margin: '8px 0' },
      },
      ...(['visual', 'source', 'preview'] as const).map((m) =>
        h(
          'button',
          {
            key: m,
            type: 'button',
            disabled: m === 'visual' && !!hint,
            'aria-pressed': active === m,
            onClick: () => setMode(m),
          },
          m[0].toUpperCase() + m.slice(1),
        ),
      ),
    ),
    hint && h('p', { role: 'status' }, hint),
    active === 'source' &&
      h('textarea', {
        'aria-label': p.label + ' Markdown',
        value: p.value,
        disabled: p.disabled,
        rows: 8,
        style: { width: '100%', boxSizing: 'border-box', resize: 'vertical' },
        onChange: (e: React.ChangeEvent<HTMLTextAreaElement>) => p.change(e.target.value),
      }),
    active === 'preview' && h(RichValue, { value: p.value }),
    active === 'visual' &&
      h(
        'div',
        null,
        h(
          'div',
          {
            role: 'toolbar',
            'aria-label': p.label + ' formatting',
            style: { display: 'flex', flexWrap: 'wrap', gap: 4 },
          },
          ...[
            'Bold',
            'Italic',
            'Heading',
            'Bullets',
            'Numbered list',
            'Checklist',
            'Quote',
            'Code',
            'Undo',
            'Redo',
          ].map((name) =>
            h(
              'button',
              {
                key: name,
                type: 'button',
                disabled: p.disabled || !ready,
                onMouseDown: (e) => e.preventDefault(),
                onClick: () => command(name),
              },
              name,
            ),
          ),
        ),
        h('div', { ref: host }),
      ),
    h(
      'small',
      { role: p.value.length > RICH_TEXT_LIMIT ? 'alert' : undefined },
      `${p.value.length.toLocaleString()} / 10,000 characters`,
    ),
  );
}
