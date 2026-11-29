import { createElement as h, useEffect, useRef, useState } from 'react';
import { inspectAppDefinitions, appDefinitionDependencies } from './lib/app-definition';
import { exportFile } from './lib/file-export';
import type { AppNode } from './lib/app-composition';
export function AppDefinitionAuthoring(p: {
  node?: AppNode;
  files: Record<string, string>;
  revisions: Record<string, number>;
  appRevision: number;
  writable: boolean;
  locked: boolean;
  pending: boolean;
  completion: number;
  status: string;
  dirty: (v: boolean) => void;
  promote: (
    node: string,
    id: string,
    name: string,
    path: string,
    appRevision: number,
  ) => Promise<void>;
  publish: (
    path: string,
    source: string,
    appRevision: number,
    expectedRevision: number,
  ) => Promise<void>;
}) {
  const registry = inspectAppDefinitions(p.files),
    [id, setId] = useState(''),
    [name, setName] = useState(''),
    [path, setPath] = useState(''),
    [selected, setSelected] = useState(''),
    [source, setSource] = useState(''),
    [dirty, setDirty] = useState(false),
    [error, setError] = useState(''),
    [base, setBase] = useState({ path: '', revision: 0, app: 0 });
  const attempted = useRef(false),
    completion = useRef(p.completion),
    nextSelection = useRef('');
  const entry = registry.definitions[selected];
  useEffect(() => {
    const id = (p.node?.id.slice(0, 80) ?? 'component') + '-shared';
    setId(id);
    setName(p.node?.id ?? 'Reusable component');
    setPath('Components/' + id + '.app-component.json');
  }, [p.node?.id]);
  useEffect(() => {
    if (!dirty && entry) {
      setSource(p.files[entry.path]);
      setBase({ path: entry.path, revision: p.revisions[entry.path], app: p.appRevision });
    }
  }, [selected, p.files, p.revisions, p.appRevision, dirty]);
  useEffect(() => {
    p.dirty(dirty);
    return () => p.dirty(false);
  }, [dirty, p.dirty]);
  const finish = () => {
    if (!attempted.current) return;
    attempted.current = false;
    setDirty(false);
    setError('');
    if (nextSelection.current) setSelected(nextSelection.current);
  };
  useEffect(() => {
    if (completion.current !== p.completion) {
      completion.current = p.completion;
      if (!p.pending && (p.status.startsWith('Saved') || p.status.startsWith('Save recovered')))
        finish();
    }
  }, [p.completion, p.status, p.pending]);
  const blocked = !p.writable || p.locked || p.pending;
  return h(
    'section',
    { 'aria-label': 'Reusable app components', className: 'definition-authoring' },
    h('h3', null, 'Reusable app components'),
    h(
      'p',
      null,
      'Native controls and slots stay native. Queries/actions remain declared by this app.',
    ),
    p.node &&
      h(
        'details',
        null,
        h('summary', null, 'Promote published instance'),
        h(
          'p',
          null,
          'Creates a definition and rewires only this instance. Live bindings and children stay on the instance. Publish local edits first.',
        ),
        h(
          'label',
          null,
          'Definition ID',
          h('input', {
            'aria-label': 'Definition ID',
            value: id,
            disabled: blocked || dirty,
            onChange: (e: React.ChangeEvent<HTMLInputElement>) => setId(e.target.value),
          }),
        ),
        h(
          'label',
          null,
          'Definition name',
          h('input', {
            'aria-label': 'Definition name',
            value: name,
            disabled: blocked || dirty,
            onChange: (e: React.ChangeEvent<HTMLInputElement>) => setName(e.target.value),
          }),
        ),
        h(
          'label',
          null,
          'New definition path',
          h('input', {
            'aria-label': 'New definition path',
            value: path,
            disabled: blocked || dirty,
            onChange: (e: React.ChangeEvent<HTMLInputElement>) => setPath(e.target.value),
          }),
        ),
        h(
          'button',
          {
            disabled: blocked || dirty,
            onClick: async () => {
              attempted.current = true;
              nextSelection.current = id;
              try {
                await p.promote(p.node!.id, id, name, path, p.appRevision);
                finish();
              } catch (e) {
                setError((e as Error).message);
              }
            },
          },
          'Promote instance',
        ),
      ),
    h(
      'label',
      null,
      'Definition to edit',
      h(
        'select',
        {
          'aria-label': 'Definition to edit',
          value: selected,
          disabled: p.locked || p.pending || dirty,
          onChange: (e: React.ChangeEvent<HTMLSelectElement>) => {
            setSelected(e.target.value);
            setError('');
          },
        },
        h('option', { value: '' }, 'Choose a definition'),
        ...Object.values(registry.definitions).map((e) =>
          h(
            'option',
            { key: e.definition.id, value: e.definition.id },
            e.definition.name + ' · v' + e.definition.version,
          ),
        ),
      ),
    ),
    entry &&
      h(
        'div',
        null,
        h('p', null, entry.path + ' · version ' + entry.definition.version),
        h(
          'p',
          { className: 'quiet' },
          'Dependencies: ' + JSON.stringify(appDefinitionDependencies(entry.definition.definition)),
        ),
        h(
          'label',
          null,
          'Definition JSON',
          h('textarea', {
            'aria-label': 'Definition JSON',
            value: source,
            disabled: blocked,
            onChange: (e: React.ChangeEvent<HTMLTextAreaElement>) => {
              setSource(e.target.value);
              setDirty(true);
              setError('');
            },
          }),
        ),
        h(
          'small',
          null,
          'Keep the current ID/version. Publishing increments the version and retains five releases. Pin instances before incompatible updates.',
        ),
        h(
          'button',
          {
            disabled: blocked || !dirty,
            onClick: async () => {
              attempted.current = true;
              nextSelection.current = selected;
              try {
                await p.publish(base.path, source, base.app, base.revision);
                finish();
              } catch (e) {
                setError((e as Error).message);
              }
            },
          },
          'Publish definition',
        ),
        h(
          'button',
          {
            disabled: p.pending,
            onClick: () => {
              attempted.current = false;
              setDirty(false);
              setError('');
            },
          },
          'Discard definition draft',
        ),
        dirty &&
          h(
            'button',
            {
              onClick: () =>
                void exportFile(
                  new Blob([source], { type: 'application/json' }),
                  'App component draft.json',
                ).catch((e) => setError(e.message)),
            },
            'Download definition draft',
          ),
      ),
    ...Object.entries(registry.errors).map(([path, error]) =>
      h('p', { key: path, role: 'status' }, path + ': ' + error),
    ),
    error && h('p', { role: 'alert', className: 'component-error' }, error),
  );
}
