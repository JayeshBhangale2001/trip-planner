import * as React from 'react';
import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import {
  BLOCK_TYPES,
  documentContext,
  documentMarkdown,
  parseDocument,
  validateBlock,
  evaluateDocument,
  type ConnectedDocument,
  type DocumentBlock,
  type DocumentOperation,
  type BlockType,
  type RichNode,
} from './lib/connected-document';
import { formula, formatFormula, type FormulaValue } from './lib/formula';
import {
  parseComponentTemplate,
  templateValue,
  componentUrl,
  type TemplateNode,
} from './lib/component-template';
import { databaseEvaluator, parseDatabase, type Database, type DbRow } from './lib/database';
import DOMPurify from 'dompurify';
import { sandboxedHtml } from './lib/html-document';
const h = React.createElement;
export interface DocumentSurfaceProps {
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
  run: (action: string, input: Record<string, FormulaValue>, confirmed?: boolean) => Promise<void>;
  mountDatabase: (host: HTMLElement, path: string, readonly: boolean) => () => void;
  open: (path: string) => void;
  undo: () => void;
  redo: () => void;
  canUndo: boolean;
  canRedo: boolean;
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
};
export function DocumentSurface(props: DocumentSurfaceProps) {
  const d = props.document,
    [adding, setAdding] = React.useState(false),
    [advanced, setAdvanced] = React.useState(false);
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
      h(
        'button',
        {
          type: 'button',
          onClick: () => {
            const blob = new Blob([documentMarkdown(d)], { type: 'text/markdown' }),
              url = URL.createObjectURL(blob),
              a = document.createElement('a');
            a.href = url;
            a.download = d.title + '.md';
            a.click();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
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
}: {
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
  React.useEffect(() => {
    if (!host.current) return;
    const e = new Editor({
      element: host.current,
      extensions: [StarterKit.configure({ link: { openOnClick: false } })],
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
    editor.current?.setEditable(!readonly,false);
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
  return h('div', {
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
  });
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
}): React.ReactElement {
  const [settings, setSettings] = React.useState(false),
    [slash, setSlash] = React.useState(false),
    [draft, setDraft] = React.useState(''),
    [error, setError] = React.useState('');
  const p = props.document,
    resolve = documentContext(p, {}, props.context),
    set = (patch: Partial<DocumentBlock>) => replace({ ...b, ...patch });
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
        { className: 'block-' + b.type, ...(b.type === 'toggle' ? { open: true } : {}) },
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
        h(RichText, {
          block: b,
          readonly: props.readonly,
          onChange: (text, rich) => set({ text, rich }),
          onSlash: () => setSlash(true),
          open: props.open,
        }),
      );
      break;
    case 'formula': {
      let value: string;
      try {
        value = formatFormula(formula(b.expression ?? '', { property: resolve }));
      } catch (e) {
        value = '⚠ ' + (e as Error).message;
      }
      content = h(
        'div',
        { className: 'formula-value' },
        b.property && h('span', null, b.property + ': '),
        h('output', { 'aria-label': b.property || 'Formula result' }, value),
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
        ? h(DatabaseMount, { path, readonly: props.readonly, mount: props.mountDatabase })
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
    case 'columns':
      content = h(
        'div',
        { className: 'document-columns' },
        (b.children ?? []).map((child) =>
          h(Block, {
            key: child.id,
            block: child,
            props,
            replace,
            convert: (type) => replace({ ...child, type }),
            move: () => {},
          }),
        ),
      );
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
    settings &&
      !props.readonly &&
      h(BlockSettings, {
        block: b,
        props,
        save: (next) => {
          replace(next);
          setSettings(false);
        },
      }),
  );
}

function Control({ block: b, props }: { block: DocumentBlock; props: DocumentSurfaceProps }) {
  const name = b.property ?? b.id,
    value = props.document.properties[name] ?? '',
    set = (value: FormulaValue) => props.operate([{ kind: 'set-property', property: name, value }]);
  // Explicit controls operate in Read; structural page editing remains disabled.
  const attributes = { 'aria-label': b.text || name, disabled: !props.writable || props.busy };
  return h(
    'label',
    { className: 'document-control' },
    h('span', null, b.text || name),
    b.control === 'select'
      ? h(
          'select',
          {
            ...attributes,
            value: formatFormula(value),
            onChange: (e: React.ChangeEvent<HTMLSelectElement>) => set(e.target.value),
          },
          h('option', { value: '' }, 'Choose…'),
          (b.options ?? []).map((o) => h('option', { key: o, value: o }, o)),
        )
      : h('input', {
          ...attributes,
          type: b.control ?? 'text',
          ...(b.control === 'checkbox'
            ? { checked: value === true }
            : { value: formatFormula(value) }),
          onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
            set(
              b.control === 'checkbox'
                ? e.target.checked
                : b.control === 'number' || b.control === 'range'
                  ? Number(e.target.value)
                  : e.target.value,
            ),
        }),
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
  const [values, setValues] = React.useState<Record<string, FormulaValue>>({}),
    [status, setStatus] = React.useState('');
  return h(
    'form',
    {
      className: 'document-form',
      onSubmit: async (e: React.FormEvent) => {
        e.preventDefault();
        try {
          await props.run(b.action ?? '', values);
          setStatus('Submitted');
        } catch (e) {
          setStatus((e as Error).message);
        }
      },
    },
    h('h3', null, b.text || 'Form'),
    (b.children ?? [])
      .filter((c) => c.type === 'control')
      .map((c) =>
        h(
          'label',
          { key: c.id },
          c.text || c.property,
          h('input', {
            'aria-label': c.text || c.property,
            type: c.control === 'number' ? 'number' : c.control === 'date' ? 'date' : 'text',
            required: true,
            disabled: !props.writable || props.busy,
            value: formatFormula(values[c.property ?? c.id] ?? ''),
            onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
              setValues({
                ...values,
                [c.property ?? c.id]:
                  c.control === 'number' ? Number(e.target.value) : e.target.value,
              }),
          }),
        ),
      ),
    h('button', { type: 'submit', disabled: !props.writable || props.busy }, 'Submit'),
    h('p', { role: 'status' }, status),
  );
}
function DatabaseMount({
  path,
  readonly,
  mount,
}: {
  path: string;
  readonly: boolean;
  mount: DocumentSurfaceProps['mountDatabase'];
}) {
  const host = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    if (host.current) return mount(host.current, path, readonly);
    return undefined;
  }, [path, readonly, mount]);
  return h('div', { ref: host, className: 'native-database-embed' });
}
function DataVisual({ block: b, props }: { block: DocumentBlock; props: DocumentSurfaceProps }) {
  const [selected, setSelected] = React.useState(''),
    path = props.document.bindings[b.binding ?? ''],
    db = props.databases[path ?? ''];
  if (!db) return h('p', null, 'Bind a database to render this ' + b.type + '.');
  const evalCell = databaseEvaluator((p) => props.databases[p] ?? null),
    title = db.properties.find((p) => p.type === 'title')!,
    rows = db.rows.slice(0, 500),
    column = (pattern: RegExp) => db.properties.find((p) => pattern.test(p.name));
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
  const row = db.rows.find((r) => r.id === selected);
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
function CustomComponent({
  block: b,
  props,
}: {
  block: DocumentBlock;
  props: DocumentSurfaceProps;
}) {
  const c = props.document.components.find((c) => c.id === b.component);
  if (!c) return h('p', null, 'Choose a reusable component.');
  try {
    if (b.disabled) return h('aside', null, 'Component disabled. ' + c.fallback);
    const source =
      b.componentVersion && b.componentVersion !== c.version
        ? c.previous?.find((v) => v.version === b.componentVersion)?.source
        : c.source;
    if (!source) throw Error('Requested component version is unavailable.');
    const nodes = parseComponentTemplate(source),
      resolve = documentContext(props.document, {}, { ...props.context, ...b.props });
    const render = (n: TemplateNode, i: number): React.ReactNode => {
      if (n.text !== undefined) return n.text;
      if (n.expression !== undefined) return templateValue(n.expression, resolve);
      const a = n.attrs ?? {},
        children = (n.children ?? []).map(render);
      switch (n.tag) {
        case 'Button':
          return h(ActionButton, {
            key: i,
            block: {
              id: b.id,
              type: 'button',
              action: a['action'],
              text: (n.children ?? []).map((x) => x.text ?? '').join(''),
            },
            props,
          });
        case 'Image':
          return h('img', {
            key: i,
            src: props.assetUrls[a['src'] ?? ''] ?? componentUrl(a['src'] ?? '', true),
            alt: a['alt'] ?? '',
          });
        case 'Value':
          return h('output', { key: i }, formatFormula(resolve(a['property'] ?? '')));
        case 'Divider':
          return h('hr', { key: i });
        case 'Link':
          return h(
            'a',
            {
              key: i,
              href: componentUrl(a['href'] ?? ''),
              target: '_blank',
              rel: 'noopener noreferrer',
            },
            children,
          );
        default:
          return h(
            n.tag === 'Heading' ? 'h3' : n.tag === 'Text' ? 'p' : 'div',
            { key: i, className: 'component-' + n.tag?.toLowerCase() },
            children,
          );
      }
    };
    return h(
      'div',
      { className: 'custom-component', 'data-component-version': c.version },
      nodes.map(render),
    );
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
}: {
  block: DocumentBlock;
  props: DocumentSurfaceProps;
  save: (b: DocumentBlock) => void;
}) {
  const [b, set] = React.useState(block),
    [error, setError] = React.useState('');
  const field = (
    key: 'text' | 'url' | 'property' | 'expression' | 'source',
    label: string,
    multiline = false,
  ) =>
    h(
      'label',
      { key },
      label,
      h(multiline ? 'textarea' : 'input', {
        'aria-label': label,
        value: b[key] ?? '',
        onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
          set({ ...b, [key]: e.target.value }),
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
    'form',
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
            ['text', 'number', 'checkbox', 'date', 'select', 'range'].map((type) =>
              h('option', { key: type, value: type }, type),
            ),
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
    b.type === 'component' &&
      choose(
        'component',
        'Reusable React component',
        props.document.components.map((c) => ({ id: c.id, label: c.name + ' v' + c.version })),
      ),
    b.type === 'component' &&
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
    h('button', { type: 'submit' }, 'Save block'),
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
    last = React.useRef({ points, selected });
  callback.current = onSelect;
  last.current = { points, selected };
  const [ready, setReady] = React.useState(false),
    [offline, setOffline] = React.useState(false);
  React.useEffect(() => {
    let dead = false;
    void import('leaflet').then((rawModule) => {
      const L=(rawModule as unknown as {default?:typeof rawModule}).default??rawModule;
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
