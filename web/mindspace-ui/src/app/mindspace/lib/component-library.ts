import { parseComponentTemplate } from './component-template';
import { safeVaultPath } from './database';
import { inspectFormula, type FormulaValue } from './formula';

export interface ComponentProperty {
  name: string;
  type: 'text' | 'number' | 'checkbox';
  default: string | number | boolean;
}
export interface ComponentRelease {
  runtime: 'declarative-react-1';
  version: number;
  source: string;
  properties: ComponentProperty[];
}
export type ComponentSizing = 'auto' | 'compact' | 'standard' | 'wide' | 'full';
/** Optional accessible presentation metadata stored on a component definition. */
export interface ComponentPresentation {
  sizing?: ComponentSizing;
  minHeight?: number;
  focusable?: boolean;
  accessibleLabel?: string;
}
/** Presentation with every default applied; the label falls back to the definition name. */
export interface ResolvedComponentPresentation {
  sizing: ComponentSizing;
  minHeight: number;
  focusable: boolean;
  accessibleLabel: string;
}
export interface LibraryComponent extends ComponentRelease {
  schemaVersion: 1;
  kind: 'mindspace-component';
  id: string;
  name: string;
  fallback: string;
  disabled: boolean;
  presentation?: ComponentPresentation;
  previous: ComponentRelease[];
}
export interface ComponentInstance {
  schemaVersion: 1;
  kind: 'mindspace-component-instance';
  id: string;
  definition: string;
  componentVersion?: number;
  props: Record<string, FormulaValue>;
  bindings: Record<string, string>;
  context?: string;
  disabled: boolean;
}
export interface ComponentManifest {
  schemaVersion: 1;
  kind: 'mindspace-component-manifest';
  id: string;
  name: string;
  runtime: 'declarative-react-1';
  version: number;
  disabled: boolean;
  fallback: string;
  properties: ComponentProperty[];
  versions: number[];
  lastWorkingVersion: number | null;
  sourceLength: number;
  presentation: ResolvedComponentPresentation;
}
/**
 * A reusable template exported from a definition: a pinned version plus its
 * typed prop defaults (copied, never shared with the definition) that
 * `instantiateComponentTemplate` turns into independent instances.
 */
export interface ComponentTemplate {
  schemaVersion: 1;
  kind: 'mindspace-component-template';
  id: string;
  name: string;
  definition: string;
  version: number;
  properties: ComponentProperty[];
  props: Record<string, FormulaValue>;
  bindings: Record<string, string>;
  context?: string;
  presentation: ResolvedComponentPresentation;
}
export interface ComponentDraft {
  file: LibraryComponent | ComponentInstance;
  schema: string;
  base: { source: string; revision: number };
}
export const isComponentDefinitionPath = (p: string): boolean =>
  p.toLowerCase().endsWith('.component.json');
export const isComponentInstancePath = (p: string): boolean =>
  p.toLowerCase().endsWith('.component-instance.json');
export const isComponentTemplatePath = (p: string): boolean =>
  p.toLowerCase().endsWith('.component-template.json');
export const isComponentFilePath = (p: string): boolean =>
  isComponentDefinitionPath(p) || isComponentInstancePath(p);
const record = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);
const key = (v: unknown): v is string =>
  typeof v === 'string' &&
  /^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$/.test(v) &&
  !['__proto__', 'constructor', 'prototype'].includes(v);
const value = (v: unknown): boolean =>
  typeof v === 'boolean' ||
  (typeof v === 'number' && Number.isFinite(v)) ||
  (typeof v === 'string' && v.length <= 10000);
const componentSizings: readonly string[] = ['auto', 'compact', 'standard', 'wide', 'full'];
const presentationKeys = ['sizing', 'minHeight', 'focusable', 'accessibleLabel'];
function assertPresentation(v: unknown): asserts v is ComponentPresentation {
  if (v === undefined) return;
  if (
    !record(v) ||
    Object.keys(v).some((k) => !presentationKeys.includes(k)) ||
    (v['sizing'] !== undefined && !componentSizings.includes(String(v['sizing']))) ||
    (v['minHeight'] !== undefined &&
      (!Number.isInteger(v['minHeight']) ||
        Number(v['minHeight']) < 0 ||
        Number(v['minHeight']) > 2000)) ||
    (v['focusable'] !== undefined && typeof v['focusable'] !== 'boolean') ||
    (v['accessibleLabel'] !== undefined &&
      (typeof v['accessibleLabel'] !== 'string' || v['accessibleLabel'].length > 200))
  )
    throw Error('Invalid component presentation.');
}
/**
 * Applies presentation defaults: auto sizing, no minimum height, not focusable,
 * and the definition name as the accessible label when none is given.
 */
export function normalizeComponentPresentation(
  presentation: ComponentPresentation | undefined,
  fallbackLabel = '',
): ResolvedComponentPresentation {
  assertPresentation(presentation);
  const label = presentation?.accessibleLabel?.trim() ?? '';
  return {
    sizing: presentation?.sizing ?? 'auto',
    minHeight: presentation?.minHeight ?? 0,
    focusable: presentation?.focusable ?? false,
    accessibleLabel: label || fallbackLabel,
  };
}
export function resolveComponentPresentation(
  d: Pick<LibraryComponent, 'presentation' | 'name'>,
): ResolvedComponentPresentation {
  return normalizeComponentPresentation(d.presentation, d.name);
}
function release(v: unknown): asserts v is ComponentRelease {
  if (
    !record(v) ||
    !Number.isInteger(v['version']) ||
    Number(v['version']) < 1 ||
    v['runtime'] !== 'declarative-react-1' ||
    typeof v['source'] !== 'string' ||
    !v['source'].trim() ||
    !Array.isArray(v['properties']) ||
    v['properties'].length > 50
  )
    throw Error('Invalid component release.');
  const nodes = parseComponentTemplate(v['source']);
  const expressions = (nodes: ReturnType<typeof parseComponentTemplate>) => {
    for (const n of nodes) {
      if (n.expression) {
        const report = inspectFormula(n.expression);
        if (report.error || report.unknownFunctions.length)
          throw Error(
            'Invalid component formula: ' + (report.error || report.unknownFunctions.join(', ')),
          );
        for (const dep of report.dependencies)
          if (!names.has(dep.name)) throw Error('Undeclared component property: ' + dep.name);
      }
      if (n.tag === 'Value' && !names.has(n.attrs?.['property'] ?? ''))
        throw Error('Undeclared component property: ' + (n.attrs?.['property'] ?? ''));
      expressions(n.children ?? []);
    }
  };
  const names = new Set<string>();
  for (const p of v['properties']) {
    if (
      !record(p) ||
      !key(p['name']) ||
      names.has(p['name']) ||
      !['text', 'number', 'checkbox'].includes(String(p['type'])) ||
      !value(p['default']) ||
      typeof p['default'] !==
        ({ text: 'string', number: 'number', checkbox: 'boolean' } as Record<string, string>)[
          String(p['type'])
        ]
    )
      throw Error('Component properties need distinct names and typed defaults.');
    names.add(p['name']);
  }
  expressions(nodes);
}
export function parseComponentFile(source: string): LibraryComponent | ComponentInstance {
  if (typeof source !== 'string' || source.length > 750000)
    throw Error('Component file exceeds 750,000 characters.');
  let v: unknown;
  try {
    v = JSON.parse(source);
  } catch {
    throw Error('Invalid component JSON. The source has not been changed.');
  }
  if (!record(v) || v['schemaVersion'] !== 1 || !key(v['id']) || typeof v['disabled'] !== 'boolean')
    throw Error('Unsupported component file schema.');
  if (v['kind'] === 'mindspace-component') {
    release(v);
    const d = v as unknown as LibraryComponent;
    if (
      typeof d.name !== 'string' ||
      !d.name.trim() ||
      d.name.length > 200 ||
      typeof d.fallback !== 'string' ||
      d.fallback.length > 10000 ||
      !Array.isArray(d.previous) ||
      d.previous.length > 5
    )
      throw Error('Invalid component metadata.');
    const versions = new Set([d.version]);
    for (const old of d.previous) {
      release(old);
      if (old.version >= d.version || versions.has(old.version))
        throw Error('Invalid component version history.');
      versions.add(old.version);
    }
    assertPresentation(d.presentation);
    return d;
  }
  if (
    v['kind'] !== 'mindspace-component-instance' ||
    !key(v['definition']) ||
    !record(v['props']) ||
    !record(v['bindings']) ||
    Object.keys(v['props']).length > 50 ||
    Object.keys(v['bindings']).length > 50 ||
    Object.entries(v['props']).some(([k, v]) => !key(k) || !value(v)) ||
    Object.entries(v['bindings']).some(
      ([k, v]) =>
        !key(k) ||
        typeof v !== 'string' ||
        !v ||
        v.length > 200 ||
        ['__proto__', 'constructor', 'prototype'].includes(v),
    )
  )
    throw Error('Invalid component instance properties or bindings.');
  if (
    v['componentVersion'] !== undefined &&
    (!Number.isInteger(v['componentVersion']) || Number(v['componentVersion']) < 1)
  )
    throw Error('Invalid pinned component version.');
  if (
    v['context'] !== undefined &&
    (typeof v['context'] !== 'string' ||
      !safeVaultPath(v['context']) ||
      !v['context'].endsWith('.mindpage.json'))
  )
    throw Error('Component context must be a native page in this vault.');
  return v as unknown as ComponentInstance;
}
export function createLibraryComponent(
  id: string,
  name = 'Metric card',
  starter = 'metric',
): LibraryComponent {
  if (!['metric', 'notice', 'action'].includes(starter)) throw Error('Unknown component starter.');
  const d: LibraryComponent = {
    schemaVersion: 1,
    kind: 'mindspace-component',
    id,
    name,
    runtime: 'declarative-react-1',
    version: 1,
    disabled: false,
    source:
      starter === 'notice'
        ? '<Card><Heading>{prop("Title")}</Heading><Text>{prop("Description")}</Text></Card>'
        : '<Card><Heading>{prop("Title")}</Heading><Value property="Value"/><Text>{prop("Description")}</Text>' +
          (starter === 'action' ? '<Button action="increment">Add one</Button>' : '') +
          '</Card>',
    properties: [
      { name: 'Title', type: 'text', default: name },
      { name: 'Value', type: 'number', default: 0 },
      { name: 'Description', type: 'text', default: 'Configure this component or edit its JSX.' },
    ],
    fallback: 'Component unavailable',
    previous: [],
  };
  return parseComponentFile(JSON.stringify(d)) as LibraryComponent;
}
export function publishLibraryComponent(
  current: LibraryComponent,
  draft: Pick<LibraryComponent, 'name' | 'source' | 'properties' | 'fallback' | 'disabled'> & {
    presentation?: ComponentPresentation;
  },
): LibraryComponent {
  const next: LibraryComponent = {
    ...current,
    ...draft,
    id: current.id,
    kind: current.kind,
    schemaVersion: current.schemaVersion,
    version: current.version + 1,
    previous: [
      {
        runtime: current.runtime,
        version: current.version,
        source: current.source,
        properties: current.properties,
      },
      ...current.previous,
    ].slice(0, 5),
  };
  const presentation = draft.presentation ?? current.presentation;
  if (presentation === undefined) delete next.presentation;
  else next.presentation = presentation;
  return parseComponentFile(JSON.stringify(next)) as LibraryComponent;
}
export function rollbackLibraryComponent(
  current: LibraryComponent,
  targetVersion: number,
): LibraryComponent {
  if (!Number.isInteger(targetVersion) || targetVersion < 1)
    throw Error('Rollback target version is unavailable.');
  if (targetVersion === current.version)
    throw Error('Component is already at version ' + targetVersion + '.');
  const selected = current.previous.find((v) => v.version === targetVersion);
  if (!selected) throw Error('Rollback target version is unavailable.');
  return publishLibraryComponent(current, {
    name: current.name,
    source: selected.source,
    properties: selected.properties,
    fallback: current.fallback,
    disabled: current.disabled,
  });
}
const releaseCandidates = (d: LibraryComponent): ComponentRelease[] => [
  {
    runtime: d.runtime,
    version: d.version,
    source: d.source,
    properties: d.properties,
  },
  ...d.previous,
];
const isWorkingRelease = (candidate: ComponentRelease): boolean => {
  try {
    release(candidate);
    return true;
  } catch {
    return false;
  }
};
const instanceCompatibleWith = (candidate: ComponentRelease, i: ComponentInstance): boolean => {
  const names = new Set(candidate.properties.map((p) => p.name));
  return [...Object.keys(i.props), ...Object.keys(i.bindings)].every((k) => names.has(k));
};
export function lastWorkingVersion(
  d: LibraryComponent,
  i?: ComponentInstance,
): ComponentRelease | undefined {
  if (i && i.definition !== d.id) throw Error('Component definition identity changed.');
  const working = releaseCandidates(d).find(
    (c) => isWorkingRelease(c) && (!i || instanceCompatibleWith(c, i)),
  );
  if (!working) return undefined;
  return { ...working, properties: working.properties.map((prop) => ({ ...prop })) };
}
export function pinComponentInstance(
  i: ComponentInstance,
  d: LibraryComponent,
  version: number = d.version,
): ComponentInstance {
  if (i.definition !== d.id) throw Error('Component definition identity changed.');
  const unavailable =
    'Pinned version is unavailable. Choose an available version or restore its source.';
  if (!Number.isInteger(version) || version < 1) throw Error(unavailable);
  const selected = releaseCandidates(d).find((c) => c.version === version);
  if (!selected || !isWorkingRelease(selected)) throw Error(unavailable);
  if (!instanceCompatibleWith(selected, i))
    throw Error(
      'An instance property is no longer declared. Select the matching version or update its settings.',
    );
  return parseComponentFile(
    JSON.stringify({
      ...i,
      props: { ...i.props },
      bindings: { ...i.bindings },
      componentVersion: version,
    }),
  ) as ComponentInstance;
}
export function unpinComponentInstance(i: ComponentInstance): ComponentInstance {
  const next = { ...i, props: { ...i.props }, bindings: { ...i.bindings } };
  delete next.componentVersion;
  return parseComponentFile(JSON.stringify(next)) as ComponentInstance;
}
export function repairComponentInstance(
  i: ComponentInstance,
  d: LibraryComponent,
): ComponentInstance {
  if (i.definition !== d.id) throw Error('Component definition identity changed.');
  const current: ComponentRelease = {
    runtime: d.runtime,
    version: d.version,
    source: d.source,
    properties: d.properties,
  };
  const selected =
    !i.componentVersion || i.componentVersion === d.version
      ? current
      : d.previous.find((v) => v.version === i.componentVersion);
  if (selected && isWorkingRelease(selected) && instanceCompatibleWith(selected, i))
    return parseComponentFile(
      JSON.stringify({ ...i, props: { ...i.props }, bindings: { ...i.bindings } }),
    ) as ComponentInstance;
  const working = lastWorkingVersion(d, i);
  if (!working) throw Error('No working component version is available for this instance.');
  return pinComponentInstance(i, d, working.version);
}
export function componentManifest(d: LibraryComponent): ComponentManifest {
  const valid = parseComponentFile(JSON.stringify(d)) as LibraryComponent;
  return {
    schemaVersion: 1,
    kind: 'mindspace-component-manifest',
    id: valid.id,
    name: valid.name,
    runtime: valid.runtime,
    version: valid.version,
    disabled: valid.disabled,
    fallback: valid.fallback,
    properties: valid.properties.map((prop) => ({ ...prop })),
    versions: [valid.version, ...valid.previous.map((v) => v.version)],
    lastWorkingVersion: lastWorkingVersion(valid)?.version ?? null,
    sourceLength: valid.source.length,
    presentation: resolveComponentPresentation(valid),
  };
}
export function parseComponentManifest(source: string): ComponentManifest {
  if (typeof source !== 'string' || source.length > 750000)
    throw Error('Component manifest exceeds 750,000 characters.');
  let v: unknown;
  try {
    v = JSON.parse(source);
  } catch {
    throw Error('Invalid component manifest JSON.');
  }
  if (
    !record(v) ||
    v['schemaVersion'] !== 1 ||
    v['kind'] !== 'mindspace-component-manifest' ||
    !key(v['id']) ||
    typeof v['name'] !== 'string' ||
    !v['name'].trim() ||
    v['name'].length > 200 ||
    v['runtime'] !== 'declarative-react-1' ||
    !Number.isInteger(v['version']) ||
    Number(v['version']) < 1 ||
    typeof v['disabled'] !== 'boolean' ||
    typeof v['fallback'] !== 'string' ||
    v['fallback'].length > 10000 ||
    !Number.isInteger(v['sourceLength']) ||
    Number(v['sourceLength']) < 0 ||
    Number(v['sourceLength']) > 750000 ||
    !(v['lastWorkingVersion'] === null ||
      (Number.isInteger(v['lastWorkingVersion']) && Number(v['lastWorkingVersion']) >= 1))
  )
    throw Error('Invalid component manifest.');
  if (!Array.isArray(v['properties']) || v['properties'].length > 50)
    throw Error('Invalid component manifest.');
  const names = new Set<string>();
  for (const prop of v['properties']) {
    if (
      !record(prop) ||
      !key(prop['name']) ||
      names.has(String(prop['name'])) ||
      !['text', 'number', 'checkbox'].includes(String(prop['type'])) ||
      !value(prop['default']) ||
      typeof prop['default'] !==
        ({ text: 'string', number: 'number', checkbox: 'boolean' } as Record<string, string>)[
          String(prop['type'])
        ]
    )
      throw Error('Invalid component manifest properties.');
    names.add(String(prop['name']));
  }
  const versions: unknown[] = Array.isArray(v['versions']) ? v['versions'] : [];
  if (
    !Array.isArray(v['versions']) ||
    versions.length < 1 ||
    versions.length > 6 ||
    versions.some((n) => !Number.isInteger(n) || Number(n) < 1) ||
    Number(versions[0]) !== Number(v['version']) ||
    versions.some((n, idx) => idx > 0 && Number(n) >= Number(versions[idx - 1]))
  )
    throw Error('Invalid component manifest versions.');
  if (
    v['lastWorkingVersion'] !== null &&
    !(versions as number[]).includes(Number(v['lastWorkingVersion']))
  )
    throw Error('Invalid component manifest versions.');
  let presentation: ResolvedComponentPresentation;
  try {
    assertPresentation(v['presentation']);
    presentation = normalizeComponentPresentation(
      v['presentation'] as ComponentPresentation | undefined,
    );
  } catch {
    throw Error('Invalid component manifest presentation.');
  }
  return { ...(v as unknown as ComponentManifest), presentation };
}
export function newComponentInstance(id: string, definition: string): ComponentInstance {
  return parseComponentFile(
    JSON.stringify({
      schemaVersion: 1,
      kind: 'mindspace-component-instance',
      id,
      definition,
      props: {},
      bindings: {},
      disabled: false,
    }),
  ) as ComponentInstance;
}
export function resolveComponentInstance(
  d: LibraryComponent,
  i: ComponentInstance,
  context: Record<string, FormulaValue> = {},
): {
  source: string;
  version: number;
  values: Record<string, FormulaValue>;
  presentation: ResolvedComponentPresentation;
} {
  if (i.definition !== d.id) throw Error('Component definition identity changed.');
  if (d.disabled || i.disabled) throw Error('Component is disabled.');
  const selected =
    !i.componentVersion || i.componentVersion === d.version
      ? d
      : d.previous.find((v) => v.version === i.componentVersion);
  if (!selected)
    throw Error(
      'Pinned version is unavailable. Choose an available version or restore its source.',
    );
  const names = new Set(selected.properties.map((p) => p.name));
  if ([...Object.keys(i.props), ...Object.keys(i.bindings)].some((k) => !names.has(k)))
    throw Error(
      'An instance property is no longer declared. Select the matching version or update its settings.',
    );
  const values: Record<string, FormulaValue> = {};
  for (const p of selected.properties) {
    const field = i.bindings[p.name];
    if (field && !Object.hasOwn(context, field)) throw Error('Missing page property: ' + field);
    const v = field ? context[field] : Object.hasOwn(i.props, p.name) ? i.props[p.name] : p.default;
    if (
      !value(v) ||
      typeof v !==
        ({ text: 'string', number: 'number', checkbox: 'boolean' } as Record<string, string>)[
          p.type
        ]
    )
      throw Error('Invalid value for component property ' + p.name);
    values[p.name] = v!;
  }
  return {
    source: selected.source,
    version: selected.version,
    values,
    presentation: resolveComponentPresentation(d),
  };
}
export function componentRegistry(files: Record<string, string>): {
  definitions: Record<string, { path: string; definition: LibraryComponent }>;
  errors: { path: string; message: string }[];
} {
  const definitions: Record<string, { path: string; definition: LibraryComponent }> =
      Object.create(null),
    errors: { path: string; message: string }[] = [],
    ambiguous = new Set<string>();
  const paths = Object.keys(files).filter(isComponentDefinitionPath);
  if (paths.length > 100 || paths.reduce((n, p) => n + files[p]!.length, 0) > 4000000)
    throw Error('Component library exceeds 100 definitions or 4,000,000 characters.');
  for (const path of paths)
    try {
      const definition = parseComponentFile(files[path]!);
      if (definition.kind !== 'mindspace-component')
        throw Error('Expected a component definition.');
      if (definitions[definition.id] || ambiguous.has(definition.id)) {
        const first = definitions[definition.id];
        if (first)
          errors.push({
            path: first.path,
            message: 'Duplicate component identity: ' + definition.id,
          });
        delete definitions[definition.id];
        ambiguous.add(definition.id);
        throw Error('Duplicate component identity: ' + definition.id);
      }
      definitions[definition.id] = { path, definition };
    } catch (e) {
      errors.push({ path, message: (e as Error).message });
    }
  return { definitions, errors };
}
export function componentManifests(files: Record<string, string>): {
  manifests: (ComponentManifest & { path: string })[];
  errors: { path: string; message: string }[];
} {
  const registry = componentRegistry(files);
  const manifests = Object.values(registry.definitions)
    .map(({ path, definition }) => ({ ...componentManifest(definition), path }))
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return { manifests, errors: registry.errors };
}

const typedDefault = (type: string, v: unknown): boolean =>
  value(v) &&
  typeof v ===
    ({ text: 'string', number: 'number', checkbox: 'boolean' } as Record<string, string>)[type];
export function parseComponentTemplateFile(source: string): ComponentTemplate {
  if (typeof source !== 'string' || source.length > 750000)
    throw Error('Component template exceeds 750,000 characters.');
  let v: unknown;
  try {
    v = JSON.parse(source);
  } catch {
    throw Error('Invalid component template JSON.');
  }
  if (
    !record(v) ||
    v['schemaVersion'] !== 1 ||
    v['kind'] !== 'mindspace-component-template' ||
    !key(v['id']) ||
    !key(v['definition']) ||
    typeof v['name'] !== 'string' ||
    !v['name'].trim() ||
    v['name'].length > 200 ||
    !Number.isInteger(v['version']) ||
    Number(v['version']) < 1 ||
    !record(v['props']) ||
    !record(v['bindings']) ||
    Object.keys(v['props']).length > 50 ||
    Object.keys(v['bindings']).length > 50
  )
    throw Error('Invalid component template.');
  try {
    assertPresentation(v['presentation']);
  } catch {
    throw Error('Invalid component template presentation.');
  }
  if (!Array.isArray(v['properties']) || v['properties'].length > 50)
    throw Error('Invalid component template properties.');
  const byName = new Map<string, ComponentProperty>();
  for (const prop of v['properties']) {
    if (
      !record(prop) ||
      !key(prop['name']) ||
      byName.has(String(prop['name'])) ||
      !['text', 'number', 'checkbox'].includes(String(prop['type'])) ||
      !typedDefault(String(prop['type']), prop['default'])
    )
      throw Error('Invalid component template properties.');
    byName.set(String(prop['name']), prop as unknown as ComponentProperty);
  }
  const declared = (bag: Record<string, unknown>) =>
    Object.entries(bag).every(([k, val]) => {
      const prop = byName.get(k);
      return !!prop && typedDefault(prop.type, val);
    });
  if (
    !declared(v['props'] as Record<string, unknown>) ||
    Object.entries(v['bindings']).some(
      ([k, val]) =>
        !byName.has(k) ||
        typeof val !== 'string' ||
        !val ||
        val.length > 200 ||
        ['__proto__', 'constructor', 'prototype'].includes(val),
    )
  )
    throw Error('Invalid component template props or bindings.');
  if (
    v['context'] !== undefined &&
    (typeof v['context'] !== 'string' ||
      !safeVaultPath(v['context']) ||
      !v['context'].endsWith('.mindpage.json'))
  )
    throw Error('Component template context must be a native page in this vault.');
  const t = v as unknown as ComponentTemplate;
  return {
    ...t,
    properties: t.properties.map((prop) => ({ ...prop })),
    props: { ...t.props },
    bindings: { ...t.bindings },
    presentation: normalizeComponentPresentation(t.presentation, t.name),
  };
}
/**
 * Exports a reusable template from a validated definition version. The template
 * copies that version's typed prop defaults and the definition's resolved
 * presentation; editing the template or an instance never mutates the definition.
 */
export function componentTemplate(
  d: LibraryComponent,
  id: string,
  name: string = d.name,
  version: number = d.version,
): ComponentTemplate {
  const valid = parseComponentFile(JSON.stringify(d)) as LibraryComponent;
  if (!key(id)) throw Error('Invalid component template identity.');
  if (typeof name !== 'string' || !name.trim() || name.length > 200)
    throw Error('Invalid component template name.');
  const selected = releaseCandidates(valid).find((c) => c.version === version);
  if (!selected || !isWorkingRelease(selected))
    throw Error('Component template version is unavailable.');
  return parseComponentTemplateFile(
    JSON.stringify({
      schemaVersion: 1,
      kind: 'mindspace-component-template',
      id,
      name: name.trim(),
      definition: valid.id,
      version: selected.version,
      properties: selected.properties,
      props: Object.fromEntries(selected.properties.map((prop) => [prop.name, prop.default])),
      bindings: {},
      presentation: resolveComponentPresentation(valid),
    }),
  );
}
/**
 * Instantiates a template as an independent instance pinned to the template's
 * version. Overrides must use props the template declares, with typed values;
 * omitted props keep the template's copied defaults.
 */
export function instantiateComponentTemplate(
  t: ComponentTemplate,
  instanceId: string,
  overrides: {
    props?: Record<string, FormulaValue>;
    bindings?: Record<string, string>;
    context?: string;
    disabled?: boolean;
  } = {},
): ComponentInstance {
  const valid = parseComponentTemplateFile(JSON.stringify(t));
  if (!key(instanceId)) throw Error('Invalid component instance identity.');
  const byName = new Map(valid.properties.map((prop) => [prop.name, prop]));
  for (const [k, val] of Object.entries(overrides.props ?? {})) {
    const prop = byName.get(k);
    if (!prop) throw Error('Undeclared component template property: ' + k);
    if (!typedDefault(prop.type, val)) throw Error('Invalid value for component property ' + k);
  }
  for (const [k, val] of Object.entries(overrides.bindings ?? {})) {
    if (!byName.has(k)) throw Error('Undeclared component template property: ' + k);
    if (
      typeof val !== 'string' ||
      !val ||
      val.length > 200 ||
      ['__proto__', 'constructor', 'prototype'].includes(val)
    )
      throw Error('Invalid component template binding for property ' + k);
  }
  const instance = newComponentInstance(instanceId, valid.definition);
  instance.componentVersion = valid.version;
  instance.props = { ...valid.props, ...(overrides.props ?? {}) };
  instance.bindings = { ...valid.bindings, ...(overrides.bindings ?? {}) };
  if (overrides.context !== undefined) instance.context = overrides.context;
  if (overrides.disabled !== undefined) instance.disabled = overrides.disabled;
  return parseComponentFile(JSON.stringify(instance)) as ComponentInstance;
}
export function componentTemplates(files: Record<string, string>): {
  templates: (ComponentTemplate & { path: string })[];
  errors: { path: string; message: string }[];
} {
  const templates = new Map<string, ComponentTemplate & { path: string }>(),
    errors: { path: string; message: string }[] = [],
    ambiguous = new Set<string>();
  const paths = Object.keys(files).filter(isComponentTemplatePath);
  if (paths.length > 100 || paths.reduce((n, p) => n + files[p]!.length, 0) > 4000000)
    throw Error('Component template library exceeds 100 templates or 4,000,000 characters.');
  for (const path of paths)
    try {
      const template = parseComponentTemplateFile(files[path]!);
      if (templates.has(template.id) || ambiguous.has(template.id)) {
        const first = templates.get(template.id);
        if (first)
          errors.push({ path: first.path, message: 'Duplicate component template: ' + template.id });
        templates.delete(template.id);
        ambiguous.add(template.id);
        throw Error('Duplicate component template: ' + template.id);
      }
      templates.set(template.id, { ...template, path });
    } catch (e) {
      errors.push({ path, message: (e as Error).message });
    }
  return {
    templates: [...templates.values()].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)),
    errors,
  };
}
