import { normalizePath } from './paths';
import {
  appDefinitionDependencies,
  appDefinitionRegistry,
  isAppDefinitionPath,
  parseAppDefinition,
  publishAppDefinition,
  type AppDefinition,
} from './app-definition';
import {
  appQueries,
  resolveAppNode,
  updateAppNode,
  parseAppComposition,
  validateAppComposition,
  type AppComposition,
  type AppNode,
} from './app-composition';
import { safeVaultPath } from './database';
export function appDefinitionList(files: Record<string, string>) {
  const r = appDefinitionRegistry(files);
  return {
    definitions: Object.values(r.definitions).map((e) => ({
      path: e.path,
      id: e.definition.id,
      name: e.definition.name,
      version: e.definition.version,
      disabled: e.definition.disabled,
      base: e.definition.definition.base,
      previous: e.definition.previous.map((v) => v.version),
      dependencies: appDefinitionDependencies(e.definition.definition),
    })),
    errors: r.errors,
  };
}
function budget(operations: { text: string }[]) {
  let bytes = 0;
  for (const op of operations)
    for (const ch of op.text) {
      const cp = ch.codePointAt(0)!;
      bytes += cp <= 127 ? 1 : cp <= 2047 ? 2 : cp <= 65535 ? 3 : 4;
    }
  if (bytes > 1500000) throw Error('Definition command exceeds the 1.5 MB UTF-8 limit.');
}
function pathCheck(path: string) {
  if (
    !safeVaultPath(path) ||
    normalizePath(path) !== path ||
    path.trim() !== path ||
    !isAppDefinitionPath(path)
  )
    throw Error('Choose a vault-relative .app-component.json path.');
}
function checkDefinition(
  app: AppComposition,
  files: Record<string, string>,
  definition: AppDefinition,
) {
  validateAppComposition(JSON.stringify(app), files);
  const validationFiles = definition.disabled
    ? {
        ...files,
        [appDefinitionRegistry(files).definitions[definition.id].path]: JSON.stringify({
          ...definition,
          disabled: false,
        }),
      }
    : files;
  resolveAppNode(
    app,
    { id: 'validate-definition', component: 'preset:' + definition.id },
    validationFiles,
    app.state,
    appQueries(app, files, app.state),
    undefined,
    true,
  );
}
export function prepareAppDefinition(
  source: string,
  files: Record<string, string>,
  path: string,
  draftSource: string,
  expectedRevision?: number,
  appRevision = 1,
  appPath = 'Mindspace.app.json',
) {
  pathCheck(path);
  const app = parseAppComposition(source),
    draft = parseAppDefinition(draftSource),
    current = files[path];
  if (
    (current === undefined && expectedRevision !== undefined) ||
    (current !== undefined && (!Number.isInteger(expectedRevision) || Number(expectedRevision) < 1))
  )
    throw Error('Read the current definition revision before updating.');
  if (current === undefined && (draft.version !== 1 || draft.previous.length))
    throw Error('New app definitions start at version one with empty history.');
  const d =
    current === undefined ? draft : publishAppDefinition(parseAppDefinition(current), draft);
  const others = appDefinitionRegistry(
    Object.fromEntries(Object.entries(files).filter(([p]) => p !== path)),
  );
  if (
    others.definitions[d.id] ||
    Object.keys(others.errors).some((p) => {
      try {
        return parseAppDefinition(files[p]).id === d.id;
      } catch {
        return false;
      }
    })
  )
    throw Error('App component identity already exists at another path.');
  const text = JSON.stringify(d, null, 2),
    next = { ...files, [path]: text };
  checkDefinition(app, next, d);
  const op = {
    kind: current === undefined ? 'create' : 'update',
    path,
    text,
    ...(current !== undefined ? { expectedRevision } : {}),
  };
  const uses = (n: AppNode): boolean =>
    n.component === 'preset:' + d.id ||
    Object.values(n.slots ?? {})
      .flat()
      .some(uses);
  const used =
    app.screens.some((s) => uses(s.root)) ||
    Object.values(app.variants).some((v) => v.base === 'preset:' + d.id);
  if (!Number.isInteger(appRevision) || appRevision < 1)
    throw Error('Read the current app revision.');
  const operations = used
    ? [
        op,
        { kind: 'update', path: appPath, text: source, expectedRevision: appRevision },
      ]
    : [op];
  budget(operations);
  return { operations, definition: d, dependencies: appDefinitionDependencies(d.definition) };
}
function find(app: AppComposition, id: string): AppNode {
  let result: AppNode | undefined;
  const walk = (n: AppNode) => {
    if (n.id === id) result = n;
    Object.values(n.slots ?? {})
      .flat()
      .forEach(walk);
  };
  app.screens.forEach((s) => walk(s.root));
  if (!result) throw Error('Component instance is unavailable.');
  return result;
}
export function promoteAppDefinition(
  source: string,
  files: Record<string, string>,
  revision: number,
  nodeId: string,
  path: string,
  id: string,
  name: string,
  appPath = 'Mindspace.app.json',
) {
  const app = validateAppComposition(source, files),
    node = find(app, nodeId);
  if (!Number.isInteger(revision) || revision < 1) throw Error('Read the current app revision.');
  if (files[path] !== undefined)
    throw Error('Definition path already exists; promotion never overwrites files.');
  const resolved = resolveAppNode(
    app,
    { ...node, bindings: undefined },
    files,
    app.state,
    appQueries(app, files, app.state),
    undefined,
    true,
  );
  if (!resolved.type.startsWith('ui.'))
    throw Error(
      'Promote native app components; JSX library definitions retain their existing library editor.',
    );
  const definition: AppDefinition = {
    schemaVersion: 1,
    kind: 'mindspace-app-component',
    id,
    name,
    version: 1,
    disabled: false,
    previous: [],
    definition: {
      base: resolved.type,
      props: resolved.props,
      ...(resolved.recordLayout ? { recordLayout: resolved.recordLayout } : {}),
      ...(resolved.source !== undefined ? { presentation: resolved.source } : {}),
    },
  };
  const prepared = prepareAppDefinition(source, files, path, JSON.stringify(definition), undefined, revision, appPath);
  const next = updateAppNode(app, nodeId, (n) => {
    n.component = 'preset:' + id;
    delete n.props;
    delete n.presentation;
    delete n.recordLayout;
    delete n.release;
  });
  const nextFiles = { ...files, [path]: prepared.operations[0].text };
  validateAppComposition(JSON.stringify(next), nextFiles);
  const operations = [
    ...prepared.operations,
    {
      kind: 'update',
      path: appPath,
      text: JSON.stringify(next, null, 2),
      expectedRevision: revision,
    },
  ];
  budget(operations);
  return {
    operations,
    definition: prepared.definition,
    dependencies: prepared.dependencies,
    retained: { node: nodeId, bindings: node.bindings ?? {}, slots: Object.keys(node.slots ?? {}) },
  };
}
