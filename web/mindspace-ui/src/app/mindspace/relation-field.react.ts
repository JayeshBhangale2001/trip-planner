import * as React from 'react';
import { relationOptions, appRecordFormatter } from './lib/app-relations';
import type { AppComposition, AppValue, RecordField } from './lib/app-composition';
import type { DbProperty } from './lib/database';
import type { FormulaValue } from './lib/formula';
const h = React.createElement;
export function RelationField(p: {
  app: AppComposition;
  files: Record<string, string>;
  state: Record<string, AppValue>;
  action: string;
  field: RecordField;
  property: DbProperty;
  value: FormulaValue;
  disabled: boolean;
  change: (value: FormulaValue) => void;
}) {
  const [search, setSearch] = React.useState(''),
    [page, setPage] = React.useState(0);
  const valid = Array.isArray(p.value) && p.value.every((id) => typeof id === 'string');
  const selected = valid ? (p.value as string[]) : [],
    max = p.field.maxItems ?? 100;
  let options: ReturnType<typeof relationOptions> | null = null,
    error = '';
  try {
    options = relationOptions(p.app, p.files, p.state, p.action, p.property.id, search, page);
  } catch (e) {
    error = (e as Error).message;
  }
  const format = appRecordFormatter(p.app, p.files);
  const label = (id: string) => {
    try {
      return format.label(p.property, id);
    } catch {
      return 'Unavailable record (' + id + ')';
    }
  };
  return h(
    'fieldset',
    { className: 'relation-field', disabled: p.disabled },
    h('legend', null, p.property.name + (p.field.required ? ' *' : '')),
    !valid &&
      h(
        'p',
        { role: 'alert' },
        'Stored relation data is invalid. Clear it before choosing records.',
      ),
    error && h('p', { role: 'alert' }, error),
    h(
      'div',
      { className: 'relation-selected', 'aria-label': p.property.name + ' selected records' },
      ...selected.slice(0, 100).map((id, index) =>
        h(
          'span',
          { key: JSON.stringify([id, index]), className: 'relation-chip' },
          label(id),
          h(
            'button',
            {
              type: 'button',
              'aria-label': 'Remove ' + label(id),
              onClick: () => p.change(selected.filter((_, i) => i !== index)),
            },
            'Remove',
          ),
        ),
      ),
      (!valid || selected.length > 0) &&
        h('button', { type: 'button', onClick: () => p.change([]) }, 'Clear ' + p.property.name),
    ),
    h(
      'label',
      null,
      'Search records',
      h('input', {
        type: 'search',
        maxLength: 200,
        'aria-label': 'Search ' + p.property.name,
        value: search,
        onChange: (e: React.ChangeEvent<HTMLInputElement>) => {
          setSearch(e.target.value);
          setPage(0);
        },
      }),
    ),
    options &&
      h(
        'div',
        { className: 'relation-options' },
        options.options.length === 0 && h('p', null, 'No matching records.'),
        ...options.options.map((option) =>
          h(
            'label',
            { key: option.id },
            h('input', {
              type: 'checkbox',
              checked: selected.includes(option.id),
              disabled:
                !valid || (!selected.includes(option.id) && max > 1 && selected.length >= max),
              'aria-label': 'Select ' + option.title,
              onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
                p.change(
                  e.target.checked
                    ? max === 1
                      ? [option.id]
                      : [...selected, option.id]
                    : selected.filter((id) => id !== option.id),
                ),
            }),
            option.title,
          ),
        ),
      ),
    options &&
      h(
        'div',
        { className: 'relation-pager' },
        h(
          'button',
          {
            type: 'button',
            disabled: options.page === 0,
            'aria-label': 'Previous ' + p.property.name + ' options',
            onClick: () => setPage(options!.page - 1),
          },
          'Previous',
        ),
        h(
          'span',
          { 'aria-live': 'polite' },
          `${options.count} ${options.count === 1 ? 'match' : 'matches'} · Page ${options.page + 1} of ${options.pageCount}`,
        ),
        h(
          'button',
          {
            type: 'button',
            disabled: options.page >= options.pageCount - 1,
            'aria-label': 'Next ' + p.property.name + ' options',
            onClick: () => setPage(options!.page + 1),
          },
          'Next',
        ),
      ),
    h('small', null, `${selected.length} selected · maximum ${max}`),
    selected.length > 100 &&
      h(
        'p',
        { role: 'alert' },
        'Only the first 100 selections are shown. Clear the selection or reduce it in the database editor.',
      ),
  );
}
