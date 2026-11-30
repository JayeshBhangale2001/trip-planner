import type { AppValue } from './app-composition';
import { parseRecordLayout, type RecordLayout } from './app-record-layout';
import { parseComponentTemplate, type TemplateNode } from './component-template';
export interface AppComponentSpec {
  base: string;
  props?: Record<string, AppValue>;
  recordLayout?: RecordLayout;
  presentation?: string;
}
export interface AppDefinitionRelease {
  version: number;
  definition: AppComponentSpec;
}
export interface AppDefinition extends AppDefinitionRelease {
  schemaVersion: 1;
  kind: 'mindspace-app-component';
  id: string;
  name: string;
  disabled: boolean;
  previous: AppDefinitionRelease[];
}
export const isAppDefinitionPath = (path: string) =>
  path.toLowerCase().endsWith('.app-component.json') &&
  !path.split(/[\\/]/).some((part) => ['.trash', '.obsidian'].includes(part));
const object = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);
const key = (v: unknown): v is string =>
  typeof v === 'string' &&
  /^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$/.test(v) &&
  !['__proto__', 'constructor', 'prototype'].includes(v);
const scalar = (v: unknown) =>
  typeof v === 'boolean' ||
  (typeof v === 'string' && v.length <= 10000) ||
  (typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= 1e12);
function release(value: unknown): asserts value is AppDefinitionRelease {
  if (
    !object(value) ||
    !Number.isSafeInteger(value['version']) ||
    Number(value['version']) < 1 ||
    Number(value['version']) > 1000000 ||
    !object(value['definition'])
  )
    throw Error('Invalid app component release.');
  const d = value['definition'];
  if (
    Object.keys(d).some((k) => !['base', 'props', 'recordLayout', 'presentation'].includes(k)) ||
    typeof d['base'] !== 'string' ||
    !/^ui\.[a-z][\w-]*$/.test(d['base'])
  )
    throw Error('App components use a native built-in base.');
  if (
    d['props'] !== undefined &&
    (!object(d['props']) ||
      Object.keys(d['props']).length > 50 ||
      Object.entries(d['props']).some(([k, v]) => !key(k) || !scalar(v)))
  )
    throw Error('App component properties must be bounded scalar defaults.');
  if (d['recordLayout'] !== undefined) parseRecordLayout(d['recordLayout']);
  if (d['presentation'] !== undefined) {
    if (typeof d['presentation'] !== 'string') throw Error('JSX presentation must be text.');
    parseComponentTemplate(d['presentation']);
  }
}
export function parseAppDefinition(source: string): AppDefinition {
  if (typeof source !== 'string' || source.length > 750000)
    throw Error('App component exceeds 750,000 characters.');
  const value: unknown = JSON.parse(source);
  release(value);
  const d = value as AppDefinition;
  if (
    d.schemaVersion !== 1 ||
    d.kind !== 'mindspace-app-component' ||
    !key(d.id) ||
    typeof d.name !== 'string' ||
    !d.name.trim() ||
    d.name.length > 200 ||
    typeof d.disabled !== 'boolean' ||
    !Array.isArray(d.previous) ||
    d.previous.length > 5
  )
    throw Error('Invalid app component identity or metadata.');
  const seen = new Set([d.version]);
  for (const old of d.previous) {
    release(old);
    if (old.version >= d.version || seen.has(old.version))
      throw Error('Invalid app component history.');
    seen.add(old.version);
  }
  return d;
}
export function publishAppDefinition(current: AppDefinition, draft: AppDefinition): AppDefinition {
  if (current.id !== draft.id || draft.version !== current.version)
    throw Error('Preserve definition identity and read the current version before publishing.');
  return parseAppDefinition(
    JSON.stringify({
      ...draft,
      version: current.version + 1,
      previous: [
        { version: current.version, definition: current.definition },
        ...current.previous,
      ].slice(0, 5),
    }),
  );
}
export function appDefinitionRegistry(files: Record<string, string>) {
  const definitions: Record<string, { path: string; definition: AppDefinition }> =
    Object.create(null);
  const errors: Record<string, string> = Object.create(null);
  const grouped = new Map<string, { path: string; definition: AppDefinition }[]>();
  let bytes = 0;
  const paths = Object.keys(files).filter(isAppDefinitionPath);
  if (paths.length > 100) throw Error('App component library exceeds 100 definitions.');
  for (const path of paths) {
    bytes += files[path].length;
    if (bytes > 4000000) throw Error('App component library exceeds 4 MB.');
    try {
      const definition = parseAppDefinition(files[path]);
      const all = grouped.get(definition.id) ?? [];
      all.push({ path, definition });
      grouped.set(definition.id, all);
    } catch (e) {
      errors[path] = (e as Error).message;
    }
  }
  for (const [id, entries] of grouped) {
    if (entries.length === 1) definitions[id] = entries[0];
    else for (const e of entries) errors[e.path] = 'Duplicate app component identity: ' + id;
  }
  return { definitions, errors };
}
/** Builder inspection stays usable when a vault exceeds library limits. */
export function inspectAppDefinitions(
  files: Record<string, string>,
): ReturnType<typeof appDefinitionRegistry> {
  try {
    return appDefinitionRegistry(files);
  } catch (e) {
    return { definitions: Object.create(null), errors: { Library: (e as Error).message } };
  }
}
export function appDefinitionDependencies(d: AppComponentSpec) {
  const refs = {
    queries: [] as string[],
    actions: [] as string[],
    states: [] as string[],
    nodes: [] as string[],
  };
  const add = (kind: keyof typeof refs, value: unknown) => {
    if (typeof value === 'string' && value && !refs[kind].includes(value)) refs[kind].push(value);
  };
  add('queries', d.props?.['query']);
  add('actions', d.props?.['action']);
  add('actions', d.props?.['deleteAction']);
  add('states', d.props?.['state']);
  add('nodes', d.props?.['editForm']);
  if (d.presentation) {
    const walk = (nodes: TemplateNode[]) => {
      for (const n of nodes) {
        if (n.tag === 'Button') add('actions', n.attrs?.['action']);
        walk(n.children ?? []);
      }
    };
    walk(parseComponentTemplate(d.presentation));
  }
  return {
    ...refs,
    ...(d.base === 'ui.record-value' &&
    typeof d.props?.['property'] === 'string' &&
    d.props['property']
      ? { rowFields: [d.props['property']] }
      : {}),
  };
}
