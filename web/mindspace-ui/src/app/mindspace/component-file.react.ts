import { exportFile } from './lib/file-export';
import { JsxAuthoring } from './jsx-authoring.react';
import * as React from 'react';
import { ComponentRenderer } from './component-renderer.react';
import {
  parseComponentFile,
  resolveComponentInstance,
  newComponentInstance,
  createLibraryComponent,
  type LibraryComponent,
  type ComponentInstance,
  type ComponentDraft,
} from './lib/component-library';
import type { FormulaValue } from './lib/formula';
const h = React.createElement;
type File = LibraryComponent | ComponentInstance;
export interface ComponentSurfaceProps {
  initialDraft?: ComponentDraft;
  draftChange: (draft: ComponentDraft | undefined) => void;
  path: string;
  source: string;
  revision: number;
  readonly: boolean;
  embedded: boolean;
  writable: boolean;
  registry: Record<string, { path: string; definition: LibraryComponent }>;
  context: Record<string, FormulaValue>;
  pages: string[];
  assets: Record<string, string>;
  actions: { id: string; label: string }[];
  busy: boolean;
  status: string;
  error: string;
  save: (file: File, revision: number) => Promise<void>;
  dirty: (dirty: boolean) => void;
  contextPath: (path: string | undefined) => void;
  createInstance: (definition: LibraryComponent) => Promise<void>;
  open: (path: string) => void;
  run: (action: string, values: Record<string, FormulaValue>) => Promise<void>;
}
export function ComponentFileSurface(p: ComponentSurfaceProps) {
  let saved: File | null = null,
    parseError = '';
  try {
    saved = parseComponentFile(p.source);
  } catch (e) {
    parseError = (e as Error).message;
  }
  const [draft, setDraft] = React.useState<File | null>(p.initialDraft?.file ?? saved),
    [base, setBase] = React.useState(
      p.initialDraft?.base ?? { source: p.source, revision: p.revision },
    ),
    [dirty, setDirty] = React.useState(!!p.initialDraft),
    [localError, setLocalError] = React.useState(''),
    [schema, setSchema] = React.useState(
      p.initialDraft?.schema ??
        (saved?.kind === 'mindspace-component' ? JSON.stringify(saved.properties, null, 2) : ''),
    ),
    [restore, setRestore] = React.useState('');
  React.useEffect(() => {
    if (!dirty && p.source !== base.source) {
      setDraft(saved);
      setBase({ source: p.source, revision: p.revision });
      setSchema(
        saved?.kind === 'mindspace-component' ? JSON.stringify(saved.properties, null, 2) : '',
      );
    }
  }, [p.source, dirty]);
  React.useEffect(() => {
    if (p.initialDraft) p.dirty(true);
  }, []);
  const change = (next: File, nextSchema = schema) => {
    setDraft(next);
    setDirty(true);
    p.dirty(true);
    p.draftChange({ file: next, schema: nextSchema, base });
    setLocalError('');
  };
  const discard = () => {
    setDraft(saved);
    setBase({ source: p.source, revision: p.revision });
    setSchema(
      saved?.kind === 'mindspace-component' ? JSON.stringify(saved.properties, null, 2) : '',
    );
    setDirty(false);
    p.dirty(false);
    p.draftChange(undefined);
    p.contextPath(undefined);
    setLocalError('');
  };
  const file = !p.readonly && !p.embedded ? draft : saved;
  if (!file)
    return h(
      'section',
      { 'data-testid': 'component-file' },
      h('p', { role: 'alert' }, parseError || 'Component file unavailable.'),
      h('details', null, h('summary', null, 'Recovery source'), h('pre', null, p.source)),
    );
  const definition =
    file.kind === 'mindspace-component' ? file : p.registry[file.definition]?.definition;
  const instance =
    file.kind === 'mindspace-component' ? newComponentInstance('preview', file.id) : file;
  let source = '',
    values: Record<string, FormulaValue> = {},
    previewError = '',
    version = 0;
  let presentation: ReturnType<typeof resolveComponentInstance>['presentation'] | undefined;
  try {
    if (!definition) throw Error('Component definition is missing or has a duplicate identity.');
    const candidate =
      file.kind === 'mindspace-component'
        ? { ...definition, properties: JSON.parse(schema || JSON.stringify(definition.properties)) }
        : definition;
    parseComponentFile(JSON.stringify(candidate));
    ({ source, values, version, presentation } = resolveComponentInstance(
      candidate,
      instance,
      p.context,
    ));
  } catch (e) {
    previewError = (e as Error).message;
  }
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError('');
    try {
      const next =
        file.kind === 'mindspace-component' ? { ...file, properties: JSON.parse(schema) } : file;
      parseComponentFile(JSON.stringify(next));
      if (next.kind === 'mindspace-component-instance' && !next.disabled) {
        if (!definition) throw Error('Choose an available definition.');
        resolveComponentInstance(
          { ...definition, disabled: false },
          { ...next, disabled: false },
          p.context,
        );
      }
      await p.save(next, base.revision);
      setDirty(false);
      p.dirty(false);
      p.draftChange(undefined);
    } catch (e) {
      setLocalError((e as Error).message);
    }
  };
  const field = (label: string, node: React.ReactNode) =>
    h('label', null, h('span', null, label), node);
  const input = (label: string, value: string, update: (v: string) => void) =>
    field(
      label,
      h('input', {
        'aria-label': label,
        value,
        disabled: p.busy,
        onChange: (e: React.ChangeEvent<HTMLInputElement>) => update(e.target.value),
      }),
    );
  let rendered: React.ReactNode = null;
  if (!previewError)
    try {
      rendered = ComponentRenderer({
        source,
        resolve: (name) => {
          if (!Object.hasOwn(values, name)) throw Error('Undeclared component property: ' + name);
          return values[name]!;
        },
        assets: p.assets,
        presentation,
        open: p.open,
        action: (id, label, key) =>
          h(
            'button',
            {
              key,
              type: 'button',
              disabled: p.busy || !p.writable || !p.actions.some((a) => a.id === id) || dirty,
              title: p.actions.some((a) => a.id === id)
                ? 'Run the page action'
                : 'Choose a context page with action ' + id,
              onClick: () => {
                void p.run(id, values);
              },
            },
            label || id,
          ),
      });
    } catch (e) {
      previewError = (e as Error).message;
    }
  return h(
    'section',
    { 'data-testid': 'component-file', className: 'component-platform' },
    !p.embedded &&
      h(
        'header',
        null,
        h('h2', null, file.kind === 'mindspace-component' ? file.name : 'Component instance'),
        h(
          'p',
          null,
          file.kind === 'mindspace-component'
            ? 'Reusable definition · published version ' +
                (saved?.kind === 'mindspace-component' ? saved.version : file.version)
            : 'Native React component · ' + (definition?.name ?? file.definition),
        ),
        file.kind === 'mindspace-component'
          ? h(
              'button',
              {
                type: 'button',
                disabled: !p.writable || p.busy || dirty,
                onClick: () => {
                  void p.createInstance(file).catch((e) => setLocalError(e.message));
                },
              },
              'Create instance',
            )
          : h(
              'button',
              {
                type: 'button',
                disabled: !definition,
                onClick: () => {
                  const d = p.registry[file.definition];
                  if (d) p.open(d.path);
                },
              },
              'Open definition',
            ),
      ),
    (p.error || localError) && h('p', { role: 'alert' }, localError || p.error),
    p.status && h('p', { role: 'status' }, p.status),
    dirty && !p.embedded && h('p', { role: 'note' }, 'Draft preview — not published'),
    h(
      'div',
      { className: 'component-preview', 'data-component-version': version },
      previewError
        ? h(
            'aside',
            { role: 'alert' },
            definition?.fallback || 'Component unavailable',
            h('p', null, previewError),
          )
        : rendered,
    ),
    !p.embedded &&
      h(
        'p',
        { className: 'component-runtime-note' },
        'Declarative React JSX · built-in tags and formulas. JavaScript hooks/imports are a later runtime step.',
      ),
    !p.embedded &&
      !p.readonly &&
      h(
        'form',
        { onSubmit: submit },
        h(
          'h3',
          null,
          file.kind === 'mindspace-component' ? 'Edit reusable component' : 'Instance settings',
        ),
        dirty &&
          base.source !== p.source &&
          h(
            'p',
            { role: 'alert' },
            'The saved file changed. Your draft is retained; publishing will check its original revision. Discard to load the latest source.',
          ),
        file.kind === 'mindspace-component'
          ? h(
              React.Fragment,
              null,
              input('Component name', file.name, (name) => change({ ...file, name })),
              field(
                'Starter template',
                h(
                  'select',
                  {
                    'aria-label': 'Starter template',
                    value: '',
                    disabled: p.busy,
                    onChange: (e: React.ChangeEvent<HTMLSelectElement>) => {
                      if (!e.target.value) return;
                      const starter = createLibraryComponent(file.id, file.name, e.target.value);
                      const nextSchema = JSON.stringify(starter.properties, null, 2);
                      setSchema(nextSchema);
                      change(
                        { ...file, source: starter.source, properties: starter.properties },
                        nextSchema,
                      );
                    },
                  },
                  h('option', { value: '' }, 'Replace this draft with a starter…'),
                  h('option', { value: 'metric' }, 'Metric card'),
                  h('option', { value: 'notice' }, 'Notice'),
                  h('option', { value: 'action' }, 'Page action card'),
                ),
              ),
              field(
                'JSX source',
                h('textarea', {
                  'aria-label': 'JSX source',
                  value: file.source,
                  rows: 10,
                  disabled: p.busy,
                  spellCheck: false,
                  onChange: (e: React.ChangeEvent<HTMLTextAreaElement>) =>
                    change({ ...file, source: e.target.value }),
                }),
              ),
              h(JsxAuthoring, { source: file.source, disabled: p.busy || !p.writable, properties: file.properties.map(property => property.name), actions: p.actions, change: (source: string) => change({ ...file, source }) }),
              field(
                'Property schema',
                h('textarea', {
                  'aria-label': 'Property schema',
                  value: schema,
                  rows: 6,
                  disabled: p.busy,
                  spellCheck: false,
                  onChange: (e: React.ChangeEvent<HTMLTextAreaElement>) => {
                    setSchema(e.target.value);
                    change(file, e.target.value);
                  },
                }),
              ),
              h(
                'p',
                null,
                'Properties have a name, type (text, number or checkbox), and typed default. JSX reads them with prop("Name") or <Value property="Name" />.',
              ),
              input('Fallback message', file.fallback, (fallback) => change({ ...file, fallback })),
              file.previous.length > 0 &&
                field(
                  'Restore published source',
                  h(
                    'select',
                    {
                      'aria-label': 'Restore published source',
                      value: restore,
                      disabled: p.busy,
                      onChange: (e: React.ChangeEvent<HTMLSelectElement>) => {
                        const old = file.previous.find((v) => v.version === Number(e.target.value));
                        setRestore(e.target.value);
                        if (old) {
                          change({ ...file, source: old.source, properties: old.properties });
                          setSchema(JSON.stringify(old.properties, null, 2));
                        }
                      },
                    },
                    h('option', { value: '' }, 'Choose a previous version'),
                    file.previous.map((v) =>
                      h('option', { key: v.version, value: v.version }, 'Version ' + v.version),
                    ),
                  ),
                ),
              h(
                'p',
                null,
                'Publishing changes this reusable definition. Existing unpinned instances update; pinned instances retain their version. Five previous versions are retained.',
              ),
            )
          : h(
              React.Fragment,
              null,
              field(
                'Definition',
                h(
                  'select',
                  {
                    'aria-label': 'Component definition',
                    value: file.definition,
                    disabled: p.busy,
                    onChange: (e: React.ChangeEvent<HTMLSelectElement>) =>
                      change({
                        ...file,
                        definition: e.target.value,
                        props: {},
                        bindings: {},
                        componentVersion: undefined,
                      }),
                  },
                  !definition &&
                    h('option', { value: file.definition }, 'Unavailable: ' + file.definition),
                  Object.entries(p.registry).map(([id, d]) =>
                    h('option', { key: id, value: id }, d.definition.name),
                  ),
                ),
              ),
              field(
                'Context page',
                h(
                  'select',
                  {
                    'aria-label': 'Component context page',
                    value: file.context ?? '',
                    disabled: p.busy,
                    onChange: (e: React.ChangeEvent<HTMLSelectElement>) => {
                      change({ ...file, context: e.target.value || undefined });
                      p.contextPath(e.target.value);
                    },
                  },
                  h('option', { value: '' }, 'No page context'),
                  file.context &&
                    !p.pages.includes(file.context) &&
                    h('option', { value: file.context }, 'Missing: ' + file.context),
                  p.pages.map((path) => h('option', { key: path, value: path }, path)),
                ),
              ),
              field(
                'Version',
                h(
                  'select',
                  {
                    'aria-label': 'Component instance version',
                    value: file.componentVersion ?? '',
                    disabled: p.busy,
                    onChange: (e: React.ChangeEvent<HTMLSelectElement>) =>
                      change({
                        ...file,
                        componentVersion: e.target.value ? Number(e.target.value) : undefined,
                      }),
                  },
                  h('option', { value: '' }, 'Latest published'),
                  file.componentVersion &&
                    definition &&
                    ![definition.version, ...definition.previous.map((v) => v.version)].includes(
                      file.componentVersion,
                    ) &&
                    h(
                      'option',
                      { value: file.componentVersion },
                      'Unavailable version ' + file.componentVersion,
                    ),
                  definition &&
                    [definition, ...definition.previous].map((v) =>
                      h('option', { key: v.version, value: v.version }, 'Version ' + v.version),
                    ),
                ),
              ),
              (definition
                ? !file.componentVersion || file.componentVersion === definition.version
                  ? definition
                  : definition.previous.find((v) => v.version === file.componentVersion)
                : undefined
              )?.properties.map((prop) =>
                h(
                  'fieldset',
                  { key: prop.name },
                  h('legend', null, prop.name),
                  prop.type === 'checkbox'
                    ? field(
                        'Value',
                        h('input', {
                          type: 'checkbox',
                          'aria-label': 'Value ' + prop.name,
                          disabled: p.busy || !!file.bindings[prop.name],
                          checked: Boolean(file.props[prop.name] ?? prop.default),
                          onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
                            change({
                              ...file,
                              props: { ...file.props, [prop.name]: e.target.checked },
                            }),
                        }),
                      )
                    : field(
                        'Value',
                        h('input', {
                          'aria-label': 'Value ' + prop.name,
                          inputMode: prop.type === 'number' ? 'decimal' : undefined,
                          disabled: p.busy || !!file.bindings[prop.name],
                          value: String(file.props[prop.name] ?? prop.default),
                          onChange: (e: React.ChangeEvent<HTMLInputElement>) => {
                            const text = e.target.value;
                            change({
                              ...file,
                              props: {
                                ...file.props,
                                [prop.name]:
                                  prop.type === 'number' &&
                                  text.trim() &&
                                  Number.isFinite(Number(text))
                                    ? Number(text)
                                    : text,
                              },
                            });
                          },
                        }),
                      ),
                  field(
                    'Bind to page property',
                    h(
                      'select',
                      {
                        'aria-label': 'Bind ' + prop.name,
                        value: file.bindings[prop.name] ?? '',
                        disabled: p.busy,
                        onChange: (e: React.ChangeEvent<HTMLSelectElement>) => {
                          const bindings = { ...file.bindings };
                          if (e.target.value) bindings[prop.name] = e.target.value;
                          else delete bindings[prop.name];
                          change({ ...file, bindings });
                        },
                      },
                      h('option', { value: '' }, 'Use instance value'),
                      file.bindings[prop.name] &&
                        !Object.hasOwn(p.context, file.bindings[prop.name]!) &&
                        h(
                          'option',
                          { value: file.bindings[prop.name] },
                          'Missing: ' + file.bindings[prop.name],
                        ),
                      Object.keys(p.context).map((name) =>
                        h('option', { key: name, value: name }, name),
                      ),
                    ),
                  ),
                ),
              ),
              h(
                'p',
                null,
                'Buttons invoke named actions from the selected page only after a click. To confirm destructive actions, open the source page.',
              ),
            ),
        field(
          file.kind === 'mindspace-component' ? 'Disable all instances' : 'Disable this instance',
          h('input', {
            type: 'checkbox',
            'aria-label': 'Disable component',
            checked: file.disabled,
            disabled: p.busy,
            onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
              change({ ...file, disabled: e.target.checked }),
          }),
        ),
        h(
          'div',
          { className: 'component-editor-actions' },
          h(
            'button',
            { type: 'submit', disabled: p.busy || !p.writable || !dirty },
            file.kind === 'mindspace-component' ? 'Publish new version' : 'Save instance',
          ),
          h(
            'button',
            { type: 'button', disabled: p.busy || !dirty, onClick: discard },
            'Discard draft',
          ),
          h(
            'button',
            {
              type: 'button',
              onClick: () => {
                void exportFile(
                  new Blob([JSON.stringify({ file, schema, base }, null, 2)], {
                    type: 'application/json',
                  }),
                  file.id + '.component-draft.json',
                ).catch((e) => setLocalError(e.message));
              },
            },
            'Download draft',
          ),
        ),
      ),
    !p.embedded &&
      file.kind === 'mindspace-component-instance' &&
      h(
        'details',
        null,
        h('summary', null, 'Embed this component'),
        h('p', null, 'Markdown — paste this on its own line:'),
        h('code', null, '![[' + p.path + ']]'),
        h(
          'p',
          null,
          'Canvas — add this instance file as a file card. Native page — insert a React component block and select this instance.',
        ),
      ),
  );
}
