import { RecordSections } from './record-layout.react';
import { recordSlots, type RecordLayout } from './lib/app-record-layout';
import { RichField, RichValue } from './rich-field.react';
import { FileField, FileLinks } from './file-field.react';
import type { AppFileInfo } from './lib/app-file-policy';
import { RelationField } from './relation-field.react';
import { exportFile } from './lib/file-export';
import * as React from 'react';
import {
  recordValues,
  readRecordDraft,
  type RecordDraft,
  type AppRecordChange,
} from './lib/app-records';
import {
  type AppComposition,
  type AppValue,
  type QueryResult,
  type RecordField,
} from './lib/app-composition';
import type { FormulaValue } from './lib/formula';
import { formatNumberValue, parseDatabase } from './lib/database';
const h = React.createElement;
const text = (v: unknown) =>
  v === undefined || v === null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v);
export interface RecordFormProps {
  scope: string;
  node: string;
  actionId: string;
  label: string;
  layout?: RecordLayout;
  app: AppComposition;
  state: Record<string, AppValue>;
  files: Record<string, string>;
  assets: AppFileInfo[];
  upload: (action: string, property: string, revision: number, file: File) => Promise<AppFileInfo>;
  download: (path: string) => Promise<void>;
  recordId?: string;
  revision: number;
  dataRevision: number;
  disabled: boolean;
  pending: boolean;
  completion: number;
  status: string;
  hideActions?: boolean;
  hideRequiredMark?: boolean;
  submitLabel?: string;
  save: (change: AppRecordChange, appRevision: number, dataRevision: number) => Promise<void>;
  dirty: (node: string, dirty: boolean) => void;
  done: (saved?: boolean, appRevision?: number) => void;
}
export function RecordForm(p: RecordFormProps) {
  const action = p.app.actions[p.actionId];
  if (action.kind !== 'save-record') return null;
  const query = p.app.queries[action.query],
    db = parseDatabase(p.files[query.path]),
    row = p.recordId ? db.rows.find((r) => r.id === p.recordId) : undefined;
  const companionCount =
    action.steps?.filter((step) => !p.recordId || step.when !== 'create').length ?? 0;
  const defaults = () =>
    Object.fromEntries(
      action.fields.map((f) => {
        const property = db.properties.find((p) => p.id === f.property)!;
        let value: FormulaValue =
          row?.values[f.property] ??
          (['relation', 'files'].includes(property.type)
            ? []
            : property.type === 'checkbox'
              ? false
              : property.type === 'date'
                ? localDate()
                : '');
        for (const filter of query.filters ?? [])
          if (!row && filter.property === f.property) {
            const v = filter.state !== undefined ? p.state[filter.state] : filter.equals;
            if (v !== undefined && !(filter.skipWhenEmpty && v === '')) value = v;
          }
        return [f.property, value];
      }),
    );
  const draftKey = p.scope
    ? p.scope +
      '-form-' +
      encodeURIComponent(JSON.stringify([p.node, p.actionId, query.path, p.recordId ?? 'new']))
    : '';
  const [stored] = React.useState(() => {
    let raw: string | null = null;
    try {
      raw = draftKey ? localStorage.getItem(draftKey) : null;
      return { draft: readRecordDraft(raw, action.fields), raw, error: '' };
    } catch (e) {
      return { draft: null, raw, error: (e as Error).message };
    }
  });
  const [fileBusy, setFileBusy] = React.useState(false);
  const [recoveryBlocked, setRecoveryBlocked] = React.useState(!!stored.error);

  const identity = React.useRef(p.recordId ?? stored.draft?.id ?? crypto.randomUUID());
  const [values, setValues] = React.useState<Record<string, FormulaValue>>(
      () => stored.draft?.values ?? defaults(),
    ),
    [dirty, setDirty] = React.useState(!!stored.draft),
    [error, setError] = React.useState(stored.error),
    [base, setBase] = React.useState(
      stored.draft?.base ?? { app: p.revision, data: p.dataRevision },
    );
  const attempted = React.useRef(stored.draft?.attempted ?? false),
    completion = React.useRef(p.completion);
  React.useEffect(() => {
    p.dirty(p.node, dirty);
    return () => p.dirty(p.node, false);
  }, [dirty]);
  React.useEffect(() => {
    if (!dirty) {
      setBase({ app: p.revision, data: p.dataRevision });
      setValues(defaults());
    }
  }, [p.revision, p.dataRevision, p.recordId]);
  React.useEffect(() => {
    if (!dirty || !draftKey) return;
    try {
      localStorage.setItem(
        draftKey,
        JSON.stringify({
          id: identity.current,
          values,
          base,
          attempted: attempted.current,
        } satisfies RecordDraft),
      );
    } catch {
      setError('Draft recovery storage is unavailable. Download the draft or keep this page open.');
    }
  }, [values, dirty, base]);
  const finish = (saved = false) => {
    if (saved && !attempted.current) return;
    attempted.current = false;
    if (draftKey)
      try {
        localStorage.removeItem(draftKey);
      } catch {
        /* The visible draft remains downloadable. */
      }
    setRecoveryBlocked(false);
    identity.current = p.recordId ?? crypto.randomUUID();
    setDirty(false);
    setError('');
    setBase({ app: p.revision, data: p.dataRevision });
    setValues(defaults());
    p.done(saved, base.app);
  };
  React.useEffect(() => {
    if (completion.current !== p.completion) {
      completion.current = p.completion;
      if (
        attempted.current &&
        !p.pending &&
        (p.status.startsWith('Saved') || p.status.startsWith('Save recovered'))
      )
        finish(true);
    }
  }, [p.completion, p.pending, p.status]);
  const change = (key: string, value: FormulaValue) => {
    p.dirty(p.node, true);
    setValues((v) => ({ ...v, [key]: value }));
    setDirty(true);
    setError('');
  };
  const renderField = (f: RecordField, label?: string) => {
    const native = db.properties.find((p) => p.id === f.property)!,
      property = label ? { ...native, name: label } : native,
      value = values[f.property];
    const common = {
      disabled: p.disabled || recoveryBlocked,
      required: f.required || property.type === 'title',
      name: f.property,
      'aria-label': property.name,
    };
    if (property.type === 'text' && property.contentFormat === 'markdown')
      return h(RichField, {
        key: JSON.stringify([f.property, identity.current]),
        label: property.name,
        value: text(value),
        required: f.required,
        disabled: p.disabled || recoveryBlocked,
        change: (v: string) => change(f.property, v),
      });
    if (property.type === 'files')
      return h(FileField, {
        key: JSON.stringify([f.property, identity.current]),
        app: p.app,
        files: p.files,
        assets: p.assets,
        action: p.actionId,
        property: f.property,
        label: property.name,
        field: f,
        value,
        disabled: p.disabled || recoveryBlocked,
        change: (v: FormulaValue) => change(f.property, v),
        download: p.download,
        upload: async (file: File) => {
          p.dirty(p.node, true);
          setDirty(true);
          setFileBusy(true);
          try {
            return await p.upload(p.actionId, f.property, base.app, file);
          } finally {
            setFileBusy(false);
          }
        },
      });
    if (property.type === 'relation')
      return h(RelationField, {
        key: f.property,
        app: p.app,
        files: p.files,
        state: p.state,
        action: p.actionId,
        field: f,
        property,
        value,
        disabled: p.disabled || recoveryBlocked,
        change: (v: FormulaValue) => change(f.property, v),
      });
    let input: React.ReactNode;
    if (property.type === 'checkbox')
      input = h('input', {
        ...common,
        required: false,
        type: 'checkbox',
        checked: value === true,
        onChange: (e: React.ChangeEvent<HTMLInputElement>) => change(f.property, e.target.checked),
      });
    else if (['select', 'status'].includes(property.type))
      input = h(
        'select',
        {
          ...common,
          value: text(value),
          onChange: (e: React.ChangeEvent<HTMLSelectElement>) => change(f.property, e.target.value),
        },
        h('option', { value: '' }, 'Choose…'),
        ...(property.options ?? []).map((o) => h('option', { key: o, value: o }, o)),
      );
    else {
      const formattedNumber =
        property.type === 'number' && property.numberFormat && typeof value === 'number';
      input = h('input', {
        ...common,
        type: formattedNumber
          ? 'text'
          : property.type === 'number'
            ? 'number'
            : property.type === 'date'
              ? 'date'
              : 'text',
        inputMode: formattedNumber ? 'decimal' : undefined,
        step: property.type === 'number' ? 'any' : undefined,
        min:
          property.type === 'number' && property.numberScale && f.min !== undefined
            ? f.min / property.numberScale
            : f.min,
        max:
          property.type === 'number' && property.numberScale && f.max !== undefined
            ? f.max / property.numberScale
            : f.max,
        maxLength: property.type === 'number' || property.type === 'date' ? undefined : 10000,
        value:
          property.type === 'date'
            ? text(value).slice(0, 10)
            : formattedNumber
              ? formatNumberValue(value as number, property.numberFormat, property.numberScale)
              : property.type === 'number' && property.numberScale && typeof value === 'number'
                ? String(value / property.numberScale)
                : text(value),
        onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
          change(
            f.property,
            property.type === 'date' && text(value).includes('T') && e.target.value
              ? e.target.value + text(value).slice(10)
              : e.target.value,
          ),
      });
    }
    return h(
      'label',
      { key: f.property },
      property.name +
        ((f.required || property.type === 'title') && !p.hideRequiredMark ? ' *' : ''),
      input,
    );
  };
  return h(
    'section',
    { className: 'node-card record-form', 'aria-label': p.recordId ? 'Edit record' : 'New record' },
    h('h2', null, p.recordId ? 'Edit ' + p.label : 'New ' + p.label),
    stored.draft && dirty && h('p', null, 'Recovered an unsaved form draft.'),
    !p.recordId &&
      db.rows.some((r) => r.id === identity.current) &&
      h(
        'p',
        { role: 'alert' },
        'This draft identity already exists. Recover the pending command or inspect the saved record before cancelling this draft.',
      ),
    dirty &&
      (base.app !== p.revision || base.data !== p.dataRevision) &&
      h(
        'p',
        { role: 'alert' },
        'Source changed. Your inputs are retained. Cancel and reopen before saving.',
      ),
    p.recordId &&
      !row &&
      h('p', { role: 'alert' }, 'This record was removed. Cancel to start a new record.'),
    companionCount > 0 &&
      h(
        'p',
        { className: 'quiet', role: 'note' },
        `Saves this record and ${companionCount} additional record${companionCount === 1 ? '' : 's'} together. Undo restores them together.`,
      ),
    error && h('p', { role: 'alert', className: 'component-error' }, error),
    recoveryBlocked &&
      stored.raw &&
      h(
        'button',
        {
          onClick: () =>
            void exportFile(
              new Blob([stored.raw!], { type: 'application/json' }),
              'Saved form draft.json',
            ).catch((e) => setError((e as Error).message)),
        },
        'Download saved draft',
      ),
    h(
      'form',
      {
        id: 'record-form-' + p.node,
        'data-record-form': p.node,
        onSubmit: async (e: React.FormEvent) => {
          e.preventDefault();
          try {
            const parsed = Object.fromEntries(
              action.fields.map((f) => {
                const property = db.properties.find((p) => p.id === f.property)!;
                const v = values[f.property];
                const numeric =
                  typeof v === 'string' ? Number(v.replace(/[^0-9.\-]/g, '')) : Number(v);
                return [
                  f.property,
                  property.type === 'number'
                    ? v === ''
                      ? null
                      : property.numberScale
                        ? Math.round(numeric * property.numberScale)
                        : numeric
                    : v,
                ];
              }),
            );
            recordValues(db.properties, action.fields, parsed, {
              app: p.app,
              files: p.files,
              state: p.state,
              assets: p.assets,
            });
            attempted.current = true;
            if (draftKey)
              try {
                localStorage.setItem(
                  draftKey,
                  JSON.stringify({
                    id: identity.current,
                    values,
                    base,
                    attempted: true,
                  } satisfies RecordDraft),
                );
              } catch {
                /* In-memory receipt retry remains available. */
              }
            await p.save(
              {
                action: p.actionId,
                id: identity.current,
                mode: p.recordId ? 'update' : 'create',
                values: parsed,
                state: p.state,
              },
              base.app,
              base.data,
            );
            finish(true);
          } catch (e) {
            setError((e as Error).message);
          }
        },
      },
      ...(p.layout
        ? [
            h(RecordSections, {
              key: 'layout',
              layout: p.layout,
              form: true,
              render: (slot) =>
                renderField(
                  action.fields.find((f) => f.property === slot.property)!,
                  slot.label,
                ),
            }),
          ]
        : action.fields.map((f) => renderField(f))),
      !p.hideActions &&
      h(
        'div',
        { className: 'form-actions' },
        h(
          'button',
          {
            type: 'submit',
            disabled:
              p.disabled ||
              recoveryBlocked ||
              !dirty ||
              (!!p.recordId && !row) ||
              (!p.recordId && db.rows.some((r) => r.id === identity.current)),
            className: 'primary',
          },
          p.submitLabel ?? 'Save record',
        ),
        h(
          'button',
          { type: 'button', disabled: p.pending || fileBusy, onClick: () => finish(false) },
          'Cancel',
        ),
        dirty &&
          h(
            'button',
            {
              type: 'button',
              onClick: () =>
                void exportFile(
                  new Blob(
                    [
                      JSON.stringify(
                        { id: identity.current, values, base, attempted: attempted.current },
                        null,
                        2,
                      ),
                    ],
                    { type: 'application/json' },
                  ),
                  'Form draft.json',
                ).catch((e) => setError((e as Error).message)),
            },
            'Download form draft',
          ),
      ),
    ),
  );
}
function localDate() {
  const n = new Date();
  return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`;
}
export function RecordCollection(p: {
  query: QueryResult;
  table: boolean;
  fields: string;
  title: string;
  empty: string;
  disabled: boolean;
  layout?: RecordLayout;
  row?: (row: QueryResult['rows'][number]) => React.ReactNode;
  format?: (key: string, value: unknown) => React.ReactNode;
  open?: (path: string) => void;
  paths?: readonly string[];
  sourcePath?: string;
  download?: (path: string) => Promise<void>;
  edit?: (id: string) => void;
  remove?: (id: string) => void;
}) {
  const value = (key: string, v: unknown): React.ReactNode =>
    p.download && p.query.properties.find((f) => f.id === key)?.type === 'files'
      ? h(FileLinks, { value: v, download: p.download })
      : p.query.properties.find((f) => f.id === key)?.contentFormat === 'markdown'
        ? h(RichValue, { value: v, open: p.open, files: p.paths, sourcePath: p.sourcePath })
        : p.format
          ? p.format(key, v)
          : text(v);
  const buttons = (id: string) =>
    h(
      'div',
      { className: 'record-actions' },
      p.edit &&
        h(
          'button',
          { disabled: p.disabled, onClick: () => p.edit!(id), 'aria-label': 'Edit record ' + id },
          'Edit',
        ),
      p.remove &&
        h(
          'button',
          {
            disabled: p.disabled,
            onClick: () => p.remove!(id),
            'aria-label': 'Delete record ' + id,
          },
          'Delete',
        ),
    );
  if (!p.query.rows.length) return h('p', { className: 'empty' }, p.empty);
  const fields = p.layout
    ? recordSlots(p.layout).map((f) => f.property)
    : p.fields
      ? p.fields.split(',').map((v) => v.trim())
      : p.query.properties.slice(0, 10).map((f) => f.id);
  if (p.table)
    return h(
      'div',
      { className: 'record-table', tabIndex: 0, 'aria-label': 'Records table' },
      h(
        'table',
        null,
        ...(p.layout
          ? p.layout.sections.map((section) =>
              h('colgroup', { key: section.id, span: section.fields.length }),
            )
          : []),
        p.layout && (p.edit || p.remove) && h('colgroup', { span: 1 }),
        h(
          'thead',
          null,
          p.layout &&
            h(
              'tr',
              null,
              ...p.layout.sections.map((section) =>
                h(
                  'th',
                  { key: section.id, colSpan: section.fields.length, scope: 'colgroup' },
                  section.title ?? '',
                  section.description && h('small', null, section.description),
                ),
              ),
              (p.edit || p.remove) && h('th', { scope: 'col' }, ''),
            ),
          h(
            'tr',
            null,
            ...fields.map((id) =>
              h(
                'th',
                { key: id, scope: 'col' },
                p.layout
                  ? (recordSlots(p.layout).find((f) => f.property === id)?.label ??
                      p.query.properties.find((f) => f.id === id)?.name ??
                      id)
                  : (p.query.properties.find((f) => f.id === id)?.name ?? id),
                p.layout &&
                  recordSlots(p.layout).find((f) => f.property === id)?.help &&
                  h('small', null, recordSlots(p.layout).find((f) => f.property === id)!.help),
              ),
            ),
            (p.edit || p.remove) && h('th', null, 'Actions'),
          ),
        ),
        h(
          'tbody',
          null,
          ...p.query.rows.map((row) =>
            h(
              'tr',
              { key: row.id },
              ...fields.map((id) => h('td', { key: id }, value(id, row.values[id]))),
              (p.edit || p.remove) && h('td', null, buttons(row.id)),
            ),
          ),
        ),
      ),
    );
  return h(
    'ul',
    { className: 'record-list' },
    ...p.query.rows.map((row) =>
      h(
        'li',
        { key: row.id, 'data-app-row': row.id },
        p.row
          ? p.row(row)
          : h(
              'strong',
              null,
              text(row.values[p.title || p.query.titleProperty]) || 'Untitled record',
            ),
        p.row
          ? null
          : p.layout
            ? h(RecordSections, {
                layout: p.layout,
                render: (slot) =>
                  h(
                    'dl',
                    null,
                    h(
                      'dt',
                      null,
                      slot.label ?? p.query.properties.find((f) => f.id === slot.property)?.name,
                    ),
                    h('dd', null, value(slot.property, row.values[slot.property])),
                  ),
              })
            : h(
                'dl',
                null,
                ...p.query.properties
                  .filter((f) => f.id !== (p.title || p.query.titleProperty))
                  .slice(0, 10)
                  .map((f) =>
                    h(
                      'div',
                      { key: f.id },
                      h('dt', null, f.name),
                      h('dd', null, value(f.id, row.values[f.id])),
                    ),
                  ),
              ),
        buttons(row.id),
      ),
    ),
  );
}

/** A read-only pager shared by every collection bound to the same query. */
export function RecordPager(p: {
  query: QueryResult;
  label: string;
  disabled: boolean;
  change: (page: number) => void;
}) {
  const q = p.query,
    start = q.count ? q.offset + 1 : 0,
    end = Math.min(q.offset + q.limit, q.count);
  return h(
    'section',
    { className: 'node-card record-pager', 'aria-label': p.label + ' pagination' },
    h('p', { 'aria-live': 'polite' }, `${p.label} ${start}–${end} of ${q.count}`),
    h(
      'div',
      { className: 'pager-controls' },
      h(
        'button',
        {
          disabled: p.disabled || q.page === 0,
          onClick: () => p.change(0),
          'aria-label': 'First page',
        },
        'First',
      ),
      h(
        'button',
        {
          disabled: p.disabled || q.page === 0,
          onClick: () => p.change(q.page - 1),
          'aria-label': 'Previous page',
        },
        'Previous',
      ),
      h('span', null, `Page ${q.page + 1} of ${q.pageCount}`),
      h(
        'button',
        {
          disabled: p.disabled || q.page >= q.pageCount - 1,
          onClick: () => p.change(q.page + 1),
          'aria-label': 'Next page',
        },
        'Next',
      ),
      h(
        'button',
        {
          disabled: p.disabled || q.page >= q.pageCount - 1,
          onClick: () => p.change(q.pageCount - 1),
          'aria-label': 'Last page',
        },
        'Last',
      ),
    ),
  );
}
