import {portableDocument} from './portable-document';
import { parseComponentTemplate } from './component-template';
import { formula, formulaClockNow, formatFormula, type FormulaValue } from './formula';
import {
  parseDatabase,
  safeVaultPath,
  serializeDatabase,
  databaseEvaluator,
  visibleRows,
  type Database,
  type DbRow,
} from './database';

export const BLOCK_TYPES = [
  'paragraph',
  'heading',
  'bullet',
  'task',
  'toggle',
  'callout',
  'divider',
  'image',
  'link',
  'database',
  'formula',
  'control',
  'button',
  'form',
  'html',
  'component',
  'map',
  'chart',
  'columns',
  'diagram',
] as const;
export type BlockType = (typeof BLOCK_TYPES)[number];
export interface RichNode {
  type: string;
  text?: string;
  attrs?: Record<string, string | number | boolean | null | number[]>;
  marks?: { type: string; attrs?: Record<string, string | number | boolean | null> }[];
  content?: RichNode[];
}
export interface DocumentBlock {
  id: string;
  type: BlockType;
  text?: string;
  rich?: RichNode;
  children?: DocumentBlock[];
  level?: number;
  checked?: boolean;
  collapsed?: boolean;
  property?: string;
  expression?: string;
  control?:
    | 'text'
    | 'number'
    | 'checkbox'
    | 'date'
    | 'select'
    | 'multi-select'
    | 'range'
    | 'record'
    | 'records';
  required?: boolean;
  min?: number;
  max?: number;
  step?: number;
  minDate?: string;
  maxDate?: string;
  visibleWhen?: string;
  disabledWhen?: string;
  validate?: string;
  validationMessage?: string;
  recordLabel?: string;
  viewId?: string;
  filter?: string;
  options?: string[];
  action?: string;
  binding?: string;
  source?: string;
  url?: string;
  component?: string;
  instancePath?: string;
  componentVersion?: number;
  diagram?: 'mermaid' | 'excalidraw';
  disabled?: boolean;
  props?: Record<string, FormulaValue>;
}
export interface DocumentAction {
  id: string;
  label: string;
  target?: string;
  disabled?: string;
  form?: string;
  operations: DocumentOperation[];
}
export type DocumentOperation =
  | { kind: 'set-property'; property: string; value?: FormulaValue; expression?: string }
  | { kind: 'append-block'; block: DocumentBlock }
  | { kind: 'update-block'; block: DocumentBlock }
  | { kind: 'trash-block' | 'restore-block'; id: string }
  | {
      kind: 'create-row' | 'update-row';
      row?: string;
      values: Record<string, FormulaValue>;
      expressions?: Record<string, string>;
    }
  | { kind: 'trash-row' | 'restore-row'; row?: string };
export interface ComponentDefinition {
  id: string;
  version: number;
  name: string;
  source: string;
  fallback: string;
  previous?: { version: number; source: string }[];
}
export interface ConnectedDocument {
  provenance?: {format:'markdown';path:string;source:string;revision?:number};
  version: 1;
  kind: 'mindspace-document';
  id: string;
  title: string;
  properties: Record<string, FormulaValue>;
  blocks: DocumentBlock[];
  bindings: Record<string, string>;
  actions: DocumentAction[];
  components: ComponentDefinition[];
  trash?: DocumentBlock[];
  receipts?: string[];
}
export const isDocumentPath = (path: string) => path.toLowerCase().endsWith('.mindpage.json');
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const record = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);
export function documentValue(v: unknown, depth = 0): v is FormulaValue {
  return (
    depth < 12 &&
    (v === null ||
      typeof v === 'string' ||
      typeof v === 'boolean' ||
      (typeof v === 'number' && Number.isFinite(v)) ||
      (Array.isArray(v) && v.length <= 10000 && v.every((x) => documentValue(x, depth + 1))))
  );
}
const safeKey = (v: unknown): v is string =>
  typeof v === 'string' &&
  v.length > 0 &&
  v.length <= 200 &&
  !['__proto__', 'prototype', 'constructor'].includes(v);
export function validateBlock(block: unknown): asserts block is DocumentBlock {
  let count = 0;
  const ids = new Set<string>();
  function walk(b: unknown, depth: number): void {
    if (
      !record(b) ||
      !safeKey(b['id']) ||
      ids.has(b['id']) ||
      !BLOCK_TYPES.includes(b['type'] as BlockType) ||
      depth > 12 ||
      ++count > 2000
    )
      throw Error('Invalid block, duplicate ID or document nesting limit exceeded.');
    ids.add(b['id']);
    for (const key of [
      'text',
      'property',
      'expression',
      'action',
      'binding',
      'source',
      'url',
      'component',
      'visibleWhen',
      'disabledWhen',
      'validate',
      'validationMessage',
      'recordLabel',
      'viewId',
      'filter',
      'minDate',
      'maxDate',
    ])
      if (
        b[key] !== undefined &&
        (typeof b[key] !== 'string' || (b[key] as string).length > 200000)
      )
        throw Error('Invalid block field: ' + key);
    if (b['level'] !== undefined && ![1, 2, 3].includes(b['level'] as number))
      throw Error('Heading level must be 1, 2 or 3.');
    if (
      (b['disabled'] !== undefined && typeof b['disabled'] !== 'boolean') ||
      (b['componentVersion'] !== undefined &&
        (!Number.isInteger(b['componentVersion']) || (b['componentVersion'] as number) < 1))
    )
      throw Error('Invalid component instance.');
    if(b['instancePath']!==undefined&&(typeof b['instancePath']!=='string'||!safeVaultPath(b['instancePath'])||!b['instancePath'].endsWith('.component-instance.json')))throw Error('Invalid component instance path.');
    if (b['checked'] !== undefined && typeof b['checked'] !== 'boolean')
      throw Error('Invalid task state.');
    if (
      b['diagram'] !== undefined &&
      b['diagram'] !== 'mermaid' &&
      b['diagram'] !== 'excalidraw'
    )
      throw Error('Invalid diagram kind.');
    if (b['type'] === 'diagram' && b['diagram'] !== 'mermaid' && b['diagram'] !== 'excalidraw')
      throw Error('Diagram blocks need a mermaid or excalidraw kind.');
    if (b['type'] === 'diagram' && typeof b['text'] === 'string' && b['text'].length > 100_000)
      throw Error('Diagram source exceeds 100,000 characters.');
    if (
      b['control'] !== undefined &&
      ![
        'text',
        'number',
        'checkbox',
        'date',
        'select',
        'multi-select',
        'range',
        'record',
        'records',
      ].includes(b['control'] as string)
    )
      throw Error('Invalid control type.');
    if(b['collapsed']!==undefined&&typeof b['collapsed']!=='boolean')throw Error('Invalid toggle state.');
    if (b['required'] !== undefined && typeof b['required'] !== 'boolean')
      throw Error('Invalid required rule.');
    for (const key of ['min', 'max', 'step'])
      if (b[key] !== undefined && (typeof b[key] !== 'number' || !Number.isFinite(b[key])))
        throw Error('Invalid numeric control rule.');
    if (
      (typeof b['step'] === 'number' && b['step'] <= 0) ||
      (typeof b['min'] === 'number' && typeof b['max'] === 'number' && b['min'] > b['max'])
    )
      throw Error('Invalid control bounds.');
    for (const key of ['minDate', 'maxDate'])
      if (b[key] !== undefined && !validControlDate(b[key])) throw Error('Invalid date bound.');
    if (
      typeof b['minDate'] === 'string' &&
      typeof b['maxDate'] === 'string' &&
      b['minDate'] > b['maxDate']
    )
      throw Error('Invalid date bounds.');
    if (
      b['options'] !== undefined &&
      (!Array.isArray(b['options']) ||
        b['options'].length > 200 ||
        b['options'].some((x) => typeof x !== 'string'))
    )
      throw Error('Invalid control options.');
    if (
      b['props'] !== undefined &&
      (!record(b['props']) ||
        Object.entries(b['props']).some(([k, v]) => !safeKey(k) || !documentValue(v)))
    )
      throw Error('Invalid component properties.');
    if (b['rich'] !== undefined) validateRich(b['rich']);
    if (b['children'] !== undefined) {
      if (!Array.isArray(b['children'])) throw Error('Invalid child blocks.');
      for (const child of b['children']) walk(child, depth + 1);
    }
  }
  walk(block, 0);
}
function validateRich(value: unknown): void {
  let count = 0;
  const types = [
    'doc',
    'paragraph',
    'text',
    'heading',
    'bulletList',
    'orderedList',
    'listItem',
    'blockquote',
    'codeBlock',
    'hardBreak',
    'horizontalRule',
    'table',
    'tableRow',
    'tableCell',
    'tableHeader',
    'inlineFormula',
    'inlineButton',
  ];
  const atomIds = new Set<string>();
  const attrs = (v: unknown) =>
    record(v) &&
    Object.values(v).every((x) => x === null || ['string', 'number', 'boolean'].includes(typeof x) || Array.isArray(x)&&x.length<=200&&x.every(n=>typeof n==='number'&&Number.isFinite(n)&&n>=0&&n<=10000));
  function walk(n: unknown, depth: number): void {
    if (
      !record(n) ||
      !types.includes(n['type'] as string) ||
      depth > 20 ||
      ++count > 10000 ||
      (n['text'] !== undefined && typeof n['text'] !== 'string') ||
      (n['attrs'] !== undefined && !attrs(n['attrs']))
    )
      throw Error('Invalid rich text.');
    if (
      n['marks'] !== undefined &&
      (!Array.isArray(n['marks']) ||
        n['marks'].some(
          (m) =>
            !record(m) ||
            !['bold', 'italic', 'strike', 'code', 'link', 'underline'].includes(
              m['type'] as string,
            ) ||
            (m['attrs'] !== undefined && !attrs(m['attrs'])),
        ))
    )
      throw Error('Invalid text formatting.');
    if (n['type'] === 'inlineFormula' || n['type'] === 'inlineButton') {
      const a = n['attrs'];
      if (
        !record(a) ||
        !safeKey(a['id']) ||
        atomIds.has(a['id']) ||
        n['content'] !== undefined ||
        n['text'] !== undefined
      )
        throw Error('Invalid inline atom ID/content.');
      atomIds.add(a['id']);
      if (
        n['type'] === 'inlineFormula' &&
        (typeof a['expression'] !== 'string' || a['expression'].length > 4000)
      )
        throw Error('Invalid inline formula.');
      if (
        n['type'] === 'inlineButton' &&
        (!safeKey(a['action']) || (a['label'] !== undefined && typeof a['label'] !== 'string'))
      )
        throw Error('Invalid inline button.');
    }
    if (n['content'] !== undefined) {
      if (!Array.isArray(n['content'])) throw Error('Invalid text content.');
      for (const child of n['content']) walk(child, depth + 1);
    }
  }
  walk(value, 0);
}
export function validateOperation(op: unknown): asserts op is DocumentOperation {
  if (!record(op)) throw Error('Invalid action operation.');
  switch (op['kind']) {
    case 'set-property':
      if (
        !safeKey(op['property']) ||
        (op['expression'] !== undefined && typeof op['expression'] !== 'string') ||
        (op['value'] !== undefined && !documentValue(op['value']))
      )
        throw Error('Invalid property operation.');
      break;
    case 'append-block':
    case 'update-block':
      validateBlock(op['block']);
      break;
    case 'trash-block':
    case 'restore-block':
      if (!safeKey(op['id'])) throw Error('Invalid block ID.');
      break;
    case 'create-row':
    case 'update-row':
      if (
        !record(op['values']) ||
        Object.entries(op['values']).some(([k, v]) => !safeKey(k) || !documentValue(v)) ||
        (op['expressions'] !== undefined &&
          (!record(op['expressions']) ||
            Object.entries(op['expressions']).some(
              ([k, v]) => !safeKey(k) || typeof v !== 'string',
            )))
      )
        throw Error('Invalid row values.');
      if (op['row'] !== undefined && !safeKey(op['row'])) throw Error('Invalid row ID.');
      break;
    case 'trash-row':
    case 'restore-row':
      if (op['row'] !== undefined && !safeKey(op['row'])) throw Error('Invalid row ID.');
      break;
    default:
      throw Error('Unknown action operation.');
  }
}
export function parseDocument(source: string): ConnectedDocument {
  if (source.length > 1_500_000) throw Error('Document exceeds the 1.5 MB limit.');
  const d = JSON.parse(source) as ConnectedDocument;
  if (
    !record(d) ||
    d.version !== 1 ||
    d.kind !== 'mindspace-document' ||
    !safeKey(d.id) ||
    typeof d.title !== 'string' ||
    !record(d.properties) ||
    Object.entries(d.properties).some(([k, v]) => !safeKey(k) || !documentValue(v)) ||
    !Array.isArray(d.blocks) ||
    d.blocks.length > 2000 ||
    !record(d.bindings) ||
    Object.keys(d.bindings).length > 20 ||
    Object.entries(d.bindings).some(
      ([k, v]) =>
        !safeKey(k) ||
        typeof v !== 'string' ||
        !v.endsWith('.database.json') ||
        v.startsWith('/') ||
        v.split(/[\\/]/).includes('..'),
    ) ||
    !Array.isArray(d.actions) ||
    d.actions.length > 100 ||
    !Array.isArray(d.components) ||
    d.components.length > 100
  )
    throw Error('Invalid Mindspace document (expected version 1).');
  if(d.provenance!==undefined&&(!record(d.provenance)||d.provenance.format!=='markdown'||typeof d.provenance.path!=='string'||!safeVaultPath(d.provenance.path)||typeof d.provenance.source!=='string'||d.provenance.source.length>200_000||d.provenance.revision!==undefined&&(!Number.isSafeInteger(d.provenance.revision)||d.provenance.revision<1)))throw Error('Invalid source provenance.');
  const ids = new Set<string>();
  let count = 0;
  const visit = (b: DocumentBlock) => {
    if (ids.has(b.id) || ++count > 2000) throw Error('Block IDs must be unique.');
    ids.add(b.id);
    b.children?.forEach(visit);
  };
  for (const b of d.blocks) {
    validateBlock(b);
    visit(b);
  }
  const formulas = new Set<string>();
  const checkFormula = (b: DocumentBlock) => {
    if (b.type === 'formula' && b.property) {
      if (formulas.has(b.property) || Object.hasOwn(d.properties, b.property))
        throw Error('Formula names must be unique and distinct from stored properties.');
      formulas.add(b.property);
    }
    b.children?.forEach(checkFormula);
  };
  d.blocks.forEach(checkFormula);
  const actionIds = new Set<string>();
  for (const a of d.actions) {
    if (
      !record(a) ||
      !safeKey(a.id) ||
      actionIds.has(a.id) ||
      typeof a.label !== 'string' ||
      (a.disabled !== undefined && typeof a.disabled !== 'string') ||
      (a.form !== undefined && !safeKey(a.form)) ||
      (a.target !== undefined && !Object.values(d.bindings).includes(a.target)) ||
      !Array.isArray(a.operations) ||
      !a.operations.length ||
      a.operations.length > 100
    )
      throw Error('Invalid action definition.');
    actionIds.add(a.id);
    for (const op of a.operations) {
      validateOperation(op);
      if (a.target ? !op.kind.endsWith('-row') : op.kind.endsWith('-row'))
        throw Error('Actions must target one document or one bound database.');
    }
  }
  for (const a of d.actions)
    if (a.form) {
      const f = findBlock(d, a.form);
      if (f && (f.type !== 'form' || f.action !== a.id))
        throw Error('Action form must reference a matching form block.');
    }
  const forms = (blocks: DocumentBlock[]) => {
    for (const b of blocks) {
      if (b.type === 'form') {
        const names = new Set<string>();
        for (const c of b.children ?? []) {
          if (c.type !== 'control') continue;
          const name = c.property ?? c.id;
          if (!safeKey(name) || names.has(name)) throw Error('Form field names must be unique.');
          names.add(name);
        }
      }
      forms(b.children ?? []);
    }
  };
  forms(d.blocks);
  const componentIds = new Set<string>();
  for (const c of d.components) {
    if (
      !record(c) ||
      !safeKey(c.id) ||
      componentIds.has(c.id) ||
      !Number.isInteger(c.version) ||
      c.version < 1 ||
      typeof c.name !== 'string' ||
      typeof c.source !== 'string' ||
      c.source.length > 100000 ||
      typeof c.fallback !== 'string'
    )
      throw Error('Invalid component definition.');
    componentIds.add(c.id);
    parseComponentTemplate(c.source);
    if (c.previous !== undefined) {
      if (!Array.isArray(c.previous) || c.previous.length > 5)
        throw Error('Invalid component history.');
      for (const old of c.previous) {
        if (!Number.isInteger(old.version) || old.version < 1 || typeof old.source !== 'string')
          throw Error('Invalid component history.');
        parseComponentTemplate(old.source);
      }
    }
  }
  if (d.trash !== undefined) {
    if (!Array.isArray(d.trash) || d.trash.length > 2000) throw Error('Invalid document trash.');
    for (const b of d.trash) validateBlock(b);
  }
  if (
    d.receipts !== undefined &&
    (!Array.isArray(d.receipts) ||
      d.receipts.length > 100 ||
      d.receipts.some((x) => typeof x !== 'string'))
  )
    throw Error('Invalid action receipts.');
  return d;
}
export function newDocument(title = 'Untitled'): ConnectedDocument {
  return {
    version: 1,
    kind: 'mindspace-document',
    id: crypto.randomUUID(),
    title,
    properties: {},
    blocks: [{ id: crypto.randomUUID(), type: 'paragraph', text: '' }],
    bindings: {},
    actions: [],
    components: [],
  };
}
export const serializeDocument = (d: ConnectedDocument) => JSON.stringify(d, null, 2) + '\n';
export function findBlock(d: ConnectedDocument, id: string): DocumentBlock | undefined {
  const visit = (list: DocumentBlock[]): DocumentBlock | undefined => {
    for (const b of list) {
      if (b.id === id) return b;
      const child = visit(b.children ?? []);
      if (child) return child;
    }
    return undefined;
  };
  return visit(d.blocks);
}
/** Binding aliases and column IDs stay stable across display-name changes. */
export function documentDataContext(
  d: ConnectedDocument,
  databases: Record<string, Database>,
): Record<string, FormulaValue> {
  const out: Record<string, FormulaValue> = {},
    evaluate = databaseEvaluator((path) => databases[path] ?? null);
  for (const [alias, path] of Object.entries(d.bindings)) {
    const db = databases[path];
    if (!db) continue;
    out[alias + '.Count'] = db.rows.length;
    if (alias === 'parent' && typeof d.properties['Parent row'] === 'string') {
      const row = db.rows.find((r) => r.id === d.properties['Parent row']);
      if (row)
        for (const p of db.properties) {
          const c = evaluate(path, db, row, p.id);
          out['Row.' + p.name] = c.error ? null : c.value;
          out['Row.' + p.id] = c.error ? null : c.value;
        }
    }
    for (const p of db.properties) {
      const values = db.rows
        .map((row) => evaluate(path, db, row, p.id))
        .map((cell) => (cell.error ? null : cell.value));
      out[alias + '.' + p.id] = values;
      out[alias + '.' + p.name] = values;
    }
  }
  return out;
}
export function documentContext(
  d: ConnectedDocument,
  input: Record<string, FormulaValue> = {},
  extra: Record<string, FormulaValue> = {},
): (name: string) => FormulaValue {
  const now = formulaClockNow();
  const cache = new Map<string, FormulaValue>(),
    stack = new Set<string>();
  const resolve = (name: string): FormulaValue => {
    if (name.startsWith('Input.')) {
      const key = name.slice(6);
      if (!Object.hasOwn(input, key)) throw Error('Missing input: ' + key);
      return input[key]!;
    }
    if (Object.hasOwn(extra, name)) return extra[name]!;
    if (cache.has(name)) return cache.get(name)!;
    if (stack.has(name)) throw Error('Circular dependency: ' + name);
    const block = d.blocks
      .flatMap(function flatten(b): DocumentBlock[] {
        return [b, ...(b.children ?? []).flatMap(flatten)];
      })
      .find((b) => b.type === 'formula' && b.property === name);
    if (block) {
      stack.add(name);
      try {
        const result = formula(block.expression ?? '', { property: resolve, now });
        cache.set(name, result);
        return result;
      } finally {
        stack.delete(name);
      }
    }
    if (Object.hasOwn(d.properties, name)) return d.properties[name]!;
    throw Error('Unknown property: ' + name);
  };
  return resolve;
}
export function evaluateDocument(
  d: ConnectedDocument,
  extra: Record<string, FormulaValue> = {},
): { name: string; value?: FormulaValue; error?: string }[] {
  const resolve = documentContext(d, {}, extra),
    names = new Set([
      ...Object.keys(d.properties),
      ...d.blocks.flatMap(function walk(b): string[] {
        return [
          ...(b.type === 'formula' && b.property ? [b.property] : []),
          ...(b.children ?? []).flatMap(walk),
        ];
      }),
    ]);
  return [...names].map((name) => {
    try {
      return { name, value: resolve(name) };
    } catch (e) {
      return { name, error: (e as Error).message };
    }
  });
}
export function applyDocumentOperations(
  original: ConnectedDocument,
  operations: DocumentOperation[],
  input: Record<string, FormulaValue> = {},
  extra: Record<string, FormulaValue> = {},
): ConnectedDocument {
  const d = clone(original);
  if (operations.length > 100) throw Error('Too many operations.');
  const remove = (list: DocumentBlock[], id: string): DocumentBlock | undefined => {
    const i = list.findIndex((b) => b.id === id);
    if (i >= 0) return list.splice(i, 1)[0];
    for (const b of list) {
      const found = remove(b.children ?? [], id);
      if (found) return found;
    }
    return undefined;
  };
  for (const op of operations) {
    validateOperation(op);
    switch (op.kind) {
      case 'set-property':
        d.properties[op.property] = op.expression
          ? formula(op.expression, { property: documentContext(d, input, extra) })
          : (op.value ?? null);
        break;
      case 'append-block':
        d.blocks.push(clone(op.block));
        break;
      case 'update-block': {
        const b = findBlock(d, op.block.id);
        if (!b) throw Error('Block not found.');
        Object.keys(b).forEach((k) => delete (b as unknown as Record<string, unknown>)[k]);
        Object.assign(b, clone(op.block));
        break;
      }
      case 'trash-block': {
        const b = remove(d.blocks, op.id);
        if (!b) throw Error('Block not found.');
        (d.trash ??= []).push(b);
        break;
      }
      case 'restore-block': {
        const b = remove(d.trash ?? [], op.id);
        if (!b) throw Error('Trashed block not found.');
        d.blocks.push(b);
        break;
      }
      default:
        throw Error('Row actions require a bound database.');
    }
  }
  return parseDocument(serializeDocument(d));
}
export function runDocumentAction(
  d: ConnectedDocument,
  actionId: string,
  targetSource: string,
  input: Record<string, FormulaValue>,
  key: string,
  now: string,
  databases: Record<string, Database> = {},
  formId?: string,
): string {
  if (
    !safeKey(key) ||
    !record(input) ||
    Object.entries(input).some(([k, v]) => !safeKey(k) || !documentValue(v))
  )
    throw Error('Invalid action input or idempotency key.');
  const a = d.actions.find((a) => a.id === actionId);
  if (!a) throw Error('Action not found.');
  const selectedForm = formId ?? a.form;
  if (a.form && formId && a.form !== formId) throw Error('This action is bound to another form.');
  if (selectedForm) {
    const result = validateDocumentForm(d, selectedForm, input, databases);
    if (result.errors.length) throw Error(result.errors.map((e) => e.message).join(' '));
    if (result.form.action !== actionId) throw Error('Form action does not match.');
    input = result.values;
  }
  const resolve = documentContext(d, input, documentDataContext(d, databases));
  if (a.disabled && formula(a.disabled, { property: resolve, now: formulaClockNow() }))
    throw Error('Action is disabled.');
  if (!a.target) {
    const current = parseDocument(targetSource);
    if ((current.receipts ?? []).includes(key)) return targetSource;
    const next = applyDocumentOperations(
      current,
      a.operations,
      input,
      documentDataContext(d, databases),
    );
    next.receipts = [...(current.receipts ?? []), key].slice(-100);
    return serializeDocument(next);
  }
  const db = parseDatabase(targetSource) as Database & {
    trashedRows?: Database['rows'];
    actionReceipts?: string[];
  };
  if ((db.actionReceipts ?? []).includes(key)) return targetSource;
  let created = 0;
  for (const op of a.operations) {
    switch (op.kind) {
      case 'create-row':
      case 'update-row': {
        const row =
          op.kind === 'create-row'
            ? {
                id: 'action-' + key,
                values: {} as Record<string, FormulaValue>,
                created: now,
                updated: now,
              }
            : db.rows.find((r) => r.id === (op.row ?? input['rowId']));
        if (!row) throw Error('Record not found.');
        const values = { ...op.values };
        for (const [id, expr] of Object.entries(op.expressions ?? {}))
          values[id] = formula(expr, {
            property: documentContext(d, input, {
              ...documentDataContext(d, databases),
              ...Object.fromEntries(
                db.properties.map((p) => ['Row.' + p.name, row.values[p.id] ?? null]),
              ),
            }),
          });
        for (const [id, v] of Object.entries(values)) {
          const prop = db.properties.find((p) => p.id === id);
          if (!prop || ['formula', 'rollup', 'created', 'updated', 'id'].includes(prop.type))
            throw Error('Unknown or calculated property: ' + id);
          row.values[id] = v;
        }
        row.updated = now;
        if (op.kind === 'create-row') {
          row.id = 'action-' + key + '-' + created++;
          row.created = now;
          db.rows.push(row);
        }
        break;
      }
      case 'trash-row': {
        const i = db.rows.findIndex((r) => r.id === (op.row ?? input['rowId']));
        if (i < 0) throw Error('Record not found.');
        (db.trashedRows ??= []).push(db.rows.splice(i, 1)[0]!);
        break;
      }
      case 'restore-row': {
        const i = (db.trashedRows ?? []).findIndex((r) => r.id === (op.row ?? input['rowId']));
        if (i < 0) throw Error('Trashed record not found.');
        const row = db.trashedRows!.splice(i, 1)[0]!;
        if (db.rows.some((r) => r.id === row.id)) throw Error('Record already exists.');
        db.rows.push(row);
        break;
      }
      default:
        throw Error('Action target mismatch.');
    }
  }
  db.actionReceipts = [...(db.actionReceipts ?? []), key].slice(-100);
  return serializeDatabase(parseDatabase(serializeDatabase(db)));
}
export function documentMarkdown(d:ConnectedDocument,extra:Record<string,FormulaValue>={}):string{return portableDocument(d,documentContext(d,{},extra)).markdown;}
export function validControlDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + 'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}
export function documentBlockState(
  d: ConnectedDocument,
  b: DocumentBlock,
  input: Record<string, FormulaValue> = {},
  extra: Record<string, FormulaValue> = {},
): { visible: boolean; disabled: boolean; error?: string } {
  const property = documentContext(d, input, extra);
  try {
    return {
      visible: b.visibleWhen
        ? !!formula(b.visibleWhen, { property, now: formulaClockNow() })
        : true,
      disabled: b.disabledWhen
        ? !!formula(b.disabledWhen, { property, now: formulaClockNow() })
        : false,
    };
  } catch (e) {
    return { visible: false, disabled: true, error: 'Condition: ' + (e as Error).message };
  }
}
export function controlOptions(
  d: ConnectedDocument,
  b: DocumentBlock,
  databases: Record<string, Database>,
): { value: string; label: string }[] {
  if (b.control !== 'record' && b.control !== 'records')
    return (b.options ?? []).map((value) => ({ value, label: value }));
  const path = d.bindings[b.binding ?? ''],
    db = databases[path ?? ''];
  if (!db) throw Error('Bound record database is unavailable.');
  const label = b.recordLabel
    ? db.properties.find((p) => p.id === b.recordLabel || p.name === b.recordLabel)
    : db.properties.find((p) => p.type === 'title');
  if (!label) throw Error('Record label column is missing.');
  const evaluate = databaseEvaluator((path) => databases[path] ?? null);
  return db.rows.map((row) => {
    const cell = evaluate(path!, db, row, label.id);
    if (cell.error) throw Error(cell.error);
    return { value: row.id, label: formatFormula(cell.value) || row.id };
  });
}
export function validateControlValue(
  d: ConnectedDocument,
  b: DocumentBlock,
  value: FormulaValue,
  databases: Record<string, Database>,
  input: Record<string, FormulaValue> = {},
  form = false,
): string | undefined {
  const name = b.property ?? b.id,
    empty = value === null || value === '' || (Array.isArray(value) && !value.length);
  const required = b.required ?? form;
  if (required && (empty || (b.control === 'checkbox' && value !== true)))
    return (b.text || name) + ' is required.';
  if (empty) return undefined;
  const type = b.control ?? 'text';
  if (['number', 'range'].includes(type)) {
    if (typeof value !== 'number' || !Number.isFinite(value))
      return (b.text || name) + ' must be a number.';
    if (
      (b.min ?? (type === 'range' ? 0 : -Infinity)) > value ||
      (b.max ?? (type === 'range' ? 100 : Infinity)) < value
    )
      return (b.text || name) + ' is outside the allowed range.';
    if (b.step !== undefined) {
      const steps = (value - (b.min ?? 0)) / b.step;
      if (Math.abs(steps - Math.round(steps)) > 1e-8)
        return (b.text || name) + ' must follow the step ' + b.step + '.';
    }
  } else if (type === 'checkbox') {
    if (typeof value !== 'boolean') return (b.text || name) + ' must be a checkbox value.';
  } else if (type === 'date') {
    if (!validControlDate(value)) return (b.text || name) + ' must be a valid date.';
    if ((b.minDate && value < b.minDate) || (b.maxDate && value > b.maxDate))
      return (b.text || name) + ' is outside the allowed dates.';
  } else if (['multi-select', 'records'].includes(type)) {
    if (
      !Array.isArray(value) ||
      value.some((v) => typeof v !== 'string') ||
      new Set(value).size !== value.length
    )
      return (b.text || name) + ' must be a list of distinct selections.';
  } else if (typeof value !== 'string') return (b.text || name) + ' must be text.';
  if (['select', 'multi-select', 'record', 'records'].includes(type)) {
    try {
      const options = controlOptions(d, b, databases),
        selected = Array.isArray(value) ? value : [value];
      if (selected.some((v) => !options.some((o) => o.value === v)))
        return (b.text || name) + ' contains a missing or unavailable selection.';
    } catch (e) {
      return (e as Error).message;
    }
  }
  if (b.validate) {
    try {
      const valid = formula(b.validate, {
        now: formulaClockNow(),
        property: documentContext(
          d,
          { ...input, [name]: value },
          documentDataContext(d, databases),
        ),
      });
      if (!valid) return b.validationMessage || (b.text || name) + ' is invalid.';
    } catch (e) {
      return 'Validation: ' + (e as Error).message;
    }
  }
  return undefined;
}
export function validateDocumentForm(
  d: ConnectedDocument,
  id: string,
  input: Record<string, FormulaValue>,
  databases: Record<string, Database>,
): {
  form: DocumentBlock;
  values: Record<string, FormulaValue>;
  errors: { id: string; message: string }[];
} {
  if (!record(input) || Object.entries(input).some(([k, v]) => !safeKey(k) || !documentValue(v)))
    throw Error('Invalid form inputs.');
  const form = findBlock(d, id);
  if (!form || form.type !== 'form') throw Error('Form not found.');
  input = {
    ...Object.fromEntries(
      (form.children ?? [])
        .filter((b) => b.type === 'control')
        .map((b) => [
          b.property ?? b.id,
          b.control === 'checkbox'
            ? false
            : ['multi-select', 'records'].includes(b.control ?? '')
              ? []
              : null,
        ]),
    ),
    ...input,
  };
  const extra = documentDataContext(d, databases),
    state = documentBlockState(d, form, input, extra),
    errors: { id: string; message: string }[] = [],
    values: Record<string, FormulaValue> = {};
  if (state.error || !state.visible || state.disabled)
    errors.push({ id: form.id, message: state.error || 'This form is hidden or disabled.' });
  for (const b of form.children ?? []) {
    if (b.type !== 'control') continue;
    const name = b.property ?? b.id,
      state = documentBlockState(d, b, input, extra);
    if (state.error) {
      errors.push({ id: b.id, message: state.error });
      continue;
    }
    if (!state.visible || state.disabled) continue;
    const value = Object.hasOwn(input, name) ? input[name]! : null,
      err = validateControlValue(d, b, value, databases, input, true);
    if (err) errors.push({ id: b.id, message: err });
    else values[name] = value;
  }
  return { form, values, errors };
}
export function filterConnectedRows(
  db: Database,
  rows: DbRow[],
  expression: string,
  values: Record<string, FormulaValue>,
  evaluate: (row: DbRow, id: string) => { value: FormulaValue; error?: string },
): { rows: DbRow[]; error?: string } {
  if (!expression) return { rows };
  try {
    return {
      rows: rows.filter(
        (row) =>
          !!formula(expression, {
            now: formulaClockNow(),
            property: (name) => {
              if (name === 'Row.id') return row.id;
              if (name.startsWith('Row.')) {
                const id = name.slice(4),
                  p = db.properties.find((p) => p.id === id || p.name === id);
                if (!p) throw Error('Missing row property: ' + id);
                const cell = evaluate(row, p.id);
                if (cell.error) throw Error(cell.error);
                return cell.value;
              }
              if (!Object.hasOwn(values, name))
                throw Error('Missing page/control property: ' + name);
              return values[name]!;
            },
          }),
      ),
    };
  } catch (e) {
    return { rows: [], error: 'View filter: ' + (e as Error).message };
  }
}
export function documentViewRows(
  d: ConnectedDocument,
  b: DocumentBlock,
  databases: Record<string, Database>,
): { rows: DbRow[]; error?: string } {
  const path = d.bindings[b.binding ?? ''],
    db = databases[path ?? ''];
  if (!db) return { rows: [], error: 'Bound database is unavailable.' };
  const view = b.viewId ? db.views.find((v) => v.id === b.viewId) : db.views[0];
  if (!view) return { rows: [], error: 'Saved view is missing.' };
  const evaluate = databaseEvaluator((p) => databases[p] ?? null),
    cell = (r: DbRow, id: string) => evaluate(path!, db, r, id),
    values = {
      ...documentDataContext(d, databases),
      ...Object.fromEntries(
        evaluateDocument(d, documentDataContext(d, databases)).map((v) => {
          if (v.error) return [v.name, null];
          return [v.name, v.value ?? null];
        }),
      ),
    };
  return filterConnectedRows(db, visibleRows(db, view, cell), b.filter ?? '', values, cell);
}
