import * as React from 'react';
import { ComponentRenderer } from './component-renderer.react';
import {
  createAppResolver,
  appQueries,
  parseAppComposition,
  updateAppNode,
  validateAppComposition,
  type AppComposition,
  type AppNode,
  type AppValue,
} from './lib/app-composition';
const h = React.createElement;
export interface CompositionProps {
  completion: number;
  source: string;
  revision: number;
  files: Record<string, string>;
  screen: string;
  design: boolean;
  writable: boolean;
  busy: boolean;
  pending: boolean;
  error: string;
  status: string;
  canUndo: boolean;
  navigate: (screen: string, design: boolean) => void;
  openVault: () => void;
  save: (source: string, revision: number) => Promise<void>;
  retry: () => void;
  discardPending: () => void;
  undo: () => void;
  open: (path: string) => void;
  dirty: (value: boolean) => void;
}
const display = (v: unknown) =>
  v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v);
export function CompositionApp(p: CompositionProps) {
  const [draft, setDraft] = React.useState(() => parseAppComposition(p.source)),
    [base, setBase] = React.useState({ source: p.source, revision: p.revision }),
    [dirty, setDirty] = React.useState(false),
    [selected, setSelected] = React.useState(''),
    [propsText, setPropsText] = React.useState('{}'),
    [bindingText, setBindingText] = React.useState('{}'),
    [jsx, setJsx] = React.useState(''),
    [sourceText, setSourceText] = React.useState(p.source),
    [error, setError] = React.useState(''),
    [unapplied, setUnapplied] = React.useState(false),
    [state, setState] = React.useState<Record<string, AppValue>>(() => ({ ...draft.state }));
  const completion = React.useRef(p.completion);
  React.useEffect(() => {
    if (completion.current !== p.completion) {
      completion.current = p.completion;
      if (p.status.startsWith('Saved') || p.status.startsWith('Save recovered')) {
        setDirty(false);
        setUnapplied(false);
        setError('');
      }
    }
  }, [p.completion, p.status]);
  React.useEffect(() => {
    if (!dirty && base.source !== p.source) {
      const next = parseAppComposition(p.source);
      setDraft(next);
      setBase({ source: p.source, revision: p.revision });
      setSourceText(p.source);
      setState({ ...next.state });
    }
  }, [p.source, p.revision, dirty]);
  React.useEffect(() => p.dirty(dirty), [dirty]);
  React.useEffect(() => {
    const before = (e: BeforeUnloadEvent) => {
      if (dirty) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', before);
    return () => window.removeEventListener('beforeunload', before);
  }, [dirty]);
  let queries: ReturnType<typeof appQueries> = {},
    queryError = '';
  try {
    queries = appQueries(draft, p.files, state);
  } catch (e) {
    queryError = (e as Error).message;
  }
  const screen =
    draft.screens.find((s) => s.id === p.screen) ??
    draft.screens.find((s) => s.id === draft.startScreen)!;
  const nodes: AppNode[] = [];
  const flatten = (n: AppNode) => {
    nodes.push(n);
    Object.values(n.slots ?? {})
      .flat()
      .forEach(flatten);
  };
  draft.screens.forEach((s) => flatten(s.root));
  const node = nodes.find((n) => n.id === selected);
  const choose = (id: string) => {
    if (unapplied) {
      setError('Apply or reset the current field edits before selecting another instance.');
      return;
    }
    const n = nodes.find((n) => n.id === id);
    setSelected(id);
    setPropsText(JSON.stringify(n?.props ?? {}, null, 2));
    setBindingText(JSON.stringify(n?.bindings ?? {}, null, 2));
    setJsx(n?.presentation ?? '');
    setError('');
  };
  const commit = (next: AppComposition) => {
    validateAppComposition(JSON.stringify(next), p.files);
    setDraft(next);
    setState((current) => ({
      ...next.state,
      ...Object.fromEntries(
        Object.entries(current).filter(
          ([k, v]) => Object.hasOwn(next.state, k) && typeof next.state[k] === typeof v,
        ),
      ),
    }));
    setSourceText(JSON.stringify(next, null, 2));
    setDirty(true);
    setUnapplied(false);
  };
  const action = (id: string) => {
    if (p.design) return;
    const a = draft.actions[id];
    if (!a) return;
    if (a.kind === 'navigate') p.navigate(a.screen, false);
    else setState((s) => ({ ...s, [a.state]: a.value }));
  };
  const resolve = createAppResolver(draft, p.files, state, queries);
  const render = (n: AppNode): React.ReactNode => {
    try {
      const r = resolve(n),
        v = r.props,
        children = (r.slots['content'] ?? []).map(render);
      let content: React.ReactNode;
      if (r.source !== undefined)
        content = h(
          'div',
          { className: 'custom-presentation' },
          ComponentRenderer({
            source: r.source,
            resolve: (name) => {
              if (!Object.hasOwn(v, name)) throw Error('Unknown property.');
              return v[name];
            },
            assets: {},
            open: p.open,
            action: (id, label, key) =>
              h('button', { key, disabled: p.design, onClick: () => action(id) }, label),
          }),
          children,
        );
      else
        switch (r.type) {
          case 'ui.stack':
            content = h(
              'div',
              { className: 'node-stack', style: { gap: Number(v['gap']) } },
              children,
            );
            break;
          case 'ui.grid':
            content = h(
              'div',
              {
                className: 'node-grid',
                style: { gridTemplateColumns: `repeat(${v['columns']},minmax(0,1fr))` },
              },
              children,
            );
            break;
          case 'ui.card':
            content = h('section', { className: 'node-card' }, children);
            break;
          case 'ui.heading':
            content = h(('h' + v['level']) as 'h1', null, String(v['text']));
            break;
          case 'ui.text':
            content = h('p', null, String(v['text']));
            break;
          case 'ui.metric':
            content = h(
              'section',
              { className: 'node-card node-metric' },
              h('span', null, String(v['label'])),
              h('strong', null, display(v['value'])),
              h('small', null, String(v['unit'])),
            );
            break;
          case 'ui.button':
            content = h(
              'button',
              { disabled: p.design || !v['action'], onClick: () => action(String(v['action'])) },
              String(v['label']),
            );
            break;
          case 'ui.input':
            content = h(
              'label',
              null,
              String(v['label']),
              h('input', {
                value: String(state[String(v['state'])] ?? ''),
                disabled: p.design,
                onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
                  setState((s) => ({ ...s, [String(v['state'])]: e.target.value })),
              }),
            );
            break;
          case 'ui.records': {
            const q = queries[String(v['query'])];
            if (!q) throw Error('Query unavailable.');
            content = q.rows.length
              ? h(
                  'ul',
                  { className: 'record-list' },
                  ...q.rows.map((row) =>
                    h(
                      'li',
                      { key: row.id },
                      h(
                        'strong',
                        null,
                        display(row.values[String(v['titleProperty']) || q.titleProperty]),
                      ),
                      h(
                        'dl',
                        null,
                        ...Object.entries(row.values)
                          .filter(
                            ([key]) => key !== (String(v['titleProperty']) || q.titleProperty),
                          )
                          .slice(0, 10)
                          .map(([key, value]) =>
                            h(
                              'div',
                              { key },
                              h('dt', null, q.properties.find((p) => p.id === key)?.name ?? key),
                              h('dd', null, display(value)),
                            ),
                          ),
                      ),
                    ),
                  ),
                )
              : h('p', { className: 'empty' }, String(v['empty']));
            break;
          }
          default:
            content = h('hr');
        }
      return h(
        'div',
        {
          key: n.id,
          'data-app-node': n.id,
          className: p.design && n.id === selected ? 'node-selected' : undefined,
          onClick: p.design
            ? (e: React.MouseEvent) => {
                e.stopPropagation();
                choose(n.id);
              }
            : undefined,
        },
        content,
      );
    } catch (e) {
      return h(
        'div',
        { key: n.id, role: 'alert', className: 'component-error' },
        n.id + ': ' + (e as Error).message,
      );
    }
  };
  return h(
    'div',
    { className: 'composition-app', 'data-accent': draft.theme?.accent ?? 'teal' },
    h('style', null, styles),
    h(
      'header',
      null,
      h('strong', null, draft.title),
      h(
        'div',
        { className: 'header-actions' },
        h(
          'button',
          { onClick: () => p.navigate(screen.id, !p.design) },
          p.design ? 'Preview app' : 'App builder',
        ),
        h(
          'button',
          {
            onClick: () => {
              if (dirty) setError('Publish or discard your app draft before opening the vault.');
              else p.openVault();
            },
          },
          'Open vault',
        ),
      ),
    ),
    h(
      'nav',
      { 'aria-label': 'App screens' },
      ...draft.screens.map((s) =>
        h(
          'button',
          {
            key: s.id,
            'aria-current': s.id === screen.id ? 'page' : undefined,
            onClick: () => p.navigate(s.id, p.design),
          },
          s.title,
        ),
      ),
    ),
    h(
      'main',
      null,
      (error || p.error || queryError) &&
        h('p', { role: 'alert', className: 'component-error' }, error || p.error || queryError),
      p.status && h('p', { role: 'status' }, p.status),
      dirty &&
        base.source !== p.source &&
        h(
          'p',
          { role: 'alert' },
          'App source changed remotely. Your draft is preserved; publication will not overwrite the newer revision.',
        ),
      p.pending &&
        h(
          'section',
          { className: 'node-card' },
          h('p', null, 'Publication is pending. Retry the same request to recover its receipt.'),
          h('button', { disabled: p.busy || !p.writable, onClick: p.retry }, 'Retry publication'),
          h('button', { disabled: p.busy, onClick: p.discardPending }, 'Clear pending request'),
        ),
      h(
        'div',
        { className: p.design ? 'builder-layout' : 'app-layout' },
        h(
          'section',
          { 'aria-label': 'App preview', className: 'app-preview' },
          render(screen.root),
        ),
        p.design &&
          h(
            'aside',
            { 'aria-label': 'Component inspector' },
            h('h2', null, 'Composition builder'),
            h('p', null, 'Select a component. Apply local overrides, then publish explicitly.'),
            h(
              'label',
              null,
              'Component instance',
              h(
                'select',
                {
                  value: selected,
                  onChange: (e: React.ChangeEvent<HTMLSelectElement>) => choose(e.target.value),
                },
                h('option', { value: '' }, 'Choose an instance'),
                ...nodes.map((n) =>
                  h('option', { key: n.id, value: n.id }, n.id + ' · ' + n.component),
                ),
              ),
            ),
            node &&
              h(
                React.Fragment,
                null,
                h('p', null, 'Inherits ' + node.component),
                h(
                  'label',
                  null,
                  'Instance properties (JSON)',
                  h('textarea', {
                    value: propsText,
                    onChange: (e: React.ChangeEvent<HTMLTextAreaElement>) => {
                      setPropsText(e.target.value);
                      setDirty(true);
                      setUnapplied(true);
                    },
                    disabled: !p.writable || p.busy || p.pending,
                  }),
                ),
                h(
                  'label',
                  null,
                  'Instance bindings (JSON)',
                  h('textarea', {
                    value: bindingText,
                    onChange: (e: React.ChangeEvent<HTMLTextAreaElement>) => {
                      setBindingText(e.target.value);
                      setDirty(true);
                      setUnapplied(true);
                    },
                    disabled: !p.writable || p.busy || p.pending,
                  }),
                ),
                h(
                  'label',
                  null,
                  'Local JSX override',
                  h('textarea', {
                    value: jsx,
                    placeholder: 'Empty inherits the base presentation',
                    onChange: (e: React.ChangeEvent<HTMLTextAreaElement>) => {
                      setJsx(e.target.value);
                      setDirty(true);
                      setUnapplied(true);
                    },
                    disabled: !p.writable || p.busy || p.pending,
                  }),
                ),
                h(
                  'button',
                  {
                    disabled: !p.writable || p.busy || p.pending,
                    onClick: () => {
                      try {
                        commit(
                          updateAppNode(draft, node.id, (n) => {
                            n.props = JSON.parse(propsText);
                            n.bindings = JSON.parse(bindingText);
                            if (jsx.trim()) n.presentation = jsx;
                            else delete n.presentation;
                          }),
                        );
                        setError('');
                      } catch (e) {
                        setError((e as Error).message);
                      }
                    },
                  },
                  'Apply instance overrides',
                ),
                h(
                  'button',
                  {
                    disabled: !p.writable || p.busy || p.pending,
                    onClick: () => {
                      try {
                        commit(
                          updateAppNode(draft, node.id, (n) => {
                            delete n.props;
                            delete n.presentation;
                          }),
                        );
                        setPropsText('{}');
                        setBindingText(JSON.stringify(node.bindings ?? {}, null, 2));
                        setJsx('');
                        setError('');
                      } catch (e) {
                        setError((e as Error).message);
                      }
                    },
                  },
                  'Reset properties and JSX',
                ),
              ),
            h(
              'details',
              null,
              h('summary', null, 'App source and variants'),
              h(
                'label',
                null,
                'App composition JSON',
                h('textarea', {
                  className: 'source-editor',
                  value: sourceText,
                  onChange: (e: React.ChangeEvent<HTMLTextAreaElement>) => {
                    setSourceText(e.target.value);
                    setDirty(true);
                    setUnapplied(true);
                  },
                  disabled: !p.writable || p.busy || p.pending,
                }),
              ),
              h(
                'button',
                {
                  disabled: !p.writable || p.busy || p.pending,
                  onClick: () => {
                    try {
                      const a = validateAppComposition(sourceText, p.files);
                      commit(a);
                      setSelected('');
                      setError('');
                    } catch (e) {
                      setError((e as Error).message);
                    }
                  },
                },
                'Validate and preview source',
              ),
            ),
            h(
              'p',
              { className: 'quiet' },
              'Only applied overrides are published. Raw field edits need Apply or Validate first.',
            ),
            h(
              'button',
              {
                className: 'primary',
                disabled: !p.writable || !dirty || unapplied || p.busy || p.pending,
                onClick: async () => {
                  try {
                    await p.save(JSON.stringify(draft, null, 2), base.revision);
                    setDirty(false);
                    setError('');
                  } catch (e) {
                    setError((e as Error).message);
                  }
                },
              },
              p.busy ? 'Publishing…' : 'Publish app',
            ),
            h(
              'button',
              {
                disabled: p.busy || p.pending,
                onClick: () => {
                  const a = parseAppComposition(p.source);
                  setDraft(a);
                  setSourceText(p.source);
                  setBase({ source: p.source, revision: p.revision });
                  setState({ ...a.state });
                  setDirty(false);
                  setUnapplied(false);
                  setSelected('');
                  setError('');
                },
              },
              'Discard draft',
            ),
            p.canUndo &&
              h(
                'button',
                { disabled: !p.writable || p.busy || p.pending || dirty, onClick: p.undo },
                'Undo publication',
              ),
            h(
              'p',
              { className: 'quiet' },
              'JSX currently uses the supported declarative tags. Full JavaScript/hooks/imports remain a later runtime.',
            ),
          ),
      ),
    ),
  );
}
const styles = `.composition-app{--app-accent:#086d60;--app-bg:#f4f6f8;--app-ink:#152c32;--app-line:#dbe4e5;color:var(--app-ink);background:var(--app-bg);font:16px/1.5 system-ui,sans-serif;min-height:100dvh;color-scheme:light}.composition-app[data-accent=blue]{--app-accent:#2456a8}.composition-app[data-accent=purple]{--app-accent:#7844a6}.composition-app *{box-sizing:border-box;min-width:0}.composition-app header{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:18px 24px;border-bottom:1px solid var(--app-line);background:white}.composition-app .header-actions{display:flex;gap:8px;flex-wrap:wrap}.composition-app button,.composition-app input,.composition-app select,.composition-app textarea{font:inherit;border:1px solid var(--app-line);border-radius:10px;background:white;color:inherit;min-height:44px;padding:9px 12px;max-width:100%}.composition-app button{cursor:pointer}.composition-app button:disabled{opacity:.5;cursor:default}.composition-app :focus-visible{outline:3px solid #e6a640;outline-offset:2px}.composition-app nav{display:flex;gap:8px;padding:12px 24px;overflow:auto}.composition-app nav [aria-current=page]{background:var(--app-accent);color:white}.composition-app main{max-width:1280px;margin:auto;padding:24px}.composition-app h1{font-size:clamp(28px,4vw,42px);line-height:1.2;letter-spacing:-.04em;margin:0}.composition-app h2,.composition-app h3,.composition-app p{margin:0}.composition-app .node-stack{display:flex;flex-direction:column}.composition-app .node-grid{display:grid;gap:16px}.composition-app .node-card{background:white;border:1px solid var(--app-line);border-radius:18px;padding:22px}.composition-app .node-metric{display:grid;gap:6px;border-top:3px solid var(--app-accent)}.composition-app .node-metric strong{font-size:36px;overflow-wrap:anywhere}.composition-app .node-metric span,.composition-app .node-metric small,.composition-app .quiet{color:#586b70}.composition-app .builder-layout{display:grid;grid-template-columns:minmax(0,1fr) 360px;gap:28px}.composition-app aside{background:white;border:1px solid var(--app-line);border-radius:16px;padding:18px;display:flex;flex-direction:column;gap:14px;align-self:start}.composition-app label{display:grid;gap:6px}.composition-app textarea{width:100%;min-height:120px;font:13px/1.5 monospace}.composition-app .source-editor{min-height:300px}.composition-app .node-selected{outline:2px dashed var(--app-accent);outline-offset:4px}.composition-app .component-error{background:#fff0ee;color:#a42424;border-radius:10px;padding:12px;overflow-wrap:anywhere}.composition-app .primary{background:var(--app-accent);color:white}.composition-app .record-list{list-style:none;margin:0;padding:0;display:grid;gap:12px}.composition-app .record-list li{padding:18px;background:white;border:1px solid var(--app-line);border-radius:14px}.composition-app dl{margin:10px 0 0}.composition-app dl>div{display:flex;justify-content:space-between;gap:14px}.composition-app dt{color:#586b70}.composition-app dd{margin:0;overflow-wrap:anywhere}.composition-app .empty{padding:24px;border:1px dashed var(--app-line);border-radius:14px}@media(max-width:767px){.composition-app header{padding:12px 16px;align-items:start}.composition-app header strong{max-width:45%}.composition-app .header-actions{justify-content:end}.composition-app .header-actions button{font-size:12px}.composition-app nav{padding:12px 16px}.composition-app main{padding:20px 16px}.composition-app .builder-layout{grid-template-columns:1fr}.composition-app .node-grid{grid-template-columns:1fr!important}.composition-app .node-card{padding:18px}.composition-app aside{margin-top:16px}}`;
