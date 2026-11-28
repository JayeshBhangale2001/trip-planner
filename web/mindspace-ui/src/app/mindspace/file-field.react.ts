import * as React from 'react';
import { fileOptions } from './lib/app-files';
import {
  appFileName,
  appFilePath,
  APP_FILE_MAX_BYTES,
  type AppFileInfo,
} from './lib/app-file-policy';
import type { AppComposition, RecordField } from './lib/app-composition';
import type { FormulaValue } from './lib/formula';
const h = React.createElement;
export function FileField(p: {
  app: AppComposition;
  files: Record<string, string>;
  assets: AppFileInfo[];
  action: string;
  property: string;
  label: string;
  field: RecordField;
  value: FormulaValue;
  disabled: boolean;
  upload: (file: File) => Promise<AppFileInfo>;
  download: (path: string) => Promise<void>;
  change: (value: FormulaValue) => void;
}) {
  const [search, setSearch] = React.useState(''),
    [page, setPage] = React.useState(0),
    [error, setError] = React.useState(''),
    [working, setWorking] = React.useState(false);
  const failed = React.useRef<File | null>(null),
    alive = React.useRef(true);
  React.useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const valid = Array.isArray(p.value) && p.value.every((path) => typeof path === 'string'),
    selected = valid ? (p.value as string[]) : [],
    max = p.field.maxItems ?? 100;
  let options: ReturnType<typeof fileOptions> | null = null,
    sourceError = '';
  try {
    options = fileOptions(p.app, p.files, p.assets, p.action, p.property, search, page);
  } catch (e) {
    sourceError = (e as Error).message;
  }
  const upload = async (file: File) => {
    setError('');
    setWorking(true);
    failed.current = file;
    try {
      if (file.size > (p.field.maxBytes ?? APP_FILE_MAX_BYTES))
        throw Error('File exceeds this field’s size limit.');
      const result = await p.upload(file);
      if (!alive.current) return;
      failed.current = null;
      p.change(
        max === 1
          ? [result.path]
          : selected.includes(result.path)
            ? selected
            : [...selected, result.path],
      );
    } catch (e) {
      if (alive.current) setError((e as Error).message);
    } finally {
      if (alive.current) setWorking(false);
    }
  };
  const download = async (path: string) => {
    setError('');
    try {
      await p.download(path);
    } catch (e) {
      if (alive.current) setError((e as Error).message);
    }
  };
  return h(
    'section',
    { className: 'file-field', 'aria-label': p.label + ' files' },
    h('h3', null, p.label + (p.field.required ? ' *' : '')),
    (!valid || error || sourceError) &&
      h(
        'p',
        { role: 'alert' },
        !valid
          ? 'Stored file data is invalid. Clear it before choosing files.'
          : error || sourceError,
      ),
    h(
      'div',
      { className: 'file-selected' },
      ...selected.slice(0, 100).map((path, i) =>
        h(
          'div',
          { key: JSON.stringify([path, i]), className: 'file-chip' },
          h(
            'span',
            null,
            appFileName(path) + (p.assets.some((f) => f.path === path) ? '' : ' (unavailable)'),
          ),
          h(
            'button',
            {
              type: 'button',
              onClick: () => void download(path),
              'aria-label': 'Download ' + appFileName(path),
            },
            'Download',
          ),
          h(
            'button',
            {
              type: 'button',
              disabled: p.disabled || working,
              onClick: () => p.change(selected.filter((_, j) => i !== j)),
              'aria-label': 'Remove ' + appFileName(path),
            },
            'Remove',
          ),
        ),
      ),
      (!valid || selected.length > 0) &&
        h(
          'button',
          { type: 'button', disabled: p.disabled || working, onClick: () => p.change([]) },
          'Clear ' + p.label,
        ),
    ),
    h(
      'fieldset',
      { disabled: p.disabled || working },
      h('legend', null, 'Choose files'),
      h(
        'label',
        null,
        'Search vault files',
        h('input', {
          type: 'search',
          maxLength: 200,
          'aria-label': 'Search ' + p.label,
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
          { className: 'file-options' },
          options.options.length === 0 && h('p', null, 'No matching files.'),
          ...options.options.map((file) =>
            h(
              'label',
              { key: file.path },
              h('input', {
                type: 'checkbox',
                'aria-label': 'Select ' + appFileName(file.path),
                checked: selected.includes(file.path),
                disabled:
                  !valid || (!selected.includes(file.path) && max > 1 && selected.length >= max),
                onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
                  p.change(
                    e.target.checked
                      ? max === 1
                        ? [file.path]
                        : [...selected, file.path]
                      : selected.filter((path) => path !== file.path),
                  ),
              }),
              appFileName(file.path),
              h('small', null, `${file.size} bytes`),
            ),
          ),
        ),
      options &&
        h(
          'div',
          { className: 'file-pager' },
          h(
            'button',
            {
              type: 'button',
              disabled: options.page === 0,
              'aria-label': 'Previous ' + p.label + ' files',
              onClick: () => setPage(options!.page - 1),
            },
            'Previous',
          ),
          h(
            'span',
            { 'aria-live': 'polite' },
            `${options.count} ${options.count === 1 ? 'file' : 'files'} · Page ${options.page + 1} of ${options.pageCount}`,
          ),
          h(
            'button',
            {
              type: 'button',
              disabled: options.page >= options.pageCount - 1,
              'aria-label': 'Next ' + p.label + ' files',
              onClick: () => setPage(options!.page + 1),
            },
            'Next',
          ),
        ),
      h(
        'label',
        null,
        'Upload a file',
        h('input', {
          type: 'file',
          'aria-label': 'Upload ' + p.label,
          accept: p.field.extensions?.join(','),
          disabled: !valid || (max > 1 && selected.length >= max),
          onChange: (e: React.ChangeEvent<HTMLInputElement>) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) void upload(file);
          },
        }),
      ),
      failed.current &&
        h(
          'button',
          { type: 'button', onClick: () => void upload(failed.current!) },
          'Retry file upload',
        ),
    ),
    working && h('p', { role: 'status' }, 'Uploading file…'),
    h(
      'small',
      null,
      `${selected.length} selected · maximum ${max}. Uploads stay in the vault; save the record to attach them.`,
    ),
    selected.length > 100 &&
      h(
        'p',
        { role: 'alert' },
        'Only the first 100 links are shown. Clear or repair them in the database editor.',
      ),
  );
}

export function FileLinks(p: { value: unknown; download: (path: string) => Promise<void> }) {
  const [error, setError] = React.useState('');
  const paths = Array.isArray(p.value)
    ? p.value
        .filter((path): path is string => typeof path === 'string' && appFilePath(path))
        .slice(0, 100)
    : [];
  return h(
    'div',
    { className: 'file-links' },
    ...paths.map((path, i) =>
      h(
        'button',
        {
          key: JSON.stringify([path, i]),
          type: 'button',
          'aria-label': 'Download ' + appFileName(path),
          onClick: async () => {
            setError('');
            try {
              await p.download(path);
            } catch (e) {
              setError((e as Error).message);
            }
          },
        },
        appFileName(path),
      ),
    ),
    error && h('span', { role: 'alert' }, error),
  );
}
