import { useUiDensity, setUiDensity } from './ui/preferences';
import { Surface } from './ui/surface';
import { Button } from './ui/primitives';
import { AppStyleAuthoring, styleAuthoringStyles } from './app-style-authoring.react';
import { AppStructureAuthoring, structureAuthoringStyles } from './app-structure-authoring.react';
import { resolveAppStyle, nodeStyleVars } from './lib/app-styles';
import { previewPublication, previewSnapshot, previewPath } from './lib/app-preview';
import { parseAppRegistry, type VaultApp } from './lib/app-registry';
import { editAppStructure } from './lib/app-structure';
import { AppDefinitionAuthoring } from './app-definition-authoring.react';
import { inspectAppDefinitions } from './lib/app-definition';
import { RecordSections, recordLayoutStyles } from './record-layout.react';
import { RichValue } from './rich-field.react';
import { FileLinks } from './file-field.react';
import type { AppFileInfo } from './lib/app-file-policy';
import { appRecordFormatter } from './lib/app-relations';
import { RecordForm, RecordCollection, RecordPager } from './record-components.react';
import type { AppRecordChange } from './lib/app-records';
import * as React from 'react';
import { ComponentRenderer } from './component-renderer.react';
import {
  createAppResolver,
  appActionEffects,
  appQueries,
  updateAppState,
  parseAppComposition,
  updateAppNode,
  validateAppComposition,
  type AppComposition,
  type AppRowContext,
  type AppNode,
  type AppValue,
} from './lib/app-composition';
const h = React.createElement;
export interface CompositionProps {
  completion: number;
  revisions: Record<string, number>;
  draftScope: string;
  mutate: (change: AppRecordChange, appRevision: number, dataRevision: number) => Promise<void>;
  invokeConnector?: (
    connector: string,
    capability: string,
    payload: Record<string, AppValue | null>,
  ) => Promise<unknown>;
  invokeNative?: (
    plugin: string,
    method: string,
    payload: Record<string, AppValue | null>,
  ) => Promise<unknown>;
  source: string;
  appPath?: string;
  revision: number;
  files: Record<string, string>;
  assets: AppFileInfo[];
  uploadFile: (
    action: string,
    property: string,
    revision: number,
    file: File,
  ) => Promise<AppFileInfo>;
  downloadFile: (path: string) => Promise<void>;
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
  promoteDefinition: (
    node: string,
    id: string,
    name: string,
    path: string,
    appRevision: number,
  ) => Promise<void>;
  publishDefinition: (
    path: string,
    source: string,
    appRevision: number,
    expectedRevision: number,
  ) => Promise<void>;
  save: (source: string, revision: number) => Promise<void>;
  retry: () => void;
  discardPending: () => void;
  undo: () => void;
  open: (path: string) => void;
  dirty: (value: boolean) => void;
  hostScheme: 'light' | 'dark';
  vaultStyles: string;
  saveStyles: (source: string) => Promise<void>;
  sharePreview: (path: string, text: string) => Promise<void>;
  appsSource: string;
  appSources: Record<string, string>;
  appId: string;
  switchApp: (id: string) => Promise<void>;
  addApp: (title: string) => Promise<void>;
}
function PlaceMap({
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
    fittedSignature = React.useRef('');
  callback.current = onSelect;
  const signatureOf = (pts: typeof points) =>
    pts.filter((p) => Math.abs(p.lat) <= 85 && Math.abs(p.lng) <= 180).map((p) => `${p.id}:${p.lat}:${p.lng}`).join('|');
  const [ready, setReady] = React.useState(false);
  React.useEffect(() => {
    let dead = false;
    void import('leaflet').then((rawModule) => {
      const L = (rawModule as unknown as { default?: typeof rawModule }).default ?? rawModule;
      if (dead || !host.current) return;
      module.current = L;
      const m = L.map(host.current, { scrollWheelZoom: false });
      map.current = m;
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; OpenStreetMap contributors',
        maxZoom: 18,
      }).addTo(m);
      layer.current = L.layerGroup().addTo(m);
      const valid = points.filter((p) => Math.abs(p.lat) <= 85 && Math.abs(p.lng) <= 180);
      fittedSignature.current = signatureOf(valid);
      if (valid.length)
        m.fitBounds(
          valid.map((p) => [p.lat, p.lng] as [number, number]),
          { padding: [24, 24], maxZoom: 8 },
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
      group = layer.current;
    if (!ready || !L || !group) return;
    group.clearLayers();
    for (const point of points) {
      if (Math.abs(point.lat) > 85 || Math.abs(point.lng) > 180) continue;
      const marker = L.circleMarker([point.lat, point.lng], {
        radius: selected === point.id ? 10 : 7,
        color: '#ffffff',
        weight: 2,
        fillColor: selected === point.id ? '#086d60' : '#2456a8',
        fillOpacity: 1,
      }).addTo(group);
      const el = marker.getElement();
      if (el) {
        el.setAttribute('role', 'button');
        el.setAttribute('tabindex', '0');
        el.setAttribute('aria-label', point.label);
      }
      marker.on('click', () => callback.current(point.id));
    }
    // Refit only when the point set itself changes (not on selection-only redraws).
    const signature = signatureOf(points);
    if (signature !== fittedSignature.current) {
      fittedSignature.current = signature;
      const currentMap = map.current;
      if (currentMap) {
        const valid = points.filter((p) => Math.abs(p.lat) <= 85 && Math.abs(p.lng) <= 180);
        if (valid.length)
          currentMap.fitBounds(valid.map((p) => [p.lat, p.lng] as [number, number]), { padding: [24, 24], maxZoom: 8 });
        else currentMap.setView([22, 79], 4);
      }
    }
  }, [points, selected, ready]);
  const current = points.find((point) => point.id === selected);
  return h(
    'div',
    { className: 'place-map' },
    h('div', {
      ref: host,
      className: 'place-map-canvas',
      role: 'region',
      'aria-label': 'Places map',
    }),
    current
      ? h(
          'a',
          {
            href: `https://www.google.com/maps/search/?api=1&query=${current.lat},${current.lng}`,
            target: '_blank',
            rel: 'noreferrer',
          },
          `Open ${current.label} in Google Maps`,
        )
      : h('p', { className: 'quiet' }, 'Choose a place to open it in Google Maps.'),
  );
}
const display = (v: unknown) =>
  v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v);
function definitionSources(files: Record<string, string>) {
  return Object.fromEntries(
    Object.entries(files)
      .filter(([path]) => /(?:\.component|\.app-component)\.json$/i.test(path))
      .sort(([a], [b]) => a.localeCompare(b)),
  );
}
export function CompositionApp(p: CompositionProps) {
  const uiDensity = useUiDensity();
  const [draft, setDraft] = React.useState(() => parseAppComposition(p.source)),
    [base, setBase] = React.useState({ source: p.source, revision: p.revision }),
    [dirty, setDirty] = React.useState(false),
    [selected, setSelected] = React.useState(''),
    [propsText, setPropsText] = React.useState('{}'),
    [bindingText, setBindingText] = React.useState('{}'),
    [jsx, setJsx] = React.useState(''),
    [layoutText, setLayoutText] = React.useState(''),
    [componentText, setComponentText] = React.useState(''),
    [releaseText, setReleaseText] = React.useState(''),
    [definitionDirty, setDefinitionDirty] = React.useState(false),
    [sourceText, setSourceText] = React.useState(p.source),
    [error, setError] = React.useState(''),
    [frames, setFrames] = React.useState<'desktop' | 'phone' | ''>(''),
    [unapplied, setUnapplied] = React.useState(false),
    [state, setState] = React.useState<Record<string, AppValue>>(() => ({ ...draft.state }));
  const [formDirty, setFormDirty] = React.useState<Set<string>>(new Set()),
    [editing, setEditing] = React.useState<{ form: string; row: string } | null>(null),
    [deleting, setDeleting] = React.useState<{
      action: string;
      row: string;
      appRevision: number;
      dataRevision: number;
      state: Record<string, AppValue>;
    } | null>(null);
  // Keep the rendered controls and their actions stable until every form draft is resolved.
  const savedDefinitions = React.useRef(definitionSources(p.files));
  const currentDefinitions = definitionSources(p.files);
  if (!formDirty.size) savedDefinitions.current = currentDefinitions;
  const definitionsChanged =
    JSON.stringify(savedDefinitions.current) !== JSON.stringify(currentDefinitions);
  const renderFiles = definitionsChanged
    ? {
        ...Object.fromEntries(
          Object.entries(p.files).filter(
            ([path]) => !/(?:\.component|\.app-component)\.json$/i.test(path),
          ),
        ),
        ...savedDefinitions.current,
      }
    : p.files;
  const dataLocked =
    !p.writable ||
    p.busy ||
    p.pending ||
    p.design ||
    dirty ||
    unapplied ||
    definitionDirty ||
    definitionsChanged;
  const markFormDirty = (node: string, value: boolean) =>
    setFormDirty((old) => {
      const next = new Set(old);
      if (value) next.add(node);
      else next.delete(node);
      if (next.size === old.size && [...next].every((id) => old.has(id))) return old;
      return next;
    });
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
    if (
      !dirty &&
      !definitionDirty &&
      !formDirty.size &&
      (base.source !== p.source || base.revision !== p.revision)
    ) {
      const next = parseAppComposition(p.source);
      setDraft(next);
      setBase({ source: p.source, revision: p.revision });
      setSourceText(p.source);
      setState({ ...next.state });
      let current: AppNode | undefined;
      const walk = (n: AppNode) => {
        if (n.id === selected) current = n;
        Object.values(n.slots ?? {})
          .flat()
          .forEach(walk);
      };
      next.screens.forEach((s) => walk(s.root));
      syncInstance(current);
    }
  }, [p.source, p.revision, dirty, formDirty, definitionDirty]);
  React.useEffect(
    () => p.dirty(dirty || definitionDirty || formDirty.size > 0),
    [dirty, formDirty, definitionDirty],
  );
  React.useEffect(() => {
    const before = (e: BeforeUnloadEvent) => {
      if (dirty || definitionDirty || formDirty.size > 0) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', before);
    return () => window.removeEventListener('beforeunload', before);
  }, [dirty, formDirty, definitionDirty]);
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
  const definitions = inspectAppDefinitions(p.files);
  const syncInstance = (n?: AppNode) => {
    setPropsText(JSON.stringify(n?.props ?? {}, null, 2));
    setBindingText(JSON.stringify(n?.bindings ?? {}, null, 2));
    setJsx(n?.presentation ?? '');
    setLayoutText(n?.recordLayout ? JSON.stringify(n.recordLayout, null, 2) : '');
    setComponentText(n?.component ?? '');
    setReleaseText(n?.release === undefined ? '' : String(n.release));
  };
  const choose = (id: string) => {
    if (unapplied) {
      setError('Apply or reset the current field edits before selecting another instance.');
      return;
    }
    const n = nodes.find((n) => n.id === id);
    setSelected(id);
    syncInstance(n);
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
  const changeState = (key: string, value: AppValue) => {
    try {
      setState(updateAppState(draft, state, key, value));
      setError('');
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const selectedRecords = new Map<
    string,
    ReturnType<typeof appQueries>[string]['rows'][number] | undefined
  >();
  const findRecord = (query: string, id: string) => {
    if (!id) return undefined;
    const key = JSON.stringify([query, id]);
    if (!selectedRecords.has(key))
      selectedRecords.set(
        key,
        queries[query]?.rows.find((r) => r.id === id) ??
          appQueries(draft, p.files, state, { query, id })[query].rows[0],
      );
    return selectedRecords.get(key);
  };
  const action = (id: string) => {
    if (p.design) return;
    if (formDirty.size) {
      setError('Save or cancel the open record form first.');
      return;
    }
    const a = draft.actions[id];
    if (!a) return;
    try {
      const effects = appActionEffects(draft, id, state);
      const calls = effects.connectorCalls ?? [];
      const nativeCalls = effects.nativeCalls ?? [];
      if (!calls.length && !nativeCalls.length) {
        setState(effects.state);
        if (effects.screen) p.navigate(effects.screen, false);
        setError('');
        return;
      }
      void (async () => {
        try {
          for (const call of calls) {
            if (!p.invokeConnector) throw Error('Connector actions are not available here.');
            await p.invokeConnector(call.connector, call.capability, call.payload);
          }
          for (const call of nativeCalls) {
            if (!p.invokeNative) throw Error('Native actions are not available here.');
            await p.invokeNative(call.plugin, call.method, call.payload);
          }
          setState(effects.state);
          if (effects.screen) p.navigate(effects.screen, false);
          setError('');
        } catch (e) {
          setError((e as Error).message);
        }
      })();
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const formatter = appRecordFormatter(draft, p.files);
  const resolve = createAppResolver(draft, renderFiles, state, queries);
  const render = (n: AppNode, row?: AppRowContext): React.ReactNode => {
    try {
      const r = resolve(n, false, row),
        v = r.props,
        children = (r.slots['content'] ?? []).map((child) => render(child, row));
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
            presentation: r.componentPresentation,
            open: p.open,
            action: (id, label, key) =>
              h(Button, { key, disabled: p.design, onClick: () => action(id) }, label),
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
                style: {
                  '--app-grid-columns': v['columns'],
                  '--app-grid-mobile-columns': v['mobileColumns'],
                } as React.CSSProperties,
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
          case 'ui.map': {
            const queryId = String(v['query']);
            const rows = queries[queryId]?.rows ?? [];
            const latKey = String(v['lat']);
            const lonKey = String(v['lon']);
            const labelKey = String(v['label']);
            const stateKey = String(v['state']);
            const points = rows.flatMap((row) => {
              const lat = row.values[latKey];
              const lon = row.values[lonKey];
              if (typeof lat !== 'number' || typeof lon !== 'number') return [];
              return [{ id: row.id, lat, lng: lon, label: String(row.values[labelKey] ?? row.id) }];
            });
            content = h(PlaceMap, {
              points,
              selected: String(state[stateKey] ?? ''),
              onSelect: (id: string) => changeState(stateKey, id),
            });
            break;
          }
          case 'ui.button':
            content = h(
              Button,
              {
                disabled: p.design || !!frames || !v['action'],
                onClick: () => {
                  if (!frames) action(String(v['action']));
                },
              },
              String(v['label']),
            );
            break;
          case 'ui.input':
            content = h(
              'label',
              null,
              String(v['label']),
              h('input', {
                'aria-label': String(v['label']),
                value: String(state[String(v['state'])] ?? ''),
                disabled: p.design || !!deleting || formDirty.size > 0,
                onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
                  changeState(String(v['state']), e.target.value),
              }),
            );
            break;
          case 'ui.select':
            content = h(
              'label',
              null,
              String(v['label']),
              h(
                'select',
                {
                  'aria-label': String(v['label']),
                  value: String(state[String(v['state'])] ?? ''),
                  disabled: p.design || !!deleting || formDirty.size > 0,
                  onChange: (e: React.ChangeEvent<HTMLSelectElement>) =>
                    changeState(String(v['state']), e.target.value),
                },
                ...String(v['options'])
                  .split(',')
                  .map((o) => o.trim())
                  .filter(Boolean)
                  .map((o) => h('option', { key: o, value: o }, o)),
              ),
            );
            break;
          case 'ui.record-form':
            content = h(RecordForm, {
              key: JSON.stringify([
                p.draftScope,
                n.id,
                v['action'],
                draft.actions[String(v['action'])],
                editing?.form === n.id ? editing.row : 'new',
              ]),
              scope: p.draftScope,
              node: n.id,
              actionId: String(v['action']),
              layout: r.recordLayout,
              label: String(v['label']),
              app: draft,
              state,
              files: renderFiles,
              assets: p.assets,
              upload: p.uploadFile,
              download: p.downloadFile,
              recordId: editing?.form === n.id ? editing.row : undefined,
              revision: p.revision,
              dataRevision:
                p.revisions[
                  draft.queries[(draft.actions[String(v['action'])] as { query: string }).query]
                    .path
                ],
              disabled:
                !p.draftScope ||
                dataLocked ||
                !!deleting ||
                [...formDirty].some((id) => id !== n.id),
              pending: p.pending,
              completion: p.completion,
              status: p.status,
              save: p.mutate,
              dirty: markFormDirty,
              done: (saved, revision) => {
                setEditing((old) => (old?.form === n.id ? null : old));
                markFormDirty(n.id, false);
                const definition = draft.actions[String(v['action'])];
                if (saved && definition.kind === 'save-record' && definition.onSuccess) {
                  if (revision !== p.revision) {
                    setError('Saved; follow-up UI action skipped because app source changed.');
                    return;
                  }
                  try {
                    const effects = appActionEffects(draft, definition.onSuccess, state);
                    const calls = effects.connectorCalls ?? [];
                    const nativeCalls = effects.nativeCalls ?? [];
                    if (!calls.length && !nativeCalls.length) {
                      setState(effects.state);
                      if (effects.screen) p.navigate(effects.screen, false);
                    } else {
                      void (async () => {
                        try {
                          for (const call of calls) {
                            if (!p.invokeConnector)
                              throw Error('Connector actions are not available here.');
                            await p.invokeConnector(call.connector, call.capability, call.payload);
                          }
                          for (const call of nativeCalls) {
                            if (!p.invokeNative)
                              throw Error('Native actions are not available here.');
                            await p.invokeNative(call.plugin, call.method, call.payload);
                          }
                          setState(effects.state);
                          if (effects.screen) p.navigate(effects.screen, false);
                        } catch (e) {
                          setError((e as Error).message);
                        }
                      })();
                    }
                  } catch (e) {
                    setError((e as Error).message);
                  }
                }
              },
            });
            break;
          case 'ui.pagination': {
            const id = String(v['query']),
              q = queries[id];
            if (!q) throw Error('Query unavailable.');
            content = h(RecordPager, {
              query: q,
              label: String(v['label']),
              disabled: p.design || !!deleting || formDirty.size > 0 || p.busy || p.pending,
              change: (page: number) => changeState(draft.queries[id].pageState!, page),
            });
            break;
          }
          case 'ui.record-picker': {
            const id = String(v['query']),
              q = queries[id];
            const picked = findRecord(id, String(state[String(v['state'])] ?? ''));
            const options =
              picked && !q.rows.some((row) => row.id === picked.id) ? [picked, ...q.rows] : q.rows;
            content = h(
              'label',
              null,
              String(v['label']),
              h(
                'select',
                {
                  'aria-label': String(v['label']),
                  value: picked?.id ?? '',
                  disabled: p.design || !!deleting || formDirty.size > 0,
                  onChange: (e: React.ChangeEvent<HTMLSelectElement>) =>
                    changeState(String(v['state']), e.target.value),
                },
                h('option', { value: '' }, 'Choose a record'),
                ...options.map((row) =>
                  h('option', { key: row.id, value: row.id }, display(row.values[q.titleProperty])),
                ),
              ),
            );
            break;
          }
          case 'ui.record-value': {
            if (!row) throw Error('Row field values need a row template.');
            const q = queries[row.query],
              property = q.properties.find((f) => f.id === v['property'])!;
            const value = row.values?.[property.id];
            content = h(
              'div',
              { className: 'row-field-value' },
              v['showLabel'] &&
                h('span', { className: 'quiet' }, String(v['label'] || property.name)),
              row.values === undefined
                ? h('span', null, '[' + property.name + ']')
                : property.type === 'files'
                  ? h(FileLinks, { value, download: p.downloadFile })
                  : property.contentFormat === 'markdown'
                    ? h(RichValue, {
                        value,
                        open: p.open,
                        files: p.assets.map((f) => f.path),
                        sourcePath: draft.queries[row.query].path,
                      })
                    : h(
                        'span',
                        null,
                        value === null || value === undefined
                          ? '—'
                          : formatter.value(q, property.id, value),
                      ),
            );
            break;
          }
          case 'ui.record-detail': {
            const q = queries[String(v['query'])],
              row = findRecord(String(v['query']), String(state[String(v['state'])] ?? ''));
            content = row
              ? h(
                  'section',
                  { className: 'node-card' },
                  h('h2', null, display(row.values[q.titleProperty])),
                  r.recordLayout
                    ? h(RecordSections, {
                        layout: r.recordLayout,
                        render: (slot) => {
                          const property = q.properties.find((f) => f.id === slot.property)!;
                          return h(
                            'dl',
                            null,
                            h('dt', null, slot.label ?? property.name),
                            h(
                              'dd',
                              null,
                              property.type === 'files'
                                ? h(FileLinks, {
                                    value: row.values[property.id],
                                    download: p.downloadFile,
                                  })
                                : property.contentFormat === 'markdown'
                                  ? h(RichValue, {
                                      value: row.values[property.id],
                                      open: p.open,
                                      files: p.assets.map((f) => f.path),
                                      sourcePath: draft.queries[String(v['query'])].path,
                                    })
                                  : formatter.value(q, property.id, row.values[property.id]),
                            ),
                          );
                        },
                      })
                    : h(
                        'dl',
                        null,
                        ...q.properties.map((property) =>
                          h(
                            'div',
                            { key: property.id },
                            h('dt', null, property.name),
                            h(
                              'dd',
                              null,
                              property.type === 'files'
                                ? h(FileLinks, {
                                    value: row.values[property.id],
                                    download: p.downloadFile,
                                  })
                                : property.contentFormat === 'markdown'
                                  ? h(RichValue, {
                                      value: row.values[property.id],
                                      open: p.open,
                                      files: p.assets.map((f) => f.path),
                                      sourcePath: draft.queries[String(v['query'])].path,
                                    })
                                  : formatter.value(q, property.id, row.values[property.id]),
                            ),
                          ),
                        ),
                      ),
                )
              : h('p', null, 'Choose an available record.');
            break;
          }
          case 'ui.records':
          case 'ui.record-table': {
            const q = queries[String(v['query'])];
            if (!q) throw Error('Query unavailable.');
            content = h(RecordCollection, {
              query: q,
              row: r.slots['row']?.length
                ? (item) =>
                    r.slots['row'].map((child) =>
                      render(child, {
                        query: String(v['query']),
                        values: item.values,
                        id: item.id,
                      }),
                    )
                : undefined,
              layout: r.recordLayout,
              download: p.downloadFile,
              open: p.open,
              paths: p.assets.map((f) => f.path),
              sourcePath: draft.queries[String(v['query'])].path,
              format: (key: string, value: unknown) => formatter.value(q, key, value),
              table: r.type === 'ui.record-table',
              fields: String(v['fields'] ?? ''),
              title: String(v['titleProperty']),
              empty: String(v['empty']),
              disabled: dataLocked || !!deleting || formDirty.size > 0,
              edit: frames
                ? undefined
                : v['editForm']
                ? (id: string) => {
                    setEditing({ form: String(v['editForm']), row: id });
                    const contains = (node: AppNode): boolean =>
                      node.id === v['editForm'] ||
                      Object.values(node.slots ?? {})
                        .flat()
                        .some(contains);
                    const destination = draft.screens.find((s) => contains(s.root));
                    if (destination && destination.id !== screen.id)
                      p.navigate(destination.id, false);
                    setError('');
                  }
                : undefined,
              remove: v['deleteAction']
                ? (id: string) =>
                    setDeleting({
                      action: String(v['deleteAction']),
                      row: id,
                      appRevision: p.revision,
                      dataRevision: p.revisions[draft.queries[String(v['query'])].path],
                      state: { ...state },
                    })
                : undefined,
            });
            if (p.design && !q.rows.length && r.slots['row']?.length)
              content = h(
                'section',
                null,
                content,
                h('p', { className: 'quiet' }, 'Row template preview — no matching records'),
                h(
                  'div',
                  { 'data-row-template-preview': n.id },
                  r.slots['row'].map((child) => render(child, { query: String(v['query']) })),
                ),
              );
            break;
          }

          case 'ui.app-embed': {
            const registry = parseAppRegistry(p.appsSource);
            const target = registry.apps.find((app) => app.id === String(v['app']));
            if (!target) throw Error('That app is not in this vault.');
            if (target.id === p.appId) throw Error('An app cannot embed itself.');
            const embedded = parseAppComposition(p.appSources[target.path] ?? '');
            content = h(
              'section',
              {
                className: 'node-card',
                'aria-label': 'Embedded app ' + target.title,
                'data-embedded-app': target.id,
              },
              h('p', null, 'Embedded read-only app'),
              h('strong', null, embedded.title),
              h(
                'ul',
                null,
                ...embedded.screens.map((item) => h('li', { key: item.id }, item.title)),
              ),
            );
            break;
          }
          default:
            content = h('hr');
        }
      const nodeVars = n.style ? nodeStyleVars(n.style) : undefined;
      return h(
        'div',
        {
          key: n.id,
          'data-app-node': n.id,
          ...(row?.id ? { 'data-row-context': row.id } : {}),
          ...(nodeVars ? { 'data-node-style': '1', style: nodeVars } : {}),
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
  let published = resolveAppStyle({ theme: draft.theme, hostScheme: p.hostScheme });
  let styleError = '';
  try {
    published = resolveAppStyle({
      theme: draft.theme,
      vaultSource: p.vaultStyles,
      hostScheme: p.hostScheme,
    });
  } catch (e) {
    styleError = (e as Error).message;
  }
  return h(
    Surface,
    {
      className: 'composition-app',
      scheme: published.scheme,
      'data-accent': published.accent,
      'data-style-scheme': published.scheme,
      ...(frames ? { 'data-publication-preview': frames } : {}),
      ...(published.legacy ? {} : { 'data-styled': '1', style: published.vars }),
    },
    h('style', null, styles + styledMode + recordLayoutStyles + structureAuthoringStyles + styleAuthoringStyles),
    styleError &&
      h(
        'p',
        { role: 'alert', className: 'component-error' },
        'Published styles were not applied. ' + styleError,
      ),
    definitionsChanged &&
      h(
        'p',
        { role: 'alert', className: 'component-error' },
        'Reusable components changed. Your form draft is preserved. Download or cancel the draft before loading the new definitions.',
      ),
    h(
      'header',
      null,
      h('strong', null, draft.title),
      h(
        'div',
        { className: 'header-actions' },
        h(Button, { variant: 'ghost', 'aria-label': 'Toggle compact density', 'aria-pressed': uiDensity === 'compact', onClick: () => setUiDensity(uiDensity === 'compact' ? 'comfortable' : 'compact') }, uiDensity === 'compact' ? 'Comfortable' : 'Compact'),
        h(
          Button,
          {
            onClick: () => {
              if (definitionDirty) setError('Publish or discard the definition draft first.');
              else if (formDirty.size) setError('Save or cancel the open record form first.');
              else p.navigate(screen.id, !p.design);
            },
          },
          p.design ? 'Preview app' : 'App builder',
        ),
        h(
          Button,
          {
            onClick: () => {
              if (dirty || definitionDirty || formDirty.size)
                setError('Publish or discard the draft before previewing publication.');
              else {
                setFrames('desktop');
                if (p.design) p.navigate(screen.id, false);
              }
            },
          },
          'Publication preview',
        ),
        ...(p.appsSource.trim()
          ? [
              h(
                'label',
                null,
                'Switch app',
                h(
                  'select',
                  {
                    'aria-label': 'Switch app',
                    value: p.appId,
                    onChange: (e: React.ChangeEvent<HTMLSelectElement>) => {
                      void p.switchApp(e.target.value).catch((err: Error) => setError(err.message));
                    },
                  },
                  ...parseAppRegistry(p.appsSource).apps.map((app) =>
                    h('option', { key: app.id, value: app.id }, app.title),
                  ),
                ),
              ),
            ]
          : []),
        h(
          'form',
          {
            onSubmit: (e: React.FormEvent<HTMLFormElement>) => {
              e.preventDefault();
              const title = String(new FormData(e.currentTarget).get('title') ?? '').trim();
              if (!title) return;
              void p.addApp(title).catch((err: Error) => setError(err.message));
            },
          },
          h('input', {
            name: 'title',
            'aria-label': 'New app name',
            placeholder: 'New app name',
            disabled: !p.writable || p.busy || p.pending,
          }),
          h(
            Button,
            { type: 'submit', disabled: !p.writable || p.busy || p.pending },
            'Add another app',
          ),
        ),
        h(
          Button,
          {
            onClick: () => {
              if (formDirty.size) setError('Save or cancel the open record form first.');
              else if (dirty || definitionDirty)
                setError('Publish or discard your app draft before opening the vault.');
              else p.openVault();
            },
          },
          'Open vault',
        ),
      ),
    ),
    frames &&
      h(
        'section',
        { className: 'publication-preview', 'aria-label': 'Publication preview' },
        h('p', null, 'This preview is read-only and is not shared.'),
        h(
          'p',
          null,
          'Files: ' +
            previewPublication({
              target: 'app',
              path: p.appPath,
              source: p.source,
              styles: p.vaultStyles,
              files: p.files,
              hostScheme: p.hostScheme,
            }).dependencies.join(', '),
        ),
        h(
          Button,
          { 'aria-pressed': frames === 'desktop', onClick: () => setFrames('desktop') },
          'Desktop frame',
        ),
        h(
          Button,
          { 'aria-pressed': frames === 'phone', onClick: () => setFrames('phone') },
          'Phone frame',
        ),
        h(
          Button,
          {
            disabled: !p.writable || p.busy || p.pending,
            onClick: async () => {
              try {
                const id = 'app-' + crypto.randomUUID().replace(/-/g, '').slice(0, 8);
                const text = previewSnapshot({
                  id,
                  now: new Date().toISOString(),
                  share: true,
                  target: 'app',
                  path: p.appPath,
                  source: p.source,
                  styles: p.vaultStyles,
                  files: p.files,
                  hostScheme: p.hostScheme,
                });
                await p.sharePreview(previewPath(id), text);
                setError('');
              } catch (e) {
                setError((e as Error).message);
              }
            },
          },
          'Create share snapshot',
        ),
        h(Button, { onClick: () => setFrames('') }, 'Close publication preview'),
      ),
    h(
      'nav',
      { 'aria-label': 'App screens' },
      ...draft.screens.map((s) =>
        h(
          Button,
          {
            key: s.id,
            'aria-current': s.id === screen.id ? 'page' : undefined,
            onClick: () => {
              if (formDirty.size) setError('Save or cancel the open record form first.');
              else p.navigate(s.id, p.design);
            },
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
          h('p', null, 'A save is pending. Retry the same request to recover its receipt.'),
          h(
            Button,
            { disabled: p.busy || !p.writable, onClick: p.retry },
            p.design ? 'Retry publication' : 'Retry save',
          ),
          h(Button, { disabled: p.busy, onClick: p.discardPending }, 'Clear pending request'),
        ),
      p.canUndo &&
        h(
          Button,
          {
            disabled:
              !p.writable ||
              p.busy ||
              p.pending ||
              dirty ||
              unapplied ||
              definitionDirty ||
              definitionsChanged ||
              !!deleting ||
              formDirty.size > 0,
            onClick: p.undo,
          },
          'Undo last change',
        ),
      deleting &&
        h(
          'section',
          { className: 'node-card', role: 'dialog', 'aria-label': 'Confirm record deletion' },
          h('h2', null, 'Delete this record?'),
          h('p', null, 'You can undo this change if the database has no newer edits.'),
          h(
            Button,
            {
              disabled: dataLocked,
              onClick: async () => {
                try {
                  await p.mutate(
                    {
                      action: deleting.action,
                      id: deleting.row,
                      mode: 'delete',
                      values: {},
                      state: deleting.state,
                    },
                    deleting.appRevision,
                    deleting.dataRevision,
                  );
                  setDeleting(null);
                  setError('');
                } catch (e) {
                  setError((e as Error).message);
                }
              },
            },
            'Confirm delete',
          ),
          h(
            Button,
            { disabled: p.busy || p.pending, onClick: () => setDeleting(null) },
            'Keep record',
          ),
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
            h(AppStructureAuthoring, {
              app: draft,
              files: p.files,
              screen: screen.id,
              selected,
              locked:
                !p.writable ||
                p.busy ||
                p.pending ||
                definitionDirty ||
                unapplied ||
                formDirty.size > 0,
              choose,
              edit: (edit, nextSelected) => {
                const next = editAppStructure(JSON.stringify(draft), p.files, edit);
                commit(next);
                let match: AppNode | undefined,
                  targetScreen = screen.id;
                const walk = (n: AppNode, id: string) => {
                  if (n.id === nextSelected) {
                    match = n;
                    targetScreen = id;
                  }
                  Object.values(n.slots ?? {})
                    .flat()
                    .forEach((c) => walk(c, id));
                };
                next.screens.forEach((s) => walk(s.root, s.id));
                setSelected(match?.id ?? '');
                syncInstance(match);
                if (targetScreen !== screen.id) p.navigate(targetScreen, true);
              },
            }),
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
                  'Reusable definition',
                  h(
                    'select',
                    {
                      'aria-label': 'Reusable definition',
                      value: componentText,
                      disabled: !p.writable || p.busy || p.pending || definitionDirty,
                      onChange: (e: React.ChangeEvent<HTMLSelectElement>) => {
                        setComponentText(e.target.value);
                        setReleaseText('');
                        setDirty(true);
                        setUnapplied(true);
                      },
                    },
                    h('option', { value: node.component }, 'Current: ' + node.component),
                    ...Object.values(definitions.definitions)
                      .filter((e) => 'preset:' + e.definition.id !== node.component)
                      .map((e) =>
                        h(
                          'option',
                          { key: e.definition.id, value: 'preset:' + e.definition.id },
                          e.definition.name + ' · v' + e.definition.version,
                        ),
                      ),
                  ),
                ),
                h(
                  'label',
                  null,
                  'Release pin',
                  h('input', {
                    'aria-label': 'Release pin',
                    value: releaseText,
                    type: 'number',
                    min: 1,
                    max: 1000000,
                    placeholder: 'Blank inherits the default release',
                    disabled: !p.writable || p.busy || p.pending || definitionDirty,
                    onChange: (e: React.ChangeEvent<HTMLInputElement>) => {
                      setReleaseText(e.target.value);
                      setDirty(true);
                      setUnapplied(true);
                    },
                  }),
                ),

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
                    disabled: !p.writable || p.busy || p.pending || definitionDirty,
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
                    disabled: !p.writable || p.busy || p.pending || definitionDirty,
                  }),
                ),
                h(
                  'label',
                  null,
                  'Record layout (JSON)',
                  h('textarea', {
                    'aria-label': 'Record layout (JSON)',
                    value: layoutText,
                    placeholder: 'Empty inherits the base layout. Native record forms/views only.',
                    onChange: (e: React.ChangeEvent<HTMLTextAreaElement>) => {
                      setLayoutText(e.target.value);
                      setDirty(true);
                      setUnapplied(true);
                    },
                    disabled: !p.writable || p.busy || p.pending || definitionDirty,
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
                    disabled: !p.writable || p.busy || p.pending || definitionDirty,
                  }),
                ),
                h(
                  Button,
                  {
                    disabled: !p.writable || p.busy || p.pending || definitionDirty,
                    onClick: () => {
                      try {
                        commit(
                          updateAppNode(draft, node.id, (n) => {
                            n.component = componentText;
                            if (releaseText.trim()) n.release = Number(releaseText);
                            else delete n.release;
                            n.props = JSON.parse(propsText);
                            n.bindings = JSON.parse(bindingText);
                            if (layoutText.trim()) n.recordLayout = JSON.parse(layoutText);
                            else delete n.recordLayout;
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
                  Button,
                  {
                    disabled: !p.writable || p.busy || p.pending || definitionDirty,
                    onClick: () => {
                      try {
                        commit(
                          updateAppNode(draft, node.id, (n) => {
                            delete n.props;
                            delete n.presentation;
                            delete n.recordLayout;
                          }),
                        );
                        setPropsText('{}');
                        setBindingText(JSON.stringify(node.bindings ?? {}, null, 2));
                        setJsx('');
                        setLayoutText('');
                        setError('');
                      } catch (e) {
                        setError((e as Error).message);
                      }
                    },
                  },
                  'Reset properties and JSX',
                ),
              ),
            h(AppDefinitionAuthoring, {
              node,
              files: p.files,
              revisions: p.revisions,
              appRevision: base.revision,
              writable: p.writable,
              locked: p.busy || p.pending || dirty || unapplied,
              pending: p.pending,
              completion: p.completion,
              status: p.status,
              dirty: setDefinitionDirty,
              promote: p.promoteDefinition,
              publish: p.publishDefinition,
            }),
            h(AppStyleAuthoring, {
              draft,
              hostScheme: p.hostScheme,
              vaultSource: p.vaultStyles,
              writable: p.writable,
              locked: p.busy || p.pending,
              selected: node,
              applyTheme: (theme) => {
                const next = { ...draft, theme };
                if (!theme) delete next.theme;
                commit(next);
              },
              applyNode: (style) => {
                if (!node) return;
                commit(
                  updateAppNode(draft, node.id, (current) => {
                    if (style) current.style = style;
                    else delete current.style;
                  }),
                );
              },
              saveVault: p.saveStyles,
            }),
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
                  disabled: !p.writable || p.busy || p.pending || definitionDirty,
                }),
              ),
              h(
                Button,
                {
                  disabled: !p.writable || p.busy || p.pending || definitionDirty,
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
              Button,
              {
                className: 'primary',
                disabled:
                  !p.writable || !dirty || unapplied || p.busy || p.pending || definitionDirty,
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
              Button,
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
                Button,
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
const styles = `.composition-app .place-map{display:grid;gap:12px}.composition-app .place-map-canvas{height:280px;width:100%;max-width:100%;border-radius:16px;overflow:hidden;border:1px solid var(--app-line)}.composition-app .place-map a{overflow-wrap:anywhere}.composition-app .row-field-value{display:grid;gap:4px;min-width:0;overflow-wrap:anywhere}.composition-app .file-links{display:flex;gap:6px;flex-wrap:wrap}.composition-app .file-links button{overflow-wrap:anywhere;max-width:100%;text-align:start}.composition-app .file-field{min-width:0;grid-column:1/-1;border:1px solid var(--app-line);border-radius:12px;padding:14px;display:grid;gap:12px}.composition-app .file-field fieldset{min-width:0;border:0;padding:0;display:grid;gap:12px}.composition-app .file-chip,.composition-app .file-pager{display:flex;align-items:center;gap:8px;flex-wrap:wrap}.composition-app .file-chip{margin-bottom:8px;overflow-wrap:anywhere}.composition-app .file-options{display:grid;gap:8px;max-height:260px;overflow:auto}.composition-app .file-options label{display:flex;align-items:center;gap:8px}.composition-app .file-field input[type=file]{max-width:100%}.composition-app .relation-field{min-width:0;margin:0;padding:14px;border:1px solid var(--app-line);border-radius:12px;display:grid;gap:12px;grid-column:1/-1}.composition-app .relation-field legend{font-weight:600}.composition-app .relation-options{display:grid;gap:8px;max-height:260px;overflow:auto}.composition-app .relation-options label{display:flex;align-items:center;gap:8px}.composition-app .relation-selected,.composition-app .relation-pager{display:flex;align-items:center;gap:8px;flex-wrap:wrap}.composition-app .relation-chip{display:inline-flex;gap:6px;align-items:center;max-width:100%;overflow-wrap:anywhere;padding:6px;border-radius:8px;background:#eef3fa}.composition-app .relation-field small{overflow-wrap:anywhere}.composition-app .record-pager{display:grid;gap:12px}.composition-app .pager-controls{display:flex;align-items:center;gap:8px;flex-wrap:wrap}.composition-app .pager-controls span{min-width:100px;text-align:center}.composition-app .record-table:focus-visible{outline:2px solid var(--app-accent)}.composition-app .record-form form{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px;margin-top:18px}.composition-app .form-actions{grid-column:1/-1}.composition-app .record-form label{min-width:0}.composition-app .record-form h2{margin-bottom:12px}.composition-app .form-actions,.composition-app .record-actions{display:flex;gap:8px;flex-wrap:wrap}.composition-app .record-actions{margin-top:12px}.composition-app .record-table{overflow:auto;max-width:100%}.composition-app table{width:100%;border-collapse:collapse;background:white}.composition-app th,.composition-app td{text-align:left;padding:12px;border-bottom:1px solid var(--app-line);overflow-wrap:anywhere;min-width:110px}.composition-app input[type=checkbox]{width:24px;min-height:24px} .composition-app{--app-accent:#086d60;--app-bg:#f4f6f8;--app-ink:#152c32;--app-line:#dbe4e5;color:var(--app-ink);background:var(--app-bg);font:16px/1.5 system-ui,sans-serif;min-height:100dvh;color-scheme:light}.composition-app[data-accent=blue]{--app-accent:#2456a8}.composition-app[data-accent=purple]{--app-accent:#7844a6}.composition-app *{box-sizing:border-box;min-width:0}.composition-app header{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:18px 24px;border-bottom:1px solid var(--app-line);background:white}.composition-app .header-actions{display:flex;gap:8px;flex-wrap:wrap}.composition-app button,.composition-app input,.composition-app select,.composition-app textarea{font:inherit;border:1px solid var(--app-line);border-radius:10px;background:white;color:inherit;min-height:44px;padding:9px 12px;max-width:100%}.composition-app button{cursor:pointer}.composition-app button:disabled{opacity:.5;cursor:default}.composition-app :focus-visible{outline:3px solid #e6a640;outline-offset:2px}.composition-app nav{display:flex;gap:8px;padding:12px 24px;overflow:auto}.composition-app nav [aria-current=page]{background:var(--app-accent);color:white}.composition-app main{max-width:1280px;margin:auto;padding:24px}.composition-app h1{font-size:clamp(28px,4vw,42px);line-height:1.2;letter-spacing:-.04em;margin:0}.composition-app h2,.composition-app h3,.composition-app p{margin:0}.composition-app .node-stack{display:flex;flex-direction:column}.composition-app .node-grid{display:grid;grid-template-columns:repeat(var(--app-grid-columns,2),minmax(0,1fr));gap:16px}.composition-app .node-card{background:white;border:1px solid var(--app-line);border-radius:18px;padding:22px}.composition-app .node-metric{display:grid;gap:6px;border-top:3px solid var(--app-accent)}.composition-app .node-metric strong{font-size:36px;overflow-wrap:anywhere}.composition-app .node-metric span,.composition-app .node-metric small,.composition-app .quiet{color:#586b70}.composition-app .builder-layout{display:grid;grid-template-columns:minmax(0,1fr) 360px;gap:28px}.composition-app aside{background:white;border:1px solid var(--app-line);border-radius:16px;padding:18px;display:flex;flex-direction:column;gap:14px;align-self:start}.composition-app label{display:grid;gap:6px}.composition-app textarea{width:100%;min-height:120px;font:13px/1.5 monospace}.composition-app .source-editor{min-height:300px}.composition-app .node-selected{outline:2px dashed var(--app-accent);outline-offset:4px}.composition-app .component-error{background:#fff0ee;color:#a42424;border-radius:10px;padding:12px;overflow-wrap:anywhere}.composition-app .primary{background:var(--app-accent);color:white}.composition-app .record-list{list-style:none;margin:0;padding:0;display:grid;gap:12px}.composition-app .record-list>li{padding:18px;background:white;border:1px solid var(--app-line);border-radius:14px}.composition-app dl{margin:10px 0 0}.composition-app dl>div{display:flex;justify-content:space-between;gap:14px}.composition-app dt{color:#586b70}.composition-app dd{margin:0;overflow-wrap:anywhere}.composition-app .empty{padding:24px;border:1px dashed var(--app-line);border-radius:14px}@media(max-width:767px){.composition-app .record-form form{grid-template-columns:1fr}.composition-app header{padding:12px 16px;align-items:start}.composition-app header strong{max-width:45%}.composition-app .header-actions{justify-content:end}.composition-app .header-actions button{font-size:12px}.composition-app nav{padding:12px 16px}.composition-app main{padding:20px 16px}.composition-app .builder-layout{grid-template-columns:1fr}.composition-app .node-grid{grid-template-columns:repeat(var(--app-grid-mobile-columns,1),minmax(0,1fr))!important}.composition-app .node-card{padding:18px}.composition-app aside{margin-top:16px}}`;
const styledMode = `.composition-app[data-styled]{color:var(--app-ink);background:var(--app-bg);color-scheme:var(--app-scheme);font-size:calc(16px * var(--app-font-scale,1))}.composition-app[data-styled] header,.composition-app[data-styled] aside,.composition-app[data-styled] .node-card,.composition-app[data-styled] .record-list>li,.composition-app[data-styled] table,.composition-app[data-styled] button,.composition-app[data-styled] input,.composition-app[data-styled] select,.composition-app[data-styled] textarea{background:var(--app-surface);color:inherit}.composition-app[data-styled] nav [aria-current=page],.composition-app[data-styled] .primary{background:var(--app-accent);color:var(--app-accent-ink)}.composition-app[data-styled] .node-metric span,.composition-app[data-styled] .node-metric small,.composition-app[data-styled] .quiet,.composition-app[data-styled] dt{color:var(--app-muted)}.composition-app[data-styled] :focus-visible{outline-color:var(--app-focus)}.composition-app [data-node-style]{color:var(--node-ink,inherit);background:var(--node-bg,transparent)}.composition-app [data-node-style] .primary{background:var(--node-accent,var(--app-accent));color:var(--node-accent-ink,#fff)}.publication-preview{display:flex;gap:8px;flex-wrap:wrap;align-items:center;padding:12px 16px;border-bottom:1px solid var(--app-line)}.publication-preview p{flex-basis:100%}.composition-app[data-publication-preview]{box-sizing:border-box;margin:12px auto;border:4px solid var(--app-ink);overflow:auto}.composition-app[data-publication-preview=desktop]{width:min(1280px,100%);min-height:640px}.composition-app[data-publication-preview=phone]{width:min(360px,100%);height:800px}`;
