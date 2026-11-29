import { richHasContent } from './app-rich-text';
import { fileAllowed, appFilePath, type AppFileInfo } from './app-file-policy';
import { parseDatabase, serializeDatabase, type DbProperty, type DbRow } from './database';
import {
  validateAppComposition,
  appQueries,
  appState,
  type AppValue,
  type AppComposition,
  type RecordField,
} from './app-composition';
import type { FormulaValue } from './formula';
export interface AppRecordChange {
  action: string;
  id: string;
  mode: 'create' | 'update' | 'delete';
  values: Record<string, FormulaValue>;
  state: Record<string, AppValue>;
}
export const editableRecordTypes = [
  'title',
  'text',
  'number',
  'checkbox',
  'date',
  'select',
  'status',
  'relation',
  'files',
];
export function recordValues(
  properties: DbProperty[],
  fields: RecordField[],
  input: Record<string, FormulaValue>,
  context?: {
    app: AppComposition;
    files: Record<string, string>;
    state: Record<string, AppValue>;
    assets?: AppFileInfo[];
  },
): Record<string, FormulaValue> {
  if (
    !input ||
    typeof input !== 'object' ||
    Array.isArray(input) ||
    Object.keys(input).some((k) => !fields.some((f) => f.property === k))
  )
    throw Error('Submit only the fields declared by this action.');
  const values: Record<string, FormulaValue> = {};
  for (const f of fields) {
    const p = properties.find((p) => p.id === f.property);
    if (!p || !editableRecordTypes.includes(p.type))
      throw Error('This field needs its specialized native editor: ' + f.property);
    let v = input[p.id];
    if (v === undefined) throw Error('Missing field: ' + p.name);
    if (p.type === 'files') {
      if (
        !Array.isArray(v) ||
        v.length > (f.maxItems ?? 100) ||
        v.some((path) => !appFilePath(path)) ||
        new Set(v).size !== v.length
      )
        throw Error(p.name + ': choose up to ' + (f.maxItems ?? 100) + ' distinct vault files.');
      const assets = context?.assets ?? [];
      if (v.some((path) => !assets.some((file) => file.path === path && fileAllowed(f, file))))
        throw Error(
          p.name + ': a file is unavailable or outside the configured folder/type/size limits.',
        );
    } else if (p.type === 'relation') {
      if (
        !Array.isArray(v) ||
        v.length > (f.maxItems ?? 100) ||
        v.some((id) => typeof id !== 'string' || !id || id.length > 200) ||
        new Set(v).size !== v.length
      )
        throw Error(p.name + ': choose up to ' + (f.maxItems ?? 100) + ' distinct records.');
      if (!context || !f.query || context.app.queries[f.query]?.path !== p.database)
        throw Error(p.name + ': relation query unavailable.');
      if (v.length) {
        const available = appQueries(context.app, context.files, context.state, {
          query: f.query,
          ids: v as string[],
        })[f.query].rows;
        if (v.some((id) => !available.some((row) => row.id === id)))
          throw Error(p.name + ': a selected record is unavailable or outside the relation query.');
      }
    } else if (p.type === 'number') {
      if (v !== null && (typeof v !== 'number' || !Number.isFinite(v) || Math.abs(v) > 1e12))
        throw Error(p.name + ': enter a finite number.');
      if (
        v !== null &&
        ((f.min !== undefined && Number(v) < f.min) || (f.max !== undefined && Number(v) > f.max))
      )
        throw Error(p.name + ': outside the allowed range.');
    } else if (p.type === 'checkbox') {
      if (typeof v !== 'boolean') throw Error(p.name + ': use true or false.');
    } else {
      if (typeof v !== 'string' || v.length > 10000)
        throw Error(p.name + ': enter text up to 10,000 characters.');
      if (p.type === 'title') v = v.trim();
      if (
        (p.type === 'select' || p.type === 'status') &&
        v !== '' &&
        !(p.options ?? []).includes(v)
      )
        throw Error(p.name + ': choose an available option.');
      if (p.type === 'date' && v !== '') {
        const day = v.slice(0, 10);
        if (
          !/^\d{4}-\d{2}-\d{2}(?:T.+)?$/.test(v) ||
          !Number.isFinite(Date.parse(v)) ||
          new Date(day + 'T12:00:00Z').toISOString().slice(0, 10) !== day
        )
          throw Error(p.name + ': enter a valid ISO date.');
      }
    }
    if (
      (f.required || p.type === 'title') &&
      (v === null ||
        (typeof v === 'string' &&
          (!v.trim() || (p.contentFormat === 'markdown' && !richHasContent(v)))) ||
        (Array.isArray(v) && !v.length))
    )
      throw Error(p.name + ' is required.');
    values[p.id] = v;
  }
  return values;
}
export function recordActionContext(
  app: AppComposition,
  actionId: string,
  files: Record<string, string>,
  state: Record<string, AppValue>,
) {
  const action = app.actions[actionId];
  if (!action || !['save-record', 'delete-record'].includes(action.kind))
    throw Error('Choose a declared record action.');
  if (action.kind !== 'save-record' && action.kind !== 'delete-record')
    throw Error('Record action unavailable.');
  const q = app.queries[action.query];
  if (!q) throw Error('Record query unavailable.');
  const context = appState(app, state);
  const db = parseDatabase(files[q.path]);
  if (db.rows.length > 10000) throw Error('Record database exceeds 10,000 rows.');
  return { action, q, db, state: context };
}
export function prepareAppRecord(
  source: string,
  files: Record<string, string>,
  revision: number,
  change: AppRecordChange,
  now: string,
  assets: AppFileInfo[] = [],
  sequence = false,
) {
  const app = validateAppComposition(source, files),
    { action, q, db, state } = recordActionContext(app, change.action, files, change.state);
  if (action.kind === 'save-record' && action.steps?.length && !sequence)
    throw Error('Use prepare_app_record_sequence for this multi-record action.');
  if (!Number.isInteger(revision) || revision < 1 || !Number.isFinite(Date.parse(now)))
    throw Error('Read the current revision before saving.');
  if (
    !/^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$/.test(change.id) ||
    ['constructor', 'prototype', '__proto__'].includes(change.id)
  )
    throw Error('Invalid record identity.');
  const old = db.rows.find((r) => r.id === change.id);
  if (
    (change.mode === 'delete' && action.kind !== 'delete-record') ||
    (change.mode !== 'delete' && action.kind !== 'save-record') ||
    !['create', 'update', 'delete'].includes(change.mode)
  )
    throw Error('Action does not allow this operation.');
  if (change.mode === 'create' && old) throw Error('Record identity already exists.');
  if (change.mode !== 'create' && !old) throw Error('Record no longer exists.');
  if (old) {
    const eligible = appQueries(app, files, state, { query: action.query, id: old.id })[
      action.query
    ].rows.some((r) => r.id === old.id);
    if (!eligible) throw Error('The record is outside this action query.');
  }
  if (change.mode === 'delete') {
    db.rows = db.rows.filter((r) => r.id !== change.id);
  } else {
    if (action.kind !== 'save-record') throw Error('Save action required.');
    const values = recordValues(db.properties, action.fields, change.values, {
        app,
        files,
        state,
        assets,
      }),
      row: DbRow = {
        ...(old ?? {}),
        id: change.id,
        values: { ...(old?.values ?? {}), ...values },
        created: old?.created ?? now,
        updated: now,
        ...(old?.page ? { page: old.page } : {}),
      };
    db.rows = old ? db.rows.map((r) => (r.id === old.id ? row : r)) : [...db.rows, row];
    if (db.rows.length > 10000) throw Error('Record database exceeds 10,000 rows.');
    const nextFiles = { ...files, [q.path]: serializeDatabase(db) };
    if (
      !appQueries(app, nextFiles, state, { query: action.query, id: row.id })[
        action.query
      ].rows.some((r) => r.id === row.id)
    )
      throw Error('Saved values must match the action query.');
  }
  const text = serializeDatabase(db);
  if (text.length > 2000000) throw Error('Record database exceeds 2 MB.');
  return { kind: 'update', path: q.path, text, expectedRevision: revision };
}
export function expenseStarter() {
  const path = 'Apps/Expenses/Transactions.database.json';
  const database = {
    version: 1,
    name: 'Transactions',
    properties: [
      { id: 'name', name: 'Description', type: 'title' },
      { id: 'date', name: 'Date', type: 'date' },
      { id: 'amount', name: 'Amount', type: 'number' },
      { id: 'fee', name: 'Fee', type: 'number' },
      { id: 'currency', name: 'Currency', type: 'select', options: ['INR', 'USD', 'EUR', 'GBP'] },
      {
        id: 'category',
        name: 'Category',
        type: 'select',
        options: ['Food', 'Travel', 'Shopping', 'Bills', 'Health', 'Other'],
      },
      { id: 'paid', name: 'Paid', type: 'checkbox' },
      { id: 'notes', name: 'Notes', type: 'text' },
      { id: 'total', name: 'Total', type: 'formula', formula: 'sum(prop("Amount"), prop("Fee"))' },
    ],
    rows: [],
    views: [
      {
        id: 'all',
        name: 'All transactions',
        type: 'table',
        filters: [],
        filterMode: 'and',
        sorts: [{ property: 'date', direction: 'desc' }],
      },
    ],
    templates: [],
  };
  const app: AppComposition = {
    version: 2,
    kind: 'mindspace-app',
    title: 'Expenses',
    startScreen: 'overview',
    state: { currency: 'INR', selected: '', page: 0 },
    queries: {
      transactions: {
        path,
        pageState: 'page',
        sum: 'total',
        filters: [{ property: 'currency', state: 'currency' }],
        sorts: [{ property: 'date', direction: 'desc' }],
        limit: 50,
      },
    },
    variants: {
      'currency-filter': {
        base: 'ui.select',
        props: { label: 'Currency', state: 'currency', options: 'INR,USD,EUR,GBP' },
      },
    },
    actions: {
      save: {
        kind: 'save-record',
        query: 'transactions',
        fields: [
          { property: 'name', required: true },
          { property: 'date', required: true },
          { property: 'amount', required: true, min: 0 },
          { property: 'fee', min: 0 },
          { property: 'currency', required: true },
          { property: 'category', required: true },
          { property: 'paid' },
          { property: 'notes' },
        ],
      },
      remove: { kind: 'delete-record', query: 'transactions' },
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
                id: 'title',
                component: 'ui.heading',
                props: { text: 'Your money, clearly.', level: 1 },
              },
              {
                id: 'intro',
                component: 'ui.text',
                props: {
                  text: 'Log transactions, review calculated totals and keep each currency separate.',
                },
              },
              { id: 'currency-overview', component: 'currency-filter' },
              {
                id: 'metrics',
                component: 'ui.grid',
                slots: {
                  content: [
                    {
                      id: 'total',
                      component: 'ui.metric',
                      props: { label: 'Recorded total' },
                      bindings: {
                        value: { query: 'transactions', field: 'sum' },
                        unit: { state: 'currency' },
                      },
                    },
                    {
                      id: 'count',
                      component: 'ui.metric',
                      props: { label: 'Transactions' },
                      bindings: { value: { query: 'transactions', field: 'count' } },
                    },
                  ],
                },
              },
              {
                id: 'recent',
                component: 'ui.records',
                props: { query: 'transactions', empty: 'No transactions in this currency yet.' },
              },
              {
                id: 'overview-pages',
                component: 'ui.pagination',
                props: { query: 'transactions', label: 'Transactions' },
              },
            ],
          },
        },
      },
      {
        id: 'records',
        title: 'Transactions',
        root: {
          id: 'records-root',
          component: 'ui.stack',
          slots: {
            content: [
              {
                id: 'records-title',
                component: 'ui.heading',
                props: { text: 'Transactions', level: 1 },
              },
              { id: 'currency-records', component: 'currency-filter' },
              {
                id: 'record-pages',
                component: 'ui.pagination',
                props: { query: 'transactions', label: 'Transactions' },
              },
              { id: 'entry-form', component: 'ui.record-form', props: { action: 'save' } },
              {
                id: 'entries',
                component: 'ui.record-table',
                props: {
                  query: 'transactions',
                  editForm: 'entry-form',
                  deleteAction: 'remove',
                  fields: 'name,date,amount,fee,total,currency,category,paid',
                },
              },
            ],
          },
        },
      },
      {
        id: 'details',
        title: 'Details',
        root: {
          id: 'detail-root',
          component: 'ui.stack',
          slots: {
            content: [
              {
                id: 'detail-pages',
                component: 'ui.pagination',
                props: { query: 'transactions', label: 'Transactions' },
              },
              {
                id: 'pick-record',
                component: 'ui.record-picker',
                props: { query: 'transactions', state: 'selected', label: 'Transaction' },
              },
              {
                id: 'detail',
                component: 'ui.record-detail',
                props: { query: 'transactions', state: 'selected' },
              },
            ],
          },
        },
      },
    ],
    theme: { accent: 'blue' },
  };
  return {
    app,
    files: [
      { path, text: JSON.stringify(database, null, 2) },
      { path: 'Mindspace.app.json', text: JSON.stringify(app, null, 2) },
    ],
  };
}
export interface RecordDraft {
  id: string;
  values: Record<string, FormulaValue>;
  base: { app: number; data: number };
  attempted: boolean;
}
export function readRecordDraft(raw: string | null, fields: RecordField[]): RecordDraft | null {
  if (!raw) return null;
  if (raw.length > 400000) throw Error('Saved draft exceeds its supported size.');
  const d = JSON.parse(raw) as RecordDraft;
  if (
    !d ||
    typeof d.id !== 'string' ||
    !/^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$/.test(d.id) ||
    !d.base ||
    !Number.isInteger(d.base.app) ||
    d.base.app < 1 ||
    !Number.isInteger(d.base.data) ||
    d.base.data < 1 ||
    typeof d.attempted !== 'boolean' ||
    !d.values ||
    typeof d.values !== 'object' ||
    Array.isArray(d.values) ||
    Object.keys(d.values).length !== fields.length ||
    fields.some((f) => !Object.hasOwn(d.values, f.property)) ||
    Object.entries(d.values).some(([key, v]) => {
      if (fields.find((f) => f.property === key)?.folder !== undefined)
        return !(
          Array.isArray(v) &&
          v.length <= 100 &&
          new Set(v).size === v.length &&
          v.every(appFilePath)
        );
      if (fields.find((f) => f.property === key)?.query !== undefined)
        return !(
          Array.isArray(v) &&
          v.length <= 100 &&
          new Set(v).size === v.length &&
          v.every((id) => typeof id === 'string' && id.length > 0 && id.length <= 200)
        );
      return !(
        v === null ||
        typeof v === 'boolean' ||
        (typeof v === 'number' && Number.isFinite(v)) ||
        (typeof v === 'string' && v.length <= 10000)
      );
    })
  )
    throw Error('Saved draft no longer matches the form schema. Download it before discarding.');
  return d;
}
