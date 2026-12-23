import { appDefinitionRegistry } from './app-definition';
import type { FormulaValue } from './formula';
import {
  parseRecordLayout,
  validateRecordLayout,
  RECORD_LAYOUT_CONTRACT,
  type RecordLayout,
} from './app-record-layout';
import { fileRule } from './app-file-policy';
import { parseDatabase, safeVaultPath, databaseEvaluator, type Database } from './database';
import {
  componentRegistry,
  resolveComponentPresentation,
  type ComponentRelease,
  type ResolvedComponentPresentation,
} from './component-library';
import { parseComponentTemplate, type TemplateNode } from './component-template';
import { inspectFormula } from './formula';
import { normalizeAppTheme, normalizeNodeStyle, type AppTheme, type NodeStyle } from './app-styles';
export type AppValue = string | number | boolean;
export type AppBinding =
  { state: string } | { query: string; field: 'count' | 'sum' } | { row: string };
export interface AppRowContext {
  query: string;
  values?: Record<string, unknown>;
  id?: string;
}
export const APP_ROW_LIMITS = { templateNodes: 40, pageRows: 50, expandedNodes: 2000 } as const;
const ROW_COMPONENTS = [
  'ui.stack',
  'ui.grid',
  'ui.card',
  'ui.heading',
  'ui.text',
  'ui.metric',
  'ui.divider',
  'ui.button',
  'ui.record-value',
  'ui.avatar',
];
const ROW_BINDABLE: Record<string, string[]> = {
  'ui.heading': ['text'],
  'ui.text': ['text'],
  'ui.metric': ['label', 'value', 'unit'],
  'ui.button': ['label'],
  'ui.record-value': ['label'],
  'ui.avatar': ['text'],
  'ui.status-row': ['value'],
};
export interface AppNode {
  id: string;
  component: string;
  props?: Record<string, AppValue>;
  bindings?: Record<string, AppBinding>;
  slots?: Record<string, AppNode[]>;
  recordLayout?: RecordLayout;
  presentation?: string;
  release?: number;
  style?: NodeStyle;
}
export interface AppVariant {
  base: string;
  props?: Record<string, AppValue>;
  recordLayout?: RecordLayout;
  presentation?: string;
  release?: number;
}
export interface QueryFilter {
  property: string;
  state?: string;
  equals?: AppValue;
  skipWhenEmpty?: boolean;
  compare?: 'eq' | 'lte' | 'gte';
}
export interface AppQuery {
  path: string;
  sum?: string;
  sumScale?: string | number;
  filters?: QueryFilter[];
  limit?: number;
  window?: number;
  pageState?: string;
  sorts?: { property: string; direction: 'asc' | 'desc' }[];
}
export interface RecordField {
  property: string;
  query?: string;
  folder?: string;
  extensions?: string[];
  maxBytes?: number;
  maxItems?: number;
  required?: boolean;
  min?: number;
  max?: number;
}
export type RecordStepValue =
  { input: string } | { state: string } | { record: 'id' | 'relation' } | { value: FormulaValue };
export interface RecordStep {
  id: string;
  action: string;
  values: Record<string, RecordStepValue>;
  when?: 'save' | 'create';
}
export type ConnectorPayloadValue =
  | AppValue
  | null
  | { state: string }
  | { row: string }
  | { value: AppValue | null };
export interface ConnectorCall {
  connector: string;
  capability: string;
  payload: Record<string, AppValue | null>;
  resultState?: string;
  resultToneState?: string;
}
export interface NativeCall {
  plugin: string;
  method: string;
  payload: Record<string, AppValue | null>;
  resultState?: string;
  resultToneState?: string;
}
export interface RecordCall {
  action: string;
  query: string;
  id: string;
  values: Record<string, FormulaValue>;
}
export type AppAction =
  | { kind: 'navigate'; screen: string }
  | { kind: 'set-state'; state: string; value: AppValue | { row: string } }
  | { kind: 'invoke-connector'; connector: string; capability: string; payload?: Record<string, ConnectorPayloadValue>; resultState?: string; resultToneState?: string }
  | { kind: 'invoke-native'; plugin: string; method: string; payload?: Record<string, ConnectorPayloadValue>; resultState?: string; resultToneState?: string }
  | { kind: 'sequence'; actions: string[] }
  | {
      kind: 'save-record';
      query: string;
      fields: RecordField[];
      steps?: RecordStep[];
      onSuccess?: string;
      patch?: { recordState: string; values: Record<string, FormulaValue> };
    }
  | { kind: 'delete-record'; query: string };
export interface AppComposition {
  version: 2;
  kind: 'mindspace-app';
  title: string;
  startScreen: string;
  state: Record<string, AppValue>;
  queries: Record<string, AppQuery>;
  variants: Record<string, AppVariant>;
  actions: Record<string, AppAction>;
  screens: {
    id: string;
    title: string;
    root: AppNode;
    hidden?: boolean;
    badge?: { query: string; field: 'count' | 'sum' };
    headerTitle?: string;
    subtitle?: string;
    back?: string;
    backTone?: 'light' | 'accent';
    hideNav?: boolean;
    icon?: string;
    headerAlign?: 'start' | 'center';
    enterActions?: string;
  }[];
  theme?: AppTheme;
}
interface Prop {
  type: 'text' | 'number' | 'checkbox' | 'value';
  default: AppValue;
}
export const APP_COMPONENTS: Record<
  string,
  {
    label: string;
    props: Record<string, Prop>;
    slots: string[];
    rowTemplate?: typeof APP_ROW_LIMITS;
    rowSafe?: boolean;
    rowBindings?: string[];
    recordLayout?: typeof RECORD_LAYOUT_CONTRACT;
  }
> = {
  'ui.stack': {
    label: 'Stack',
    props: { gap: { type: 'number', default: 16 } },
    slots: ['content'],
  },
  'ui.grid': {
    label: 'Responsive grid',
    props: {
      columns: { type: 'number', default: 2 },
      mobileColumns: { type: 'number', default: 1 },
    },
    slots: ['content'],
  },
  'ui.card': {
    label: 'Card',
    props: { media: { type: 'text', default: '' } },
    slots: ['content'],
  },
  'ui.heading': {
    label: 'Heading',
    props: { text: { type: 'text', default: 'Heading' }, level: { type: 'number', default: 2 } },
    slots: [],
  },
  'ui.text': { label: 'Text', props: { text: { type: 'text', default: '' } }, slots: [] },
  'ui.metric': {
    label: 'Metric',
    props: {
      label: { type: 'text', default: 'Total' },
      value: { type: 'value', default: 0 },
      unit: { type: 'text', default: '' },
      format: { type: 'text', default: '' },
      icon: { type: 'text', default: '' },
      tone: { type: 'text', default: '' },
    },
    slots: [],
  },
  'ui.summary': { label: 'Summary card', props: {}, slots: ['content'] },
  'ui.avatar': {
    label: 'Avatar',
    props: {
      text: { type: 'text', default: '' },
      icon: { type: 'text', default: 'wallet' },
      tone: { type: 'text', default: '' },
      variant: { type: 'text', default: '' },
      tones: { type: 'text', default: '' },
    },
    slots: [],
  },
  'ui.status-row': {
    label: 'Status row',
    props: {
      label: { type: 'text', default: 'Status' },
      value: { type: 'text', default: 'Not checked' },
      subtitle: { type: 'text', default: '' },
      icon: { type: 'text', default: '' },
      tone: { type: 'text', default: '' },
      state: { type: 'text', default: '' },
      toneState: { type: 'text', default: '' },
    },
    slots: [],
  },
  'ui.switch': {
    label: 'Switch row',
    props: {
      label: { type: 'text', default: 'Setting' },
      subtitle: { type: 'text', default: '' },
      state: { type: 'text', default: '' },
      icon: { type: 'text', default: '' },
      query: { type: 'text', default: '' },
      field: { type: 'text', default: '' },
      onAction: { type: 'text', default: '' },
      offAction: { type: 'text', default: '' },
    },
    slots: [],
  },
  'ui.field-row': {
    label: 'Field row',
    props: { label: { type: 'text', default: '' } },
    slots: ['content'],
  },
  'ui.action-bar': { label: 'Action bar', props: {}, slots: ['content'] },
  'ui.button': {
    label: 'Action button',
    props: {
      label: { type: 'text', default: 'Continue' },
      action: { type: 'text', default: '' },
      variant: { type: 'text', default: '' },
      form: { type: 'text', default: '' },
      focus: { type: 'text', default: '' },
    },
    slots: [],
  },
  'ui.input': {
    label: 'Shared text input',
    props: { label: { type: 'text', default: 'Filter' }, state: { type: 'text', default: '' } },
    slots: [],
  },
  'ui.map': {
    label: 'Place map',
    props: {
      query: { type: 'text', default: '' },
      state: { type: 'text', default: '' },
      lat: { type: 'text', default: 'lat' },
      lon: { type: 'text', default: 'lon' },
      label: { type: 'text', default: 'name' },
    },
    slots: [],
  },
  'ui.select': {
    label: 'Shared select input',
    props: {
      label: { type: 'text', default: 'Filter' },
      state: { type: 'text', default: '' },
      options: { type: 'text', default: '' },
    },
    slots: [],
  },
  'ui.pagination': {
    label: 'Query pagination',
    props: { query: { type: 'text', default: '' }, label: { type: 'text', default: 'Records' } },
    slots: [],
  },
  'ui.record-picker': {
    label: 'Record picker',
    props: {
      query: { type: 'text', default: '' },
      state: { type: 'text', default: '' },
      label: { type: 'text', default: 'Choose a record' },
    },
    slots: [],
  },
  'ui.record-detail': {
    label: 'Record detail',
    props: {
      query: { type: 'text', default: '' },
      state: { type: 'text', default: '' },
      variant: { type: 'text', default: '' },
      icon: { type: 'text', default: '' },
      trailingIcon: { type: 'text', default: '' },
    },
    slots: [],
    recordLayout: RECORD_LAYOUT_CONTRACT,
  },
  'ui.record-table': {
    label: 'Record table',
    props: {
      query: { type: 'text', default: '' },
      editForm: { type: 'text', default: '' },
      deleteAction: { type: 'text', default: '' },
      fields: { type: 'text', default: '' },
      titleProperty: { type: 'text', default: '' },
      empty: { type: 'text', default: 'No records yet.' },
    },
    slots: [],
    recordLayout: RECORD_LAYOUT_CONTRACT,
  },
  'ui.record-form': {
    label: 'Record form',
    props: {
      action: { type: 'text', default: '' },
      label: { type: 'text', default: 'Record' },
      recordState: { type: 'text', default: '' },
      hideActions: { type: 'checkbox', default: false },
      hideRequired: { type: 'checkbox', default: false },
      submitLabel: { type: 'text', default: 'Save record' },
    },
    slots: [],
    recordLayout: RECORD_LAYOUT_CONTRACT,
  },
  'ui.records': {
    label: 'Record list',
    props: {
      editForm: { type: 'text', default: '' },
      deleteAction: { type: 'text', default: '' },
      query: { type: 'text', default: '' },
      titleProperty: { type: 'text', default: '' },
      empty: { type: 'text', default: 'No records yet.' },
    },
    slots: ['row'],
    rowTemplate: APP_ROW_LIMITS,
    recordLayout: RECORD_LAYOUT_CONTRACT,
  },
  'ui.record-value': {
    label: 'Row field value',
    props: {
      property: { type: 'text', default: '' },
      label: { type: 'text', default: '' },
      showLabel: { type: 'checkbox', default: true },
      labels: { type: 'text', default: '' },
    },
    slots: [],
  },
  'ui.divider': { label: 'Divider', props: {}, slots: [] },
  'ui.app-embed': {
    label: 'Embedded app',
    props: { app: { type: 'text', default: '' } },
    slots: [],
  },
};
for (const type of ROW_COMPONENTS) APP_COMPONENTS[type].rowSafe = true;
for (const [type, props] of Object.entries(ROW_BINDABLE)) APP_COMPONENTS[type].rowBindings = props;
const object = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);
const safe = (v: unknown): v is string =>
  typeof v === 'string' &&
  /^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$/.test(v) &&
  !['__proto__', 'constructor', 'prototype'].includes(v);
const scalar = (v: unknown): v is AppValue =>
  typeof v === 'boolean' ||
  (typeof v === 'string' && v.length <= 10000) ||
  (typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= 1e12);
function dictionary(v: unknown, max = 100): asserts v is Record<string, unknown> {
  if (!object(v) || Object.keys(v).length > max || Object.keys(v).some((k) => !safe(k)))
    throw Error('Use a bounded dictionary with safe identities.');
}
function props(v: unknown) {
  if (v === undefined) return;
  dictionary(v, 50);
  if (Object.values(v).some((v) => !scalar(v)))
    throw Error('Properties must be text, finite numbers or checkboxes.');
}
export function isCompositionSource(source: string): boolean {
  try {
    return JSON.parse(source)?.version === 2;
  } catch {
    return false;
  }
}
export function parseAppComposition(source: string): AppComposition {
  if (source.length > 500000) throw Error('App composition exceeds 500,000 characters.');
  const a = JSON.parse(source) as AppComposition;
  if (
    !object(a) ||
    a.version !== 2 ||
    a.kind !== 'mindspace-app' ||
    typeof a.title !== 'string' ||
    !a.title.trim() ||
    a.title.length > 100 ||
    !safe(a.startScreen)
  )
    throw Error('Invalid version-2 app composition.');
  for (const d of [a.state, a.queries, a.variants, a.actions]) dictionary(d);
  props(a.state);
  if (!Array.isArray(a.screens) || !a.screens.length || a.screens.length > 12)
    throw Error('An app needs 1–12 screens.');
  const theme = normalizeAppTheme(a.theme);
  if (theme) a.theme = theme;
  else delete a.theme;
  for (const q of Object.values(a.queries)) {
    if (!object(q)) throw Error('Invalid app query.');
    if (
      q.sorts !== undefined &&
      (!Array.isArray(q.sorts) ||
        q.sorts.length > 3 ||
        q.sorts.some(
          (s) => !object(s) || !safe(s.property) || !['asc', 'desc'].includes(s.direction),
        ))
    )
      throw Error('Invalid query sort.');
    if (
      !object(q) ||
      typeof q.path !== 'string' ||
      !safeVaultPath(q.path) ||
      !q.path.endsWith('.database.json') ||
      (q.sum !== undefined && !safe(q.sum)) ||
      (q.limit !== undefined && (!Number.isInteger(q.limit) || q.limit < 1 || q.limit > 100)) ||
      (q.window !== undefined && (!Number.isInteger(q.window) || q.window < 1 || q.window > 100)) ||
      (q.sumScale !== undefined &&
        !(safe(q.sumScale) ||
          (typeof q.sumScale === 'number' && Number.isFinite(q.sumScale) && q.sumScale !== 0))) ||
      (q.sumScale !== undefined && q.sum === undefined)
    )
      throw Error('Invalid bounded native database query.');
    if (
      q.pageState !== undefined &&
      (!safe(q.pageState) ||
        !Object.hasOwn(a.state, q.pageState) ||
        !pageIndex(a.state[q.pageState]))
    )
      throw Error('Pagination needs a declared nonnegative integer state (0–9999).');
    if (q.filters !== undefined && (!Array.isArray(q.filters) || q.filters.length > 10))
      throw Error('Use at most 10 query filters.');
    for (const f of q.filters ?? []) {
      if (
        f.skipWhenEmpty !== undefined &&
        (typeof f.skipWhenEmpty !== 'boolean' || f.state === undefined)
      )
        throw Error('Optional filters need an explicit state binding.');
      if (f.compare !== undefined && !['eq', 'lte', 'gte'].includes(f.compare))
        throw Error('Query comparisons are eq, lte, or gte.');
      if (
        !object(f) ||
        !safe(f.property) ||
        (f.state === undefined) === (f.equals === undefined) ||
        (f.state !== undefined && (!safe(f.state) || !Object.hasOwn(a.state, f.state))) ||
        (f.equals !== undefined && !scalar(f.equals))
      )
        throw Error('Invalid query filter/state binding.');
    }
  }
  const reference = (id: string) => {
    if (
      typeof id !== 'string' ||
      !(
        Object.hasOwn(APP_COMPONENTS, id) ||
        Object.hasOwn(a.variants, id) ||
        (id.startsWith('library:') && safe(id.slice(8))) ||
        (id.startsWith('preset:') && safe(id.slice(7)))
      )
    )
      throw Error('Unknown component: ' + id);
  };
  for (const [id, v] of Object.entries(a.variants)) {
    if (id.startsWith('ui.') || id.startsWith('library:') || id.startsWith('preset:') || !object(v))
      throw Error('Invalid variant identity.');
    reference(v.base);
    props(v.props);
    if (v.recordLayout !== undefined) parseRecordLayout(v.recordLayout);
    if (v.presentation !== undefined) parseComponentTemplate(v.presentation);
    if (v.release !== undefined && (!Number.isInteger(v.release) || v.release < 1))
      throw Error('Invalid component release.');
  }
  for (const id of Object.keys(a.variants)) {
    const seen = new Set<string>();
    let next = id;
    while (Object.hasOwn(a.variants, next)) {
      if (seen.has(next) || seen.size >= 8)
        throw Error('Component inheritance cycle or depth exceeds eight.');
      seen.add(next);
      next = a.variants[next].base;
    }
  }
  const screenIds = new Set<string>(),
    nodeIds = new Set<string>();
  let count = 0;
  const walk = (n: AppNode, depth: number) => {
    if (!object(n) || !safe(n.id) || nodeIds.has(n.id) || ++count > 300 || depth > 16)
      throw Error('Invalid/duplicate app node or composition depth limit.');
    nodeIds.add(n.id);
    reference(n.component);
    props(n.props);
    if (n.recordLayout !== undefined) parseRecordLayout(n.recordLayout);
    if (n.release !== undefined && (!Number.isInteger(n.release) || n.release < 1))
      throw Error('Invalid component release.');
    if (n.presentation !== undefined) {
      if (typeof n.presentation !== 'string') throw Error('JSX source must be text.');
      parseComponentTemplate(n.presentation);
    }
    const nodeStyle = normalizeNodeStyle(n.style);
    if (nodeStyle) n.style = nodeStyle;
    else delete n.style;
    if (n.bindings !== undefined) {
      dictionary(n.bindings, 50);
      for (const b of Object.values(n.bindings)) {
        if (!object(b) || ['state', 'query', 'row'].filter((k) => Object.hasOwn(b, k)).length !== 1)
          throw Error('Invalid property binding.');
        if ('row' in b) {
          if (!safe(b.row) || Object.keys(b).length !== 1)
            throw Error('Invalid row property binding.');
        } else if ('state' in b) {
          if (typeof b.state !== 'string' || !Object.hasOwn(a.state, b.state))
            throw Error('Unknown state binding.');
        } else if (
          typeof b.query !== 'string' ||
          !Object.hasOwn(a.queries, b.query) ||
          !['count', 'sum'].includes(String(b.field)) ||
          (b.field === 'sum' && !a.queries[b.query].sum)
        )
          throw Error('Unknown query aggregate binding.');
      }
    }
    if (n.slots !== undefined) {
      dictionary(n.slots, 10);
      for (const children of Object.values(n.slots)) {
        if (!Array.isArray(children)) throw Error('A slot needs an array of nodes.');
        for (const child of children) walk(child, depth + 1);
      }
    }
  };
  for (const s of a.screens) {
    if (
      !object(s) ||
      !safe(s.id) ||
      screenIds.has(s.id) ||
      typeof s.title !== 'string' ||
      !s.title.trim() ||
      s.title.length > 100
    )
      throw Error('Invalid or duplicate screen.');
    screenIds.add(s.id);
    if (s.hidden !== undefined && typeof s.hidden !== 'boolean')
      throw Error('Screen visibility must be true or false.');
    if (
      s.badge !== undefined &&
      (!object(s.badge) ||
        !safe(s.badge.query) ||
        !Object.hasOwn(a.queries, s.badge.query) ||
        !['count', 'sum'].includes(String(s.badge.field)) ||
        (s.badge.field === 'sum' && !a.queries[s.badge.query].sum))
    )
      throw Error('Invalid screen badge.');
    if (
      (s.headerTitle !== undefined &&
        (typeof s.headerTitle !== 'string' || !s.headerTitle.trim() || s.headerTitle.length > 100)) ||
      (s.subtitle !== undefined &&
        (typeof s.subtitle !== 'string' || s.subtitle.length > 100)) ||
      (s.back !== undefined && !safe(s.back)) ||
      (s.backTone !== undefined && !['light', 'accent'].includes(s.backTone)) ||
      (s.hideNav !== undefined && typeof s.hideNav !== 'boolean') ||
      (s.icon !== undefined && !safe(s.icon)) ||
      (s.headerAlign !== undefined && !['start', 'center'].includes(s.headerAlign)) ||
      (s.enterActions !== undefined && !safe(s.enterActions))
    )
      throw Error('Invalid screen shell metadata.');
    walk(s.root, 0);
  }
  if (!screenIds.has(a.startScreen)) throw Error('Start screen is unavailable.');
  for (const action of Object.values(a.actions)) {
    if (
      !object(action) ||
      (action.kind === 'navigate' && !screenIds.has(action.screen)) ||
      (action.kind === 'set-state' &&
        (!Object.hasOwn(a.state, action.state) ||
          !(scalar(action.value)
            ? typeof action.value === typeof a.state[action.state]
            : object(action.value) &&
              Object.keys(action.value).length === 1 &&
              typeof a.state[action.state] === 'string' &&
              safe((action.value as { row?: unknown }).row)))) ||
      !['navigate', 'set-state', 'invoke-connector', 'invoke-native', 'sequence', 'save-record', 'delete-record'].includes(action.kind)
    )
      throw Error('Invalid app action.');
    if (
      action.kind === 'set-state' &&
      Object.values(a.queries).some((q) => q.pageState === action.state) &&
      !pageIndex(action.value)
    )
      throw Error('Pagination actions need a nonnegative integer page (0–9999).');
    if (action.kind === 'invoke-connector' || action.kind === 'invoke-native') {
      const ownerName = action.kind === 'invoke-connector' ? action.connector : action.plugin;
      const methodName = action.kind === 'invoke-connector' ? action.capability : action.method;
      for (const rk of ['resultState', 'resultToneState'] as const) {
        const rv = (action as Record<string, unknown>)[rk];
        if (
          rv !== undefined &&
          (typeof rv !== 'string' ||
            !Object.hasOwn(a.state, rv) ||
            typeof a.state[rv] !== 'string')
        )
          throw Error('Result state needs a declared text state.');
      }
      if (!safe(ownerName) || !safe(methodName))
        throw Error(
          action.kind === 'invoke-connector'
            ? 'Connector actions need a connector and capability name.'
            : 'Native actions need a plugin and method name.',
        );
      if (action.payload !== undefined) {
        if (!object(action.payload) || Object.keys(action.payload).length > 20)
          throw Error('Connector payloads need 0–20 bounded fields.');
        for (const [key, value] of Object.entries(action.payload)) {
          if (!safe(key)) throw Error('Invalid connector payload field.');
          const ok =
            scalar(value) ||
            value === null ||
            (object(value) &&
              Object.keys(value).length === 1 &&
              ('state' in value
                ? typeof value.state === 'string' && Object.hasOwn(a.state, value.state)
                : 'row' in value
                  ? safe((value as { row?: unknown }).row)
                  : 'value' in value
                  ? scalar(value.value) || value.value === null
                  : false));
          if (!ok) throw Error('Connector payload values must be literals or declared state.');
        }
      }
    }
    if (action.kind === 'save-record' || action.kind === 'delete-record') {
      if (!Object.hasOwn(a.queries, action.query)) throw Error('Unknown record action query.');
      if (action.kind === 'save-record') {
        if (!Array.isArray(action.fields) || !action.fields.length || action.fields.length > 30)
          throw Error('A form needs 1–30 declared fields.');
        const ids = new Set<string>();
        for (const f of action.fields) {
          if (
            !object(f) ||
            !safe(f.property) ||
            ids.has(f.property) ||
            (f.folder !== undefined && !fileRule(f)) ||
            (f.folder === undefined && (f.extensions !== undefined || f.maxBytes !== undefined)) ||
            (f.query !== undefined && (!safe(f.query) || !Object.hasOwn(a.queries, f.query))) ||
            (f.maxItems !== undefined &&
              (!Number.isInteger(f.maxItems) || f.maxItems < 1 || f.maxItems > 100)) ||
            (f.required !== undefined && typeof f.required !== 'boolean') ||
            (f.min !== undefined && !scalar(f.min)) ||
            (f.max !== undefined && !scalar(f.max)) ||
            (f.min !== undefined && typeof f.min !== 'number') ||
            (f.max !== undefined && typeof f.max !== 'number') ||
            (f.min !== undefined && f.max !== undefined && f.min > f.max)
          )
            throw Error('Invalid form field schema.');
          ids.add(f.property);
        }
        if (action.patch !== undefined) {
          if (action.steps !== undefined || !object(action.patch) ||
            typeof action.patch.recordState !== 'string' ||
            !Object.hasOwn(a.state, action.patch.recordState) ||
            typeof a.state[action.patch.recordState] !== 'string' ||
            !object(action.patch.values) ||
            Object.keys(action.patch.values).length !== action.fields.length ||
            action.fields.some((f) => !Object.hasOwn(action.patch!.values, f.property)) ||
            !Object.values(action.patch.values).every((v) => recordLiteral(v)))
            throw Error('Invalid record patch action.');
        }
      }
    }
  }
  for (const [id, action] of Object.entries(a.actions)) {
    const metadata = action as unknown as Record<string, unknown>;
    if (
      action.kind !== 'save-record' &&
      (metadata['steps'] !== undefined || metadata['onSuccess'] !== undefined)
    )
      throw Error('Record follow-ups apply only to save-record actions.');
    if (action.kind !== 'sequence' && metadata['actions'] !== undefined)
      throw Error('Use kind=sequence for UI action lists.');
    if (action.kind === 'sequence') uiActionLeaves(a, id);
    if (action.kind !== 'save-record') continue;
    if (action.onSuccess !== undefined) uiActionLeaves(a, action.onSuccess);
    if (action.steps === undefined) continue;
    if (!Array.isArray(action.steps) || !action.steps.length || action.steps.length > 8)
      throw Error('Record sequences need 1–8 companion steps.');
    const ids = new Set<string>();
    for (const step of action.steps) {
      if (
        !object(step) ||
        !safe(step.id) ||
        ids.has(step.id) ||
        !safe(step.action) ||
        (step.when !== undefined && !['save', 'create'].includes(step.when))
      )
        throw Error('Invalid or duplicate record sequence step.');
      ids.add(step.id);
      const target = a.actions[step.action];
      if (
        !target ||
        target.kind !== 'save-record' ||
        target.steps !== undefined ||
        target.onSuccess !== undefined
      )
        throw Error('Companion steps must reference leaf save-record actions.');
      if (
        !object(step.values) ||
        Object.keys(step.values).length !== target.fields.length ||
        target.fields.some((f) => !Object.hasOwn(step.values, f.property))
      )
        throw Error('Map every companion action field exactly once.');
      for (const binding of Object.values(step.values)) {
        if (
          !object(binding) ||
          Object.keys(binding).length !== 1 ||
          ('input' in binding
            ? typeof binding.input !== 'string' ||
              !action.fields.some((f) => f.property === binding.input)
            : 'state' in binding
              ? typeof binding.state !== 'string' || !Object.hasOwn(a.state, binding.state)
              : 'record' in binding
                ? !['id', 'relation'].includes(String(binding.record))
                : 'value' in binding
                  ? !recordLiteral(binding.value)
                  : true)
        )
          throw Error(
            'Step values must bind a declared input, state, record identity, or bounded literal.',
          );
      }
    }
  }
  return a;
}
function recordLiteral(v: unknown, depth = 0): boolean {
  return (
    v === null ||
    scalar(v) ||
    (depth < 2 &&
      Array.isArray(v) &&
      v.length <= 100 &&
      v.every((x) => recordLiteral(x, depth + 1)))
  );
}
function uiActionLeaves(
  app: AppComposition,
  id: string,
  stack: string[] = [],
): Exclude<AppAction, { kind: 'sequence' }>[] {
  if (!safe(id) || stack.includes(id) || stack.length >= 4)
    throw Error('UI action sequence has a missing action, cycle or depth above four.');
  const action = app.actions[id];
  if (!action) throw Error('UI action is unavailable.');
  if (
    action.kind === 'navigate' ||
    action.kind === 'set-state' ||
    action.kind === 'invoke-connector' ||
    action.kind === 'invoke-native' ||
    (action.kind === 'save-record' && action.patch !== undefined)
  )
    return [action];
  if (
    action.kind !== 'sequence' ||
    !Array.isArray(action.actions) ||
    !action.actions.length ||
    action.actions.length > 12
  )
    throw Error('UI sequences reference 1–12 navigation/state/connector/native actions, not record writes.');
  const leaves = action.actions.flatMap((child) => uiActionLeaves(app, child, [...stack, id]));
  if (
    leaves.length > 12 ||
    leaves.filter((a) => a.kind === 'navigate').length > 1 ||
    leaves.some((a, i) => a.kind === 'navigate' && i !== leaves.length - 1)
  )
    throw Error('UI sequences allow up to 12 steps and one final navigation.');
  return leaves;
}
export function connectorPayload(
  app: AppComposition,
  payload: Record<string, ConnectorPayloadValue> | undefined,
  state: Record<string, AppValue>,
  row?: AppRowContext,
): Record<string, AppValue | null> {
  const result: Record<string, AppValue | null> = {};
  for (const [key, value] of Object.entries(payload ?? {})) {
    if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
      if ('state' in value) {
        result[key] = state[String(value.state)] ?? '';
      } else if ('row' in value) {
        const prop = String((value as { row: string }).row);
        const v = prop === 'id' ? row?.id : row?.values?.[prop];
        if (v === undefined || v === null) result[key] = '';
        else if (scalar(v)) result[key] = v;
        else throw Error('Row payload needs a bounded scalar value.');
      } else {
        result[key] = (value as { value: AppValue | null }).value;
      }
    } else if (value === null || scalar(value)) {
      result[key] = value;
    } else {
      result[key] = '';
    }
  }
  return result;
}
export function appActionEffects(
  app: AppComposition,
  id: string,
  input: Record<string, AppValue> = {},
  row?: AppRowContext,
) {
  let state = appState(app, input);
  let screen: string | undefined;
  const connectorCalls: ConnectorCall[] = [];
  const nativeCalls: NativeCall[] = [];
  const recordCalls: RecordCall[] = [];
  for (const action of uiActionLeaves(app, id)) {
    if (action.kind === 'set-state') {
      if (action.value !== null && typeof action.value === 'object') {
        const prop = action.value.row;
        const v = prop === 'id' ? row?.id : row?.values?.[prop];
        if (typeof v !== 'string')
          throw Error('Row state needs a text row value from a row template.');
        state = updateAppState(app, state, action.state, v);
      } else state = updateAppState(app, state, action.state, action.value);
    }
    else if (action.kind === 'navigate') screen = action.screen;
    else if (action.kind === 'invoke-connector')
      connectorCalls.push({
        connector: action.connector,
        capability: action.capability,
        payload: connectorPayload(app, action.payload, state, row),
        ...(action.resultState ? { resultState: action.resultState } : {}),
        ...(action.resultToneState ? { resultToneState: action.resultToneState } : {}),
      });
    else if (action.kind === 'invoke-native')
      nativeCalls.push({
        plugin: action.plugin,
        method: action.method,
        payload: connectorPayload(app, action.payload, state, row),
        ...(action.resultState ? { resultState: action.resultState } : {}),
        ...(action.resultToneState ? { resultToneState: action.resultToneState } : {}),
      });
    else if (action.kind === 'save-record' && action.patch) {
      const recId = String(state[action.patch.recordState] ?? '');
      if (!recId) throw Error('Record patch needs a selected record.');
      recordCalls.push({
        action:
          Object.entries(app.actions).find(([, v]) => v === action)?.[0] ?? '',
        query: action.query,
        id: recId,
        values: { ...action.patch.values },
      });
    }
  }
  return {
    state,
    ...(screen ? { screen } : {}),
    ...(connectorCalls.length ? { connectorCalls } : {}),
    ...(nativeCalls.length ? { nativeCalls } : {}),
    ...(recordCalls.length ? { recordCalls } : {}),
  };
}
const compareText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const pageIndex = (v: unknown): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 9999;
export function appState(
  app: AppComposition,
  input: Record<string, AppValue> = {},
): Record<string, AppValue> {
  if (!object(input)) throw Error('Invalid app state.');
  const state = { ...app.state };
  for (const [key, value] of Object.entries(input)) {
    if (!Object.hasOwn(state, key) || !scalar(value) || typeof value !== typeof state[key])
      throw Error('Invalid app state: ' + key);
    state[key] = value;
  }
  for (const query of Object.values(app.queries))
    if (query.pageState && !pageIndex(state[query.pageState]))
      throw Error('Invalid pagination state.');
  return state;
}
export function updateAppState(
  app: AppComposition,
  current: Record<string, AppValue>,
  key: string,
  value: AppValue,
) {
  const next = appState(app, { ...current, [key]: value });
  if (current[key] !== value)
    for (const q of Object.values(app.queries)) {
      if (q.pageState && q.pageState !== key && q.filters?.some((f) => f.state === key))
        next[q.pageState] = 0;
    }
  return next;
}
export function queryAppRecords(
  source: string,
  files: Record<string, string>,
  query: string,
  input: Record<string, AppValue> = {},
  recordId?: string,
) {
  const app = validateAppComposition(source, files);
  if (!Object.hasOwn(app.queries, query)) throw Error('Unknown app query.');
  if (
    recordId !== undefined &&
    (typeof recordId !== 'string' ||
      !/^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$/.test(recordId) ||
      ['constructor', 'prototype', '__proto__'].includes(recordId))
  )
    throw Error('Invalid record identity.');
  return appQueries(
    app,
    files,
    appState(app, input),
    recordId === undefined ? undefined : { query, id: recordId },
  )[query];
}
export interface QueryResult {
  page: number;
  pageCount: number;
  offset: number;
  limit: number;
  recordId?: string;
  properties: Database['properties'];
  count: number;
  sum: number;
  rows: { id: string; values: Record<string, unknown> }[];
  titleProperty: string;
}
export function appQueries(
  app: AppComposition,
  files: Record<string, string>,
  state: Record<string, AppValue>,
  record?: { query: string; id?: string; ids?: string[]; search?: string; page?: number },
): Record<string, QueryResult> {
  state = appState(app, state);
  if (
    record &&
    ((record.page !== undefined && !pageIndex(record.page)) ||
      (record.search !== undefined &&
        (typeof record.search !== 'string' || record.search.length > 200)) ||
      (record.ids !== undefined && (!Array.isArray(record.ids) || record.ids.length > 100)))
  )
    throw Error('Invalid query window.');
  let bytes = 0;
  const cache = new Map<string, Database>(),
    allowed = new Set(Object.values(app.queries).map((q) => q.path));
  const get = (path: string): Database | null => {
    if (!allowed.has(path)) return null;
    if (cache.has(path)) return cache.get(path)!;
    const source = files[path];
    if (typeof source !== 'string') throw Error('Query database unavailable: ' + path);
    bytes += source.length;
    if (source.length > 2000000 || bytes > 4000000)
      throw Error('App query source exceeds its size limit.');
    const db = parseDatabase(source);
    if (db.rows.length > 10000) throw Error('App query supports at most 10,000 records.');
    cache.set(path, db);
    return db;
  };
  const evaluate = databaseEvaluator(get);
  return Object.fromEntries(
    Object.entries(app.queries).map(([id, q]) => {
      const db = get(q.path)!;
      for (const f of [...(q.filters ?? []), ...(q.sorts ?? [])])
        if (!db.properties.some((p) => p.id === f.property))
          throw Error('Unknown query property: ' + f.property);
      const numeric = (key: string) =>
        db.properties.some((p) => p.id === key && ['number', 'formula', 'rollup'].includes(p.type));
      if (q.sum && !numeric(q.sum))
        throw Error('Sum requires a native number or calculated property.');
      if (q.sumScale && typeof q.sumScale === 'string' && !numeric(q.sumScale))
        throw Error('Scale requires a native number or calculated property.');
      const cell = (row: Database['rows'][number], key: string) => {
        const c = evaluate(q.path, db, row, key);
        if (c.error) throw Error(c.error);
        return c.value;
      };
      const matches = (row: Database['rows'][number], f: QueryFilter) => {
        if (f.skipWhenEmpty && f.state !== undefined && state[f.state] === '') return true;
        const actual = cell(row, f.property),
          expected = f.state !== undefined ? state[f.state] : f.equals,
          compare = f.compare ?? 'eq';
        if (compare === 'eq') return actual === expected;
        if (actual == null || expected == null || actual === '' || expected === '') return false;
        const delta =
          typeof actual === 'number' && typeof expected === 'number'
            ? actual - expected
            : compareText(String(actual), String(expected));
        return compare === 'lte' ? delta <= 0 : delta >= 0;
      };
      let rows = db.rows.filter((row) => (q.filters ?? []).every((f) => matches(row, f)));
      if (record?.query === id && record.search) {
        const title = db.properties.find((p) => p.type === 'title')!.id,
          search = record.search.toLowerCase();
        rows = rows.filter((row) =>
          String(row.values[title] ?? '')
            .toLowerCase()
            .includes(search),
        );
      }
      rows = [...rows].sort((a, b) => {
        for (const s of q.sorts ?? []) {
          const av = cell(a, s.property),
            bv = cell(b, s.property);
          const n =
            typeof av === 'number' && typeof bv === 'number'
              ? av - bv
              : compareText(String(av ?? ''), String(bv ?? ''));
          if (n) return s.direction === 'desc' ? -n : n;
        }
        return q.sorts?.length ? compareText(a.id, b.id) : 0;
      });
      if (q.window) rows = rows.slice(0, q.window);
      let sum = 0;
      for (const row of rows) {
        const v = q.sum ? cell(row, q.sum) : 0;
        if (v !== null && v !== undefined && typeof v !== 'number')
          throw Error('Sum values must be numeric.');
        let scale = 1;
        if (typeof q.sumScale === 'number') scale = q.sumScale;
        else if (q.sumScale) {
          const s = cell(row, q.sumScale);
          if (s !== null && s !== undefined && s !== '' && typeof s !== 'number')
            throw Error('Scale values must be numeric.');
          scale = typeof s === 'number' ? s : 0;
        }
        sum += (typeof v === 'number' ? v : 0) * scale;
      }
      if (!Number.isFinite(sum) || Math.abs(sum) > 1e15)
        throw Error('Aggregate exceeds supported bounds.');
      const limit = q.limit ?? 25,
        pageCount = Math.max(1, Math.ceil(rows.length / limit));
      const requested =
        record?.query === id && record.page !== undefined
          ? record.page
          : q.pageState
            ? Number(state[q.pageState])
            : 0;
      const page = Math.min(requested, pageCount - 1),
        offset = page * limit;
      return [
        id,
        {
          count: rows.length,
          sum,
          page,
          pageCount,
          offset,
          limit,
          ...(record?.query === id && record.id !== undefined ? { recordId: record.id } : {}),
          rows: (record?.query === id && (record.id !== undefined || record.ids !== undefined)
            ? rows.filter((row) =>
                record.id !== undefined ? row.id === record.id : record.ids!.includes(row.id),
              )
            : rows.slice(offset, offset + limit)
          ).map((row) => ({
            id: row.id,
            values: Object.fromEntries(
              db.properties.map((p) => {
                const c = evaluate(q.path, db, row, p.id);
                return [p.id, c.error ? '#ERROR: ' + c.error : c.value];
              }),
            ),
          })),
          properties: db.properties,
          titleProperty: db.properties.find((p) => p.type === 'title')!.id,
        },
      ];
    }),
  );
}

export function appRowNodeCount(children: AppNode[]) {
  let count = 0;
  const walk = (n: AppNode) => {
    if (++count > APP_ROW_LIMITS.templateNodes)
      throw Error('Row templates support at most 40 component nodes.');
    Object.values(n.slots ?? {})
      .flat()
      .forEach(walk);
  };
  children.forEach(walk);
  return count;
}
export interface ResolvedAppNode {
  type: string;
  props: Record<string, AppValue>;
  source?: string;
  slots: Record<string, AppNode[]>;
  recordLayout?: RecordLayout;
  /** Resolved accessible presentation of a `library:` definition (not the `presentation` JSX string on a node). */
  componentPresentation?: ResolvedComponentPresentation;
}
export function resolveAppNode(
  app: AppComposition,
  node: AppNode,
  files: Record<string, string>,
  state: Record<string, AppValue>,
  queries: Record<string, QueryResult>,
  getRegistry?: () => ReturnType<typeof componentRegistry>,
  definitionOnly = false,
  getDefinitions?: () => ReturnType<typeof appDefinitionRegistry>,
  row?: AppRowContext,
): ResolvedAppNode {
  const chain: AppVariant[] = [];
  let type = node.component;
  while (Object.hasOwn(app.variants, type)) {
    if (chain.length >= 8) throw Error('Inheritance depth exceeded.');
    const v = app.variants[type];
    chain.unshift(v);
    type = v.base;
  }
  let overrides = Object.assign({}, ...chain.map((v) => v.props ?? {}), node.props ?? {});
  let presentation =
    node.presentation ??
    [...chain].reverse().find((v) => v.presentation !== undefined)?.presentation;
  let componentPresentation: ResolvedComponentPresentation | undefined;
  const release =
    node.release ?? [...chain].reverse().find((v) => v.release !== undefined)?.release;
  let presetLayout: RecordLayout | undefined;
  const preset = type.startsWith('preset:');
  if (preset) {
    const entry = (getDefinitions?.() ?? appDefinitionRegistry(files)).definitions[type.slice(7)];
    if (!entry) throw Error('App component is missing, invalid or has duplicate identity: ' + type);
    const d = entry.definition;
    if (d.disabled) throw Error('App component is disabled.');
    const selected =
      release === undefined || release === d.version
        ? d
        : d.previous.find((v) => v.version === release);
    if (!selected) throw Error('Pinned app component release is unavailable.');
    const spec = selected.definition;
    type = spec.base;
    overrides = Object.assign({}, spec.props ?? {}, overrides);
    presentation = presentation ?? spec.presentation;
    presetLayout = spec.recordLayout;
  }
  let schema: Record<string, Prop>, source: string | undefined;
  if (type.startsWith('library:')) {
    const id = type.slice(8),
      registry = getRegistry?.() ?? componentRegistry(files),
      entry = registry.definitions[id];
    if (!entry) throw Error('Library definition is missing or has duplicate identity: ' + id);
    const d = entry.definition;
    const selected: ComponentRelease =
      release === undefined || release === d.version
        ? d
        : (d.previous.find((v) => v.version === release) ??
          (() => {
            throw Error('Pinned library version is unavailable.');
          })());
    if (d.disabled) throw Error('Library component is disabled.');
    componentPresentation = resolveComponentPresentation(d);
    schema = Object.fromEntries(
      selected.properties.map((p) => [p.name, { type: p.type, default: p.default }]),
    );
    source = selected.source;
  } else {
    const catalog = APP_COMPONENTS[type];
    if (!catalog) throw Error('Component unavailable: ' + type);
    schema = catalog.props;
    if (release !== undefined && !preset)
      throw Error('Release pins apply to reusable components only.');
  }
  const values: Record<string, AppValue> = Object.fromEntries(
    Object.entries(schema).map(([k, p]) => [k, p.default]),
  );
  for (const [key, v] of Object.entries(overrides)) {
    if (!Object.hasOwn(schema, key)) throw Error('Unknown component property: ' + key);
    values[key] = v as AppValue;
  }
  for (const [key, b] of Object.entries(node.bindings ?? {})) {
    if (!Object.hasOwn(schema, key)) throw Error('Unknown bound property: ' + key);
    let v: unknown;
    if ('row' in b) {
      if (!row) throw Error('Row bindings require a record list row slot.');
      if (!ROW_BINDABLE[type]?.includes(key))
        throw Error('Row bindings can only change presentation properties.');
      const property = queries[row.query]?.properties.find((p) => p.id === b.row);
      if (!property) throw Error('Row property is unavailable: ' + b.row);
      if (['relation', 'files', 'multi-select'].includes(property.type))
        throw Error('Use a Row field value component for non-scalar fields.');
      v = row.values === undefined ? schema[key].default : row.values[b.row];
      if (v === null || v === undefined) v = schema[key].default;
      if (!scalar(v)) throw Error('Row binding needs a bounded scalar value.');
      if (schema[key].type === 'text') v = String(v);
    } else v = 'state' in b ? state[b.state] : queries[b.query]?.[b.field];
    if (v === undefined) throw Error('Binding value is unavailable.');
    values[key] = v as AppValue;
  }
  for (const [key, p] of Object.entries(schema)) {
    const v = values[key];
    if (
      !scalar(v) ||
      (p.type !== 'value' &&
        typeof v !== ({ text: 'string', number: 'number', checkbox: 'boolean' } as const)[p.type])
    )
      throw Error('Property type mismatch: ' + key);
  }
  if (
    type === 'ui.grid' &&
    (!Number.isInteger(values['columns']) ||
      Number(values['columns']) < 1 ||
      Number(values['columns']) > 4)
  )
    throw Error('Grid supports 1–4 columns.');
  if (
    type === 'ui.grid' &&
    (!Number.isInteger(values['mobileColumns']) ||
      Number(values['mobileColumns']) < 1 ||
      Number(values['mobileColumns']) > 2)
  )
    throw Error('Mobile grid supports 1–2 columns.');
  if (type === 'ui.stack' && (Number(values['gap']) < 0 || Number(values['gap']) > 64))
    throw Error('Stack gap must be 0–64.');
  if (type === 'ui.heading' && ![1, 2, 3].includes(Number(values['level'])))
    throw Error('Heading level must be 1–3.');
  if (
    ['ui.input', 'ui.select'].includes(type) &&
    !(definitionOnly && values['state'] === '') &&
    (!Object.hasOwn(app.state, String(values['state'])) ||
      typeof app.state[String(values['state'])] !== 'string')
  )
    throw Error('Input must bind a declared text state.');
  if (
    type === 'ui.switch' &&
    !(definitionOnly && values['state'] === '') &&
    (typeof app.state[String(values['state'])] !== 'boolean')
  )
    throw Error('Switch must bind a declared boolean state.');
  if (type === 'ui.switch') {
    const queryId = String(values['query'] ?? '');
    if (queryId && !Object.hasOwn(app.queries, queryId))
      throw Error('Switch query must name a declared query.');
    if (queryId && !safe(String(values['field'] ?? '')))
      throw Error('Switch field must name a boolean property.');
    for (const k of ['onAction', 'offAction'] as const) {
      const aid = String(values[k] ?? '');
      if (aid && !Object.hasOwn(app.actions, aid))
        throw Error('Switch toggle action must name a declared action.');
    }
  }
  if (type === 'ui.status-row') {
    for (const k of ['state', 'toneState']) {
      const sv = String(values[k] ?? '');
      if (sv && typeof app.state[sv] !== 'string')
        throw Error('Status row state needs a declared text state.');
    }
  }
  if (type === 'ui.button' && !definitionOnly) {
    for (const k of ['form', 'focus'] as const) {
      const targetId = String(values[k] ?? '');
      if (!targetId) continue;
      let target: AppNode | undefined;
      const findTarget = (n: AppNode): void => {
        if (n.id === targetId) target = n;
        Object.values(n.slots ?? {})
          .flat()
          .forEach(findTarget);
      };
      app.screens.forEach((s) => findTarget(s.root));
      if (!target) throw Error('Button ' + k + ' target is unavailable.');
      const component = (target as AppNode).component;
      if (!component.startsWith('preset:') && component !== 'ui.record-form')
        throw Error('Button ' + k + ' target must be a record form.');
    }
  }
  if (
    ['ui.records', 'ui.record-table'].includes(type) &&
    !(definitionOnly && values['query'] === '') &&
    !Object.hasOwn(app.queries, String(values['query']))
  )
    throw Error('Record list needs a declared query.');
  if (
    type === 'ui.button' &&
    values['action'] &&
    !Object.hasOwn(app.actions, String(values['action']))
  )
    throw Error('Button action is unavailable.');
  if (
    ['ui.records', 'ui.record-table'].includes(type) &&
    !(definitionOnly && values['query'] === '') &&
    values['titleProperty'] &&
    !queries[String(values['query'])]?.properties.some((p) => p.id === values['titleProperty'])
  )
    throw Error('Record title property is unavailable.');
  if (type === 'ui.record-form' && !(definitionOnly && values['action'] === '')) {
    const a = app.actions[String(values['action'])];
    if (!a || a.kind !== 'save-record') throw Error('Record form needs a save-record action.');
    if (
      values['recordState'] &&
      typeof app.state[String(values['recordState'])] !== 'string'
    )
      throw Error('Record form state needs a declared text state.');
  }
  if (['ui.records', 'ui.record-table'].includes(type) && values['deleteAction']) {
    const a = app.actions[String(values['deleteAction'])];
    if (!a || a.kind !== 'delete-record' || a.query !== values['query'])
      throw Error('Delete action must use the record list query.');
  }
  if (['ui.records', 'ui.record-table'].includes(type) && values['editForm']) {
    let form: AppNode | undefined;
    const find = (n: AppNode) => {
      if (n.id === values['editForm']) form = n;
      Object.values(n.slots ?? {})
        .flat()
        .forEach(find);
    };
    app.screens.forEach((s) => find(s.root));
    if (!form) throw Error('Edit form is unavailable.');
    const resolved = resolveAppNode(app, form, files, state, queries, getRegistry);
    const a = app.actions[String(resolved.props['action'])];
    if (
      resolved.type !== 'ui.record-form' ||
      !a ||
      a.kind !== 'save-record' ||
      a.query !== values['query']
    )
      throw Error('Edit form must use the record list query.');
  }
  if (type === 'ui.pagination' && !(definitionOnly && values['query'] === '')) {
    const q = app.queries[String(values['query'])];
    if (!q?.pageState) throw Error('Pagination needs a query with pageState.');
  }
  if (['ui.record-picker', 'ui.record-detail'].includes(type) && !definitionOnly) {
    if (
      !Object.hasOwn(app.queries, String(values['query'])) ||
      typeof app.state[String(values['state'])] !== 'string'
    )
      throw Error('Record selection needs a declared query and text state.');
  }
  if (type === 'ui.map' && !definitionOnly) {
    const q = queries[String(values['query'])];
    if (!q || typeof app.state[String(values['state'])] !== 'string')
      throw Error('A map needs a declared query and text state.');
    for (const key of ['lat', 'lon']) {
      const property = q.properties.find((item) => item.id === values[key]);
      if (!property || property.type !== 'number')
        throw Error('Map coordinates must be number properties.');
    }
    const label = q.properties.find((item) => item.id === values['label']);
    if (!label || !['title', 'text'].includes(label.type))
      throw Error('A map label must be a text property.');
  }
  if (
    type === 'ui.select' &&
    !(definitionOnly && values['options'] === '') &&
    (!String(values['options'])
      .split(',')
      .filter((v) => v.trim()).length ||
      String(values['options']).split(',').length > 100)
  )
    throw Error('Select needs 1–100 options.');
  if (type === 'ui.record-table' && values['fields']) {
    const ids = String(values['fields'])
      .split(',')
      .map((s) => s.trim());
    if (
      ids.length > 30 ||
      ids.some((id) => !queries[String(values['query'])]?.properties.some((p) => p.id === id))
    )
      throw Error('Table columns must reference native query properties.');
  }
  const recordLayout =
    node.recordLayout ??
    [...chain].reverse().find((v) => v.recordLayout !== undefined)?.recordLayout ??
    presetLayout;
  if (recordLayout !== undefined) {
    parseRecordLayout(recordLayout);
    if (!APP_COMPONENTS[type]?.recordLayout)
      throw Error('Record layouts apply only to native record forms and views.');
    if (presentation !== undefined || source !== undefined)
      throw Error('Choose a native record layout or a JSX presentation.');
    const action = type === 'ui.record-form' ? app.actions[String(values['action'])] : undefined;
    const queryId = action?.kind === 'save-record' ? action.query : String(values['query']);
    const query = queries[queryId];
    if (!query) throw Error('Record layout needs a declared native query.');
    if (type === 'ui.record-table' && values['fields'])
      throw Error('Use recordLayout or table fields, not both.');
    validateRecordLayout(
      recordLayout,
      query.properties.map((p) => p.id),
      action?.kind === 'save-record' ? action.fields.map((f) => f.property) : undefined,
    );
  }
  if (row && !ROW_COMPONENTS.includes(type))
    throw Error(
      'Row templates support read-only native presentation components; nested lists/forms/inputs are not supported.',
    );
  if (type === 'ui.record-value') {
    if (!row && !definitionOnly) throw Error('Row field values require a record list row slot.');
    if (row && !queries[row.query]?.properties.some((p) => p.id === values['property']))
      throw Error('Choose a property from the row query.');
  }
  if (type === 'ui.records' && node.slots?.['row']?.length) {
    appRowNodeCount(node.slots['row']);
    if (recordLayout || source !== undefined || presentation !== undefined)
      throw Error('Choose a row template, record layout or replacing JSX presentation.');
    if ((app.queries[String(values['query'])]?.limit ?? 25) > APP_ROW_LIMITS.pageRows)
      throw Error('Row templates support at most 50 rows per page.');
  }
  // Validation/design previews use a query-only stub row; give the effects
  // check a synthetic id so row-aware actions validate without real data.
  // Runtime rows always carry id+values, so this never applies to them.
  const validationRow =
    row && row.id === undefined && row.values === undefined
      ? { ...row, id: '__row__', values: {} }
      : row;
  if (row && type === 'ui.button' && values['action'])
    appActionEffects(app, String(values['action']), state, validationRow);
  for (const key of Object.keys(node.slots ?? {}))
    if (!APP_COMPONENTS[type]?.slots.includes(key))
      throw Error('Unsupported component slot: ' + key);
  if (presentation !== undefined) source = presentation;
  if (source !== undefined) {
    const walk = (nodes: TemplateNode[]) => {
      for (const n of nodes) {
        if (n.expression) {
          const r = inspectFormula(n.expression);
          if (
            r.error ||
            r.unknownFunctions.length ||
            r.dependencies.some((d) => !Object.hasOwn(values, d.name))
          )
            throw Error(
              'JSX expression references an unsupported function or undeclared property.',
            );
        }
        if (n.tag === 'Value' && !Object.hasOwn(values, n.attrs?.['property'] ?? ''))
          throw Error('JSX references an undeclared property.');
        if (row && n.tag === 'Button') appActionEffects(app, n.attrs?.['action'] ?? '', state, validationRow);
        if (n.tag === 'Button' && !Object.hasOwn(app.actions, n.attrs?.['action'] ?? ''))
          throw Error('JSX action is unavailable.');
        walk(n.children ?? []);
      }
    };
    walk(parseComponentTemplate(source));
  }
  return {
    type,
    props: values,
    source,
    slots: node.slots ?? {},
    ...(recordLayout ? { recordLayout } : {}),
    ...(componentPresentation ? { componentPresentation } : {}),
  };
}
export function createAppResolver(
  app: AppComposition,
  files: Record<string, string>,
  state: Record<string, AppValue>,
  queries: Record<string, QueryResult>,
) {
  let registry: ReturnType<typeof componentRegistry> | undefined;
  let definitions: ReturnType<typeof appDefinitionRegistry> | undefined;
  let expanded = 0;
  const counted = new Set<string>();
  return (node: AppNode, definitionOnly = false, row?: AppRowContext) => {
    const result = resolveAppNode(
      app,
      node,
      files,
      state,
      queries,
      () => {
        if (!registry) registry = componentRegistry(files);
        return registry;
      },
      definitionOnly,
      () => (definitions ??= appDefinitionRegistry(files)),
      row,
    );
    if (result.type === 'ui.records' && node.slots?.['row']?.length && !counted.has(node.id)) {
      counted.add(node.id);
      expanded +=
        appRowNodeCount(node.slots['row']) *
        (app.queries[String(result.props['query'])].limit ?? 25);
      if (expanded > APP_ROW_LIMITS.expandedNodes)
        throw Error('App row templates exceed the 2000 expanded-node budget.');
    }
    return result;
  };
}
export function validateAppComposition(source: string, files: Record<string, string> = {}) {
  const app = parseAppComposition(source),
    queries = appQueries(app, files, app.state);
  for (const a of Object.values(app.actions))
    if (a.kind === 'save-record') {
      const q = queries[a.query];
      if (!a.patch && !a.fields.some((f) => f.property === q.titleProperty))
        throw Error('A save action must include the title property.');
      for (const f of a.fields) {
        const p = q.properties.find((p) => p.id === f.property);
        if (
          !p ||
          ![
            'title',
            'text',
            'number',
            'checkbox',
            'date',
            'select',
            'status',
            'relation',
            'files',
          ].includes(p.type)
        )
          throw Error('Field needs its specialized native editor.');
        if (p.type !== 'files' && f.folder !== undefined)
          throw Error('File options require a files property.');
        if (p.type === 'relation') {
          if (!f.query || !p.database || app.queries[f.query]?.path !== p.database)
            throw Error('Relation field needs a declared query for its target database.');
        } else if (p.type === 'files') {
          if (!fileRule(f) || f.query !== undefined)
            throw Error('File fields need a configured vault folder.');
        } else if (f.query !== undefined || f.maxItems !== undefined || f.folder !== undefined)
          throw Error('Relation options require a relation property.');
        if ((f.min !== undefined || f.max !== undefined) && p.type !== 'number')
          throw Error('Numeric bounds require a number property.');
      }
    }
  const resolve = createAppResolver(app, files, app.state, queries);
  const walk = (n: AppNode, row?: AppRowContext) => {
    const r = resolve(n, false, row);
    for (const [slot, children] of Object.entries(n.slots ?? {}))
      for (const child of children) walk(child, appSlotRowContext(r, slot, row));
  };
  for (const screen of app.screens) walk(screen.root);
  for (const id of Object.keys(app.variants))
    resolve({ id: 'validate-variant', component: id }, true);
  return app;
}
export function appSlotRowContext(
  node: ResolvedAppNode,
  slot: string,
  row?: AppRowContext,
): AppRowContext | undefined {
  return node.type === 'ui.records' && slot === 'row'
    ? { query: String(node.props['query']) }
    : row;
}
export function updateAppNode(
  app: AppComposition,
  id: string,
  edit: (node: AppNode) => void,
): AppComposition {
  const next = JSON.parse(JSON.stringify(app)) as AppComposition;
  let found = false;
  const walk = (n: AppNode) => {
    if (n.id === id) {
      edit(n);
      found = true;
    }
    for (const children of Object.values(n.slots ?? {})) children.forEach(walk);
  };
  next.screens.forEach((s) => walk(s.root));
  if (!found) throw Error('Node no longer exists.');
  return next;
}
export function compositionStarter() {
  const database: Database = {
    version: 1,
    name: 'Records',
    properties: [
      { id: 'name', name: 'Name', type: 'title' },
      { id: 'category', name: 'Category', type: 'text' },
      { id: 'amount', name: 'Amount', type: 'number' },
    ],
    rows: [],
    views: [
      { id: 'all', name: 'All records', type: 'table', filters: [], filterMode: 'and', sorts: [] },
    ],
    templates: [],
  };
  const app: AppComposition = {
    version: 2,
    kind: 'mindspace-app',
    title: 'Personal hub',
    startScreen: 'overview',
    state: { category: '' },
    queries: {
      all: { path: 'App/Records.database.json', sum: 'amount' },
      filtered: {
        path: 'App/Records.database.json',
        sum: 'amount',
        filters: [{ property: 'category', state: 'category', skipWhenEmpty: true }],
      },
    },
    variants: { 'summary-card': { base: 'ui.metric', props: { unit: 'records' } } },
    actions: {
      'show-records': { kind: 'navigate', screen: 'records' },
      clear: { kind: 'set-state', state: 'category', value: '' },
    },
    screens: [
      {
        id: 'overview',
        title: 'Overview',
        root: {
          id: 'overview-root',
          component: 'ui.stack',
          slots: {
            content: [
              {
                id: 'welcome',
                component: 'ui.heading',
                props: { text: 'Your personal hub', level: 1 },
              },
              {
                id: 'intro',
                component: 'ui.text',
                props: { text: 'One composition. Shared components. Your data.' },
              },
              {
                id: 'metrics',
                component: 'ui.grid',
                slots: {
                  content: [
                    {
                      id: 'count',
                      component: 'summary-card',
                      props: { label: 'Records' },
                      bindings: { value: { query: 'all', field: 'count' } },
                    },
                    {
                      id: 'total',
                      component: 'ui.metric',
                      props: { label: 'Total amount' },
                      bindings: { value: { query: 'all', field: 'sum' } },
                    },
                  ],
                },
              },
              {
                id: 'open-records',
                component: 'ui.button',
                props: { label: 'Browse records', action: 'show-records' },
              },
            ],
          },
        },
      },
      {
        id: 'records',
        title: 'Records',
        root: {
          id: 'records-root',
          component: 'ui.stack',
          slots: {
            content: [
              { id: 'records-heading', component: 'ui.heading', props: { text: 'Your records' } },
              {
                id: 'filter',
                component: 'ui.input',
                props: { label: 'Category (exact match)', state: 'category' },
              },
              {
                id: 'clear',
                component: 'ui.button',
                props: { label: 'Clear category', action: 'clear' },
              },
              {
                id: 'filtered-count',
                component: 'summary-card',
                props: { label: 'Category matches' },
                bindings: { value: { query: 'filtered', field: 'count' } },
              },
              { id: 'records-list', component: 'ui.records', props: { query: 'filtered' } },
            ],
          },
        },
      },
    ],
    theme: { accent: 'teal' },
  };
  return {
    app,
    files: [
      { path: 'App/Records.database.json', text: JSON.stringify(database, null, 2) },
      { path: 'Mindspace.app.json', text: JSON.stringify(app, null, 2) },
    ],
  };
}
