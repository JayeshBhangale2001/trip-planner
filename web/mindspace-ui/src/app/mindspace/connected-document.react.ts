import { ComponentRenderer } from './component-renderer.react';
import { exportFile } from './lib/file-export';
import { portableDocument } from './lib/portable-document';
import { zipSync, strToU8 } from 'fflate';
import { TableKit } from '@tiptap/extension-table';
import { inlineDocumentAtoms, type InlineAtomRuntime } from './inline-document-atoms';
import { FormulaEditor, FormulaInspector } from './formula-tools.react';
import * as React from 'react';
import { Editor, Extension } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import {
  BLOCK_TYPES,
  documentContext,
  applyDocumentOperations,
  documentMarkdown,
  documentBlockState,
  controlOptions,
  validateControlValue,
  validateDocumentForm,
  documentViewRows,
  parseDocument,
  validateBlock,
  evaluateDocument,
  type ConnectedDocument,
  type DocumentBlock,
  type DocumentOperation,
  type BlockType,
  type RichNode,
} from './lib/connected-document';
import { formula, formulaClockNow, formatFormula, type FormulaValue } from './lib/formula';
import {
  parseComponentTemplate,
  componentUrl,
} from './lib/component-template';
import { databaseEvaluator, parseDatabase, type Database, type DbRow } from './lib/database';
import DOMPurify from 'dompurify';
import { sandboxedHtml } from './lib/html-document';
const NativeTableAlignment = Extension.create({
  name: 'nativeTableAlignment',
  addGlobalAttributes() {
    return [
      {
        types: ['tableCell', 'tableHeader'],
        attributes: {
          textAlign: {
            default: null,
            parseHTML: (element) =>
              ['left', 'center', 'right'].includes(element.style.textAlign)
                ? element.style.textAlign
                : null,
            renderHTML: (attributes) =>
              ['left', 'center', 'right'].includes(String(attributes['textAlign']))
                ? { style: 'text-align:' + String(attributes['textAlign']) }
                : {},
          },
        },
      },
    ];
  },
});
const h = React.createElement;
export interface DocumentSurfaceProps {
  hostPath?:string;
  availableComponentInstances?:string[];
  /** Vault definition/instance texts for portable component export; absent means library source is noticed, not included. */
  componentFiles?:Record<string,string>;
  mountComponent?:(host:HTMLElement,path:string)=>()=>void;
  document: ConnectedDocument;
  readonly: boolean;
  writable: boolean;
  busy: boolean;
  status: string;
  context: Record<string, FormulaValue>;
  availableDatabases: string[];
  databases: Record<string, Database>;
  assetUrls: Record<string, string>;
  edit: (document: ConnectedDocument) => void;
  operate: (operations: DocumentOperation[]) => void;
  run: (
    action: string,
    input: Record<string, FormulaValue>,
    confirmed?: boolean,
    formId?: string,
  ) => Promise<void>;
  mountDatabase: (
    host: HTMLElement,
    path: string,
    readonly: boolean,
    options?: { expression: string; values: Record<string, FormulaValue>; viewId?: string },
  ) => (() => void) & {
    updateFilter?: (filter: { expression: string; values: Record<string, FormulaValue> }) => void;
  };
  open: (path: string) => void;
  undo: () => void;
  redo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  formulaResults?: Record<string, { text: string; identity: string }>;
}
const labels: Record<BlockType, string> = {
  paragraph: 'Text',
  heading: 'Heading',
  bullet: 'Bullet list',
  task: 'To-do',
  toggle: 'Toggle',
  callout: 'Callout',
  divider: 'Divider',
  image: 'Image',
  link: 'Link',
  database: 'Database view',
  formula: 'Formula',
  control: 'Control',
  button: 'Button',
  form: 'Form',
  html: 'HTML block',
  component: 'React component',
  map: 'Place map',
  chart: 'Chart',
  columns: 'Columns',
  diagram: 'Diagram',
};
export function DocumentSurface(props: DocumentSurfaceProps) {
  const d = props.document,
    [adding, setAdding] = React.useState(false),
    [advanced, setAdvanced] = React.useState(false),
    [exportError, setExportError] = React.useState('');
  const download = (blob: Blob, name: string) => {
    setExportError('');
    void exportFile(blob, name).catch((e) => setExportError((e as Error).message));
  };
  const replace = (block: DocumentBlock) => props.operate([{ kind: 'update-block', block }]);
  const add = (type: BlockType, after?: DocumentBlock) => {
    const used = new Set([
      ...Object.keys(d.properties),
      ...d.blocks.map((b) => b.property).filter(Boolean),
    ]);
    const unique = (base: string) => {
      let name = base,
        i = 2;
      while (used.has(name)) name = base + ' ' + i++;
      return name;
    };
    const block: DocumentBlock = {
      id: crypto.randomUUID(),
      type,
      text: '',
      ...(type === 'heading' ? { level: 2 } : {}),
      ...(type === 'formula' ? { property: unique('Total'), expression: '1 + 1' } : {}),
      ...(type === 'control' ? { property: unique('Input'), control: 'text' } : {}),
    };
    if (after) {
      block.id = after.id;
      replace(block);
    } else
      props.operate([
        { kind: 'append-block', block },
        ...(type === 'control'
          ? [{ kind: 'set-property' as const, property: block.property!, value: '' }]
          : []),
      ]);
    setAdding(false);
  };
  return h(
    'article',
    { className: 'connected-document', 'data-testid': 'connected-document' },
    h(
      'div',
      { className: 'document-toolbar' },
      h('span', { role: 'status' }, props.status),
      h(FormulaInspector, { props }),
      h(
        'button',
        {
          type: 'button',
          onClick: () => {
            const bundle = portableDocument(d, documentContext(d, {}, props.context), props.componentFiles),
              bytes = zipSync({
                'page.md': strToU8(bundle.markdown),
                'page.html': strToU8(bundle.html),
                'page.mindpage.json': strToU8(bundle.nativeJson),
                'manifest.json': strToU8(JSON.stringify(bundle.manifest, null, 2)),
              }),
              blob = new Blob([bytes.slice()], { type: 'application/zip' });
            download(blob, d.title.replace(/[\\/:*?"<>|]/g, '_') + '-export.zip');
          },
        },
        'Export portable bundle',
      ),

      d.provenance &&
        h(
          'button',
          {
            type: 'button',
            onClick: () => {
              const source = d.provenance!;
              const blob = new Blob([source.source], { type: 'text/markdown;charset=utf-8' });
              download(blob, source.path.split('/').at(-1) || 'Original.md');
            },
          },
          'Download original Markdown',
        ),

      h(
        'button',
        {
          type: 'button',
          onClick: () => {
            download(
              new Blob([documentMarkdown(d, props.context)], { type: 'text/markdown' }),
              d.title + '.md',
            );
          },
        },
        'Export Markdown',
      ),
      !props.readonly &&
        h(
          React.Fragment,
          null,
          h(
            'button',
            { type: 'button', disabled: !props.canUndo || props.busy, onClick: props.undo },
            'Undo',
          ),
          h(
            'button',
            { type: 'button', disabled: !props.canRedo || props.busy, onClick: props.redo },
            'Redo',
          ),
          h(
            'button',
            {
              type: 'button',
              onClick: () => {
                setAdvanced(!advanced);
              },
            },
            'Document settings',
          ),
        ),
    ),
    exportError && h('p', { role: 'alert' }, exportError),
    props.readonly
      ? h('h1', null, d.title)
      : h('input', {
          className: 'document-title',
          'aria-label': 'Page title',
          value: d.title,
          onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
            props.edit({ ...d, title: e.target.value }),
        }),
    h(
      'section',
      { className: 'document-properties', 'aria-label': 'Page properties' },
      Object.entries(d.properties).map(([name, value]) =>
        h(
          'label',
          { key: name },
          h('span', null, name),
          props.readonly
            ? h('output', null, formatFormula(value))
            : h('input', {
                'aria-label': name,
                value: formatFormula(value),
                onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
                  props.operate([
                    {
                      kind: 'set-property',
                      property: name,
                      value:
                        typeof value === 'number'
                          ? Number(e.target.value)
                          : typeof value === 'boolean'
                            ? e.target.value === 'true'
                            : e.target.value,
                    },
                  ]),
              }),
        ),
      ),
    ),
    advanced &&
      !props.readonly &&
      h(DocumentSettings, { props, onClose: () => setAdvanced(false) }),
    h(
      'div',
      { className: 'document-blocks' },
      d.blocks.map((block, index) =>
        h(Block, {
          key: block.id,
          block,
          props,
          replace,
          convert: (type: BlockType) => add(type, block),
          move: (delta: number) => {
            const blocks = [...d.blocks],
              i = index + delta;
            if (i < 0 || i >= blocks.length) return;
            [blocks[index], blocks[i]] = [blocks[i]!, blocks[index]!];
            props.edit({ ...d, blocks });
          },
        }),
      ),
    ),
    !props.readonly &&
      h(
        'div',
        { className: 'insert-block' },
        h(
          'button',
          { type: 'button', onClick: () => setAdding(!adding), 'aria-expanded': adding },
          '+ Insert block',
        ),
        adding &&
          h(
            'div',
            { className: 'block-picker', role: 'menu' },
            BLOCK_TYPES.map((type) =>
              h(
                'button',
                { key: type, type: 'button', role: 'menuitem', onClick: () => add(type) },
                labels[type],
              ),
            ),
          ),
      ),
    !props.readonly &&
      !!d.trash?.length &&
      h(
        'details',
        null,
        h('summary', null, 'Deleted blocks (' + d.trash.length + ')'),
        d.trash.map((b) =>
          h(
            'button',
            {
              key: b.id,
              type: 'button',
              onClick: () => props.operate([{ kind: 'restore-block', id: b.id }]),
            },
            'Restore ' + (b.text || labels[b.type]),
          ),
        ),
      ),
  );
}
function RichText({
  block,
  readonly,
  onChange,
  onSlash,
  open,
  props,
}: {
  props: DocumentSurfaceProps;
  block: DocumentBlock;
  readonly: boolean;
  onChange: (text: string, rich: RichNode) => void;
  onSlash: () => void;
  open: (path: string) => void;
}) {
  const host = React.useRef<HTMLDivElement>(null),
    editor = React.useRef<Editor | null>(null),
    callbacks = React.useRef({ onChange, onSlash });
  callbacks.current = { onChange, onSlash };
  const refreshers = React.useRef(new Set<() => void>()),
    runtime = React.useRef<InlineAtomRuntime>(null!),
    [inlineSource, setInlineSource] = React.useState(''),
    [inlineAction, setInlineAction] = React.useState(''),
    [atomError, setAtomError] = React.useState('');
  runtime.current = {
    property: documentContext(props.document, {}, props.context),
    actionState: (id) => {
      const action = props.document.actions.find((a) => a.id === id);
      if (!action)
        return { label: 'Missing action', disabled: true, hint: 'Action no longer exists' };
      let disabled = !props.writable || props.busy || !!action.form;
      let hint = action.form ? 'Submit this action through its form' : undefined;
      try {
        if (
          action.disabled &&
          formula(action.disabled, { property: runtime.current.property, now: formulaClockNow() })
        )
          disabled = true;
      } catch (e) {
        disabled = true;
        hint = (e as Error).message;
      }
      return { label: action.label, disabled, hint };
    },
    action: async (id) => {
      try {
        const action = props.document.actions.find((a) => a.id === id);
        if (!action) throw Error('Action not found');
        const trash = action.operations.some((op) => op.kind.startsWith('trash-'));
        if (trash && !confirm('Move these items to recoverable trash?')) return;
        await props.run(id, {}, trash);
        setAtomError('');
      } catch (e) {
        setAtomError((e as Error).message);
      }
    },
  };
  React.useEffect(() => {
    for (const refresh of refreshers.current) refresh();
  });

  React.useEffect(() => {
    if (!host.current) return;
    const e = new Editor({
      element: host.current,
      extensions: [
        StarterKit.configure({ link: { openOnClick: false } }),
        TableKit.configure({ table: { resizable: true, cellMinWidth: 70 } }),
        NativeTableAlignment,
        ...inlineDocumentAtoms(() => runtime.current, refreshers.current),
      ],
      editable: !readonly,
      content: block.rich ?? {
        type: 'doc',
        content: [
          { type: 'paragraph', content: block.text ? [{ type: 'text', text: block.text }] : [] },
        ],
      },
      editorProps: {
        attributes: {
          'aria-label': labels[block.type] + ' content',
          role: 'textbox',
          'aria-multiline': 'true',
        },
        handleKeyDown: (_view, event) => {
          if (event.key === '/' && !readonly && e.isEmpty) {
            callbacks.current.onSlash();
            return true;
          }
          return false;
        },
      },
      onUpdate: ({ editor: e }) => callbacks.current.onChange(e.getText(), e.getJSON() as RichNode),
    });
    editor.current = e;
    return () => {
      e.destroy();
      editor.current = null;
    };
  }, []);
  React.useEffect(() => {
    editor.current?.setEditable(!readonly, false);
  }, [readonly]);
  React.useEffect(() => {
    const e = editor.current;
    if (!e) return;
    const content = block.rich ?? {
      type: 'doc',
      content: [
        { type: 'paragraph', content: block.text ? [{ type: 'text', text: block.text }] : [] },
      ],
    };
    if (JSON.stringify(e.getJSON()) !== JSON.stringify(content))
      e.commands.setContent(content, { emitUpdate: false });
  }, [block.rich, block.text]);
  const insertAtom = (type: 'inlineFormula' | 'inlineButton') => {
    const attrs =
      type === 'inlineFormula'
        ? { expression: inlineSource }
        : {
            action: inlineAction,
            label: props.document.actions.find((a) => a.id === inlineAction)?.label ?? '',
          };
    editor.current
      ?.chain()
      .focus()
      .insertContent({ type, attrs: { id: crypto.randomUUID(), ...attrs } })
      .run();
  };
  return h(
    'div',
    { className: 'rich-text-container' },
    !readonly &&
      h(
        'details',
        { className: 'inline-atom-tools' },
        h('summary', null, 'Inline formula / button'),
        h(
          'label',
          null,
          'Inline formula expression',
          h('input', {
            'aria-label': 'Inline formula expression',
            value: inlineSource,
            onChange: (e: React.ChangeEvent<HTMLInputElement>) => setInlineSource(e.target.value),
          }),
        ),
        h(
          'button',
          {
            type: 'button',
            disabled: !inlineSource.trim(),
            onClick: () => insertAtom('inlineFormula'),
          },
          'Insert inline formula',
        ),
        h(
          'label',
          null,
          'Inline action',
          h(
            'select',
            {
              'aria-label': 'Inline action',
              value: inlineAction,
              onChange: (e: React.ChangeEvent<HTMLSelectElement>) =>
                setInlineAction(e.target.value),
            },
            h('option', { value: '' }, 'Choose action'),
            props.document.actions
              .filter((a) => !a.form)
              .map((a) => h('option', { key: a.id, value: a.id }, a.label)),
          ),
        ),
        h(
          'button',
          { type: 'button', disabled: !inlineAction, onClick: () => insertAtom('inlineButton') },
          'Insert inline button',
        ),
      ),
    atomError && h('p', { role: 'alert' }, atomError),
    h('div', {
      className: 'block-rich-text',
      ref: host,
      onClick: (event: React.MouseEvent) => {
        const link = (event.target as Element).closest('a[href]');
        if (link) {
          event.preventDefault();
          const target = link.getAttribute('href');
          if (target) open(target);
        }
      },
    }),
  );
}
function excalidrawScene(source: string): { type: 'excalidraw'; elements: unknown[] } | null {
  try {
    const parsed = JSON.parse(source) as { type?: unknown; elements?: unknown };
    return parsed?.type === 'excalidraw' && Array.isArray(parsed.elements)
      ? { type: 'excalidraw', elements: parsed.elements }
      : null;
  } catch {
    return null;
  }
}
function DiagramPreview({ block: b }: { block: DocumentBlock }) {
  const [svg, setSvg] = React.useState('');
  const [error, setError] = React.useState('');
  const [Drawing, setDrawing] = React.useState<React.ComponentType<Record<string, unknown>> | null>(
    null,
  );
  const scene = b.diagram === 'excalidraw' ? excalidrawScene(b.text ?? '') : null;
  React.useEffect(() => {
    if (b.diagram !== 'mermaid') return;
    let cancel = false;
    void import('mermaid').then(async ({ default: mermaid }) => {
      mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', fontFamily: 'inherit' });
      try {
        const drawn = await mermaid.render(
          'doc-diagram-' + b.id.replace(/[^A-Za-z0-9_-]/g, ''),
          b.text?.trim() ? b.text : 'graph LR\n  A --> B',
        );
        if (!cancel)
          setSvg(drawn.svg.replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, ''));
        if (!cancel) setError('');
      } catch (e) {
        if (!cancel) {
          setSvg('');
          setError((e as Error).message || 'This diagram could not be drawn.');
        }
      }
    });
    return () => {
      cancel = true;
    };
  }, [b.diagram, b.id, b.text]);
  React.useEffect(() => {
    if (b.diagram !== 'excalidraw' || !excalidrawScene(b.text ?? '')) return;
    let cancel = false;
    void import('@excalidraw/excalidraw').then((mod) => {
      const loaded = (mod as { Excalidraw?: React.ComponentType<Record<string, unknown>> }).Excalidraw;
      if (!cancel && loaded) setDrawing(() => loaded);
    });
    return () => {
      cancel = true;
    };
  }, [b.diagram, b.text]);
  if (b.diagram === 'excalidraw' && scene && Drawing)
    return h(
      'div',
      {
        className: 'document-diagram',
        'data-diagram': 'excalidraw',
        style: { height: 280 },
      },
      h(Drawing, {
        initialData: { elements: scene.elements, scrollToContent: true },
        viewModeEnabled: true,
        zenModeEnabled: true,
      }),
    );
  if (b.diagram === 'mermaid' && svg)
    return h('div', {
      className: 'document-diagram',
      'data-diagram': 'mermaid',
      role: 'img',
      'aria-label': 'Mermaid diagram',
      dangerouslySetInnerHTML: { __html: svg },
    });
  return h(
    'div',
    { className: 'document-diagram', 'data-diagram': b.diagram ?? 'diagram' },
    error && h('p', { role: 'alert' }, error),
    h('pre', null, b.text || 'Empty diagram'),
  );
}
function Block({
  block: b,
  props,
  replace,
  convert,
  move,
}: {
  block: DocumentBlock;
  props: DocumentSurfaceProps;
  replace: (b: DocumentBlock) => void;
  convert: (t: BlockType) => void;
  move: (d: number) => void;
}): React.ReactElement | null {
  const [settings, setSettings] = React.useState(false),
    [slash, setSlash] = React.useState(false),
    [draft, setDraft] = React.useState(''),
    [error, setError] = React.useState('');
  const state = documentBlockState(props.document, b, {}, props.context);
  if (b.type !== 'form' && props.readonly && !state.visible)
    return state.error ? h('aside', { role: 'alert' }, state.error) : null;
  if (b.type !== 'form' && state.disabled) props = { ...props, writable: false };
  const p = props.document,
    resolve = documentContext(p, {}, props.context),
    set = (patch: Partial<DocumentBlock>) => replace({ ...b, ...patch });
  const nested = () =>
    (b.children ?? []).map((child, index) =>
      h(Block, {
        key: child.id,
        block: child,
        props,
        replace,
        convert: (type) => replace({ ...child, type }),
        move: (delta) => {
          const children = [...(b.children ?? [])],
            to = index + delta;
          if (to < 0 || to >= children.length) return;
          [children[index], children[to]] = [children[to]!, children[index]!];
          set({ children });
        },
      }),
    );
  let content: React.ReactNode;
  switch (b.type) {
    case 'divider':
      content = h('hr');
      break;
    case 'paragraph':
    case 'heading':
    case 'bullet':
    case 'task':
    case 'callout':
    case 'toggle':
      content = h(
        b.type === 'heading' ? 'h' + (b.level ?? 2) : b.type === 'toggle' ? 'details' : 'div',
        { className: 'block-' + b.type, ...(b.type === 'toggle' ? { open: !b.collapsed } : {}) },
        b.type === 'toggle' && h('summary', null, b.text || 'Details'),
        b.type === 'task' &&
          h('input', {
            type: 'checkbox',
            'aria-label': 'Complete task',
            checked: !!b.checked,
            disabled: props.readonly,
            onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
              set({ checked: e.target.checked }),
          }),
        (b.type !== 'toggle' || b.rich || !b.children?.length) &&
          h(RichText, {
            props,
            block: b,
            readonly: props.readonly,
            onChange: (text, rich) => set({ text, rich }),
            onSlash: () => setSlash(true),
            open: props.open,
          }),
        b.type !== 'heading' && nested(),
      );
      break;
    case 'formula': {
      const cached = props.formulaResults?.['formula:' + props.document.id + ':' + b.id];
      let value = cached?.text;
      if (value === undefined) {
        try {
          value = formatFormula(
            formula(b.expression ?? '', { property: resolve, now: formulaClockNow() }),
          );
        } catch (e) {
          value = '⚠ ' + (e as Error).message;
        }
      }
      content = h(
        'div',
        { className: 'formula-value' },
        b.property && h('span', null, b.property + ': '),
        h(
          'output',
          {
            'aria-label': b.property || 'Formula result',
            'data-subscription': cached?.identity ?? '',
          },
          value,
        ),
      );
      break;
    }
    case 'control':
      content = h(Control, { block: b, props });
      break;
    case 'button':
      content = h(ActionButton, { block: b, props });
      break;
    case 'form':
      content = h(DocumentForm, { block: b, props });
      break;
    case 'image': {
      const url = props.assetUrls[b.url ?? ''] ?? componentUrl(b.url ?? '', true);
      content = h(
        'figure',
        null,
        url
          ? h('img', { src: url, alt: b.text ?? '', loading: 'lazy' })
          : h('p', null, 'Choose an image URL or vault attachment.'),
        b.text && h('figcaption', null, b.text),
      );
      break;
    }
    case 'link':
      content = h(
        'a',
        {
          href: componentUrl(b.url ?? '') || '#',
          onClick: (e: React.MouseEvent) => {
            if (!componentUrl(b.url ?? '')) {
              e.preventDefault();
              if (b.url) props.open(b.url);
            }
          },
          target: componentUrl(b.url ?? '') ? '_blank' : undefined,
          rel: 'noopener noreferrer',
        },
        b.text || b.url || 'Configure a link',
      );
      break;
    case 'database': {
      const path = p.bindings[b.binding ?? ''];
      content = path
        ? h(DatabaseMount, {
            path,
            readonly: props.readonly,
            mount: props.mountDatabase,
            block: b,
            props,
          })
        : h('p', null, 'Bind a database in block settings.');
      break;
    }
    case 'map':
    case 'chart':
      content = h(DataVisual, { block: b, props });
      break;
    case 'html':
      content = h(HtmlBlock, { block: b, props });
      break;
    case 'component':
      content = h(CustomComponent, { block: b, props });
      break;
    case 'diagram':
      content = h(
        React.Fragment,
        null,
        h(DiagramPreview, { block: b }),
        !props.readonly &&
          h('textarea', {
            'aria-label': 'Diagram source',
            value: b.text ?? '',
            spellCheck: false,
            rows: 6,
            onChange: (e: React.ChangeEvent<HTMLTextAreaElement>) => set({ text: e.target.value }),
          }),
      );
      break;
    case 'columns':
      content = h('div', { className: 'document-columns' }, nested());
      break;
  }
  return h(
    'section',
    { className: 'document-block block-type-' + b.type, 'data-block-id': b.id },
    !props.readonly &&
      h(
        'details',
        { className: 'block-handle' },
        h('summary', { 'aria-label': 'Block actions' }, '⋮⋮'),
        h(
          'button',
          {
            type: 'button',
            onClick: () => {
              setDraft(JSON.stringify(b, null, 2));
              setSettings(!settings);
            },
          },
          'Settings',
        ),
        h('button', { type: 'button', onClick: () => move(-1) }, 'Move up'),
        h('button', { type: 'button', onClick: () => move(1) }, 'Move down'),
        h(
          'button',
          {
            type: 'button',
            onClick: () =>
              props.operate([{ kind: 'append-block', block: { ...b, id: crypto.randomUUID() } }]),
          },
          'Duplicate',
        ),
        h(
          'button',
          { type: 'button', onClick: () => props.operate([{ kind: 'trash-block', id: b.id }]) },
          'Delete block',
        ),
      ),
    content,
    !['paragraph', 'bullet', 'task', 'callout', 'toggle', 'columns', 'form'].includes(b.type) &&
      nested(),
    slash &&
      !props.readonly &&
      h(
        'div',
        { className: 'block-picker', role: 'menu', 'aria-label': 'Slash commands' },
        BLOCK_TYPES.map((type) =>
          h(
            'button',
            {
              key: type,
              type: 'button',
              role: 'menuitem',
              onClick: () => {
                convert(type);
                setSlash(false);
              },
            },
            labels[type],
          ),
        ),
        h('button', { type: 'button', onClick: () => setSlash(false) }, 'Cancel'),
      ),
    !props.readonly &&
      (b.visibleWhen || b.disabledWhen) &&
      h(
        'small',
        { className: 'block-rule-hint' },
        state.error ||
          (!state.visible
            ? 'Hidden in Read mode'
            : state.disabled
              ? 'Disabled by condition'
              : 'Conditional block'),
      ),
    settings &&
      !props.readonly &&
      h(BlockSettings, {
        block: b,
        props,
        save: (next) => {
          const document = applyDocumentOperations(props.document, [
            { kind: 'update-block', block: next },
          ]);
          if (next.type === 'form' && next.action)
            document.actions = document.actions.map((a) =>
              a.id === next.action ? { ...a, form: next.id } : a,
            );
          parseDocument(JSON.stringify(document));
          props.edit(document);
          setSettings(false);
        },
      }),
  );
}

function ControlInput({
  block: b,
  props,
  value,
  disabled,
  onChange,
}: {
  block: DocumentBlock;
  props: DocumentSurfaceProps;
  value: FormulaValue;
  disabled: boolean;
  onChange: (v: FormulaValue) => void;
}) {
  let options: { value: string; label: string }[] = [],
    optionError = '';
  try {
    options = controlOptions(props.document, b, props.databases);
  } catch (e) {
    optionError = (e as Error).message;
  }
  const multiple = b.control === 'multi-select' || b.control === 'records',
    select = ['select', 'multi-select', 'record', 'records'].includes(b.control ?? ''),
    selected = (Array.isArray(value) ? value : [value]).filter(
      (v): v is string => typeof v === 'string' && !!v,
    ),
    missing = select ? selected.filter((v) => !options.some((o) => o.value === v)) : [];
  const attrs = { id: 'control-' + b.id, 'aria-label': b.text || b.property || b.id, disabled };
  return h(
    React.Fragment,
    null,
    select
      ? h(
          'select',
          {
            ...attrs,
            multiple,
            value: multiple ? selected : formatFormula(value),
            onChange: (e: React.ChangeEvent<HTMLSelectElement>) =>
              onChange(
                multiple ? Array.from(e.target.selectedOptions, (o) => o.value) : e.target.value,
              ),
          },
          !multiple && h('option', { value: '' }, 'Choose…'),
          missing.map((v) =>
            h('option', { key: v, value: v, disabled: true }, 'Missing selection: ' + v),
          ),
          options.map((o) => h('option', { key: o.value, value: o.value }, o.label)),
        )
      : h('input', {
          ...attrs,
          type: b.control ?? 'text',
          ...(b.control === 'checkbox'
            ? { checked: value === true }
            : { value: formatFormula(value) }),
          min:
            b.control === 'date' ? b.minDate : (b.min ?? (b.control === 'range' ? 0 : undefined)),
          max:
            b.control === 'date' ? b.maxDate : (b.max ?? (b.control === 'range' ? 100 : undefined)),
          step: b.step ?? (['number', 'range'].includes(b.control ?? '') ? 'any' : undefined),
          onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
            onChange(
              b.control === 'checkbox'
                ? e.target.checked
                : ['number', 'range'].includes(b.control ?? '')
                  ? e.target.value === ''
                    ? null
                    : Number(e.target.value)
                  : e.target.value,
            ),
        }),
    multiple &&
      h('button', { type: 'button', disabled, onClick: () => onChange([]) }, 'Clear selection'),
    (missing.length > 0 || optionError) &&
      h(
        'small',
        { role: 'alert' },
        optionError || 'A selected record/option is missing. Choose a replacement or clear it.',
      ),
  );
}
function Control({ block: b, props }: { block: DocumentBlock; props: DocumentSurfaceProps }) {
  const name = b.property ?? b.id,
    stored =
      props.document.properties[name] ??
      (b.control === 'checkbox'
        ? false
        : ['multi-select', 'records'].includes(b.control ?? '')
          ? []
          : ''),
    [draft, setDraft] = React.useState<FormulaValue>(stored),
    [error, setError] = React.useState('');
  const serialized = JSON.stringify(stored);
  React.useEffect(() => {
    setDraft(stored);
    setError('');
  }, [serialized]);
  return h(
    'div',
    { className: 'document-control' },
    h('label', { htmlFor: 'control-' + b.id }, b.text || name),
    h(ControlInput, {
      block: b,
      props,
      value: draft,
      disabled: !props.writable || props.busy,
      onChange: (value) => {
        setDraft(value);
        const error = validateControlValue(props.document, b, value, props.databases);
        setError(error ?? '');
        if (!error) props.operate([{ kind: 'set-property', property: name, value }]);
      },
    }),
    error && h('small', { role: 'alert' }, error + ' This value has not been saved.'),
  );
}
function ActionButton({
  block: b,
  props,
  input = {},
}: {
  block: DocumentBlock;
  props: DocumentSurfaceProps;
  input?: Record<string, FormulaValue>;
}) {
  const [confirm, setConfirm] = React.useState(false),
    [error, setError] = React.useState('');
  const a = props.document.actions.find((a) => a.id === b.action);
  let disabled = !props.writable || props.busy || !a;
  try {
    if (a?.disabled)
      disabled ||= !!formula(a.disabled, {
        now: formulaClockNow(),
        property: documentContext(props.document, input, props.context),
      });
  } catch {
    disabled = true;
  }
  const destructive = a?.operations.some((op) => op.kind.startsWith('trash-'));
  return h(
    'span',
    { className: 'action-button' },
    h(
      'button',
      {
        type: 'button',
        disabled,
        onClick: async () => {
          if (destructive && !confirm) {
            setConfirm(true);
            return;
          }
          try {
            await props.run(b.action ?? '', input, !!destructive);
            setError('');
            setConfirm(false);
          } catch (e) {
            setError((e as Error).message);
          }
        },
      },
      confirm ? 'Confirm move to trash' : b.text || a?.label || 'Choose action',
    ),
    confirm && h('button', { type: 'button', onClick: () => setConfirm(false) }, 'Cancel'),
    error && h('span', { role: 'alert' }, error),
  );
}
function DocumentForm({ block: b, props }: { block: DocumentBlock; props: DocumentSurfaceProps }) {
  const [draft, setDraft] = React.useState<Record<string, FormulaValue>>({}),
    [submitted, setSubmitted] = React.useState(false),
    [status, setStatus] = React.useState('');
  const values = Object.fromEntries(
    (b.children ?? [])
      .filter((c) => c.type === 'control')
      .map((c) => [
        c.property ?? c.id,
        c.control === 'checkbox'
          ? false
          : ['records', 'multi-select'].includes(c.control ?? '')
            ? []
            : null,
      ]),
  );
  Object.assign(values, draft);
  const result = validateDocumentForm(props.document, b.id, values, props.databases),
    state = documentBlockState(props.document, b, values, props.context);
  if (!state.visible) return state.error ? h('p', { role: 'alert' }, state.error) : null;
  return h(
    'form',
    {
      className: 'document-form',
      noValidate: true,
      onSubmit: async (e: React.FormEvent) => {
        e.preventDefault();
        setSubmitted(true);
        if (result.errors.length) {
          setStatus('Please correct the fields below.');
          return;
        }
        try {
          await props.run(b.action ?? '', values, false, b.id);
          setStatus('Submitted');
        } catch (e) {
          setStatus((e as Error).message);
        }
      },
    },
    h('h3', null, b.text || 'Form'),
    (b.children ?? [])
      .filter((c) => c.type === 'control')
      .map((c) => {
        const childState = documentBlockState(props.document, c, values, props.context),
          error = result.errors.find((e) => e.id === c.id)?.message;
        if (!childState.visible)
          return childState.error ? h('p', { key: c.id, role: 'alert' }, childState.error) : null;
        return h(
          'div',
          { key: c.id, className: 'document-form-field' },
          h('label', null, (c.text || c.property) + (c.required === false ? '' : ' *')),
          h(ControlInput, {
            block: c,
            props,
            value: values[c.property ?? c.id] ?? null,
            disabled: !props.writable || props.busy || state.disabled || childState.disabled,
            onChange: (value) => setDraft({ ...draft, [c.property ?? c.id]: value }),
          }),
          submitted && error && h('small', { role: 'alert' }, error),
        );
      }),
    h(
      'button',
      { type: 'submit', disabled: !props.writable || props.busy || state.disabled },
      'Submit',
    ),
    h('p', { role: 'status' }, status),
  );
}
function DatabaseMount({
  path,
  readonly,
  mount,
  block,
  props,
}: {
  block: DocumentBlock;
  props: DocumentSurfaceProps;
  path: string;
  readonly: boolean;
  mount: DocumentSurfaceProps['mountDatabase'];
}) {
  const host = React.useRef<HTMLDivElement>(null),
    mounted = React.useRef<ReturnType<DocumentSurfaceProps['mountDatabase']> | null>(null);
  const values = {
      ...props.context,
      ...Object.fromEntries(
        evaluateDocument(props.document, props.context).map((v) => [v.name, v.value ?? null]),
      ),
    },
    key = JSON.stringify({ filter: block.filter, values });
  React.useEffect(() => {
    if (!host.current) return;
    const handle = mount(host.current, path, readonly, {
      expression: block.filter ?? '',
      values,
      viewId: block.viewId,
    });
    mounted.current = handle;
    return () => {
      handle();
      mounted.current = null;
    };
  }, [path, readonly, mount, block.viewId]);
  React.useEffect(() => {
    mounted.current?.updateFilter?.({ expression: block.filter ?? '', values });
  }, [key]);
  return h('div', { ref: host, className: 'native-database-embed' });
}
function DataVisual({ block: b, props }: { block: DocumentBlock; props: DocumentSurfaceProps }) {
  const [selected, setSelected] = React.useState(''),
    path = props.document.bindings[b.binding ?? ''],
    db = props.databases[path ?? ''];
  if (!db) return h('p', null, 'Bind a database to render this ' + b.type + '.');
  const evalCell = databaseEvaluator((p) => props.databases[p] ?? null),
    title = db.properties.find((p) => p.type === 'title')!,
    filtered = documentViewRows(props.document, b, props.databases),
    rows = filtered.rows.slice(0, 500),
    column = (pattern: RegExp) => db.properties.find((p) => pattern.test(p.name));
  if (filtered.error) return h('p', { role: 'alert' }, filtered.error);
  const label = (r: DbRow) => formatFormula(evalCell(path!, db, r, title.id).value);
  if (b.type === 'chart') {
    const value =
        db.properties.find((p) => p.id === b.property) ??
        db.properties.find((p) => p.type === 'number' || p.type === 'formula'),
      numbers = rows.map((r) => ({
        row: r,
        value: Number(value ? evalCell(path!, db, r, value.id).value : 0) || 0,
      })),
      max = Math.max(1, ...numbers.map((n) => Math.abs(n.value)));
    return h(
      'figure',
      { className: 'document-chart' },
      h('figcaption', null, b.text || value?.name || 'Chart'),
      numbers
        .slice(0, 50)
        .map((n) =>
          h(
            'div',
            { key: n.row.id },
            h('span', null, label(n.row)),
            h('meter', { min: 0, max, value: Math.max(0, n.value) }, String(n.value)),
            h('output', null, n.value),
          ),
        ),
    );
  }
  const lat = column(/^(latitude|lat)$/i),
    lng = column(/^(longitude|lng|lon)$/i),
    points = rows.flatMap((row) => {
      const latValue = lat ? evalCell(path!, db, row, lat.id).value : null,
        lonValue = lng ? evalCell(path!, db, row, lng.id).value : null,
        y = latValue === null || latValue === '' ? NaN : Number(latValue),
        x = lonValue === null || lonValue === '' ? NaN : Number(lonValue);
      return Number.isFinite(x) && Number.isFinite(y) ? [{ row, x, y }] : [];
    }),
    minX = Math.min(...points.map((p) => p.x)),
    maxX = Math.max(...points.map((p) => p.x)),
    minY = Math.min(...points.map((p) => p.y)),
    maxY = Math.max(...points.map((p) => p.y));
  const row = filtered.rows.find((r) => r.id === selected);
  return h(
    'figure',
    { className: 'document-map' },
    h('figcaption', null, b.text || 'Places'),
    points.length
      ? h(GeographicMap, {
          points: points.map((p) => ({ id: p.row.id, lat: p.y, lng: p.x, label: label(p.row) })),
          selected,
          onSelect: setSelected,
        })
      : h('p', null, 'Add Latitude and Longitude numeric columns.'),
    row &&
      h(
        'aside',
        { className: 'map-place-card' },
        h('h3', null, label(row)),
        (() => {
          const photo = column(/photo|image|cover/i),
            raw = photo ? evalCell(path!, db, row, photo.id).value : null,
            url = Array.isArray(raw) ? String(raw[0] ?? '') : String(raw ?? '');
          const safe = props.assetUrls[url] ?? componentUrl(url, true);
          return safe ? h('img', { src: safe, alt: label(row) }) : null;
        })(),
        db.properties.map((p) =>
          h(
            'p',
            { key: p.id },
            h('strong', null, p.name + ': '),
            formatFormula(evalCell(path!, db, row, p.id).value),
          ),
        ),
        row.page &&
          h('button', { type: 'button', onClick: () => props.open(row.page!) }, 'Open place'),
        b.action &&
          h(ActionButton, {
            block: { ...b, type: 'button', text: 'Add to trip' },
            props,
            input: {
              rowId: row.id,
              ...Object.fromEntries(
                db.properties.map((p) => [p.name, evalCell(path!, db, row, p.id).value]),
              ),
            },
          }),
      ),
  );
}
function LibraryComponentMount({path,props}:{path:string;props:DocumentSurfaceProps}) {
  const host=React.useRef<HTMLDivElement>(null);
  React.useEffect(()=>{if(host.current&&props.mountComponent)return props.mountComponent(host.current,path);return undefined;},[path,props.mountComponent,props.hostPath]);
  return h('div',{ref:host,className:'native-component-embed'},!props.mountComponent&&h('button',{onClick:()=>props.open(path)},'Open component instance'));
}
function CustomComponent({
  block: b,
  props,
}: {
  block: DocumentBlock;
  props: DocumentSurfaceProps;
}) {
  if(b.instancePath) return b.disabled?h('aside',null,'Component disabled.'):h(LibraryComponentMount,{path:b.instancePath,props});
  const c = props.document.components.find((c) => c.id === b.component);
  if (!c) return h('p', null, 'Choose a reusable component.');
  try {
    if (b.disabled) return h('aside', null, 'Component disabled. ' + c.fallback);
    const source =
      b.componentVersion && b.componentVersion !== c.version
        ? c.previous?.find((v) => v.version === b.componentVersion)?.source
        : c.source;
    if (!source) throw Error('Requested component version is unavailable.');
    const resolve = documentContext(props.document, {}, { ...props.context, ...b.props });
    return h('div',{className:'custom-component','data-component-version':b.componentVersion??c.version},ComponentRenderer({
      source,resolve,assets:props.assetUrls,open:props.open,
      action:(action,label,key)=>h(ActionButton,{key,block:{id:b.id,type:'button',action,text:label},props}),
    }));
  } catch (e) {
    return h(
      'aside',
      { role: 'alert' },
      c.fallback || 'Component unavailable',
      h('small', null, (e as Error).message),
    );
  }
}
function HtmlBlock({ block: b, props }: { block: DocumentBlock; props: DocumentSurfaceProps }) {
  const frame = React.useRef<HTMLIFrameElement>(null),
    channel = React.useRef(crypto.randomUUID()),
    latest = React.useRef(props);
  latest.current = props;
  const source = React.useMemo(() => {
    const clean = DOMPurify.sanitize(b.source ?? '<p>Add HTML in block settings.</p>', {
      ADD_ATTR: ['data-ms-property', 'data-ms-input', 'data-ms-action'],
      FORBID_TAGS: ['script', 'iframe', 'form', 'object', 'embed', 'style'],
      FORBID_ATTR: ['style'],
    });
    const token = JSON.stringify(channel.current);
    return sandboxedHtml(
      '<style>body{font:15px system-ui;margin:12px;line-height:1.6}button,input,select{font:inherit;padding:10px;border-radius:6px}img{max-width:100%}</style>' +
        clean +
        `<script>(()=>{const channel=${token};let props={};function update(p,writable,theme){props=p;document.body.style.color=theme.ink;document.body.style.background=theme.background;document.querySelectorAll('[data-ms-action]').forEach(el=>el.disabled=!writable);document.querySelectorAll('[data-ms-property]').forEach(el=>{el.textContent=String(p[el.dataset.msProperty]??'')});parent.postMessage({channel,type:'height',height:Math.min(1200,document.body.scrollHeight+24)},'*')}window.addEventListener('message',e=>{if(e.source!==parent||e.data?.channel!==channel)return;if(e.data.type==='context')update(e.data.properties,e.data.writable,e.data.theme);if(e.data.type==='error')document.querySelector('[role=status]').textContent=e.data.error});document.addEventListener('click',e=>{const button=e.target.closest('[data-ms-action]');if(!button)return;const input={};document.querySelectorAll('[data-ms-input]').forEach(el=>{input[el.dataset.msInput]=el.type==='checkbox'?el.checked:el.type==='number'?Number(el.value):el.value});parent.postMessage({channel,type:'action',action:button.dataset.msAction,input},'*')});const status=document.createElement('p');status.setAttribute('role','status');document.body.append(status);parent.postMessage({channel,type:'ready'},'*');})();<\/script>`,
    );
  }, [b.source]);
  const send = React.useCallback(() => {
    const p = latest.current;
    frame.current?.contentWindow?.postMessage(
      {
        channel: channel.current,
        type: 'context',
        writable: p.writable,
        theme: {
          ink: getComputedStyle(document.documentElement).getPropertyValue('--ink'),
          background: getComputedStyle(document.documentElement).getPropertyValue('--stage'),
        },
        properties: Object.fromEntries(
          evaluateDocument(p.document, p.context).map((v) => [v.name, v.error ?? v.value]),
        ),
      },
      '*',
    );
  }, []);
  React.useEffect(() => {
    const listener = (e: MessageEvent) => {
      if (
        e.source !== frame.current?.contentWindow ||
        e.origin !== 'null' ||
        !e.data ||
        e.data.channel !== channel.current
      )
        return;
      const p = latest.current;
      if (e.data.type === 'ready') send();
      else if (
        e.data.type === 'height' &&
        typeof e.data.height === 'number' &&
        Number.isFinite(e.data.height)
      ) {
        frame.current!.style.height = Math.min(1200, Math.max(80, e.data.height)) + 'px';
      } else if (
        e.data.type === 'action' &&
        typeof e.data.action === 'string' &&
        p.document.actions.some((a) => a.id === e.data.action) &&
        p.writable
      ) {
        const a = p.document.actions.find((a) => a.id === e.data.action)!;
        if (a.operations.some((op) => op.kind.startsWith('trash-'))) {
          frame.current?.contentWindow?.postMessage(
            {
              channel: channel.current,
              type: 'error',
              error: 'Use a native button to confirm moving items to trash.',
            },
            '*',
          );
          return;
        }
        void p
          .run(e.data.action, e.data.input ?? {})
          .catch((error) =>
            frame.current?.contentWindow?.postMessage(
              { channel: channel.current, type: 'error', error: String(error) },
              '*',
            ),
          );
      }
    };
    window.addEventListener('message', listener);
    return () => window.removeEventListener('message', listener);
  }, [send]);
  React.useEffect(send, [props.document, send]);
  return h('iframe', {
    ref: frame,
    title: b.text || 'Interactive HTML block',
    sandbox: 'allow-scripts',
    referrerPolicy: 'no-referrer',
    srcDoc: source,
    className: 'document-html',
  });
}

function BlockSettings({
  block,
  props,
  save,
  formField = false,
}: {
  block: DocumentBlock;
  props: DocumentSurfaceProps;
  save: (b: DocumentBlock) => void;
  formField?: boolean;
}): React.ReactElement {
  const [b, set] = React.useState(block),
    [error, setError] = React.useState('');
  const field = (
    key:
      | 'text'
      | 'url'
      | 'property'
      | 'expression'
      | 'source'
      | 'recordLabel'
      | 'validate'
      | 'validationMessage'
      | 'visibleWhen'
      | 'disabledWhen'
      | 'filter'
      | 'viewId'
      | 'minDate'
      | 'maxDate',
    label: string,
    multiline = false,
  ) =>
    ['expression', 'validate', 'visibleWhen', 'disabledWhen', 'filter'].includes(key)
      ? h(FormulaEditor, {
          key,
          label,
          value: b[key] ?? '',
          onChange: (value) => set({ ...b, [key]: value }),
          props,
          rowBinding: key === 'filter' ? b.binding : undefined,
        })
      : h(
          'label',
          { key },
          label,
          h(multiline ? 'textarea' : 'input', {
            'aria-label': label,
            value: b[key] ?? '',
            onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
              set({
                ...b,
                [key]:
                  ['minDate', 'maxDate'].includes(key) && !e.target.value
                    ? undefined
                    : e.target.value,
              }),
          }),
        );
  const choose = (
    key: 'binding' | 'action' | 'component',
    label: string,
    options: { id: string; label: string }[],
  ) =>
    h(
      'label',
      { key },
      label,
      h(
        'select',
        {
          'aria-label': label,
          value: b[key] ?? '',
          onChange: (e: React.ChangeEvent<HTMLSelectElement>) =>
            set({ ...b, [key]: e.target.value }),
        },
        h('option', { value: '' }, 'Choose…'),
        options.map((o) => h('option', { key: o.id, value: o.id }, o.label)),
      ),
    );
  return h(
    'div',
    {
      className: 'block-settings',
      onSubmit: (e: React.FormEvent) => {
        e.preventDefault();
        try {
          validateBlock(b);
          save(b);
        } catch (err) {
          setError((err as Error).message);
        }
      },
    },
    h('h3', null, labels[b.type] + ' settings'),
    field('text', 'Label / text'),
    ['image', 'link'].includes(b.type) && field('url', 'URL or vault path'),
    ['formula', 'control', 'chart'].includes(b.type) &&
      field('property', b.type === 'chart' ? 'Value column ID' : 'Property name'),
    b.type === 'formula' &&
      h(
        React.Fragment,
        null,
        field('expression', 'Formula expression'),
        h(
          'p',
          null,
          'Use prop("Price"), prop("places.Count") or sum(prop("places.Cost")). Use stable column IDs to preserve references across renaming.',
        ),
      ),
    ['database', 'map', 'chart'].includes(b.type) &&
      choose(
        'binding',
        'Database binding',
        Object.keys(props.document.bindings).map((id) => ({ id, label: id })),
      ),
    ['button', 'form', 'map'].includes(b.type) &&
      choose(
        'action',
        'Action',
        props.document.actions.map((a) => ({ id: a.id, label: a.label })),
      ),
    b.type === 'toggle' &&
      h(
        'label',
        null,
        h('input', {
          type: 'checkbox',
          'aria-label': 'Initially collapsed',
          checked: !!b.collapsed,
          onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
            set({ ...b, collapsed: e.target.checked }),
        }),
        'Initially collapsed',
      ),
    b.type === 'control' &&
      h(
        React.Fragment,
        null,
        h(
          'label',
          null,
          'Control type',
          h(
            'select',
            {
              'aria-label': 'Control type',
              value: b.control ?? 'text',
              onChange: (e: React.ChangeEvent<HTMLSelectElement>) =>
                set({ ...b, control: e.target.value as DocumentBlock['control'] }),
            },
            [
              'text',
              'number',
              'checkbox',
              'date',
              'select',
              'multi-select',
              'range',
              'record',
              'records',
            ].map((type) => h('option', { key: type, value: type }, type)),
          ),
        ),
        h(
          'label',
          null,
          'Options (one per line)',
          h('textarea', {
            'aria-label': 'Control options',
            value: (b.options ?? []).join('\n'),
            onChange: (e: React.ChangeEvent<HTMLTextAreaElement>) =>
              set({ ...b, options: e.target.value.split('\n') }),
          }),
        ),
      ),
    b.type === 'control' &&
      h(
        React.Fragment,
        null,
        ['record', 'records'].includes(b.control ?? '') &&
          choose(
            'binding',
            'Record source',
            Object.keys(props.document.bindings).map((id) => ({ id, label: id })),
          ),
        field('recordLabel', 'Record label column ID'),
        h(
          'label',
          null,
          h('input', {
            type: 'checkbox',
            checked: b.required ?? formField,
            onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
              set({ ...b, required: e.target.checked }),
          }),
          'Required',
        ),
        ...(['min', 'max', 'step'] as const).map((key) =>
          h(
            'label',
            { key },
            key,
            h('input', {
              type: 'number',
              'aria-label': 'Control ' + key,
              value: b[key] ?? '',
              onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
                set({ ...b, [key]: e.target.value === '' ? undefined : Number(e.target.value) }),
            }),
          ),
        ),
        b.control === 'date' &&
          h(
            React.Fragment,
            null,
            field('minDate', 'Earliest date (YYYY-MM-DD)'),
            field('maxDate', 'Latest date (YYYY-MM-DD)'),
          ),
        field('validate', 'Validation formula'),
        field('validationMessage', 'Validation message'),
      ),
    field('visibleWhen', 'Visible when (formula)'),
    field('disabledWhen', 'Disabled when (formula)'),
    ['database', 'map', 'chart'].includes(b.type) &&
      h(
        React.Fragment,
        null,
        field('filter', 'View filter formula'),
        field('viewId', 'Saved view ID'),
      ),
    b.type === 'heading' &&
      h(
        'label',
        null,
        'Heading level',
        h(
          'select',
          {
            'aria-label': 'Heading level',
            value: b.level ?? 2,
            onChange: (e: React.ChangeEvent<HTMLSelectElement>) =>
              set({ ...b, level: Number(e.target.value) }),
          },
          [1, 2, 3].map((n) => h('option', { key: n, value: n }, n)),
        ),
      ),
    b.type === 'html' &&
      h(
        React.Fragment,
        null,
        field('source', 'HTML source', true),
        h(
          'p',
          null,
          'Bind text with data-ms-property="Total", inputs with data-ms-input="amount", buttons with data-ms-action="save". Scripts, network requests and direct page access are disabled.',
        ),
      ),
    b.type==='component'&&h('label',null,'Library instance',h('select',{
      'aria-label':'Library component instance',value:b.instancePath??'',
      onChange:(e:React.ChangeEvent<HTMLSelectElement>)=>set({...b,instancePath:e.target.value||undefined}),
    },h('option',{value:''},'Use a page-local component'),(props.availableComponentInstances??[]).map(path=>h('option',{key:path,value:path},path)))),
    b.type==='component'&&b.instancePath&&h('button',{type:'button',onClick:()=>props.open(b.instancePath!)},'Edit component instance'),
    b.type === 'component' && !b.instancePath &&
      choose(
        'component',
        'Reusable React component',
        props.document.components.map((c) => ({ id: c.id, label: c.name + ' v' + c.version })),
      ),
    b.type === 'component' && !b.instancePath &&
      h(
        React.Fragment,
        null,
        h(
          'label',
          null,
          'Component version',
          h(
            'select',
            {
              'aria-label': 'Component version',
              value: b.componentVersion ?? '',
              onChange: (e: React.ChangeEvent<HTMLSelectElement>) =>
                set({
                  ...b,
                  componentVersion: e.target.value ? Number(e.target.value) : undefined,
                }),
            },
            h('option', { value: '' }, 'Latest version'),
            [
              ...(props.document.components.find((c) => c.id === b.component)?.previous ?? []),
              ...props.document.components.filter((c) => c.id === b.component),
            ].map((c) => h('option', { key: c.version, value: c.version }, 'Version ' + c.version)),
          ),
        ),
        h(
          'label',
          null,
          h('input', {
            type: 'checkbox',
            checked: !!b.disabled,
            onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
              set({ ...b, disabled: e.target.checked }),
          }),
          'Disable component',
        ),
      ),
    ['columns', 'form'].includes(b.type) &&
      h(
        'div',
        null,
        h('p', null, 'Children: ' + (b.children?.length ?? 0)),
        (b.children ?? []).map((child) =>
          h(
            'details',
            { key: child.id },
            h('summary', null, child.text || child.property || child.type),
            h(BlockSettings, {
              block: child,
              props,
              formField: b.type === 'form',
              save: (next) =>
                set({ ...b, children: b.children!.map((c) => (c.id === next.id ? next : c)) }),
            }),
            h(
              'button',
              {
                type: 'button',
                onClick: () =>
                  set({ ...b, children: b.children!.filter((c) => c.id !== child.id) }),
              },
              'Remove field',
            ),
          ),
        ),
        h(
          'button',
          {
            type: 'button',
            onClick: () =>
              set({
                ...b,
                children: [
                  ...(b.children ?? []),
                  {
                    id: crypto.randomUUID(),
                    type: b.type === 'form' ? 'control' : 'paragraph',
                    text: b.type === 'form' ? 'Field' : '',
                    ...(b.type === 'form'
                      ? {
                          property: 'Field' + ((b.children?.length ?? 0) + 1),
                          control: 'text' as const,
                        }
                      : {}),
                  },
                ],
              }),
          },
          b.type === 'form' ? 'Add input field' : 'Add column',
        ),
      ),
    h(
      'details',
      null,
      h('summary', null, 'Advanced block JSON'),
      h('textarea', {
        'aria-label': 'Block JSON',
        rows: 8,
        defaultValue: JSON.stringify(b, null, 2),
        onBlur: (e: React.FocusEvent<HTMLTextAreaElement>) => {
          try {
            const next = JSON.parse(e.target.value);
            if (next.id !== block.id) throw Error('Keep the existing ID.');
            set(next);
            setError('');
          } catch (err) {
            setError((err as Error).message);
          }
        },
      }),
    ),
    error && h('p', { role: 'alert' }, error),
    h(
      'button',
      {
        type: 'button',
        onClick: () => {
          try {
            validateBlock(b);
            save(b);
          } catch (e) {
            setError((e as Error).message);
          }
        },
      },
      'Save block',
    ),
  );
}
function DocumentSettings({
  props,
  onClose,
}: {
  props: DocumentSurfaceProps;
  onClose: () => void;
}) {
  const [d, set] = React.useState(props.document),
    [name, setName] = React.useState(''),
    [binding, setBinding] = React.useState(''),
    [path, setPath] = React.useState(props.availableDatabases[0] ?? ''),
    [error, setError] = React.useState('');
  const [action, setAction] = React.useState({
    id: '',
    label: '',
    target: '',
    kind: 'set-property',
    property: '',
    expression: '',
    value: '',
  });
  const [component, setComponent] = React.useState({
    id: '',
    name: '',
    source: '<Card><Heading>My component</Heading><Value property="Total" /></Card>',
  });
  return h(
    'section',
    { className: 'document-settings' },
    h('h2', null, 'Page settings'),
    h(
      'fieldset',
      null,
      h('legend', null, 'Properties'),
      Object.entries(d.properties).map(([key, value]) =>
        h(
          'label',
          { key },
          key,
          h('input', {
            value: formatFormula(value),
            'aria-label': 'Property ' + key,
            onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
              set({
                ...d,
                properties: {
                  ...d.properties,
                  [key]: typeof value === 'number' ? Number(e.target.value) : e.target.value,
                },
              }),
          }),
        ),
      ),
      h('input', {
        'aria-label': 'New property name',
        placeholder: 'Property name',
        value: name,
        onChange: (e: React.ChangeEvent<HTMLInputElement>) => setName(e.target.value),
      }),
      h(
        'button',
        {
          type: 'button',
          onClick: () => {
            if (name.trim()) {
              set({ ...d, properties: { ...d.properties, [name.trim()]: '' } });
              setName('');
            }
          },
        },
        'Add property',
      ),
    ),
    h(
      'fieldset',
      null,
      h('legend', null, 'Connected databases'),
      Object.entries(d.bindings).map(([alias, path]) =>
        h(
          'p',
          { key: alias },
          alias + ' → ' + path,
          h(
            'button',
            {
              type: 'button',
              onClick: () => {
                const bindings = { ...d.bindings };
                delete bindings[alias];
                set({ ...d, bindings });
              },
            },
            'Remove',
          ),
        ),
      ),
      h('input', {
        'aria-label': 'Binding name',
        placeholder: 'places',
        value: binding,
        onChange: (e: React.ChangeEvent<HTMLInputElement>) => setBinding(e.target.value),
      }),
      h(
        'select',
        {
          'aria-label': 'Bound database',
          value: path,
          onChange: (e: React.ChangeEvent<HTMLSelectElement>) => setPath(e.target.value),
        },
        props.availableDatabases.map((path) => h('option', { key: path, value: path }, path)),
      ),
      h(
        'button',
        {
          type: 'button',
          disabled: !path || !binding,
          onClick: () => {
            set({ ...d, bindings: { ...d.bindings, [binding]: path } });
            setBinding('');
          },
        },
        'Connect database',
      ),
    ),
    h(
      'fieldset',
      null,
      h('legend', null, 'Actions and buttons'),
      d.actions.map((a) =>
        h(
          'p',
          { key: a.id },
          a.label + ' (' + a.id + ')',
          h(
            'button',
            {
              type: 'button',
              onClick: () => set({ ...d, actions: d.actions.filter((x) => x.id !== a.id) }),
            },
            'Remove',
          ),
        ),
      ),
      h('input', {
        'aria-label': 'Action ID',
        placeholder: 'log-set',
        value: action.id,
        onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
          setAction({ ...action, id: e.target.value }),
      }),
      h('input', {
        'aria-label': 'Action label',
        placeholder: 'Log set',
        value: action.label,
        onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
          setAction({ ...action, label: e.target.value }),
      }),
      h(
        'select',
        {
          'aria-label': 'Action target',
          value: action.target,
          onChange: (e: React.ChangeEvent<HTMLSelectElement>) =>
            setAction({
              ...action,
              target: e.target.value,
              kind: e.target.value ? 'create-row' : 'set-property',
            }),
        },
        h('option', { value: '' }, 'This page'),
        Object.values(d.bindings).map((path) => h('option', { key: path, value: path }, path)),
      ),
      h(
        'label',
        null,
        action.target ? 'Column ID' : 'Property',
        h('input', {
          'aria-label': 'Action property',
          value: action.property,
          onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
            setAction({ ...action, property: e.target.value }),
        }),
      ),
      h('input', {
        'aria-label': 'Action value',
        placeholder: 'Literal value',
        value: action.value,
        onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
          setAction({ ...action, value: e.target.value }),
      }),
      h('input', {
        'aria-label': 'Action expression',
        placeholder: 'Optional: prop("Input.amount")',
        value: action.expression,
        onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
          setAction({ ...action, expression: e.target.value }),
      }),
      h(
        'button',
        {
          type: 'button',
          disabled: !action.id || !action.property,
          onClick: () => {
            const op: DocumentOperation = action.target
              ? {
                  kind: 'create-row',
                  values: { [action.property]: action.value },
                  ...(action.expression
                    ? { expressions: { [action.property]: action.expression } }
                    : {}),
                }
              : {
                  kind: 'set-property',
                  property: action.property,
                  value: action.value,
                  ...(action.expression ? { expression: action.expression } : {}),
                };
            set({
              ...d,
              actions: [
                ...d.actions.filter((a) => a.id !== action.id),
                {
                  id: action.id,
                  label: action.label || action.id,
                  ...(action.target ? { target: action.target } : {}),
                  operations: [op],
                },
              ],
            });
          },
        },
        action.target ? 'Add create-record action' : 'Add property action',
      ),
    ),
    h(
      'fieldset',
      null,
      h('legend', null, 'Reusable React components'),
      d.components.map((c) =>
        h(
          'p',
          { key: c.id },
          c.name + ' v' + c.version,
          h(
            'button',
            {
              type: 'button',
              onClick: () => setComponent({ id: c.id, name: c.name, source: c.source }),
            },
            'Edit',
          ),
        ),
      ),
      h('input', {
        'aria-label': 'Component ID',
        placeholder: 'place-card',
        value: component.id,
        onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
          setComponent({ ...component, id: e.target.value }),
      }),
      h('input', {
        'aria-label': 'Component name',
        placeholder: 'Place card',
        value: component.name,
        onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
          setComponent({ ...component, name: e.target.value }),
      }),
      h('textarea', {
        'aria-label': 'Component JSX',
        value: component.source,
        onChange: (e: React.ChangeEvent<HTMLTextAreaElement>) =>
          setComponent({ ...component, source: e.target.value }),
      }),
      h(
        'p',
        null,
        'Restricted JSX supports Card, Heading, Text, Badge, Button, Image, Stack, Columns, Value, Divider and Link. Formula expressions use braces. No arbitrary JavaScript or imports.',
      ),
      h(
        'button',
        {
          type: 'button',
          disabled: !component.id,
          onClick: () => {
            try {
              parseComponentTemplate(component.source);
              const old = d.components.find((c) => c.id === component.id);
              set({
                ...d,
                components: [
                  ...d.components.filter((c) => c.id !== component.id),
                  {
                    ...component,
                    version: (old?.version ?? 0) + 1,
                    previous: old
                      ? [
                          ...(old.previous ?? []),
                          { version: old.version, source: old.source },
                        ].slice(-5)
                      : [],
                    fallback: old?.fallback ?? 'Component unavailable',
                  },
                ],
              });
              setError('');
            } catch (e) {
              setError((e as Error).message);
            }
          },
        },
        'Save component version',
      ),
    ),
    h(
      'details',
      null,
      h('summary', null, 'Advanced document JSON'),
      h('textarea', {
        'aria-label': 'Document JSON',
        rows: 16,
        defaultValue: JSON.stringify(d, null, 2),
        onBlur: (e: React.FocusEvent<HTMLTextAreaElement>) => {
          try {
            set(JSON.parse(e.target.value));
            setError('');
          } catch (err) {
            setError((err as Error).message);
          }
        },
      }),
    ),
    error && h('p', { role: 'alert' }, error),
    h(
      'button',
      {
        type: 'button',
        onClick: () => {
          try {
            parseDocument(JSON.stringify(d));
            props.edit(d);
            onClose();
          } catch (e) {
            setError((e as Error).message);
          }
        },
      },
      'Save page settings',
    ),
  );
}

function GeographicMap({
  points,
  selected,
  onSelect,
}: {
  points: { id: string; lat: number; lng: number; label: string }[];
  selected: string;
  onSelect: (id: string) => void;
}) {
  const host = React.useRef<HTMLDivElement>(null),
    map = React.useRef<import('leaflet').Map | null>(null),
    layer = React.useRef<import('leaflet').LayerGroup | null>(null),
    module = React.useRef<typeof import('leaflet') | null>(null),
    callback = React.useRef(onSelect),
    fittedSignature = React.useRef(''),
    last = React.useRef({ points, selected });
  callback.current = onSelect;
  last.current = { points, selected };
  const signatureOf = (pts: typeof points) =>
    pts.filter((p) => Math.abs(p.lat) <= 85 && Math.abs(p.lng) <= 180).map((p) => `${p.id}:${p.lat}:${p.lng}`).join('|');
  const [ready, setReady] = React.useState(false),
    [offline, setOffline] = React.useState(false);
  React.useEffect(() => {
    let dead = false;
    void import('leaflet').then((rawModule) => {
      const L = (rawModule as unknown as { default?: typeof rawModule }).default ?? rawModule;
      if (dead || !host.current) return;
      module.current = L;
      const m = L.map(host.current, { scrollWheelZoom: false, tapHold: false });
      map.current = m;
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution:
          '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
        maxZoom: 18,
      })
        .on('tileerror', () => setOffline(true))
        .addTo(m);
      layer.current = L.layerGroup().addTo(m);
      const valid = last.current.points.filter(
        (p) => Math.abs(p.lat) <= 85 && Math.abs(p.lng) <= 180,
      );
      fittedSignature.current = signatureOf(valid);
      if (valid.length)
        m.fitBounds(
          valid.map((p) => [p.lat, p.lng] as [number, number]),
          { padding: [30, 30], maxZoom: 10 },
        );
      else m.setView([22, 79], 4);
      setReady(true);
      requestAnimationFrame(() => m.invalidateSize());
    });
    return () => {
      dead = true;
      map.current?.remove();
      map.current = null;
    };
  }, []);
  React.useEffect(() => {
    const L = module.current,
      m = map.current,
      group = layer.current;
    if (!ready || !L || !m || !group) return;
    group.clearLayers();
    for (const p of points) {
      if (Math.abs(p.lat) > 85 || Math.abs(p.lng) > 180) continue;
      const marker = L.circleMarker([p.lat, p.lng], {
        radius: selected === p.id ? 10 : 7,
        color: '#fff',
        weight: 2,
        fillColor: selected === p.id ? '#d97706' : '#2383e2',
        fillOpacity: 1,
      }).addTo(group);
      const el = marker.getElement();
      if (el) {
        el.setAttribute('role', 'button');
        el.setAttribute('tabindex', '0');
        el.setAttribute('aria-label', p.label);
        el.addEventListener('keydown', (e) => {
          if ((e as KeyboardEvent).key === 'Enter' || (e as KeyboardEvent).key === ' ') {
            e.preventDefault();
            callback.current(p.id);
          }
        });
      }
      marker.bindTooltip(document.createTextNode(p.label) as unknown as HTMLElement);
      marker.on('click', () => callback.current(p.id));
    }
    // Refit only when the point set itself changes (not on selection-only redraws).
    const signature = signatureOf(points);
    if (signature !== fittedSignature.current) {
      fittedSignature.current = signature;
      const valid = points.filter((p) => Math.abs(p.lat) <= 85 && Math.abs(p.lng) <= 180);
      if (valid.length)
        m.fitBounds(valid.map((p) => [p.lat, p.lng] as [number, number]), { padding: [30, 30], maxZoom: 10 });
      else m.setView([22, 79], 4);
    }
  }, [points, selected, ready]);
  return h(
    'div',
    null,
    h('div', {
      ref: host,
      className: 'geographic-map',
      role: 'region',
      'aria-label': 'Zoomable places map',
    }),
    offline &&
      h('small', { role: 'status' }, 'Map tiles unavailable. Place markers and cards still work.'),
    h(
      'label',
      null,
      'Selected place',
      h(
        'select',
        {
          'aria-label': 'Selected place',
          value: selected,
          onChange: (e: React.ChangeEvent<HTMLSelectElement>) => {
            onSelect(e.target.value);
            const p = points.find((p) => p.id === e.target.value);
            if (p) map.current?.flyTo([p.lat, p.lng], Math.max(8, map.current.getZoom()));
          },
        },
        h('option', { value: '' }, 'Choose a place…'),
        points.map((p) => h('option', { key: p.id, value: p.id }, p.label)),
      ),
    ),
  );
}
